/**
 * main.ts 窗口生命周期簇(assembly 专批外迁,体逐字保留)——win 状态/createWindow/
 * 四个 app.on 生命周期 handler/本地服务停止/更新清单解析。
 * ttsRuntimeController 与 selfMediaIpc 在 main.ts 装配后经 bindWindowRuntime 注入
 * (消费点均在运行期,晚于绑定);disposeRemotionRuntime 状态由 main.ts 经
 * setDisposeRemotionRuntime 回填。
 */
import { app, BrowserWindow, shell } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createBeforeQuitCleanup,
  createWindowAllClosedHandler,
  shouldCreateWindowOnActivate,
  shouldCreateWindowOnSecondInstance,
} from '../runtime/app-lifecycle'
import type { AvailableUpdateInfo } from '../../types/update'
import { fetchUpdateManifest as fetchUpdateManifestFromConfig } from './main-update'
import { compareVersions } from '../runtime/update-policy'
import { bindCanvasRssSession, closeCanvasRssSession } from '../runtime/canvas-rss-session'
import packageMetadata from '../../../package.json'
import { isPathInsideRoot } from '../storage/storage-paths'
import { writeDiagnosticsLog, writeDiagnosticsLogSync } from './main-diagnostics'
import { hostedStudio } from './main-hosted-studio'
import { installWebviewKeyboardPassthrough } from './main-menu'
import { attachQuitHoldGuard, createQuitHoldGuard, QUIT_HOLD_STATE_IPC } from './quit-guard'
import {
  attachQuitSaveHandshake,
  createQuitIntent,
  createQuitSaveHandshake,
  createStudioHeldDirtyRegistry,
  type QuitSaveHandshake,
} from './quit-save-handshake'
import {
  QUIT_SAVE_HANDSHAKE_ABORTED_IPC,
  QUIT_SAVE_HANDSHAKE_DEADLINE_IPC,
  QUIT_SAVE_HANDSHAKE_START_IPC,
} from '../../types/studio-quit-save-handshake'
import { QUIT_SAVE_HINT_AFTER_MS } from '../../lib/storage/studio-save-settle-budget'
import type { StudioWorkflowMainSaveService } from '../storage/studio-workflow-main-save'
import { setStudioWorkflowMainSaveService } from '../storage/studio-workflow-main-save-registry'
import { isBackgroundSmoke, RENDERER_DIST, RENDERER_INDEX_HTML, VITE_DEV_SERVER_URL } from './main-env'
import {
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  loadRestoredWindowState,
  trackWindowState,
} from './main-window-state'
import type { createTtsRuntimeController } from '../tts/tts-runtime'
import type { registerSelfMediaIpcHandlers } from '../ipc/self-media/self-media-ipc'

let win: BrowserWindow | null

export function getWin(): BrowserWindow | null {
  return win
}

type PackageUpdateConfig = {
  manifestUrl?: string
  defaultGithubUrl?: string
  defaultBaiduUrl?: string
  defaultBaiduCode?: string
}

type PackageMetadata = {
  updateConfig?: PackageUpdateConfig
  dependencies?: { remotion?: string }
}

export const typedPackageMetadata = packageMetadata as PackageMetadata
const packageUpdateConfig = typedPackageMetadata.updateConfig ?? {}


let stopLocalSidecarsPromise: Promise<void> | null = null
let disposeRemotionRuntime: (() => void | Promise<void>) | null = null


interface WindowRuntime {
  ttsRuntimeController: ReturnType<typeof createTtsRuntimeController>
  selfMediaIpc: ReturnType<typeof registerSelfMediaIpcHandlers>
}

let _windowRuntime: WindowRuntime | null = null

export function bindWindowRuntime(runtime: WindowRuntime): void {
  _windowRuntime = runtime
}

function requireWindowRuntime(): WindowRuntime {
  if (!_windowRuntime) throw new Error('main-window 运行时未装配:bindWindowRuntime 未被调用')
  return _windowRuntime
}

export function setDisposeRemotionRuntime(fn: (() => void | Promise<void>) | null): void {
  disposeRemotionRuntime = fn
}

// 图片生图 sidecar 停止回调:控制器在 main.ts 后段创建(晚于 bindWindowRuntime),
// 经此回填;quit/window-all-closed 时一并停,杜绝孤儿占死 17595(09-02 僵尸窗口根修)
let stopImageGenSidecar: (() => void | Promise<void>) | null = null

export function setStopImageGenSidecar(fn: (() => void | Promise<void>) | null): void {
  stopImageGenSidecar = fn
}

let stopComfyCloudRelay: (() => void | Promise<void>) | null = null

export function setStopComfyCloudRelay(fn: (() => void | Promise<void>) | null): void {
  stopComfyCloudRelay = fn
}

