// 12-01 台词通道任务 R4/R5:英译物料纯函数族(design「接口契约·新文件」)。
// 物料=分镜顶层存盘字段 h3DescEn(StoryboardH3DescEn),来源哈希绑定当前中文
// 画面描述(videoDesc 为空回退 prompt)与动作文本,中文一改即视为过期;
// 翻译一次即存(D6),缺英译禁派发(D7)由派发门(h3-dispatch-gate.ts)执行。
import type { StoryboardItem } from "@/types/studio";
import type { StoryboardH3DescEn, StoryboardShotSemantics } from "@/types/studio-storyboard-types";

/** H3 组装器消费的 shotSemantics 超集(action 非类型字段,组装器同款收窄)。 */
type ShotSemanticsForH3 = StoryboardShotSemantics & { action?: string };

/** 翻译源文本(与 H3 组装器的中文兜底口径逐字同源:h3-shot-video-workflow.ts
 *  buildShotWorkflowFromTemplate/buildShotRefWorkflowFromTemplate 的 description/
 *  action 推导)——哈希绑定的就是组装器将来会替换掉的那两段中文。 */
export function h3DescEnSourceTexts(
  shot: Pick<StoryboardItem, "videoDesc" | "prompt" | "shotSemantics" | "sound">,
): { videoDesc: string; action: string; sound: string } {
  const videoDesc = shot.videoDesc.trim() || shot.prompt.trim();
  const semantics = shot.shotSemantics as ShotSemanticsForH3 | undefined;
  const action = semantics?.action || [semantics?.actionIn, semantics?.actionOut].filter(Boolean).join(" ");
  return { videoDesc, action, sound: (shot.sound ?? "").trim() };
}

/** 物料过期判定用的哈希输入(sound 为空不进键=旧两项物料的哈希保持不变,不判过期)。 */
export function h3DescEnHashInput(shot: Parameters<typeof h3DescEnSourceTexts>[0]): { videoDesc: string; action: string; sound?: string } {
  const texts = h3DescEnSourceTexts(shot);
  return texts.sound ? texts : { videoDesc: texts.videoDesc, action: texts.action };
}

// ── 同步 SHA-256 ────────────────────────────────────────────────────────────────
// resolveShotH3DescEn 与派发门(h3-dispatch-gate.ts)是同步消费点,canonical-json
// 的 sha256Text 走 async crypto.subtle 无法在同步路径复用;本实现与其同算法同输出
// (标准 FIPS 180-4),h3-desc-en.test.ts 以「对同一中文源两函数逐字相等」跨验钉死。

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexSync(text: string): string {
  const data = new TextEncoder().encode(text);
  const bitLength = data.length * 8;
  const paddedLength = (((data.length + 8) >> 6) + 1) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 2 ** 32));
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15]! >>> 7) | (w[i - 15]! << 25)) ^ ((w[i - 15]! >>> 18) | (w[i - 15]! << 14)) ^ (w[i - 15]! >>> 3);
      const s1 = ((w[i - 2]! >>> 17) | (w[i - 2]! << 15)) ^ ((w[i - 2]! >>> 19) | (w[i - 2]! << 13)) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e;
      e = (d + t1) >>> 0;
      d = c; c = b; b = a;
      a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((word) => word.toString(16).padStart(8, "0")).join("");
}

/** 中文源哈希(= sha256Text(JSON.stringify(h3DescEnHashInput(shot))),与
 *  canonical-json sha256Text 同算法同输出;同步实现供同步消费点复用)。
 *  async/sync 两入口同一份哈希输入(h3DescEnHashInput),禁止分叉。 */
export async function h3DescEnSourceSha256(
  shot: Pick<StoryboardItem, "videoDesc" | "prompt" | "shotSemantics" | "sound">,
): Promise<string> {
  return sha256HexSync(JSON.stringify(h3DescEnHashInput(shot)));
}

function sourceSha256Sync(shot: Pick<StoryboardItem, "videoDesc" | "prompt" | "shotSemantics" | "sound">): string {
  return sha256HexSync(JSON.stringify(h3DescEnHashInput(shot)));
}

/** 物料有效性解析(仅当 sourceSha256 匹配当前中文源才返回;缺物料/中文已改
 *  =undefined,派发门据此拦,组装器据此回落中文)。同步纯函数。 */
