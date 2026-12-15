import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { getPersistenceFailures, subscribePersistenceFailures } from '@/lib/storage/persistence-status';

export function PersistenceFailureBanner() {
  const failures = useSyncExternalStore(subscribePersistenceFailures, getPersistenceFailures);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (failures.length === 0) return null;
  const retryable = failures.filter(failure => failure.retry || failure.confirmRetry);
  const writeFailures = failures.filter(failure => failure.operation === 'write');
  const needsConfirmation = retryable.find(failure => failure.confirmMessage);
  const fatalWrite = writeFailures.some(failure => !failure.retry && !failure.confirmRetry);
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
        {failures.map(failure => <p key={failure.key} className="truncate text-xs text-muted-foreground">{failure.message}</p>)}
        {confirming && needsConfirmation && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">{needsConfirmation.confirmMessage}</p>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void retry()}>{busy ? '保存中…' : '覆盖并保存'}</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>取消</Button>
          </div>
        )}
        {failures.some(failure => failure.operation === 'read') && <p className="text-xs text-muted-foreground">无法读取的原数据已受保护；恢复磁盘访问后重新打开应用以加载。</p>}
      </div>
      {retryable.length > 0 && !confirming && <Button variant="outline" size="sm" disabled={busy} onClick={() => void retry()}>{busy ? '重试中…' : '重试保存'}</Button>}
    </div>
  );
}
