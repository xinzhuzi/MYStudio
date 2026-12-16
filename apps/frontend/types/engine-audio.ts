// 渲染层看到的「音乐/音效在 ComfyUI 引擎上」状态(1216 音乐/音效生成改走引擎)。
// 与主进程 engine-audio-gen-client 的 EngineAudioStatus 同形;后端真源是
// comfyui/audio_gen_status.py 的应答。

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
