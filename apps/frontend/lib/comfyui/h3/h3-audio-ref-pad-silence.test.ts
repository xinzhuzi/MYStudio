// 1210 带配音出片补静音纯函数测试:补/不补、按整帧补、8 位静音值、尾随块不丢、
// 不认得的头原样返回、补的量离谱不补、片长取整口径。
// 秒数取二进制下精确的值(如 750/24000=0.03125),期望字节数不带浮点尾差。
import { describe, expect, it } from "vitest";

import { audioRefMinSeconds, padWavSilenceToSeconds } from "./h3-audio-ref-pad-silence";
import { snapH3LengthFrames } from "./h3-shot-prompt";

interface WavOptions {
  frames: number;
  sampleRate?: number;
  channels?: number;
  bits?: number;
  format?: number;
  trailingChunk?: boolean;
}

function chunk(id: string, body: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(id, 0);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body, body.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
}

/** 样本全非零的最小 WAV(fmt 16 字节在 20..35,data 长度在 40,正文从 44 起)。 */
function buildWav(options: WavOptions): string {
  const { frames, sampleRate = 24000, channels = 1, bits = 16, format = 1, trailingChunk = false } = options;
  const bytesPerFrame = (channels * bits) / 8;
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(format, 0);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(sampleRate, 4);
  fmt.writeUInt32LE(sampleRate * bytesPerFrame, 8);
  fmt.writeUInt16LE(bytesPerFrame, 12);
  fmt.writeUInt16LE(bits, 14);
  const data = Buffer.alloc(frames * bytesPerFrame);
  for (let index = 0; index < data.length; index += 1) data[index] = ((index * 37) % 200) + 20;
  const head = Buffer.alloc(12);
  head.write("RIFF", 0);
  head.write("WAVE", 8);
  const parts = [head, chunk("fmt ", fmt), chunk("data", data)];
  if (trailingChunk) parts.push(chunk("LIST", Buffer.from("INFOISFTtest")));
  const out = Buffer.concat(parts);
  out.writeUInt32LE(out.length - 8, 4);
  return out.toString("base64");
}

function allZero(bytes: Buffer): boolean {
  return bytes.every((byte) => byte === 0);
}

/** 除了两处长度字段(RIFF 长度在 4、data 长度在 40),原文件的其余字节逐字节相同。 */
function expectOriginalKept(bytes: Buffer, original: Buffer): void {
  expect(bytes.subarray(8, 40).equals(original.subarray(8, 40))).toBe(true);
  expect(bytes.subarray(44, original.length).equals(original.subarray(44))).toBe(true);
}

/** 750 帧 / 24000Hz = 0.03125 秒 */
const SHORT_WAV = buildWav({ frames: 750 });
const SHORT_BYTES = Buffer.from(SHORT_WAV, "base64");
/** 波形数据与 SHORT_WAV 相同、fmt 换成 40 字节扩展头的 WAV;子格式 GUID 是 WAV_FORMAT_PCM
 *  (00000001-0000-0010-8000-00aa00389b71),只把格式码换成传入的值。 */
function extensibleWav(format: number): Buffer {
  const guid = Buffer.from("0000000000001000800000aa00389b71", "hex");
  guid.writeUInt16LE(format, 0);
  const fmt = Buffer.concat([SHORT_BYTES.subarray(20, 36), Buffer.from([22, 0, 16, 0]), Buffer.alloc(4), guid]);
  fmt.writeUInt16LE(0xfffe, 0);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0);
  head.write("WAVE", 8);
  const source = Buffer.concat([head, chunk("fmt ", fmt), SHORT_BYTES.subarray(36)]);
  source.writeUInt32LE(source.length - 8, 4);
  return source;
}

