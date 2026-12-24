// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate } from "./studio-workflow-project-gate";

// 协议 1 的独立夹具。新事务改写协议 2 之后，产品写入器不再产出协议 1 的保存包；这里不调用任何写入器，
// 在每个用例里现场按协议 1 编码保存包并绑定各自真实根、布局签名和物理身份，再走公开 .read() 触发项目门，
// 钉住新版对旧日志的读取、校验与四阶段恢复口径。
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

const journalName = ".studio-workflow-save-journal.json";
const bundlesName = ".studio-workflow-save-bundles";
const shardDirectory = "store/studio-workflow";
const sha256 = (bytes: string | Buffer) => crypto.createHash("sha256").update(bytes).digest("hex");
/** 文件身份。产品按 64 位精确读写(1225),夹具照同一个读法拼:NTFS 上普通数字读法会把相邻的文件号读成同一个。 */
const physicalId = (target: string) => {
  const { dev, ino } = fs.statSync(target, { bigint: true });
  return `${dev}:${ino}`;
};

interface FixtureOptions {
  phase: string;
  disk: "before" | "after" | "later";
  finalPhase?: string;
  error?: RegExp;
  same?: boolean;
  corrupt?: boolean;
  mixed?: boolean;
  /** 规范文本:有文件且与包里原文相符 / 位置声明了但文件没建 / 声明文件没建、盘上却有 / 盘上原文被改过 */
  canonical?: "present" | "absent" | "absent-file" | "changed";
  /** 1215:写完日志后把分片目录整体改名搬出 store/(模拟外部进程在 commit-ready 后搬布局)。 */
  moveLayout?: boolean;
}

