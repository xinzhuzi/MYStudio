import { ipcRenderer, contextBridge, type IpcRendererEvent } from 'electron'
// c6ece0e 拆分后 vite 构建入口仍只有本文件:不引回 runtime 侧,其 29 个桥
// (ttsRuntime/studioAssets/mystudioSmoke/imageGenRuntime 生命周期等)整体缺席
// 打包产物。两侧桥名零交集,side-effect 装配安全。
import { comfyWorkbench } from './preload-runtime'
import type { ModelTestRequest, ModelTestResult } from '../../lib/ai/model-test'
import type { TextCompletionRequest, TextCompletionResult } from '../../lib/ai/text-completion'
import type { ImageRequestPayload, ImageRequestResult } from '../../types/api-image-request'
import type { DiagnosticsLogEntryInput, DiagnosticsLogQuery } from '../../types/diagnostics'
import type { StudioVisualManualCreatePayload, StudioVisualManualImagesWritePayload, StudioVisualManualWritePayload } from '../../types/studio-visual-manual'
import type { UpdateCheckOptions } from '../../types/update'
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowReadResponse, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest, StudioWorkflowWindowSaveResult } from '../../types/studio-workflow-window'
import type { QuitSaveHandshakeAborted, QuitSaveHandshakeDeadline, QuitSaveHandshakeStart, QuitSaveDrainReport, QuitSaveHandshakeSettledReply, StudioHeldDirtyNotice } from '../../types/studio-quit-save-handshake'
import { QUIT_SAVE_HANDSHAKE_ABORTED_IPC, QUIT_SAVE_HANDSHAKE_DEADLINE_IPC, QUIT_SAVE_HANDSHAKE_READY_IPC, QUIT_SAVE_HANDSHAKE_SETTLED_IPC, QUIT_SAVE_HANDSHAKE_START_IPC, STUDIO_WORKFLOW_HELD_DIRTY_IPC } from '../../types/studio-quit-save-handshake'
import { QUIT_HOLD_STATE_IPC, type QuitHoldState } from '../main/quit-guard'

contextBridge.exposeInMainWorld('quitHold', {
  onQuitHoldState(listener: (state: QuitHoldState) => void) {
    const wrapped = (_event: IpcRendererEvent, state: QuitHoldState) => listener(state)
    ipcRenderer.on(QUIT_HOLD_STATE_IPC, wrapped)
    return () => ipcRenderer.removeListener(QUIT_HOLD_STATE_IPC, wrapped)
  },
})

// 退出前保存握手(设计 §3.3):窄接口,不暴露原始 ipcRenderer。ready 与 held-dirty 单向发往主进程,
// start / deadline / aborted 是主进程推来的,settled 是回报(invoke,回 { accepted })。
contextBridge.exposeInMainWorld('quitSaveHandshake', {
  ready: () => ipcRenderer.send(QUIT_SAVE_HANDSHAKE_READY_IPC),
  settled: (report: QuitSaveDrainReport): Promise<QuitSaveHandshakeSettledReply> => ipcRenderer.invoke(QUIT_SAVE_HANDSHAKE_SETTLED_IPC, report),
  onStart(listener: (start: QuitSaveHandshakeStart) => void) {
    const wrapped = (_event: IpcRendererEvent, start: QuitSaveHandshakeStart) => listener(start)
    ipcRenderer.on(QUIT_SAVE_HANDSHAKE_START_IPC, wrapped)
    return () => ipcRenderer.removeListener(QUIT_SAVE_HANDSHAKE_START_IPC, wrapped)
  },
  onDeadline(listener: (deadline: QuitSaveHandshakeDeadline) => void) {
    const wrapped = (_event: IpcRendererEvent, deadline: QuitSaveHandshakeDeadline) => listener(deadline)
    ipcRenderer.on(QUIT_SAVE_HANDSHAKE_DEADLINE_IPC, wrapped)
    return () => ipcRenderer.removeListener(QUIT_SAVE_HANDSHAKE_DEADLINE_IPC, wrapped)
  },
  onAborted(listener: (aborted: QuitSaveHandshakeAborted) => void) {
    const wrapped = (_event: IpcRendererEvent, aborted: QuitSaveHandshakeAborted) => listener(aborted)
    ipcRenderer.on(QUIT_SAVE_HANDSHAKE_ABORTED_IPC, wrapped)
    return () => ipcRenderer.removeListener(QUIT_SAVE_HANDSHAKE_ABORTED_IPC, wrapped)
  },
})

