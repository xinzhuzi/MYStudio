import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { StoryboardTtsRunnerDependencies } from "@/lib/studio/storyboard-tts-runner";
import type { RemotionShotAudioBindingV2 } from "@/types/remotion-workspace";
import {
  applyScopedTtsResults,
  parseScopedShotIds,
  runScopedStoryboardTtsRepair,
  selectScopedStoryboards,
  type ScopedTtsResult,
} from "./regenerate-scoped-storyboard-tts";

const effects = vi.hoisted(() => ({
  backup: vi.fn(),
  readStore: vi.fn(),
  writeStore: vi.fn(),
  runner: vi.fn(),
  writeGeneratedAudio: vi.fn(),
}));

vi.mock("node:fs", () => ({ default: { writeFileSync: effects.backup } }));
vi.mock("@/lib/studio/storyboard-tts-runner", () => ({
  runStoryboardTtsGeneration: effects.runner,
}));
vi.mock("../timeline/storage-paths", () => ({
  readStudioWorkflowStoreState: effects.readStore,
  deriveStorageRoots: () => ({ dataRoot: "/fixture/data" }),
}));
vi.mock("@/electron/storage/studio-workflow-store-io", () => ({
  writeStudioWorkflowStore: effects.writeStore,
}));
vi.mock("@rendering/plugins/remotion/manifest/remotion-chapter-manifest-service", () => ({
  RemotionChapterManifestService: vi.fn(function () {
    return { writeGeneratedShotAudio: effects.writeGeneratedAudio };
  }),
}));

function storyboard(id: string, outputVersion: number) {
  return {
    id,
    outputVersion,
    shotAudioBindings: [
      {
        role: "sfx",
        bindingId: `sfx:${id}`,
        schemaVersion: 2,
        renderScope: "shot",
        shotId: id,
        shotRevision: outputVersion,
        shotStartUs: 0,
        bindingFingerprint: "c".repeat(64),
        projectId: "project",
        chapterId: "chapter",
        source: {
          kind: "project-file",
          projectId: "project",
          relativePath: `remotion/audio/sfx-${id}.wav`,
          contentSha256: "d".repeat(64),
          provenance: { sourceKind: "imported", sourceId: `sfx:${id}`, sourceVersion: "1" },
        },
        sourceFingerprint: "e".repeat(64),
        sourceDurationUs: 1_000_000,
        sourceStartUs: 0,
        durationUs: 1_000_000,
        volume: 1,
        fadeInUs: 0,
        fadeOutUs: 0,
        envelope: [],
      } satisfies RemotionShotAudioBindingV2,
    ],
  };
}

function result(id: string, revision: number, fingerprint: string): ScopedTtsResult {
  return {
    storyboardId: id,
    writeback: {
      audioRef: {
        kind: "audio",
        path: `project-file://project/remotion/audio/${id}.wav`,
        contentSha256: "a".repeat(64),
      },
      shotAudioBinding: {
        role: "voice",
        shotId: id,
        shotRevision: revision,
        ttsInputFingerprint: fingerprint,
        bindingFingerprint: "b".repeat(64),
      },
      ttsJob: {
        status: "completed",
        shotId: id,
        shotRevision: revision,
        inputFingerprint: fingerprint,
      },
      generationId: `generation:${id}`,
      ttsBackend: "qwen-mlx",
      ttsMocked: false,
      ttsEmotionCapability: "metadata-only",
    },
  } as ScopedTtsResult;
}

describe("parseScopedShotIds", () => {
  it("accepts a unique non-empty comma-separated allowlist", () => {
    expect(parseScopedShotIds("shot-001, shot-002")).toEqual(["shot-001", "shot-002"]);
  });

  it.each([undefined, "", "shot-001,shot-001"])("rejects unsafe input %j", (value) => {
    expect(() => parseScopedShotIds(value)).toThrow();
  });
});

