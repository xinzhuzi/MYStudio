"""画布重挂 RSS 专用测量会话(sidecar 侧;1221 计划·切片 B)。

测量会话由唯一的环境变量开启:MYSTUDIO_CANVAS_RSS_SESSION_DIR=<会话目录绝对路径>,
只在监督器拉起的诊断版应用进程上设置,经主进程 → sidecar → 引擎的环境透传链路
原样传下去;不设即常规模式。变量缺席或为空串时,本模块的每个入口都是空操作。
业务模块不读环境变量,只调本模块;顶层只依赖标准库,用到引擎管理器的地方在
函数内导入(engine_manager 顶层已导入本模块)。

现有三件公共的事:
  session_dir()                  会话目录;不在会话回 None
  is_prompt_submit(method, url)  是否「POST 且 url 去尾斜杠后以 /prompt 结尾」,
                                 与 execute._http_json、comfyui_bridge._http_json
                                 里 /prompt 400 透传那一句同式(含 /api/prompt 别名)
  dispatch_sealed(method, url)   上面两条同时成立:派发口封住。两个 _http_json
                                 都在构造请求之前先调它,成立即抛各自的既有错误
                                 类型,不发网络请求;GET /prompt(只读队列计数)
                                 与其他路由不受影响。
画布直连引擎不经 sidecar,由引擎侧封口(canvas_rss_queue_guard)负责。

引擎管理器在会话里的四个入口(EngineManager 的共享启动函数各调一次,会话外恒不生效):
  start_refusal(from_guard)            start_sync 函数头:记下本次 from_guard 供验封回执
                                       取用;处于「只许守卫」期间而本次不是守卫拉起 →
                                       记 engine-start-refused 并回拒绝文案;其余回 None
  foreign_engine_refusal(...)          start_sync 主枚举之后:枚举到自家实例或账本口有
                                       引擎应答 → 记 engine-start-refused 并回拒绝文案
                                       (调用方直接抛错,不收编、不停旧)
  seal_failure(port, proc, base_url)   _await_startup_health 健康之后:端口的监听进程集合
                                       恰为 {proc.pid}、封口状态路由回 intact=true 且
                                       remaining=0;不过回拒绝文案(调用方回收刚拉的引擎
                                       再抛错);过了解除「只许守卫」期间并记回执
  converge_skipped(source)             _converge_extra_home_instances 开头:会话中回 True
                                       (调用方随即返回,不枚举、不停别人的实例)
「只许守卫」期间 = 单次 TERM 已对本代引擎发出、新一代尚未通过验封:begin_guard_only()
置位,验封通过时解除,另设 GUARD_ONLY_LIMIT_S 上限自动解除(守卫拉起失败时不永久
挡住会话之外的拉起)。

回执:write_event(event, **fields) 把一行 JSON 追加进会话目录的 engine-events.jsonl 并
立刻落盘,信封与主进程回执相同 {atWallMs, pid, sessionId, round, event, …};记录自己的
字段排在信封之后,可覆盖信封字段。round 取当前轮次标签(set_round,取自命令里的 round;
第一代记 r0),sessionId 取 sidecar-<进程号>-<首次用到时的墙钟毫秒>。本模块写出的记录:
  engine-start-refused {reason}        启动被拒。reason 取 guard-only(只许守卫期间的非
                                       守卫调用)、home-instance、ledger-port-occupied(拒
                                       绝接管外来引擎)、seal-listeners、seal-status-
                                       unreachable、seal-status(验封不过;后三种带引擎
                                       的 pid 与 port,另带 listeners 或 status)
  engine-sealed {pid, port, fromGuard} 这一代引擎验封通过,pid 是引擎的进程号;同一个进程
                                       句柄只记首条,fromGuard 是它是不是守卫拉的
  engine-reverified {pid}              同一句柄再次通过验封(快路径)
  engine-converge-skipped {source}     会话中让过单实例收敛;同一来源只记首条

信箱线程与单次 TERM(握手第 5 步。三个文件各只有一个写者:commands.jsonl 监督器写,
renderer-events.jsonl 主进程写,engine-events.jsonl 本进程写):
  start_session_thread()              run 建服之后调:会话变量存在才起一个守护线程,每 POLL_INTERVAL_S
                                      读一拍 commands.jsonl;一个进程里只起一次。不在会话回 None
  stop_session_thread()               收尾:让会话线程不再读命令(不等待它)
  shutdown_receipt(engine_stopped, events)
                                      _shutdown_sequence 收尾时调:先让会话线程收工,再记 engine-shutdown
  Mailbox                             commands.jsonl 的读法:整读加游标,只认整行,只认 seq 递增
  read_birth_identity(pid)            进程出生身份「秒:微秒」:与量测工具 PID_BIRTH_PROBE 同一探测
                                      (proc_pidinfo);读不到回 None
  measurement_term_once(mgr, cmd_seq)
                                      EngineManager.measurement_term_once 的实现(入口条件见下)
信箱里本进程只执行 term-once:先核对同目录的 renderer-events.jsonl——必须有 cmdSeq 等于 beginSeq
的 remount-armed,它之后没有 sample-ok、remount-refused、sample-failed、session-invalid,且离武装截止
还有 ARM_MARGIN_S 以上;核对不过写 term-refused {reason: remount-not-armed},不发信号。begin-remount
与 sample 归主进程,读到即略过;坏行与未知操作只记拒绝回执,线程不退出。轮次标签取自 term-once
的 round(第一代记 r0)。
单次 TERM 的入口条件(任一不满足即 term-refused,不发信号):名下有自持的子进程句柄且活着、不在
停机、本代还没发过、端口的监听进程集合恰为 {pid}、封口状态路由 intact=true 且 remaining=0、发信号
前进程仍在、出生身份读得到。都满足:先记账(每代只发一次)再对子进程句柄调一次 send_signal(SIGTERM)
(不打进程组、不升级 KILL、不走常规停机),随即置「只许守卫」期间、记 term-sent,再
wait(STOP_TERM_WAIT_S) 拿真实退出码记 engine-exited;超时不补杀,只记「超时未退」。全程不改
管理器的进程状态:引擎退出后的拉起只归崩溃守卫。
本模块写出的记录(续):
  term-refused {cmdSeq, reason}       单次 TERM 被拒,或发出后没等到退出。reason 取 remount-not-armed、
                                      no-owned-engine、already-termed、stopping、engine-exited、
                                      seal-listeners、seal-status-unreachable、seal-status、
                                      birth-identity-unavailable、signal-failed、exit-timeout、
                                      exit-unverified;引擎在册之后的拒绝带它的 pid 与 port,
                                      seal-* 另带 listeners 或 status
  term-sent {cmdSeq, pid, birthIdentity}
                                      单次 TERM 已发出:pid 是引擎的进程号,birthIdentity 是它的出生身份
  engine-exited {pid, returncode}     引擎真实退出,returncode 是 wait 的返回值
  engine-shutdown {engineStopped, events}
                                      清理回执:sidecar 退出序列的事件表连同引擎停机结果
  command-refused {seq, op, reason}   信箱里的坏行与未知操作;reason 取 malformed、unknown-op
"""
from __future__ import annotations