contextBridge.exposeInMainWorld('diagnosticsLog', {
  write: (entry: DiagnosticsLogEntryInput) => ipcRenderer.invoke('diagnostics-log-write', entry),
  query: (query?: DiagnosticsLogQuery) => ipcRenderer.invoke('diagnostics-log-query', query),
  getInfo: () => ipcRenderer.invoke('diagnostics-log-get-info'),
  openFolder: () => ipcRenderer.invoke('diagnostics-log-open-folder'),
  exportBundle: () => ipcRenderer.invoke('diagnostics-log-export-bundle'),
  clear: () => ipcRenderer.invoke('diagnostics-log-clear'),
})

// Image storage API
contextBridge.exposeInMainWorld('imageStorage', {
  // Save image from URL to local storage
  saveImage: (url: string, category: string, filename: string) => 
    ipcRenderer.invoke('save-image', { url, category, filename }),
  
  // Get actual file path for a local-image:// URL
  getImagePath: (localPath: string) => 
    ipcRenderer.invoke('get-image-path', localPath),
  
  // Open the OS folder for a media category (e.g. 'ai-image' generated images)
  openCategoryFolder: (category: string) =>
    ipcRenderer.invoke('open-media-category', category),

  // Move a local media file into another storage category
  moveImage: (localPath: string, category: string) =>
    ipcRenderer.invoke('move-image', { localPath, category }),
  
  // Read local image as base64 (for AI API calls like video generation)
  readAsBase64: (localPath: string) => 
    ipcRenderer.invoke('read-image-base64', localPath),
  
  // Get absolute file path (for local video generation tools like FFmpeg)
  getAbsolutePath: (localPath: string) => 
    ipcRenderer.invoke('get-absolute-path', localPath),
})

// File storage API for app data (unlimited size)
contextBridge.exposeInMainWorld('fileStorage', {
  readStudioWorkflowWindow: (request: StudioWorkflowWindowReadRequest): Promise<StudioWorkflowWindowReadResponse> => ipcRenderer.invoke('studio-workflow-read-window', request),
  saveStudioWorkflowWindow: (request: StudioWorkflowWindowSaveRequest): Promise<StudioWorkflowWindowSaveResult> => ipcRenderer.invoke('studio-workflow-save-window', request),
  queryStudioWorkflowWindowSave: (request: StudioWorkflowWindowSaveQuery): Promise<StudioWorkflowWindowSaveResult> => ipcRenderer.invoke('studio-workflow-save-status', request),
  // 退出前保存握手:暂存槽有无未派发的值,单向通报(只带项目号、读号与长度)。
  noteHeldDirty: (notice: StudioHeldDirtyNotice) => ipcRenderer.send(STUDIO_WORKFLOW_HELD_DIRTY_IPC, notice),
  getItem: (key: string) => ipcRenderer.invoke('file-storage-get', key),
  setItem: (key: string, value: string) => ipcRenderer.invoke('file-storage-set', key, value),
  removeItem: (key: string) => ipcRenderer.invoke('file-storage-remove', key),
  renameItem: (fromKey: string, toKey: string) => ipcRenderer.invoke('file-storage-rename', fromKey, toKey),
  exists: (key: string) => ipcRenderer.invoke('file-storage-exists', key),
  listKeys: (prefix: string) => ipcRenderer.invoke('file-storage-list', prefix),
  listDirs: (prefix: string) => ipcRenderer.invoke('file-storage-list-dirs', prefix),
  removeDir: (prefix: string) => ipcRenderer.invoke('file-storage-remove-dir', prefix),
})

// safeStorage 加解密桥(0924 C1 专项:API 密钥落盘加密)。主进程三通道一律
// 返回显式结果对象不抛错,渲染层适配器据此区分「环境不可用」与「密文损坏」。
contextBridge.exposeInMainWorld('secureStorage', {
  isEncryptionAvailable: () => ipcRenderer.invoke('secure-storage-is-available'),
  encrypt: (plaintext: string) => ipcRenderer.invoke('secure-storage-encrypt', plaintext),
  decrypt: (cipher: string) => ipcRenderer.invoke('secure-storage-decrypt', cipher),
})

