import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BrowserWindow } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasRssRendererFailure } from "./canvas-rss-renderer-receipts";

type SessionModule = typeof import("./canvas-rss-session");
type Binding = NonNullable<ReturnType<SessionModule["bindCanvasRssSession"]>>;
type NavigationDetails = { isMainFrame?: boolean; isSameDocument?: boolean };
type ReceiptRecord = { event: string; [key: string]: unknown };

const mocks = vi.hoisted(() => ({
  targets: new Map<string, object>(),
  execFileSync: vi.fn(),
  failWrites: false,
}));

vi.mock("electron", () => ({
  webContents: { fromDevToolsTargetId: (targetId: string) => mocks.targets.get(targetId) },
}));

vi.mock("node:child_process", () => ({ execFileSync: mocks.execFileSync }));

// 默认原样透传,只在 failWrites 置真时让写与落盘失败(验证「回执写失败即会话无效」)。
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const failable = <T>(real: T): T => ((...args: unknown[]) => {
    if (mocks.failWrites) throw Object.assign(new Error("EACCES: permission denied, write"), { code: "EACCES" });
    return (real as (...inner: unknown[]) => unknown)(...args);
  }) as T;
  return { ...actual, writeSync: failable(actual.writeSync), fsyncSync: failable(actual.fsyncSync) };
});

class FakeContents extends EventEmitter {
  hostWebContents: FakeContents | null = null;
  destroyed = false;
  crashed = false;
  loading = false;

  constructor(
    public readonly id: number,
    public readonly pid: number,
    private readonly type: "window" | "webview",
    public readonly targetId: string,
  ) {
    super();
  }

  getType() { return this.type; }
  // Electron 里客体销毁后,除了 isDestroyed 这类查询,其余方法多半抛「Object has been destroyed」;假体照此。
  private assertAlive() {
    if (this.destroyed) throw new Error("Object has been destroyed");
  }
  getOSProcessId() { this.assertAlive(); return this.pid; }
  isDestroyed() { return this.destroyed; }
  isCrashed() { this.assertAlive(); return this.crashed; }
  isLoadingMainFrame() { this.assertAlive(); return this.loading; }
  getOrCreateDevToolsTargetId() { this.assertAlive(); return this.targetId; }
}

let session: SessionModule;
let sessionDir: string;
let host: FakeContents;
let appWindow: BrowserWindow;
let births: Map<number, [number, number]>;
const tempDirs: string[] = [];

// 测量会话只认 macOS(源码里 bindCanvasRssSession 的平台闸)。质量门跑在 Linux 上,这个文件
// 整体按 macOS 跑:每个用例开始前把平台改写成 darwin、结束后还原,否则所有要绑定的用例在
// CI 上必红(1222 实录 31 条)。「非 macOS 拒绝」那条用例自己再改写成 win32,照样成立。
const realPlatform = Object.getOwnPropertyDescriptor(process, "platform")!;

const commandsPath = () => path.join(sessionDir, "commands.jsonl");
const eventsPath = () => path.join(sessionDir, "renderer-events.jsonl");

function listenerSnapshot(contents: FakeContents): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const name of contents.eventNames()) counts[String(name)] = contents.listenerCount(name);
  return counts;
}

function makeContents(id: number, pid: number, type: "window" | "webview", targetId: string): FakeContents {
  const contents = new FakeContents(id, pid, type, targetId);
  mocks.targets.set(targetId, contents);
  return contents;
}

function attach(contents: FakeContents): void {
  contents.hostWebContents = host;
  host.emit("did-attach-webview", {}, contents);
}

function loaded(contents: FakeContents): void {
  contents.emit("did-finish-load");
  contents.emit("did-stop-loading");
}

function destroy(contents: FakeContents): void {
  mocks.targets.delete(contents.targetId);
  contents.destroyed = true;
  contents.emit("destroyed");
}

function navigate(contents: FakeContents, details: NavigationDetails = {}): void {
  contents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false, ...details });
}

function command(entry: Record<string, unknown>): void {
  fs.appendFileSync(commandsPath(), `${JSON.stringify(entry)}\n`);
}

