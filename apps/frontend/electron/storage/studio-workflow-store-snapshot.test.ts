import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertStudioWorkflowSnapshotCurrent, captureStudioWorkflowSnapshot } from "./studio-workflow-store-snapshot";

afterEach(() => vi.restoreAllMocks());

function fixture() {
  // Keep these small, task-owned fixtures as failure evidence; no production paths.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-import-snapshot-")));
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
