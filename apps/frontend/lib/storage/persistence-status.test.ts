import { expect, it, vi } from 'vitest';
import { getPersistenceFailures, persistenceFailureReason, persistWithStatus } from './persistence-status';

// 1231:读失败的原因——底层错误的原话,压成一行,至多 240 字符。
it('persistenceFailureReason: the error message on one line, at most 240 characters', () => {
  expect(persistenceFailureReason(new Error('Read requires canonical\npath segments,   without alias'))).toBe('Read requires canonical path segments, without alias');
  expect(persistenceFailureReason('thrown as plain text')).toBe('thrown as plain text');
  const long = persistenceFailureReason(new Error('x'.repeat(500)));
  expect(long).toHaveLength(240);
  expect(long.endsWith('…')).toBe(true);
  expect(persistenceFailureReason(new Error(''))).toBe('Error');
});

/** 孤立代理符:高代理符后面不是低代理符,或低代理符前面不是高代理符。 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// 0102 R7:全函数。indexed-db-storage 在「记入读失败表」之前调它:它一抛,这个键就不会被标成读不到、之后的写不再被拦。
it('persistenceFailureReason: never throws, whatever it is given', () => {
  const throwingToString = { toString() { throw new Error('no text for you'); } };
  const throwingProxy = new Proxy({}, { get: () => { throw new Error('no properties'); } });
  const numeric = Object.assign(new Error('x'), { message: 123 });
  const cases: Array<[unknown, string]> = [
    [Object.create(null), '原因未记录'],
    [throwingToString, '原因未记录'],
    [throwingProxy, '原因未记录'],
    [numeric, '123'],
    [[], '原因未记录'],
    [null, '原因未记录'],
    [undefined, '原因未记录'],
    // R10:空白 message 不是原因,回名字;抛出空数组取不到原因,回占位,横幅上不出现「（原因：）」。
    [new Error('   \n '), 'Error'],
    [new TypeError('  '), 'TypeError'],
    ['x'.repeat(238) + '😀', 'x'.repeat(238) + '😀'],
  ];
  for (const [error, expected] of cases) expect(persistenceFailureReason(error)).toBe(expected);
});

// 0102 R7:切口落在增补平面字符(emoji、CJK 扩展 B)的两个码元中间时退一位,不留孤立代理符。
it('persistenceFailureReason: backs off one code unit when the cut would split a supplementary character', () => {
  for (const character of ['😀', '\u{20000}']) {
    const split = persistenceFailureReason(`${'x'.repeat(238)}${character}y`);
    expect(split).toBe(`${'x'.repeat(238)}…`);
    expect(split).toHaveLength(239);
    expect(split).not.toMatch(LONE_SURROGATE);
    // 切口正好落在字符前面:整个字符让给省略号,不必退。
    const whole = persistenceFailureReason(`${'x'.repeat(239)}${character}y`);
    expect(whole).toBe(`${'x'.repeat(239)}…`);
    expect(whole).not.toMatch(LONE_SURROGATE);
  }
});

it('retains failures until a confirmed retry and never retries an older edit over a new save', async () => {
  const action = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined);
  await expect(persistWithStatus('status-retry', action)).rejects.toThrow('disk full');
  const retry = getPersistenceFailures().find(f => f.key === 'status-retry')!.retry!;
  await retry();
  expect(action).toHaveBeenCalledTimes(2);
  expect(getPersistenceFailures().some(f => f.key === 'status-retry')).toBe(false);
  const stale = vi.fn(async () => { throw new Error('old'); });
  await expect(persistWithStatus('status-stale', stale)).rejects.toThrow();
  const staleRetry = getPersistenceFailures().find(f => f.key === 'status-stale')!.retry!;
  const newer = vi.fn(async () => undefined);
  await persistWithStatus('status-stale', newer);
  await staleRetry();
  expect(stale).toHaveBeenCalledTimes(1);
  expect(newer).toHaveBeenCalledOnce();
});

it('serializes pending mutations and permits saves after a failed predecessor', async () => {
  let release!: () => void;
  const first = persistWithStatus('status-order', async () => { await new Promise<void>(r => { release = r; }); throw new Error('first'); });
  await Promise.resolve();
  const secondAction = vi.fn(async () => undefined);
  const second = persistWithStatus('status-order', secondAction);
  expect(secondAction).not.toHaveBeenCalled();
  release();
  await expect(first).rejects.toThrow('first');
  await second;
  expect(secondAction).toHaveBeenCalledOnce();
  expect(getPersistenceFailures().some(f => f.key === 'status-order')).toBe(false);
});
