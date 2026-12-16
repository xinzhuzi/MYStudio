// Renderer-facing types for the local sfx generation runtime (08-19-local-sfx-generation).
// 1216 音乐/音效生成改走引擎:状态里多出 target / engine——生成在当前 ComfyUI 引擎上跑,
// 引擎没有节点或不可达时回退本机进程(target=local)。

import type { EngineAudioStatus, EngineAudioTarget } from "@/types/engine-audio";

/** 与 backend/sfx_gen/worker.py 的钳制保持同参 */
export const SFX_MIN_DURATION_S = 0.5;
export const SFX_MAX_DURATION_S = 5;

export type SfxGenSetupStage = "idle" | "checking" | "ready" | "failed";

export interface SfxGenModelRow {
  modelName: string;
  label: string;
  downloaded: boolean;
  sizeMb: number | null;
  repoId: string;
  enabled?: boolean;
  /** 模型目录:本机路径(本机模式)或引擎那台机器上的路径(引擎模式) */
  cacheDir?: string | null;
}

export interface SfxGenRuntimeStatus {
  setupStage: SfxGenSetupStage;
  setupMessage: string | undefined;
  models: SfxGenModelRow[];
  downloadStatus: "idle" | "downloading" | "complete" | "error";
  downloadProgress: number;
  downloadError: string | undefined;
  /** 模型实际落盘目录(与本地音乐生成/TTS 共用缓存) */
  modelCacheDir?: string;
  /** 还没探过引擎时为空 */
  target?: EngineAudioTarget;
  /** 引擎模式的就绪状态(哪台引擎、模型是否就绪、原因);本机模式为空 */
  engine?: EngineAudioStatus;
}

export interface SfxGenGenerateResult {
  status: "accepted" | "blocked";
  outputPath?: string;
  outputSha256?: string;
  durationS?: number;
  samplingRate?: number;
  seed?: number;
  code?: string;
  message?: string;
}
