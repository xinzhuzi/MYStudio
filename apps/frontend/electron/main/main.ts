import {BrowserWindow} from "electron";
import {bindRuntimeControllerRoots, getStorageBasePath, getMediaRoot, getSkillsRoot, getAssetsRoot, projectLocationStore, scheduleAutoClean} from "./main-paths";
import {blessedDialogPaths, getDataDir, isStudioSourcePathAllowed, projectRootFor, readImageSource} from "./main-paths";
import {ensureStudioSkillsAvailableAtStartup, resolveReferenceAudioSourcePath, resolveStudioSourcePath} from "./main-paths";
import {bindChapterProjectionRuntime, enqueueChapterSceneSegments, evaluateVideoWorkflowChapterGate, readEditingProjectSnapshot, readRemotionCurrentShotSlots} from "./main-chapter-projection";
import {createDiagnosticsOperationId, diagnosticsFetchBytes, diagnosticsFetchJson, runTtsRuntimeDiagnostics, writeDiagnosticsLog} from "./main-diagnostics";
import {bindHostedStudioRuntime, disposeHostedStudio, hostedStudioIpc, persistStudioEditingRevision} from "./main-hosted-studio";
import {isBackgroundSmoke, MAIN_DIST, RENDERER_DIST} from "./main-env";
import {bindWindowRuntime, createWindow, getWin, resolveQuitSaveHandshake, setDisposeRemotionRuntime, setQuitSaveSaveService, setStopComfyCloudRelay, setStopImageGenSidecar, stopLocalSidecars, typedPackageMetadata} from "./main-window";
import {bindWorkbenchChapterRuntime, bindWorkbenchBroadcastWindows, registerWorkbenchChapterIpcHandlers} from "./main-workbench-chapter";
// 1201 第三期 R8:画布内预看成片宿主件(第二个 MediaBridgeServer 实例在本件构造,经 bind 注入)
import {bindFinalVideoRuntime, disposeFinalVideo} from "./main-final-video";
import { LOCAL_IMAGE_BASE_URL } from "@rendering/plugins/image_gen/image-gen-runtime-controller";
import { COMFY_CLOUD_RELAY_ENV, createComfyCloudRelay } from "../ipc/ai/comfy-cloud-relay";
import { comfyApiTakeoverEnv } from "../ipc/ai/comfy-api-takeover";
import {bindNativeBridgeRuntime, buildManagedVideoUseChapterRun, nativeStudioQueueBridge} from "./main-native-bridge";
// C1③ leveldb 明文物理清除控制器(boot 签名扫描/两拍协议;必须在首个窗口创建前判定)
import {runC1PurgeBoot} from "./c1-purge-controller";
// IPC 注册群(存储/媒体/资产/更新/诊断/导出)整体外迁,副作用 import 即注册
import {studioWorkflowProjectGate} from "./main-ipc-bootstrap";

// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import {app, dialog, Menu, protocol, session, utilityProcess} from 'electron'
import { buildDarwinAppMenuTemplate } from './quit-guard'
import path from 'node:path'
import {configureSidecarLogCapture} from '../diagnostics/sidecar-log-capture'
import { MediaBridgeServer } from '@rendering/plugins/remotion/media-bridge/media-bridge-server'
import {createTtsRuntimeController} from '../tts/tts-runtime'
import {resolveTtsHomeRoot} from '../storage/asset-home'
import {runAssetHomeMigration} from '../storage/asset-home-migration'
import {runAssetStoreMigration} from '../storage/asset-store-migration'
import {runAssetNameFolderMigration} from '../storage/asset-name-folder-migration'
import {
  isNonEmptyString,
} from '../runtime/update-policy'
import {installUncaughtExceptionGuard} from '../runtime/uncaught-exception-guard'
import {registerTtsIpcHandlers} from '../ipc/tts/tts-ipc'
import {registerSelfMediaIpcHandlers} from '../ipc/self-media/self-media-ipc'
import {createAitoearnLocalPlatformBridge} from '../aitoearn/providers/aitoearn-local/platform-bridge'
import {createOfficialPlatformTransports} from '../aitoearn/providers/aitoearn-local/platforms/official/transports'
import {registerStorageMediaIpcHandlers} from '../ipc/media/storage-media-ipc'
import {registerStudioWorkflowWindowIpcHandlers} from '../ipc/files/studio-workflow-window-ipc'
import {registerStudioWorkflowQuitSaveIpcHandlers} from '../ipc/files/studio-workflow-window-ipc'
import {createStudioWorkflowMainSaveService} from '../storage/studio-workflow-main-save'
import {recycleSupersededStudioWorkflowShards} from '../storage/studio-workflow-shard-recycle'
import {resolveProjectScopedFilePath} from '../storage/storage-paths'
import {registerAssetLibraryIpcHandlers} from '../ipc/assets/asset-library-ipc'
import {probeStudioMediaEvidence, registerStudioRenderIpcHandlers} from '../ipc/studio/studio-render-ipc'
import {registerRemotionRuntimeIpcHandlers} from '../ipc/studio/remotion-runtime-ipc'
import {registerSubtitleFontsIpcHandlers} from '../ipc/studio/subtitle-fonts-ipc'
import {customFontAbsolutePath} from '@/lib/studio/remotion/custom-font-store'
import {registerVideoWorkflowIpcHandlers} from '../ipc/studio/video-workflow-ipc'
import {registerRemotionPreviewIpcHandlers} from '../ipc/studio/remotion-preview-ipc'
import {registerRemotionShotIpcHandlers} from '../ipc/studio/remotion-shot-ipc'
import {registerRemotionQueueIpcHandlers} from '../ipc/studio/remotion-queue-ipc'
import {registerRemotionChapterManifestIpcHandlers} from '../ipc/studio/remotion-chapter-manifest-ipc'
import {RemotionShotRenderer} from '@rendering/plugins/remotion/renderer/remotion-shot-renderer'
import {RemotionChapterRenderer} from '@rendering/plugins/remotion/renderer/remotion-chapter-renderer'
import {
  createRemotionQueueFilePersistence, createRemotionQueueOutputExistsProbe,
  migrateQueueEventsFileIfNeeded,
  RemotionRenderQueue,
  resolveHardwareQueueConcurrency,
} from '@rendering/plugins/remotion/queue/remotion-render-queue'
import {resolveRemotionRuntimeDir} from '@rendering/plugins/remotion/browser/remotion-runtime-manifest'
import {RemotionChapterManifestService} from '@rendering/plugins/remotion/manifest/remotion-chapter-manifest-service'
import {createVideoWorkflowChapterService} from '@rendering/plugins/video-workflow/video-workflow-chapter-service'
import {acceptVideoUseArtifact} from '@rendering/plugins/video-workflow/video-workflow-artifact-store'
import {createVideoUseAdapter} from '@rendering/plugins/video-use/video-use-adapter'
import {createHyperFramesAdapter} from '@rendering/plugins/hyperframes/hyperframes-adapter'
import {registerVideoPipelineLogIpcHandlers} from '../ipc/studio/video-pipeline-log-ipc'
import {createImageGenRuntimeController} from '@rendering/plugins/image_gen/image-gen-runtime-controller'
import {registerImageGenIpcHandlers} from '../ipc/studio/image-gen-ipc'
import {registerSeedVr2IpcHandlers} from '../ipc/studio/seedvr2-ipc'
import {registerMcpIpcHandlers} from '../ipc/studio/mcp-ipc'
import {registerVlmReviewIpc} from '../ipc/studio/vlm-review-ipc'
import {VlmReviewRuntimeController} from '../rendering/plugins/vlm_review/vlm-review-runtime-controller'
import {createVideoQcRuntimeController} from '@rendering/plugins/videoqc/dover-runtime-controller'
import {registerVideoQcIpcHandlers} from '../ipc/studio/video-qc-ipc'
import {runChapterQc, type ChapterQcOrchestratorDeps} from '@rendering/plugins/videoqc/chapter-qc-orchestrator'
import {registerChapterQcIpcHandlers} from '../ipc/studio/chapter-qc-ipc'
import {createAudioGenRuntimeController} from '@rendering/plugins/audio_gen/audio-gen-runtime-controller'
import {registerAudioGenIpcHandlers} from '../ipc/studio/audio-gen-ipc'
import {createSfxGenRuntimeController} from '@rendering/plugins/sfx_gen/sfx-gen-runtime-controller'
import {registerSfxGenIpcHandlers} from '../ipc/studio/sfx-gen-ipc'
import {registerShotKeyframeIpcHandlers} from '../ipc/studio/shot-keyframe-ipc'
import {audioModelCacheDir, sfxModelCacheDir, ttsModelCacheDir} from '../storage/model-dirs'
import {createVideoWorkflowRuntimeManager} from '@rendering/plugins/video-workflow/video-workflow-runtime-manager'
import {selectSharedVideoToolchain} from '@rendering/plugins/video-workflow/video-workflow-runtime'
import {readStudioWorkflowStore} from '../storage/studio-workflow-store-io'
import {readRemotionCurrentShotSlotsFromWorkspace} from '../../lib/studio/remotion/remotion-current-slot'
import {
  registerPrivilegedSchemes,
  registerProtocolHandlers,
} from '../runtime/register-protocol-handlers'
import {ensureChromiumDataDir} from '../runtime/chromium-data-dir'

// electron-vite 构建后的目录结构
//
// ├─┬ out
// │ ├─┬ main
// │ │ └── index.cjs
// │ ├─┬ preload
// │ │ └── index.cjs
// │ └─┬ renderer
// │   └── index.html
//
process.env.APP_ROOT = path.join(__dirname, '../..')


process.env.VITE_PUBLIC = RENDERER_DIST

// Keep Python imports from adding bytecode files inside the signed Mac bundle.
if (app.isPackaged && process.platform === 'darwin') {
  process.env.PYTHONDONTWRITEBYTECODE = '1'
}

// Chromium 会话数据（Cache / Local Storage / IndexedDB / Cookies / OPFS 等）
// 收敛到 <userData>/Chromium，避免散落在 userData 根目录污染应用数据。
// Electron 要求在 app.ready 之前覆盖 sessionData；这里也先于单例锁，
// 让 Singleton 标记直接落在新根目录。一次性迁移失败时回退旧布局，绝不阻塞启动。
const chromiumDataDir = ensureChromiumDataDir({ userDataPath: app.getPath('userData') })
if (chromiumDataDir) app.setPath('sessionData', chromiumDataDir)

const hasSingleInstanceLock = app.requestSingleInstanceLock()

// 开发调试:MYSTUDIO_REMOTE_DEBUG=1 时开放 9222 远程调试端口,
// 供 chrome-devtools-mcp(--browser-url http://127.0.0.1:9222)接入做自动布局/盒模型诊断。
// 必须在 app.whenReady 之前 appendSwitch。默认不开,打包/smoke/正常运行无影响。
if (process.env.MYSTUDIO_REMOTE_DEBUG === '1') {
  app.commandLine.appendSwitch('remote-debugging-port', '9222')
}
if (!hasSingleInstanceLock) {
  app.exit(0)
}

const remotionVersion = typedPackageMetadata.dependencies?.remotion
if (!isNonEmptyString(remotionVersion)) {
  throw new Error('package.json 必须声明精确 Remotion 版本')
}

// 子进程(Python sidecar/Electron worker)输出统一捕获到 <userData>/logs/sidecars/。
// 未配置时捕获 no-op;各 spawn 现场只认 module 名。
configureSidecarLogCapture({
  getSidecarsDir: () => path.join(app.getPath('userData'), 'logs', 'sidecars'),
  writeDiagnostics: writeDiagnosticsLog,
})


