// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PersistenceFailureBanner } from './PersistenceFailureBanner';
import { clearPersistenceFailure, getPersistenceFailures, persistWithStatus, reportPersistenceFailure } from '@/lib/storage/persistence-status';

const rescue = vi.hoisted(() => ({
  serialize: vi.fn(() => '{"state":{"sourceBible":"救援副本"},"version":11}'),
  projectName: '漫影工作室项目' as string | null,
}));
vi.mock('@/stores/studio/studio-store-rescue', () => ({ serializeStudioRescueSnapshot: rescue.serialize }));
vi.mock('@/stores/project/project-store', () => ({
  useProjectStore: { getState: () => ({ activeProject: rescue.projectName ? { name: rescue.projectName } : null }) },
}));

afterEach(() => { cleanup(); for (const failure of getPersistenceFailures()) clearPersistenceFailure(failure.key); });
afterEach(() => { vi.restoreAllMocks(); rescue.serialize.mockClear(); rescue.projectName = '漫影工作室项目'; });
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
/** 读失败的建议句(1231):不断言是磁盘访问问题,指向上面各条写的原因;全文只用这一句。 */
const READ_ADVICE = '原数据读不到，已阻止覆盖以免冲掉原文件；按上面各条写的原因排除后，重新打开应用以加载。';
it('shows protected read failure without a misleading write retry', () => {
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'read:ui', operation: 'read', message: '读取失败，已阻止覆盖：_p/p1/media（原因：Read requires canonical path segments, without alias: /tmp → /private/tmp）' }));
  const text = screen.getByRole('alert').textContent ?? '';
  expect(text).toContain('读取失败，已阻止覆盖：_p/p1/media（原因：Read requires canonical path segments, without alias: /tmp → /private/tmp）');
  expect(text.split(READ_ADVICE)).toHaveLength(2);
  // 旧句把人引向磁盘访问;真因是路径带别名这类配置问题时,那是错方向。
  expect(text).not.toContain('恢复磁盘访问');
  expect(screen.queryByRole('button')).toBeNull();
});
it('offers no read advice when nothing failed to read', () => {
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'write:ui', operation: 'write', message: '保存失败' }));
  const text = screen.getByRole('alert').textContent ?? '';
  expect(text).toContain('保存失败');
  expect(text).not.toContain(READ_ADVICE);
});
/** 0102 R6:失败记录不截断——全文在 DOM 里,长路径任意字符处折;记录多时整块限高可滚动;不加常驻文案、不加提示条。 */
it('shows every failure record in full, wrapping instead of truncating, in a block that scrolls when the records are many', () => {
  render(<PersistenceFailureBanner />);
  // 1231 同形的一条:原因的尾巴「→ 实际解析到的路径」原先正好被单行截掉。
  const long = "读取失败，已阻止覆盖：_p/49dce4c1b7e2f4a6c8d0e1f2a3b4c5d6/媒体/工作流阶段（原因：Error invoking remote method 'file-storage-get': Error: Read requires canonical path segments, without alias: /tmp/vol2-ch837-runtime-check.Tjo9Oz/user-data/store/studio-workflow/chapters → /private/tmp/vol2-ch837-runtime-check.Tjo9Oz/user-data/store/studio-workflow/chapters）";
  const many = Array.from({ length: 30 }, (_, index) => `读取失败，已阻止覆盖：_p/p${index}/studio-workflow（原因：EACCES ${index}）`);
  act(() => {
    reportPersistenceFailure({ key: 'read:ui-long', operation: 'read', message: long });
    for (const [index, message] of many.entries()) reportPersistenceFailure({ key: `read:ui-many-${index}`, operation: 'read', message });
  });
  const alert = screen.getByRole('alert');
  const classes = (element: Element) => element.className.split(/\s+/);
  const record = screen.getByText(long);
  // 每条记录:没有 truncate,全文在 DOM 里,允许在任意字符处折行。
  expect(record.tagName).toBe('P');
  expect(classes(record)).not.toContain('truncate');
  expect(classes(record)).toContain('break-all');
  expect(record.textContent).toBe(long);
  // 记录都在同一块里;块限高、可滚动。
  const block = record.parentElement!;
  expect([...block.children].map((child) => child.textContent)).toEqual([long, ...many]);
  for (const child of block.children) expect(classes(child)).not.toContain('truncate');
  expect(classes(block)).toEqual(expect.arrayContaining(['max-h-[40vh]', 'overflow-y-auto']));
  // 不加常驻文案、不加提示条:横幅上只有标题、各条记录和那一句读失败建议。
  expect([...alert.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['数据尚未保存到磁盘', long, ...many, READ_ADVICE]);
  expect(alert.querySelectorAll('[title]')).toHaveLength(0);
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
  // B(1215):fatal 也给出路——但没有「重试保存」,重试与重载是两个独立按钮。
  expect(screen.queryByRole('button', { name: '重试保存' })).toBeNull();
  expect(screen.getByRole('button', { name: '导出救援文件' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '重新装载' })).toBeTruthy();
  // 已锁定的项目重新装载不会解除(锁在主进程内存),横幅必须说清只能重启应用。
  expect(screen.getByRole('alert').textContent).toContain('重新装载不会解除锁定');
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

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

it('exports a rescue snapshot through Blob + anchor download and reports it', async () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:rescue-snapshot');
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'fatal:export', operation: 'write', message: '无法判断盘面状态，本项目已锁定；重启会丢编辑。' }));
  fireEvent.click(screen.getByRole('button', { name: '导出救援文件' }));
  expect(rescue.serialize).toHaveBeenCalledTimes(1);
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:rescue-snapshot');
  expect(click).toHaveBeenCalledTimes(1);
  const anchor = click.mock.instances[0] as HTMLAnchorElement;
  expect(anchor.getAttribute('href')).toBe('blob:rescue-snapshot');
  expect(anchor.download).toMatch(/^studio-workflow-rescue-漫影工作室项目-.*\.json$/);
  expect(await blobText(createObjectURL.mock.calls[0]![0] as Blob)).toBe('{"state":{"sourceBible":"救援副本"},"version":11}');
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已发起导出'));
  expect(screen.getByRole('status').textContent).toContain(anchor.download);
  // 保存对话框取消时渲染进程收不到结果(main.ts 的 will-download),所以不得宣称已落盘。
  expect(screen.getByRole('status').textContent).not.toContain('救援文件已导出');
  expect(screen.getByRole('status').textContent).toContain('保存对话框确认后才会落盘');
});

