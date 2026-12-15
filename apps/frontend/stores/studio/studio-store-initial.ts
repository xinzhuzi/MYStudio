// Studio 工作流 store 的初始状态与克隆器(2026-12-15 文件尺寸拆分:从 studio-store.ts 外提,
// 行为与导出不变;studio-store.ts 仍是入口)。
import type { StudioWorkflowState } from "./studio-store-types";

export const initialStudioState: StudioWorkflowState = {
  materials: [],
  novelChapters: [],
  activeChapterId: null,
  chapterSwitchLoading: false,
  sourceBible: "",
  agentWorkData: [],
  entityExtractions: [],
  scriptPlans: [],
  seriesBible: null,
  episodeOutlines: [],
  storyboards: [],
  continuityAssetVersions: [],
  productionTracks: [],
  videoCandidates: [],
  sceneSegments: [],
  imageWorkflows: [],
  agentRuns: [],
  mediaTasks: [],
  eventGraph: [],
  projectMemoryRecords: [],
  workflowConfig: {
    autoAnalyzeEventsOnImport: false,
    episodeDurationMin: 3,
  },
};

// 跨项目必须创建完整新默认域；JSON 数据默认值不含 action/运行时对象。
export const freshStudioState = (): StudioWorkflowState => JSON.parse(JSON.stringify(initialStudioState)) as StudioWorkflowState;