import ctypes
import errno
import functools
import json
import os
import signal
import subprocess
import threading
import time

SESSION_ENV_VAR = "MYSTUDIO_CANVAS_RSS_SESSION_DIR"
DISPATCH_SEALED_MESSAGE = "画布 RSS 测量会话进行中,本进程不向引擎提交工作流"

# 会话目录里的三个行式文件:本进程的回执;另两件 commands.jsonl 监督器写、renderer-events.jsonl 主进程写
ENGINE_EVENTS_FILE = "engine-events.jsonl"
COMMANDS_FILE = "commands.jsonl"
RENDERER_EVENTS_FILE = "renderer-events.jsonl"
# 信箱每 250 毫秒读一拍(与主进程同款)
POLL_INTERVAL_S = 0.25
# 握手第 5 步:离武装截止的墙钟时刻至少还有这么久,才对本代引擎发信号
ARM_MARGIN_S = 60.0
# 同号 remount-armed 之后出现即作废本轮的主进程记录(握手第 5 步)
VOIDING_RENDERER_EVENTS = ("sample-ok", "remount-refused", "sample-failed", "session-invalid")
TERM_ONCE_OP = "term-once"
# 归主进程执行的命令:本进程读到即略过,不写回执
MAIN_PROCESS_OPS = ("begin-remount", "sample")
# 引擎侧封口的状态路由(my_nodes/canvas_rss_seal_session.STATUS_ROUTE 同值),只回 intact 与 remaining
SEAL_STATUS_ROUTE = "/my-nodes/canvas-rss/seal"
FIRST_ROUND = "r0"
# 「只许守卫」期间的上限:守卫拉起失败时,会话之外的拉起不被永久挡住
GUARD_ONLY_LIMIT_S = 300.0
GUARD_ONLY_MESSAGE = "画布 RSS 测量会话重挂轮次进行中,引擎只由崩溃守卫拉起,本次启动已拒绝"