function rawCommand(line: string): void {
  fs.appendFileSync(commandsPath(), `${line}\n`);
}

function records(event?: string): ReceiptRecord[] {
  if (!fs.existsSync(eventsPath())) return [];
  const parsed = fs.readFileSync(eventsPath(), "utf8").split("\n").filter(Boolean)
    .map((line) => JSON.parse(line) as ReceiptRecord);
  return event ? parsed.filter((record) => record.event === event) : parsed;
}

function advance(ms: number): void {
  vi.advanceTimersByTime(ms);
}

function bind(): Binding {
  const binding = session.bindCanvasRssSession(appWindow);
  if (!binding) throw new Error("expected the measurement session to bind");
  return binding;
}

/** 绑定、附着第一代客体并让它装载完成;不写任何命令。 */
function attachedGuest(): FakeContents {
  bind();
  const guest = makeContents(11, 402, "webview", "guest-1");
  attach(guest);
  loaded(guest);
  return guest;
}

/** 第一代取样走通,返回这一代客体。 */
function sampledGuest(): FakeContents {
  const guest = attachedGuest();
  command({ seq: 1, op: "sample", round: "r0" });
  advance(6000);
  expect(records("sample-ok")).toHaveLength(1);
  return guest;
}

const probeCount = () => mocks.execFileSync.mock.calls.length;
/** 每次出生身份探测各是为哪个进程号做的(探测脚本最后一个参数就是进程号)。 */
const probedPids = () => mocks.execFileSync.mock.calls.map((call) => Number(call[1].at(-1)));

beforeEach(async () => {
  Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date", "performance"] });
  vi.resetModules();
  mocks.targets.clear();
  mocks.execFileSync.mockReset();
  mocks.failWrites = false;
  births = new Map([[401, [1700000000, 123456]], [402, [1700000001, 234567]], [403, [1700000002, 345678]]]);
  mocks.execFileSync.mockImplementation((_file: string, args: readonly string[]) => {
    const pid = Number(args.at(-1));
    const birth = births.get(pid);
    return JSON.stringify(birth ? [[pid, 1, birth[0], birth[1]]] : []);
  });
  sessionDir = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-canvas-rss-session-"));
  tempDirs.push(sessionDir);
  session = await import("./canvas-rss-session");
  vi.stubEnv(session.CANVAS_RSS_SESSION_ENV_VAR, sessionDir);
  host = makeContents(10, 401, "window", "host-A");
  appWindow = { webContents: host } as unknown as BrowserWindow;
});

afterEach(() => {
  vi.doUnmock("./canvas-rss-renderer-receipts");
  vi.unstubAllEnvs();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (tempDirs.length) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  Object.defineProperty(process, "platform", realPlatform);
});

describe("canvas RSS session binding outside a measurement session", () => {
  it("returns null and installs nothing when the session variable is absent", () => {
    vi.unstubAllEnvs();
    delete process.env[session.CANVAS_RSS_SESSION_ENV_VAR];

    expect(session.bindCanvasRssSession(appWindow)).toBeNull();
    expect(listenerSnapshot(host)).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
    expect(fs.existsSync(eventsPath())).toBe(false);
    expect(fs.existsSync(commandsPath())).toBe(false);
    expect(mocks.execFileSync).not.toHaveBeenCalled();
  });

  it("treats an empty session variable as absent", () => {
    vi.stubEnv(session.CANVAS_RSS_SESSION_ENV_VAR, "");

    expect(session.bindCanvasRssSession(appWindow)).toBeNull();
    expect(listenerSnapshot(host)).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes nothing when no session was ever bound", () => {
    expect(() => session.closeCanvasRssSession("before-quit")).not.toThrow();
    expect(listenerSnapshot(host)).toEqual({});
  });
});

