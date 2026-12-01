/**
 * Production slice — 从 studio-store.ts 拆出(Child 2 R3 Step 7)。
 *
 * 本批先提取 3 个零跨域 setter:updateTrack / selectVideoCandidate /
 * deleteVideoCandidate。rebuildTracks / addVideoCandidate / updateVideoCandidate
 * 依赖 agent 域的 startMediaTask/finishMediaTask/failMediaTask,留主文件待后续。
 */
import type { ProductionTrack, VideoCandidate } from "@/types/studio";
import type { H3VideoMachineCheck } from "@/lib/comfyui/h3/h3-video-machine-check";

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

/** slice 能看到的 store 局部视图。 */
interface ProductionSliceStore {
  productionTracks: ProductionTrack[];
  videoCandidates: VideoCandidate[];
}

type SetFn = (
  fn: (state: ProductionSliceStore) => Partial<ProductionSliceStore>,
) => void;

/** production slice 的简单 setter 实现(零跨域)。 */
export function createProductionSliceActions(set: SetFn) {
  return {
    updateTrack: (id: string, updates: Partial<ProductionTrack>): void => {
      set((state) => ({
        productionTracks: state.productionTracks.map((track) =>
          track.id === id ? { ...track, ...updates } : track,
        ),
      }));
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
