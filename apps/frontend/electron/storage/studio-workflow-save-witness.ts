// 工作流窗口保存的镜像证据(磁盘协议 2)。保存包不再带前后镜像的全文,只留清单文件的身份与登记片的顺序投影;
// 这里放投影的编码、包的形状校验,以及读包和逐片验证共用的严格 JSON。
import crypto from "node:crypto";
import path from "node:path";
import { isSafeShardFileName } from "../../lib/storage/studio-workflow-shards";

/** 一个文件的证据:字节摘要、长度与物理身份,不带正文。位置尚不存在时整项为 null。 */
export interface StudioWorkflowSaveWitness {
  readonly sha256: string;
  readonly byteLength: number;
  readonly identity: string | null;
}

/** 一个完整镜像的证据:清单文件的证据,加上登记片按清单次序的投影。 */
export interface StudioWorkflowSaveImageWitness {
  readonly manifest: StudioWorkflowSaveWitness;
  readonly projectionSha256: string;
}

/** 磁盘协议 2 的保存包:只留前后镜像的证据与本次确实新建的片路径。 */
export interface StudioWorkflowSaveWitnessBundle {
  readonly protocol: 2;
  readonly transactionId: string;
  readonly projectId: string;
  readonly projectRoot: string;
  readonly projectIdentity: string;
  readonly shardDirectory: string;
  readonly layoutSignature: string;
  readonly readId: string;
  readonly requestId: string;
  readonly digest: string;
  readonly canonical: { readonly relativePath: string; readonly evidence: StudioWorkflowSaveWitness | null } | null;
  readonly before: StudioWorkflowSaveImageWitness;
  readonly after: StudioWorkflowSaveImageWitness;
  /** 按后清单的登记次序,本次确实独占新建的片;不含保留片和已在盘上的同内容片。 */
  readonly createdShards: readonly string[];
}

const hash = (raw: string) => crypto.createHash("sha256").update(raw, "utf8").digest("hex");
const isIdentity = (value: unknown): value is string => typeof value === "string" && /^\d+:\d+$/.test(value);
const isHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const isLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200 && !value.includes("\0");

export function exact(value: unknown, fields: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      fields.some((field) => !Object.hasOwn(value, field))) throw new Error("Invalid workflow journal envelope fields");
}
export function relative(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value || value.includes("\\") || value.includes("\0") || value.includes(":") ||
      path.isAbsolute(value) || value.split("/").some((part) => !part || part === "." || part === "..")) throw new Error("Invalid workflow journal relative path");
}
const isByteLength = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/**
 * 严格 JSON:在 JSON.parse 的全部语法之外,还拒绝同一个对象里的重复自有键(JSON.parse 对它静默取最后一个)。
 * 先扫一遍结构找重复键——字符串以未转义的引号定界,只有键会被解码——最后整篇交给 JSON.parse 做完整的语法校验并取值。
 * 顶层标量同样交给 JSON.parse。语法错误一律报成本模块的错误,调用方按错误信息认得出是保存日志的问题。
 */
function closingQuote(raw: string, start: number): number {
  for (let cursor = start + 1; cursor < raw.length;) {
    const quote = raw.indexOf('"', cursor);
    if (quote < 0) return -1;
    let back = quote - 1;
    let slashes = 0;
    while (back > start && raw.charCodeAt(back) === 92) { slashes += 1; back -= 1; }
    if (slashes % 2 === 0) return quote + 1;
    cursor = quote + 1;
  }
  return -1;
}

/** 扫一遍结构,遇到重复键就报错;其余语法问题留给最后整篇的 JSON.parse。 */
function assertNoDuplicateKeys(raw: string): void {
  const stack: (Set<string> | null)[] = [];
  let offset = 0;
  while (offset < raw.length) {
    const code = raw.charCodeAt(offset);
    if (code === 34) {
      const end = closingQuote(raw, offset);
      if (end < 0) break;
      // 在 JSON.parse 会接受的文本里,字符串后面(隔着 JSON 空白)紧跟冒号当且仅当它是键
      let next = end;
      while (next < raw.length && (raw.charCodeAt(next) === 32 || raw.charCodeAt(next) === 9 ||
          raw.charCodeAt(next) === 10 || raw.charCodeAt(next) === 13)) next += 1;
      if (raw.charCodeAt(next) === 58) {
        const keys = stack[stack.length - 1];
        if (keys) {
          const key = JSON.parse(raw.slice(offset, end)) as string;
          if (keys.has(key)) throw new Error("Duplicate workflow journal JSON key");
          keys.add(key);
        }
      }
      offset = end;
    } else {
      if (code === 123) stack.push(new Set<string>());
      else if (code === 91) stack.push(null);
      else if (code === 125 || code === 93) stack.pop();
      offset += 1;
    }
  }
}

export function strictStudioWorkflowJson(raw: string): unknown {
  try {
    assertNoDuplicateKeys(raw);
  } catch (error) {
    // 键解码不了只可能是语法坏了;重复键那句原样抛出
    if (!(error instanceof SyntaxError)) throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Invalid workflow journal JSON");
  }
}

/** 一个登记片的信封:严格 JSON、对象、带对象 state,version 等于清单的版本。 */
export function assertStudioWorkflowShardEnvelope(raw: string, version: number): void {
  const envelope = strictStudioWorkflowJson(raw);
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) || !Object.hasOwn(envelope, "state") ||
      !("state" in envelope) || !envelope.state || typeof envelope.state !== "object" || Array.isArray(envelope.state) ||
      !("version" in envelope) || envelope.version !== version) throw new Error("Invalid workflow journal shard envelope");
}

/** 域标记先把投影和别的哈希用途分开;其后每项一行,字符串内的换行由 JSON 转义,编码只序列化一行。 */
const PROJECTION_DOMAIN = "mystudio.workflow.save-image.v2\n";