_call = threading.local()  # 本次 start_sync 的 from_guard:函数头存入,同线程的健康等待读回
_state_lock = threading.Lock()
_events_lock = threading.Lock()


def _new_state() -> dict:
    """会话模块的进程内状态(一个 sidecar 进程里会话只开一次)。"""
    return {
        "session_id": None,            # sidecar-<进程号>-<墙钟毫秒>;首次用到时定下,进程内不变
        "round": FIRST_ROUND,          # 当前轮次标签:取自命令里的 round,之后的回执沿用
        "guard_only_until": None,      # 「只许守卫」期间的单调钟截止时刻;None=不在期间
        "sealed_proc": None,           # 已记过 engine-sealed 的进程句柄(同一句柄只记首条)
        "converge_skip_noted": set(),  # 已记过让路回执的收敛来源(快路径 / 守卫节拍)
        "termed_proc": None,           # 已发过单次 TERM 的进程句柄(每代引擎只发一次)
        "thread": None,                # 会话线程(一个进程里只起一次)
        "thread_stop": threading.Event(),  # 收尾时置位:会话线程不再读命令
    }


_state = _new_state()


def session_dir() -> str | None:
    """会话目录;变量缺席或为空串 = 不在会话,回 None。每次现读环境,不缓存。"""
    return os.environ.get(SESSION_ENV_VAR) or None


def is_prompt_submit(method: str, url: str) -> bool:
    """这次调用是否向引擎提交工作流:POST 且 url 去尾斜杠后以 /prompt 结尾。"""
    return method.upper() == "POST" and url.rstrip("/").endswith("/prompt")


def dispatch_sealed(method: str, url: str) -> bool:
    """派发口是否封住:在测量会话里,且这次调用是向 /prompt 提交。"""
    return session_dir() is not None and is_prompt_submit(method, url)


# ── 回执 ──────────────────────────────────────────────────────────────

def session_id() -> str | None:
    """本进程的会话标识 sidecar-<进程号>-<墙钟毫秒>;首次调用时定下,进程内不变。不在会话回 None。"""
    if session_dir() is None:
        return None
    with _state_lock:
        if _state["session_id"] is None:
            _state["session_id"] = f"sidecar-{os.getpid()}-{int(time.time() * 1000)}"
        return _state["session_id"]


def set_round(label: str) -> None:
    """记下当前轮次标签(取自命令里的 round);之后的回执都带上它。不在会话=空操作。"""
    if session_dir() is None:
        return
    with _state_lock:
        _state["round"] = label


def write_event(event: str, **fields) -> None:
    """把一条回执追加进 engine-events.jsonl 并立刻落盘;不在会话=空操作。

    信封与主进程回执相同;记录自己的字段(fields)排在信封之后,可覆盖信封字段。
    写失败只打一行日志、不抛:回执缺失由监督器按超时作废,不能拖垮引擎管理。
    """
    owner = session_id()
    if owner is None:
        return
    with _state_lock:
        round_label = _state["round"]
    line = json.dumps({"atWallMs": int(time.time() * 1000), "pid": os.getpid(), "sessionId": owner,
                       "round": round_label, "event": event, **fields},
                      ensure_ascii=False, separators=(",", ":")) + "\n"
    with _events_lock:
        try:
            fd = os.open(os.path.join(session_dir(), ENGINE_EVENTS_FILE),
                         os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)
            try:
                os.write(fd, line.encode("utf-8"))
                os.fsync(fd)
            finally:
                os.close(fd)
        except OSError as exc:
            print(f"[image-sidecar] comfy-engine: 测量会话回执写入失败({event}: {exc}),引擎管理照常",
                  flush=True)


# ── 「只许守卫」期间 ──────────────────────────────────────────────────

def begin_guard_only(limit_s: float = GUARD_ONLY_LIMIT_S) -> None:
    """置「只许守卫」期间:单次 TERM 已对本代引擎发出,新一代尚未通过验封。不在会话=空操作。"""
    if session_dir() is None:
        return
    with _state_lock:
        _state["guard_only_until"] = time.monotonic() + limit_s