// C1③ leveldb 明文物理清除桥(0924:两拍协议渲染侧执行面)。getMode/getStagedSync
// 用 sendSync 同步应答——拍1 回写必须先于一切 store 模块求值(ESM 按导入序,消费
// 模块在 main.tsx 首位);主进程侧一律 ipcMain.on + event.returnValue,显式结果
// 对象绝不向渲染层抛错(先例:上方 secureStorage)。
contextBridge.exposeInMainWorld('c1Purge', {
  getMode: (): { mode: 'idle' | 'pending' | 'quarantine' } =>
    ipcRenderer.sendSync('purge:get-mode'),
  getStagedSync: ():
    | { ok: true; entries: Array<[string, string]> }
    | { ok: false; reason: string } =>
    ipcRenderer.sendSync('purge:get-staged'),
  stage: (entries: Array<[string, string]>) => ipcRenderer.invoke('purge:stage', entries),
  confirm: () => ipcRenderer.invoke('purge:confirm'),
  relaunch: () => ipcRenderer.invoke('purge:relaunch'),
})

contextBridge.exposeInMainWorld('sourceMemory', {
  build: (projectId: string) => ipcRenderer.invoke('source-memory-build', projectId),
  search: (projectId: string, query: string, limit?: number) =>
    ipcRenderer.invoke('source-memory-search', projectId, query, limit),
  status: (projectId: string) => ipcRenderer.invoke('source-memory-status', projectId),
  stageRecords: (projectId: string, buildId: string, records: unknown[]) =>
    ipcRenderer.invoke('source-memory-stage-records', projectId, buildId, records),
  commitBuild: (projectId: string, payload: { buildId: string; coverage?: Array<{ sourcePath: string; anchor: string; ok: boolean }> }) =>
    ipcRenderer.invoke('source-memory-commit-build', projectId, payload),
  rebuildIndex: (projectId: string) => ipcRenderer.invoke('source-memory-rebuild-index', projectId),
})

contextBridge.exposeInMainWorld('projectFiles', {
  writeText: (key: string, value: string) => ipcRenderer.invoke('project-file-write-text', key, value),
  writeBinary: (payload: { projectId: string; relativePath: string; bytes: ArrayBuffer }) =>
    ipcRenderer.invoke('project-file-write-binary', payload),
  saveImage: (payload: { projectId: string; relativePath: string; source: string }) =>
    ipcRenderer.invoke('project-file-save-image', payload),
  readAsBase64: (url: string) => ipcRenderer.invoke('project-file-read-base64', url),
  readText: (payload: { projectId: string; relativePath: string; raw?: boolean }) =>
    ipcRenderer.invoke('project-file-read-text', payload),
  list: (payload: { projectId: string; relativePath: string }) =>
    ipcRenderer.invoke('project-file-list', payload),
  getAbsolutePath: (url: string) => ipcRenderer.invoke('project-file-get-absolute-path', url),
  move: (payload: { projectId: string; fromRelative: string; toRelative: string; replaceExisting?: boolean }) =>
    ipcRenderer.invoke('project-file-move', payload),
  deleteFile: (payload: { projectId: string; relativePath: string }) =>
    ipcRenderer.invoke('project-file-delete', payload),
  removeText: (key: string) => ipcRenderer.invoke('project-file-remove-text', key),
})

// Image header size probing — dimensions only, never transfers image data
// (resolution badges must not pull multi-MB originals into the renderer).
contextBridge.exposeInMainWorld('imageProbe', {
  size: (url: string) => ipcRenderer.invoke('image-probe-size', url),
})

// Per-project external folder lifecycle (create/rename/remove/status + phase-2 move/import).
// Move progress is pushed main→renderer on 'project-folder-move-progress' (one
// payload per project move); the wrapper style mirrors selfMedia.onProgress.
type ProjectFolderMoveProgressPayload = {
  projectId: string
  phase: 'copying' | 'verifying' | 'finalizing'
  filesDone: number
  filesTotal: number
  bytesDone: number
  bytesTotal: number
}