// undici setTypeOfService EINVAL(上游 undici#5544)会以未捕获异常弹出 Electron
// 崩溃框,对请求本身无害;进程级过滤吞掉,其余异常保持默认崩溃语义。
installUncaughtExceptionGuard({
  writeLog: (entry) => writeDiagnosticsLog({ ...entry, operationId: createDiagnosticsOperationId('uncaught-exception') }),
})


const ttsRuntimeController = createTtsRuntimeController({
  appRoot: process.env.APP_ROOT ?? path.join(__dirname, '../..'),
  userDataPath: app.getPath('userData'),
  storageBasePath: () => getStorageBasePath(),
  // 1015 资产归域【B-2】:TTS 家基路径 provider(返回基路径级,探针式四态;
  // 未迁/半态回落旧家基路径,归域后新根生效)
  projectRootProvider: () => resolveTtsHomeRoot({
    userDataPath: app.getPath('userData'),
    locationStore: projectLocationStore.get,
    allLocations: projectLocationStore.all,
    legacyBasePath: () => getStorageBasePath(),
  }),
  fetchJson: diagnosticsFetchJson,
  fetchBytes: diagnosticsFetchBytes,
})
const officialPlatformTransports = createOfficialPlatformTransports({
  userDataPath: app.getPath('userData'),
  allowedAssetRoots: () => [getDataDir(), getMediaRoot()],
})
const selfMediaIpc = registerSelfMediaIpcHandlers({
  localBridge: createAitoearnLocalPlatformBridge({
    userDataPath: app.getPath('userData'),
    allowedAssetRoots: () => [getDataDir(), getMediaRoot()],
    // 09-10 P1:远程资产域名白名单接线——此前该参数从未传入(恒空),
    // 任何 https 资产发布必失败。默认仍空(仅受控本地资产);需要远程资产时
    // 设 MYSTUDIO_SELF_MEDIA_ASSET_HOSTS=host1,host2 逗号分隔。
    allowedRemoteAssetHosts: () => (process.env.MYSTUDIO_SELF_MEDIA_ASSET_HOSTS ?? '')
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
    platformTransports: officialPlatformTransports.transports,
  }),
  taskStorePath: path.join(app.getPath('userData'), 'self-media', 'tasks.json'),
  // L6(1125 二轮收尾): 批次任务开始发布的诊断日志写手——给 L11 留实际发送时刻证据
  writeDiagnostic: writeDiagnosticsLog,
  resolveAsset: async (_projectId, asset) => {
    const source = asset.approvedUrl ?? asset.assetId;
    const resolved = resolveStudioSourcePath(source);
    if (!resolved || (!resolved.startsWith('http://') && !resolved.startsWith('https://') && !path.isAbsolute(resolved))) {
      throw new Error('自媒体资产无法解析为安全的本地路径或 URL');
    }
    return { assetId: asset.assetId, url: resolved, kind: asset.kind };
  },
})
bindWindowRuntime({ ttsRuntimeController, selfMediaIpc })

const remotionUserDataDir = app.getPath('userData')
const remotionBundlePath = app.isPackaged
  ? path.join(process.resourcesPath, 'remotion-bundle')
  : path.join(process.env.APP_ROOT ?? path.join(__dirname, '../..'), '.cache/remotion-bundle')
// Remotion compositor 二进制按平台/架构分布(与 @remotion/renderer 的 optionalDependencies
// 及 electron-builder.yml asarUnpack 一一对应)。此前硬编码 darwin-arm64,Windows 安装包
// 会把 bundled ffmpeg/ffprobe 指向不存在的目录,渲染直接失败;必须按宿主动态解析。
// 支持矩阵:macOS arm64/x64、Windows x64、Linux x64 (gnu/musl 由 Remotion 内部判定,
// 此处按主流 gnu 处理,项目未发布 Linux 安装包)。
function resolveRemotionCompositorPackage(): string {
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? '@remotion/compositor-darwin-arm64' : '@remotion/compositor-darwin-x64'
  }
  if (process.platform === 'win32') {
    return '@remotion/compositor-win32-x64-msvc'
  }
  if (process.platform === 'linux') {
    return process.arch === 'arm64' ? '@remotion/compositor-linux-arm64-gnu' : '@remotion/compositor-linux-x64-gnu'
  }
  return '@remotion/compositor-darwin-arm64'
}
const remotionCompositorPackage = resolveRemotionCompositorPackage()
const remotionBinariesDirectory = app.isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', remotionCompositorPackage)
  : path.join(process.env.APP_ROOT ?? path.join(__dirname, '../..'), 'node_modules', remotionCompositorPackage)
