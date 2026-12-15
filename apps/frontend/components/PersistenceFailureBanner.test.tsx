// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PersistenceFailureBanner } from './PersistenceFailureBanner';
import { clearPersistenceFailure, getPersistenceFailures, persistWithStatus, reportPersistenceFailure } from '@/lib/storage/persistence-status';
afterEach(() => { cleanup(); for (const failure of getPersistenceFailures()) clearPersistenceFailure(failure.key); });
it('keeps the unsaved alert after a failed retry, clears only on successful save', async () => {
  const action = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('磁盘已满')).mockRejectedValueOnce(new Error('仍不可写')).mockResolvedValue(undefined);
  await expect(persistWithStatus('ui-save', action)).rejects.toThrow();
  render(<PersistenceFailureBanner />);
  expect(screen.getByRole('alert').textContent).toContain('磁盘已满');
  expect(screen.getByRole('alert').className).toContain('bg-[hsl(var(--panel-elevated))]');
  fireEvent.click(screen.getByRole('button', { name: '重试保存' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('仍不可写'));
  fireEvent.click(screen.getByRole('button', { name: '重试保存' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
});
it('shows protected read failure without a misleading write retry', () => {
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'read:ui', operation: 'read', message: '读取失败' }));
  expect(screen.getByRole('alert').textContent).toContain('原数据已受保护');
  expect(screen.queryByRole('button')).toBeNull();
});
it('asks for confirmation before overwriting a displaced disk file', async () => {
  const confirmRetry = vi.fn(async () => undefined);
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'confirm:ui', operation: 'write', message: '盘上这个项目的工作流文件被别处改过。',
    confirmMessage: '盘上有别的改动，继续会把盘上这一份覆盖掉。', confirmRetry }));
  fireEvent.click(screen.getByRole('button', { name: '重试保存' }));
  expect(screen.getByText('盘上有别的改动，继续会把盘上这一份覆盖掉。')).toBeTruthy();
  expect(confirmRetry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(confirmRetry).not.toHaveBeenCalled();
  expect(screen.queryByText('盘上有别的改动，继续会把盘上这一份覆盖掉。')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '重试保存' }));
  fireEvent.click(screen.getByRole('button', { name: '覆盖并保存' }));
  await waitFor(() => expect(confirmRetry).toHaveBeenCalledTimes(1));
});
it('shows the fatal sentence only when nothing is retryable', () => {
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'fatal:ui', operation: 'write', message: '无法判断盘面状态，本项目已锁定；重启会丢编辑。' }));
  expect(screen.getByRole('alert').textContent).toContain('这些编辑尚未落盘；重新装载或重启应用会丢失它们，请先记下要保留的内容。');
  expect(screen.getByRole('alert').textContent).not.toContain('当前编辑仍保留在本次会话中');
  expect(screen.queryByRole('button')).toBeNull();
});
it('prefers the fatal sentence when a retryable and a fatal write failure coexist', () => {
  render(<PersistenceFailureBanner />);
  act(() => {
    reportPersistenceFailure({ key: 'mixed:retry', operation: 'write', message: '本次保存被拒或没写成，盘面未改动。', retry: vi.fn(async () => undefined) });
    reportPersistenceFailure({ key: 'mixed:fatal', operation: 'write', message: '无法判断盘面状态，本项目已锁定；重启会丢编辑。' });
  });
  expect(screen.getByRole('alert').textContent).toContain('这些编辑尚未落盘；重新装载或重启应用会丢失它们，请先记下要保留的内容。');
  expect(screen.getByRole('alert').textContent).not.toContain('当前编辑仍保留在本次会话中');
  expect(screen.getByRole('button', { name: '重试保存' })).toBeTruthy();
});
