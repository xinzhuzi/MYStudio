// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";
import { strictStudioWorkflowJson } from "./studio-workflow-save-witness";

// 同一次改动（只切同章的节拍切点吸附）在登记规模相差十倍的两份库上，保存包的字节数只许差固定字段的位数。
// 保存包只留前后镜像的摘要和本次新建的片路径；完整清单仍整份落盘，它的字节数另记、不在这里设阈。
const fixtures = createStorageTestFixtures();
const ownedProjects: string[] = [];
const ownedLocations: (() => Record<string, string>)[] = [];
afterEach(() => {
  const state = globalThis as typeof globalThis & { [key: symbol]: Map<string, unknown> | undefined };
  const protectedProjects = state[Symbol.for("mystudio.studio-workflow-protected-projects")];
  for (const projectId of ownedProjects.splice(0)) protectedProjects?.delete(projectId);
  const authorityKey = Symbol.for("mystudio.studio-workflow-journal-authorities");
  const authorities = (globalThis as typeof globalThis & { [authorityKey]?: Set<WeakRef<() => Record<string, string>>> })[authorityKey];
  const owned = ownedLocations.splice(0);
  for (const reference of authorities ?? []) {
    const locations = reference.deref();
    if (locations && owned.includes(locations)) authorities?.delete(reference);
  }
});

const MAX_BUNDLE_GROWTH_BYTES = 256;
const sha256 = (bytes: string | Buffer) => crypto.createHash("sha256").update(bytes).digest("hex");

interface Measurement {
  root: string;
  addedShard: string;
  bundleBytes: number;
  manifestBytes: number;
}

/** 一个活动章加若干普通章的小库:core 里只有一个开关。同样的 label 之外一切相同,同一次改动在不同根上算出同一个片名。 */
function buildToggleLibrary(label: string, count: number) {
  const root = fs.realpathSync(fixtures.makeDir("workflow-save-bundle-size-"));
  const shardRoot = path.join(root, "store/studio-workflow");
  fs.mkdirSync(shardRoot, { recursive: true });
  const version = 10;
  const activeChapterId = "chapter-001";
  const oldCore = "core-11111111.json";
  const shards = [oldCore];
  const chapterIndex = [{ id: activeChapterId, index: 1, title: "Active" }];
  const shard = (name: string, state: unknown) => fs.writeFileSync(path.join(shardRoot, name), JSON.stringify({ state, version }), { flag: "wx" });
  shard(oldCore, { activeChapterId, workflowConfig: { beatSnapEnabled: false } });
  for (let index = 2; index <= count; index += 1) {
    const id = `chapter-${String(index).padStart(3, "0")}`;
    const chapter = { id, index, title: id };
    const name = `chapters/${id}/novel-chapters-001-11111111.json`;
    chapterIndex.push(chapter);
    shards.push(name);
    fs.mkdirSync(path.dirname(path.join(shardRoot, name)), { recursive: true });
    shard(name, { novelChapters: [{ ...chapter, sourceText: "x".repeat(1024) }] });
  }
  expect(shards).toHaveLength(count);
  const manifestPath = path.join(shardRoot, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify({
    layout: "studio-workflow-shards-v1", version, shards, chapterIndex, activeChapterId,
  }), { flag: "wx" });
  const projectId = `size-${label}`;
  ownedProjects.push(projectId);
  const allLocations = () => ({ [projectId]: root });
  ownedLocations.push(allLocations);
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const makeService = () => createStudioWorkflowMainSaveService({
    gate: createStudioWorkflowProjectGate(allLocations), allLocations,
  });
  return { root, shardRoot, manifestPath, activeChapterId, oldCore, shards, chapterIndex, projectId, owner, makeService };
}

/** 读窗口、把开关拨成开、原样保存回去 */
async function toggleSave(library: ReturnType<typeof buildToggleLibrary>, requestId: string) {
  const service = library.makeService();
  const read = await service.read({ projectId: library.projectId, readId: `${requestId}-read` }, library.owner);
  const value = JSON.parse(read.value!);
  value.state.workflowConfig.beatSnapEnabled = true;
  return service.save({
    protocol: 1, projectId: library.projectId, readId: read.readId, sourceToken: read.sourceToken!, requestId,
    predecessorRequestId: null, value: JSON.stringify(value),
  }, library.owner);
}

