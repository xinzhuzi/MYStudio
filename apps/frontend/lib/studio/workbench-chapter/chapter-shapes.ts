/**
 * 工作台↔章节翻译器·结构类型(P3)。
 *
 * 本文件夹必须零外部依赖(页面 apps/workbench-shotcraft、宿主 electron/main、
 * frontend 测试三方都直接引这里的纯函数;两边各自的 tsconfig 别名不同,只有
 * 相对零导入能同时进三方的编译程序)。类型因此按结构镜像两边真源:
 *  - ChapterProject 族 = apps/frontend/types/editing.ts 的 EditingProjectV1 族
 *    (validateEditingProject 是运行时门,结构漂移会在宿主持久化处当场红);
 *  - WorkbenchProject 族 = apps/workbench-shotcraft/src/types.ts 的 ProjectData 族
 *    (兼容性由 workbench-chapter.test.ts 的编译期断言钉住)。
 */

// ── 章节侧(EditingProjectV1 结构镜像) ─────────────────────────────────────

export interface ChapterEvidence {
  storyboardId?: string;
  cueId?: string;
  trackId?: string;
  candidateId?: string;
  mediaId?: string;
  sourceRunId?: string;
  sourceFingerprint?: string;
  outputVersion?: number;
  remotionJobId?: string;
  remotionEvidenceSha256?: string;
  remotionInputHash?: string;
  remotionBundleContentHash?: string;
  [key: string]: unknown;
}

export interface ChapterClipSource {
  kind: "storyboardImage" | "storyboardVideo" | "videoCandidate" | "audio" | "text" | "asset";
  path?: string;
  text?: string;
  evidence: ChapterEvidence;
}

export interface ChapterTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
}

export interface ChapterEnvelopePoint {
  timeUs: number;
  gain: number;
}

export interface ChapterSubtitleMetadata {
  sourceFormat: "generated" | "srt" | "ass";
  warnings?: string[];
}

export interface ChapterClip {
  id: string;
  trackId: string;
  name: string;
  source: ChapterClipSource;
  startUs: number;
  durationUs: number;
  trimStartUs: number;
  speed: number;
  volume: number;
  muted: boolean;
  transform?: ChapterTransform;
  fadeInUs?: number;
  fadeOutUs?: number;
  envelope?: ChapterEnvelopePoint[];
  subtitle?: ChapterSubtitleMetadata;
  stale?: boolean;
  staleReason?: string;
  [key: string]: unknown;
}

export interface ChapterTrack {
  id: string;
  kind: "video" | "image" | "overlay" | "text" | "voice" | "bgm" | "sfx" | "effect";
  name: string;
  order: number;
  clipIds: string[];
  muted: boolean;
  locked: boolean;
  [key: string]: unknown;
}

export interface ChapterTransition {
  id: string;
  fromClipId: string;
  toClipId: string;
  effectId: string;
  params?: Record<string, string | number | boolean>;
  durationUs?: number;
  [key: string]: unknown;
}

export interface ChapterEffect {
  id: string;
  effectId: string;
  targetClipId?: string;
  targetTrackId?: string;
  startUs: number;
  durationUs: number;
  params: Record<string, string | number | boolean>;
  enabled: boolean;
  [key: string]: unknown;
}

export interface ChapterProposal {
  id: string;
  effectId: string;
  targetClipId?: string;
  targetTrackId?: string;
  startUs: number;
  durationUs: number;
  params: Record<string, string | number | boolean>;
  reason: string;
  confidence: number;
  sourceEvidence: ChapterEvidence;
  status: string;
  [key: string]: unknown;
}

export interface ChapterRenderSettings {
  width: number;
  height: number;
  fps: number;
  codec: "h264";
  subtitleMode: "burn-in" | "none";
  subtitleFont?: string;
  chapterGrade?: { lutId: string; blend: number };
  atmosphereMode?: "ai" | "off";
  subtitleSfxEnabled?: boolean;
  chapterOpening?: { wordmark: string; kicker?: string };
  chapterOutro?: { tagline: string; shortMark: string };
  beatSnapEnabled?: boolean;
  loudnessLufs: number;
  truePeakDbtp: number;
  audioDucking?: { reductionDb: number; attackUs: number; releaseUs: number };
  [key: string]: unknown;
}

