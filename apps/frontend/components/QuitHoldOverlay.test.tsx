// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { QuitHoldOverlay } from './QuitHoldOverlay'
import type { QuitHoldState } from '../electron/main/quit-guard'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from './ui/alert-dialog'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete window.quitHold
})

it('shows progress, short-hold feedback, and removes the subscription', () => {
  vi.useFakeTimers()
  let listener: (state: QuitHoldState) => void = () => undefined
  const unsubscribe = vi.fn()
  window.quitHold = { onQuitHoldState: (callback) => { listener = callback; return unsubscribe } }
  const view = render(<QuitHoldOverlay />)
  act(() => listener({ phase: 'start' }))
  const status = screen.getByRole('status')
  expect(status.textContent).toContain('按住 ⌘Q 退出')
  expect(status.firstElementChild?.className).toContain('bg-[hsl(var(--popover))]')
  expect(status.className).toContain('pointer-events-none')
  expect(status.getAttribute('aria-live')).toBe('polite')
  expect(Number(status.className.match(/z-\[(\d+)\]/)?.[1])).toBeGreaterThan(400)
  const indicator = status.querySelector<HTMLElement>('.bg-primary')
  expect(indicator?.style.animation).toBe('')
  expect(indicator?.className).toContain('motion-safe:animate-')
  act(() => listener({ phase: 'too-short', heldMs: 200 }))
  expect(screen.getByRole('status').textContent).toContain('松开太早——按住 ⌘Q 才能退出')
  act(() => vi.advanceTimersByTime(800))
  expect(screen.queryByRole('status')).toBeNull()
  act(() => listener({ phase: 'start' }))
  act(() => listener({ phase: 'end' }))
  expect(screen.queryByRole('status')).toBeNull()
  view.unmount()
  expect(unsubscribe).toHaveBeenCalledOnce()
})

it('keeps a new hold visible when an earlier short-hold message expires', () => {
  vi.useFakeTimers()
  let listener: (state: QuitHoldState) => void = () => undefined
  window.quitHold = { onQuitHoldState: (callback) => { listener = callback; return () => undefined } }
  render(<QuitHoldOverlay />)
  act(() => listener({ phase: 'too-short' }))
  act(() => listener({ phase: 'start' }))
  act(() => vi.advanceTimersByTime(800))
  expect(screen.getByRole('status').textContent).toContain('按住 ⌘Q 退出')
})

it('exposes quit feedback to assistive technology during a confirmation', () => {
  let listener: (state: QuitHoldState) => void = () => undefined
  window.quitHold = { onQuitHoldState: (callback) => { listener = callback; return () => undefined } }
  render(<><QuitHoldOverlay /><AlertDialog defaultOpen><AlertDialogContent>
    <AlertDialogTitle>Remove clip</AlertDialogTitle>
    <AlertDialogDescription>The clip will be removed from the timeline.</AlertDialogDescription>
    <AlertDialogCancel>Cancel</AlertDialogCancel>
  </AlertDialogContent></AlertDialog></>)
  act(() => listener({ phase: 'start' }))
  expect(screen.getByRole('status').closest('[aria-hidden="true"]')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
})