async function saveSingleShardChange(label: string, count: number): Promise<Measurement> {
  const { root, shardRoot, manifestPath, activeChapterId, oldCore, shards, chapterIndex, projectId, owner, makeService } = buildToggleLibrary(label, count);
  const oldHashes = shards.map((name) => sha256(fs.readFileSync(path.join(shardRoot, name))));
  const service = makeService();
  const readId = "size-read";
  const read = await service.read({ projectId, readId }, owner);
  expect(read.activeChapterId).toBe(activeChapterId);
  const value = JSON.parse(read.value!);
  expect(value.state.workflowConfig.beatSnapEnabled).toBe(false);
  value.state.workflowConfig.beatSnapEnabled = true;
  const requestId = "size-save";
  const receipt = await service.save({
    protocol: 1, projectId, readId, sourceToken: read.sourceToken!, requestId,
    predecessorRequestId: null, value: JSON.stringify(value),
  }, owner);
  expect(receipt.status).toBe("published");

  const journal = JSON.parse(fs.readFileSync(path.join(root, ".studio-workflow-save-journal.json"), "utf8"));
  expect(journal.phase).toBe("committed");
  expect(journal.bundleFile).toBe(`.studio-workflow-save-bundles/${journal.transactionId}.json`);
  const bundleBytes = fs.readFileSync(path.join(root, journal.bundleFile));
  expect(sha256(bundleBytes)).toBe(journal.bundleSha256);
  const bundle = JSON.parse(bundleBytes.toString("utf8"));
  expect(bundle.transactionId).toBe(journal.transactionId);
  expect(bundle.requestId).toBe(requestId);
  const afterManifest = fs.readFileSync(manifestPath);
  const after = JSON.parse(afterManifest.toString("utf8"));
  expect(after.chapterIndex).toEqual(chapterIndex);
  const added = after.shards.filter((name: string) => !shards.includes(name));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatch(/^core-[0-9a-f]{8}\.json$/);
  expect(shards.filter((name) => !after.shards.includes(name))).toEqual([oldCore]);
  expect(shards.map((name) => sha256(fs.readFileSync(path.join(shardRoot, name))))).toEqual(oldHashes);
  const readBack = await makeService().read({ projectId, readId: "size-readback" }, owner);
  expect(JSON.parse(readBack.value!)).toEqual(value);
  return { root, addedShard: added[0], bundleBytes: bundleBytes.length, manifestBytes: afterManifest.length };
}

it("保存包不随登记规模增长：同一次改单片在十倍规模的库上字节数相当", async () => {
  const small = await saveSingleShardChange("small", 10);
  const large = await saveSingleShardChange("large", 100);
  expect(small.root).toHaveLength(large.root.length);
  expect(large.addedShard).toBe(small.addedShard);
  const growth = Math.abs(large.bundleBytes - small.bundleBytes);
  expect(growth, `10 片的保存包 ${small.bundleBytes} 字节，100 片的 ${large.bundleBytes} 字节（清单另计 ${small.manifestBytes} / ${large.manifestBytes} 字节）`)
    .toBeLessThanOrEqual(MAX_BUNDLE_GROWTH_BYTES);
}, 30_000);

// ─── 计划片名撞上盘上已有的文件 ───
// 撞名沿用的字节与全新片过同一道严格校验:未登记的孤儿片即使普通 JSON.parse 读出来与计划等价,带重复键也不许被登记进清单;
// 字节合规的孤儿照旧沿用,不重写,物理身份不变。
it("计划片名撞上带重复键的未登记孤儿片：拒绝登记，盘面一字节不动", async () => {
  const honest = await saveSingleShardChange("honest", 3);
  const plannedRaw = fs.readFileSync(path.join(honest.root, shardDirectory, honest.addedShard), "utf8");
  // 普通解析读出来与计划字节等价,只是把 version 键写了两遍
  const duplicated = `${plannedRaw.trimEnd().slice(0, -1)},"version":${JSON.parse(plannedRaw).version}}`;
  expect(JSON.parse(duplicated)).toEqual(JSON.parse(plannedRaw));
  const library = buildToggleLibrary("orphan-duplicate", 3);
  const orphan = path.join(library.shardRoot, honest.addedShard);
  fs.writeFileSync(orphan, duplicated, { flag: "wx" });
  const manifestBefore = sha256(fs.readFileSync(library.manifestPath));
  // 公开保存接口把预检失败作为未发布回执交回
  const receipt = await toggleSave(library, "orphan-duplicate-save");
  expect(receipt).toMatchObject({ status: "not-published", durable: false });
  expect(receipt.reason).toMatch(/Duplicate workflow journal JSON key/);
  expect(fs.existsSync(path.join(library.root, journalName))).toBe(false);
  expect(sha256(fs.readFileSync(library.manifestPath))).toBe(manifestBefore);
  expect(fs.readFileSync(orphan, "utf8")).toBe(duplicated);
}, 30_000);

it("计划片名撞上合规的未登记孤儿片：照旧沿用，不重写、物理身份不变", async () => {
  const honest = await saveSingleShardChange("honest-retained", 3);
  const plannedRaw = fs.readFileSync(path.join(honest.root, shardDirectory, honest.addedShard), "utf8");
  const library = buildToggleLibrary("orphan-retained", 3);
  const orphan = path.join(library.shardRoot, honest.addedShard);
  fs.writeFileSync(orphan, plannedRaw, { flag: "wx" });
  const identity = physicalId(orphan);
  expect(await toggleSave(library, "orphan-retained-save")).toMatchObject({ status: "published" });
  expect(physicalId(orphan)).toBe(identity);
  const journal = JSON.parse(fs.readFileSync(path.join(library.root, journalName), "utf8"));
  expect(journal.phase).toBe("committed");
  expect(JSON.parse(fs.readFileSync(path.join(library.root, journal.bundleFile), "utf8")).createdShards).toEqual([]);
}, 30_000);

