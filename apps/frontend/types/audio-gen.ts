// Renderer-facing types for the local music generation runtime.
// 1216 音乐/音效生成改走引擎:状态里多出 target / engine(同 sfx-gen)。

import type { EngineAudioStatus, EngineAudioTarget } from "@/types/engine-audio";

export type AudioGenSetupStage = "idle" | "checking" | "ready" | "failed";

export interface AudioGenModelRow {
  modelName: string;
  label: string;
  downloaded: boolean;
  sizeMb: number | null;
  repoId: string;
  /** 模型目录:本机路径(本机模式)或引擎那台机器上的路径(引擎模式) */
  cacheDir?: string | null;
}

export interface AudioGenRuntimeStatus {
  setupStage: AudioGenSetupStage;
  setupMessage: string | undefined;
  models: AudioGenModelRow[];
  downloadStatus: "idle" | "downloading" | "complete" | "error";
  downloadProgress: number;
  downloadError: string | undefined;
  /** 还没探过引擎时为空 */
  target?: EngineAudioTarget;
  /** 引擎模式的就绪状态(哪台引擎、模型是否就绪、原因);本机模式为空 */
  engine?: EngineAudioStatus;
}

export interface AudioGenGenerateResult {
  status: "accepted" | "blocked";
  outputPath?: string;
  outputSha256?: string;
  durationS?: number;
  samplingRate?: number;
  code?: string;
  message?: string;
}
