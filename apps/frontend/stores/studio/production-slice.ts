/**
 * 分镜建轨和候选视频动作。媒体任务仍通过 store 的动作更新。
 */
import { groupStoryboardsIntoTracks } from "@/lib/studio/production";
import type { ProductionTrack, StoryboardItem, VideoCandidate } from "@/types/studio";
import type { H3VideoMachineCheck } from "@/lib/comfyui/h3/h3-video-machine-check";
import { markStale, trackSourceFingerprint, videoCandidateFingerprint } from "./studio-store-continuity-helpers";
import { createStudioWorkflowId } from "./studio-store-runtime";
import type { StudioWorkflowActions, StudioWorkflowState } from "./studio-store-types";

/** Production slice 契约(本批子集)。 */
export interface ProductionSlice {
  productionTracks: ProductionTrack[];
  videoCandidates: VideoCandidate[];
  updateTrack: (id: string, updates: Partial<ProductionTrack>) => void;
  selectVideoCandidate: (trackId: string, videoId: string) => void;
  deleteVideoCandidate: (id: string) => void;
  recordVideoCandidateMachineCheck: (
    id: string,
    patch: { contentSha256?: string; machineCheck: H3VideoMachineCheck },
  ) => void;
}

type ProductionSliceState = Pick<StudioWorkflowState, "productionTracks" | "videoCandidates" | "storyboards">;
type ProductionSliceContext = ProductionSliceState
  & Pick<StudioWorkflowState, "activeChapterId" | "novelChapters" | "mediaTasks">
  & Pick<StudioWorkflowActions, "rebuildTracks" | "startMediaTask" | "finishMediaTask" | "failMediaTask">;
type ProductionSliceActions = Pick<
  StudioWorkflowActions,
  "createStoryboardsFromChapters" | "rebuildTracks" | "addVideoCandidate" | "updateVideoCandidate"
  | "updateTrack" | "selectVideoCandidate" | "deleteVideoCandidate" | "recordVideoCandidateMachineCheck"
>;
type SetFn = (
  update: Partial<ProductionSliceState> | ((state: ProductionSliceState) => Partial<ProductionSliceState>),
) => void;