function makeFixture(options: FixtureOptions) {
  const root = fs.realpathSync(fixtures.makeDir("workflow-v1-independent-"));
  const projectId = `v1-probe-${crypto.randomUUID()}`;
  ownedProjects.push(projectId);
  const transactionId = crypto.randomUUID();
  const shardRoot = path.join(root, shardDirectory);
  const chapterPath = "chapters/chapter-a/novel-chapters-001-11111111.json";
  const chapter = { id: "chapter-a", index: 1, title: "A" };
  const chapterRaw = JSON.stringify({ version: 10, state: { novelChapters: [{ ...chapter, sourceText: "synthetic" }] } });
  const variants = {
    before: { file: "core-11111111.json", marker: "before" },
    after: { file: "core-22222222.json", marker: "after" },
    later: { file: "core-33333333.json", marker: "later" },
  };
  const rawCore = ({ marker }: { marker: string }) => JSON.stringify({ version: 10, state: { activeChapterId: chapter.id, fixtureMarker: marker } });
  const rawManifest = ({ file }: { file: string }) => JSON.stringify({
    layout: "studio-workflow-shards-v1",
    version: 10,
    shards: [chapterPath, file],
    chapterIndex: [chapter],
    activeChapterId: chapter.id,
  });
  const manifestPath = path.join(shardRoot, "manifest.json");
  fs.mkdirSync(path.dirname(path.join(shardRoot, chapterPath)), { recursive: true });
  fs.mkdirSync(path.join(root, bundlesName));
  fs.writeFileSync(path.join(shardRoot, chapterPath), chapterRaw, { flag: "wx" });
  for (const variant of Object.values(variants)) {
    const onDisk = options.mixed && variant === variants.after ? variants.before : variant;
    fs.writeFileSync(path.join(shardRoot, variant.file), rawCore(onDisk), { flag: "wx" });
  }

  fs.writeFileSync(manifestPath, rawManifest(variants.before), { flag: "wx" });
  const canonicalRelative = "novel/chapters/chapter-a.md";
  const canonicalPath = path.join(root, canonicalRelative);
  let canonical: { relativePath: string; raw: string | null; identity: string | null } | null = null;
  if (options.canonical && options.canonical !== "absent") {
    fs.mkdirSync(path.dirname(canonicalPath), { recursive: true });
    const raw = "# 第一章\n\n正文。\n";
    fs.writeFileSync(canonicalPath, raw, { flag: "wx" });
    // absent-file:盘上有这个文件,包里却声明它没建
    canonical = options.canonical === "absent-file"
      ? { relativePath: canonicalRelative, raw: null, identity: null }
      : { relativePath: canonicalRelative, raw, identity: physicalId(canonicalPath) };
  } else if (options.canonical === "absent") canonical = { relativePath: canonicalRelative, raw: null, identity: null };
  const evidence = (name: string, raw: string, identity: string | null) => ({ name, raw, sha256: sha256(raw), byteLength: Buffer.byteLength(raw), identity });
  const image = (variant: { file: string; marker: string }, original: boolean) => ({
    manifest: evidence("manifest.json", rawManifest(variant), original ? physicalId(manifestPath) : null),
    shards: [
      evidence(chapterPath, chapterRaw, physicalId(path.join(shardRoot, chapterPath))),
      evidence(variant.file, rawCore(variant), original ? physicalId(path.join(shardRoot, variant.file)) : null),
    ],
  });
  const layoutSignature = JSON.stringify([physicalId(path.join(root, "store")), [root, path.join(root, "store")].map((base) => ({
    shardDirectory: path.join(base, "studio-workflow"),
    legacyPath: path.join(base, "studio-workflow-store.json"),
    shard: base === root ? null : physicalId(shardRoot),
    legacy: null,
  }))]);
  const bundle = {
    protocol: 1, transactionId, projectId, projectRoot: root, projectIdentity: physicalId(root),
    shardDirectory, layoutSignature, readId: "v1-fixture", requestId: transactionId, digest: sha256("v1-fixture"),
    canonical,
    before: image(variants.before, true),
    after: options.same ? image(variants.before, true) : image(variants.after, false),
  };
  if (options.corrupt) bundle.before.shards[0].sha256 = "0".repeat(64);
  const bundleFile = `${bundlesName}/${transactionId}.json`;
  const bundleRaw = JSON.stringify(bundle);
  fs.writeFileSync(path.join(root, bundleFile), bundleRaw, { flag: "wx" });
  fs.writeFileSync(path.join(root, journalName), JSON.stringify({
    protocol: 1, transactionId, projectId, projectIdentity: bundle.projectIdentity, phase: options.phase,
    bundleFile, bundleSha256: sha256(bundleRaw),
  }), { flag: "wx" });
  if (options.disk !== "before") {
    const pending = path.join(root, "next-manifest.json");
    fs.writeFileSync(pending, rawManifest(variants[options.disk]), { flag: "wx" });
    fs.renameSync(pending, manifestPath);
  }
  if (options.canonical === "changed") fs.writeFileSync(canonicalPath, "# 第一章\n\n被改过的正文。\n");

  let effectiveShardDirectory = shardDirectory;
  if (options.moveLayout) {
    fs.renameSync(path.join(root, shardDirectory), path.join(root, "studio-workflow"));
    // 应用的搬出动作会把空 store/ 一并收掉;留着空目录会被布局解析判成「两种布局并存」。
    fs.rmdirSync(path.join(root, "store"));
    effectiveShardDirectory = "studio-workflow";
  }

  const unchangedPaths = [bundleFile, `${effectiveShardDirectory}/manifest.json`, `${effectiveShardDirectory}/${chapterPath}`,
    ...(fs.existsSync(canonicalPath) ? [canonicalRelative] : []),
    ...Object.values(variants).map(({ file }) => `${effectiveShardDirectory}/${file}`)];
  const hash = (relative: string) => sha256(fs.readFileSync(path.join(root, relative)));
  const journal = () => JSON.parse(fs.readFileSync(path.join(root, journalName), "utf8")) as Record<string, unknown>;
  const allLocations = () => ({ [projectId]: root });
  ownedLocations.push(allLocations);
  const owner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const read = () => createStudioWorkflowMainSaveService({
    gate: createStudioWorkflowProjectGate(allLocations), allLocations,
  }).read({ projectId, readId: "verify-v1" }, owner);
  return { unchangedPaths, hash, journal, read };
}