// All adapters consume one process-wide FFmpeg/ffprobe pair. Prefer an explicit
// operator pair, then reuse an existing Apple Silicon Homebrew installation.
// The runtime probe blocks unsupported bundled binaries; it never downloads a
// private toolchain or silently swaps a partial explicit override.
// compositor 二进制在 Windows 上带 .exe 后缀。
const bundledFfmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
const bundledFfprobeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'
const sharedVideoToolchain = selectSharedVideoToolchain({
  configuredFfmpeg: process.env.MYSTUDIO_FFMPEG_PATH,
  configuredFfprobe: process.env.MYSTUDIO_FFPROBE_PATH,
  bundledFfmpeg: path.join(remotionBinariesDirectory, bundledFfmpegName),
  bundledFfprobe: path.join(remotionBinariesDirectory, bundledFfprobeName),
})
process.env.MYSTUDIO_FFMPEG_PATH = sharedVideoToolchain.ffmpegExecutable
process.env.MYSTUDIO_FFPROBE_PATH = sharedVideoToolchain.ffprobeExecutable
registerSubtitleFontsIpcHandlers({ getUserDataPath: () => app.getPath('userData') })
const remotionRuntime = registerRemotionRuntimeIpcHandlers({
  userDataDir: remotionUserDataDir,
  remotionVersion,
  workerPath: path.join(MAIN_DIST, 'remotion-browser-worker.cjs'),
  bundlePath: remotionBundlePath,
})
const remotionPreview = registerRemotionPreviewIpcHandlers({
  resolveSourcePath: resolveStudioSourcePath,
})
const remotionChapterManifestService = new RemotionChapterManifestService({
  projectRootForProject: projectRootFor,
  probeMedia: async (filePath) => {
    const evidence = await probeStudioMediaEvidence(filePath)
    return {
      durationUs: Math.round(evidence.duration * 1_000_000),
      streams: evidence.streams,
    }
  },
})
const remotionChapterManifestIpc = registerRemotionChapterManifestIpcHandlers(remotionChapterManifestService)
const videoWorkflowWorkspaceRootForProject = (projectId: string) => path.join(projectRootFor(projectId), 'video-use')
// electron-builder ships Python sources through extraResources, outside the
// asar archive. A packaged app must use Resources/backend as the subprocess
// cwd; app.asar/backend is a virtual path and causes spawn ENOTDIR.
const videoWorkflowBackendRoot = app.isPackaged
  ? path.join(process.resourcesPath, 'backend')
  : path.join(process.env.APP_ROOT ?? path.join(__dirname, '../..'), 'backend')
const videoUseAdapter = createVideoUseAdapter({
  storageBasePath: getStorageBasePath,
  // video-use 权重住 TTS 家族缓存,但须经 model-dirs 单一拼装源(启动契约:生成类
  // 运行时不得挂 ttsRuntimeController 实例;08-28 补完 audio/sfx 同款收口;music3 已随 09-09-music3-to-comfyui 退役)
  modelCacheDir: () => ttsModelCacheDir(getStorageBasePath()),
  backendRoot: videoWorkflowBackendRoot,
  workspaceRootForProject: videoWorkflowWorkspaceRootForProject,
})
// 子进程(python adapter 等)继承此 env,据 <deps>/.ready 判断是否可推 hy: 模板
process.env.MYSTUDIO_REGISTRY_DEPS_DIR = path.join(app.getPath('userData'), 'hyperframes-registry-deps')
const hyperFramesAdapter = createHyperFramesAdapter({
  storageBasePath: getStorageBasePath,
  workspaceRootForProject: (projectId: string) => path.join(projectRootFor(projectId), 'hyperframes'),
  workerPath: path.join(MAIN_DIST, 'hyperframes-worker.cjs'),
  // hy:* registry 模板依赖(GSAP/Three/字体)下载落位;worker 内联渲染时经 env 读取
  registryDepsDir: path.join(app.getPath('userData'), 'hyperframes-registry-deps'),
  // 浏览器 utility 一次只服务一个请求:与设置页状态刷新并发时会被拒,重试一次避免瞬态"未找到可复用的 Headless Shell"误报
  resolveBrowserPath: async () => {
    const attempt = async () => (await remotionRuntime.controller.probeStatus()).executablePath
    try {
      const first = await attempt()
      if (first) return first
    } catch { /* 并发拒绝/进程冷启动,立即重试 */ }
    await new Promise((resolve) => setTimeout(resolve, 300))
    try {
      return await attempt()
    } catch {
      return undefined
    }
  },
})
const videoWorkflowRuntimeManager = createVideoWorkflowRuntimeManager(getStorageBasePath())
const videoWorkflowChapterService = createVideoWorkflowChapterService({
  workspaceRootForProject: videoWorkflowWorkspaceRootForProject,
  runVideoUse: videoUseAdapter.runChapter,
  renderHyperFrames: hyperFramesAdapter.renderOverlay,
  getCurrentEditingProject: readEditingProjectSnapshot,
  persistEditingProject: persistStudioEditingRevision,
  readChapterManifest: remotionChapterManifestService.read.bind(remotionChapterManifestService),
  writeChapterManifest: remotionChapterManifestService.writeCas.bind(remotionChapterManifestService),
  readCurrentShotSlots: (identity) => readRemotionCurrentShotSlotsFromWorkspace(path.join(projectRootFor(identity.projectId), 'remotion'), identity.projectId, identity.chapterId),
})
const videoWorkflowIpc = registerVideoWorkflowIpcHandlers({
  getStorageBasePath,
  appVersion: app.getVersion(),
  remotionVersion,
  probeRemotion: () => remotionRuntime.controller.status(),
  prepareRemotion: () => remotionRuntime.controller.download(() => undefined),
  probeVideoUse: videoUseAdapter.probe,
  probeHyperFrames: hyperFramesAdapter.probe,
  prepareVideoUseModel: async () => {
    const result = await ttsRuntimeController.prepareAlignmentModel()
    return { success: result.success, ...(result.error ? { error: result.error } : {}) }
  },
  runtimeManager: videoWorkflowRuntimeManager,
  reviewVideoUse: async (request) => {
    const result = await acceptVideoUseArtifact(videoWorkflowWorkspaceRootForProject, request)
    if (!result.success) {
      return {
        schemaVersion: 1,
        success: false,
        projectId: request.projectId,
        chapterId: request.chapterId,
        revision: request.revision,
        status: 'blocked',
        artifactPath: result.artifactPath,
        message: result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('；'),
      }
    }
    return {
      schemaVersion: 1,
      success: true,
      projectId: request.projectId,
      chapterId: request.chapterId,
      revision: request.revision,
      status: 'accepted',
      artifactPath: result.artifactPath,
    }
  },
  runVideoUseChapter: videoUseAdapter.runChapter,
  applyVideoWorkflowChapter: videoWorkflowChapterService.applyAcceptedArtifact,
  buildVideoUseChapterRun: buildManagedVideoUseChapterRun,
})
const remotionRuntimeDir = resolveRemotionRuntimeDir(remotionUserDataDir)


