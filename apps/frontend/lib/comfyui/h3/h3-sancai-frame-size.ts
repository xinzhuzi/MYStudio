/** AR 阶梯(Note103 法则②:一采~0.52MP/二采~1.2MP 按输入图 AR 开方、全 32 对齐;
 *  判例 16:9=960×544→1440×832、1:1=736²→1088²、竖图镜像;改 16/220/208/206 四处)。
 *  对齐口径=引擎 ResolutionSelector 同款 round(nodes_resolution.py execute:
 *  round(w_ratio*scale/multiple)*multiple);二采档 AR 从一采已对齐值再推
 *  (960/544→1440×832 判例口径——用原始 16:9 直推会得 1472×832 偏一档)。 */
export interface SancaiResolutionLadder {
  /** 一采档宽(16/220 注入) */
  w1: number;
  /** 一采档高 */
  h1: number;
  /** 二采档宽(208/206 注入) */
  w2: number;
  /** 二采档高 */
  h2: number;
}

const SANCAI_STAGE1_PIXELS = 520_000;
const SANCAI_STAGE2_PIXELS = 1_200_000;

export function computeSancaiResolutionLadder(width: number, height: number): SancaiResolutionLadder {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("三采 AR 阶梯需要有效的首帧像素宽高(W×H 均须为正数)");
  }
  const align32 = (value: number) => Math.round(value / 32) * 32;
  const ar = width / height;
  const w1 = align32(Math.sqrt(SANCAI_STAGE1_PIXELS * ar));
  const h1 = align32(Math.sqrt(SANCAI_STAGE1_PIXELS / ar));
  const ar2 = w1 / h1;
  const w2 = align32(Math.sqrt(SANCAI_STAGE2_PIXELS * ar2));
  const h2 = align32(Math.sqrt(SANCAI_STAGE2_PIXELS / ar2));
  return { w1, h1, w2, h2 };
}

/** b64 首帧 → 像素宽高(三采 AR 阶梯推导源;纯函数单测覆盖)。
 *  PNG=固定偏移 IHDR(16-23 字节);JPEG=扫 SOF0/1/2/… 帧 marker(高在先宽在后)。
 *  其余格式/损坏流 → null(调用方拒派发,禁猜尺寸)。 */
export function parseImageSizeFromB64(b64: string): { width: number; height: number } | null {
  const clean = b64.replace(/^data:[^,]*,/, "").replace(/[\r\n]/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const readUInt32BE = (offset: number) => ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
  const readUInt16BE = (offset: number) => (bytes[offset] << 8) | bytes[offset + 1];
  // PNG:89 50 4E 47 + IHDR(宽高各 4 字节大端,偏移 16/20)
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const width = readUInt32BE(16);
    const height = readUInt32BE(20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  // JPEG:FF D8,逐段扫 SOF marker(C0-CF 除 C4/C8/CC)
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      const length = readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = readUInt16BE(offset + 5);
        const width = readUInt16BE(offset + 7);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
        offset += 2;
        continue;
      }
      offset += 2 + length;
    }
  }
  return null;
}
