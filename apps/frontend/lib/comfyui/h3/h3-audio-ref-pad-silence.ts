// 1210 带配音出片补静音(任务档 12-07-h3-gemma4-pe-graft 阶段八;用户裁定「只动
// App、不动引擎」):引擎节点 MiniMaxH3NativeAudioLock 把整条音轨锁成参考音频,参考
// 比片短时在潜变量末尾补零(节点源码 F.pad),零潜变量解码出来不是安静,是一段固定
// 嗡嗡声(S15 实测:配音 4.53 秒、片长 12.25 秒,4.6 秒起到片尾嗡嗡响)。这里在参考
// 交给引擎之前把波形末尾补上数字静音,补到不短于片长加余量,超出的部分节点自己
// 截掉。只认得 PCM / IEEE float 的 WAV,别的格式、头读不出、要补的量离谱都原样
// 返回——补不了就是改动前的行为。纯函数,零 store/bridge 依赖。
import { snapH3LengthFrames } from "./h3-shot-prompt";

/** 片长之外多补的余量(秒):留给音频编码器的步长与边界取整。 */
const PAD_MARGIN_S = 1;
/** 要补的字节数超过它=头不可信(正常配音远到不了),不补。 */
const MAX_PAD_BYTES = 64 * 1024 * 1024;
const WAVE_FORMAT_PCM = 1;
const WAVE_FORMAT_IEEE_FLOAT = 3;
const WAVE_FORMAT_EXTENSIBLE = 0xfffe;

export interface WavSilencePadResult {
  b64: string;
  /** 补静音前的时长(秒);undefined=没补,b64 与入参是同一个字符串。 */
  sourceSeconds?: number;
}

interface WavLayout {
  fillByte: number;
  sampleRate: number;
  blockAlign: number;
  dataBodyBytes: number;
  /** data 块正文结束处(不含其后的对齐字节):原数据拷到这,补的静音接在后面。 */
  dataEnd: number;
  dataSizeOffset: number;
}

/** 参考至少要有多少秒:这一镜按三采单镜线取整后的帧数折秒(与提示词里的秒数同一
 *  口径),再加余量。 */
export function audioRefMinSeconds(shot: { duration?: number; durationTarget?: number }): number {
  return snapH3LengthFrames(shot.durationTarget ?? shot.duration ?? 0) / 24 + PAD_MARGIN_S;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}

function writeU32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
  bytes[offset + 2] = (value >> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function tagAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
}

/** 按 RIFF 块表找 fmt 与 data;不是 RIFF/WAVE、缺 fmt 或 data、不是 PCM/IEEE float、
 *  帧字节数与声道和位深对不上 = null(调用方原样返回)。 */
function parseWavLayout(bytes: Uint8Array): WavLayout | null {
  if (bytes.length < 12 || tagAt(bytes, 0) !== "RIFF" || tagAt(bytes, 8) !== "WAVE") return null;
  let format = -1;
  let channels = 0;
  let sampleRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let data: Omit<WavLayout, "fillByte" | "sampleRate" | "blockAlign"> | undefined;
  for (let offset = 12; offset + 8 <= bytes.length; ) {
    const size = readU32(bytes, offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(bytes.length, bodyStart + size);
    const tag = tagAt(bytes, offset);
    if (tag === "fmt " && bodyEnd - bodyStart >= 16) {
      format = readU16(bytes, bodyStart);
      // 扩展头(0xFFFE)的真实格式记在子格式 GUID 的头两个字节
      if (format === WAVE_FORMAT_EXTENSIBLE && bodyEnd - bodyStart >= 40) format = readU16(bytes, bodyStart + 24);
      channels = readU16(bytes, bodyStart + 2);
      sampleRate = readU32(bytes, bodyStart + 4);
      blockAlign = readU16(bytes, bodyStart + 12);
      bitsPerSample = readU16(bytes, bodyStart + 14);
    } else if (tag === "data") {
      // 长度字段与实际数据对不上(文件被截短、流式文件写 0xFFFFFFFF)或没有数据=头不可信
      if (size === 0 || bodyStart + size > bytes.length) return null;
      data = { dataBodyBytes: size, dataEnd: bodyStart + size, dataSizeOffset: offset + 4 };
    }
    offset = bodyEnd + (size % 2);
  }
  const isFloat = format === WAVE_FORMAT_IEEE_FLOAT;
  if (!data || (!isFloat && format !== WAVE_FORMAT_PCM)) return null;
  if (channels <= 0 || bitsPerSample % 8 !== 0 || bitsPerSample === 0 || blockAlign !== (channels * bitsPerSample) / 8) return null;
  // 8 位 PCM 是无符号的,零采样写 0x80
  return { ...data, fillByte: !isFloat && bitsPerSample === 8 ? 0x80 : 0, sampleRate, blockAlign };
}

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }
  return btoa(binary);
}

/** 参考音频(b64 的 WAV)短于 minSeconds 秒就在末尾补数字静音,补到 minSeconds;
 *  不短、不是 WAV、头读不出或不可信都原样返回,任何情况下不抛异常。 */
export function padWavSilenceToSeconds(b64: string, minSeconds: number): WavSilencePadResult {
  const unchanged: WavSilencePadResult = { b64 };
  if (!b64 || !Number.isFinite(minSeconds) || minSeconds <= 0) return unchanged;
  try {
    const bytes = decodeBase64(b64);
    const layout = parseWavLayout(bytes);
    if (!layout || layout.sampleRate <= 0) return unchanged;
    const sourceSeconds = layout.dataBodyBytes / layout.blockAlign / layout.sampleRate;
    // 减一个极小量:十进制小数折成二进制会多出一丁点,不让它多补一帧
    const padFrames = Math.ceil((minSeconds - sourceSeconds) * layout.sampleRate - 1e-6);
    const padBytes = padFrames * layout.blockAlign;
    if (!Number.isFinite(padBytes) || padBytes <= 0 || padBytes > MAX_PAD_BYTES) return unchanged;
    // 块表要求奇数长度的块后面跟 1 个对齐字节:原 data 的那个不再跟着走,补完是奇数就补一个新的
    const align = (layout.dataBodyBytes + padBytes) % 2;
    const tailStart = Math.min(bytes.length, layout.dataEnd + (layout.dataBodyBytes % 2));
    const out = new Uint8Array(layout.dataEnd + padBytes + align + (bytes.length - tailStart));
    out.set(bytes.subarray(0, layout.dataEnd));
    out.fill(layout.fillByte, layout.dataEnd, layout.dataEnd + padBytes);
    // data 之后还有别的块(如 LIST)连同其后内容整体挪到补完的数据后面
    out.set(bytes.subarray(tailStart), layout.dataEnd + padBytes + align);
    writeU32(out, 4, out.length - 8);
    writeU32(out, layout.dataSizeOffset, layout.dataBodyBytes + padBytes);
    return { b64: encodeBase64(out), sourceSeconds };
  } catch {
    // 补不了就是改动前的行为:原样交给引擎
    return unchanged;
  }
}
