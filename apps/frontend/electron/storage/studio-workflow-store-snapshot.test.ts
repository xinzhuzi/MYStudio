import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { closeStudioWorkflowSection, createStudioWorkflowDirectoryListings, STUDIO_WORKFLOW_REFERENCE_VOLUME } from "./studio-workflow-path-probe";
import {
  assertStudioWorkflowSnapshotCurrent,
  captureStudioWorkflowSnapshot,
  captureStudioWorkflowWindowSnapshot,
} from "./studio-workflow-store-snapshot";

const fixtures = createStorageTestFixtures();
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

function fixture() {
  // Test-owned data is cleaned after the suite without touching production paths.
  const root = fixtures.makeDir("studio-import-snapshot-");
  const files = [
    { name: "core-a1.json", raw: '{\r\n "state": {"workflowConfig":{"title":"道劫"}}, "version":10\r\n}\r\n' },
    { name: "chapters/chapter-836/storyboards-001-a2.json", raw: '{"state":{"storyboards":[{"id":"old-other","episodeId":"chapter-836"}]},"version":10}\n' },
    { name: "chapters/chapter-837/storyboards-001-a3.json", raw: '{"state":{"storyboards":[{"id":"old-837","episodeId":"chapter-837","future":{"keep":true}}]},"version":10}\n' },
  ];
  const manifestRaw = JSON.stringify({
    layout: "studio-workflow-shards-v1", version: 10,
    shards: files.map((file) => file.name),
    chapterIndex: [{ id: "chapter-837", futureIndexField: "preserve" }],
    futureManifestField: { keep: "字节" },
  }, null, 2) + "\n";
  for (const file of [...files, { name: "manifest.json", raw: manifestRaw }]) {
    const target = path.join(root, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.raw);
  }
  return { root, files, manifestRaw };
}

function patchManifest(before: ReturnType<typeof fixture>, patch: Record<string, unknown>) {
  const next = { ...JSON.parse(before.manifestRaw), ...patch };
  fs.writeFileSync(path.join(before.root, "manifest.json"), JSON.stringify(next));
}