describe("canvas RSS session binding inside a measurement session", () => {
  it("observes the window's webContents and records guest-attached with the observer's stamp", () => {
    bind();

    // 回执件登记的三个生命周期监听,加上绑定件自己的附着、导航与销毁监听。
    expect(host.listenerCount("render-process-gone")).toBe(1);
    expect(host.listenerCount("did-attach-webview")).toBe(2);
    expect(host.listenerCount("did-start-navigation")).toBe(2);
    expect(host.listenerCount("destroyed")).toBe(2);

    attach(makeContents(11, 402, "webview", "guest-1"));
    expect(records("guest-attached")).toEqual([expect.objectContaining({
      event: "guest-attached",
      round: "r0",
      guest: { contentsId: 11, pid: 402 },
      receipt: expect.objectContaining({ contentsId: 11, sessionId: expect.any(String) }),
      atWallMs: expect.any(Number),
    })]);
  });

  it("samples exactly once after a sample command once every stillness condition holds", () => {
    attachedGuest();
    command({ seq: 1, op: "sample", round: "r0" });

    advance(5000);
    expect(records("sample-ok")).toEqual([]);

    advance(1000);
    const [ok] = records("sample-ok");
    expect(ok).toMatchObject({
      event: "sample-ok",
      round: "r0",
      cmdSeq: 1,
      atWallMs: expect.any(Number),
      receipt: {
        host: { pid: 401, contentsId: 10, targetId: "host-A", birthIdentity: "1700000000:123456" },
        guest: { pid: 402, contentsId: 11, targetId: "guest-1", birthIdentity: "1700000001:234567" },
      },
    });

    advance(30000);
    expect(records("sample-ok")).toHaveLength(1);
    // 一次 sample 里宿主与客体各读两遍出生身份(回执件把取样时刻夹在中间)。
    expect(probeCount()).toBe(4);
    expect(mocks.execFileSync).toHaveBeenCalledWith("/usr/bin/python3", ["-I", "-B", "-c", expect.any(String), "402"],
      expect.objectContaining({ encoding: "utf8", timeout: 1000, env: { PATH: "/usr/bin:/bin:/usr/sbin", LC_ALL: "C" } }));

    // 没有武装进行时,对已取样的这一代再发 sample 属重复命令:拒掉,不再取样。
    command({ seq: 2, op: "sample", round: "r0" });
    advance(1000);
    expect(records("command-refused")).toMatchObject([{ seq: 2, op: "sample", reason: "already-sampled" }]);
    expect(records("sample-ok")).toHaveLength(1);
    expect(probeCount()).toBe(4);
  });

  it("never samples without a sample command even when everything is still", () => {
    attachedGuest();
    advance(30000);
    expect(probeCount()).toBe(0);
    expect(records().map((record) => record.event)).toEqual(["guest-attached"]);
  });

  it("does not sample while the guest's main frame is still loading", () => {
    const guest = attachedGuest();
    guest.loading = true;
    command({ seq: 1, op: "sample", round: "r0" });
    advance(6000);
    expect(records("sample-ok")).toEqual([]);
    expect(probeCount()).toBe(0);

    guest.loading = false;
    advance(600);
    expect(records("sample-ok")).toHaveLength(1);
    expect(probeCount()).toBe(4);
  });

  it("does not sample while a target id does not resolve back to the same webContents", () => {
    const guest = attachedGuest();
    command({ seq: 1, op: "sample", round: "r0" });
    mocks.targets.delete("guest-1");
    advance(6000);
    expect(records("sample-ok")).toEqual([]);
    expect(probeCount()).toBe(0);

    mocks.targets.set("guest-1", guest);
    advance(600);
    expect(records("sample-ok")).toHaveLength(1);
  });

  it("does not sample a remounted generation before the observer records the old guest's destruction", async () => {
    // 用假的回执观察器把「旧客体销毁尚未记下」这一态单独摆出来:真回执件下新客体此时根本附不上。
    const stamp: { sessionId: string; sequence: number; monotonicMs: number } =
      Object.freeze({ sessionId: "session-A", sequence: 1, monotonicMs: 0 });
    const pendingRemount = {
      started: stamp, deadlineMs: 1e9, oldGuestTargetId: "guest-1", oldGuestContentsId: 11,
      oldGuestDestroyed: null as typeof stamp | null, completed: null,
    };
    const evidence: {
      guestAttached: typeof stamp;
      failure: CanvasRssRendererFailure | null;
      cleanupFailed: boolean;
      remount?: typeof pendingRemount;
    } = { guestAttached: stamp, failure: null, cleanupFailed: false };
    const observer = {
      sample: vi.fn(() => ({ ok: true as const, receipt: stamp })),
      beginRemount: vi.fn(() => {
        evidence.remount = pendingRemount;
        return { ok: true as const, started: stamp };
      }),
      evidence: () => evidence,
      invalidate: vi.fn(),
      dispose: vi.fn(),
    };
    vi.resetModules();
    vi.doMock("./canvas-rss-renderer-receipts", () => ({ createCanvasRssRendererReceipts: () => observer }));
    session = await import("./canvas-rss-session");

    const first = makeContents(11, 402, "webview", "guest-1");
    bind();
    attach(first);
    loaded(first);
    command({ seq: 1, op: "sample", round: "r0" });
    advance(6000);
    expect(observer.sample).toHaveBeenCalledTimes(1);

    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);
    expect(records("remount-armed")).toHaveLength(1);

    const second = makeContents(12, 403, "webview", "guest-2");
    attach(second);
    loaded(second);
    command({ seq: 3, op: "sample", round: "r1" });
    advance(30000);
    expect(observer.sample).toHaveBeenCalledTimes(1);
    expect(records("sample-ok")).toHaveLength(1);

    pendingRemount.oldGuestDestroyed = Object.freeze({ ...stamp, sequence: 9 });
    advance(5500);
    expect(observer.sample).toHaveBeenCalledTimes(2);
    expect(records("sample-ok")).toHaveLength(2);
  });

  const mainFrameNavigations: Array<[string, (hostContents: FakeContents, guest: FakeContents) => void]> = [
    ["guest, same-document", (_hostContents, guest) => navigate(guest, { isSameDocument: true })],
    ["guest, cross-document", (_hostContents, guest) => navigate(guest, { isSameDocument: false })],
    ["host", (hostContents) => navigate(hostContents)],
  ];

  it.each(mainFrameNavigations)("does not sample within five seconds of a main-frame navigation on the %s", (_label, fire) => {
    const guest = attachedGuest();
    command({ seq: 1, op: "sample", round: "r0" });
    advance(2000);
    fire(host, guest);
    advance(4500);
    expect(records("sample-ok")).toEqual([]);

    advance(1500);
    expect(records("sample-ok")).toHaveLength(1);
    expect(probeCount()).toBe(4);
  });

  it.each(mainFrameNavigations)("records every main-frame navigation on the %s", (label, fire) => {
    const guest = attachedGuest();
    fire(host, guest);
    expect(records("navigation")).toMatchObject([{
      event: "navigation", atWallMs: expect.any(Number), round: "r0",
      role: label.startsWith("host") ? "host" : "guest",
      isSameDocument: label.includes("same-document"),
    }]);
  });

  it("ignores sub-frame navigations for both stillness and the record", () => {
    const guest = attachedGuest();
    command({ seq: 1, op: "sample", round: "r0" });
    advance(2000);
    guest.emit("did-start-navigation", { isMainFrame: false, isSameDocument: true });
    advance(4000);

    expect(records("sample-ok")).toHaveLength(1);
    expect(records("navigation")).toEqual([]);
  });

  it("does not sample within five seconds of the guest's did-stop-loading", () => {
    bind();
    const guest = makeContents(11, 402, "webview", "guest-1");
    attach(guest);
    command({ seq: 1, op: "sample", round: "r0" });
    advance(3000);
    loaded(guest);
    advance(4900);
    expect(records("sample-ok")).toEqual([]);

    advance(600);
    expect(records("sample-ok")).toHaveLength(1);
  });

  it("gives up on a first generation that never settles, 120 seconds after the sample command", () => {
    bind();
    const guest = makeContents(11, 402, "webview", "guest-1");
    attach(guest);
    guest.emit("did-finish-load");
    command({ seq: 1, op: "sample", round: "r0" });

    advance(119000);
    expect(records("sample-timeout")).toEqual([]);
    advance(2000);
    expect(records("sample-timeout")).toMatchObject([{ cmdSeq: 1, round: "r0", unmet: expect.arrayContaining(["guest-not-loaded"]) }]);
    expect(probeCount()).toBe(0);

    loaded(guest);
    advance(10000);
    expect(records("sample-ok")).toEqual([]);
  });

  it("gives up at the arm deadline with sample-timeout when navigation never settles", () => {
    const first = sampledGuest();
    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 20000 });
    advance(250);
    const [armed] = records("remount-armed");
    const remaining = () => Number(armed.deadlineWallMs) - Date.now();

    destroy(first);
    const second = makeContents(12, 403, "webview", "guest-2");
    attach(second);
    loaded(second);
    command({ seq: 3, op: "sample", round: "r1" });

    while (remaining() > 3000) {
      advance(3000);
      navigate(second, { isSameDocument: true });
    }
    advance(remaining() + 1000);

    expect(records("sample-ok")).toHaveLength(1);
    expect(records("sample-timeout")).toMatchObject([{ cmdSeq: 3, round: "r1" }]);
    // 武装期间回执件会为每次导航核对宿主身份(只探测宿主 401);取样才会去探测新代客体 403。
    expect(probedPids()).not.toContain(403);
    expect(records("session-invalid")).toEqual([]);
  });
});

