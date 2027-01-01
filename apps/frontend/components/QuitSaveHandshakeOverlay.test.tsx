// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DiagnosticsLogEntryInput } from '@/types/diagnostics'
import type { QuitSaveHandshakeAborted, QuitSaveHandshakeDeadline, QuitSaveHandshakeStart } from '@/types/studio-quit-save-handshake'
import type { StudioWorkflowWindowReadRequest, StudioWorkflowWindowSaveQuery, StudioWorkflowWindowSaveRequest, StudioWorkflowWindowSaveResult } from '@/types/studio-workflow-window'

/**
 * 退出前保存握手的等待卡片(design.md §5、§10.1 U1–U6)。用真模块 + 桩桥驱动:
 * 每条用例重置模块登记、先桩好 window.quitSaveHandshake 再动态 import(ready 是模块求值时发的)。
 */

type Listener<T> = (payload: T) => void

function receipt(request: StudioWorkflowWindowSaveQuery): StudioWorkflowWindowSaveResult {
  return { projectId: request.projectId, readId: request.readId, requestId: request.requestId, status: 'published', cause: null, fingerprint: 'a'.repeat(64), reason: null, durable: false }
}

const loaded: Array<{ disposeQuitSaveHandshakeForTests(): void }> = []

async function load() {
  vi.resetModules()
  const listeners: { start?: Listener<QuitSaveHandshakeStart>; deadline?: Listener<QuitSaveHandshakeDeadline>; aborted?: Listener<QuitSaveHandshakeAborted> } = {}
  const pending: Array<{ request: StudioWorkflowWindowSaveRequest; resolve: (value: unknown) => void }> = []
  Object.assign(window, {
    quitSaveHandshake: {
      ready: vi.fn(),
      settled: vi.fn(async () => ({ accepted: true })),
      onStart: (listener: Listener<QuitSaveHandshakeStart>) => { listeners.start = listener; return () => undefined },
      onDeadline: (listener: Listener<QuitSaveHandshakeDeadline>) => { listeners.deadline = listener; return () => undefined },
      onAborted: (listener: Listener<QuitSaveHandshakeAborted>) => { listeners.aborted = listener; return () => undefined },
    },
    fileStorage: {
      noteHeldDirty: vi.fn(),
      readStudioWorkflowWindow: async (request: StudioWorkflowWindowReadRequest) => ({
        projectId: request.projectId, readId: request.readId, kind: 'project-shards' as const, activeChapterId: null,
        value: JSON.stringify({ state: { activeProjectId: request.projectId, activeChapterId: null }, version: 10 }),
        canonical: null, previousAgentWorkData: [], fingerprint: 'b'.repeat(64), sourceToken: 'main-only-capability',
      }),
      saveStudioWorkflowWindow: (request: StudioWorkflowWindowSaveRequest) => new Promise<unknown>((resolve) => { pending.push({ request, resolve }) }),
      queryStudioWorkflowWindowSave: async (request: StudioWorkflowWindowSaveQuery): Promise<unknown> => receipt(request),
    },
    diagnosticsLog: { write: async (_entry: DiagnosticsLogEntryInput) => undefined },
  })
  const mod = await import('@/lib/storage/studio-quit-save-handshake')
  loaded.push(mod)
  const bridge = await import('@/lib/storage/studio-workflow-window-save-bridge')
  const { readStudioWorkflowWindowFromMain } = await import('@/lib/storage/studio-workflow-window-bridge')
  const { QuitSaveHandshakeOverlay } = await import('./QuitSaveHandshakeOverlay')
  const response = await readStudioWorkflowWindowFromMain('quit-handshake-overlay')
  if (!response) throw new Error('fixture read missing')
  const start = (overrides: Partial<QuitSaveHandshakeStart> = {}) => {
    listeners.start!({ handshakeId: 'quit-save-1', deadlineAt: Date.now() + 30_000, hintAfterMs: 500, ...overrides })
  }
  return { mod, bridge, pending, response, listeners, start, Overlay: QuitSaveHandshakeOverlay }
}

beforeEach(() => {
  vi.useFakeTimers()
  const root = document.createElement('div')
  root.id = 'root'
  document.body.appendChild(root)
})
afterEach(() => {
  cleanup()
  for (const mod of loaded.splice(0)) mod.disposeQuitSaveHandshakeForTests()
  document.getElementById('root')?.remove()
  delete (window as unknown as Record<string, unknown>).quitSaveHandshake
  delete (window as unknown as Record<string, unknown>).fileStorage
  delete (window as unknown as Record<string, unknown>).diagnosticsLog
  vi.useRealTimers()
})

it('U1 a handshake that finishes within the hint delay never renders the card', async () => {
  const f = await load()
  render(<f.Overlay />)
  await act(async () => { f.start(); await vi.advanceTimersByTimeAsync(0) })
  expect(screen.queryByRole('status')).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByTestId('quit-save-handshake-overlay')).toBeNull()
  expect(document.getElementById('root')!.hasAttribute('inert')).toBe(false)
})