const cases: (FixtureOptions & { name: string })[] = [
  { name: "prepared 日志配前像盘面：收为 aborted", phase: "prepared", disk: "before", finalPhase: "aborted" },
  { name: "commit-ready 日志配前像盘面：收为 aborted", phase: "commit-ready", disk: "before", finalPhase: "aborted" },
  { name: "commit-ready 日志配后像盘面：收为 committed", phase: "commit-ready", disk: "after", finalPhase: "committed" },
  { name: "prepared 日志前后像全同：后像优先，收为 committed", phase: "prepared", disk: "before", same: true, finalPhase: "committed" },
  { name: "带规范文本的 prepared 日志配前像盘面：收为 aborted", phase: "prepared", disk: "before", canonical: "present", finalPhase: "aborted" },
  { name: "commit-ready 日志配后像盘面且规范文本相符：收为 committed", phase: "commit-ready", disk: "after", canonical: "present", finalPhase: "committed" },
  { name: "规范文本位置声明了但文件没建：收为 aborted", phase: "prepared", disk: "before", canonical: "absent", finalPhase: "aborted" },
  { name: "包里说规范文本没建、盘上却有：拒绝", phase: "prepared", disk: "before", canonical: "absent-file", error: /matches neither complete image/ },
  { name: "规范文本在盘上被改过：拒绝", phase: "prepared", disk: "before", canonical: "changed", error: /matches neither complete image/ },
  { name: "committed 日志可读后来的合法盘面且不改日志", phase: "committed", disk: "later", finalPhase: "committed" },
  { name: "aborted 日志可读后来的合法盘面且不改日志", phase: "aborted", disk: "later", finalPhase: "aborted" },
  { name: "待处理日志遇既非前像也非后像的盘面：拒绝", phase: "commit-ready", disk: "later", error: /matches neither complete image/ },
  { name: "待处理日志遇后清单配前像字节：拒绝", phase: "commit-ready", disk: "after", mixed: true, error: /matches neither complete image/ },
  { name: "commit-ready 日志 + 外部把分片目录搬出 store(前像)：按前像收为 aborted", phase: "commit-ready", disk: "before", moveLayout: true, finalPhase: "aborted" },
  { name: "commit-ready 日志 + 外部把分片目录搬出 store(后像)：按后像收为 committed", phase: "commit-ready", disk: "after", moveLayout: true, finalPhase: "committed" },
  { name: "committed 日志配内证据损坏的包：重算外层哈希仍拒绝", phase: "committed", disk: "after", corrupt: true, error: /Invalid workflow journal file evidence/ },
];

// 除应变的日志阶段外，包、清单和各片逐件哈希都不变
it.each(cases)("协议 1 独立夹具 · $name", async (fixture) => {
  const { unchangedPaths, hash, journal, read } = makeFixture(fixture);
  const originalJournal = journal();
  const originalJournalHash = hash(journalName);
  const originalHashes = unchangedPaths.map(hash);
  if (fixture.error) {
    await expect(read()).rejects.toThrow(fixture.error);
    expect(hash(journalName)).toBe(originalJournalHash);
  } else {
    const response = await read();
    expect(JSON.parse(response.value!).state.fixtureMarker).toBe(fixture.disk);
    expect(journal()).toEqual({ ...originalJournal, phase: fixture.finalPhase });
    if (fixture.finalPhase === fixture.phase) expect(hash(journalName)).toBe(originalJournalHash);
  }
  expect(unchangedPaths.map(hash)).toEqual(originalHashes);
}, 5_000);