export function createProductionSliceActions(set: SetFn, get: () => ProductionSliceContext): ProductionSliceActions {
  return {
    createStoryboardsFromChapters: () => {
      // 窗口化 v1：只为激活章生成分镜（非激活章为轻索引项，无正文）
      const { activeChapterId } = get();
      const chapters = get().novelChapters.filter((chapter) => (
        !activeChapterId || chapter.id === activeChapterId
      ));
      if (!chapters.length) return;
      const storyboards = chapters.map<StoryboardItem>((chapter) => ({
        id: createStudioWorkflowId("sb"),
        episodeId: chapter.id,
        index: chapter.index,
        trackKey: `chapter-${String(chapter.index).padStart(3, "0")}`,
        trackId: "",
        duration: 5,
        prompt: chapter.eventSummary || chapter.title,
        videoDesc: typeof chapter.sourceText === "string" ? chapter.sourceText.slice(0, 80) : chapter.title,
        assetIds: [],
        state: "idle",
      }));
      set({ storyboards });
      get().rebuildTracks();
    },

    rebuildTracks: () => {
      const existing = new Map(get().productionTracks.map((track) => [track.trackKey, track]));
      const staleCandidateIds = new Set<string>();
      const grouped = groupStoryboardsIntoTracks(get().storyboards).map((track) => {
        const old = existing.get(track.trackKey);
        const fingerprint = trackSourceFingerprint(track, get().storyboards);
        const sourceChanged = Boolean(old?.sourceFingerprint && old.sourceFingerprint !== fingerprint);
        const shouldMarkStale = sourceChanged && Boolean(old?.candidateVideoIds.length || old?.selectedVideoId);
        if (shouldMarkStale) {
          for (const candidateId of old?.candidateVideoIds ?? []) staleCandidateIds.add(candidateId);
        }
        return {
          ...track,
          id: old?.id ?? track.id,
          prompt: old?.prompt || track.prompt,
          candidateVideoIds: old?.candidateVideoIds ?? [],
          selectedVideoId: old?.selectedVideoId,
          state: old?.state ?? track.state,
          reason: old?.reason,
          stale: shouldMarkStale ? true : old?.stale,
          staleReason: shouldMarkStale ? "storyboard source changed" : old?.staleReason,
          staleSince: shouldMarkStale ? Date.now() : old?.staleSince,
          sourceRunId: old?.sourceRunId,
          sourceFingerprint: fingerprint,
          outputVersion: old?.outputVersion,
        };
      });
      set((state) => ({
        productionTracks: grouped,
        videoCandidates: state.videoCandidates.map((candidate) =>
          staleCandidateIds.has(candidate.id)
            ? markStale(candidate, "track source changed")
            : candidate,
        ),
      }));
    },

    updateTrack: (id: string, updates: Partial<ProductionTrack>): void => {
      set((state) => ({
        productionTracks: state.productionTracks.map((track) =>
          track.id === id ? { ...track, ...updates } : track,
        ),
      }));
    },

    addVideoCandidate: (candidate) => {
      const id = candidate.id ?? createStudioWorkflowId("video");
      const createdAt = candidate.createdAt ?? Date.now();
      const nextCandidate: VideoCandidate = {
        ...candidate,
        id,
        createdAt,
        stale: candidate.stale ?? false,
        sourceFingerprint: candidate.sourceFingerprint ?? videoCandidateFingerprint(candidate),
        outputVersion: candidate.outputVersion ?? 1,
      };
      set((state) => ({
        videoCandidates: [...state.videoCandidates, nextCandidate],
        productionTracks: state.productionTracks.map((track) =>
          track.id === nextCandidate.trackId
            ? { ...track, candidateVideoIds: [...new Set([...track.candidateVideoIds, id])] }
            : track,
        ),
      }));
      const track = get().productionTracks.find((item) => item.id === nextCandidate.trackId);
      const taskId = get().startMediaTask({
        kind: nextCandidate.provider === "ffmpeg-local" ? "ffmpegTrack" : "modelVideo",
        targetId: id,
        episodeId: track?.episodeId,
        provider: nextCandidate.provider,
        inputFingerprint: nextCandidate.sourceFingerprint,
      });
      if (nextCandidate.state === "ready" || nextCandidate.filePath) {
        get().finishMediaTask(taskId, { outputRef: nextCandidate.filePath ?? id });
      } else if (nextCandidate.state === "failed") {
        get().failMediaTask(taskId, nextCandidate.errorReason ?? "Video candidate generation failed");
      }
      return id;
    },

    updateVideoCandidate: (id, updates) => {
      set((state) => ({
        videoCandidates: state.videoCandidates.map((item) =>
          item.id === id
            ? {
                ...item,
                ...updates,
                stale: updates.filePath || updates.state === "ready" ? false : updates.stale ?? item.stale,
                staleReason: updates.filePath || updates.state === "ready" ? undefined : updates.staleReason ?? item.staleReason,
                staleSince: updates.filePath || updates.state === "ready" ? undefined : updates.staleSince ?? item.staleSince,
                sourceFingerprint: updates.sourceFingerprint ?? item.sourceFingerprint ?? videoCandidateFingerprint(item),
                outputVersion: updates.filePath || updates.state === "ready" ? (item.outputVersion ?? 0) + 1 : item.outputVersion,
              }
            : item,
        ),
      }));
      const candidate = get().videoCandidates.find((item) => item.id === id);
      if (!candidate) return;
      const existingTask = [...get().mediaTasks]
        .reverse()
        .find((task) => task.targetId === id && (task.kind === "ffmpegTrack" || task.kind === "modelVideo"));
      const taskId = existingTask?.status === "running"
        ? existingTask.id
        : get().startMediaTask({
            kind: candidate.provider === "ffmpeg-local" ? "ffmpegTrack" : "modelVideo",
            targetId: id,
            episodeId: get().productionTracks.find((track) => track.id === candidate.trackId)?.episodeId,
            provider: candidate.provider,
            inputFingerprint: candidate.sourceFingerprint,
          });
      if (candidate.state === "ready" || candidate.filePath) {
        get().finishMediaTask(taskId, { outputRef: candidate.filePath ?? id });
      } else if (candidate.state === "failed") {
        get().failMediaTask(taskId, candidate.errorReason ?? "Video candidate generation failed");
      }
    },

    selectVideoCandidate: (trackId: string, videoId: string): void => {
      set((state) => ({
        productionTracks: state.productionTracks.map((track) =>
          track.id === trackId ? { ...track, selectedVideoId: videoId } : track,
        ),
      }));
    },

    deleteVideoCandidate: (id: string): void => {
      set((state) => ({
        videoCandidates: state.videoCandidates.filter((item) => item.id !== id),
        productionTracks: state.productionTracks.map((track) => ({
          ...track,
          candidateVideoIds: track.candidateVideoIds.filter(
            (candidateId) => candidateId !== id,
          ),
          selectedVideoId:
            track.selectedVideoId === id ? undefined : track.selectedVideoId,
        })),
      }));
    },

    /** 1201 候选门:机检落账 setter(零跨域)。只 map videoCandidates——不碰
     *  mediaTask/outputVersion(避开任务收口搅动);contentSha256 进 meta 作
     *  登记指纹,machineCheck 进 meta 供审片 UI 红标与提升守卫读。 */
    recordVideoCandidateMachineCheck: (
      id: string,
      patch: { contentSha256?: string; machineCheck: H3VideoMachineCheck },
    ): void => {
      set((state) => ({
        videoCandidates: state.videoCandidates.map((candidate) =>
          candidate.id === id
            ? {
                ...candidate,
                meta: {
                  ...candidate.meta,
                  ...(patch.contentSha256 ? { contentSha256: patch.contentSha256 } : {}),
                  machineCheck: patch.machineCheck,
                },
              }
            : candidate,
        ),
      }));
    },
  };
}