describe("canvas RSS session remount handshake", () => {
  it("refuses begin-remount with not-pinned before a successful sample, without killing the session", () => {
    attachedGuest();
    command({ seq: 1, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);

    expect(records("remount-refused")).toMatchObject([{ cmdSeq: 1, reason: "not-pinned", round: "r1" }]);
    expect(records("remount-armed")).toEqual([]);
    expect(records("session-invalid")).toEqual([]);
    expect(probeCount()).toBe(0);

    command({ seq: 2, op: "sample", round: "r1" });
    advance(6000);
    expect(records("sample-ok")).toHaveLength(1);
  });

  it("writes deadlineWallMs as a whole number of milliseconds even when the clock readings carry fractions", () => {
    sampledGuest();
    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 240000 });
    // 真机上 performance.now() 是亚毫秒浮点,武装这段同步代码的两次读数之间必经过时间(中间还有出生身份探测)。
    // 假时钟只按整数毫秒走,照不出这个形状;这里让每次读数都比上一次多十分之一毫秒来复现它
    // (两次读数之间回执件还会读三四次,步长取十分之一毫秒才不会凑成整数)。
    const fakeNow = performance.now.bind(performance);
    let readings = 0;
    const fractional = vi.spyOn(performance, "now").mockImplementation(() => fakeNow() + readings++ * 0.1);
    advance(250);
    fractional.mockRestore();

    const [armed] = records("remount-armed");
    expect(armed).toMatchObject({ cmdSeq: 2, round: "r1" });
    // 监督器(rss-live-engine.mjs)与 sidecar(canvas_rss_session.py)只认整数毫秒:带小数时真机每一轮重挂
    // 都会在 begin-remount 之后作废,term-once 发不出去(1222 三进程回执协议对拍查出)
    expect(Number.isSafeInteger(Number(armed.deadlineWallMs))).toBe(true);
    expect(Number(armed.deadlineWallMs)).toBeGreaterThanOrEqual(Date.now() + 239000);
    expect(Number(armed.deadlineWallMs)).toBeLessThanOrEqual(Date.now() + 240000);
  });

  it("writes remount-armed with the wall-clock deadline, then old-guest-destroyed before the new guest-attached", () => {
    const first = sampledGuest();
    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);

    const [armed] = records("remount-armed");
    expect(armed).toMatchObject({ cmdSeq: 2, round: "r1", atWallMs: expect.any(Number) });
    expect(Number(armed.deadlineWallMs)).toBeGreaterThanOrEqual(Date.now() + 239000);
    expect(Number(armed.deadlineWallMs)).toBeLessThanOrEqual(Date.now() + 240000);

    destroy(first);
    expect(records("old-guest-destroyed")).toMatchObject([{ contentsId: 11, round: "r1" }]);

    births.set(403, [1700000002, 345678]);
    const second = makeContents(12, 403, "webview", "guest-2");
    attach(second);
    loaded(second);
    command({ seq: 3, op: "sample", round: "r1" });
    advance(6000);

    // 旧客体销毁的回执必须早于新客体附着的回执(计划 5.1 第 6 步)。
    expect(records().map((record) => record.event)).toEqual([
      "guest-attached", "sample-ok", "remount-armed", "old-guest-destroyed", "guest-attached", "sample-ok",
    ]);
    expect(records("guest-attached").at(-1)).toMatchObject({ round: "r1", guest: { contentsId: 12, pid: 403 } });
    expect(records("sample-ok")).toMatchObject([
      { round: "r0", receipt: { guest: { contentsId: 11 } } },
      { round: "r1", cmdSeq: 3, receipt: { host: { contentsId: 10 }, guest: { contentsId: 12, birthIdentity: "1700000002:345678" } } },
    ]);
    expect(records("session-invalid")).toEqual([]);
  });

  it("keeps waiting, without touching the destroyed old guest, until the remounted guest attaches", () => {
    const first = sampledGuest();
    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);
    destroy(first);
    // 旧客体已销毁、新客体还没附着,这时 sample 命令已在等:每拍都会评估就绪条件。
    command({ seq: 3, op: "sample", round: "r1" });
    advance(10000);
    expect(records("closed")).toEqual([]);
    expect(records("session-invalid")).toEqual([]);
    expect(records("sample-timeout")).toEqual([]);
    expect(records("sample-ok")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);

    births.set(403, [1700000002, 345678]);
    const second = makeContents(12, 403, "webview", "guest-2");
    attach(second);
    loaded(second);
    advance(6000);
    expect(records("sample-ok")).toHaveLength(2);
    expect(listenerSnapshot(first)).toEqual({});
  });

  it("refuses a second begin-remount while the previous arm is still in progress, without killing the session", () => {
    const first = sampledGuest();
    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);
    const probesBefore = probeCount();

    command({ seq: 3, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);

    expect(records("remount-refused")).toMatchObject([{ cmdSeq: 3, reason: "remount-in-progress" }]);
    expect(probeCount()).toBe(probesBefore);
    expect(records("session-invalid")).toEqual([]);

    destroy(first);
    const second = makeContents(12, 403, "webview", "guest-2");
    attach(second);
    loaded(second);
    command({ seq: 4, op: "sample", round: "r1" });
    advance(6000);
    expect(records("sample-ok")).toHaveLength(2);
  });

  it("refuses begin-remount after three remounts, without killing the session", () => {
    let current = sampledGuest();
    let seq = 2;
    for (const [index, [id, pid]] of [[12, 403], [13, 404], [14, 405]].entries()) {
      const round = `r${index + 1}`;
      births.set(pid, [1700000000 + id, 654321]);
      command({ seq, op: "begin-remount", round, windowMs: 240000 });
      seq += 1;
      advance(250);
      destroy(current);
      current = makeContents(id, pid, "webview", `guest-${id}`);
      attach(current);
      loaded(current);
      command({ seq, op: "sample", round });
      seq += 1;
      advance(6000);
    }
    expect(records("remount-armed")).toHaveLength(3);
    expect(records("sample-ok")).toHaveLength(4);
    const probesBefore = probeCount();

    command({ seq, op: "begin-remount", round: "r4", windowMs: 240000 });
    advance(250);

    expect(records("remount-refused")).toMatchObject([{ cmdSeq: seq, reason: "remount-limit" }]);
    expect(probeCount()).toBe(probesBefore);
    expect(records("session-invalid")).toEqual([]);
    expect(records("remount-armed")).toHaveLength(3);
  });

  it("writes session-invalid, and no remount-armed, when beginRemount itself fails", () => {
    sampledGuest();
    births.clear();
    const probesBefore = probeCount();

    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);

    expect(records("remount-armed")).toEqual([]);
    expect(records("session-invalid")).toMatchObject([{ reason: "birth-unavailable" }]);
    // beginRemount 确实被调过(第一次探测宿主出生身份就落空),之后不再探测。
    expect(probeCount()).toBeGreaterThan(probesBefore);
    const probesAfterFailure = probeCount();
    command({ seq: 3, op: "sample", round: "r1" });
    advance(6000);
    expect(records("sample-ok")).toHaveLength(1);
    expect(records("command-refused")).toMatchObject([{ seq: 3, op: "sample", reason: "session-invalid" }]);
    expect(probeCount()).toBe(probesAfterFailure);
  });

  it("writes session-invalid when the guest is replaced without an arm", () => {
    bind();
    attach(makeContents(11, 402, "webview", "guest-1"));
    attach(makeContents(12, 403, "webview", "guest-2"));

    expect(records().map((record) => record.event)).toEqual(["guest-attached", "session-invalid", "guest-attached"]);
    expect(records("session-invalid")).toMatchObject([{ reason: "unexpected-attachment" }]);
    expect(records("guest-attached")[1]).toMatchObject({ guest: { contentsId: 12 }, receipt: null });

    command({ seq: 1, op: "sample", round: "r0" });
    advance(6000);
    expect(records("sample-ok")).toEqual([]);
    expect(probeCount()).toBe(0);
  });

  it("writes sample-failed and session-invalid when the birth probe answers for another pid", () => {
    attachedGuest();
    mocks.execFileSync.mockImplementation(() => JSON.stringify([[999, 1, 1700000000, 1]]));
    command({ seq: 1, op: "sample", round: "r0" });
    advance(6000);

    expect(records("sample-ok")).toEqual([]);
    expect(records("sample-failed")).toMatchObject([{ cmdSeq: 1, round: "r0", reason: "birth-unavailable" }]);
    expect(records("session-invalid")).toMatchObject([{ reason: "birth-unavailable" }]);
    expect(probeCount()).toBeGreaterThan(0);
  });
});