export interface StudioWorkflowSaveProjectionItem {
  readonly relativePath: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly identity: string | null;
}

/** 登记片按清单次序的顺序投影:域标记之后逐项写入 [relativePath, byteLength, sha256, identity] 与一个换行。 */
export function studioWorkflowSaveProjection(items: Iterable<StudioWorkflowSaveProjectionItem>): string {
  const digest = crypto.createHash("sha256").update(PROJECTION_DOMAIN, "utf8");
  for (const item of items) digest.update(`${JSON.stringify([item.relativePath, item.byteLength, item.sha256, item.identity])}\n`, "utf8");
  return digest.digest("hex");
}

const isShardName = (value: unknown): value is string => typeof value === "string" && isSafeShardFileName(value) && value.endsWith(".json");

function validateWitness(input: unknown, fields: string[], allowMissingIdentity: boolean): void {
  exact(input, fields);
  if (!isHash(input.sha256) || !isByteLength(input.byteLength) ||
      !(isIdentity(input.identity) || allowMissingIdentity && input.identity === null)) throw new Error("Invalid workflow journal file evidence");
}

/** 协议 2 保存包的形状:字段精确、绑定齐全、证据格式合法、新建片路径安全且不重复。不读盘,也不要求盘面等于历史镜像。 */
export function validateStudioWorkflowSaveWitnessBundle(input: unknown): asserts input is StudioWorkflowSaveWitnessBundle {
  exact(input, ["protocol", "transactionId", "projectId", "projectRoot", "projectIdentity", "shardDirectory", "layoutSignature", "readId", "requestId", "digest", "canonical", "before", "after", "createdShards"]);
  if (input.protocol !== 2) throw new Error("Invalid workflow bundle binding");
  validateBinding(input);
  if (input.canonical !== null) {
    exact(input.canonical, ["relativePath", "evidence"]); relative(input.canonical.relativePath);
    const evidence = input.canonical.evidence;
    if (evidence !== null) {
      exact(evidence, ["sha256", "byteLength", "identity"]);
      if (!isHash(evidence.sha256) || !isByteLength(evidence.byteLength) || !isIdentity(evidence.identity)) throw new Error("Invalid canonical journal evidence");
    }
  }
  for (const image of [input.before, input.after]) {
    exact(image, ["manifest", "projectionSha256"]);
    validateWitness(image.manifest, ["sha256", "byteLength", "identity"], image === input.after);
    if (!isHash(image.projectionSha256)) throw new Error("Invalid workflow journal file evidence");
  }
  // 后清单要么字节没变、沿用前清单的身份,要么是新写的、身份为空(两份清单的证据形状上面刚验过)
  exact(input.before, ["manifest", "projectionSha256"]); exact(input.after, ["manifest", "projectionSha256"]);
  const beforeManifest = input.before.manifest as StudioWorkflowSaveWitness;
  const afterManifest = input.after.manifest as StudioWorkflowSaveWitness;
  if (afterManifest.identity !== null && (beforeManifest.identity === null || afterManifest.identity !== beforeManifest.identity ||
      afterManifest.sha256 !== beforeManifest.sha256 || afterManifest.byteLength !== beforeManifest.byteLength)) throw new Error("Invalid workflow journal file evidence");
  if (!Array.isArray(input.createdShards)) throw new Error("Invalid or aliased workflow journal shard");
  const names = new Set<string>();
  for (const name of input.createdShards) {
    relative(name);
    const parts = name.split("/");
    const folded = name.normalize("NFC").toLowerCase();
    // 清单自己不是片:新建片里不许列它
    if (!isShardName(name) || folded === "manifest.json" || (parts.length !== 1 && !(parts.length === 3 && parts[0] === "chapters")) || names.has(folded)) throw new Error("Invalid or aliased workflow journal shard");
    names.add(folded);
  }
}

/** 事务与项目的绑定,协议 1 与协议 2 的包共用。 */
export function validateBinding(input: Record<string, unknown>): void {
  if (typeof input.transactionId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input.transactionId) ||
      !isLabel(input.projectId) || input.projectId.includes("/") || input.projectId.includes("\\") || input.projectId === "." || input.projectId === ".." ||
      typeof input.projectRoot !== "string" || !path.isAbsolute(input.projectRoot) || path.resolve(input.projectRoot) !== input.projectRoot || !isIdentity(input.projectIdentity) ||
      !["studio-workflow", "store/studio-workflow"].includes(input.shardDirectory as string) || typeof input.layoutSignature !== "string" ||
      !isLabel(input.readId) || !isLabel(input.requestId) || !isHash(input.digest)) throw new Error("Invalid workflow bundle binding");
  const layout = strictStudioWorkflowJson(input.layoutSignature);
  if (!Array.isArray(layout) || layout.length !== 2 || !(layout[0] === null || isIdentity(layout[0])) || !Array.isArray(layout[1]) || layout[1].length !== 2) throw new Error("Invalid workflow bundle layout");
  layout[1].forEach((entry: unknown, index: number) => {
    exact(entry, ["shardDirectory", "legacyPath", "shard", "legacy"]);
    const base = index === 0 ? input.projectRoot as string : path.join(input.projectRoot as string, "store");
    const selected = path.join(base, "studio-workflow") === path.join(input.projectRoot as string, input.shardDirectory as string);
    if (entry.shardDirectory !== path.join(base, "studio-workflow") || entry.legacyPath !== path.join(base, "studio-workflow-store.json") ||
        entry.legacy !== null || (selected ? !isIdentity(entry.shard) : entry.shard !== null)) throw new Error("Invalid workflow bundle layout binding");
  });
}

export { hash, isHash, isIdentity };