// Local image generation sidecar — OpenAI-compatible HTTP server (127.0.0.1:17595)
// registered as the `manying-local-image` provider so cloud APIs can be replaced
// for character/scene/prop generation at zero cost. Models download explicitly.
const imageGenRuntimeController = createImageGenRuntimeController({
  storageBasePath: getStorageBasePath,
  backendRoot: videoWorkflowBackendRoot,
})
const imageGenIpc = registerImageGenIpcHandlers({ controller: imageGenRuntimeController })
setStopImageGenSidecar(() => imageGenRuntimeController.stop())
// 第四期 P3:后期制作工作台宿主件(sidecar 控制令牌 + editingUpdated 广播窗清单 + IPC)
const workbenchChapterMedia = new MediaBridgeServer()
bindWorkbenchChapterRuntime({
  getControlToken: () => imageGenRuntimeController.getControlToken(),
  // P6 定谳修复(1201):媒体桥装配,与 main-hosted-studio 同构
  media: workbenchChapterMedia,
})
bindWorkbenchBroadcastWindows(() => BrowserWindow.getAllWindows())
registerWorkbenchChapterIpcHandlers()
// 1201 第三期 R8(主会话 1202 裁定):画布内预看成片——独立媒体桥第二实例(照 :362 成例在
// 本件构造、经 bind 注入;不开在 workbenchChapterMedia 上,免被工作台「再开即吊销」连坐)。
// 控制令牌与 sidecar 基址同工作台宿主件一源;App 退出在 setDisposeRemotionRuntime 收口。
const finalVideoMedia = new MediaBridgeServer()
bindFinalVideoRuntime({
  media: finalVideoMedia,
  getControlToken: () => imageGenRuntimeController.getControlToken(),
  baseUrl: LOCAL_IMAGE_BASE_URL,
  getDataDir,
})

// 漫影云中继(09-10 云端收编):引擎「漫影 云端生图」节点 → 127.0.0.1:17596
// → 渲染层既有云链单源(generateImage)。ComfyUI 自带云端 API 节点/登录随
// --disable-api-nodes 退役,云端账号/计费全部归漫影应用。
const comfyCloudRelay = createComfyCloudRelay({ getWindow: getWin })
setStopComfyCloudRelay(() => void comfyCloudRelay.stop())
// 侧车 spawn env 经 {...process.env} 透传 → 引擎随 os.environ 继承;
// 单源=中继契约常量(与 MYSTUDIO_FFMPEG_PATH 同款注入位)。
for (const [key, value] of Object.entries(COMFY_CLOUD_RELAY_ENV)) {
  process.env[key] = value
}
// 云端收编二轮:漫影网关产品配置位(base/token 填真源后,云端节点整体
// 改指漫影;留空=零干预)。env 注入链同上。
for (const [key, value] of Object.entries(comfyApiTakeoverEnv())) {
  process.env[key] = value
}

// 图片超分侧车已退役(09-10 用户裁定:超分全量走 ComfyUI)。
registerStorageMediaIpcHandlers({
  getDataDir,
  getMediaRoot,
  createOperationId: createDiagnosticsOperationId,
  writeDiagnosticsLog,
  readImageSource,
  studioWorkflowProjectGate,
  getWindow: getWin,
})
const studioWorkflowMainSaveService = createStudioWorkflowMainSaveService({
  gate: studioWorkflowProjectGate,
  allLocations: projectLocationStore.all,
  recycleSupersededShards: recycleSupersededStudioWorkflowShards,
})
registerStudioWorkflowWindowIpcHandlers({
  allLocations: projectLocationStore.all,
  getWindow: getWin,
  saveService: studioWorkflowMainSaveService,
})
// 退出前保存握手:保存服务回填给握手表(读在途与回执),握手通道按 sender 找到所属窗口的状态机。
setQuitSaveSaveService(studioWorkflowMainSaveService)
registerStudioWorkflowQuitSaveIpcHandlers({ getWindow: getWin, quitHandshake: resolveQuitSaveHandshake })

const videoPipelineLogIpc = registerVideoPipelineLogIpcHandlers({
  getDataRoot: getDataDir,
  getDiagnosticsDir: () => path.join(app.getPath('userData'), 'logs', 'diagnostics'),
  getLogBundleDir: () => path.join(app.getPath('userData'), 'logs', 'pipeline-bundles'),
})
bindRuntimeControllerRoots(() => [ttsRuntimeController.getModelCacheDir()])
const seedvr2Ipc = registerSeedVr2IpcHandlers()
const mcpIpc = registerMcpIpcHandlers({ getWindow: getWin })
// 单镜截帧(09-15 teman-absorption P1a):主进程 ffmpeg 抽帧入项目数据区
// (media/storyboard-keyframes),复用共享工具链 env;A/B 对比器帧对齐探测同通道。
const shotKeyframeIpc = registerShotKeyframeIpcHandlers({ getDataDir })

// VLM Review sidecar — Qwen3-VL visual consistency checking(生图后自动审核)。
// 复用 managed Python;权重显式下载,<storageBase>/comfyui/models/vlm。
const vlmReviewController = new VlmReviewRuntimeController({
  // managed Python 在 Windows 上落 <storage>/python/python.exe,其余平台 bin/python3。
  pythonExecutable: path.join(
    getStorageBasePath(),
    'python',
    process.platform === 'win32' ? 'python.exe' : path.join('bin', 'python3'),
  ),
  // 复用打包感知的 backend 根:app.asar/backend 是虚拟路径,spawn 会 ENOTDIR(08-28 修)。
  backendRoot: videoWorkflowBackendRoot,
  storageBasePath: getStorageBasePath(),
  resolveProjectFilePath: async (url) => {
    try {
      // project-file://<projectId>/<percent-encoded 相对路径>——projectId 与每段
      // 路径都必须 decodeURIComponent(08-28 R14 实证:成图文件名含中文,原样传
      // 会让 VLM worker 拿到字面 %E5… 路径找不到文件,审核环产线整体失效)
      const match = /^project-file:\/\/([^/]+)\/(.*)$/.exec(url)
      if (!match) return null
      const projectId = decodeURIComponent(match[1])
      const relativePath = match[2]
        .split('/')
        .map((segment) => decodeURIComponent(segment))
        .join('/')
      return resolveProjectScopedFilePath(getDataDir(), projectId, relativePath)
    } catch {
      return null
    }
  },
})
registerVlmReviewIpc(vlmReviewController)