describe("scoped storyboard TTS repair", () => {
  const storyboards = [storyboard("shot-001", 4), storyboard("shot-002", 3), storyboard("shot-003", 8)];

  it("rejects unknown shot IDs", () => {
    expect(() => selectScopedStoryboards(storyboards, ["shot-004"])).toThrow(/shot-004/);
  });

  it("updates only selected shots and preserves non-voice bindings", () => {
    const updated = applyScopedTtsResults(storyboards, [
      result("shot-001", 4, "1".repeat(64)),
      result("shot-002", 3, "2".repeat(64)),
    ]);

    expect(updated[2]).toBe(storyboards[2]);
    expect(updated[0].shotAudioBindings).toEqual([
      storyboards[0].shotAudioBindings[0],
      expect.objectContaining({ role: "voice", shotRevision: 4 }),
    ]);
    expect(updated[1]).toMatchObject({
      ttsGenerationId: "generation:shot-002",
      ttsBackend: "qwen-mlx",
      ttsMocked: false,
    });
  });

  it("fails closed when generated identity does not match the current revision", () => {
    expect(() => applyScopedTtsResults(storyboards, [
      result("shot-001", 3, "1".repeat(64)),
    ])).toThrow(/revision/);
  });
});

describe("scoped TTS batch preflight", () => {
  let shots: Array<ReturnType<typeof storyboard> & {
    ttsJob: { status: string; generationId?: string };
  }>;
  let submit: Mock<() => Promise<{ id: string; status: string }>>;
  let history: Map<string, unknown>;
  let profiles: Array<Record<string, unknown>>;
  let events: string[];
  let writtenStore: string | undefined;
  let report: string;

  beforeEach(() => {
    vi.resetAllMocks();
    for (const [name, value] of Object.entries({
      MYSTUDIO_PROJECT_DIR: "/fixture/project",
      MYSTUDIO_PROJECT_ID: "project",
      MYSTUDIO_CHAPTER_ID: "chapter",
      MYSTUDIO_SHOT_IDS: "shot-001,shot-002",
      MYSTUDIO_TTS_BASE_URL: "http://tts.test",
      MYSTUDIO_TTS_CONTROL_TOKEN: "test-token",
      MYSTUDIO_SCOPED_TTS_REPAIR: "0",
    })) vi.stubEnv(name, value);
    shots = ["shot-001", "shot-002"].map((id) => ({
      ...storyboard(id, 1),
      ttsJob: { status: "completed", generationId: `old:${id}` },
    }));
    events = [];
    writtenStore = undefined;
    report = "";
    history = new Map(shots.map((shot) => [`old:${shot.id}`, {
      id: `old:${shot.id}`, status: "completed", profile_id: "voice-1",
    }]));
    profiles = [{
      id: "voice-1", name: "Voice", voice_type: "reference", language: "zh",
      default_engine: "qwen", reference_audio_path: "/fixture/reference.wav",
      reference_text: "参考文本", created_at: 1, updated_at: 1,
    }];
    effects.readStore.mockImplementation(() => ({
      raw: writtenStore ?? JSON.stringify({ version: 1, state: { storyboards: shots } }),
    }));
    effects.backup.mockImplementation(() => { events.push("backup"); });
    effects.writeStore.mockImplementation((_root: string, _projectId: string, raw: string) => {
      events.push("store");
      writtenStore = raw;
      return { shardNames: ["fixture"] };
    });
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { report += String(chunk); return true; });
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    submit = vi.fn(async () => ({ id: "new-generation", status: "completed" }));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: true,
      json: async () => {
        if (url.endsWith("/profiles")) return profiles;
        if (url.endsWith("/generate")) return submit();
        const generationId = decodeURIComponent(new URL(url).pathname.split("/")[2]);
        events.push(`history:${generationId}`);
        const previous = history.get(generationId);
        if (previous instanceof Error) throw previous;
        return previous;
      },
    })));
    effects.runner.mockImplementation(async ({ storyboard: shot, dependencies }: {
      storyboard: { id: string };
      dependencies: StoryboardTtsRunnerDependencies;
    }) => {
      events.push(`start:${shot.id}`);
      await dependencies.submit({ text: "测试", profileId: "voice-1", engine: "qwen" });
      await dependencies.writeGeneratedAudio({
        projectId: "project", chapterId: "chapter", shotId: shot.id,
        role: "voice", extension: "wav", bytes: new ArrayBuffer(0),
      });
      events.push(`end:${shot.id}`);
      return result(shot.id, 1, "1".repeat(64)).writeback;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("preflights the entire batch then generates sequentially in requested order before writing once", async () => {
    vi.stubEnv("MYSTUDIO_SHOT_IDS", "shot-002,shot-001");
    profiles.push({ ...profiles[0], id: "voice-2", name: "Second voice" });
    history.set("old:shot-002", { id: "old:shot-002", status: "completed", profile_id: "voice-2" });

    await runScopedStoryboardTtsRepair();

    expect(events).toEqual([
      "history:old:shot-002", "history:old:shot-001", "backup",
      "start:shot-002", "end:shot-002", "start:shot-001", "end:shot-001", "store",
    ]);
    expect(effects.backup).toHaveBeenCalledTimes(1);
    expect(effects.runner).toHaveBeenCalledTimes(2);
    expect(effects.runner).toHaveBeenNthCalledWith(1, expect.objectContaining({
      profile: expect.objectContaining({ id: "voice-2" }),
    }));
    expect(effects.runner).toHaveBeenNthCalledWith(2, expect.objectContaining({
      profile: expect.objectContaining({ id: "voice-1" }),
    }));
    expect(submit).toHaveBeenCalledTimes(2);
    expect(effects.writeGeneratedAudio).toHaveBeenCalledTimes(2);
    expect(effects.writeStore).toHaveBeenCalledTimes(1);
    expect(JSON.parse(report).results.map((item: { storyboardId: string }) => item.storyboardId))
      .toEqual(["shot-002", "shot-001"]);
    expect(JSON.parse(writtenStore ?? "").state.storyboards.map((shot: { id: string }) => shot.id))
      .toEqual(["shot-001", "shot-002"]);
  });

  it.each([undefined, "", " "])("rejects an unusable generationId %j on the second shot before any side effect", async (generationId) => {
    shots[1].ttsJob.generationId = generationId;

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(/shot-002.*generationId/);

    expect(effects.backup).not.toHaveBeenCalled();
    expect(effects.runner).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(effects.writeGeneratedAudio).not.toHaveBeenCalled();
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it("rejects an incomplete job on the second shot before any side effect", async () => {
    shots[1].ttsJob.status = "queued";

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(/shot-002.*completed/);

    expect(effects.backup).not.toHaveBeenCalled();
    expect(effects.runner).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(effects.writeGeneratedAudio).not.toHaveBeenCalled();
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it.each([undefined, "unmapped-voice"])("rejects second-shot historical profile %j before any side effect", async (profileId) => {
    history.set("old:shot-002", {
      id: "old:shot-002", status: "completed", profile_id: profileId,
    });

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(/shot-002.*profile/);

    expect(effects.backup).not.toHaveBeenCalled();
    expect(effects.runner).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(effects.writeGeneratedAudio).not.toHaveBeenCalled();
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it.each([
    { reference_text: " " },
    { reference_audio_path: undefined },
    { language: " " },
    { default_engine: "unknown-engine" },
    { default_engine: "qwen_custom_voice", voice_type: "preset", preset_voice_id: undefined },
    { instruct: 4 },
    { voice_type: "invalid" },
    { name: undefined },
  ])("rejects an invalid returned profile on the second shot: %j", async (invalid) => {
    profiles.push({ ...profiles[0], id: "voice-2", ...invalid });
    history.set("old:shot-002", {
      id: "old:shot-002", status: "completed", profile_id: "voice-2",
    });

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(/shot-002.*profile/);

    expect(effects.backup).not.toHaveBeenCalled();
    expect(effects.runner).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(effects.writeGeneratedAudio).not.toHaveBeenCalled();
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    null,
    0,
    {},
    new Error("history unavailable"),
    { id: "old:shot-002", profile_id: "voice-1" },
    { id: "different-generation", status: "completed", profile_id: "voice-1" },
  ])("reports second-shot unreadable history %j before any side effect", async (previous) => {
    history.set("old:shot-002", previous);

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(/shot-002.*历史 TTS generation/);

    expect(effects.backup).not.toHaveBeenCalled();
    expect(effects.runner).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(effects.writeGeneratedAudio).not.toHaveBeenCalled();
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it.each([undefined, null, 0, {}, "", " ", "bogus"])("rejects second-shot invalid historical generation status %j before any side effect", async (status) => {
    history.set("old:shot-002", {
      id: "old:shot-002", status, profile_id: "voice-1",
    });

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(/shot-002.*历史 TTS generation/);

    expect(effects.backup).not.toHaveBeenCalled();
    expect(effects.runner).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(effects.writeGeneratedAudio).not.toHaveBeenCalled();
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it.each(["idle", "queued", "generating", "completed", "failed", "loading_model"])("accepts the known historical generation status %j", async (status) => {
    history.set("old:shot-002", {
      id: "old:shot-002", status, profile_id: "voice-1",
    });

    await runScopedStoryboardTtsRepair();

    expect(effects.runner).toHaveBeenCalledTimes(2);
    expect(effects.runner).toHaveBeenNthCalledWith(1, expect.objectContaining({
      storyboard: expect.objectContaining({ id: "shot-001" }),
    }));
    expect(effects.runner).toHaveBeenNthCalledWith(2, expect.objectContaining({
      storyboard: expect.objectContaining({ id: "shot-002" }),
    }));
    expect(effects.writeStore).toHaveBeenCalledTimes(1);
  });

  it("does not write the store if the second runner fails after generation has started", async () => {
    effects.runner.mockImplementationOnce(async ({ storyboard: shot }: { storyboard: { id: string } }) => {
      await submit();
      await effects.writeGeneratedAudio();
      return result(shot.id, 1, "1".repeat(64)).writeback;
    }).mockRejectedValueOnce(new Error("synthesis failed"));

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow("synthesis failed");

    expect(effects.runner).toHaveBeenCalledTimes(2);
    expect(effects.backup).toHaveBeenCalledTimes(1);
    expect(effects.writeGeneratedAudio).toHaveBeenCalledTimes(1);
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it("retains the final store SHA guard before writeback", async () => {
    effects.readStore.mockReturnValueOnce({ raw: JSON.stringify({ version: 1, state: { storyboards: shots } }) })
      .mockReturnValueOnce({ raw: "concurrent store change" });

    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(/已变化.*拒绝覆盖/);

    expect(effects.runner).toHaveBeenCalledTimes(2);
    expect(effects.writeStore).not.toHaveBeenCalled();
  });

  it.each(["revision", "binding revision", "fingerprint", "completion"])("retains the generated %s check before store writeback", async (mismatch) => {
    const invalid = result("shot-002", 1, "1".repeat(64)).writeback;
    if (mismatch === "revision") invalid.ttsJob.shotRevision = 2;
    else if (mismatch === "binding revision") invalid.shotAudioBinding.shotRevision = 2;
    else if (mismatch === "fingerprint") invalid.ttsJob.inputFingerprint = "2".repeat(64);
    else invalid.ttsJob.status = "queued";
    effects.runner.mockResolvedValueOnce(result("shot-001", 1, "1".repeat(64)).writeback)
      .mockResolvedValueOnce(invalid);

    const expectedMessage = mismatch.includes("revision") ? /revision\/identity/ : new RegExp(mismatch);
    await expect(runScopedStoryboardTtsRepair()).rejects.toThrow(expectedMessage);

    expect(effects.writeStore).not.toHaveBeenCalled();
  });
});
