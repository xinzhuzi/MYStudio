// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import type { OpenExternalResult, UpdateCheckOptions, UpdateCheckResult } from "./update";
import type { ModelTestRequest, ModelTestResult } from "../lib/ai/model-test";
import type { TextCompletionRequest, TextCompletionResult } from "../lib/ai/text-completion";
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest, StudioWorkflowWindowSaveResult } from "./studio-workflow-window";
import type { ImageRequestPayload, ImageRequestResult } from "./api-image-request";
import type {
  DiagnosticsLogClearResult,
  DiagnosticsLogEntry,
  DiagnosticsLogEntryInput,
  DiagnosticsLogExportResult,
  DiagnosticsLogInfo,
  DiagnosticsLogOpenFolderResult,
  DiagnosticsLogQuery,
  DiagnosticsLogQueryResult,
} from "./diagnostics";
import type { TimelineRenderPlan } from "./editing";
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import type { StudioAssetListRequest, StudioAssetListResponse, StudioAssetSummary } from "./studio-assets";
import type {
  StudioVisualManualCreatePayload,
  StudioVisualManualDetail,
  StudioVisualManualImagesWritePayload,
  StudioVisualManualSummary,
  StudioVisualManualWritePayload,
} from "./studio-visual-manual";
import type { TtsRuntimeCommandResult, TtsRuntimeConfig, TtsRuntimeStatus } from "./tts";
import type { RemotionBrowserDownloadProgress, RemotionBrowserStatus } from "@rendering/contracts/remotion-browser-status";
import type {
  VideoWorkflowActionReplyV1,
  VideoWorkflowPluginActionRequestV1,
  VideoWorkflowReviewReplyV1,
  VideoWorkflowReviewRequestV1,
  VideoWorkflowStatusReplyV1,
  VideoWorkflowChapterRunReplyV1,
  VideoWorkflowChapterRunRequestV1,
  VideoWorkflowChapterApplyReplyV1,
  VideoWorkflowChapterApplyRequestV1,
  VideoWorkflowChapterReadReplyV1,
  VideoWorkflowChapterReadRequestV1,
} from "@rendering/contracts/video-workflow-ipc";
import type { RemotionWorkspaceRuntimeReply } from "@rendering/contracts/remotion-workspace-runtime";
import type {
  RemotionPreviewCreateReply,
  RemotionPreviewReleaseReply,
  RemotionShotPreviewCreateReply,
} from "@rendering/plugins/remotion/preview/remotion-preview-ipc";
import type { RemotionShotPlanV1 } from "@/lib/studio/remotion/shot-plan";
import type { RemotionShotRenderRequest } from "@rendering/plugins/remotion/renderer/remotion-shot-ipc";
import type { RemotionShotRenderResult } from "@rendering/plugins/remotion/renderer/remotion-shot-renderer";
import type { RemotionStudioEditingUpdatedEvent } from "@/electron/ipc/studio/remotion-studio-ipc";
import type {
  RemotionQueueCancelReply,
  RemotionQueueEnqueueChapterScenesReply,
  RemotionQueueEnqueueChapterScenesRequest,
  RemotionQueueEnqueueShotRequest,
  RemotionQueueRetryReply,
  RemotionQueueScopeReply,
  RemotionQueueSwitchReply,
} from "@rendering/plugins/remotion/queue/remotion-queue-ipc";
import type { RemotionQueueNotification } from "@rendering/plugins/remotion/queue/remotion-render-queue";
import type { RemotionChapterManifestBridge } from "@rendering/plugins/remotion/manifest/remotion-chapter-manifest-ipc";
import type { ProjectFolderBridge } from "@/electron/ipc/projects/project-folder-ipc";
import type {
  RemotionStudioEnsureSessionReply,
  RemotionStudioEnsureSessionRequest,
} from "@/electron/ipc/studio/remotion-studio-ipc";
import type {
  SelfMediaAccountListReply,
  SelfMediaConfigureProviderReply,
  SelfMediaConfigureProviderRequest,
  SelfMediaCreateTaskRequest,
  SelfMediaCreateTaskReply,
  SelfMediaDailyPublishStatsReply,
  SelfMediaListAccountsRequest,
  SelfMediaListTasksRequest,
  SelfMediaLoginReply,
  SelfMediaProviderListReply,
  SelfMediaSetAccountProxyReply,
  SelfMediaSetAccountProxyRequest,
  SelfMediaStartLoginRequest,
  SelfMediaTaskListReply,
  SelfMediaTaskProgressEvent,
  SelfMediaTaskReply,
  SelfMediaTaskRequest,
} from "../lib/self-media/ipc-contract";
import type {
  ProductListReply,
  ProductGetReply,
  ProductGetRequest,
  ProductUpsertReply,
  ProductUpsertRequest,
  ProductDeleteReply,
  ProductDeleteRequest,
} from "../lib/product/product-ipc-contract";
import type {
  TemplateListReply,
  TemplateGetReply,
  TemplateGetRequest,
  TemplateUpsertReply,
  TemplateUpsertRequest,
  TemplateDeleteReply,
  TemplateDeleteRequest,
  TemplateListByProductRequest,
  TemplateDeleteByProductRequest,
} from "../lib/template/template-ipc-contract";
import type {
  ExecuteResult,
  InventoryResult,
  RecoveryQueryResult,
  DeletionConfirmation,
  MetadataUpdateResult,
} from "@/types/artifacts";