// ─── 协议 2 的独立夹具 ───
// 不调用任何产品写入器:在每个用例里现场按协议 2 编码保存包,证据与投影按本文件自己的写法算,绑定真实根与物理身份,
// 再走公开 .read() 触发项目门,钉住各阶段的恢复、崩溃后的严格验证与终态对坏包的拒绝。
const journalName = ".studio-workflow-save-journal.json";
const bundlesName = ".studio-workflow-save-bundles";
const shardDirectory = "store/studio-workflow";
/** 文件身份按 64 位精确读(与产品同一个读法,1225)。 */
const physicalId = (target: string) => { const { dev, ino } = fs.statSync(target, { bigint: true }); return `${dev}:${ino}`; };
type ProjectionItem = [string, number, string, string | null];
/** 与协议规定相同、但在这里独立写一遍的编码:域标记之后逐项 [路径, 字节数, sha256, 身份] 加换行。 */
const projection = (items: ProjectionItem[]) => {
  const digest = crypto.createHash("sha256").update("mystudio.workflow.save-image.v2\n");
  for (const item of items) digest.update(`${JSON.stringify(item)}\n`);
  return digest.digest("hex");
};
const fileEvidence = (target: string) => { const bytes = fs.readFileSync(target); return { sha256: sha256(bytes), byteLength: bytes.length }; };

interface WitnessFixtureOptions {
  phase: string;
  disk: "before" | "after" | "later";
  finalPhase?: string;
  error?: RegExp;
  /** 章片本身就是带重复键的文本(字节如实记进证据) */
  duplicateKeyShard?: boolean;
  /** 取完证据后把章片换成字节相同、身份不同的文件 */
  sameBytesNewIdentity?: boolean;
  /** 取完证据后把清单换成字节相同、身份不同的文件 */
  sameBytesNewManifest?: boolean;
  /** 前后清单字节相同:后镜像沿用前清单的身份,投影与前像相同,没有新建片 */
  unchangedManifest?: boolean;
  /** 前像的投影按登记的逆序算 */
  reversedOrder?: boolean;
  /** 后清单登记了它、文件却不在 */
  missingCreatedShard?: boolean;
  /** 覆盖包里声明的新建片 */
  createdShards?: string[];
  /** 覆盖后清单的登记 */
  manifestShards?: string[];
  /** 写包之前对包做坏(调用方负责让日志里的哈希与改坏的包一致) */
  corrupt?: (bundle: Record<string, unknown>) => void;
}

