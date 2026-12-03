import { beforeAll, describe, expect, it, vi } from "vitest";
import type { StoryboardItem } from "@/types/studio";
import { makeShotAudioBindingV2 } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";
import { createStoryboardSliceActions } from "./storyboard-slice";

vi.mock("./studio-store-runtime", () => ({ createStudioWorkflowId: vi.fn(() => "generated-shot") }));
vi.mock("./studio-store", () => ({ useStudioStore: { getState: () => { throw new Error("Unexpected live Store access"); } } }));

function shot(updates: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id: "old", episodeId: "chapter-837", index: 1, trackKey: "main", trackId: "track",
    duration: 5, prompt: "A field", videoDesc: "A field", assetIds: [], state: "ready", ...updates,
  };
}

function harness(storyboards: StoryboardItem[] = []) {
  type State = ReturnType<Parameters<typeof createStoryboardSliceActions>[1]>;
  type Update = Parameters<Parameters<typeof createStoryboardSliceActions>[0]>[0];
  let state: State;
  const commits = vi.fn();
  const rebuildTracks = vi.fn();
  const actions = createStoryboardSliceActions((update: Update) => {
    const patch = update(state);
    state = { ...state, ...patch };
    commits();
  }, () => state);
  state = {
    storyboards, continuityAssetVersions: [], videoCandidates: [], rebuildTracks,
    updateStoryboard: actions.updateStoryboard,
    startMediaTask: vi.fn(() => "task"), finishMediaTask: vi.fn(),
  };
  return { actions, get: () => state, commits, rebuildTracks };
}

let sfx: NonNullable<StoryboardItem["shotAudioBindings"]>;
beforeAll(async () => {
  sfx = [await makeShotAudioBindingV2({ role: "sfx" })];
});

describe("storyboard speech mode source actions, isolated from persistence", () => {
  it("add retains none, durationTarget, original scene sound and nonvoice bindings", () => {
    const h = harness();
    h.actions.addStoryboard(shot({ speechMode: "none", lines: "无有词声", durationTarget: 12, sound: "wind", shotAudioBindings: sfx }));
    expect(h.get().storyboards[0]).toMatchObject({ speechMode: "none", durationTarget: 12, sound: "wind", shotAudioBindings: sfx });
    expect(h.commits).toHaveBeenCalledTimes(1);
  });

  it.each([
    { lines: "甲：走。" }, { ttsJob: {} }, { voiceProfileId: "profile" },
    { voiceStyle: "沉郁" }, { audioRef: { kind: "audio", path: "/old.wav" } },
    { shotAudioBindings: [{ role: "voice" }] },
  ])("add rejects contradictions before its whitelist can discard them: %j", (invalid) => {
    const h = harness();
    expect(() => h.actions.addStoryboard({ speechMode: "none", ...invalid } as Partial<StoryboardItem>)).toThrow("无有词声");
    expect(h.get().storyboards).toEqual([]);
    expect(h.commits).not.toHaveBeenCalled();
    expect(h.rebuildTracks).not.toHaveBeenCalled();
  });

  it.each(["mute", null, 0, false])("all write actions reject invalid mode %j without committing", (mode) => {
    for (const action of ["add", "replace", "update", "audio"] as const) {
      const h = harness([shot()]);
      const before = h.get();
      const invalid = { speechMode: mode } as Partial<StoryboardItem>;
      expect(() => {
        if (action === "add") h.actions.addStoryboard(invalid);
        else if (action === "replace") h.actions.replaceStoryboardsForEpisode("chapter-837", [shot(invalid)]);
        else if (action === "update") h.actions.updateStoryboard("old", invalid);
        else h.actions.writeStoryboardAudio("old", invalid);
      }).toThrow("speechMode");
      expect(h.get()).toBe(before);
      expect(h.commits).not.toHaveBeenCalled();
      expect(h.rebuildTracks).not.toHaveBeenCalled();
    }
  });

  it("batch replacement fails atomically when a later none inherits old voice", () => {
    const previous = shot({ audioRef: { kind: "audio", path: "/old.wav" }, outputVersion: 7 });
    const h = harness([previous, shot({ id: "other", episodeId: "other-chapter" })]);
    const before = h.get();
    expect(() => h.actions.replaceStoryboardsForEpisode("chapter-837", [
      shot({ id: "new", index: 2, speechMode: "none" }),
      shot({ speechMode: "none", lines: "无有词声" }),
    ])).toThrow("无有词声");
    expect(h.get()).toBe(before);
    expect(h.get().storyboards[0]).toBe(previous);
    expect(h.commits).not.toHaveBeenCalled();
    expect(h.rebuildTracks).not.toHaveBeenCalled();
  });

  it("replacement validates a new item before committing any chapter changes", () => {
    const h = harness([shot()]);
    const before = h.get();
    expect(() => h.actions.replaceStoryboardsForEpisode("chapter-837", [
      shot({ id: "new", index: 2, speechMode: "none", lines: "甲：走。" }),
    ])).toThrow("无有词声");
    expect(h.get()).toBe(before);
    expect(h.commits).not.toHaveBeenCalled();
  });

  it("conversion cannot clear old voice and turn that deletion into a fresh write", () => {
    const previous = shot({ audioRef: { kind: "audio", path: "/old.wav" }, stale: true, outputVersion: 7 });
    const h = harness([previous]);
    const before = h.get();
    expect(() => h.actions.updateStoryboard("old", { speechMode: "none", audioRef: undefined })).toThrow("无有词声");
    expect(h.get()).toBe(before);
    expect(h.get().storyboards[0]).toMatchObject({ audioRef: previous.audioRef, stale: true, outputVersion: 7 });
    expect(h.commits).not.toHaveBeenCalled();
  });

  it("allows explicit conversion of source text with no prior voice artifacts", () => {
    const h = harness([shot({ lines: "甲：走。", speaker: "甲", speakerId: "character:a" })]);
    h.actions.updateStoryboard("old", { speechMode: "none", lines: "无有词声", speaker: undefined, speakerId: undefined });
    expect(h.get().storyboards[0]).toMatchObject({ speechMode: "none", lines: "无有词声" });
  });

  it.each([
    { audioRef: { kind: "audio", path: "/late.wav" } },
    { ttsJob: {} }, { shotAudioBindings: [{ role: "voice" }] },
  ])("audio write rejects none contamination without committing: %j", (invalid) => {
    const h = harness([shot({ speechMode: "none" })]);
    const before = h.get();
    expect(() => h.actions.writeStoryboardAudio("old", invalid as Partial<StoryboardItem>)).toThrow("无有词声");
    expect(h.get()).toBe(before);
    expect(h.commits).not.toHaveBeenCalled();
  });

  it("allows SFX audio writes to none without synthesizing voice or changing mode", () => {
    const h = harness([shot({ speechMode: "none" })]);
    h.actions.writeStoryboardAudio("old", { shotAudioBindings: sfx });
    expect(h.get().storyboards[0]).toMatchObject({ speechMode: "none", shotAudioBindings: sfx });
    expect(h.get().storyboards[0].audioRef).toBeUndefined();
  });

  it.each([undefined, "spoken"] as const)("keeps accepted legacy mixed text writable for %s", (speechMode) => {
    const h = harness([shot({ speechMode, lines: "甲：走。\n乙：好。" })]);
    expect(() => h.actions.updateStoryboard("old", { sound: "wind" })).not.toThrow();
    expect(() => h.actions.addStoryboard({ speechMode, lines: "甲：走。\n乙：好。" })).not.toThrow();
  });
});