describe("strict registered Store snapshot", () => {
  it("preserves exact manifest and every registered shard, including other chapters and unknown fields", () => {
    const before = fixture();
    const snapshot = captureStudioWorkflowSnapshot(before.root);
    expect(snapshot.shardDirectory).toBe(before.root);
    expect(snapshot.version).toBe(10);
    expect(snapshot.consistency).toBe("sampled-byte-stable");
    expect(snapshot.manifest.name).toBe("manifest.json");
    expect(snapshot.manifest.raw).toBe(before.manifestRaw);
    expect(snapshot.shards.map(({ name, raw }) => ({ name, raw }))).toEqual(before.files);
    for (const file of [snapshot.manifest, ...snapshot.shards]) {
      expect(file.byteLength).toBe(Buffer.byteLength(file.raw, "utf8"));
      expect(file.sha256).toBe(crypto.createHash("sha256").update(file.raw).digest("hex"));
      expect(fs.readFileSync(path.join(before.root, file.name), "utf8")).toBe(file.raw);
      expect(Object.isFrozen(file)).toBe(true);
    }
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.shards)).toBe(true);
    expect(fs.readdirSync(before.root).sort()).toEqual(["chapters", "core-a1.json", "manifest.json"]);
  });

  it.each([
    ["duplicate shard", (name: string) => [name, name]],
    ["manifest self-reference", () => ["manifest.json"]],
    ["two-level alias", () => ["nested/data.json"]],
    ["non-JSON registration", () => ["data.txt"]],
  ])("rejects %s without normalizing the registration", (_label, names) => {
    const before = fixture();
    for (const name of ["nested/data.json", "data.txt"]) {
      fs.mkdirSync(path.dirname(path.join(before.root, name)), { recursive: true });
      fs.writeFileSync(path.join(before.root, name), '{"state":{},"version":10}');
    }
    patchManifest(before, { shards: names(before.files[0].name) });
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/registration/);
  });

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])("rejects invalid manifest version %s", (version) => {
    const before = fixture();
    patchManifest(before, { version });
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/version/);
  });

  it.each([
    "{}", "[]", "{broken",
    '{"state":[],"version":10}', '{"state":null,"version":10}',
    '{"state":{},"version":9}', '{"state":{}}',
  ])("rejects an invalid shard envelope %s", (raw) => {
    const before = fixture();
    fs.writeFileSync(path.join(before.root, before.files[0].name), raw);
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/shard/);
  });

  it("rejects invalid UTF-8 instead of substituting replacement characters", () => {
    const before = fixture();
    fs.appendFileSync(path.join(before.root, before.files[0].name), Buffer.from([0xff]));
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/UTF-8/);
  });

  it("rejects a missing registered shard without legacy fallback", () => {
    const before = fixture();
    patchManifest(before, { shards: ["missing.json"] });
    fs.writeFileSync(path.join(before.root, "studio-workflow-store.json"), '{"state":{},"version":10}');
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/ENOENT/);
  });

  it("rejects directories registered as files before attempting to read them", () => {
    const before = fixture();
    fs.mkdirSync(path.join(before.root, "directory.json"));
    patchManifest(before, { shards: ["directory.json"] });
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/regular file/);
  });

  it("requires the caller to supply a canonical absolute directory", () => {
    const before = fixture();
    for (const directory of [path.relative(process.cwd(), before.root), `${before.root}/.`]) {
      expect(() => captureStudioWorkflowSnapshot(directory)).toThrow(/canonical/);
    }
  });

  it.skipIf(process.platform === "win32")("rejects a root symlink", () => {
    const before = fixture();
    const alias = `${before.root}-alias`;
    fs.symlinkSync(before.root, alias, "dir");
    expect(() => captureStudioWorkflowSnapshot(alias)).toThrow(/canonical/);
  });

  it.skipIf(process.platform === "win32")("rejects a registered symlink and a symlink ancestor", () => {
    const before = fixture();
    fs.symlinkSync(path.join(before.root, before.files[0].name), path.join(before.root, "linked.json"));
    fs.symlinkSync(path.join(before.root, "chapters", "chapter-836"), path.join(before.root, "chapters", "linked"), "dir");
    for (const name of ["linked.json", "chapters/linked/storyboards-001-a2.json"]) {
      patchManifest(before, { shards: [name] });
      expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/canonical/);
    }
  });

  it("rejects two registrations of the same file identity via a hard link", () => {
    const before = fixture();
    fs.linkSync(path.join(before.root, before.files[0].name), path.join(before.root, "alias.json"));
    patchManifest(before, { shards: [before.files[0].name, "alias.json"] });
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/alias/);
  });

  it("allows distinct files with equal bytes", () => {
    const before = fixture();
    fs.writeFileSync(path.join(before.root, "equal.json"), before.files[0].raw);
    patchManifest(before, { shards: [before.files[0].name, "equal.json"] });
    expect(captureStudioWorkflowSnapshot(before.root).shards.map((file) => file.raw)).toEqual([
      before.files[0].raw, before.files[0].raw,
    ]);
  });

  it.each(["shard", "manifest"])("rejects %s drift after an earlier file was read", (kind) => {
    const before = fixture();
    const open = fs.openSync;
    let changed = false;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      if (!changed && file === path.join(before.root, before.files[2].name)) {
        changed = true;
        if (kind === "manifest") patchManifest(before, { futureManifestField: "changed" });
        else fs.writeFileSync(path.join(before.root, before.files[1].name), before.files[1].raw.replace("old-other", "new-other"));
      }
      return open(file, flags, mode);
    });
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/changed/);
    expect(changed).toBe(true);
  });

  it("rechecks the manifest after the final shard reread", () => {
    const before = fixture();
    const open = fs.openSync;
    let reads = 0;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      if (file === path.join(before.root, before.files[2].name) && ++reads === 2) {
        patchManifest(before, { futureManifestField: "changed-late" });
      }
      return open(file, flags, mode);
    });
    expect(() => captureStudioWorkflowSnapshot(before.root)).toThrow(/changed/);
  });

  it("revalidates unchanged bytes and explicitly leaves unregistered files outside its scope", () => {
    const before = fixture();
    const baseline = captureStudioWorkflowSnapshot(before.root);
    fs.writeFileSync(path.join(before.root, "unregistered.json"), "{unreadable as JSON");
    expect(assertStudioWorkflowSnapshotCurrent(baseline)).toEqual(baseline);
    expect(fs.readFileSync(path.join(before.root, "unregistered.json"), "utf8")).toBe("{unreadable as JSON");
  });

  it("rejects sparse baseline evidence instead of skipping missing shard records", () => {
    const before = fixture();
    const baseline = captureStudioWorkflowSnapshot(before.root);
    const sparse = new Array<(typeof baseline.shards)[number]>(baseline.shards.length);
    fs.appendFileSync(path.join(before.root, before.files[1].name), "\n");
    expect(() => assertStudioWorkflowSnapshotCurrent({ ...baseline, shards: sparse })).toThrow(/changed/);
  });

  it.each(["manifest formatting", "other-chapter bytes", "added registration", "retired registration"])(
    "rejects baseline drift: %s", (kind) => {
      const before = fixture();
      const baseline = captureStudioWorkflowSnapshot(before.root);
      if (kind === "manifest formatting") fs.appendFileSync(path.join(before.root, "manifest.json"), "\n");
      if (kind === "other-chapter bytes") fs.appendFileSync(path.join(before.root, before.files[1].name), "\n");
      if (kind === "added registration") {
        fs.writeFileSync(path.join(before.root, "extra.json"), '{"state":{},"version":10}');
        patchManifest(before, { shards: [...before.files.map((file) => file.name), "extra.json"] });
      }
      if (kind === "retired registration") patchManifest(before, { shards: [before.files[0].name] });
      expect(() => assertStudioWorkflowSnapshotCurrent(baseline)).toThrow(/changed/);
    },
  );
});

