// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import { readStudioWorkflowWindow } from "./studio-workflow-read-window";

afterEach(() => vi.restoreAllMocks());

function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-window-main-")));
  const allLocations = () => ({ project: root });
  const request = { projectId: "project", readId: "read-1" };
  const state = {
    sourceBible: { title: "core authority" },
    activeChapterId: "chapter-2",
    novelChapters: [
      { id: "chapter-3", index: 3, title: "third", sourceText: "body3" },
      { id: "chapter-2", index: 2, title: "second", sourceText: "body2" },
      { id: "chapter-1", index: 1, title: "first", sourceText: "body1" },
    ],
    storyboards: [{ id: "s1", episodeId: "chapter-1" }, { id: "s2", episodeId: "chapter-2" }],
    agentWorkData: [
      { id: "w1", episodeId: "chapter-1", content: "previous" },
      { id: "w2", episodeId: "chapter-2", content: "current" },
      { id: "w0", content: "shared" },
    ],
    materials: [{ id: "global" }],
  };
  const write = (name: string, raw: string | Buffer) => {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, raw);
    return target;
  };
  const sharded = (modern = true) => {
    const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
    const prefix = modern ? "store/studio-workflow" : "studio-workflow";
    for (const file of plan.files) write(`${prefix}/${file.name}`, file.content);
    write(`${prefix}/manifest.json`, JSON.stringify(plan.manifest));
    return { plan, prefix };
  };
  return { root, allLocations, request, state, write, sharded };
}