/**
 * 退出前保存握手(设计 .trellis/tasks/12-31-studio-quit-save-handshake/design.md §3.1、§8)在 main-window 的装配位。
 * - 「应用要退出」位是应用级:before-quit / 按住 Q 进一次就置真,握手续走时消费,窗口 closed 与 abort 时清零。
 * - 退出清理在不在进行:stopAllLocalServices 调用前置真、落定即清;握手看门狗 B 据此决定「等」还是「中止」。
 * - 保存服务由 main.ts 装配后回填(握手套接手时才读它)。
 * - 握手状态机按窗口建,按 webContents 索引;IPC 回报按 sender 找到所属窗口的那一个。
 */
const quitIntent = createQuitIntent()
let quitCleanupInProgress = false
let studioWorkflowSaveService: StudioWorkflowMainSaveService | null = null
const quitSaveHandshakes = new Map<unknown, QuitSaveHandshake>()

export function setQuitSaveSaveService(service: StudioWorkflowMainSaveService | null): void {
  studioWorkflowSaveService = service
  setStudioWorkflowMainSaveService(service)
}

export function resolveQuitSaveHandshake(event: { sender: unknown }): QuitSaveHandshake | null {
  return quitSaveHandshakes.get(event.sender) ?? null
}

export function stopLocalSidecars() {
  if (!stopLocalSidecarsPromise) {
    const { ttsRuntimeController } = requireWindowRuntime()
    stopLocalSidecarsPromise = (async () => {
      const result = await ttsRuntimeController.stop()
      if (!result.success) {
        console.warn('Failed to stop local TTS backend:', result.error)
      }
      try {
        await stopImageGenSidecar?.()
      } catch (error) {
        console.warn('Failed to stop local image sidecar:', error)
      }
      // 云中继不在此停:本函数在 macOS 窗口全关(应用存活)也被调,中继一旦
      // 停了没有重启路径(whenReady 只 start 一次)→云端节点全断到重启应用。
      // 它是应用级常驻服务,只在 before-quit(stopAllLocalServices)收摊。
    })().finally(() => {
      stopLocalSidecarsPromise = null
    })
  }
  return stopLocalSidecarsPromise
}

export async function stopAllLocalServices() {
  // 12-09 画布重挂 RSS 测量会话:先关回执观察器(此后新附着不再被观察),再按既有顺序停服务;
  // 常规模式没有会话,空操作
  closeCanvasRssSession('before-quit')
  const { selfMediaIpc } = requireWindowRuntime()
  // 退出前保存握手的看门狗 B 看这个在途位:清理在进行就等(上界 60 秒),不在进行而 5 秒没有 close 才中止。
  quitCleanupInProgress = true
  try {
    await selfMediaIpc.dispose()
    await disposeRemotionRuntime?.()
    disposeRemotionRuntime = null
    await stopLocalSidecars()
    try {
      await stopComfyCloudRelay?.()
    } catch (error) {
      console.warn('Failed to stop comfy cloud relay:', error)
    }
  } finally {
    quitCleanupInProgress = false
  }
}

// 更新清单抓取统一走 main-update.ts(含 GitHub Releases API 适配),
// 本模块只注入 package.json 的 updateConfig。
async function fetchUpdateManifest() {
  return fetchUpdateManifestFromConfig(packageUpdateConfig)
}

export async function resolveAvailableUpdate(currentVersion: string): Promise<AvailableUpdateInfo | null> {
  const manifest = await fetchUpdateManifest()
  if (compareVersions(manifest.version, currentVersion) <= 0) {
    return null
  }

  return {
    currentVersion,
    latestVersion: manifest.version,
    releaseNotes: manifest.releaseNotes,
    publishedAt: manifest.publishedAt,
    githubUrl: manifest.githubUrl,
    baiduUrl: manifest.baiduUrl,
    baiduCode: manifest.baiduCode,
  }
}


