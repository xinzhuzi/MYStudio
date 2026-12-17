// Renderer-facing types for the local music generation runtime.
// 1216 音乐/音效生成改走引擎:状态里多出 target / engine(同 sfx-gen)。
// 1217 底:原 types/engine-audio.ts 的两组类型并入本件(消掉只靠 type-only 边可达的
// 独立件,arch 基线清账);语义不变——与主进程 engine-audio-gen-client 的
// EngineAudioStatus 同形,后端真源是 comfyui/audio_gen_status.py 的应答。

export type EngineAudioReason =
  | "ready"
  | "model-missing"
  | "node-missing"
  | "engine-unreachable"
  | "node-status-unavailable";

export interface EngineAudioStatus {
  /** 当前引擎有音乐/音效节点,生成可以投给它 */
  available: boolean;
  engineUrl: string;
  /** 引擎是否在另一台机器上 */
  remote: boolean;
  /** 给人看的引擎名(主机名[:端口] 或「本机引擎」) */
  engineLabel: string;
  /** 该引擎所在机器上模型是否就绪 */
  modelReady: boolean;
  /** 模型目录(在引擎那台机器上;远端时本机打不开) */
  modelDir: string | null;
  device: string | null;
  reason: EngineAudioReason;
  message: string;
}

/** 生成在哪台引擎上跑:engine=当前 ComfyUI 引擎;local=本机进程(回退) */
export type EngineAudioTarget = "engine" | "local";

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
