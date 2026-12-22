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
import { writeDiagnosticsLog } from './main-diagnostics'
import { hostedStudio } from './main-hosted-studio'
import { installWebviewKeyboardPassthrough } from './main-menu'
import { attachQuitHoldGuard, createQuitHoldGuard, QUIT_HOLD_STATE_IPC } from './quit-guard'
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
  await selfMediaIpc.dispose()
  await disposeRemotionRuntime?.()
  disposeRemotionRuntime = null
  await stopLocalSidecars()
  try {
    await stopComfyCloudRelay?.()
  } catch (error) {
    console.warn('Failed to stop comfy cloud relay:', error)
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
  const quitGuard = process.platform === 'darwin' ? createQuitHoldGuard({
    quit: () => app.quit(),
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