function makeWitnessFixture(options: WitnessFixtureOptions) {
  const root = fs.realpathSync(fixtures.makeDir("workflow-v2-independent-"));
  const projectId = `v2-probe-${crypto.randomUUID()}`;
  ownedProjects.push(projectId);
  const transactionId = crypto.randomUUID();
  const shardRoot = path.join(root, shardDirectory);
  const chapterPath = "chapters/chapter-a/novel-chapters-001-11111111.json";
  const chapter = { id: "chapter-a", index: 1, title: "A" };
  const chapterRaw = options.duplicateKeyShard
    ? `{"version":10,"state":{"novelChapters":[{"id":"chapter-a","index":1,"title":"A","sourceText":"synthetic"}]},"state":{"x":1}}`
    : JSON.stringify({ version: 10, state: { novelChapters: [{ ...chapter, sourceText: "synthetic" }] } });
  const variants = {
    before: { file: "core-11111111.json", marker: "before" },
    after: { file: "core-22222222.json", marker: "after" },
    later: { file: "core-33333333.json", marker: "later" },
  };
  const rawCore = ({ marker }: { marker: string }) => JSON.stringify({ version: 10, state: { activeChapterId: chapter.id, fixtureMarker: marker } });
  const rawManifest = ({ file }: { file: string }, shards = [chapterPath, file]) => JSON.stringify({
    layout: "studio-workflow-shards-v1", version: 10, shards, chapterIndex: [chapter], activeChapterId: chapter.id,
  });
  const manifestPath = path.join(shardRoot, "manifest.json");
  const chapterFile = path.join(shardRoot, chapterPath);
  fs.mkdirSync(path.dirname(chapterFile), { recursive: true });
  fs.mkdirSync(path.join(root, bundlesName));
  fs.writeFileSync(chapterFile, chapterRaw, { flag: "wx" });
  for (const variant of Object.values(variants)) fs.writeFileSync(path.join(shardRoot, variant.file), rawCore(variant), { flag: "wx" });
  fs.writeFileSync(manifestPath, rawManifest(variants.before), { flag: "wx" });

  const chapterEvidence = fileEvidence(chapterFile);
  const beforeCore = fileEvidence(path.join(shardRoot, variants.before.file));
  const afterManifestRaw = options.unchangedManifest ? rawManifest(variants.before) : rawManifest(variants.after, options.manifestShards);
  const chapterItem: ProjectionItem = [chapterPath, chapterEvidence.byteLength, chapterEvidence.sha256, physicalId(chapterFile)];
  const beforeItem: ProjectionItem = [variants.before.file, beforeCore.byteLength, beforeCore.sha256, physicalId(path.join(shardRoot, variants.before.file))];
  const createdShards = options.unchangedManifest ? [] : options.createdShards ?? [variants.after.file];
  const afterCoreEvidence = fileEvidence(path.join(shardRoot, variants.after.file));
  const afterItem: ProjectionItem = [variants.after.file, afterCoreEvidence.byteLength, afterCoreEvidence.sha256, null];
  const beforeManifest = { ...fileEvidence(manifestPath), identity: physicalId(manifestPath) };
  const layoutSignature = JSON.stringify([physicalId(path.join(root, "store")), [root, path.join(root, "store")].map((base) => ({
    shardDirectory: path.join(base, "studio-workflow"),
    legacyPath: path.join(base, "studio-workflow-store.json"),
    shard: base === root ? null : physicalId(shardRoot),
    legacy: null,
  }))]);
  const bundle: Record<string, unknown> = {
    protocol: 2, transactionId, projectId, projectRoot: root, projectIdentity: physicalId(root),
    shardDirectory, layoutSignature, readId: "v2-fixture", requestId: transactionId, digest: sha256("v2-fixture"),
    canonical: null,
    before: { manifest: beforeManifest,
      projectionSha256: projection(options.reversedOrder ? [beforeItem, chapterItem] : [chapterItem, beforeItem]) },
    after: options.unchangedManifest
      ? { manifest: beforeManifest, projectionSha256: projection([chapterItem, beforeItem]) }
      : { manifest: { sha256: sha256(afterManifestRaw), byteLength: Buffer.byteLength(afterManifestRaw), identity: null },
        projectionSha256: projection([chapterItem, afterItem]) },
    createdShards,
  };
  options.corrupt?.(bundle);
  const bundleFile = `${bundlesName}/${transactionId}.json`;
  const bundleRaw = JSON.stringify(bundle);
  fs.writeFileSync(path.join(root, bundleFile), bundleRaw, { flag: "wx" });
  fs.writeFileSync(path.join(root, journalName), JSON.stringify({
    protocol: 2, transactionId, projectId, projectIdentity: bundle.projectIdentity, phase: options.phase,
    bundleFile, bundleSha256: sha256(bundleRaw),
  }), { flag: "wx" });
  if (options.sameBytesNewIdentity) {
    const copy = `${chapterFile}.copy`;
    fs.copyFileSync(chapterFile, copy); fs.renameSync(copy, chapterFile);
  }
  if (options.missingCreatedShard) fs.rmSync(path.join(shardRoot, variants.after.file));
  if (options.disk !== "before") {
    // 盘面清单:后像用后清单,后来的盘面用登记 later 片的清单
    const pending = path.join(root, "next-manifest.json");
    fs.writeFileSync(pending, options.disk === "after" ? afterManifestRaw : rawManifest(variants[options.disk]), { flag: "wx" });
    fs.renameSync(pending, manifestPath);
  }
  if (options.sameBytesNewManifest) {
    const copy = `${manifestPath}.copy`;
    fs.copyFileSync(manifestPath, copy); fs.renameSync(copy, manifestPath);
  }

  const unchangedPaths = [bundleFile, `${shardDirectory}/manifest.json`, `${shardDirectory}/${chapterPath}`,
    ...Object.values(variants).map(({ file }) => `${shardDirectory}/${file}`)];
  const hash = (relative: string) => (fs.existsSync(path.join(root, relative)) ? sha256(fs.readFileSync(path.join(root, relative))) : "absent");
  const journal = () => JSON.parse(fs.readFileSync(path.join(root, journalName), "utf8")) as Record<string, unknown>;
  const allLocations = () => ({ [projectId]: root });
  ownedLocations.push(allLocations);
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const read = () => createStudioWorkflowMainSaveService({
    gate: createStudioWorkflowProjectGate(allLocations), allLocations,
  }).read({ projectId, readId: "verify-v2" }, owner);
  return { root, unchangedPaths, hash, journal, read };
}

const settles: (WitnessFixtureOptions & { name: string })[] = [
  { name: "prepared 日志配前像盘面：收为 aborted", phase: "prepared", disk: "before", finalPhase: "aborted" },
  { name: "commit-ready 日志配前像盘面：收为 aborted", phase: "commit-ready", disk: "before", finalPhase: "aborted" },
  { name: "commit-ready 日志配后像盘面：收为 committed", phase: "commit-ready", disk: "after", finalPhase: "committed" },
  { name: "prepared 日志配后像盘面：后像优先，收为 committed", phase: "prepared", disk: "after", finalPhase: "committed" },
  { name: "commit-ready 日志配前后相同的盘面：清单身份对得上，收为 committed", phase: "commit-ready", disk: "before", unchangedManifest: true, finalPhase: "committed" },
  { name: "committed 日志可读后来的合法盘面且不改日志", phase: "committed", disk: "later", finalPhase: "committed" },
  { name: "aborted 日志可读后来的合法盘面且不改日志", phase: "aborted", disk: "later", finalPhase: "aborted" },
];
// 除应变的日志阶段外,包、清单和各片逐件哈希都不变
it.each(settles)("协议 2 独立夹具 · $name", async (fixture) => {
  const { unchangedPaths, hash, journal, read } = makeWitnessFixture(fixture);
  const originalJournal = journal();
  const originalJournalHash = hash(journalName);
  const originalHashes = unchangedPaths.map(hash);
  const response = await read();
  expect(JSON.parse(response.value!).state.fixtureMarker).toBe(fixture.disk);
  expect(journal()).toEqual({ ...originalJournal, phase: fixture.finalPhase });
  if (fixture.finalPhase === fixture.phase) expect(hash(journalName)).toBe(originalJournalHash);
  expect(unchangedPaths.map(hash)).toEqual(originalHashes);
}, 5_000);