contextBridge.exposeInMainWorld('projectFolder', {
  prepare: (projectId: string, parentDir: string, projectName: string) =>
    ipcRenderer.invoke('project-folder-prepare', projectId, parentDir, projectName),
  rename: (projectId: string, newName: string) =>
    ipcRenderer.invoke('project-folder-rename', projectId, newName),
  // 1015 资产知情守卫:第二参载荷透传(含资产项目须 confirmAssetDeletion===true,
  // 单参调用=探测式删除,主进程回 ASSET_DELETION_UNCONFIRMED+体量披露)。
  remove: (projectId: string, payload?: { confirmAssetDeletion?: boolean }) =>
    ipcRenderer.invoke('project-folder-remove', projectId, payload),
  status: (projectId: string) => ipcRenderer.invoke('project-folder-status', projectId),
  copyNovel: (sourceProjectId: string, targetProjectId: string) =>
    ipcRenderer.invoke('project-folder-copy-novel', sourceProjectId, targetProjectId),
  move: (projectId: string, projectName: string, targetParentDir: string) =>
    ipcRenderer.invoke('project-folder-move', projectId, projectName, targetParentDir),
  cancelMove: (projectId: string) =>
    ipcRenderer.invoke('project-folder-move-cancel', projectId),
  importFolder: (folderPath: string) =>
    ipcRenderer.invoke('project-folder-import', folderPath),
  onMoveProgress(listener: (progress: ProjectFolderMoveProgressPayload) => void) {
    const wrapped = (_event: IpcRendererEvent, payload: ProjectFolderMoveProgressPayload) => listener(payload)
    ipcRenderer.on('project-folder-move-progress', wrapped)
    return () => ipcRenderer.removeListener('project-folder-move-progress', wrapped)
  },
})

contextBridge.exposeInMainWorld('studioSkills', {
  list: () => ipcRenderer.invoke('studio-skill-list'),
  readText: (relativePath: string) => ipcRenderer.invoke('studio-skill-read-text', relativePath),
  writeText: (relativePath: string, value: string) => ipcRenderer.invoke('studio-skill-write-text', relativePath, value),
  createText: (relativePath: string, value: string) => ipcRenderer.invoke('studio-skill-create-text', relativePath, value),
  deleteText: (relativePath: string) => ipcRenderer.invoke('studio-skill-delete-text', relativePath),
  restoreText: (relativePath: string) => ipcRenderer.invoke('studio-skill-restore-text', relativePath),
})

contextBridge.exposeInMainWorld('studioVisualManuals', {
  list: (options?: { refresh?: boolean }) => ipcRenderer.invoke('studio-visual-manual-list', options),
  read: (stylePath: string) => ipcRenderer.invoke('studio-visual-manual-read', stylePath),
  write: (stylePath: string, payload: StudioVisualManualWritePayload) =>
    ipcRenderer.invoke('studio-visual-manual-write', stylePath, payload),
  writeImages: (stylePath: string, payload: StudioVisualManualImagesWritePayload) =>
    ipcRenderer.invoke('studio-visual-manual-write-images', stylePath, payload),
  create: (payload: StudioVisualManualCreatePayload) =>
    ipcRenderer.invoke('studio-visual-manual-create', payload),
  duplicate: (payload: { sourceStylePath: string; name: string; stylePath: string; projectId?: string }) =>
    ipcRenderer.invoke('studio-visual-manual-duplicate', payload),
})
// Storage manager API for paths, cache, import/export
contextBridge.exposeInMainWorld('storageManager', {
  getPaths: () => ipcRenderer.invoke('storage-get-paths'),
  selectDirectory: (defaultPath?: string) => ipcRenderer.invoke('storage-select-directory', defaultPath),
  // Unified storage operations (single base path)
  validateDataDir: (dirPath: string) => ipcRenderer.invoke('storage-validate-data-dir', dirPath),
  moveData: (newPath: string) => ipcRenderer.invoke('storage-move-data', newPath),
  linkData: (dirPath: string) => ipcRenderer.invoke('storage-link-data', dirPath),
  exportData: (targetPath: string) => ipcRenderer.invoke('storage-export-data', targetPath),
  importData: (sourcePath: string) => ipcRenderer.invoke('storage-import-data', sourcePath),
  // Cache
  getCacheSize: () => ipcRenderer.invoke('storage-get-cache-size'),
  clearCache: (options?: { olderThanDays?: number }) => ipcRenderer.invoke('storage-clear-cache', options),
  updateConfig: (config: { autoCleanEnabled?: boolean; autoCleanDays?: number }) =>
    ipcRenderer.invoke('storage-update-config', config),
})