it('falls back to a project-less filename and shows export failures inline', () => {
  rescue.projectName = null;
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:rescue-snapshot');
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'fatal:export-noname', operation: 'write', message: '保存失败' }));
  fireEvent.click(screen.getByRole('button', { name: '导出救援文件' }));
  expect((click.mock.instances[0] as HTMLAnchorElement).download).toMatch(/^studio-workflow-rescue-.*\.json$/);
  rescue.serialize.mockImplementationOnce(() => { throw new Error('序列化失败'); });
  fireEvent.click(screen.getByRole('button', { name: '导出救援文件' }));
  expect(screen.getByRole('alert').textContent).toContain('救援文件导出失败：序列化失败');
});

it('reloads only after the inline confirmation, never on the first click', () => {
  const reload = vi.fn();
  const originalLocation = window.location;
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, reload } });
  try {
    render(<PersistenceFailureBanner />);
    act(() => reportPersistenceFailure({ key: 'fatal:reload', operation: 'write', message: '无法判断盘面状态，本项目已锁定；重启会丢编辑。' }));
    fireEvent.click(screen.getByRole('button', { name: '重新装载' }));
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText('重新装载会丢弃尚未落盘的编辑；请先导出救援文件，并在保存对话框中确认文件已保存到磁盘。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取消重新装载' }));
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByText('重新装载会丢弃尚未落盘的编辑；请先导出救援文件，并在保存对话框中确认文件已保存到磁盘。')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新装载' }));
    fireEvent.click(screen.getByRole('button', { name: '确认重新装载' }));
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  }
});

it('drops stale export notice and reload confirmation when the failure set changes', async () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:rescue-snapshot');
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  render(<PersistenceFailureBanner />);
  act(() => reportPersistenceFailure({ key: 'fatal:first', operation: 'write', message: '第一次失败' }));
  fireEvent.click(screen.getByRole('button', { name: '导出救援文件' }));
  fireEvent.click(screen.getByRole('button', { name: '重新装载' }));
  expect(screen.getByRole('status').textContent).toContain('已发起导出');
  expect(screen.getByText(/重新装载会丢弃尚未落盘的编辑/)).toBeTruthy();
  // 横幅常驻挂载:新失败到来时,上一次的导出提示与开着的重载确认都不得带过来。
  act(() => reportPersistenceFailure({ key: 'fatal:second', operation: 'write', message: '第二次失败' }));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  await waitFor(() => expect(screen.queryByText(/重新装载会丢弃尚未落盘的编辑/)).toBeNull());
});