def end_guard_only() -> None:
    """解除「只许守卫」期间(新一代验封通过时调)。"""
    with _state_lock:
        _state["guard_only_until"] = None


def guard_only_active() -> bool:
    """是否处于「只许守卫」期间;过了上限自动解除(守卫拉起失败时不永久挡住会话之外的拉起)。"""
    if session_dir() is None:
        return False
    with _state_lock:
        until = _state["guard_only_until"]
        if until is None:
            return False
        if time.monotonic() >= until:
            _state["guard_only_until"] = None
            return False
        return True


# ── 引擎管理器的四个入口 ──────────────────────────────────────────────

def start_refusal(from_guard: bool) -> str | None:
    """start_sync 函数头的会话判断(会话外恒 None)。

    记下本次的 from_guard:同一线程随后的验封回执(engine-sealed)据此写这一代是不是
    守卫拉的。处于「只许守卫」期间而本次不是守卫拉起 → 记 engine-start-refused 并回
    拒绝文案(调用方在取启动锁之前抛错,不碰任何进程状态);守卫的调用照常放行。
    """
    if session_dir() is None:
        return None
    _call.from_guard = bool(from_guard)
    if from_guard or not guard_only_active():
        return None
    write_event("engine-start-refused", reason="guard-only")
    return GUARD_ONLY_MESSAGE


def foreign_engine_refusal(home_procs, port, ledger_port_healthy) -> str | None:
    """拒绝接管外来引擎(start_sync 的主枚举之后调;会话外恒 None,不探账本口)。

    调用点在快路径之后,名下必无存活的子进程(有的已走快路径)。此时枚举到自家实例,
    或账本口有引擎应答,都是会话之外的引擎:记 engine-start-refused 并回拒绝文案,
    调用方直接抛错——不收编、不停旧。ledger_port_healthy 是账本口探针,枚举命中时不调它。
    """
    if session_dir() is None:
        return None
    if home_procs:
        write_event("engine-start-refused", reason="home-instance")
        return (f"画布 RSS 测量会话进行中,发现 {len(home_procs)} 台不是本会话拉起的漫影 ComfyUI 实例"
                "(pid " + ",".join(str(info["pid"]) for info in home_procs) + "),已拒绝启动"
                "(不接管、不停旧);请先手动停止该实例")
    if ledger_port_healthy():
        write_event("engine-start-refused", reason="ledger-port-occupied")
        return (f"画布 RSS 测量会话进行中,账本端口 {port} 已有引擎应答,已拒绝启动"
                "(不接管、不停旧);请先手动停止该实例")
    return None


def converge_skipped(source: str) -> bool:
    """单实例收敛的会话让路:会话中回 True 并记一条 engine-converge-skipped(同一来源只记
    首条),调用方随即返回——不枚举、不停别人的实例;不在会话回 False。"""
    if session_dir() is None:
        return False
    with _state_lock:
        first = source not in _state["converge_skip_noted"]
        _state["converge_skip_noted"].add(source)
    if first:
        write_event("engine-converge-skipped", source=source)
    return True


def seal_failure(port: int, proc, base_url: str) -> str | None:
    """逐代验封(_await_startup_health 健康之后调;会话外恒 None,不枚举、不发请求)。

    核对两件事:端口的监听进程集合恰为 {proc.pid};封口状态路由回 intact=true 且
    remaining=0。任一不成立回拒绝文案并记 engine-start-refused(调用方按取消路径同款
    回收刚拉的引擎再抛错)。都成立:解除「只许守卫」期间,同一个进程句柄只记首条
    engine-sealed {pid, port, fromGuard}(fromGuard 取自本次 start_sync 的入参),其后
    同一句柄只记 engine-reverified {pid}。
    """
    if session_dir() is None or proc is None:
        return None
    from . import engine_manager as em  # 懒加载防循环:engine_manager 顶层导入本模块

    pid = proc.pid

    def _refused(reason: str, **facts) -> str:
        write_event("engine-start-refused", reason=reason, pid=pid, port=port, **facts)
        return f"测量会话逐代验封未通过({reason}:端口 {port}、引擎 pid {pid}),已回收这一代引擎"

    listeners = em._port_listener_pids(port)
    if set(listeners) != {pid}:
        return _refused("seal-listeners", listeners=sorted(set(listeners)))
    try:
        status = em._get_json(f"{base_url}{SEAL_STATUS_ROUTE}", timeout=3.0)
    except Exception:  # noqa: BLE001 — 状态路由读不到就是没验上,不论原因
        return _refused("seal-status-unreachable", status=None)
    if not (isinstance(status, dict) and status.get("intact") is True
            and type(status.get("remaining")) is int and status["remaining"] == 0):
        return _refused("seal-status", status=status if isinstance(status, dict) else None)
    end_guard_only()
    with _state_lock:
        first = _state["sealed_proc"] is not proc
        _state["sealed_proc"] = proc
    if first:
        write_event("engine-sealed", pid=pid, port=port,
                    fromGuard=bool(getattr(_call, "from_guard", False)))
    else:
        write_event("engine-reverified", pid=pid)
    return None


