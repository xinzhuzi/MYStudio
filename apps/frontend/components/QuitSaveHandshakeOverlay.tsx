import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { getQuitSaveUi, subscribeQuitSaveUi } from '@/lib/storage/studio-quit-save-handshake'

/**
 * 退出前保存握手的等待卡片(design.md §5):主进程冻结保存、排空在途与暂存那一笔时显示。
 * 提示延迟(500 毫秒)内结束的握手不显示;回报发出后文案切成「正在退出…」、不带计时;
 * 全屏拦点击,显示期间应用根加 inert 拦键盘;没有按钮——到上限自动退出。
 */
export function QuitSaveHandshakeOverlay() {
  const state = useSyncExternalStore(subscribeQuitSaveUi, getQuitSaveUi, getQuitSaveUi)
  const [now, setNow] = useState(() => Date.now())

  // 等待期每秒重画「已等 N 秒」;渲染层不被保存占用,秒数照走。
  useEffect(() => {
    if (state.phase !== 'waiting' || !state.visible) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [state.phase, state.visible, state.handshakeId])

  // 显示期间给应用根加 inert:键盘漏不进去;卡片 portal 在 body 下、不在 inert 子树里。
  useEffect(() => {
    if (!state.visible) return
    const root = document.getElementById('root')
    if (!root) return
    root.setAttribute('inert', '')
    return () => root.removeAttribute('inert')
  }, [state.visible])

  if (!state.visible) return null
  const elapsedSeconds = Math.max(0, Math.floor((now - state.startedAt) / 1000))
  const budgetSeconds = Math.max(0, Math.ceil((state.deadlineAt - state.startedAt) / 1000))
  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[450] flex items-center justify-center" aria-busy="true" data-testid="quit-save-handshake-overlay">
      <div className="flex w-72 items-center gap-3 rounded-xl border border-border bg-[hsl(var(--popover))] px-5 py-4 text-sm text-foreground shadow-lg">
        <Loader2 className="h-4 w-4 shrink-0 text-muted-foreground motion-safe:animate-spin" aria-hidden />
        <div className="min-w-0">
          {/* live 区只包第一行:计时行每秒重写,放进去读屏会每秒重播;timer 角色默认不播报。 */}
          <div role="status" aria-live="polite">{state.phase === 'exiting' ? '正在退出…' : '正在保存最后的改动'}</div>
          {state.phase === 'waiting' && (
            <div role="timer" className="mt-0.5 text-xs text-muted-foreground">已等 {elapsedSeconds} 秒 / 最多 {budgetSeconds} 秒</div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