const refusals: (WitnessFixtureOptions & { name: string })[] = [
  { name: "待处理日志遇既非前像也非后像的盘面", phase: "commit-ready", disk: "later", error: /matches neither complete image/ },
  { name: "后清单登记了它、片文件却不在", phase: "commit-ready", disk: "after", missingCreatedShard: true, error: /matches neither complete image/ },
  { name: "包声明的新建片不在后清单里", phase: "commit-ready", disk: "after", createdShards: ["core-99999999.json"], error: /matches neither complete image/ },
  { name: "片与证据相符但带重复键：崩溃后的严格验证拒绝", phase: "prepared", disk: "before", duplicateKeyShard: true, error: /matches neither complete image/ },
  { name: "片字节相同但换了身份：前像不再匹配", phase: "prepared", disk: "before", sameBytesNewIdentity: true, error: /matches neither complete image/ },
  { name: "清单字节相同但换了身份：前像不再匹配", phase: "prepared", disk: "before", sameBytesNewManifest: true, error: /matches neither complete image/ },
  { name: "清单字节相同但换了身份：沿用前清单身份的后像不再匹配", phase: "commit-ready", disk: "before", unchangedManifest: true, sameBytesNewManifest: true, error: /matches neither complete image/ },
  { name: "前像投影不按登记次序", phase: "prepared", disk: "before", reversedOrder: true, error: /matches neither complete image/ },
  { name: "后清单登记了两个只差大小写的片名", phase: "commit-ready", disk: "after", manifestShards: ["chapters/chapter-a/novel-chapters-001-11111111.json", "chapters/chapter-a/Novel-Chapters-001-11111111.json"], error: /matches neither complete image/ },
];
// 拒绝时现场一字节不动,日志留在原阶段
it.each(refusals)("协议 2 独立夹具 · $name：拒绝", async (fixture) => {
  const { unchangedPaths, hash, journal, read } = makeWitnessFixture(fixture);
  const originalJournal = journal();
  const originalJournalHash = hash(journalName);
  const originalHashes = unchangedPaths.map(hash);
  await expect(read()).rejects.toThrow(fixture.error!);
  expect(journal()).toEqual(originalJournal);
  expect(hash(journalName)).toBe(originalJournalHash);
  expect(unchangedPaths.map(hash)).toEqual(originalHashes);
}, 5_000);

// 逐片比对期间清单也不能变:读完各片要回头再核一遍清单,字节与物理身份都得还是开头那一份。
// 这里在章片读完的那一刻把清单换成字节相同、身份不同的文件。
it("协议 2 独立夹具 · 比对各片的途中清单被换掉：这一像不再匹配，拒绝并保留现场", async () => {
  const { root, unchangedPaths, hash, journal, read } = makeWitnessFixture({ phase: "prepared", disk: "before" });
  const originalJournal = journal();
  const originalJournalHash = hash(journalName);
  const originalHashes = unchangedPaths.map(hash);
  const manifest = path.join(root, shardDirectory, "manifest.json");
  const chapter = path.join(root, shardDirectory, "chapters/chapter-a/novel-chapters-001-11111111.json");
  const descriptors = new Map<number, string>();
  const open = fs.openSync, close = fs.closeSync;
  let swapped = false;
  try {
    vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof fs.openSync>) => { const descriptor = open(...args); descriptors.set(descriptor, String(args[0])); return descriptor; });
    vi.spyOn(fs, "closeSync").mockImplementation((descriptor) => {
      const target = descriptors.get(descriptor);
      descriptors.delete(descriptor);
      const closed = close(descriptor);
      if (!swapped && target === chapter) {
        swapped = true;
        const copy = `${manifest}.copy`;
        fs.copyFileSync(manifest, copy); fs.renameSync(copy, manifest);
      }
      return closed;
    });
    await expect(read()).rejects.toThrow(/matches neither complete image/);
  } finally { vi.restoreAllMocks(); }
  expect(swapped).toBe(true);
  expect(journal()).toEqual(originalJournal);
  expect(hash(journalName)).toBe(originalJournalHash);
  expect(unchangedPaths.map(hash)).toEqual(originalHashes);
}, 5_000);