// Chapter video QC sidecar — DOVER-Mobile 观感层(出片后 QC 链 L3)。
// 复用 managed Python(probe 路径零重依赖);权重显式下载,<storageBase>/comfyui/models/videoqc。
const videoQcRuntimeController = createVideoQcRuntimeController({
  storageBasePath: getStorageBasePath,
  backendRoot: videoWorkflowBackendRoot,
})
const videoQcIpc = registerVideoQcIpcHandlers({ controller: videoQcRuntimeController })
// 非阻塞启动期刷新:QC 报告与设置页冷启动即反映模型就绪态。
void videoQcRuntimeController.refresh()

// 出片后 QC 链编排器(L1 结构/L2 逐帧/L3 观感;L4 语义由渲染端跑完回写)。
const chapterQcOrchestratorDeps: ChapterQcOrchestratorDeps = {
  remotionWorkspaceRootForProject: (projectId) => path.join(projectRootFor(projectId), 'remotion'),
  videoUseWorkspaceRootForProject: (projectId) => path.join(projectRootFor(projectId), 'video-use'),
  dataRoot: getDataDir(),
  videoQc: videoQcRuntimeController,
  // L2 语音段口径:Silero VAD 跑在 managed Python(requirements.txt 里的 silero-vad),缺依赖时 L2 自动退回 silencedetect 补集
  vadRuntime: { storageBasePath: getStorageBasePath, backendRoot: videoWorkflowBackendRoot },
}
const chapterQcIpc = registerChapterQcIpcHandlers({
  deps: chapterQcOrchestratorDeps,
  runQc: runChapterQc,
  getWindow: getWin,
})

// Local music generation sidecar — MusicGen BGM generation via CLI worker.
// Same explicit-download policy; generated WAVs feed the chapter BGM track.
// 1216:注入引擎依赖——音乐优先投给当前 ComfyUI 引擎(MyMusicGen 节点,模型在引擎
// 所在机器),引擎没有该节点时控制器自己回退本机进程。sidecar 与令牌沿用生图那份。
const audioGenEngineDeps = {
  getControlToken: () => imageGenRuntimeController.getControlToken(),
  ensureSidecar: async () => {
    // 已在跑就直接用:prepareLifecycle 会再起一次生图清点 Python 进程,而一次生成至少问两次
    if (imageGenRuntimeController.status().running) return true
    // 本地服务起不来时不让音乐/音效干等:最多等 15 秒,等不到就按「不可用」回退本机生成
    let timer: ReturnType<typeof setTimeout> | undefined
    const started = await Promise.race([
      imageGenRuntimeController.prepareLifecycle().then(() => imageGenRuntimeController.status().running),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), 15_000)
      }),
    ]).finally(() => {
      if (timer !== undefined) clearTimeout(timer)
    })
    return started === true
  },
}
const audioGenRuntimeController = createAudioGenRuntimeController({
  storageBasePath: getStorageBasePath,
  backendRoot: videoWorkflowBackendRoot,
  modelCacheDir: () => audioModelCacheDir(getStorageBasePath()),
  engine: audioGenEngineDeps,
})
const audioGenIpc = registerAudioGenIpcHandlers({
  controller: audioGenRuntimeController,
  getExportDir: () => path.join(app.getPath('userData'), 'exports'),
})

// Local sfx generation sidecar (08-19-local-sfx-generation P1) — seed-deterministic
// short one-shots for the sfx binding role; explicit-download policy, exports dir first.
const sfxGenRuntimeController = createSfxGenRuntimeController({
  storageBasePath: getStorageBasePath,
  backendRoot: videoWorkflowBackendRoot,
  modelCacheDir: () => sfxModelCacheDir(getStorageBasePath()),
  engine: audioGenEngineDeps,
})
const sfxGenIpc = registerSfxGenIpcHandlers({
  controller: sfxGenRuntimeController,
  getExportDir: () => path.join(app.getPath('userData'), 'exports'),
})


