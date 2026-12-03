/**
 * main.ts native Studio 队列桥簇(assembly 专批外迁,体逐字保留)——
 * video-use 章运行构造(buildManagedVideoUseChapterRun)+ RemotionStudioRenderQueueBridge。
 * remotion 装配单例与 videoUseAdapter 在 main.ts 装配后经 bindNativeBridgeRuntime 注入
 * (消费点均在 IPC 调用时,晚于绑定)。
 */
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { createReadyRemotionChapterJob, type RemotionStudioChapterRenderContext } from '@rendering/plugins/remotion/studio'
import { RemotionStudioRenderQueueBridge } from '@rendering/plugins/remotion/studio'
import type { registerRemotionRuntimeIpcHandlers } from '../ipc/studio/remotion-runtime-ipc'
import type { RemotionRenderQueue } from '@rendering/plugins/remotion/queue/remotion-render-queue'
import type { RemotionChapterManifestService } from '@rendering/plugins/remotion/manifest/remotion-chapter-manifest-service'
import type { createVideoUseAdapter } from '@rendering/plugins/video-use/video-use-adapter'
import type { VideoWorkflowChapterRunRequestV1 } from '../rendering/contracts/video-workflow-ipc'
import type { VideoUseChapterRunV1 } from '@rendering/contracts/video-workflow'
import type { RemotionRenderJobV1 } from '@/types/remotion-workspace'
import { readStudioWorkflowStore } from '../storage/studio-workflow-store-io'
import { parseProjectFileUrl, resolveProjectScopedFilePath } from '../storage/storage-paths'
import { getDataDir, projectRootFor, resolveStudioSourcePath } from './main-paths'
import { getHostedStudioChapterContext } from './main-hosted-studio'
import { evaluateVideoWorkflowChapterGate } from './main-chapter-projection'

export interface NativeBridgeRuntime {
  remotionVersion: string
  remotionBundlePath: string
  remotionRuntime: ReturnType<typeof registerRemotionRuntimeIpcHandlers>
  remotionChapterManifestService: RemotionChapterManifestService
  remotionQueue: RemotionRenderQueue
  videoUseAdapter: ReturnType<typeof createVideoUseAdapter>
}

let _nativeBridgeRuntime: NativeBridgeRuntime | null = null

export function bindNativeBridgeRuntime(runtime: NativeBridgeRuntime): void {
  _nativeBridgeRuntime = runtime
}

function requireNativeBridgeRuntime(): NativeBridgeRuntime {
  if (!_nativeBridgeRuntime) throw new Error('main-native-bridge 运行时未装配:bindNativeBridgeRuntime 未被调用')
  return _nativeBridgeRuntime
}