const corruptions: { name: string; corrupt: (bundle: Record<string, unknown>) => void; error: RegExp }[] = [
  { name: "新建片路径逃出项目", corrupt: (bundle) => { bundle.createdShards = ["../escape.json"]; }, error: /Invalid workflow journal relative path/ },
  { name: "后镜像投影不是摘要", corrupt: (bundle) => { (bundle.after as Record<string, unknown>).projectionSha256 = "\ud800"; }, error: /Invalid workflow journal file evidence/ },
  { name: "前镜像清单没有身份", corrupt: (bundle) => { (bundle.before as { manifest: Record<string, unknown> }).manifest.identity = null; }, error: /Invalid workflow journal file evidence/ },
  { name: "多出一个带全文的字段", corrupt: (bundle) => { bundle.before = { ...(bundle.before as object), shards: [] }; }, error: /Invalid workflow journal envelope fields/ },
  { name: "新建片里列了清单自己", corrupt: (bundle) => { bundle.createdShards = ["manifest.json"]; }, error: /Invalid or aliased workflow journal shard/ },
  // 第二个名只差大小写、后缀仍是 .json:只有折叠去重这一项拦得住它
  { name: "新建片里有两个只差大小写的片名", corrupt: (bundle) => { bundle.createdShards = ["core-22222222.json", "Core-22222222.json"]; }, error: /Invalid or aliased workflow journal shard/ },
  { name: "后清单字节变了却带着前清单的身份", corrupt: (bundle) => {
    (bundle.after as { manifest: Record<string, unknown> }).manifest.identity = (bundle.before as { manifest: { identity: string } }).manifest.identity;
  }, error: /Invalid workflow journal file evidence/ },
];
// 终态只校验包的形状与绑定,不与盘面比;形状坏了即使外层哈希跟着改过也要拒绝
it.each(corruptions)("协议 2 独立夹具 · 终态包形状坏了（$name）：外层哈希跟着改过也拒绝", async ({ corrupt, error }) => {
  const { unchangedPaths, hash, journal, read } = makeWitnessFixture({ phase: "committed", disk: "after", corrupt });
  const originalJournalHash = hash(journalName);
  const originalHashes = unchangedPaths.map(hash);
  await expect(read()).rejects.toThrow(error);
  expect(hash(journalName)).toBe(originalJournalHash); expect(journal().phase).toBe("committed");
  expect(unchangedPaths.map(hash)).toEqual(originalHashes);
}, 5_000);