export function createWindow() {
  // 恢复上次会话的窗口几何(含最大化/缩放态);无历史或历史已落屏外则回退
  // 默认尺寸(不传 x/y,Electron 自动居中)。09-09 前恒 1400×900 小窗根因。
  const restoredWindowState = loadRestoredWindowState()
  const initialBounds = restoredWindowState.bounds ?? { width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT }
  win = new BrowserWindow({
    title: '漫影工作室',
    ...initialBounds,
    minWidth: 1200,
    minHeight: 700,
    show: false,
    backgroundColor: '#17191c',
    // 禁用 hiddenInset:它在 macOS 会建一条原生 NSToolbar,画窗口标题且不跟随深色模式,
    // 深色主题下顶上恒压一条白带(09-10 实弹);'hidden' 只留交通灯,顶栏由网页侧透明顶条承载
    titleBarStyle: 'hidden',
    // 1112 Win 报障修(用户:Win 上关闭/最大化/最小化三钮全无):'hidden' 在 win32
    // 等价 frame:false=整框全拆,原生三钮消失而网页侧无自绘窗控——Win 分支补
    // titleBarOverlay 让系统自绘三钮浮在网页顶栏(dashboard-topbar h-10=40px,
    // Dashboard 顶栏已按 isAppleDevice 让位右缘)上;交通灯摆位=mac 专属,归 mac
    // 分支。mac 行为零变。
    // 1112 二改(用户令「按钮颜色背景要透明,不能遮盖原本背景」):color 用全透明
    // #00000000(Electron≥25 支持 #RRGGBBAA,44.5 在役)——三钮只剩符号本身浮在
    // 网页背景上,不再压色块;overlay 命中区仍在(Dashboard 右缘让位不变)。
    ...(process.platform === 'win32'
      ? {
          titleBarOverlay: {
            color: '#00000000',
            symbolColor: '#f2f3f5',
            height: 40,
          },
        }
      : { trafficLightPosition: { x: 16, y: 14 } }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: !isBackgroundSmoke,
      // 09-09 ComfyUI 画布 tab(comfyui-frontend-swap 0b):<webview> 嵌自管
      // 引擎完整前端(独立进程渲染,加载 127.0.0.1 引擎服务)
      webviewTag: true,
    },
  })

  let hasShownWindow = false
  const showWindow = () => {
    if (isBackgroundSmoke || !win || win.isDestroyed() || hasShownWindow) return
    hasShownWindow = true
    win.show()
  }

  // 上次是最大化态:show 之前先 maximize,避免先露小窗再跳全屏
  if (restoredWindowState.isMaximized) {
    win.maximize()
  }
  trackWindowState(win)

  // 09-12 ComfyUI 键盘直通:guest 获焦清空应用菜单(默认菜单 accelerator
  // 截胡 ComfyUI 快捷键的根修),失焦/销毁恢复
  const window = win
  // 按住 Q 退出的防误触不动,只接到它调用的 app.quit() 后面:先记下触发是 hold-q,握手记录用它。
  const quitGuard = process.platform === 'darwin' ? createQuitHoldGuard({
    quit: () => {
      quitIntent.request('hold-q')
      app.quit()
    },
    broadcast: (phase, heldMs) => {
      if (!window.isDestroyed()) window.webContents.send(QUIT_HOLD_STATE_IPC, { phase, heldMs })
    },
  }) : null
  if (quitGuard) {
    attachQuitHoldGuard(window.webContents, quitGuard)
    window.on('blur', () => quitGuard.cancel())
    window.on('closed', () => quitGuard.cancel())
  }
  installWebviewKeyboardPassthrough(window.webContents, undefined, quitGuard ? (guest) => {
    attachQuitHoldGuard(guest, quitGuard, true)
  } : undefined)

  // 退出前保存握手(按窗口建):窗口 close 拦下 → 等渲染层排空在途与暂存、主进程在途清零 → 记录先落盘 → 放行续走。
  // 握手记录全部同步写(writeDiagnosticsLogSync):放行到进程结束只隔 1 毫秒,异步写落不了盘。
  // webContents 在建窗这一刻存下来:`closed` 发出时 BrowserWindow 已销毁,那里再读 window.webContents 会抛
  //(评审实测 TypeError: Object has been destroyed),onClosed() 就跑不到。之后一律用手里的 contents。
  const contents = window.webContents
  const quitSave = createQuitSaveHandshake({
    pendingSaves: () => studioWorkflowSaveService?.pending() ?? [],
    receiptsFor: (requestIds) => studioWorkflowSaveService?.receiptsFor(requestIds) ?? [],
    registry: createStudioHeldDirtyRegistry(),
    renderer: {
      alive: () => !contents.isDestroyed(),
      sendStart: (handshakeId, deadlineAt) => contents.send(QUIT_SAVE_HANDSHAKE_START_IPC, { handshakeId, deadlineAt, hintAfterMs: QUIT_SAVE_HINT_AFTER_MS }),
      sendDeadline: (handshakeId, deadlineAt) => contents.send(QUIT_SAVE_HANDSHAKE_DEADLINE_IPC, { handshakeId, deadlineAt }),
      sendAborted: (handshakeId, reason) => contents.send(QUIT_SAVE_HANDSHAKE_ABORTED_IPC, { handshakeId, reason }),
    },
    writeRecord: writeDiagnosticsLogSync,
    quitIntent,
    appQuit: () => app.quit(),
    windowClose: () => window.close(),
    cleanupInProgress: () => quitCleanupInProgress,
    platform: process.platform,
  })
  quitSaveHandshakes.set(contents, quitSave)
  // close / closed / session-end 挂窗口,导航与崩溃挂 contents;closed 处理器只用存下的引用(见 attachQuitSaveHandshake)。
  attachQuitSaveHandshake(window, contents, quitSave, () => { quitSaveHandshakes.delete(contents) })
  // 12-09 画布重挂 RSS 测量会话:只在 MYSTUDIO_CANVAS_RSS_SESSION_DIR 在场时观察宿主与客体,
  // 必须早于下面加载页面(回执件要求在客体附着前构造);常规模式返回空、不挂任何监听
  bindCanvasRssSession(window)

  win.once('ready-to-show', showWindow)

  // Test active push message to Renderer-process.
  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', (new Date).toLocaleString())
    writeDiagnosticsLog({
      level: 'info',
      category: 'runtime',
      message: 'Renderer finished loading',
      context: { url: win?.webContents.getURL() },
    })
    showWindow()
  })

  win.webContents.once('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error(`Renderer failed to load (${errorCode}): ${errorDescription}`)
    writeDiagnosticsLog({
      level: 'error',
      category: 'runtime',
      message: 'Renderer failed to load',
      context: { errorCode, errorDescription, url: win?.webContents.getURL() },
    })
    showWindow()
  })

  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    const logLevel = level >= 3 ? 'error' : level >= 2 ? 'warn' : level >= 1 ? 'info' : 'debug'
    writeDiagnosticsLog({
      level: logLevel,
      category: 'runtime',
      message: 'Renderer console message',
      context: { consoleLevel: level, message, line, sourceId },
    })
  })

  win.webContents.on('render-process-gone', (_event, details) => {
    writeDiagnosticsLog({
      level: 'error',
      category: 'runtime',
      message: 'Renderer process gone',
      context: { reason: details.reason, exitCode: details.exitCode },
    })
  })

  win.on('unresponsive', () => {
    writeDiagnosticsLog({
      level: 'warn',
      category: 'runtime',
      message: 'Main window became unresponsive',
    })
  })

  // Open external links in system browser instead of inside Electron
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (hostedStudio.isNavigationAllowed(url)) {
      return { action: 'deny' }
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  const isRendererLocalFileUrl = (url: string) => {
    if (!url.startsWith('file://')) return false
    try {
      return isPathInsideRoot(RENDERER_DIST, fileURLToPath(url))
    } catch {
      return false
    }
  }

  win.webContents.on('will-navigate', (event, url) => {
    // Allow navigating to the app itself (dev server or local renderer files only)
    if (VITE_DEV_SERVER_URL && url.startsWith(VITE_DEV_SERVER_URL)) return
    if (isRendererLocalFileUrl(url)) return
    // Block and open externally(仅放行 http/https 外开:file:// 等协议不得借道
    // 绕过 app-shell-ipc 的 BLOCKED_OPEN_EXTENSIONS 可执行扩展拦截)
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
  })

  win.webContents.on('will-frame-navigate', (details) => {
    const { url, isMainFrame } = details
    if (!isMainFrame && hostedStudio.isNavigationAllowed(url)) return
    if (isMainFrame && ((VITE_DEV_SERVER_URL && url.startsWith(VITE_DEV_SERVER_URL)) || isRendererLocalFileUrl(url))) return
    details.preventDefault()
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(new URL(RENDERER_INDEX_HTML, VITE_DEV_SERVER_URL).toString())
  } else {
    win.loadFile(path.join(RENDERER_DIST, RENDERER_INDEX_HTML))
  }
}

app.on('second-instance', () => {
  if (isBackgroundSmoke) return
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) {
      win.restore()
    }
    win.focus()
    return
  }

  if (shouldCreateWindowOnSecondInstance({
    isAppReady: app.isReady(),
    hasUsableWindow: false,
  })) {
    createWindow()
  }
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', createWindowAllClosedHandler({
  platform: process.platform,
  stopLocalServices: stopLocalSidecars,
  quit: () => {
    app.quit()
    win = null
  },
  onError: (error) => {
    console.warn('Failed to stop local services after all windows closed:', error)
  },
}))

// before-quit 只多一个监听,登记在既有清理之前(Electron 按登记顺序发):置「应用要退出」位——
// 菜单退出、Dock 退出、macOS 系统注销都经这里,统一记 app-quit;清理闭包本身不动。
app.on('before-quit', () => quitIntent.request('app-quit'))

app.on('before-quit', createBeforeQuitCleanup({
  stopLocalServices: stopAllLocalServices,
  quit: () => app.quit(),
  onError: (error) => {
    console.warn('Failed to stop local services before quit:', error)
  },
}))

app.on('activate', () => {
  if (isBackgroundSmoke) return
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (shouldCreateWindowOnActivate({
    isAppReady: app.isReady(),
    openWindowCount: BrowserWindow.getAllWindows().length,
  })) {
    createWindow()
  }
})
