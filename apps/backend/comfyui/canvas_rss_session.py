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
"""
from __future__ import annotations

import json
import os
import threading
import time

SESSION_ENV_VAR = "MYSTUDIO_CANVAS_RSS_SESSION_DIR"
DISPATCH_SEALED_MESSAGE = "画布 RSS 测量会话进行中,本进程不向引擎提交工作流"

# sidecar 的回执文件(会话目录内另两件:commands.jsonl 监督器写,renderer-events.jsonl 主进程写)
ENGINE_EVENTS_FILE = "engine-events.jsonl"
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