// ─── 严格 JSON 的新旧对拍 ───
// 协议 1 时期的逐字符扫描器,逐字留在这里作参照:新实现对同一批文本的接受与否必须与它一致,接受时返回值相等。
function referenceStrictJson(raw: string): unknown {
  let offset = 0;
  const space = () => { while (/\s/.test(raw[offset] ?? "") && offset < raw.length) offset += 1; };
  const string = (): string => {
    const start = offset++;
    while (offset < raw.length) {
      const char = raw[offset++];
      if (char === "\\") offset += 1;
      else if (char === '"') return JSON.parse(raw.slice(start, offset)) as string;
    }
    throw new Error("Unterminated workflow journal JSON string");
  };
  const value = (): void => {
    space();
    if (raw[offset] === '"') { string(); return; }
    if (raw[offset] === "{" || raw[offset] === "[") {
      const object = raw[offset++] === "{";
      const close = object ? "}" : "]";
      const keys = new Set<string>();
      space();
      if (raw[offset] === close) { offset += 1; return; }
      for (;;) {
        space();
        if (object) {
          if (raw[offset] !== '"') throw new Error("Invalid workflow journal object");
          const key = string();
          if (keys.has(key)) throw new Error("Duplicate workflow journal JSON key");
          keys.add(key); space();
          if (raw[offset++] !== ":") throw new Error("Invalid workflow journal JSON colon");
        }
        value(); space();
        if (raw[offset] === close) { offset += 1; return; }
        if (raw[offset++] !== ",") throw new Error("Invalid workflow journal JSON separator");
      }
    }
    const start = offset;
    while (offset < raw.length && !/[\s,}\]]/.test(raw[offset])) offset += 1;
    if (offset === start) throw new Error("Invalid workflow journal JSON value");
    JSON.parse(raw.slice(start, offset));
  };
  value(); space();
  if (offset !== raw.length) throw new Error("Trailing workflow journal JSON data");
  return JSON.parse(raw);
}
const accepts = (parse: (raw: string) => unknown, raw: string) => { try { parse(raw); return true; } catch { return false; } };
const texts: [string, string][] = [
  ["空对象", "{}"], ["带空白", " {\"a\" :\t\n\r 1 , \"b\" : [ true , null ] } "], ["数组", "[1,\"x\",{\"c\":[]}]"], ["顶层标量", "1"], ["顶层字符串", "\"x\""],
  ["键里有转义引号", "{\"a\\\"b\":1,\"c\\\"d\":2}"], ["值字符串里像重复键", "{\"k\":\"{\\\"a\\\":1,\\\"a\\\":2}\"}"],
  ["值字符串里像结构", "{\"k\":\"}[{:\\\"z\\\":1,\"},\"z\":1}"], ["转义与代理对", "{\"ü\":\"😀\",\"\\u0041\":\"\\\\\",\"a\\u0062\":1,\"ab\":2}"],
  ["大文本", `{"a":"${"x".repeat(100_000)}","b":{"c":${"[".repeat(50)}${"]".repeat(50)}}}`],
  ["嵌套对象重复键", "{\"a\":{\"b\":1,\"b\":2}}"], ["数组内对象重复键", "[{\"a\":1,\"a\":2}]"], ["换行隔开的重复键", "{\"a\":1,\n\"a\":2}"],
  ["大小写不同不是重复", "{\"a\":1,\"A\":2}"], ["不同层级同名不是重复", "{\"a\":1,\"b\":{\"a\":2}}"],
  ["损坏的日志", "{broken-journal"], ["对象里缺键", "{,}"], ["对象里缺值", "{\"a\"}"], ["对象里缺冒号", "{\"a\":}"], ["多一个逗号", "{\"a\":1,}"],
  ["数组多一个逗号", "[1,]"], ["前导零", "{\"a\":01}"], ["尾随数据", "{\"a\":1} x"], ["尾随另一个值", "{\"a\":1}{"],
  ["字符串没闭合", "{\"a\":\"unterminated}"], ["非法转义", "{\"a\":\"bad\\x\"}"], ["裸控制字符", "{\"a\":\t\"x\"}"], ["空文本", ""],
  ["拼错的字面量", "nul"], ["不完整的指数", "{\"a\":1e}"], ["带正号的数字", "{\"a\":+1}"], ["缺整数部分", "{\"a\":.5}"], ["只有括号", "{"],
  ["键与冒号隔着换行", "{\"a\"\n:1,\"a\"\r:2}"], ["键与冒号隔着制表符", "{\"a\"\t:1}"], ["键与冒号隔着 JSON 不认的空白", "{\"a\"\u00a0:1}"],
  ["键里有非法转义", "{\"a\\x\":1}"],
];
it.each(texts)("严格 JSON 新旧对拍 · %s", (_, raw) => {
  const reference = accepts(referenceStrictJson, raw);
  expect(accepts(strictStudioWorkflowJson, raw), JSON.stringify(raw.slice(0, 60))).toBe(reference);
  if (reference) expect(strictStudioWorkflowJson(raw)).toEqual(referenceStrictJson(raw));
});
it("严格 JSON 新旧对拍 · 重复键照旧报同一句", () => {
  expect(() => strictStudioWorkflowJson("{\"a\":1,\"a\":2}")).toThrow("Duplicate workflow journal JSON key");
  expect(() => strictStudioWorkflowJson("{broken-journal")).toThrow(/^Invalid workflow journal JSON$/);
});
// 固定种子的随机文本:一半是合法文档(键池里 a 与 \u0061 解码后同名,会撞出重复键),一半是随机弄坏的(截断、插入、删除字符)。
// 两个实现的接受与否必须一致,接受时返回值相等;收尾两个断言保证样本里两边都有,不是全拒了事。
it("严格 JSON 新旧对拍 · 随机文本（固定种子）", () => {
  let seed = 0x5eed1211;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000;
  const pick = (items: string[]) => items[Math.floor(next() * items.length)]!;
  const keys = ["a", "b", "A", "\\u0061", "k\\\"q", "", "x y"];
  const strings = ["", "x", "\\\\", "\\\"", "\\n", "}[{:", "\\u00e9"];
  const literal = () => pick(["1", "-0.5", "true", "false", "null", "1e3", "0"]);
  const text = () => `"${pick(strings)}"`;
  const doc = (depth: number): string => {
    if (depth <= 0 || next() < 0.3) return next() < 0.5 ? literal() : text();
    const count = Math.floor(next() * 4);
    if (next() < 0.5) return `[${Array.from({ length: count }, () => doc(depth - 1)).join(",")}]`;
    return `{${Array.from({ length: count }, () => `${next() < 0.8 ? `"${pick(keys)}"` : text()}:${doc(depth - 1)}`).join(",")}}`;
  };
  const damage = (raw: string) => {
    const at = Math.floor(next() * (raw.length + 1));
    const kind = Math.floor(next() * 4);
    if (kind === 0) return raw.slice(0, at);
    if (kind === 1) return `${raw.slice(0, at)}${pick(['"', "{", "}", "[", "]", ",", ":", " ", "\n", "x", "1"])}${raw.slice(at)}`;
    return kind === 2 ? `${raw.slice(0, at)}${raw.slice(at + 1)}` : raw;
  };
  let accepted = 0;
  for (let sample = 0; sample < 1000; sample += 1) {
    const raw = next() < 0.5 ? doc(5) : damage(doc(5));
    const reference = accepts(referenceStrictJson, raw);
    if (reference) accepted += 1;
    expect(accepts(strictStudioWorkflowJson, raw), `样本 ${sample}: ${JSON.stringify(raw.slice(0, 80))}`).toBe(reference);
    if (reference) expect(strictStudioWorkflowJson(raw)).toEqual(referenceStrictJson(raw));
  }
  expect(accepted).toBeGreaterThan(150);
  expect(accepted).toBeLessThan(850);
});