// ---- Project folder phase-2 contract (move / import) ----
// Frozen renderer-side contract from task 08-15-project-location-phase2 design
// §2. Self-typed here (not re-imported from the main-process module) so the
// renderer surface does not depend on the parallel main-process implementation.
export type ProjectFolderMovePhase = "copying" | "verifying" | "finalizing";

export interface ProjectFolderMoveProgressEvent {
  projectId: string;
  phase: ProjectFolderMovePhase;
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
}

export type ProjectFolderMoveResult =
  | { ok: true; location: string; mode: "renamed" | "copied" }
  | {
      ok: false;
      code:
        | "MISSING_DIR"
        | "CONFLICT"
        | "PARENT_INVALID"
        | "NOT_WRITABLE"
        | "NESTED"
        | "CANCELLED"
        | "MOVE_FAILED";
      message?: string;
    };

export interface ProjectFolderCancelMoveResult {
  ok: true;
  cancelled: boolean;
}

export type ProjectFolderImportResult =
  | { ok: true; project: { id: string; name: string; location: string } }
  | {
      ok: false;
      // IMPORT_FAILED mirrors the main-process handler's in-band failure code
      // for id-rewrite/location-table errors — keep in sync with
      // electron/ipc/projects/project-folder-ipc.ts.
      code: "INVALID_PATH" | "NOT_A_PROJECT" | "ALREADY_REGISTERED" | "NESTED" | "IMPORT_FAILED";
      message?: string;
      existingProjectId?: string;
    };

export interface ProjectFolderMoveImportBridge {
  move: (
    projectId: string,
    projectName: string,
    targetParentDir: string,
  ) => Promise<ProjectFolderMoveResult>;
  cancelMove: (projectId: string) => Promise<ProjectFolderCancelMoveResult>;
  importFolder: (folderPath: string) => Promise<ProjectFolderImportResult>;
  onMoveProgress: (
    listener: (progress: ProjectFolderMoveProgressEvent) => void,
  ) => () => void;
}

/**
 * B-1(10-25-asset-prompt-layered-panel)assets:read-image-prompt-text 只读通道结果:
 * ok=true 回 tEXt(keyword=prompt)文本串(引擎实收工作流 JSON);ok=false 的 reason
 * 如实分型(降级矩阵消费,PRD §4.2):path-rejected 受管根白名单拒绝/file-missing
 * 断链/not-png 非 PNG(含 JPEG)/no-texr 无提示词元数据(实证 31/32 之外的降级位)/
 * read-failed 结构损坏或读失败/oversize 超 256KB 护栏。
 */
export type AssetImagePromptTextResult =
  | { ok: true; text: string }
  | { ok: false; reason: "path-rejected" | "file-missing" | "not-png" | "no-texr" | "read-failed" | "oversize" };

export {};

declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      mode?: "read" | "readwrite";
      startIn?: string;
    }) => Promise<FileSystemDirectoryHandle>;

    // Artifact management (new for artifact deletion task)
    electron?: {
      artifactInventory?: {
        scan: (projectId: string, chapterId?: string) => Promise<InventoryResult>;
        list: (projectId: string) => Promise<InventoryResult>;
      };
      artifactPlanDeletion?: {
        plan: (request: {
          projectId: string;
          chapterId: string;
          scope: "chapter" | "artifacts";
          artifactIds?: string[];
        }) => Promise<import("@/types/artifacts").PlanResult>;
      };
      artifactDeletion?: {
        execute: (request: {
          planId: string;
          fingerprint: string;
          confirmation: DeletionConfirmation;
        }) => Promise<ExecuteResult>;
        recovery: (projectId: string) => Promise<RecoveryQueryResult>;
      };
      artifactMetadata?: {
        update: (request: {
          projectId: string;
          artifactId: string;
          updates: { name?: string; notes?: string };
        }) => Promise<MetadataUpdateResult>;
      };
    };

    appEvents?: {
      onMainProcessMessage: (listener: (message: string) => void) => () => void;
    };
    selfMedia?: {
      listProviders: () => Promise<SelfMediaProviderListReply>;
      listAccounts: (request: SelfMediaListAccountsRequest) => Promise<SelfMediaAccountListReply>;
      listTasks: (request: SelfMediaListTasksRequest) => Promise<SelfMediaTaskListReply>;
      dailyPublishStats: () => Promise<SelfMediaDailyPublishStatsReply>;
      configureProvider: (request: SelfMediaConfigureProviderRequest) => Promise<SelfMediaConfigureProviderReply>;
      startLogin: (request: SelfMediaStartLoginRequest) => Promise<SelfMediaLoginReply>;
      setAccountProxy: (request: SelfMediaSetAccountProxyRequest) => Promise<SelfMediaSetAccountProxyReply>;
      createTask: (request: SelfMediaCreateTaskRequest) => Promise<SelfMediaCreateTaskReply>;
      pollTask: (request: SelfMediaTaskRequest) => Promise<SelfMediaTaskReply>;
      cancelTask: (request: SelfMediaTaskRequest) => Promise<SelfMediaTaskReply>;
      onProgress: (listener: (progress: SelfMediaTaskProgressEvent) => void) => () => void;
    };
    productBridge?: {
      list: () => Promise<ProductListReply>;
      get: (request: ProductGetRequest) => Promise<ProductGetReply>;
      upsert: (request: ProductUpsertRequest) => Promise<ProductUpsertReply>;
      delete: (request: ProductDeleteRequest) => Promise<ProductDeleteReply>;
    };
    templateBridge?: {
      list: () => Promise<TemplateListReply>;
      listByProduct: (request: TemplateListByProductRequest) => Promise<TemplateListReply>;
      get: (request: TemplateGetRequest) => Promise<TemplateGetReply>;
      upsert: (request: TemplateUpsertRequest) => Promise<TemplateUpsertReply>;
      delete: (request: TemplateDeleteRequest) => Promise<TemplateDeleteReply>;
      deleteByProduct: (request: TemplateDeleteByProductRequest) => Promise<TemplateDeleteReply>;
    };
    mystudioSmoke?: {
      enabled: boolean;
      userDataDir?: string;
    };
    renderHw?: {
      get: () => Promise<{ hardwareAcceleration: boolean }>;
      set: (settings: { hardwareAcceleration: boolean }) => Promise<{ hardwareAcceleration: boolean }>;
    };
    diagnosticsLog?: {
      write: (entry: DiagnosticsLogEntryInput) => Promise<DiagnosticsLogEntry>;
      query: (query?: DiagnosticsLogQuery) => Promise<DiagnosticsLogQueryResult>;
      getInfo: () => Promise<DiagnosticsLogInfo>;
      openFolder: () => Promise<DiagnosticsLogOpenFolderResult>;
      exportBundle: () => Promise<DiagnosticsLogExportResult>;
      clear: () => Promise<DiagnosticsLogClearResult>;
    };
    imageStorage?: {
      saveImage: (url: string, category: string, filename: string) => Promise<{ success: boolean; localPath?: string; error?: string }>;
      getImagePath: (localPath: string) => Promise<string | null>;
      moveImage: (localPath: string, category: string) => Promise<{ success: boolean; localPath?: string; error?: string }>;
      openCategoryFolder: (category: string) => Promise<{ success: boolean; path?: string; error?: string }>;
      readAsBase64: (localPath: string) => Promise<string | null>;
      getAbsolutePath: (localPath: string) => Promise<string | null>;
    };
    fileStorage?: {
      readStudioWorkflowWindow?: (request: StudioWorkflowWindowReadRequest) => Promise<StudioWorkflowWindowReadResponse>;
      saveStudioWorkflowWindow?: (request: StudioWorkflowWindowSaveRequest) => Promise<StudioWorkflowWindowSaveResult>;
      queryStudioWorkflowWindowSave?: (request: StudioWorkflowWindowSaveQuery) => Promise<StudioWorkflowWindowSaveResult>;
      getItem: (key: string) => Promise<string | null>;
      setItem: (key: string, value: string) => Promise<boolean>;
      removeItem: (key: string) => Promise<boolean>;
      renameItem?: (fromKey: string, toKey: string) => Promise<boolean>;
      exists: (key: string) => Promise<boolean>;
      listKeys: (prefix: string) => Promise<string[]>;
      listDirs: (prefix: string) => Promise<string[]>;
      removeDir: (prefix: string) => Promise<boolean>;
    };
    projectFolder?: ProjectFolderBridge & ProjectFolderMoveImportBridge;
    sourceMemory?: {
      build: (projectId: string) => Promise<{
        success: boolean;
        buildId?: string;
        recordCount?: number;
        plan?: {
          buildId: string;
          chunks: Array<{
            sourcePath: string;
            sourceSha256: string;
            chapterId: string;
            anchor: string;
            title: string;
            text: string;
          }>;
          changedSources: number;
          carriedStructuredCount: number;
        };
        error?: string;
      }>;
      search: (
        projectId: string,
        query: string,
        limit?: number,
      ) => Promise<{
        success: boolean;
        hits?: Array<{
          recordId: string;
          kind: string;
          title: string;
          sourcePath: string;
          sourceSha256: string;
          anchor: string;
          freshness: "fresh";
          score: number;
          snippet: string;
          chapterId?: string;
        }>;
        buildId?: string;
        degradedReason?: string;
        error?: string;
      }>;
      status: (projectId: string) => Promise<{
        success: boolean;
        status?: string;
        buildId?: string;
        recordCount?: number;
        structuredCount?: number;
        rawCount?: number;
        builtAt?: string;
        sources?: Array<{ path: string; sha256: string; size: number; mtimeMs: number }>;
        indexHealth?: "healthy" | "missing" | "corrupt" | "incompatible";
        recoverableArtifacts?: string[];
        degradedReason?: string;
        error?: string;
      }>;
      stageRecords: (
        projectId: string,
        buildId: string,
        records: Array<{
          kind: string;
          title: string;
          body: string;
          entities?: string[];
          confidence?: number;
          sourcePath: string;
          sourceSha256: string;
          chapterId: string;
          anchor: string;
        }>,
      ) => Promise<{ success: boolean; accepted?: number; rejected?: number; errors?: string[]; error?: string }>;
      commitBuild: (
        projectId: string,
        payload: { buildId: string; coverage?: Array<{ sourcePath: string; anchor: string; ok: boolean }> },
      ) => Promise<{
        success: boolean;
        buildId?: string;
        status?: string;
        structuredCount?: number;
        rawCount?: number;
        failedChunks?: number;
        error?: string;
      }>;
      rebuildIndex: (projectId: string) => Promise<{
        success: boolean;
        buildId?: string;
        indexHealth?: "healthy" | "missing" | "corrupt" | "incompatible";
        backupPath?: string;
        error?: string;
      }>;
    };
    projectFiles?: {
      writeText: (key: string, value: string) => Promise<{ success: boolean; filePath?: string; error?: string }>;
      writeBinary: (payload: { projectId: string; relativePath: string; bytes: ArrayBuffer }) => Promise<{
        success: boolean;
        url?: string;
        filePath?: string;
        size?: number;
        error?: string;
      }>;
      saveImage: (payload: { projectId: string; relativePath: string; source: string }) => Promise<{
        success: boolean;
        url?: string;
        filePath?: string;
        size?: number;
        error?: string;
      }>;
      move: (payload: { projectId: string; fromRelative: string; toRelative: string; replaceExisting?: boolean }) => Promise<{
        success: boolean;
        url?: string;
        error?: string;
      }>;
      readAsBase64: (url: string) => Promise<{
        success: boolean;
        base64?: string;
        mimeType?: string;
        size?: number;
        error?: string;
      }>;
      list: (payload: { projectId: string; relativePath: string }) => Promise<{ success: boolean; files?: string[]; error?: string }>;
      readText: (payload: { projectId: string; relativePath: string; raw?: boolean }) => Promise<{
        success: boolean;
        text?: string;
        size?: number;
        mimeType?: string;
        truncated?: boolean;
        error?: string;
      }>;
      getAbsolutePath: (url: string) => Promise<string | null>;
      removeText: (key: string) => Promise<{ success: boolean; error?: string }>;
    };
    imageProbe?: {
      size: (url: string) => Promise<{ width: number; height: number } | null>;
    };
    studioSkills?: {
      list: () => Promise<Array<{
        relativePath: string;
        filePath: string;
        storagePath: string;
        sourcePath?: string;
        size: number;
        updatedAt: number;
        isCustomized: boolean;
        isDeleted?: boolean;
        deletedAt?: number;
        sourceExists: boolean;
      }>>;
      readText: (relativePath: string) => Promise<{ success: boolean; content?: string; filePath?: string; storagePath?: string; error?: string }>;
      writeText: (relativePath: string, value: string) => Promise<{ success: boolean; filePath?: string; storagePath?: string; updatedAt?: number; error?: string }>;
      createText: (relativePath: string, value: string) => Promise<{
        success: boolean;
        relativePath?: string;
        filePath?: string;
        storagePath?: string;
        size?: number;
        updatedAt?: number;
        isCustomized?: boolean;
        sourceExists?: boolean;
        error?: string;
      }>;
      deleteText: (relativePath: string) => Promise<{ success: boolean; deleted?: boolean; error?: string }>;
      restoreText: (relativePath: string) => Promise<{
        success: boolean;
        relativePath?: string;
        filePath?: string;
        storagePath?: string;
        sourcePath?: string;
        size?: number;
        updatedAt?: number;
        isCustomized?: boolean;
        isDeleted?: boolean;
        sourceExists?: boolean;
        error?: string;
      }>;
    };
    studioVisualManuals?: {
      list: (options?: { refresh?: boolean }) => Promise<StudioVisualManualSummary[]>;
      read: (stylePath: string) => Promise<{ success: boolean; manual?: StudioVisualManualDetail; error?: string }>;
      write: (stylePath: string, payload: StudioVisualManualWritePayload) => Promise<{
        success: boolean;
        manual?: StudioVisualManualDetail;
        error?: string;
      }>;
      writeImages: (stylePath: string, payload: StudioVisualManualImagesWritePayload) => Promise<{
        success: boolean;
        manual?: StudioVisualManualDetail;
        error?: string;
      }>;
      create: (payload: StudioVisualManualCreatePayload) => Promise<{
        success: boolean;
        manual?: StudioVisualManualDetail;
        error?: string;
      }>;
      duplicate: (payload: { sourceStylePath: string; name: string; stylePath: string; projectId?: string }) => Promise<{
        success: boolean;
        manual?: StudioVisualManualDetail;
        error?: string;
      }>;
    };
    storageManager?: {
      getPaths: () => Promise<{
        basePath: string; defaultStorageBasePath?: string;
        projectPath: string;
        mediaPath: string;
        assetsPath: string;
        skillsPath: string;
        pythonRuntimeDir: string;
        modelCacheDir: string;
        cachePath: string;
      }>;
      selectDirectory: (defaultPath?: string) => Promise<string | null>;
      // Unified storage operations (single base path for projects, media, assets, and skills)
      validateDataDir: (dirPath: string) => Promise<{
        valid: boolean;
        projectCount?: number;
        mediaCount?: number;
        assetCount?: number;
        skillCount?: number;
        error?: string;
      }>;
      moveData: (newPath: string) => Promise<{ success: boolean; path?: string; error?: string }>;
      linkData: (dirPath: string) => Promise<{ success: boolean; path?: string; error?: string }>;
      exportData: (targetPath: string) => Promise<{ success: boolean; path?: string; error?: string }>;
      importData: (sourcePath: string) => Promise<{ success: boolean; error?: string }>;
      // Cache
      getCacheSize: () => Promise<{ total: number; details: Array<{ path: string; size: number }> }>;
      clearCache: (options?: { olderThanDays?: number }) => Promise<{ success: boolean; clearedBytes?: number; error?: string }>;
      updateConfig: (config: { autoCleanEnabled?: boolean; autoCleanDays?: number }) => Promise<boolean>;
    };
    electronAPI?: {
      // 1130 兼容别名(正身=顶层 Window.comfyWorkbench;宿主消费腿读这里,耐久修后退役)
      comfyWorkbench?: {
        bridgeAction: (payload: { kind: string; note: string; originProjectId: string; originEpisodeId: string }) =>
          Promise<{ ok: boolean; message: string }>;
      };
      saveFileDialog: (options: {
        localPath: string;
        defaultPath: string;
        filters: { name: string; extensions: string[] }[];
      }) => Promise<{ success: boolean; filePath?: string; canceled?: boolean; error?: string }>;
      openPath: (targetPath: string) => Promise<{ success: boolean; error?: string }>;
      showItemInFolder: (targetPath: string) => Promise<{ success: boolean; error?: string }>;
      openDevTools: () => Promise<{ success: boolean; error?: string }>;
      hyperFramesRegistryDepsCheck: () => Promise<{ installed: boolean; installedCount: number; totalCount: number }>;
      hyperFramesRegistryDepsDownload: () => Promise<{ success: boolean; downloaded: number; failed: string[] }>;
      testModel: (payload: ModelTestRequest) => Promise<ModelTestResult>;
      textCompletion: (payload: TextCompletionRequest) => Promise<TextCompletionResult>;
      imageRequest: (payload: ImageRequestPayload) => Promise<ImageRequestResult>;
      // 1011 thinking 进流:onChunk 第二参 kind 区分正文/思考增量
      textCompletionStream: (payload: TextCompletionRequest, onChunk: (delta: string, kind: "text" | "thinking") => void) => Promise<TextCompletionResult>;
    };
    appUpdater?: {
      getCurrentVersion: () => Promise<string>;
      checkForUpdates: (options?: UpdateCheckOptions) => Promise<UpdateCheckResult>;
      openExternalLink: (url: string) => Promise<OpenExternalResult>;
    };
    imageHostUploader?: {
      upload: (payload: {
        provider: {
          name: string;
          platform: string;
          baseUrl?: string;
          uploadPath?: string;
          apiKeyParam?: string;
          apiKeyHeader?: string;
          apiKeyFormField?: string;
          expirationParam?: string;
          imageField?: string;
          imagePayloadType?: 'base64' | 'file';
          nameField?: string;
          staticFormFields?: Record<string, string>;
          responseUrlField?: string;
          responseDeleteUrlField?: string;
        };
        apiKey: string;
        imageData: string;
        options?: {
          name?: string;
          expiration?: number;
        };
      }) => Promise<{
        success: boolean;
        url?: string;
        deleteUrl?: string;
        error?: string;
      }>;
    };
    studioRenderer?: {
      probeMedia: (filePath: string) => Promise<{
        path: string;
        sizeBytes: number;
        mtimeMs: number;
        sha256: string;
        duration: number;
        streams: string[];
      }>;
    };
    /** 10-27 H3 双通道 P2a:批量防休眠桥(N3——powerSaveBlocker prevent-app-suspension;
     *  只防空闲自动休眠,防不了手动合盖)。preload 未注入时缺省可选(单测环境)。 */
    h3BatchPowerSave?: {
      start: () => Promise<{ started: boolean; id: number; alreadyRunning?: boolean }>;
      stop: () => Promise<{ started: boolean }>;
    };
    /** 单镜截帧与视频元数据探测(09-15 teman-absorption P1a/P1b):
     *  抽帧走主进程 ffmpeg,帧图入项目数据区;probeVideo 供 A/B 对比器判帧对齐。 */
    shotKeyframes?: {
      extract: (payload: import("@/electron/ipc/studio/shot-keyframe-ipc").ShotKeyframeExtractRequestV1) =>
        Promise<import("@/electron/ipc/studio/shot-keyframe-ipc").ShotKeyframeExtractReplyV1>;
      probeVideo: (payload: import("@/electron/ipc/studio/shot-keyframe-ipc").ShotVideoProbeRequestV1) =>
        Promise<import("@/electron/ipc/studio/shot-keyframe-ipc").ShotVideoProbeReplyV1>;
    };
    remotionRuntime?: {
      status: () => Promise<RemotionBrowserStatus>;
      download: () => Promise<RemotionBrowserStatus>;
      onDownloadProgress: (
        listener: (progress: RemotionBrowserDownloadProgress) => void,
      ) => () => void;
      workspaceRuntime?: () => Promise<RemotionWorkspaceRuntimeReply>;
    };
    subtitleFonts?: {
      list: () => Promise<Array<{ id: string; label: string; family: string; fileName: string; sizeBytes: number }>>;
      import: () => Promise<{ success: true; font: { id: string; label: string; family: string; fileName: string; sizeBytes: number } } | { success: false; code: string; message?: string }>;
      delete: (fontId: string) => Promise<{ success: true } | { success: false; code: string; message?: string }>;
      read: (fontId: string) => Promise<{ success: true; data: ArrayBuffer } | { success: false; code: string; message?: string }>;
    };
    videoWorkflowPlugins?: {
      status: () => Promise<VideoWorkflowStatusReplyV1>;
      prepare: (request: VideoWorkflowPluginActionRequestV1) => Promise<VideoWorkflowActionReplyV1>;
      update: (request: VideoWorkflowPluginActionRequestV1) => Promise<VideoWorkflowActionReplyV1>;
      repair: (request: VideoWorkflowPluginActionRequestV1) => Promise<VideoWorkflowActionReplyV1>;
      rollback: (request: VideoWorkflowPluginActionRequestV1) => Promise<VideoWorkflowActionReplyV1>;
      review: (request: VideoWorkflowReviewRequestV1) => Promise<VideoWorkflowReviewReplyV1>;
      runChapter: (request: VideoWorkflowChapterRunRequestV1) => Promise<VideoWorkflowChapterRunReplyV1>;
      applyChapter: (request: VideoWorkflowChapterApplyRequestV1) => Promise<VideoWorkflowChapterApplyReplyV1>;
      readChapter: (request: VideoWorkflowChapterReadRequestV1) => Promise<VideoWorkflowChapterReadReplyV1>;
    };
    remotionPreview?: {
      create: (plan: TimelineRenderPlan) => Promise<RemotionPreviewCreateReply>;
      createShot?: (shotPlan: RemotionShotPlanV1) => Promise<RemotionShotPreviewCreateReply>;
      release: (sessionId: string) => Promise<RemotionPreviewReleaseReply>;
    };
    remotionShotRenderer?: {
      render: (request: RemotionShotRenderRequest) => Promise<RemotionShotRenderResult>;
      cancel: (jobId: string) => Promise<{ success: boolean; jobId: string; canceled: boolean; error?: string }>;
    };
    remotionChapterManifest?: RemotionChapterManifestBridge;
    remotionQueue?: {
      get: (scope: { projectId: string; chapterId: string }) => Promise<RemotionQueueScopeReply>;
      enqueueShot: (request: RemotionQueueEnqueueShotRequest) => Promise<RemotionQueueRetryReply>;
      enqueueChapterScenes?: (request: RemotionQueueEnqueueChapterScenesRequest) => Promise<RemotionQueueEnqueueChapterScenesReply>;
      retry: (jobId: string) => Promise<RemotionQueueRetryReply>;
      cancel: (jobId: string) => Promise<RemotionQueueCancelReply>;
      switchProject: (toProjectId: string) => Promise<RemotionQueueSwitchReply>;
      canSwitchProject?: (toProjectId: string) => Promise<RemotionQueueSwitchReply>;
      onJob: (listener: (notification: RemotionQueueNotification) => void) => () => void;
    };
    comfyWorkbench?: {
      bridgeAction: (payload: { kind: string; note: string; originProjectId: string; originEpisodeId: string }) =>
        Promise<{ ok: boolean; message: string }>;
    };
    remotionStudio?: {
      ensureSession: (request: RemotionStudioEnsureSessionRequest) => Promise<RemotionStudioEnsureSessionReply>;
      closeSession: (projectId: string) => Promise<{ status: "closed"; projectId: string }>;
      onEditingUpdated: (listener: (event: RemotionStudioEditingUpdatedEvent) => void) => () => void;
    };
    studioAssets?: {
      saveMaterial: (payload: { name: string; bytes: ArrayBuffer }) => Promise<{
        success: boolean;
        localPath?: string;
        filePath?: string;
        size?: number;
        error?: string;
      }>;
      list: (payload: StudioAssetListRequest) => Promise<{ items: StudioAssetSummary[]; total: number }>;
      get: (id: string) => Promise<StudioAssetSummary | null>;
      update: (payload: { id: string; updates: Record<string, unknown> }) => Promise<StudioAssetSummary | null>;
      delete: (id: string) => Promise<boolean>;
      add: (payload: { type: string; name: string; sourceFilePath?: string; description?: string; prompt?: string; setting?: string }) => Promise<StudioAssetSummary | null>;
      addImage: (payload: { assetId: string; imageName: string; sourceFilePath: string; kind?: string }) => Promise<StudioAssetSummary | null>;
      replaceImage: (payload: { assetId: string; sourceFilePath: string; imageName?: string }) => Promise<StudioAssetSummary | null>;
      removeImage: (payload: { assetId: string; imageFilePath: string }) => Promise<StudioAssetSummary | null>;
      renameImage: (payload: { assetId: string; imageFilePath: string; newName: string }) => Promise<StudioAssetSummary | null>;
      selectImageFile: () => Promise<string | null>;
      selectImageFiles: () => Promise<string[]>;
      selectAudioFile: () => Promise<string | null>;
      importFromToonflow: (payload: { type: string }) => Promise<{ success: boolean; imported: number }>;
      getByName: (payload: { type: string; name: string }) => Promise<StudioAssetSummary | null>;
      batchMatch: (payload: { type: string; names: string[] }) => Promise<Array<{ name: string; asset: StudioAssetSummary | null }>>;
      /** R4 族聚显(10-19-script-asset-corridor-blank):batchMatch 同源候选全集,updatedAt 倒序。旧 preload 缺席时渲染层回落本行图。 */
      listFamily?: (payload: { type: string; name: string }) => Promise<StudioAssetSummary[]>;
      readImageDataUrl: (id: string) => Promise<string | null>;
      resolveFileUrl: (url: string) => Promise<string | null>;
      /** asset-file://→data: URL(画布防污染链);L10(10-19 修复批)补声明:project-file 物化复用。 */
      readUrlDataUrl: (url: string) => Promise<string | null>;
      /**
       * B-1(10-25 图↔词溯源):只读提 PNG tEXt(keyword=prompt)文本串,不整图过桥。
       * filePath=资产库受管 files 根内相对路径(白名单外→ok:false reason:"path-rejected")。
       */
      readImagePromptText: (payload: { filePath: string }) => Promise<AssetImagePromptTextResult>;
    };
    ttsRuntime?: {
      status: () => Promise<TtsRuntimeStatus>;
      start: () => Promise<TtsRuntimeCommandResult>;
      setup: () => Promise<TtsRuntimeCommandResult>;
      stop: () => Promise<TtsRuntimeCommandResult>;
      migrateStorage: () => Promise<TtsRuntimeCommandResult>;
      getConfig: () => Promise<TtsRuntimeConfig>;
      setConfig: (config: Partial<TtsRuntimeConfig>) => Promise<TtsRuntimeCommandResult>;
      setModelCacheDir: (dirPath: string) => Promise<TtsRuntimeCommandResult>;
      request: (payload: { method: string; path: string; body?: unknown }) => Promise<unknown>;
      requestBytes: (payload: { method: string; path: string; body?: unknown }) => Promise<{ data: ArrayBuffer; mimeType?: string }>;
      requestFormData: (payload: { path: string; audioFilePath: string; referenceText?: string }) => Promise<unknown>;
      readRequirements: () => Promise<{ content: string; path: string } | null>;
      scanModelInventory: () => Promise<import("@/types/tts").BackendModelStatus[]>;
      delete: () => Promise<TtsRuntimeCommandResult>;
      resolveReferenceAudioPath: (audioPath: string) => Promise<string | null>;
    };
    videoPipelineLogBundle?: {
      export: (payload: { projectId: string; chapterId: string; revision?: number }) => Promise<{
        success: boolean;
        path?: string;
        error?: string;
      }>;
    };
    imageGenRuntime?: {
      probe: (request?: import("@rendering/contracts/image-gen-workflow").ImageGenRuntimeLifecycleRequestV1) => Promise<import("@rendering/contracts/image-gen-workflow").ImageGenRuntimeStatusV1>;
      prepare: (request?: import("@rendering/contracts/image-gen-workflow").ImageGenRuntimeLifecycleRequestV1) => Promise<import("@rendering/contracts/image-gen-workflow").ImageGenRuntimeActionReplyV1>;
      rollback: (request?: import("@rendering/contracts/image-gen-workflow").ImageGenRuntimeLifecycleRequestV1) => Promise<import("@rendering/contracts/image-gen-workflow").ImageGenRuntimeActionReplyV1>;
      status: () => Promise<import("@/types/image-gen").ImageGenRuntimeStatus>;
      setup: () => Promise<import("@/types/image-gen").ImageGenRuntimeStatus>;
      stop: () => Promise<import("@/types/image-gen").ImageGenRuntimeStatus>;
      scanModel: () => Promise<{ models: import("@/types/image-gen").ImageGenModelRow[] }>;
      downloadModel: (model: string) => Promise<{ accepted: boolean; message: string }>;
      setActiveModel: (model: string) => Promise<{ accepted: boolean; message: string }>;
      /** 装机随机令牌(0924):sidecar 17595 鉴权源,按需取用(不落 localStorage) */
      localImageToken: () => Promise<string>;
    };
    /** 漫影云中继执行面(09-10 云端收编):main 中继把引擎「漫影 云端生图」
     * 请求转进渲染层,由 lib/ai 云链单源执行后应答。 */
    comfyCloudRelay?: {
      onGenerateRequest: (
        listener: (request: {
          id: string;
          payload: { prompt: string; negativePrompt?: string; aspectRatio?: string; referenceB64s?: string[] };
        }) => void,
      ) => () => void;
      respond: (response: {
        id: string;
        ok: boolean;
        imageB64?: string;
        mediaId?: string;
        error?: string;
      }) => Promise<boolean>;
    };
    mcpRuntime?: {
      testServer: (config: {
        transport: "stdio" | "http";
        command?: string;
        args?: string[];
        env?: Record<string, string>;
        url?: string;
        headers?: Record<string, string>;
      }) => Promise<
        | { ok: true; serverName?: string; tools: { name: string; description?: string }[] }
        | { ok: false; error: string }
      >;
      disconnect: (serverId: string) => Promise<{ ok: boolean }>;
    };
    seedvr2Restore?: {
      probe: () => Promise<import("@rendering/contracts/seedvr2-restore").SeedVr2ProbeResultV1>;
    };
    audioGenRuntime?: {
      status: () => Promise<import("@/types/audio-gen").AudioGenRuntimeStatus>;
      setup: () => Promise<import("@/types/audio-gen").AudioGenRuntimeStatus>;
      scanModel: () => Promise<{ models: import("@/types/audio-gen").AudioGenModelRow[] }>;
      downloadModel: () => Promise<{ accepted: boolean; message: string }>;
      generate: (payload: { prompt: string; seconds?: number; outputDir: string }) => Promise<import("@/types/audio-gen").AudioGenGenerateResult>;
    };
    artifactInventory?: {
      scan: (projectId: string, chapterId?: string) => Promise<InventoryResult>;
      list: (projectId: string) => Promise<InventoryResult>;
    };
    artifactPlanDeletion?: {
      plan: (request: {
        projectId: string;
        chapterId: string;
        scope: "chapter" | "artifacts";
        artifactIds?: string[];
      }) => Promise<import("@/types/artifacts").PlanResult>;
    };
    artifactDeletion?: {
      execute: (request: {
        planId: string;
        fingerprint: string;
        confirmation: DeletionConfirmation;
      }) => Promise<ExecuteResult>;
      recovery: (projectId: string) => Promise<RecoveryQueryResult>;
    };
    artifactMetadata?: {
      update: (request: {
        projectId: string;
        artifactId: string;
        updates: { name?: string; notes?: string };
      }) => Promise<MetadataUpdateResult>;
    };
  }
}
