/**
 * 画布重挂 RSS 专用测量会话(主进程侧;12-09 任务,1221 计划第 6 节、5.1 节第 3 与第 7 步)。
 *
 * 会话由唯一的环境变量 MYSTUDIO_CANVAS_RSS_SESSION_DIR=<会话目录绝对路径> 开启,只设在监督器
 * 拉起的诊断版应用进程上(与 sidecar 的 canvas_rss_session.py、引擎的 canvas_rss_seal_session.py
 * 读同一个变量)。变量缺席或为空串即常规模式:bindCanvasRssSession 返回空,不挂任何监听、不读
 * 不写任何文件、不起定时器。
 *
 * 会话里本件做四件事:
 *   1. 以窗口的 webContents 为宿主构造回执观察器(canvas-rss-renderer-receipts),必须在任何
 *      客体附着之前完成(createWindow 里加载页面之前)。生命周期判断全部归回执件;本件只另挂
 *      自己的监听,用来拿到客体、算静止、留证,不替回执件下结论。
 *   2. 每 250 毫秒读会话目录的 commands.jsonl(只认 seq 递增的行),执行两个属于主进程的命令:
 *        begin-remount {seq, round, windowMs}  先自查,不满足只写 remount-refused {cmdSeq, reason};
 *                                             满足才调 beginRemount(now + windowMs),成功写
 *                                             remount-armed {cmdSeq, round, deadlineWallMs},
 *                                             失败写 session-invalid
 *        sample {seq, round}                   静止条件连续两次成立后取样一次,写 sample-ok 或
 *                                             sample-failed;等到截止仍不成立写 sample-timeout
 *      term-once 是 sidecar 的命令,读到即略过;坏行与未知操作只写 command-refused,会话不退出。
 *   3. 回执追加写进 renderer-events.jsonl(每行一个 JSON 对象,写后立刻落盘),通用字段
 *      {event, atWallMs, pid, sessionId, round};每轮的 round 取自 begin-remount 命令,第一代记 r0。
 *   4. 收尾时关闭观察器(closeCanvasRssSession),此后新附着不再被观察。
 *
 * 取样的静止条件(全部成立、且相隔 250 毫秒的连续两次检查都成立,才调一次 sample):回执件没有
 * 失败;宿主与客体都未销毁、未崩溃、主框架不在装载、进程号大于零;两个目标号经
 * fromDevToolsTargetId 解析回来的正是这两个 webContents;客体已发过 did-finish-load 与
 * did-stop-loading;重挂代还要求回执件已记下旧客体销毁;距「客体 did-stop-loading、宿主或客体
 * 最近一次主框架 did-start-navigation(同文档的也算)、sample 命令到达」三者中最晚的一个已满 5 秒。
 * 不成立就继续等:重挂代等到武装截止,第一代等到命令之后 120 秒。此前只用不会失败的读取方法轮询。
 *
 * 事件名与要点:
 *   guest-attached {guest: {contentsId, pid}, receipt}   绑定件自己的附着监听;receipt 是回执件
 *       记下这次附着的时间戳,回执件没收下这个客体时为 null
 *   old-guest-destroyed {contentsId, receipt}            回执件记下旧客体销毁
 *   navigation {role, isSameDocument}                    主框架导航,同文档的也记;只用来算静止与留证
 *   remount-armed {cmdSeq, deadlineWallMs, started}      deadlineWallMs 是武装截止的墙钟毫秒
 *   remount-refused {cmdSeq, reason}                     reason 取 not-pinned、remount-in-progress、
 *       remount-limit、session-invalid 之一
 *   sample-ok {cmdSeq, receipt}                          receipt 是回执件的取样凭证:宿主与客体的
 *       进程号、出生身份、目标号与 webContents 编号
 *   sample-failed {cmdSeq, reason}、sample-timeout {cmdSeq, unmet}
 *   session-invalid {reason, failure}                    回执件失败(任何失败都是永久的)
 *   command-refused {seq, op, reason}、closed {reason}
 *
 * 回执件里任何一次失败都是永久的,所以下面三种情形本件不调 beginRemount(调了会话就死了),只写
 * remount-refused:上一次武装尚未完成(remount-in-progress)、已做满三次(remount-limit)、当前这
 * 一代客体还没有成功的取样(not-pinned)。一个进程里会话只开一次:观察结束后窗口即便重建也不
 * 再绑定,免得同一场会话里出现第二份观察。
 */