export const buildManagedVideoUseChapterRun = (request: VideoWorkflowChapterRunRequestV1): VideoUseChapterRunV1 => {
  const { videoUseAdapter } = requireNativeBridgeRuntime()
  const paths = videoUseAdapter.paths
  const now = Date.now()
  const packageLockSha256 = fs.existsSync(paths.videoUseLockPath)
    ? crypto.createHash('sha256').update(fs.readFileSync(paths.videoUseLockPath)).digest('hex')
    : '0'.repeat(64)
  // overlay 装饰槽内容感知定位：从项目 store 补每镜生成图路径（缺失回退公式定位）
  const imagePathByShotId = (() => {
    const map = new Map<string, string>()
    try {
      const store = readStudioWorkflowStore(getDataDir(), request.projectId, request.chapterId)
      const storyboards = (store?.state?.storyboards ?? []) as Array<{ id: string; episodeId: string; mediaRef?: { path?: string } }>
      for (const storyboard of storyboards) {
        if (storyboard.episodeId !== request.chapterId || !storyboard.mediaRef?.path) continue
        const parsed = parseProjectFileUrl(storyboard.mediaRef.path)
        if (!parsed || parsed.projectId !== request.projectId) continue
        try {
          map.set(storyboard.id, resolveProjectScopedFilePath(getDataDir(), parsed.projectId, parsed.relativePath))
        } catch { /* 单镜媒体缺失不阻塞 */ }
      }
    } catch { /* store 缺失 → 公式定位 */ }
    return map
  })()
  return {
    schemaVersion: 1,
    projectId: request.projectId,
    chapterId: request.chapterId,
    revision: request.revision,
    mode: request.mode,
    derivedInputPolicy: request.derivedInputPolicy,
    storyboardSourcePolicy: request.storyboardSourcePolicy ?? 'current-ready',
    stage: 'preparing',
    timeUnit: 'seconds',
    shots: request.shots.map((shot) => {
      const video = {
        videoPath: resolveStudioSourcePath(shot.videoPath),
        ...(imagePathByShotId.get(shot.shotId) ? { imagePath: imagePathByShotId.get(shot.shotId)! } : {}),
      }
      return shot.speechMode === 'none'
        ? { ...shot, ...video }
        : { ...shot, ...video, audioPath: resolveStudioSourcePath(shot.audioPath) }
    }),
    ...(request.boundaryIntents ? { boundaryIntents: request.boundaryIntents } : {}),
    sourceSha256: request.sourceSha256,
    audioSha256: request.audioSha256,
    textSha256: request.textSha256,
    featureFlags: request.featureFlags,
    runtime: {
      profileId: 'video-use-managed-python-v1',
      pythonExecutable: paths.pythonExecutable,
      ffmpegExecutable: paths.ffmpegExecutable,
      ffprobeExecutable: paths.ffprobeExecutable,
      packageLockSha256,
      markerPath: paths.videoUseMarkerPath,
    },
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * 第四期 P4:章成片入队链抽出(原 enqueueChapter 体上移;评审后恢复拒绝 reason
 * 插值,见 step6)——Studio 桥与
 * 工作台导出两条路共用。skipVideoUseGate=true 时跳过 step5 的
 * evaluateVideoWorkflowChapterGate(U3 裁定:工作台出片豁免,以 main-workbench-export
 * 的前置清单替代);Studio 桥照旧走 gate。
 */
export async function runChapterVideoEnqueueChain(input: {
  context: RemotionStudioChapterRenderContext
  skipVideoUseGate: boolean
}): Promise<{ accepted: true; job: RemotionRenderJobV1 } | { accepted: false; message: string }> {
  const context = input.context
  const { remotionVersion, remotionBundlePath, remotionRuntime, remotionChapterManifestService, remotionQueue } = requireNativeBridgeRuntime()
  console.error('[chapter-video] step1: probeStatus...')
  const browser = await remotionRuntime.controller.probeStatus()
  if (browser.status.state !== 'ready') {
    return { accepted: false, message: `Remotion Headless Shell 未就绪: ${browser.status.message ?? browser.status.state}` }
  }
  console.error('[chapter-video] step2: bundle manifest...')
  const manifest = JSON.parse(await fs.promises.readFile(path.join(remotionBundlePath, 'manifest.json'), 'utf8')) as {
    contentHash?: unknown;
    templateVersion?: unknown;
  }
  if (typeof manifest.contentHash !== 'string' || typeof manifest.templateVersion !== 'string') {
    return { accepted: false, message: 'Remotion bundle manifest 缺少 template/content hash' }
  }
  console.error('[chapter-video] step3: chapter manifest...')
  const chapterManifest = await remotionChapterManifestService.read(context.projectId, context.chapterId)
  if (!chapterManifest) return { accepted: false, message: '当前章节缺少 RemotionChapterManifestV2' }
  console.error('[chapter-video] step4: createReadyRemotionChapterJob...')
  const job = await createReadyRemotionChapterJob({
    plan: context.plan,
    currentShotSlots: context.currentShotSlots,
    chapterManifest,
    bundleContentHash: manifest.contentHash,
    templateVersion: manifest.templateVersion,
    remotionVersion,
    // 分层发现根与 RemotionChapterRenderer.render 同款（08-19 multilayer Child1），
    // 保证 expectedJobId 不因层资产进身份哈希而失配。
    layerWorkspaceRoot: path.join(projectRootFor(context.projectId), 'remotion'),
  })
  console.error('[chapter-video] step5: evaluateVideoWorkflowChapterGate...')
  if (input.skipVideoUseGate) {
    // U3 裁定(第四期 P4):工作台导出豁免 video-use/HyperFrames gate——以
    // main-workbench-export 的前置清单替代(Headless Shell/bundle manifest/章
    // manifest/全镜 current slot 身份,任一不满足在入队前逐项可读拒)。
    console.error('[chapter-video] step5: skipped (workbench U3 exemption; precheck list passed)')
  } else {
    const gate = await evaluateVideoWorkflowChapterGate({
      projectId: context.projectId,
      chapterId: context.chapterId,
      revision: context.revision,
      inputSha256: job.inputHash,
    })
    if (!gate.accepted) {
      return { accepted: false, message: `视频工作流章节 gate blocked: ${gate.code} ${gate.message}` }
    }
  }
  console.error('[chapter-video] step6: remotionQueue.enqueueChapter...')
  const result = await remotionQueue.enqueueChapter({
    kind: 'chapter',
    job,
    dependencyJobIds: context.currentShotSlots.map((slot) => slot.job.jobId),
    plan: context.plan,
    currentShotSlots: [...context.currentShotSlots],
  }) as { accepted: true; job: RemotionRenderJobV1 } | { accepted: false; message?: string; reason?: string }
  if (!result.accepted) {
    // 队列拒绝两形:scope blocked 带 message;duplicate-active/already-succeeded 仅
    // reason(remotion-render-queue.ts:101-145)——reason-only 必须插值,否则用户
    // 只见光杆「队列拒绝」不知是重复入队(P4 评审回归项:恢复 HEAD 语义)
    const message = 'message' in result && result.message
      ? result.message
      : `ChapterVideo 队列拒绝: ${'reason' in result && result.reason ? result.reason : '未知原因'}`
    console.error('[chapter-video] enqueueChapter 拒绝:', message, 'deps:', context.currentShotSlots.length)
    return { accepted: false, message }
  }
  return { accepted: true, job: result.job }
}

/** 第四期 P4:工作台导出轮询取队列 job(状态/进度/ outputPath)。 */
export function getRemotionChapterJob(jobId: string) {
  return requireNativeBridgeRuntime().remotionQueue.getJob(jobId)
}

export const nativeStudioQueueBridge = new RemotionStudioRenderQueueBridge({
  getContext: () => getHostedStudioChapterContext(),
  enqueueChapter: async ({ context }) => {
    return runChapterVideoEnqueueChain({ context, skipVideoUseGate: false })
  },  getJob: (jobId) => requireNativeBridgeRuntime().remotionQueue.getJob(jobId),
  cancelJob: (jobId) => requireNativeBridgeRuntime().remotionQueue.cancel(jobId),
})