// Electron API for native features
contextBridge.exposeInMainWorld('electronAPI', {
  // 1130 兼容别名:工作台桥正身在顶层命名空间 window.comfyWorkbench(与 Window 类型契约一致,
  // preload-runtime.ts:331);这里镜像一份——P6 装机验收定谳宿主消费腿(ComfyCanvasStudio handlerFor
  // 内联转型)读 electronAPI.comfyWorkbench,无别名则装机端 undefined、工作台动作与导出全链断。
  // 宿主侧改读顶层后此别名可退役(耐久修记账在第四期任务档)。
  comfyWorkbench,
  saveFileDialog: (options: { localPath: string, defaultPath: string, filters: { name: string, extensions: string[] }[] }) =>
    ipcRenderer.invoke('save-file-dialog', options),
  openPath: (targetPath: string) => ipcRenderer.invoke('app-open-path', targetPath),
  showItemInFolder: (targetPath: string) => ipcRenderer.invoke('app-show-in-folder', targetPath),
  openDevTools: () => ipcRenderer.invoke('app-devtools-open'),
  hyperFramesRegistryDepsCheck: (): Promise<{ installed: boolean; installedCount: number; totalCount: number }> =>
    ipcRenderer.invoke('hy-registry-deps-check'),
  hyperFramesRegistryDepsDownload: (): Promise<{ success: boolean; downloaded: number; failed: string[] }> =>
    ipcRenderer.invoke('hy-registry-deps-download'),
  testModel: (payload: ModelTestRequest): Promise<ModelTestResult> => ipcRenderer.invoke('api-model-test', payload),
  textCompletion: (payload: TextCompletionRequest): Promise<TextCompletionResult> => ipcRenderer.invoke('api-text-completion', payload),
  imageRequest: (payload: ImageRequestPayload): Promise<ImageRequestResult> => ipcRenderer.invoke('api-image-request', payload),
  // 1011 thinking 进流:onChunk 扩为 (delta, kind)——kind='text' 正文增量,'thinking' 思考增量;
  // 主进程事件信封同步改 {kind, delta},监听侧拆包转发。
  textCompletionStream: (payload: TextCompletionRequest, onChunk: (delta: string, kind: 'text' | 'thinking') => void): Promise<TextCompletionResult> => {
    const streamId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const channel = `api-text-stream:${streamId}`
    const listener = (_event: IpcRendererEvent, envelope: { kind: 'text' | 'thinking'; delta: string }) => onChunk(envelope.delta, envelope.kind)
    ipcRenderer.on(channel, listener)
    return ipcRenderer.invoke('api-text-completion-stream', { payload, streamId }).finally(() => {
      ipcRenderer.removeListener(channel, listener)
    })
  },
})

contextBridge.exposeInMainWorld('appUpdater', {
  getCurrentVersion: () => ipcRenderer.invoke('app-updater-get-current-version'),
  checkForUpdates: (options?: UpdateCheckOptions) => ipcRenderer.invoke('app-updater-check', options),
  openExternalLink: (url: string) => ipcRenderer.invoke('app-updater-open-link', url),
})

contextBridge.exposeInMainWorld('imageHostUploader', {
  upload: (payload: {
    provider: {
      name: string
      platform: string
      baseUrl?: string
      uploadPath?: string
      apiKeyParam?: string
      apiKeyHeader?: string
      apiKeyFormField?: string
      expirationParam?: string
      imageField?: string
      imagePayloadType?: 'base64' | 'file'
      nameField?: string
      staticFormFields?: Record<string, string>
      responseUrlField?: string
      responseDeleteUrlField?: string
    }
    apiKey: string
    imageData: string
    options?: {
      name?: string
      expiration?: number
    }
  }) => ipcRenderer.invoke('image-host-upload', payload),
})

contextBridge.exposeInMainWorld('studioRenderer', {
  probeMedia: (filePath: string) => ipcRenderer.invoke('studio-probe-media-evidence', filePath),
})

// 单镜截帧(09-15 teman-absorption P1a):抽帧入项目数据区 + A/B 对比器元数据探测。
contextBridge.exposeInMainWorld('shotKeyframes', {
  extract: (payload: import('../../electron/ipc/studio/shot-keyframe-ipc').ShotKeyframeExtractRequestV1) =>
    ipcRenderer.invoke('shot-keyframe-extract', payload),
  probeVideo: (payload: import('../../electron/ipc/studio/shot-keyframe-ipc').ShotVideoProbeRequestV1) =>
    ipcRenderer.invoke('shot-video-probe', payload),
})


// 10-27 H3 双通道 P2a:批量防休眠桥(N3——powerSaveBlocker prevent-app-suspension)
contextBridge.exposeInMainWorld('h3BatchPowerSave', {
  start: () => ipcRenderer.invoke('h3-power-save-start'),
  stop: () => ipcRenderer.invoke('h3-power-save-stop'),
})