import { execFileSync } from "node:child_process";
import { closeSync, fsyncSync, openSync, readFileSync, writeSync } from "node:fs";
import path from "node:path";
import { webContents, type BrowserWindow, type WebContents } from "electron";
import {
  createCanvasRssRendererReceipts,
  type CanvasRssRendererReceipts,
  type CanvasRssRendererTargets,
} from "./canvas-rss-renderer-receipts";

export const CANVAS_RSS_SESSION_ENV_VAR = "MYSTUDIO_CANVAS_RSS_SESSION_DIR";

const COMMANDS_FILE = "commands.jsonl";
const EVENTS_FILE = "renderer-events.jsonl";
const POLL_INTERVAL_MS = 250;
const SETTLE_MS = 5000;
const FIRST_GENERATION_SAMPLE_WAIT_MS = 120000;
const MAX_REMOUNTS = 3;
const FIRST_ROUND = "r0";

// 出生身份探测照搬量测工具 rss-live-mac.mjs 的 readDarwinBirths:系统 python3、只留 PATH 与
// LC_ALL 的环境、同一段 proc_pidinfo 脚本、输出行 [pid, ppid, 秒, 微秒],身份写作「秒:微秒」。
const PROBE_PYTHON = "/usr/bin/python3";
const PROBE_ENV: Readonly<Record<string, string>> = { PATH: "/usr/bin:/bin:/usr/sbin", LC_ALL: "C" };
const PROBE_TIMEOUT_MS = 1000;
const PROBE_MAX_BUFFER = 256 * 1024;
const PID_BIRTH_PROBE = `
import ctypes as c, json, sys, errno
class BSDInfo(c.Structure):
    _fields_ = [(name, c.c_uint32) for name in (
        "flags", "status", "xstatus", "pid", "ppid", "uid", "gid", "ruid",
        "rgid", "svuid", "svgid", "reserved"
    )] + [("comm", c.c_char * 16), ("name", c.c_char * 32)] + [
        (name, c.c_uint32) for name in ("nfiles", "pgid", "pjobc", "tdev", "tpgid")
    ] + [("nice", c.c_int32), ("sec", c.c_uint64), ("usec", c.c_uint64)]
if c.sizeof(BSDInfo) != 136:
    sys.exit(4)
lib = c.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
read = lib.proc_pidinfo
read.argtypes = [c.c_int, c.c_int, c.c_uint64, c.c_void_p, c.c_int]
read.restype = c.c_int
rows = []
for pid in map(int, sys.argv[1:]):
    info = BSDInfo()
    c.set_errno(0)
    length = read(pid, 3, 0, c.byref(info), c.sizeof(info))
    if length <= 0 and c.get_errno() == errno.ESRCH:
        continue
    if length != c.sizeof(info) or info.pid != pid or not info.sec or info.usec >= 1000000:
        sys.exit(4)
    rows.append([pid, info.ppid, info.sec, info.usec])
print(json.dumps(rows, separators=(",", ":")))
`;

type ReceiptRecord = Readonly<Record<string, unknown>>;
type Role = "host" | "guest";
type NavigationDetails = { isMainFrame?: boolean; isSameDocument?: boolean };

export interface CanvasRssSessionBinding {
  /** 关闭观察器并写 closed 回执;可重复调用,第二次起什么也不做。 */
  close(reason: string): void;
}

let activeSession: CanvasRssSession | null = null;
let sessionEnded = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLabel(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64 && value.trim() === value;
}

/** 与回执件 isMetadataId 同款:目标号是首尾不带空白的短字符串。 */
function isTargetId(value: string): boolean {
  return value.length > 0 && value.length <= 128 && value.trim() === value;
}