describe("canvas RSS session mailbox", () => {
  it("honours only increasing seq lines and records refusals for bad lines without stopping", () => {
    attachedGuest();
    rawCommand("{ not json");
    rawCommand(JSON.stringify({ seq: 7 }));
    rawCommand(JSON.stringify({ seq: 8, op: "dance" }));
    rawCommand(JSON.stringify({ seq: 10, op: "sample", round: "r0" }));
    rawCommand(JSON.stringify({ seq: 4, op: "begin-remount", round: "r9", windowMs: 1 }));
    rawCommand(JSON.stringify({ seq: 10, op: "sample", round: "r0" }));
    rawCommand(JSON.stringify({ seq: 11, op: "term-once", round: "r1", beginSeq: 4 }));

    advance(6000);
    expect(records("sample-ok")).toHaveLength(1);
    expect(records("command-refused")).toMatchObject([
      { reason: "malformed" }, { seq: 7, reason: "malformed" }, { seq: 8, op: "dance", reason: "unknown-op" },
    ]);
    expect(records("remount-refused")).toEqual([]);
    expect(records("remount-armed")).toEqual([]);
  });

  it("labels first-generation records r0 and follows the round of begin-remount afterwards", () => {
    const first = sampledGuest();
    expect(records().every((record) => record.round === "r0")).toBe(true);

    command({ seq: 2, op: "begin-remount", round: "r1", windowMs: 240000 });
    advance(250);
    destroy(first);
    expect(records("remount-armed")[0]).toMatchObject({ round: "r1" });
    expect(records("old-guest-destroyed")[0]).toMatchObject({ round: "r1" });
  });
});