describe("scoped registered Store snapshot (按章读只读所选登记片)", () => {
  // 所选 = 项目级片 core-a1.json + chapter-837 的片;未选 = chapter-836 的片
  type Before = ReturnType<typeof fixture>;
  const selection = (before: Before) => ({ onlyShards: [before.files[0].name, before.files[2].name] });
  const manifestPath = (before: Before) => path.join(before.root, "manifest.json");
  const shardPath = (before: Before, index: number) => path.join(before.root, before.files[index]!.name);

  function watchOpens() {
    const open = fs.openSync;
    const opened: string[] = [];
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      opened.push(String(file));
      return open(file, flags, mode);
    });
    return opened;
  }

  it.each(["corrupted", "removed"])("reads only the selected registration and never opens the unselected shard, even when it is %s", (damage) => {
    const before = fixture();
    const unselected = shardPath(before, 1);
    if (damage === "corrupted") fs.writeFileSync(unselected, "{ broken json");
    else fs.rmSync(unselected);
    const opened = watchOpens();
    const snapshot = captureStudioWorkflowSnapshot(before.root, selection(before));
    // 快照里恰好是所选的两片(按清单顺序),未选的那片没打开过
    expect([snapshot.shards.map(({ name, raw }) => ({ name, raw })), opened.includes(unselected)]).toEqual([[before.files[0], before.files[2]], false]);
    // 清单原字节、版本、一致性标注、目录照旧
    expect(snapshot).toMatchObject({ version: 10, consistency: "sampled-byte-stable", shardDirectory: before.root, manifest: { raw: before.manifestRaw } });
  });

  it("opens only the manifest and the selected shards in a healthy store: the manifest three times and each selected shard twice", () => {
    const before = fixture();
    const opened = watchOpens();
    captureStudioWorkflowSnapshot(before.root, selection(before));
    // 清单三读(首读、抽查重读、收尾重读),所选片两读(首读、抽查重读);未选的片一次都不开
    const manifest = manifestPath(before);
    expect(opened.sort()).toEqual([manifest, manifest, manifest, shardPath(before, 0), shardPath(before, 0), shardPath(before, 2), shardPath(before, 2)].sort());
  });

  it("rejects a selection outside the registration before reading any shard", () => {
    const before = fixture();
    const opened = watchOpens();
    expect(() => captureStudioWorkflowSnapshot(before.root, { onlyShards: [before.files[0].name, "unregistered.json"] })).toThrow(/not registered/);
    expect(opened).toEqual([manifestPath(before)]);
    // 选择集缺 onlyShards 同样拒绝:不悄悄当成「一片不选」
    expect(() => captureStudioWorkflowSnapshot(before.root, {} as never)).toThrow(/selection/);
  });

  it.each([
    ["duplicate registration", (name: string) => [name, "chapters/chapter-836/storyboards-001-a2.json", "chapters/chapter-836/storyboards-001-a2.json"]],
    ["manifest self-reference", (name: string) => [name, "manifest.json"]],
    ["two-level alias", (name: string) => [name, "nested/data.json"]],
    ["non-JSON registration", (name: string) => [name, "data.txt"]],
  ])("still rejects an unselected %s: registration checks cover every manifest entry", (_label, names) => {
    const before = fixture();
    // 非法形态的登记项配上合法内容与实体:报错的唯一原因是登记名本身,而不是没读到它
    for (const name of ["nested/data.json", "data.txt"]) {
      fs.mkdirSync(path.join(before.root, "nested"), { recursive: true });
      fs.writeFileSync(path.join(before.root, name), '{"state":{},"version":10}');
    }
    patchManifest(before, { shards: names(before.files[0].name) });
    expect(() => captureStudioWorkflowSnapshot(before.root, { onlyShards: [before.files[0].name] })).toThrow(/registration/);
  });

  it.each(["selected shard", "manifest", "manifest after the final shard reread"])("still detects %s drift within a selection", (kind) => {
    const before = fixture();
    const open = fs.openSync;
    let changed = false;
    let lastShardOpens = 0;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      const trigger = kind === "manifest after the final shard reread"
        ? file === path.join(before.root, before.files[2].name) && ++lastShardOpens === 2
        : !changed && file === path.join(before.root, before.files[2].name);
      if (trigger) {
        changed = true;
        if (kind === "selected shard") fs.writeFileSync(path.join(before.root, before.files[0].name), before.files[0].raw.replace("道劫", "改了"));
        else patchManifest(before, { futureManifestField: "changed" });
      }
      return open(file, flags, mode);
    });
    expect(() => captureStudioWorkflowSnapshot(before.root, selection(before))).toThrow(/changed/);
  });

  it("still rejects two selected registrations of one file identity", () => {
    const before = fixture();
    fs.linkSync(path.join(before.root, before.files[0].name), path.join(before.root, "alias.json"));
    patchManifest(before, { shards: [before.files[0].name, "alias.json", before.files[1].name] });
    expect(() => captureStudioWorkflowSnapshot(before.root, { onlyShards: [before.files[0].name, "alias.json"] })).toThrow(/alias/);
  });

  it.each([0, 2])("still validates the envelope of the selected shard #%i: a wrong envelope version is rejected", (index) => {
    const before = fixture();
    // JSON 仍合法:只把信封版本改错,拒绝只能来自信封校验(按章读 1206 独立评审的补测建议:选择式下跳过信封校验原先没有测试会红)
    fs.writeFileSync(shardPath(before, index), before.files[index]!.raw.replace('"version":10', '"version":9'));
    expect(() => captureStudioWorkflowSnapshot(before.root, selection(before))).toThrow(/envelope or version/);
  });

  it("still rejects a selected shard whose JSON parses but is not a Store envelope", () => {
    const before = fixture();
    fs.writeFileSync(shardPath(before, 2), '{"state":"not-an-object","version":10}\n');
    expect(() => captureStudioWorkflowSnapshot(before.root, selection(before))).toThrow(/envelope or version/);
  });
});