export function resolveShotH3DescEn(
  shot: Pick<StoryboardItem, "videoDesc" | "prompt" | "shotSemantics" | "sound" | "h3DescEn">,
): StoryboardH3DescEn | undefined {
  const material = shot.h3DescEn;
  if (!material) return undefined;
  return material.sourceSha256 === sourceSha256Sync(shot) ? material : undefined;
}

/** 含中文字符或全角标点(design 正则 \u3400-\u9fff + \uff00-\uffef)。 */
export function hasCjk(text: string): boolean {
  return /[\u3400-\u9fff\uff00-\uffef]/.test(text);
}

/** 翻译系统提示词(逐字照 design「翻译提示词」;1201 U-A5/U-A6 追加音效写法约束)。 */
export const H3_DESC_EN_SYSTEM_PROMPT =
  "你是影视分镜的英文提示词译者。把给定的中文画面描述、角色动作与音效说明逐句忠实译成英文:不增删信息,不改景别与运镜,保留锚点(人物、人数、位置、道具及其归属),不翻译台词;人名用拼音并保持前后一致。音效(sound)只描述声音本身(声景类型、远近、强弱、疏密),不写出发生声音的物件——画面里有什么由画面描述决定,音效译文不得引入新的可见物件。只输出 JSON 对象,形如 {\"videoDesc\":\"…\",\"action\":\"…\",\"sound\":\"…\"}。";

const PARSE_ERROR = "英文画面描述翻译产出不合规(非 JSON、为空或含中文)";

/** 模型产出校验:JSON.parse 失败、缺键、videoDesc 为空、任一值含中文→抛错;
 *  action 源为空时允许空串。 */
export function parseH3DescEnOutput(raw: string): { videoDesc: string; action: string; sound: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(PARSE_ERROR);
  }
  if (
    typeof parsed !== "object" || parsed === null
    || !("videoDesc" in parsed) || !("action" in parsed)
    || typeof (parsed as Record<string, unknown>).videoDesc !== "string"
    || typeof (parsed as Record<string, unknown>).action !== "string"
  ) {
    throw new Error(PARSE_ERROR);
  }
  const videoDesc = ((parsed as Record<string, unknown>).videoDesc as string).trim();
  const action = (parsed as Record<string, unknown>).action as string;
  // sound 缺键=旧产出/源为空,按空串兼容(可选键,不强制)
  const soundRaw = (parsed as Record<string, unknown>).sound;
  const sound = typeof soundRaw === "string" ? soundRaw.trim() : "";
  if (!videoDesc || hasCjk(videoDesc) || hasCjk(action) || hasCjk(sound)) throw new Error(PARSE_ERROR);
  return { videoDesc, action, sound };
}

/** 翻译与落字段的依赖注入面(生产=aiManager.text + updateStoryboard,两出视频
 *  入口共用 defaultEnsureDeps;测试=桩)。 */
export interface EnsureShotH3DescEnDeps {
  translate: (shot: StoryboardItem) => Promise<string>;
  persist: (shotId: string, value: StoryboardH3DescEn) => void;
  now?: () => number;
}

function wrapMessage(prefix: string, error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`${prefix}${message}`);
}

/** 缺/过期→忠实翻译一次→算来源哈希→persist→返回带 h3DescEn 的 shot;
 *  物料有效→原样返回。任一步失败抛错(文案以「英文画面描述」开头),
 *  h3DescEn 不落半截(persist 抛错=写入失败上抛)。 */
export async function ensureShotH3DescEn(
  shot: StoryboardItem,
  deps: EnsureShotH3DescEnDeps,
): Promise<StoryboardItem> {
  if (resolveShotH3DescEn(shot)) return shot;
  let raw: string;
  try {
    raw = await deps.translate(shot);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message.startsWith("英文画面描述") ? message : `英文画面描述翻译失败:${message}`);
  }
  const parsed = parseH3DescEnOutput(raw);
  const value: StoryboardH3DescEn = {
    videoDesc: parsed.videoDesc,
    action: parsed.action,
    ...(parsed.sound ? { sound: parsed.sound } : {}),
    sourceSha256: sourceSha256Sync(shot),
    origin: "auto",
    updatedAt: (deps.now ?? (() => Date.now()))(),
  };
  try {
    deps.persist(shot.id, value);
  } catch (error) {
    throw wrapMessage("英文画面描述写入失败:", error);
  }
  return { ...shot, h3DescEn: value };
}