export interface ChapterProject {
  schemaVersion: 1;
  id: string;
  projectId: string;
  episodeId: string;
  name: string;
  revision: number;
  sourceSnapshotHash: string;
  sourceRunId?: string;
  createdBy: "auto" | "manual";
  manuallyEdited: boolean;
  stale: boolean;
  staleReason?: string;
  renderSettings: ChapterRenderSettings;
  tracks: ChapterTrack[];
  clips: ChapterClip[];
  transitions: ChapterTransition[];
  effects: ChapterEffect[];
  proposals: ChapterProposal[];
  createdAt: number;
  updatedAt: number;
  [key: string]: unknown;
}

// ── 工作台侧(ProjectData 结构镜像;字段语义见 workbench-shotcraft/src/types.ts) ──

export interface WorkbenchClip {
  id: string;
  cardId: string;
  start: number;
  duration: number;
  inOffset: number;
  speed: number;
  opacity: number;
  scale: number;
  x: number;
  y: number;
  props: Record<string, unknown>;
  label?: string;
}

export interface WorkbenchTrack {
  id: string;
  name: string;
  hidden?: boolean;
  clips: WorkbenchClip[];
}

export interface WorkbenchProject {
  name: string;
  fps: number;
  width: number;
  height: number;
  background?: string;
  tracks: WorkbenchTrack[];
}

// ── 上下文与素材白名单(P3 上下文契约,形状施工定) ──────────────────────────

/** 素材白名单条目:宿主 MediaBridgeServer 会话按路径注册并给出 capability URL。 */
export interface WorkbenchMediaEntry {
  /** 章节工程里的素材绝对路径(forward 按 source.path 匹配;backward 经 mediaToPath 还原) */
  path: string;
  /** 媒体桥 capability URL(页面可直接播放;关工作台即吊销) */
  url: string;
  kind: "video" | "audio";
  /** 素材面板展示名 */
  label: string;
}

/** 章 manifest sharedAudioBindings 映射后的 chapterAudio 条目(缺口 A,1201;映射见 chapter-audio.ts)。
 *  src/label 是宿主 buildWorkbenchMediaWhitelist 的读口(白名单=片段素材+章共享音频,同会话登记
 *  capability URL);其余字段与原条目(binding)原样带出,供页面只读展示。 */
export interface ChapterAudioEntry {
  /** 素材绝对路径(项目内相对路径经宿主含根校验解析) */
  src: string;
  /** 素材面板展示名(按角色编号,如「背景音乐 1」) */
  label: string;
  kind: "audio";
  /** 章级共享音频角色(bgm / ambience;其它原样) */
  role: string;
  bindingId: string;
  chapterStartUs: number;
  durationUs: number;
  volume: number;
  /** manifest 原条目,原样带出 */
  binding: Record<string, unknown>;
  [key: string]: unknown;
}

/** 工作台打开上下文(P3 详设上下文契约;章节 manifest 的 sharedAudioBindings 经映射带出)。 */
export interface WorkbenchChapterContext {
  originProjectId: string;
  originEpisodeId: string;
  /** 打开时章节工程的 revision(存盘竞争基线;无存盘工程=0) */
  baseRevision: number;
  /** 章节工程(EditingProjectV1 JSON;无存盘工程=宿主内存现算的初始稿,不落盘) */
  chapterProject: ChapterProject;
  /** 章 manifest 的 sharedAudioBindings 映射条目({src,label,…};缺 manifest=空数组;只读展示) */
  chapterAudio: Array<Record<string, unknown>>;
  /** 本章素材白名单(MediaBridgeServer 会话 URL) */
  mediaUrls: WorkbenchMediaEntry[];
  updatedAt: number;
}

/**
 * 一次打开的暂存载荷(宿主 POST /comfy/bridge/workbench/context → 节点包 loader GET 轮询取)。
 * 成功=上下文本体+openId;宿主拒答/失败=openId+openFailed(此时 chapterProject 等只为过 sidecar
 * 形状校验,mediaUrls 恒空)。loader 只认本次 openId 的暂存——上次打开留下的旧件不被误读。
 */
export interface WorkbenchOpenStash extends WorkbenchChapterContext {
  /** 本次打开的标识(loader 生成,经 workbench-open 动作 note 往返) */
  openId?: string;
  /** 有它=本次打开失败;message 为可读原因(多行,含处置建议),页面呈现在空态 */
  openFailed?: { message: string };
}

/** 翻译时的素材还原表:capability URL → 章节素材绝对路径(宿主从会话登记反推)。 */
export type MediaToPath = ReadonlyMap<string, string>;
