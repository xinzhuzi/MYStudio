import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { getPersistenceFailures, subscribePersistenceFailures } from '@/lib/storage/persistence-status';
import { serializeStudioRescueSnapshot } from '@/stores/studio/studio-store-rescue';
import { useProjectStore } from '@/stores/project/project-store';

/** B(1215):救援文件名带项目名(可辨识)与导出时刻;非法字符按文件名规则替换。 */
function rescueFilename(): string {
  const projectName = useProjectStore.getState().activeProject?.name?.trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 40);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `studio-workflow-rescue${projectName ? `-${projectName}` : ''}-${stamp}.json`;
}

/** B(1215):与 lib/script/export-service.ts 的 triggerDownload 同一写法(Blob + a.download)。
 * 注意落盘由主进程 will-download 的保存对话框决定(main.ts 取消即 item.cancel,不回传结果),
 * 渲染侧拿不到"已保存"回执——这里只发起导出,按钮/提示不得宣称已落盘。 */
function downloadTextFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function PersistenceFailureBanner() {
  const failures = useSyncExternalStore(subscribePersistenceFailures, getPersistenceFailures);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmingReload, setConfirmingReload] = useState(false);
  // B(1215):渲染侧只能"发起导出"(保存对话框在主进程),不能确认已落盘;提示措辞按此收窄。
  const [pendingExport, setPendingExport] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  // 失败集一变(含清空),旧提示与旧确认都不再属于当前局面:横幅常驻挂载,不清零会把
  // 上一次的「已发起导出」和开着的重载确认带到新失败上(可能让用户没导出就确认重载)。
  useEffect(() => {
    setPendingExport(null);
    setExportError(null);
    setConfirmingReload(false);
  }, [failures]);
  if (failures.length === 0) return null;
  const retryable = failures.filter(failure => failure.retry || failure.confirmRetry);
  const writeFailures = failures.filter(failure => failure.operation === 'write');
  const needsConfirmation = retryable.find(failure => failure.confirmMessage);
  const fatalWrite = writeFailures.some(failure => !failure.retry && !failure.confirmRetry);
  // B(1215):write 失败的通用出路——先发起一份与存盘同信封的救援文件,再重新装载。
  const exportRescue = () => {
    try {
      const filename = rescueFilename();
      downloadTextFile(serializeStudioRescueSnapshot(), filename);
      setPendingExport(filename);
      setExportError(null);
    } catch (error) {
      setPendingExport(null);
      setExportError(error instanceof Error ? error.message : String(error));
    }
  };
  const retry = async () => {
    if (needsConfirmation && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await Promise.allSettled(retryable.map(failure =>
        confirming && failure.confirmMessage ? failure.confirmRetry?.() : failure.retry?.()));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };
  return (
    <div role="alert" className="fixed bottom-4 left-4 right-4 z-50 flex items-center justify-between gap-4 rounded-lg border border-destructive/40 bg-[hsl(var(--panel-elevated))] p-4 shadow-none">
      <div className="min-w-0 text-sm">
        <p className="font-medium text-destructive">数据尚未保存到磁盘</p>
        {writeFailures.length > 0 && <p className="text-muted-foreground">{fatalWrite
          ? '这些编辑尚未落盘；重新装载或重启应用会丢失它们，请先记下要保留的内容。'
          : '当前编辑仍保留在本次会话中，请勿关闭应用。'}</p>}
        {fatalWrite && <p className="text-xs text-muted-foreground">若提示项目已锁定，重新装载不会解除锁定（锁定记在主进程内存里），只能退出并重启应用。</p>}
        {/* 0102 R6:每条失败记录全文折行显示(长路径在任意字符处折),不再单行截掉原因的尾巴;记录多时整块限高可滚动,不盖满窗口。 */}
        <div className="max-h-[40vh] overflow-y-auto">
          {failures.map(failure => <p key={failure.key} className="break-all text-xs text-muted-foreground">{failure.message}</p>)}
        </div>
        {confirming && needsConfirmation && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">{needsConfirmation.confirmMessage}</p>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void retry()}>{busy ? '保存中…' : '覆盖并保存'}</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>取消</Button>
          </div>
        )}
        {confirmingReload && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">重新装载会丢弃尚未落盘的编辑；请先导出救援文件，并在保存对话框中确认文件已保存到磁盘。</p>
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>确认重新装载</Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmingReload(false)}>取消重新装载</Button>
          </div>
        )}
        {pendingExport && <p role="status" className="text-xs text-muted-foreground">已发起导出：{pendingExport}（当前项目工作流快照）。保存对话框确认后才会落盘，请核对文件已保存。</p>}
        {exportError && <p className="text-xs text-destructive">救援文件导出失败：{exportError}</p>}
        {failures.some(failure => failure.operation === 'read') && <p className="text-xs text-muted-foreground">原数据读不到，已阻止覆盖以免冲掉原文件；按上面各条写的原因排除后，重新打开应用以加载。</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {retryable.length > 0 && !confirming && <Button variant="outline" size="sm" disabled={busy} onClick={() => void retry()}>{busy ? '重试中…' : '重试保存'}</Button>}
        {writeFailures.length > 0 && <Button variant="outline" size="sm" onClick={exportRescue}>导出救援文件</Button>}
        {writeFailures.length > 0 && !confirmingReload && <Button variant="ghost" size="sm" onClick={() => setConfirmingReload(true)}>重新装载</Button>}
      </div>
    </div>
  );
}