# ── 出生身份 ──────────────────────────────────────────────────────────

_PROC_PIDTBSDINFO = 3  # sys/proc_info.h:按 pid 读进程基本信息(含启动时刻)


@functools.lru_cache(maxsize=None)
def _birth_probe():
    """按量测工具 PID_BIRTH_PROBE(rss-live-mac.mjs)的形状装载 proc_pidinfo 探测。首次用到才装
    (常规模式零开销);装不上回 None(非 macOS、结构体大小不对)。"""
    try:
        class BSDInfo(ctypes.Structure):
            _fields_ = [(name, ctypes.c_uint32) for name in (
                "flags", "status", "xstatus", "pid", "ppid", "uid", "gid", "ruid",
                "rgid", "svuid", "svgid", "reserved"
            )] + [("comm", ctypes.c_char * 16), ("name", ctypes.c_char * 32)] + [
                (name, ctypes.c_uint32) for name in ("nfiles", "pgid", "pjobc", "tdev", "tpgid")
            ] + [("nice", ctypes.c_int32), ("sec", ctypes.c_uint64), ("usec", ctypes.c_uint64)]

        if ctypes.sizeof(BSDInfo) != 136:
            return None
        read = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True).proc_pidinfo
        read.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int]
        read.restype = ctypes.c_int
    except (OSError, AttributeError):
        return None
    return BSDInfo, read


def read_birth_identity(pid: int) -> str | None:
    """进程出生身份「秒:微秒」(proc_pidinfo 读到的进程启动时刻)。

    与量测工具同一探测、同一判法:进程已不在回 None;读数不自洽(长度不对、pid 不符、秒数为零、
    微秒越界)同样回 None,不猜。
    """
    probe = _birth_probe()
    if probe is None or type(pid) is not int or pid <= 0:
        return None
    info_type, read = probe
    info = info_type()
    ctypes.set_errno(0)
    length = read(pid, _PROC_PIDTBSDINFO, 0, ctypes.byref(info), ctypes.sizeof(info))
    if length <= 0 and ctypes.get_errno() == errno.ESRCH:
        return None
    if length != ctypes.sizeof(info) or info.pid != pid or not info.sec or info.usec >= 1_000_000:
        return None
    return f"{info.sec}:{info.usec}"


# ── 信箱 ──────────────────────────────────────────────────────────────