describe("padWavSilenceToSeconds(带配音出片补静音)", () => {
  it("短于要求秒数=末尾补零采样补到要求秒数,原有字节只改两处长度字段", () => {
    const source = buildWav({ frames: 24000 * 4 });
    const original = Buffer.from(source, "base64");
    const result = padWavSilenceToSeconds(source, 13.25);
    expect(result.sourceSeconds).toBe(4);
    const bytes = Buffer.from(result.b64, "base64");
    expectOriginalKept(bytes, original);
    expect(bytes.length - original.length).toBe((13.25 - 4) * 24000 * 2);
    expect(allZero(bytes.subarray(original.length))).toBe(true);
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
    expect(bytes.readUInt32LE(40)).toBe(13.25 * 24000 * 2);
  });

  it("不短于要求秒数=同一个字符串原样返回(长配音零变)", () => {
    const source = buildWav({ frames: 24000 * 13 });
    const long = padWavSilenceToSeconds(source, 12.5);
    expect(long).toEqual({ b64: source });
    expect(long.b64).toBe(source);
  });

  it("要求秒数不是正数=原样返回", () => {
    expect(padWavSilenceToSeconds(SHORT_WAV, 0)).toEqual({ b64: SHORT_WAV });
    expect(padWavSilenceToSeconds(SHORT_WAV, Number.NaN)).toEqual({ b64: SHORT_WAV });
  });

  it("恰好等于要求秒数=不算短,原样返回(不重新编码、不记成补过)", () => {
    expect(padWavSilenceToSeconds(SHORT_WAV, 0.03125)).toEqual({ b64: SHORT_WAV });
  });

  it("双声道 24 位=按整帧补,声道数与位深不变", () => {
    const source = buildWav({ sampleRate: 48000, channels: 2, bits: 24, frames: 6000 });
    const original = Buffer.from(source, "base64");
    const bytes = Buffer.from(padWavSilenceToSeconds(source, 2).b64, "base64");
    expect(bytes.length - original.length).toBe((2 - 0.125) * 48000 * 6);
    expect(bytes.readUInt16LE(22)).toBe(2);
    expect(bytes.readUInt16LE(34)).toBe(24);
    expect(allZero(bytes.subarray(original.length))).toBe(true);
  });

  it("8 位 PCM 无符号:静音补 0x80 而不是 0", () => {
    const source = buildWav({ bits: 8, frames: 750 });
    const original = Buffer.from(source, "base64");
    const bytes = Buffer.from(padWavSilenceToSeconds(source, 1).b64, "base64");
    expect(bytes.length - original.length).toBe((1 - 0.03125) * 24000);
    expect(bytes.subarray(original.length).every((byte) => byte === 0x80)).toBe(true);
  });

  it("IEEE float 32 位=也补零", () => {
    const source = buildWav({ format: 3, bits: 32, frames: 750 });
    const original = Buffer.from(source, "base64");
    const bytes = Buffer.from(padWavSilenceToSeconds(source, 0.5).b64, "base64");
    expect(bytes.length - original.length).toBe((0.5 - 0.03125) * 24000 * 4);
    expect(allZero(bytes.subarray(original.length))).toBe(true);
  });

  it("扩展头(0xFFFE)里写明是 PCM=照补", () => {
    const source = extensibleWav(1);
    const bytes = Buffer.from(padWavSilenceToSeconds(source.toString("base64"), 0.5).b64, "base64");
    expect(bytes.length - source.length).toBe((0.5 - 0.03125) * 24000 * 2);
  });

  it("data 之后还有别的块=挪到补完的数据后面,不丢", () => {
    const source = buildWav({ frames: 750, trailingChunk: true });
    const original = Buffer.from(source, "base64");
    const bytes = Buffer.from(padWavSilenceToSeconds(source, 3).b64, "base64");
    const dataEnd = 44 + 1500;
    const padBytes = (3 - 0.03125) * 24000 * 2;
    expect(allZero(bytes.subarray(dataEnd, dataEnd + padBytes))).toBe(true);
    expect(bytes.subarray(dataEnd + padBytes).equals(original.subarray(dataEnd))).toBe(true);
    expect(bytes.subarray(dataEnd + padBytes, dataEnd + padBytes + 4).toString("latin1")).toBe("LIST");
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
    expect(bytes.readUInt32LE(40)).toBe(1500 + padBytes);
  });

  it.each([
    { label: "补完变偶数字节:原来那个对齐字节不再跟着,后面的块紧跟在后", frames: 751, minSeconds: 1, padBytes: 23249, align: 0, hadAlign: 1 },
    { label: "补完变奇数字节:数据后面补 1 个对齐字节,再接后面的块", frames: 750, minSeconds: 753 / 24000, padBytes: 3, align: 1, hadAlign: 0 },
  ])("8 位单声道,data 是奇偶不一的字节数,后面还有别的块($label)", ({ frames, minSeconds, padBytes, align, hadAlign }) => {
    const source = buildWav({ bits: 8, frames, trailingChunk: true });
    const original = Buffer.from(source, "base64");
    const bytes = Buffer.from(padWavSilenceToSeconds(source, minSeconds).b64, "base64");
    const dataEnd = 44 + frames;
    const tailAt = dataEnd + padBytes + align;
    expect(bytes.readUInt32LE(40)).toBe(frames + padBytes);
    expect(bytes.subarray(dataEnd, dataEnd + padBytes).every((byte) => byte === 0x80)).toBe(true);
    // 对齐字节是 0,不算进数据
    expect(bytes.subarray(dataEnd + padBytes, tailAt).every((byte) => byte === 0)).toBe(true);
    // 原文件 data 后面那个对齐字节(若有)已并入新的块表,块本身逐字节相同
    expect(bytes.subarray(tailAt).equals(original.subarray(dataEnd + hadAlign))).toBe(true);
    expect(bytes.subarray(tailAt, tailAt + 4).toString("latin1")).toBe("LIST");
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
  });

  it("长度字段大于实际数据(文件被截短)、data 为空、声道数为 0 的三份坏文件=原样返回", () => {
    const truncated = Buffer.from(buildWav({ frames: 2400 }), "base64").subarray(0, 44 + 1500).toString("base64");
    expect(padWavSilenceToSeconds(truncated, 1)).toEqual({ b64: truncated });
    const empty = buildWav({ frames: 0 });
    expect(padWavSilenceToSeconds(empty, 1)).toEqual({ b64: empty });
    const noChannels = Buffer.from(SHORT_WAV, "base64");
    noChannels.writeUInt16LE(0, 22);
    noChannels.writeUInt16LE(0, 32);
    expect(padWavSilenceToSeconds(noChannels.toString("base64"), 1)).toEqual({ b64: noChannels.toString("base64") });
  });

  it("32 位 PCM=也按整帧补零", () => {
    const source = buildWav({ bits: 32, frames: 750 });
    const original = Buffer.from(source, "base64");
    const bytes = Buffer.from(padWavSilenceToSeconds(source, 0.5).b64, "base64");
    expect(bytes.length - original.length).toBe((0.5 - 0.03125) * 24000 * 4);
    expect(allZero(bytes.subarray(original.length))).toBe(true);
  });

  it("带换行的 base64(老式 76 列折行)=照样认得,原数据逐字节保留", () => {
    const folded = SHORT_WAV.replace(/(.{76})/g, "$1\n");
    const bytes = Buffer.from(padWavSilenceToSeconds(folded, 0.5).b64, "base64");
    expectOriginalKept(bytes, SHORT_BYTES);
    expect(bytes.length - SHORT_BYTES.length).toBe((0.5 - 0.03125) * 24000 * 2);
  });

  it.each([
    ["不是 RIFF", "SUQzAAAAAAA="],
    ["不是 base64", "@@not-base64@@"],
    ["空串", ""],
    ["只有文件头 12 字节", Buffer.from("RIFF\x04\x00\x00\x00WAVE", "latin1").toString("base64")],
    ["有 fmt 没有 data", Buffer.concat([SHORT_BYTES.subarray(0, 36)]).toString("base64")],
    ["压缩格式(a-law)", buildWav({ format: 6, frames: 750 })],
    ["扩展头里是别的格式", extensibleWav(6).toString("base64")],
    ["data 长度写成未知(流式文件的 0xFFFFFFFF)", (() => { const wav = Buffer.from(SHORT_WAV, "base64"); wav.writeUInt32LE(0xffffffff, 40); return wav.toString("base64"); })()],
    ["帧字节数与声道位深对不上", (() => { const wav = Buffer.from(SHORT_WAV, "base64"); wav.writeUInt16LE(65535, 32); return wav.toString("base64"); })()],
    ["位深不是整字节", (() => { const wav = Buffer.from(SHORT_WAV, "base64"); wav.writeUInt16LE(12, 34); return wav.toString("base64"); })()],
    ["采样率为 0", (() => { const wav = Buffer.from(SHORT_WAV, "base64"); wav.writeUInt32LE(0, 24); return wav.toString("base64"); })()],
  ])("头不认得(%s)=原样返回", (_label, source) => {
    const result = padWavSilenceToSeconds(source, 13);
    expect(result).toEqual({ b64: source });
    expect(result.b64).toBe(source);
  });

  it("要补的量离谱(采样率写成 4 兆赫)=不补", () => {
    const source = buildWav({ sampleRate: 4_000_000, frames: 10 });
    expect(padWavSilenceToSeconds(source, 13)).toEqual({ b64: source });
  });
});

describe("audioRefMinSeconds(参考至少要有多少秒)", () => {
  it("按三采单镜线取整后的帧数折秒,再加 1 秒余量", () => {
    expect(snapH3LengthFrames(12)).toBe(294);
    expect(audioRefMinSeconds({ duration: 12 })).toBe(294 / 24 + 1);
    expect(audioRefMinSeconds({ duration: 3, durationTarget: 8 })).toBe(snapH3LengthFrames(8) / 24 + 1);
  });

  it("时长缺失=按取整下限(124 帧)算,不出 NaN", () => {
    expect(audioRefMinSeconds({})).toBe(124 / 24 + 1);
    expect(audioRefMinSeconds({ duration: Number.NaN })).toBe(124 / 24 + 1);
  });
});