const remotionShotRenderer = new RemotionShotRenderer({
  workspaceRoot: getDataDir(),
  workspaceRootForProject: (projectId) => path.join(projectRootFor(projectId), "remotion"),
  projectRootForProject: projectRootFor,
  bundlePath: remotionBundlePath,
  workerPath: path.join(MAIN_DIST, 'remotion-render-worker.cjs'),
  cwd: remotionRuntimeDir,
  binariesDirectory: remotionBinariesDirectory,
  resolveSourcePath: resolveStudioSourcePath,
  probeBrowser: () => remotionRuntime.controller.probeStatus(),
  fork: (modulePath, args, options) => utilityProcess.fork(modulePath, [...args], options),
  remotionVersion,
  emitProgress: () => undefined,
})
const remotionChapterRenderer = new RemotionChapterRenderer({
  workspaceRoot: getDataDir(),
  workspaceRootForProject: (projectId) => path.join(projectRootFor(projectId), "remotion"),
  bundlePath: remotionBundlePath,
  workerPath: path.join(MAIN_DIST, 'remotion-render-worker.cjs'),
  cwd: remotionRuntimeDir,
  binariesDirectory: remotionBinariesDirectory,
  resolveSourcePath: resolveStudioSourcePath,
  projectRootForProject: projectRootFor,
  chapterManifestService: remotionChapterManifestService,
  probeBrowser: () => remotionRuntime.controller.probeStatus(),
  fork: (modulePath, args, options) => utilityProcess.fork(modulePath, [...args], options),
  remotionVersion,
  resolveCustomFontPath: (fontId) => customFontAbsolutePath(app.getPath('userData'), fontId),
  emitProgress: () => undefined,
  videoWorkflowGate: evaluateVideoWorkflowChapterGate,
  // 章节级资产（LUT/sfx，08-19）：dev=源码树 frontend/assets；打包=resources 下
  // extraResources 镜像（electron-builder.yml from frontend/assets/{luts,sfx}）。
  assetsDir: app.isPackaged
    ? process.resourcesPath
    : path.join(process.env.APP_ROOT ?? path.join(__dirname, '../..'), 'frontend/assets'),
  // 字幕音效类别表：分镜记录 shotFx.sfx（装饰层，同 store 单源；读取失败=空表零派生）。
  readSfxCategories: (projectId, chapterId) => {
    try {
      const store = readStudioWorkflowStore(getDataDir(), projectId, chapterId)
      const storyboards = (store?.state?.storyboards ?? []) as Array<{ id: string; episodeId: string; shotFx?: { sfx?: unknown } }>
      const categories: Record<string, string> = {}
      for (const storyboard of storyboards) {
        if (storyboard.episodeId === chapterId && typeof storyboard.shotFx?.sfx === 'string') {
          categories[storyboard.id] = storyboard.shotFx.sfx
        }
      }
      return categories
    } catch {
      return {}
    }
  },
})
const remotionShotIpc = registerRemotionShotIpcHandlers(remotionShotRenderer)
// 队列快照与事件日志必须跟随同一数据根,防止跨机器/跨项目日志混入恢复历史。
const remotionQueueRoot = path.join(getDataDir(), '_remotion', 'queue')
// 兼容当前版本曾写入 userData/logs 的日志:仅在新根没有事件文件时校验并迁移,
// 目标已有文件则保留两边原件,不把两段历史拼接。
migrateQueueEventsFileIfNeeded(
  path.join(app.getPath('userData'), 'logs', 'remotion-queue', 'queue-events.jsonl'),
  path.join(remotionQueueRoot, 'queue-events.jsonl'),
)

const remotionQueue = new RemotionRenderQueue({
  // 硬件感知并发:每路渲染≈4核+8GB 预算,取约束最小值(M4 128G→3);缺省回落 1
  concurrency: resolveHardwareQueueConcurrency(),
  persistence: createRemotionQueueFilePersistence({ stateRoot: remotionQueueRoot }),
  // U-P6-2 α:succeeded 去重前核产物仍在盘——记录说成功、产物没了 → 视同 stale 重渲(根同两渲染器:<项目根>/remotion,分段相对项目根)
  outputExists: createRemotionQueueOutputExistsProbe(projectRootFor),
  executor: {
    render: remotionShotRenderer.render.bind(remotionShotRenderer),
    renderChapter: remotionChapterRenderer.render.bind(remotionChapterRenderer),
    renderChapterScene: remotionChapterRenderer.renderScene.bind(remotionChapterRenderer),
    cancel: (jobId) => {
      const shot = remotionShotRenderer.cancel(jobId)
      if (shot.success) return shot
      return remotionChapterRenderer.cancel(jobId)
    },
  },
  // 出片后 QC 链挂点:fire-and-forget,失败只进报告不影响队列(08-19-chapter-video-qc)
  onChapterJobSucceeded: (identity) => {
    void runChapterQc(chapterQcOrchestratorDeps, identity).catch(() => undefined)
  },
})
const remotionQueueIpc = registerRemotionQueueIpcHandlers(remotionQueue, {
  getCurrentShotSlots: readRemotionCurrentShotSlots,
  enqueueChapterScenes: enqueueChapterSceneSegments,
})
// chapter-projection 读簇的装配单例注入(全部消费点均在 whenReady 后的 IPC 调用)
bindChapterProjectionRuntime({
  remotionVersion,
  remotionBundlePath,
  remotionRuntime,
  remotionChapterManifestService,
  remotionQueue,
  videoWorkflowChapterService,
})
bindNativeBridgeRuntime({
  remotionVersion,
  remotionBundlePath,
  remotionRuntime,
  remotionChapterManifestService,
  remotionQueue,
  videoUseAdapter,
})
bindHostedStudioRuntime(nativeStudioQueueBridge)

setDisposeRemotionRuntime(async () => {
  await hostedStudioIpc.dispose()
  await disposeHostedStudio()
  // 1201 第三期 R8:预看成片独立媒体桥会话随 App 退出吊销并关服(不留活端口)
  await disposeFinalVideo()
  remotionQueueIpc.dispose()
  remotionChapterManifestIpc.dispose()
  await remotionPreview.dispose()
  await remotionShotIpc.dispose()
  await remotionChapterRenderer.dispose()
  videoWorkflowIpc.dispose()
  videoPipelineLogIpc.dispose()
  imageGenIpc.dispose()
  seedvr2Ipc.dispose()
  mcpIpc.dispose()
  videoQcIpc.dispose()
  chapterQcIpc.dispose()
  audioGenIpc.dispose()
  sfxGenIpc.dispose()
  shotKeyframeIpc.dispose()
  remotionRuntime.dispose()
})

registerStudioRenderIpcHandlers({
  getMediaRoot,
  resolveSourcePath: resolveStudioSourcePath,
  createOperationId: createDiagnosticsOperationId,
  writeDiagnosticsLog,
})

