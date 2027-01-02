/** Volatile failure state. Never persisted alongside the user's data. */
export type PersistenceFailure = {
  key: string;
  operation: 'read' | 'write';
  message: string;
  retry?: () => Promise<void>;
  /** P3 确认行用:P1 只加类型,不加行为。 */
  confirmMessage?: string;
  confirmRetry?: () => Promise<void>;
};
const listeners = new Set<() => void>();
let failures: readonly PersistenceFailure[] = [];
const tails = new Map<string, Promise<void>>();
const revisions = new Map<string, object>();
export const getPersistenceFailures = () => failures;
export function subscribePersistenceFailures(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish(next: readonly PersistenceFailure[]) {
  failures = next;
  for (const listener of listeners) listener();
}
export function clearPersistenceFailure(key: string) {
  if (failures.some((failure) => failure.key === key)) publish(failures.filter((failure) => failure.key !== key));
}
export function reportPersistenceFailure(failure: PersistenceFailure) {
  publish([...failures.filter((item) => item.key !== failure.key), failure]);
}
/** 取不到原因时的占位:横幅的建议句让人「按上面各条写的原因排除」,原因不能是空的。 */
const UNKNOWN_REASON = '原因未记录';
const REASON_MAX_LENGTH = 240;

/** 任何输入都不抛:读得出就压成一行(空白并成一个空格、首尾去掉),读不出回空串。 */
function oneLine(read: () => unknown): string {
  try {
    const value = read();
    return value === undefined || value === null ? '' : String(value).replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

/**
 * 读失败的原因(1231):底层错误的原话,压成一行、至多 240 字符,好让横幅一行里写得下。
 * 横幅此前把读失败一律当成磁盘访问问题来建议;真因是路径带别名这类配置问题时,那句把人引向错方向。
 * 全函数(0102):indexed-db-storage 在「记入读失败表」之前调它,它一抛,这个键就不会被标成读不到、之后的写不再被拦。
 * 所以 message 不是字符串、没有 toString、toString 会抛,都只算取不到原因——先取 message,再取名字(Error 的空白 message 回「Error」),
 * 再 String(error);都取不到用固定占位。切口落在增补平面字符(emoji、CJK 扩展 B)的两个码元中间时退一位,不留孤立代理符。
 */
export function persistenceFailureReason(error: unknown): string {
  const text = oneLine(() => (error as { message?: unknown } | null | undefined)?.message)
    || oneLine(() => (error as { name?: unknown } | null | undefined)?.name)
    || oneLine(() => error)
    || UNKNOWN_REASON;
  if (text.length <= REASON_MAX_LENGTH) return text;
  // 要丢掉的头一个码元是低代理符,它的高代理符在保留的末尾:退一位,整个字符一起让给省略号。
  const first = text.charCodeAt(REASON_MAX_LENGTH - 1);
  const cut = first >= 0xdc00 && first <= 0xdfff ? REASON_MAX_LENGTH - 2 : REASON_MAX_LENGTH - 1;
  return `${text.slice(0, cut)}…`;
}
/** Serialize each logical save; a retry may never overwrite a newer edit. */
export function persistWithStatus(key: string, action: () => Promise<void>): Promise<void> {
  const revision = {};
  revisions.set(key, revision);
  const run = (tails.get(key) ?? Promise.resolve()).then(async () => {
    try {
      await action();
      if (revisions.get(key) === revision) clearPersistenceFailure(key);
    } catch (error) {
      if (revisions.get(key) === revision) {
        reportPersistenceFailure({
          key, operation: 'write', message: error instanceof Error ? error.message : String(error),
          retry: async () => {
            if (revisions.get(key) === revision) await persistWithStatus(key, action);
          },
        });
      }
      throw error;
    }
  });
  const tail = run.then(() => undefined, () => undefined);
  tails.set(key, tail);
  void tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
  return run;
}