describe("canvas RSS session close-out", () => {
  it("stops observing attachments after close('before-quit')", () => {
    const baseline = listenerSnapshot(host);
    const binding = bind();
    const first = makeContents(11, 402, "webview", "guest-1");
    attach(first);

    binding.close("before-quit");
    expect(records("closed")).toMatchObject([{ reason: "before-quit", round: "r0" }]);
    expect(vi.getTimerCount()).toBe(0);
    expect(listenerSnapshot(host)).toEqual(baseline);
    expect(listenerSnapshot(first)).toEqual({});

    attach(makeContents(12, 403, "webview", "guest-2"));
    navigate(host);
    expect(records("closed")).toHaveLength(1);
    expect(records("guest-attached")).toHaveLength(1);
    expect(records("navigation")).toEqual([]);

    binding.close("before-quit");
    session.closeCanvasRssSession("before-quit");
    expect(records("closed")).toHaveLength(1);
  });

  it("closes through stopAllLocalServices' entry point and writes the close receipt last", () => {
    bind();
    attach(makeContents(11, 402, "webview", "guest-1"));

    session.closeCanvasRssSession("before-quit");

    expect(records().at(-1)).toMatchObject({ event: "closed", reason: "before-quit" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("writes session-invalid and closed when the host is destroyed, and never binds a second window", () => {
    bind();
    attach(makeContents(11, 402, "webview", "guest-1"));

    mocks.targets.delete("host-A");
    host.destroyed = true;
    host.emit("destroyed");

    expect(records("session-invalid")).toMatchObject([{
      reason: "destroyed", failure: { reason: "destroyed", lifecycle: { role: "host", contentsId: 10 } },
    }]);
    expect(records("closed")).toMatchObject([{ reason: "host-destroyed" }]);
    expect(vi.getTimerCount()).toBe(0);

    const secondHost = makeContents(20, 501, "window", "host-B");
    expect(session.bindCanvasRssSession({ webContents: secondHost } as unknown as BrowserWindow)).toBeNull();
    expect(listenerSnapshot(secondHost)).toEqual({});
    expect(records("closed")).toHaveLength(1);
  });

  it("marks the session invalid when the receipt file cannot be written", () => {
    mocks.failWrites = true;
    const baseline = listenerSnapshot(host);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const binding = bind();
    const guest = makeContents(11, 402, "webview", "guest-1");
    attach(guest);

    expect(warn).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(listenerSnapshot(host)).toEqual(baseline);
    expect(listenerSnapshot(guest)).toEqual({});

    command({ seq: 1, op: "sample", round: "r0" });
    advance(6000);
    expect(probeCount()).toBe(0);
    expect(fs.readFileSync(eventsPath(), "utf8")).toBe("");
    expect(() => binding.close("before-quit")).not.toThrow();
  });

  it("refuses to start on a non-macOS platform and says so in the receipt", () => {
    const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "win32", configurable: true });
    try {
      expect(session.bindCanvasRssSession(appWindow)).toBeNull();
    } finally {
      Object.defineProperty(process, "platform", descriptor);
    }

    expect(listenerSnapshot(host)).toEqual({});
    expect(records("session-invalid")).toMatchObject([{ reason: "unsupported-platform", platform: "win32" }]);
  });

  it("returns null without installing anything when the session directory does not exist", () => {
    vi.stubEnv(session.CANVAS_RSS_SESSION_ENV_VAR, path.join(sessionDir, "missing"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(session.bindCanvasRssSession(appWindow)).toBeNull();
    expect(warn).toHaveBeenCalled();
    expect(listenerSnapshot(host)).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("main-window wiring", () => {
  const source = () => fs.readFileSync(new URL("../main/main-window.ts", import.meta.url), "utf8");

  it("binds the session inside createWindow after the keyboard passthrough and before the page loads", () => {
    const text = source();
    const bindAt = text.indexOf("bindCanvasRssSession(window)");
    const loadAt = Math.min(text.indexOf("win.loadURL("), text.indexOf("win.loadFile("));

    expect(bindAt).toBeGreaterThan(text.indexOf("installWebviewKeyboardPassthrough(window.webContents"));
    expect(bindAt).toBeLessThan(loadAt);
    expect(bindAt).toBeGreaterThan(text.indexOf("export function createWindow()"));
    expect(text).toContain("from '../runtime/canvas-rss-session'");
  });

  it("closes the session as the first statement of stopAllLocalServices", () => {
    const text = source();
    const head = "export async function stopAllLocalServices() {";
    const body = text.slice(text.indexOf(head) + head.length);
    const first = body.slice(0, body.indexOf("const { selfMediaIpc } = requireWindowRuntime()"));

    expect(first.replace(/\/\/[^\n]*/g, "").trim()).toBe("closeCanvasRssSession('before-quit')");
  });
});