describe("main complete sampled workflow window", () => {
  it("returns core plus target window, complete sorted lightweight index and real predecessor work", () => {
    const f = fixture(); f.sharded();
    const mirror = "# second\r\n\r\n> 源ID：source2\r\n\r\ncanonical body\r\n";
    f.write("novel/chapters/chapter-002.md", mirror);
    const result = readStudioWorkflowWindow(f.request, f.allLocations);
    const value = JSON.parse(result.value!);
    expect(result.kind).toBe("project-shards");
    expect(result.activeChapterId).toBe("chapter-2");
    expect(value.state.novelChapters.map((chapter: { id: string }) => chapter.id)).toEqual(["chapter-1", "chapter-2", "chapter-3"]);
    expect(value.state.novelChapters[0]).not.toHaveProperty("sourceText");
    expect(value.state.novelChapters[1].sourceText).toBe("body2");
    expect(value.state.novelChapters[2]).not.toHaveProperty("sourceText");
    expect(value.state.storyboards).toEqual([{ id: "s2", episodeId: "chapter-2" }]);
    expect(value.state.materials).toEqual([{ id: "global" }]);
    expect(value.state.sourceBible).toEqual(f.state.sourceBible);
    expect(result.previousAgentWorkData).toEqual([f.state.agentWorkData[0]]);
    expect(result.canonical).toEqual({ chapterId: "chapter-2", relativePath: "novel/chapters/chapter-002.md", raw: mirror });
    expect(result.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.previousAgentWorkData[0])).toBe(true);
    expect(Object.isFrozen(result.canonical)).toBe(true);
  });

  it("selects exact requested chapter and returns proven canonical absence", () => {
    const f = fixture(); f.sharded(false);
    const result = readStudioWorkflowWindow({ ...f.request, chapterId: "chapter-1" }, f.allLocations);
    expect(result.activeChapterId).toBe("chapter-1");
    expect(result.previousAgentWorkData).toEqual([]);
    expect(result.canonical?.raw).toBeNull();
    expect(() => readStudioWorkflowWindow({ ...f.request, chapterId: "not-registered" }, f.allLocations)).toThrow(/chapter/);
  });

  it("returns empty only with strict project-owned layout absence", () => {
    const f = fixture();
    const result = readStudioWorkflowWindow(f.request, f.allLocations);
    expect(result).toMatchObject({ kind: "empty", value: null, activeChapterId: null, canonical: null, previousAgentWorkData: [] });
    expect(() => readStudioWorkflowWindow({ ...f.request, chapterId: "chapter-1" }, f.allLocations)).toThrow(/chapter/);
    fs.mkdirSync(path.join(f.root, "studio-workflow"));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/manifest|orphan/);
  });

  it("accepts strict private legacy and projects only target chapter domains", () => {
    const f = fixture(); f.write("store/studio-workflow-store.json", JSON.stringify({ state: f.state, version: 10 }));
    const result = readStudioWorkflowWindow(f.request, f.allLocations);
    expect(result.kind).toBe("project-legacy");
    expect(JSON.parse(result.value!).state.storyboards).toEqual([f.state.storyboards[1]]);
    expect(result.previousAgentWorkData).toEqual([f.state.agentWorkData[0]]);
    expect(JSON.parse(result.value!).state.novelChapters[0]).not.toHaveProperty("sourceText");
  });

  it.each(["{broken", "{}", '{"state":[],"version":10}', '{"state":{},"version":-1}', '{"state":{}}'])("rejects invalid legacy %s", (raw) => {
    const f = fixture(); f.write("studio-workflow-store.json", raw);
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow();
  });

  it.each(["studio-workflow-store.json", "studio-workflow/core.json", "store/studio-workflow-store.json"])("rejects conflicting or orphan layout %s", (other) => {
    const f = fixture(); f.sharded(); f.write(other, JSON.stringify({ state: f.state, version: 10 }));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/Conflicting|Orphan/);
  });

  it("rejects an unreadable registered other chapter rather than accepting the target window", () => {
    const f = fixture(); const { plan, prefix } = f.sharded();
    const other = plan.files.find((file) => file.name.startsWith("chapters/chapter-3/"))!;
    f.write(`${prefix}/${other.name}`, "{broken");
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/shard/);
  });

  it("rejects a missing registered shard without fallback", () => {
    const f = fixture(); const { plan, prefix } = f.sharded();
    fs.renameSync(path.join(f.root, prefix, plan.files[0].name), path.join(f.root, "preserved-shard.json"));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow();
  });

  it.each(["broken markdown", "# \n\nbody", Buffer.from([0xff, 0xfe])])("rejects malformed canonical bytes %s", (raw) => {
    const f = fixture(); f.sharded(); f.write("novel/chapters/chapter-002.md", raw);
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/canonical|UTF-8/);
  });

  it("rejects canonical and registered file symlinks", () => {
    const f = fixture(); f.sharded();
    const external = f.write("preserved-canonical.md", "# mirror\n\nbody");
    fs.mkdirSync(path.join(f.root, "novel/chapters"), { recursive: true });
    fs.symlinkSync(external, path.join(f.root, "novel/chapters/chapter-002.md"));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/canonical|alias/);
  });

  it("rejects inherited registry keys and duplicate physical roots", () => {
    const f = fixture();
    expect(() => readStudioWorkflowWindow(f.request, () => Object.create({ project: f.root }) as Record<string, string>)).toThrow(/registered/);
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: f.root, other: f.root }))).toThrow(/alias|duplicate/);
    const alias = path.join(path.dirname(f.root), `${path.basename(f.root)}-alias`);
    fs.symlinkSync(f.root, alias);
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: alias }))).toThrow(/canonical|alias/);
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: f.root, other: alias }))).toThrow(/alias|duplicate/);
  });

  it("rejects canonical change after first sampled read", () => {
    const f = fixture(); f.sharded(); const file = f.write("novel/chapters/chapter-002.md", "# mirror\n\nbefore");
    const read = fs.readFileSync; let saw = false;
    vi.spyOn(fs, "readFileSync").mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const result = read(...args);
      if (!saw && typeof args[0] === "number" && String(result).startsWith("# mirror")) {
        saw = true; fs.writeFileSync(file, "# mirror\n\nafter");
      }
      return result;
    });
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/changed/);
    expect(saw).toBe(true);
  });


  it.each(["created", "replaced", "removed", "content"])("rejects canonical %s between capture and its second read", (mode) => {
    const f = fixture(); f.sharded();
    const canonical = path.join(f.root, "novel/chapters/chapter-002.md");
    const raw = "# mirror\n\nstable";
    if (mode !== "created") f.write("novel/chapters/chapter-002.md", raw);
    const read = fs.readFileSync;
    let manifestReads = 0;
    let changed = false;
    vi.spyOn(fs, "readFileSync").mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const result = read(...args);
      if (typeof args[0] === "number" && String(result).includes('"layout":"studio-workflow-shards-v1"')) {
        manifestReads += 1;
        // Existing capture reads manifest three times; the fourth begins recompare.
        if (manifestReads === 4) {
          changed = true;
          if (mode === "created") f.write("novel/chapters/chapter-002.md", raw);
          if (mode === "replaced") {
            const replacement = f.write("preserved-replacement.md", raw);
            fs.renameSync(canonical, path.join(f.root, "preserved-original.md"));
            fs.renameSync(replacement, canonical);
          }
          if (mode === "removed") fs.renameSync(canonical, path.join(f.root, "preserved-original.md"));
          if (mode === "content") fs.writeFileSync(canonical, "# mirror\n\nnew body");
        }
      }
      return result;
    });
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/Canonical file changed/);
    expect(changed).toBe(true);
  });

  it("binds the fingerprint to all registered bytes, including unselected chapters", () => {
    const f = fixture(); const { plan, prefix } = f.sharded();
    const before = readStudioWorkflowWindow(f.request, f.allLocations);
    const other = plan.files.find((file) => file.name.startsWith("chapters/chapter-3/"))!;
    f.write(`${prefix}/${other.name}`, other.content.replace("body3", "different body"));
    const after = readStudioWorkflowWindow(f.request, f.allLocations);
    expect(after.value).toBe(before.value);
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it("rejects permission and non-directory errors instead of treating them as absent", () => {
    const f = fixture(); f.sharded();
    f.write("novel", "regular file, not a directory");
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/directory/);
    const stat = fs.lstatSync;
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      if (String(args[0]) === path.join(f.root, "novel")) throw Object.assign(new Error("denied"), { code: "EACCES" });
      return stat(...args);
    });
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow("denied");
  });

  it("rejects registry movement during the sampled read", () => {
    const f = fixture(); f.sharded();
    const other = fixture(); let calls = 0;
    expect(() => readStudioWorkflowWindow(f.request, () => ({ project: ++calls === 1 ? f.root : other.root }))).toThrow(/registration|layout changed/);
  });

  it("rejects duplicate chapter identities and canonical index ambiguity", () => {
    const f = fixture();
    f.state.novelChapters[2].id = "chapter-2";
    f.write("studio-workflow-store.json", JSON.stringify({ state: f.state, version: 10 }));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/duplicate/);
    f.state.novelChapters[2].id = "chapter-1";
    f.state.novelChapters[1].index = -1;
    f.write("studio-workflow-store.json", JSON.stringify({ state: f.state, version: 10 }));
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/positive index/);
  });

  it("recompares complete baseline after canonical read, including unselected chapters", () => {
    const f = fixture(); const { plan, prefix } = f.sharded();
    f.write("novel/chapters/chapter-002.md", "# mirror\n\nbody");
    const other = plan.files.find((file) => file.name.startsWith("chapters/chapter-3/"))!;
    const read = fs.readFileSync; let changed = false;
    vi.spyOn(fs, "readFileSync").mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const result = read(...args);
      if (!changed && typeof args[0] === "number" && String(result).startsWith("# mirror")) {
        changed = true; f.write(`${prefix}/${other.name}`, other.content.replace("body3", "new body3"));
      }
      return result;
    });
    expect(() => readStudioWorkflowWindow(f.request, f.allLocations)).toThrow(/changed/);
    expect(changed).toBe(true);
  });
});