def _json_object(raw: bytes) -> dict:
    """一行 JSON 解成对象;不是 JSON、不是对象(坏行、没写完的行)回空字典。"""
    try:
        parsed = json.loads(raw.decode("utf-8", errors="replace"))
    except (ValueError, RecursionError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _is_label(value) -> bool:
    """轮次标签:首尾不带空白的短字符串(与主进程 isLabel 同款)。"""
    return isinstance(value, str) and 0 < len(value) <= 64 and value.strip() == value


def handle_command(seq: int, op: str, fields: dict) -> None:
    """执行一条命令。本进程只执行 term-once;begin-remount 与 sample 归主进程,略过不写回执。"""
    if op in MAIN_PROCESS_OPS:
        return
    if op != TERM_ONCE_OP:
        write_event("command-refused", seq=seq, op=op, reason="unknown-op")
        return
    begin_seq, label = fields.get("beginSeq"), fields.get("round")
    if type(begin_seq) is not int or begin_seq <= 0 or not _is_label(label):
        # term-once 没带可对的 beginSeq:没有同号的 remount-armed 可言,按核对不过处理
        write_event("term-refused", cmdSeq=seq, reason="remount-not-armed")
        return
    set_round(label)
    term_once(seq, begin_seq)


class Mailbox:
    """commands.jsonl 的读法(5.2 通则):每拍整读、按游标只取新增的整行,只认 seq 递增的行。

    坏行与未知操作只记 command-refused,不抛;最后一行还没写完的等下一拍。
    """

    def __init__(self) -> None:
        self.cursor = 0
        self.last_seq = 0

    def poll(self) -> None:
        directory = session_dir()
        if directory is None:
            return
        try:
            with open(os.path.join(directory, COMMANDS_FILE), "rb") as handle:
                data = handle.read()
        except OSError:
            return  # 监督器还没写信箱
        if len(data) < self.cursor:
            self.cursor = 0  # 信箱被重写:从头再读(重放仍由 seq 递增把关)
        complete = data.rfind(b"\n")
        if complete < self.cursor:
            return
        for raw in data[self.cursor:complete + 1].split(b"\n"):
            self._handle_line(raw)
        self.cursor = complete + 1

    def _handle_line(self, raw: bytes) -> None:
        text = raw.decode("utf-8", errors="replace").strip()
        if not text:
            return
        try:
            parsed = json.loads(text)
        except (ValueError, RecursionError):  # RecursionError:嵌套过深的坏行,同样按坏行处理
            write_event("command-refused", reason="malformed", line=text[:200])
            return
        fields = parsed if isinstance(parsed, dict) else {}
        seq, op = fields.get("seq"), fields.get("op")
        if type(seq) is not int or seq <= 0 or not isinstance(op, str):
            write_event("command-refused", seq=seq, op=op, reason="malformed")
            return
        if seq <= self.last_seq:
            return  # 重放或不递增的行
        self.last_seq = seq
        handle_command(seq, op, fields)


def start_session_thread() -> threading.Thread | None:
    """起会话线程(守护):每 POLL_INTERVAL_S 读一拍信箱,执行 term-once、写回执。

    会话变量缺席或为空串回 None、不起线程;一个进程里只起一次(再调回同一个线程)。
    """
    if session_dir() is None:
        return None
    with _state_lock:
        thread = _state["thread"]
        if thread is None or not thread.is_alive():
            thread = _state["thread"] = threading.Thread(
                target=_mailbox_loop, name="canvas-rss-session", daemon=True)
            thread.start()
        return thread


def stop_session_thread() -> None:
    """让会话线程不再读命令(收尾时调;不等待它:它至多把手上这一条命令做完)。不在会话=空操作。"""
    if session_dir() is None:
        return
    with _state_lock:
        _state["thread_stop"].set()


def _mailbox_loop() -> None:
    """会话线程主体:停机事件没置位就每拍读一次信箱;任何异常只打日志,线程不退出。"""
    with _state_lock:
        stop = _state["thread_stop"]
    mailbox = Mailbox()
    while not stop.wait(POLL_INTERVAL_S):
        try:
            mailbox.poll()
        except Exception as exc:  # noqa: BLE001 — 会话线程存活纪律:坏行、内部错误都不许让线程死
            print(f"[image-sidecar] comfy-engine: 测量会话信箱读取出错,下一拍继续({exc})", flush=True)


def shutdown_receipt(engine_stopped: bool, events: list) -> None:
    """清理回执(_shutdown_sequence 收尾时调):先让会话线程收工,再把事件表连同引擎停机结果记成
    engine-shutdown {engineStopped, events}。不在会话=空操作。"""
    if session_dir() is None:
        return
    stop_session_thread()
    write_event("engine-shutdown", engineStopped=bool(engine_stopped), events=list(events))


# ── 单次 TERM(握手第 5 步)────────────────────────────────────────────

def _arming_veto(begin_seq: int) -> str | None:
    """握手第 5 步的核对:回不成立的缘由,全部成立回 None。

    读同目录的 renderer-events.jsonl(只认整行):必须有 cmdSeq 等于 beginSeq 的 remount-armed,
    它之后不能有作废记录,且离武装截止的墙钟时刻还有 ARM_MARGIN_S 以上。
    """
    try:
        with open(os.path.join(session_dir(), RENDERER_EVENTS_FILE), "rb") as handle:
            data = handle.read()
    except OSError:
        return "主进程还没有回执文件"
    complete = data.rfind(b"\n")
    if complete < 0:
        return "主进程的回执还没有一行写完"
    records = [_json_object(raw) for raw in data[:complete + 1].split(b"\n")]
    index = next((i for i, record in enumerate(records) if record.get("event") == "remount-armed"
                  and type(record.get("cmdSeq")) is int and record["cmdSeq"] == begin_seq), None)
    if index is None:
        return f"没有 cmdSeq 为 {begin_seq} 的 remount-armed"
    deadline = records[index].get("deadlineWallMs")
    if type(deadline) is not int or deadline - time.time() * 1000 < ARM_MARGIN_S * 1000:
        return "离武装截止不足 60 秒"
    voided = next((record["event"] for record in records[index + 1:]
                   if record.get("event") in VOIDING_RENDERER_EVENTS), None)
    if voided is not None:
        return f"remount-armed 之后已有 {voided}"
    return None


def _seal_intact(status) -> bool:
    """封口状态路由的读数是否「完好且队列为零」(与 seal_failure 同一判法)。"""
    return (isinstance(status, dict) and status.get("intact") is True
            and type(status.get("remaining")) is int and status["remaining"] == 0)


def term_once(cmd_seq: int, begin_seq: int) -> None:
    """握手第 5 步:先核对 renderer-events.jsonl,核对不过写 term-refused、不发信号;
    核对通过才执行单次 TERM(回执依次 term-sent、engine-exited)。"""
    from . import engine_manager as em  # 懒加载防循环:engine_manager 顶层导入本模块

    veto = _arming_veto(begin_seq)
    if veto:
        print(f"[image-sidecar] comfy-engine: 测量会话:term-once(序号 {cmd_seq})核对不过:"
              f"{veto},不发信号", flush=True)
        write_event("term-refused", cmdSeq=cmd_seq, reason="remount-not-armed")
        return
    measurement_term_once(em.engine_manager(), cmd_seq)


def measurement_term_once(mgr, cmd_seq: int) -> None:
    """单次 TERM(EngineManager.measurement_term_once 的实现;会话外空操作)。

    入口条件见模块头,任一不满足写 term-refused、不发信号。都满足:先记账(每代只发一次)再对
    子进程句柄调一次 send_signal(SIGTERM)——不打进程组、不升级 KILL、不走常规停机——随即置
    「只许守卫」期间、记 term-sent,再 wait(STOP_TERM_WAIT_S) 拿真实退出码记 engine-exited;
    超时不补杀,只记「超时未退」。
    """
    from . import engine_manager as em  # 懒加载防循环:engine_manager 顶层导入本模块

    if session_dir() is None:
        return

    def _refused(reason: str, **facts) -> None:
        write_event("term-refused", cmdSeq=cmd_seq, reason=reason, **facts)

    with mgr._lock:
        proc, stopping, port = mgr._proc, mgr._stopping, mgr._running_port
    if proc is None:
        return _refused("no-owned-engine")
    facts = {"pid": proc.pid, "port": port}
    with _state_lock:
        already = _state["termed_proc"] is proc
    if already:
        return _refused("already-termed", **facts)
    if stopping:
        return _refused("stopping", **facts)
    if proc.poll() is not None:
        return _refused("engine-exited", **facts)
    listeners = em._port_listener_pids(port)
    if set(listeners) != {proc.pid}:
        return _refused("seal-listeners", listeners=sorted(set(listeners)), **facts)
    try:
        status = em._get_json(f"{mgr.engine_url(port)}{SEAL_STATUS_ROUTE}", timeout=3.0)
    except Exception:  # noqa: BLE001 — 状态路由读不到就是没验上,不论原因
        return _refused("seal-status-unreachable", status=None, **facts)
    if not _seal_intact(status):
        return _refused("seal-status", status=status if isinstance(status, dict) else None, **facts)
    if proc.poll() is not None:  # 读状态路由的这几毫秒里它若已退出,这一刀就不该发
        return _refused("engine-exited", **facts)
    birth = read_birth_identity(proc.pid)
    if birth is None:
        return _refused("birth-identity-unavailable", **facts)

    with _state_lock:
        _state["termed_proc"] = proc
    try:
        proc.send_signal(signal.SIGTERM)
    except OSError as exc:
        return _refused("signal-failed", error=str(exc), **facts)
    begin_guard_only()
    write_event("term-sent", cmdSeq=cmd_seq, pid=proc.pid, birthIdentity=birth)
    try:
        returncode = proc.wait(timeout=em.STOP_TERM_WAIT_S)
    except subprocess.TimeoutExpired:
        return _refused("exit-timeout", **facts)
    except OSError as exc:
        return _refused("exit-unverified", error=str(exc), **facts)
    write_event("engine-exited", pid=proc.pid, returncode=returncode)