// ─── 父目录同步账 ───
// 一次发布里,目录只在头一回同步到它、或此后它又有新目录项时才同步:同一目录里每新建一个片,该目录都要再同步一次;
// 只放着沿用片的目录不重复同步。两头一起盯,少任何一头都不行。
it("同一目录里每新建一个片就再同步一次该目录，只放着沿用片的目录只同步一次", async () => {
  const root = fs.realpathSync(fixtures.makeDir("workflow-save-directory-sync-"));
  const projectId = `sync-${crypto.randomUUID()}`;
  ownedProjects.push(projectId);
  const shardRoot = path.join(root, "store/studio-workflow");
  const plan = planStudioWorkflowShards(JSON.stringify({ version: 10, state: {
    activeChapterId: "chapter-a",
    novelChapters: [{ id: "chapter-a", index: 1, title: "A", sourceText: "body-a" }, { id: "chapter-b", index: 2, title: "B", sourceText: "body-b" }],
    storyboards: [{ id: "shot-a", episodeId: "chapter-a", text: "before" }, { id: "shot-b", episodeId: "chapter-b", text: "other" }],
  } }), { emitChapterIndex: true });
  for (const file of plan.files) {
    fs.mkdirSync(path.dirname(path.join(shardRoot, file.name)), { recursive: true });
    fs.writeFileSync(path.join(shardRoot, file.name), file.content);
  }
  fs.writeFileSync(path.join(shardRoot, "manifest.json"), JSON.stringify(plan.manifest));
  const allLocations = () => ({ [projectId]: root });
  ownedLocations.push(allLocations);
  const service = createStudioWorkflowMainSaveService({ gate: createStudioWorkflowProjectGate(allLocations), allLocations });
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const sampled = await service.read({ projectId, readId: "sync-read" }, owner);
  const value = JSON.parse(sampled.value!);
  // 同一章的章片与分镜片都改:两片新建在同一个目录里
  value.state.novelChapters[0].title = "A renamed";
  value.state.storyboards[0].text = "after";
  const events: { type: string; target: string; directory: boolean }[] = [];
  const descriptors = new Map<number, string>();
  const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync;
  try {
    vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof fs.openSync>) => { const descriptor = open(...args); descriptors.set(descriptor, String(args[0])); return descriptor; });
    vi.spyOn(fs, "closeSync").mockImplementation((descriptor) => { descriptors.delete(descriptor); return close(descriptor); });
    vi.spyOn(fs, "fsyncSync").mockImplementation((descriptor) => { events.push({ type: "sync", target: descriptors.get(descriptor) ?? "unknown-descriptor", directory: fs.fstatSync(descriptor).isDirectory() }); sync(descriptor); });
    expect(await service.save({ protocol: 1, projectId, readId: sampled.readId, sourceToken: sampled.sourceToken!, requestId: "sync-save",
      predecessorRequestId: null, value: JSON.stringify(value) }, owner)).toMatchObject({ status: "published" });
  } finally { vi.restoreAllMocks(); }
  const journal = JSON.parse(fs.readFileSync(path.join(root, journalName), "utf8")) as { bundleFile: string };
  const bundle = JSON.parse(fs.readFileSync(path.join(root, journal.bundleFile)).toString("utf8")) as { createdShards: string[] };
  const createdDirectories = new Set(bundle.createdShards.map((name) => path.dirname(path.join(shardRoot, name))));
  const byDirectory = new Map([...createdDirectories].map((directory) => [directory, bundle.createdShards.filter((name) => path.dirname(path.join(shardRoot, name)) === directory).map((name) => path.join(shardRoot, name))]));
  expect([...byDirectory.values()].some((files) => files.length >= 2)).toBe(true);
  for (const [directory, files] of byDirectory) {
    // 每个新片的文件同步之后、同目录下一个新片的文件同步之前,该目录各有一次同步
    const fileSyncs = files.map((file) => events.findIndex((event) => event.type === "sync" && !event.directory && event.target === file)).sort((left, right) => left - right);
    const directorySyncs = events.flatMap((event, index) => event.type === "sync" && event.directory && event.target === directory ? [index] : []);
    fileSyncs.forEach((at, position) => {
      expect(at, `新片 ${files[position]} 的文件同步`).toBeGreaterThan(-1);
      expect(directorySyncs.some((index) => index > at && (position === fileSyncs.length - 1 || index < fileSyncs[position + 1]!)), `${directory} 在 ${files[position]} 之后要再同步一次`).toBe(true);
    });
  }
  // 保存后的清单里,另一章的目录只有沿用的片:只同步一次
  const published = JSON.parse(fs.readFileSync(path.join(shardRoot, "manifest.json"), "utf8")) as { shards: string[] };
  const retainedDirectories = new Set(published.shards.filter((name) => !bundle.createdShards.includes(name))
    .map((name) => path.dirname(path.join(shardRoot, name))).filter((directory) => directory !== shardRoot && !createdDirectories.has(directory)));
  expect(retainedDirectories.size).toBeGreaterThan(0);
  for (const directory of retainedDirectories) {
    expect(events.filter((event) => event.type === "sync" && event.directory && event.target === directory), `${directory} 的同步次数`).toHaveLength(1);
  }
}, 30_000);