it('U2 past the hint delay the card shows both lines, status/live on the card, aria-busy on the outer layer, and no button', async () => {
  const f = await load()
  const x = f.bridge.submitStudioWorkflowWindowSave(f.response, 'x')
  render(<f.Overlay />)
  await act(async () => { f.start(); await vi.advanceTimersByTimeAsync(499) })
  expect(screen.queryByRole('status')).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  // live 区只包第一行(计时行每秒重写,进去读屏会每秒重播);timer 角色不播报。
  const status = screen.getByRole('status')
  expect(status.getAttribute('aria-live')).toBe('polite')
  expect(status.textContent).toBe('正在保存最后的改动')
  const timer = screen.getByRole('timer')
  expect(timer.textContent).toBe('已等 0 秒 / 最多 30 秒')
  expect(timer.hasAttribute('aria-live')).toBe(false)
  const outer = screen.getByTestId('quit-save-handshake-overlay')
  expect(outer.getAttribute('aria-busy')).toBe('true')
  expect(outer.className).toContain('pointer-events-auto')
  expect(status.closest('[class*="bg-[hsl(var(--popover))]"]')?.className).toContain('shadow-lg')
  expect(Number(outer.className.match(/z-\[(\d+)\]/)?.[1])).toBeGreaterThan(400)
  expect(outer.querySelector('[class*="motion-safe:animate-"]')).not.toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
  f.pending[0]!.resolve(receipt(f.pending[0]!.request))
  await x
})

it('U2b the live region is not on the whole card: the ticking timer line is outside role=status', async () => {
  const f = await load()
  const x = f.bridge.submitStudioWorkflowWindowSave(f.response, 'x')
  render(<f.Overlay />)
  await act(async () => { f.start(); await vi.advanceTimersByTimeAsync(600) })
  const live = screen.getAllByRole('status')
  expect(live).toHaveLength(1)
  expect(live[0]!.textContent).not.toContain('已等')
  expect(screen.getByRole('timer').closest('[aria-live]')).toBeNull()
  expect(screen.getByTestId('quit-save-handshake-overlay').getAttribute('aria-live')).toBeNull()
  f.pending[0]!.resolve(receipt(f.pending[0]!.request))
  await x
})

it('U3 the elapsed seconds tick while waiting and the budget follows a deadline extension', async () => {
  const f = await load()
  const x = f.bridge.submitStudioWorkflowWindowSave(f.response, 'x')
  render(<f.Overlay />)
  await act(async () => { f.start(); await vi.advanceTimersByTimeAsync(2_500) })
  expect(screen.getByRole('timer').textContent).toContain('已等 2 秒 / 最多 30 秒')
  expect(screen.getByRole('status').textContent).toBe('正在保存最后的改动')
  await act(async () => { f.listeners.deadline!({ handshakeId: 'quit-save-1', deadlineAt: Date.now() + 30_000 }) })
  expect(screen.getByRole('timer').textContent).toContain('最多 33 秒')
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
  expect(screen.getByRole('timer').textContent).toContain('已等 3 秒')
  f.pending[0]!.resolve(receipt(f.pending[0]!.request))
  await x
})

it('U4 unmounting removes the UI subscription', async () => {
  const f = await load()
  const view = render(<f.Overlay />)
  expect(f.mod.quitSaveUiListenerCount()).toBe(1)
  view.unmount()
  expect(f.mod.quitSaveUiListenerCount()).toBe(0)
})

it('U5 the app root carries inert while the card is shown and loses it once the handshake is aborted', async () => {
  const f = await load()
  const x = f.bridge.submitStudioWorkflowWindowSave(f.response, 'x')
  const root = document.getElementById('root')!
  render(<f.Overlay />)
  await act(async () => { f.start(); await vi.advanceTimersByTimeAsync(600) })
  expect(root.hasAttribute('inert')).toBe(true)
  expect(screen.getByRole('status').closest('[inert]')).toBeNull()
  await act(async () => { f.listeners.aborted!({ handshakeId: 'quit-save-1', reason: 'window-survived' }) })
  expect(root.hasAttribute('inert')).toBe(false)
  expect(screen.queryByRole('status')).toBeNull()
  f.pending[0]!.resolve(receipt(f.pending[0]!.request))
  await x
})

it('U6 once the report is sent the card reads 正在退出… without the timer, keeps inert, and leaves only on aborted', async () => {
  const f = await load()
  const x = f.bridge.submitStudioWorkflowWindowSave(f.response, 'x')
  const root = document.getElementById('root')!
  render(<f.Overlay />)
  await act(async () => { f.start(); await vi.advanceTimersByTimeAsync(600) })
  f.pending[0]!.resolve(receipt(f.pending[0]!.request))
  await x
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  const status = screen.getByRole('status')
  expect(status.textContent).toContain('正在退出…')
  // 回报之后计时行整个拿掉:没有「已等 / 最多」,也没有 timer 角色。
  expect(status.textContent).not.toContain('已等')
  expect(status.textContent).not.toContain('最多')
  expect(screen.queryByRole('timer')).toBeNull()
  expect(screen.getByTestId('quit-save-handshake-overlay').textContent).not.toContain('已等')
  expect(root.hasAttribute('inert')).toBe(true)
  await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
  expect(screen.getByRole('status').textContent).toContain('正在退出…')
  await act(async () => { f.listeners.aborted!({ handshakeId: 'quit-save-1', reason: 'continuation-stalled' }) })
  expect(screen.queryByRole('status')).toBeNull()
  expect(root.hasAttribute('inert')).toBe(false)
})