/** 同步读进程出生身份「秒:微秒」;读不到或读数不自洽一律回空(回执件随即判 birth-unavailable)。 */
function readDarwinBirthIdentity(pid: number): string | null {
  try {
    const stdout = execFileSync(PROBE_PYTHON, ["-I", "-B", "-c", PID_BIRTH_PROBE, String(pid)], {
      encoding: "utf8",
      timeout: PROBE_TIMEOUT_MS,
      maxBuffer: PROBE_MAX_BUFFER,
      // 本仓给 ProcessEnv 加了几项必填声明(electron-env.d.ts),而这里照量测工具只留最小环境,不展开 process.env。
      env: PROBE_ENV as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const rows: unknown = JSON.parse(stdout);
    if (!Array.isArray(rows) || rows.length !== 1) return null;
    const row: unknown = rows[0];
    if (!Array.isArray(row) || row.length !== 4 || !row.every(Number.isSafeInteger)) return null;
    const [probedPid, parentPid, seconds, micros] = row as number[];
    if (probedPid !== pid || parentPid < 0 || !(seconds > 0 && seconds < 1e12) || !(micros >= 0 && micros < 1e6)) {
      return null;
    }
    return `${seconds}:${micros}`;
  } catch {
    return null;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function serializeLine(sessionId: string | null, round: string, record: ReceiptRecord): string {
  return `${JSON.stringify({ atWallMs: Date.now(), pid: process.pid, sessionId, round, ...record })}\n`;
}

function appendLine(fd: number, line: string): void {
  const buffer = Buffer.from(line, "utf8");
  let written = 0;
  while (written < buffer.length) written += writeSync(fd, buffer, written, buffer.length - written);
  fsyncSync(fd);
}

class CanvasRssSession implements CanvasRssSessionBinding {
  private readonly sessionId = `main-${process.pid}-${Date.now()}`;
  private readonly commandsPath: string;
  private readonly eventsFd: number;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly observer: CanvasRssRendererReceipts;
  private readonly host: WebContents;
  private detachHost: Array<() => void> = [];
  private detachGuest: Array<() => void> = [];
  private cursor = 0;
  private lastSeq = 0;
  private round = FIRST_ROUND;
  private guest: WebContents | null = null;
  private guestFinishedLoad = false;
  private guestStoppedLoadingAt: number | null = null;
  private lastNavigationAt: number | null = null;
  private generationSampled = false;
  private pendingSample: { cmdSeq: number; arrivedAt: number } | null = null;
  private settledChecks = 0;
  private armed: { deadlineMs: number } | null = null;
  private armsStarted = 0;
  private recordedDestroyedSeq = 0;
  private recordedGuestAttachedSeq = 0;
  private failureRecorded = false;
  private invalidReason: string | null = null;
  private writeFailed = false;
  private internalError = false;
  private closed = false;

  constructor(appWindow: BrowserWindow, sessionDir: string) {
    this.commandsPath = path.join(sessionDir, COMMANDS_FILE);
    this.eventsFd = openSync(path.join(sessionDir, EVENTS_FILE), "a");
    const host = appWindow.webContents;
    this.host = host;
    this.observer = createCanvasRssRendererReceipts({
      sessionId: this.sessionId,
      host,
      fromDevToolsTargetId: (targetId) => webContents.fromDevToolsTargetId(targetId),
      readBirthIdentity: readDarwinBirthIdentity,
      now: () => performance.now(),
    });
    // 回执件的监听先登记,下面这些自己的监听后登记:同一个事件到了,回执件先处理,本件后记录。
    const onAttach = (_event: unknown, guest: WebContents) => this.run(() => this.recordGuestAttached(guest));
    const onNavigate = (details: NavigationDetails) => this.run(() => this.recordNavigation("host", details));
    const onDestroyed = () => this.run(() => {
      this.flushEvidence();
      this.close("host-destroyed");
    });
    host.on("did-attach-webview", onAttach);
    host.on("did-start-navigation", onNavigate);
    host.on("destroyed", onDestroyed);
    this.detachHost = [
      () => host.removeListener("did-attach-webview", onAttach),
      () => host.removeListener("did-start-navigation", onNavigate),
      () => host.removeListener("destroyed", onDestroyed),
    ];
    this.timer = setInterval(() => this.run(() => this.tick()), POLL_INTERVAL_MS);
  }

  /** 绑定后的第一步:观察器若一构造就判了失败(宿主不合格),当场收摊。 */
  start(): void {
    this.run(() => this.flushEvidence());
    if (this.failureRecorded) this.close("observer-failed");
  }

  close(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    for (const detach of [...this.detachHost, ...this.detachGuest]) {
      try {
        detach();
      } catch {
        // 客体可能已经销毁,监听随它走了
      }
    }
    this.detachHost = [];
    this.detachGuest = [];
    this.pendingSample = null;
    try {
      this.flushEvidence();
    } catch (error) {
      console.warn("[canvas-rss-session] 收尾时读不到观察器的留证:", errorText(error));
    }
    try {
      this.observer.dispose();
    } catch (error) {
      console.warn("[canvas-rss-session] 关闭观察器失败:", errorText(error));
    }
    this.write({ event: "closed", reason });
    try {
      closeSync(this.eventsFd);
    } catch {
      // 文件描述符已经关了
    }
    if (activeSession === this) activeSession = null;
  }

  /** 所有入口共用:异常与写失败都不许冒到 Electron 的事件发射器,只把会话作废并关闭。 */
  private run(task: () => void): void {
    if (this.closed) return;
    try {
      task();
    } catch (error) {
      this.internalError = true;
      console.warn("[canvas-rss-session] 会话内部错误,会话作废:", errorText(error));
    }
    if ((this.writeFailed || this.internalError) && !this.closed) {
      this.close(this.writeFailed ? "receipt-write-failed" : "internal-error");
    }
  }

  private tick(): void {
    this.readCommands();
    this.flushEvidence();
    this.evaluateSample();
  }

  private readCommands(): void {
    let data: Buffer;
    try {
      data = readFileSync(this.commandsPath);
    } catch {
      return; // 监督器还没写信箱
    }
    if (data.length < this.cursor) this.cursor = 0;
    const rest = data.subarray(this.cursor);
    const complete = rest.lastIndexOf(0x0a);
    if (complete < 0) return; // 最后一行还没写完,等下一拍
    this.cursor += complete + 1;
    for (const line of rest.subarray(0, complete).toString("utf8").split("\n")) this.handleLine(line);
  }

  private handleLine(rawLine: string): void {
    const text = rawLine.trim();
    if (!text) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.write({ event: "command-refused", reason: "malformed", line: text.slice(0, 200) });
      return;
    }
    const fields: Record<string, unknown> = isRecord(parsed) ? parsed : {};
    const seq: unknown = fields.seq;
    const op: unknown = fields.op;
    if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq <= 0 || typeof op !== "string") {
      this.write({ event: "command-refused", seq, op, reason: "malformed" });
      return;
    }
    if (seq <= this.lastSeq) return; // 重放或不递增的行
    this.lastSeq = seq;
    if (op === "begin-remount") this.beginRemount(seq, fields);
    else if (op === "sample") this.requestSample(seq);
    else if (op !== "term-once") this.write({ event: "command-refused", seq, op, reason: "unknown-op" });
  }

  private beginRemount(seq: number, command: Record<string, unknown>): void {
    this.flushEvidence();
    const { round, windowMs } = command;
    if (!isLabel(round) || typeof windowMs !== "number" || !Number.isSafeInteger(windowMs) || windowMs <= 0) {
      this.write({ event: "command-refused", seq, op: "begin-remount", reason: "malformed" });
      return;
    }
    this.round = round;
    const reason = this.invalidReason ? "session-invalid"
      : this.armed ? "remount-in-progress"
        : this.armsStarted >= MAX_REMOUNTS ? "remount-limit"
          : !this.guest || !this.generationSampled ? "not-pinned" : null;
    if (reason) {
      this.write({ event: "remount-refused", cmdSeq: seq, reason });
      return;
    }
    const deadlineMs = performance.now() + windowMs;
    const result = this.observer.beginRemount(deadlineMs);
    if (!result.ok) {
      this.flushEvidence(); // 失败是永久的:session-invalid 由这里写出
      return;
    }
    this.armed = { deadlineMs };
    this.armsStarted += 1;
    this.write({
      event: "remount-armed",
      cmdSeq: seq,
      // 墙钟截止向下取整到毫秒:监督器与 sidecar 只认整数毫秒,而 performance.now() 是亚毫秒浮点,不取整写出去的就是
      // 带小数的实数,两个读方都会判核对不过;向下取整也让墙钟截止不晚于单调钟截止
      deadlineWallMs: Math.floor(Date.now() + Math.max(0, deadlineMs - performance.now())),
      started: result.started,
    });
  }

  private requestSample(seq: number): void {
    this.flushEvidence();
    if (this.invalidReason) {
      this.write({ event: "command-refused", seq, op: "sample", reason: "session-invalid" });
      return;
    }
    // 武装期间上一代已取样、正在被替换:这时的 sample 命令是给即将到来的新一代的,收下由就绪条件去等。
    if (this.generationSampled && !this.armed) {
      this.write({ event: "command-refused", seq, op: "sample", reason: "already-sampled" });
      return;
    }
    this.pendingSample = { cmdSeq: seq, arrivedAt: performance.now() };
    this.settledChecks = 0;
  }

  private evaluateSample(): void {
    const pending = this.pendingSample;
    if (!pending) return;
    if (this.invalidReason) {
      this.pendingSample = null;
      return;
    }
    const deadlineMs = this.armed ? this.armed.deadlineMs : pending.arrivedAt + FIRST_GENERATION_SAMPLE_WAIT_MS;
    const ready = this.readiness();
    if (ready.ok) {
      this.settledChecks += 1;
      if (this.settledChecks >= 2) {
        this.pendingSample = null;
        this.takeSample(pending.cmdSeq, ready.targets);
      }
      return;
    }
    this.settledChecks = 0;
    if (performance.now() >= deadlineMs) {
      this.pendingSample = null;
      this.invalidReason = "sample-timeout";
      this.write({ event: "sample-timeout", cmdSeq: pending.cmdSeq, unmet: ready.unmet });
    }
  }

  /** 只用不会失败的读取方法;不成立时回未满足的条件名。 */
  private readiness(): { ok: true; targets: CanvasRssRendererTargets } | { ok: false; unmet: string[] } {
    const unmet: string[] = [];
    const host = this.host;
    const guest = this.guest;
    const evidence = this.observer.evidence();
    // 已销毁的 webContents 上除 isDestroyed 外的方法会抛「Object has been destroyed」:与回执件一样,先判销毁再往下调。
    const hostAlive = !host.isDestroyed();
    const guestAlive = guest !== null && !guest.isDestroyed();
    if (evidence.failure) unmet.push("observer-failed");
    if (!guest) unmet.push("no-guest");
    if (!hostAlive || (guest && !guestAlive)) unmet.push("destroyed");
    if (evidence.remount && !evidence.remount.oldGuestDestroyed) unmet.push("old-guest-not-destroyed");
    let targets: CanvasRssRendererTargets | null = null;
    if (hostAlive) {
      if (host.isCrashed()) unmet.push("crashed");
      if (host.isLoadingMainFrame()) unmet.push("main-frame-loading");
      if (!(host.getOSProcessId() > 0)) unmet.push("pid-unavailable");
    }
    if (guest && guestAlive) {
      if (guest.isCrashed()) unmet.push("crashed");
      if (guest.isLoadingMainFrame()) unmet.push("main-frame-loading");
      if (!(guest.getOSProcessId() > 0)) unmet.push("pid-unavailable");
      if (!this.guestFinishedLoad || this.guestStoppedLoadingAt === null) unmet.push("guest-not-loaded");
      const hostTargetId = host.getOrCreateDevToolsTargetId();
      const guestTargetId = guest.getOrCreateDevToolsTargetId();
      if (hostAlive && isTargetId(hostTargetId) && isTargetId(guestTargetId) && hostTargetId !== guestTargetId &&
          webContents.fromDevToolsTargetId(hostTargetId) === host &&
          webContents.fromDevToolsTargetId(guestTargetId) === guest) {
        targets = { hostTargetId, guestTargetId };
      } else {
        unmet.push("target-mismatch");
      }
    }
    const pending = this.pendingSample;
    if (pending) {
      const lastActivity = Math.max(this.guestStoppedLoadingAt ?? -Infinity, this.lastNavigationAt ?? -Infinity, pending.arrivedAt);
      if (performance.now() - lastActivity < SETTLE_MS) unmet.push("not-settled");
    }
    return unmet.length === 0 && targets ? { ok: true, targets } : { ok: false, unmet };
  }

  private takeSample(cmdSeq: number, targets: CanvasRssRendererTargets): void {
    const result = this.observer.sample(targets);
    if (result.ok) {
      this.generationSampled = true;
      this.armed = null; // 新一代取样成功,上一次武装到此完成
      this.write({ event: "sample-ok", cmdSeq, receipt: result.receipt });
      return;
    }
    this.write({ event: "sample-failed", cmdSeq, reason: result.failure.reason });
    this.flushEvidence(); // 失败是永久的:session-invalid 由这里写出
  }

  private recordGuestAttached(guest: WebContents): void {
    // 先把回执件刚记下的旧客体销毁落盘,old-guest-destroyed 才能早于 guest-attached。
    this.flushEvidence();
    for (const detach of this.detachGuest.splice(0)) detach();
    this.guest = guest;
    this.generationSampled = false;
    this.guestFinishedLoad = false;
    this.guestStoppedLoadingAt = null;
    const onNavigate = (details: NavigationDetails) => this.run(() => this.recordNavigation("guest", details));
    const onFinishedLoad = () => this.run(() => { this.guestFinishedLoad = true; });
    const onStopLoading = () => this.run(() => { this.guestStoppedLoadingAt = performance.now(); });
    const onDestroyed = () => this.run(() => this.flushEvidence());
    guest.on("did-start-navigation", onNavigate);
    guest.on("did-finish-load", onFinishedLoad);
    guest.on("did-stop-loading", onStopLoading);
    guest.on("destroyed", onDestroyed);
    this.detachGuest = [
      () => guest.removeListener("did-start-navigation", onNavigate),
      () => guest.removeListener("did-finish-load", onFinishedLoad),
      () => guest.removeListener("did-stop-loading", onStopLoading),
      () => guest.removeListener("destroyed", onDestroyed),
    ];
    let pid = 0;
    try {
      pid = guest.getOSProcessId();
    } catch {
      // 刚附着的客体可能还报不出进程号:只留证,不据此判断
    }
    const stamp = this.observer.evidence().guestAttached;
    const receipt = stamp && stamp.sequence !== this.recordedGuestAttachedSeq ? stamp : null;
    if (receipt) this.recordedGuestAttachedSeq = receipt.sequence;
    this.write({ event: "guest-attached", guest: { contentsId: guest.id, pid }, receipt });
  }

  private recordNavigation(role: Role, details: NavigationDetails): void {
    if (details.isMainFrame !== true) return;
    this.lastNavigationAt = performance.now();
    this.flushEvidence();
    this.write({ event: "navigation", role, isSameDocument: details.isSameDocument === true });
  }

  /** 把回执件 evidence() 的变化(旧客体销毁、失败)各写一次。 */
  private flushEvidence(): void {
    const evidence = this.observer.evidence();
    const destroyed = evidence.remount?.oldGuestDestroyed;
    if (destroyed && destroyed.sequence !== this.recordedDestroyedSeq) {
      this.recordedDestroyedSeq = destroyed.sequence;
      this.write({ event: "old-guest-destroyed", contentsId: evidence.remount?.oldGuestContentsId, receipt: destroyed });
    }
    const failure = evidence.failure;
    if (failure && !this.failureRecorded) {
      this.failureRecorded = true;
      this.invalidReason ??= failure.reason;
      this.pendingSample = null;
      this.write({ event: "session-invalid", reason: failure.reason, failure });
    }
  }

  private write(record: ReceiptRecord): void {
    if (this.writeFailed) return;
    try {
      appendLine(this.eventsFd, serializeLine(this.sessionId, this.round, record));
    } catch (error) {
      this.writeFailed = true;
      console.warn("[canvas-rss-session] 回执文件写不进,会话作废:", errorText(error));
    }
  }
}

/**
 * 在 createWindow 里、加载页面之前调用。常规模式(会话变量缺席)返回空并且不挂任何监听;
 * 测量会话里返回绑定件,收尾时由 closeCanvasRssSession 关闭。
 */
export function bindCanvasRssSession(appWindow: BrowserWindow): CanvasRssSessionBinding | null {
  const sessionDir = process.env[CANVAS_RSS_SESSION_ENV_VAR];
  if (!sessionDir) return null;
  if (sessionEnded) return null;
  sessionEnded = true;
  if (!path.isAbsolute(sessionDir)) {
    console.warn(`[canvas-rss-session] ${CANVAS_RSS_SESSION_ENV_VAR} 不是绝对路径,不起测量会话`);
    return null;
  }
  if (process.platform !== "darwin") {
    appendRefusal(sessionDir, { reason: "unsupported-platform", platform: process.platform });
    return null;
  }
  let bound: CanvasRssSession;
  try {
    bound = new CanvasRssSession(appWindow, sessionDir);
  } catch (error) {
    console.warn("[canvas-rss-session] 测量会话起不来:", errorText(error));
    return null;
  }
  activeSession = bound;
  bound.start();
  return activeSession === bound ? bound : null;
}

/** 收尾入口(stopAllLocalServices 首句调用):关闭观察器,此后新附着不再被观察;不在会话则空操作。 */
export function closeCanvasRssSession(reason: string): void {
  activeSession?.close(reason);
}

/** 会话没起来也要留下缘由:尽力往回执文件追加一行,写不出只剩控制台。 */
function appendRefusal(sessionDir: string, record: ReceiptRecord): void {
  try {
    const fd = openSync(path.join(sessionDir, EVENTS_FILE), "a");
    try {
      appendLine(fd, serializeLine(null, FIRST_ROUND, { event: "session-invalid", ...record }));
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    console.warn("[canvas-rss-session] 会话回绝且回执写不出:", errorText(error));
  }
}