registerAssetLibraryIpcHandlers({
  getStorageBasePath,
  getAssetsRoot,
  getMediaRoot,
  createOperationId: createDiagnosticsOperationId,
  writeDiagnosticsLog,
  isSourcePathAllowed: isStudioSourcePathAllowed,
  blessDialogPaths: blessedDialogPaths.bless,
})


registerTtsIpcHandlers({
  controller: ttsRuntimeController,
  runDiagnostics: runTtsRuntimeDiagnostics,
  resolveReferenceAudioPath: resolveReferenceAudioSourcePath,
})

registerPrivilegedSchemes(protocol)

app.whenReady().then(async () => {
  // C1③ 物理清除 boot 判定(两拍协议):必须在首个 BrowserWindow 创建前完成——
  // 窗口一开 Chromium 即锁 Local Storage 库,拍1 的改名隔离就没机会了。扫描几 MB
  // 级字节,同步开销可忽略;任何失败内部吞掉退化为 idle,绝不阻塞启动。
  runC1PurgeBoot({
    userDataPath: app.getPath("userData"),
    sessionDataPath: app.getPath("sessionData"),
  })
  if (isBackgroundSmoke && process.platform === 'darwin') {
    app.setActivationPolicy('accessory')
    app.dock?.hide()
  }
  scheduleAutoClean()
  await stopLocalSidecars()
  // 1015 资产归域:启动期一次性幂等迁移例程(sidecar 已停+renderer 未起=并发窗最小)。
  // 失败不拦启动:仅『资产未提交(旧根 db 在场)』失败可回落旧根零损失;异常态
  // (ORPHANED/多位置等)交根健康闸在资产 IPC 层拦截,绝不在此建库。
  await runAssetHomeMigration({
    userDataPath: app.getPath('userData'),
    getStorageBasePath: () => getStorageBasePath(),
    locationStore: projectLocationStore,
    log: (message) => console.warn(`[asset-migration] ${message}`),
  })
  // 1016 资产二段归位:项目根 assets/ → store/assets/(一段之后 renderer 前=同窗)。
  // 失败不拦启动;因『失败不拦启动』,二段内部异常不会被根健康闸感知(根健康闸只拦
  // resolveAssetHomeRoot 异常态)——一律台账留痕+console.warn+下轮幂等续跑。顺序无险:
  // 一段中断在 P6 前→资产仍在 App 家,二段走 e 分支 noop;P6 后→资产已在 store/assets,
  // 二段走 a 分支 heal。
  await runAssetStoreMigration({
    userDataPath: app.getPath('userData'),
    getStorageBasePath: () => getStorageBasePath(),
    locationStore: projectLocationStore,
    log: (message) => console.warn(`[asset-store-migration] ${message}`),
  })
  // 10-19 资产按名分夹:role/scene/tool 存量平铺文件迁入名夹(二段之后 renderer 前同窗)。
  // 逐项目资产根独立相位机(marker 落资产根):核账不过不落 marker,下轮幂等续跑;
  // 失败不拦启动(台账留痕+console.warn),不 import assets-sqlite 的库副作用。
  await runAssetNameFolderMigration({
    getStorageBasePath: () => getStorageBasePath(),
    locationStore: projectLocationStore,
    log: (message) => console.warn(`[asset-name-folders] ${message}`),
  })
  // 云中继先于一切引擎拉起(节点侧常驻寻址;绑口失败不拦启动,云端节点会
  // 以「通道未接通」大白话显式报错)。
  void comfyCloudRelay.start().catch((error) => {
    console.warn('Comfy cloud relay failed to start:', error)
  })
  await ensureStudioSkillsAvailableAtStartup()
  registerProtocolHandlers({
    protocol,
    getMediaRoot,
    getDataDir,
    getSkillsRoot,
    getAssetsRoot,
    getImageThumbDir: () => path.join(app.getPath('userData'), 'image-thumbs'),
  })
  
  // webview/渲染层触发的下载(ComfyUI 画布「导出工作流 JSON / 下载图片」等):
  // Electron 默认无处理=静默丢弃;统一走保存对话框,取消即取消下载。
  // webview 未设 partition → 默认会话,此处一并覆盖(09-10 ComfyUI 完整功能补齐)。
  session.defaultSession.on('will-download', async (_event, item) => {
    const win = getWin()
    if (!win) {
      item.cancel()
      return
    }
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('downloads'), item.getFilename() || '下载文件'),
      message: '保存下载文件',
    })
    if (canceled || !filePath) {
      item.cancel()
      return
    }
    item.setSavePath(filePath)
  })

  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildDarwinAppMenuTemplate(app)))
  }
  createWindow()

  // 10-29 问题#3 sidecar 懒自启:App 重启后本地生图 sidecar(127.0.0.1:17595,引擎卡/
  // 远程引擎设置/comfy 桥全依赖它)无人拉起,用户须手点「按优先级准备基础运行时」。此处
  // 首窗已建后 idle 3s 非阻塞拉起一次:①不拖慢首启(setTimeout+void,启动路径零 await);
  // ②时序安全——上方 await stopLocalSidecars() 已完成,不存在「拉起即被启动清理杀掉」;
  // ③controller 自带单飞+指数退避,失败零重试风暴;④prepareLifecycle 绝不下载模型
  // (显式下载纪律不破);⑤python 未装=startServer 探针 fail-fast 零 spawn;⑥后台
  // smoke 不拉(打包冒烟不背无谓 python 子进程)。
  if (!isBackgroundSmoke) {
    setTimeout(() => {
      void imageGenRuntimeController.prepareLifecycle().catch((error) => {
        console.warn('[image-gen] startup auto-prepare failed:', error)
      })
    }, 3_000)
  }
})


export { blessedDialogPaths, getDataDir, getManagedSourceRoots, isStudioSourcePathAllowed, projectLocationStore, projectRootFor, readImageSource, storageManager } from "./main-paths";
export { VITE_DEV_SERVER_URL, MAIN_DIST, RENDERER_DIST } from "./main-env";