describe("a sampling resolves every read's path twice, unless the directory was probed whole earlier in the same sampling (1213 B)", () => {
  type Before = ReturnType<typeof fixture>;
  const selection = (before: Before) => ({ onlyShards: [before.files[0].name, before.files[2].name] });
  const manifestPath = (before: Before) => path.join(before.root, "manifest.json");
  const shardPath = (before: Before, index: number) => path.join(before.root, before.files[index]!.name);

  function watch() {
    const realpathSync: (target: fs.PathLike) => string = fs.realpathSync;
    const readdir = fs.readdirSync;
    const resolved: string[] = [];
    const listed: string[] = [];
    vi.spyOn(fs, "realpathSync").mockImplementation(((...args: Parameters<typeof fs.realpathSync>) => {
      resolved.push(String(args[0]));
      return realpathSync(args[0]);
    }) as unknown as typeof fs.realpathSync);
    vi.spyOn(fs, "readdirSync").mockImplementation(((target: fs.PathLike) => {
      listed.push(String(target));
      return readdir(target);
    }) as unknown as typeof fs.readdirSync);
    return { resolved, listed };
  }
  /** 只数库根之下的那些;库根自己的祖先目录不算。 */
  const under = (root: string, targets: string[]) => targets.filter((target) => target.startsWith(`${root}${path.sep}`));

  it("on a filesystem that was not measured every read resolves its path before and after, and no directory is listed: as before", () => {
    const before = fixture();
    // 目录安静、只是文件系统没实测过:保持原样(Windows、外接盘上不能因为这一步变慢)。参照卷照旧报 26:报 24 的才是没实测过的(1220)。
    // 真 Windows 上 NTFS 按文件号认、不看类型码(1226):这里说的是类型码那条判据,把那一支关掉。
    vi.stubEnv("MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH", "1");
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
    vi.spyOn(fs, "statfsSync").mockImplementation(((target: fs.PathLike) => ({
      type: String(target) === STUDIO_WORKFLOW_REFERENCE_VOLUME ? 26 : 24,
    })) as unknown as typeof fs.statfsSync);
    const calls = watch();
    const snapshot = captureStudioWorkflowSnapshot(before.root, selection(before));
    expect(snapshot.shards.map((file) => file.name)).toEqual([before.files[0].name, before.files[2].name]);
    // 七次打开(清单三读、两片各两读),每次读前、读后各解析一次。
    expect(under(before.root, calls.resolved)).toHaveLength(14);
    expect(under(before.root, calls.listed)).toEqual([]);
  });

  it("on the measured filesystem with quiet directories: the first file of each directory once, later reads not at all, and each directory once more at the close", () => {
    const before = fixture();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
    vi.spyOn(fs, "statfsSync").mockImplementation((() => ({ type: 26 })) as unknown as typeof fs.statfsSync);
    const calls = watch();
    const snapshot = captureStudioWorkflowSnapshot(before.root, selection(before));
    expect(snapshot.shards.map((file) => file.name)).toEqual([before.files[0].name, before.files[2].name]);
    // 头一个是采样开头确认库根那一次。之后:清单首读解析一次,同时把库根记进段里——库根的片(core-a1)、清单的复核读与收尾读
    // 都走段内快探,不解析;chapter-837 的片首读解析一次;段尾把记下的两个目录(库根、chapter-837)各全探一次。
    expect(calls.resolved).toEqual([before.root, manifestPath(before), shardPath(before, 2),
      before.root, path.join(before.root, "chapters", "chapter-837")]);
    // 快探查片名要父目录的列表:chapter-837 列一次就记住,库根自己也只列一次;段尾全探 chapter-837 时查它自己的名字,
    // 列一次它的上一级 chapters。
    expect(calls.listed.filter((target) => target === before.root)).toHaveLength(1);
    expect(under(before.root, calls.listed)).toEqual([path.join(before.root, "chapters", "chapter-837"), path.join(before.root, "chapters")]);
  });

  it("uses the section its caller hands in and leaves it open for the caller to close", () => {
    const before = fixture();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
    vi.spyOn(fs, "statfsSync").mockImplementation((() => ({ type: 26 })) as unknown as typeof fs.statfsSync);
    const listings = createStudioWorkflowDirectoryListings();
    const calls = watch();
    captureStudioWorkflowWindowSnapshot(before.root, undefined, listings);
    // 采样自己不收尾:除了开头确认库根那一次,只有清单、chapter-836 的片、chapter-837 的片各自所在目录的头一读解析一次。
    expect(calls.resolved).toEqual([before.root, manifestPath(before), shardPath(before, 1), shardPath(before, 2)]);
    // 调用方收尾:记下的三个目录各解析一次。
    closeStudioWorkflowSection(listings);
    expect(calls.resolved.slice(4)).toEqual([before.root,
      path.join(before.root, "chapters", "chapter-836"), path.join(before.root, "chapters", "chapter-837")]);
  });
});
