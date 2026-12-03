import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryboardItem } from "@/types/studio";
import type { VoiceProfile } from "@/types/tts";
import { ensureFixedSpeakerProfiles } from "./fixed-voice-profiles";

const mocks = vi.hoisted(() => ({
  assets: vi.fn(), runtime: vi.fn(), studio: vi.fn(), tts: vi.fn(), plan: vi.fn(),
}));
vi.mock("@/lib/bridge/studio-assets", () => ({ getStudioAssetsBridge: mocks.assets }));
vi.mock("@/lib/bridge/tts-runtime", () => ({ getTtsRuntimeBridge: mocks.runtime }));
vi.mock("@/stores/studio/studio-store", () => ({ useStudioStore: { getState: mocks.studio } }));
vi.mock("@/stores/tts/tts-store", () => ({ useTtsStore: { getState: mocks.tts } }));
vi.mock("@/lib/ai/ai-manager", () => ({ aiManager: {} }));
vi.mock("@/components/panels/assets/role-audio-auto-assign", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/panels/assets/role-audio-auto-assign")>(),
  planFixedRoleVoices: mocks.plan,
}));

const silent = { id: "s1", episodeId: "c1", speechMode: "none", duration: 4, lines: "无有词声" } as StoryboardItem;
const spoken = { id: "s2", episodeId: "c1", speakerId: "narrator", speaker: "旁白", ttsSpokenText: "风起。", lines: "旁白：风起。" } as StoryboardItem;
const profile = { id: "narrator-profile" } as VoiceProfile;
const input = (storyboards: StoryboardItem[]) => ({ projectId: "p1", episodeId: "c1", storyboards, assertProjectStillActive: vi.fn() });

beforeEach(() => {
  mocks.assets.mockReturnValue({ list: vi.fn(async () => ({ items: [] })) });
  mocks.runtime.mockReturnValue({ resolveReferenceAudioPath: vi.fn() });
  mocks.studio.mockReturnValue({ entityExtractions: [{ episodeId: "c1", characters: [] }], materials: [], workflowConfig: {} });
  mocks.tts.mockReturnValue({ setActiveProjectId: vi.fn(), voiceProfiles: { [profile.id]: profile }, projects: { p1: { bindings: { narrator: { profileId: profile.id } } } } });
  mocks.plan.mockResolvedValue({ errors: [], created: [], rebound: [] });
});
afterEach(() => { vi.clearAllMocks(); });

describe("fixed profiles with explicit no-speech shots", () => {
  it("returns an empty map for nonempty all-none input before every bridge/store access", async () => {
    const request = input([silent]);
    await expect(ensureFixedSpeakerProfiles(request)).resolves.toEqual({});
    expect(request.assertProjectStillActive).toHaveBeenCalledOnce();
    for (const dependency of Object.values(mocks)) expect(dependency).not.toHaveBeenCalled();
  });
  it.each([
    { speakerId: "narrator" }, { audioRef: { path: "old.wav" } },
    { ttsJob: { status: "completed" } }, { shotAudioBindings: [{ role: "voice" }] },
    { speechMode: "mute" },
  ])("rejects invalid silent data before bridge access: %j", async (conflict) => {
    await expect(ensureFixedSpeakerProfiles(input([{ ...silent, ...conflict } as StoryboardItem]))).rejects.toThrow(/无有词声|speechMode/);
    for (const dependency of Object.values(mocks)) expect(dependency).not.toHaveBeenCalled();
  });
  it("plans only spoken identities in a mixed input and preserves the existing narrator profile", async () => {
    await expect(ensureFixedSpeakerProfiles(input([silent, spoken]))).resolves.toEqual({ narrator: profile });
    expect(mocks.plan).toHaveBeenCalledWith(expect.objectContaining({ targets: [expect.objectContaining({ speakerId: "narrator" })] }));
  });
  it("keeps the empty-array legacy bridge error", async () => {
    mocks.assets.mockReturnValue(undefined);
    await expect(ensureFixedSpeakerProfiles(input([]))).rejects.toThrow("素材读取接口仅在桌面应用中可用");
    expect(mocks.assets).toHaveBeenCalledOnce();
  });
});
