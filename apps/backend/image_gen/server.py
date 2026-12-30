#!/usr/bin/env python3
"""Local image generation HTTP server — OpenAI images API compatible.

Routes:
  GET  /health                          (no auth)
  POST /v1/images/generations           (auth: per-install token)
  POST /v1/images/uncloth               (auth: per-install token; 双分割+两遍 masked SDEdit)
  GET  /models/status                   (auth)
  POST /models/download                 (auth) — explicit user-triggered
  GET  /models/progress-json/{name}     (auth)
  /comfy/* 引擎托管+插件管理组           (auth;契约见 tasks/09-08-comfy-ecosystem-migration/design.md 十一节)

Auth: the server binds 127.0.0.1 only and requires a per-install random
token injected via the MANYING_LOCAL_IMAGE_TOKEN env var (electron main
generates a UUID per install and passes it at spawn, tts-runtime control
token precedent). `Authorization: Bearer <token>` or the
`X-Manying-Image-Token: <token>` header are both accepted. Missing env =
fail closed: every authed route rejects (no fixed fallback token lives in
this public repo).
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib import error as urllib_error
from urllib.parse import parse_qs, unquote, urlparse

from . import __version__
from engines.image_engine.model_cache import (
    DEFAULT_IMAGE_MODEL,
    IMAGE_MODELS,
    QWEN_SMALL_PIECES_SIZE_MB,
    comfyui_models_dir,
    find_cached_image_model_for_spec,
    download_hf_cache_dir,
    hf_snapshot_dir,
    qwen_small_pieces_status,
    resolve_image_model_name,
    z_image_comfyui_models_dir,
)
from .pipeline import PipelineError, generate_image

# 0924 安全收口 H5:固定公开令牌退役,改装机随机令牌(参照 TTS 控制令牌先例:
# electron main 生成 UUID 存 userData、spawn 时经本 env 注入)。缺失=fail-closed,
# 一切鉴权路由全拒——公开仓库里不再存在任何可用令牌字面量。
LOCAL_TOKEN_ENV = "MANYING_LOCAL_IMAGE_TOKEN"

# 第四期 P3:工作台工程体暂存上限(2 MiB;超限 413 绝不截断)与暂存目录名
WORKBENCH_PROJECT_MAX_BYTES = 2 * 1024 * 1024
# 1201 第三期 T2/T3:画布侧结构化载荷暂存(/comfy/bridge/stage/<段>:人审载荷/文档
# 全文)同帽 2 MiB——读体前按 Content-Length 拒 413,绝不截断(与 bridge_actions
# .STAGE_STASH_MAX_BYTES 同值;此件不 import comfyui 包,故本处独立声明)。
STAGE_STASH_MAX_BYTES = 2 * 1024 * 1024
# 1201 第三期 R8:成片版本清单槽(/comfy/bridge/final-video)载荷粗门——精帽 64 KiB 在
# bridge_actions.FINAL_VIDEO_STASH_MAX_BYTES 入段校验;此处含 JSON 开销的读体前粗门。
FINAL_VIDEO_BODY_GUARD_BYTES = 256 * 1024
# bridge 回写令牌单源(swap 阶段1 原为双侧固定串+启动 assert 防漂移):
# comfyui/bridge_contract.BRIDGE_TOKEN 现与本函数读同一 env 变量,
# 单源即 env 名,双侧各改各的 env 名=回写全拒,天然自暴露。
# 11-02 S4 复核修(远端 sidecar 代理凭据):远端「同款 sidecar」非 /health 路由
# 全令牌闸,而装机令牌双机各异(各自 electron main 生成 UUID)——本机令牌对
# 远端无效,裸转发必 403 且被误诊「服务未运行」。双机部署把 Windows 侧令牌
# 经启动 env 配到 Mac(electron spawn env 透传 process.env),代理据此携带;
# 缺省回落转发入站凭据(双机手工对齐令牌的部署可用)。
# 11-03 S4 远端代理鉴权修:手工 env 在双机流水线里易漏(忘了配=403),新增
# 文件优先源——deploy-dual.sh B7 在 smoke 后把 Windows 侧令牌同步到 comfyui
# 家本文件,凭据链=文件 → env → 入站(见 _remote_sidecar_credentials)。
REMOTE_TOKEN_ENV = "MANYING_REMOTE_IMAGE_TOKEN"
REMOTE_TOKEN_FILE_NAME = "remote-image-token.txt"


def local_token() -> str:
    return os.environ.get(LOCAL_TOKEN_ENV, "")

_progress_state: dict[str, dict] = {}
_progress_lock = threading.Lock()
_runtime_stop_requested = threading.Event()
_runtime_shutdown_complete = threading.Event()
_shutdown_via_http = threading.Event()
_shutdown_response_sent = threading.Event()
_runtime_shutdown_result: tuple[bool, list[str]] | None = None
_shutdown_request_lock = threading.RLock()
_shutdown_request_started = False


def _nearest_existing_dir(path: Path) -> Path:
    current = path
    while not current.exists():
        if current.parent == current:
            return Path.home()
        current = current.parent
    return current


def _set_progress(model_name: str, **fields) -> None:
    with _progress_lock:
        entry = _progress_state.setdefault(model_name, {})
        entry.update(fields)
        entry["updatedAt"] = int(time.time() * 1000)


def _get_progress(model_name: str) -> dict:
    with _progress_lock:
        return dict(_progress_state.get(model_name, {"status": "idle", "progress": 0}))


# ── 11-02 远端引擎全接管 S4(H3/H4;C4 修正)───────────────────────────
# /comfy/workflows 与 /models/status 都是 sidecar 端点(plugin_manager/本地
# inventory),远端引擎(17000)不服务它们——远端生效时这两端的代理目标=
# 远端 sidecar(Windows MYStudio App 自带同款 sidecar,固定端口 17595),
# 基址取远端引擎 URL 的主机名+17595(引擎端口本身不作数)。

REMOTE_SIDECAR_PORT = 17595


# ── 11-03 SSH 模块接入(S1/S2;tasks/11-03-sidecar-ssh-module)─────────
# 远端信任自动化:paramiko 同步客户端(remote_ssh 包)+ 隧道加密通道 + 令牌
# 自愈。fail-open:remote_ssh 包本体零三方依赖,paramiko 惰性导入,未装
# (needs-runtime)时一切入口只降级,sidecar 照常起、令牌链回落文件/env。


def _ssh_service():
    """SSH 服务单例惰性入口;remote_ssh 不可 import(异常环境)=None 降级。"""
    try:
        from remote_ssh.service import ssh_service

        return ssh_service()
    except Exception:  # noqa: BLE001 — SSH 永不拦 sidecar(fail-open)
        return None


def _ssh_bootstrap() -> None:
    """启动钩子(R5):惰性起 SSH 服务——有 ssh 配置或远端引擎在才连。

    start() 内部自判:host 空=未配置不连;paramiko 未装=打印一行不连
    (fail-open)。任何失败只打日志,绝不阻断 sidecar 启动。
    """
    try:
        from engines.image_engine.comfyui_bridge import remote_engine_url_from_settings
        from remote_ssh import config as ssh_config
        from remote_ssh.service import ssh_service

        cfg = ssh_config.load_config()
        if cfg.get("host") or remote_engine_url_from_settings():
            ssh_service().start()
    except Exception as exc:  # noqa: BLE001 — fail-open 到现状
        print(f"[image-sidecar] SSH 服务未启动(继续无 SSH 运行): {exc}", flush=True)


def _remote_sidecar_base_url() -> str | None:
    """远端 sidecar 基址(11-03 R3 隧道优先)。

    ① SSH 隧道活 → http://127.0.0.1:{隧道口}(加密通道;终局 Windows
    allowLanListen 可关、sidecar 回归仅本机监听时仍通);
    ② 隧道未活(未配置/断开/依赖未装)→ 现行直连路径零迁移
    (http://<远端引擎主机>:17595);两路终到同一远端 sidecar,断开期间
    自动回落直连不静默错位(C2)。
    未配远端引擎(remote_engine_url_from_settings() 无值)=None → 调用方走
    本机现行为(零迁移)。URL 无主机名(手工编辑坏档,写入口有校验)同判未配。
    """
    from engines.image_engine.comfyui_bridge import remote_engine_url_from_settings

    engine_url = remote_engine_url_from_settings()
    if not engine_url:
        return None
    svc = _ssh_service()
    if svc is not None:
        # 单锁快照(1103 独立复核#4):分调 active/port 两锁间隙恰逢断开收摊
        # 会拼出 http://127.0.0.1:None 坏 URL(ValueError 兜成 500);快照
        # 保证 active=True 时 port 必非 None。
        tunnel_active, tunnel_port = svc.tunnel_snapshot()
        if tunnel_active and tunnel_port is not None:
            return f"http://127.0.0.1:{tunnel_port}"
    host = urlparse(engine_url).hostname
    if not host:
        return None
    bracketed = f"[{host}]" if ":" in host else host  # IPv6 字面量需方括号
    return f"http://{bracketed}:{REMOTE_SIDECAR_PORT}"


def _remote_sidecar_token_from_file() -> str:
    """comfyui 家 remote-image-token.txt 里的远端令牌(11-03 S4;deploy-dual.sh B7 写入)。

    家目录由 comfy_home() 跨平台解析(macOS=~/Library/Application Support/
    漫影工作室/comfyui/,Windows=<userData>\\comfyui\\)。文件不存在/读失败/
    内容空白=空串(调用方继续 env→inbound 链);trailing whitespace strip
    (编辑器尾换行/Windows CRLF 不致脏令牌)。
    """
    from comfyui.manifest import comfy_home

    try:
        token = (comfy_home() / REMOTE_TOKEN_FILE_NAME).read_text(encoding="utf-8").strip()
    except (OSError, ValueError):
        return ""
    return token


# ── 1021 API 出图完成提示音 ────────────────────────────────────────────
# 用户令:出图必响一声。渲染层请求带 X-Manying-Chime-Suppress=1 时已自响
# (generation-chime),sidecar 跳过防双响;直连脚本/引擎侧 JS 不带头,
# 出图成功即响。仅 macOS,1s 节流,任何失败静默不碰响应链。

_CHIME_SUPPRESS_HEADER = "X-Manying-Chime-Suppress"
_CHIME_MIN_INTERVAL_S = 1.0
_last_chime_monotonic = 0.0


def should_play_success_chime(headers) -> bool:
    """见抑制头(=1)即跳过;读头异常按响处理(宁多响不漏响)。"""
    try:
        return str(headers.get(_CHIME_SUPPRESS_HEADER, "")).strip().lower() != "1"
    except Exception:
        return True


def play_generation_success_chime() -> None:
    global _last_chime_monotonic
    now = time.monotonic()
    if now - _last_chime_monotonic < _CHIME_MIN_INTERVAL_S:
        return
    _last_chime_monotonic = now
    try:
        if sys.platform != "darwin":
            return
        subprocess.Popen(
            ["afplay", "/System/Library/Sounds/Glass.aiff"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        pass


def _clean_device_name(raw: str | None) -> str | None:
    """device 串美化:实串 fixture "cuda:0 NVIDIA RTX PRO 4000 Blackwell : cudaMallocAsync"
    → 按 " : " 拆首段,丢 cuda:N/cpu/device 前缀 token → "NVIDIA RTX PRO 4000 Blackwell"。
    无 " : " 分隔或拆后为空则原样返回(不猜)。"""
    if not raw:
        return raw
    head = raw.split(" : ")[0].strip()
    tokens = head.split()
    if tokens and (tokens[0].startswith("cuda:") or tokens[0] in ("cpu", "device")):
        tokens = tokens[1:]
    return " ".join(tokens) or raw


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    # -- helpers ----------------------------------------------------------

    def log_message(self, fmt, *args):  # noqa: N802 — stdlib signature
        print(f"[image-sidecar] {fmt % args}", flush=True)

    def log_request(self, code="-", size="-"):  # noqa: N802 — stdlib signature
        # 只停「取动作」的成功行(快轮询:1203 定 500 毫秒,1214 预看成片首开提速收到 100 毫秒);非 2xx(如 403)照记,别的端点与 POST 照记
        status = code.value if isinstance(code, HTTPStatus) else code
        if (self.command == "GET" and urlparse(self.path).path == "/comfy/bridge/actions"
                and isinstance(status, int) and 200 <= status < 300):
            return
        super().log_request(code, size)

    def _cors_origin(self) -> str | None:
        # Native Python callers omit Origin; packaged file:// renderers use
        # null, and dev/ComfyUI webviews use HTTP loopback with dynamic ports.
        # null remains an opaque-origin compatibility exception, not identity.
        # 0924 安全收口裁定(H5):null 回显保留——打包版渲染层(file:// 源)
        # 直连本服务依赖它;攻击链的根(公开固定令牌)已由装机随机令牌+
        # fail-closed 闭合,网页侧拿不到令牌即过不了鉴权。null 的彻底退役
        # 需渲染层直连改走主进程代理的单独专项(09-20 深审既定口径)。
        origin = self.headers.get("Origin")
        if origin == "null":
            return origin
        if not isinstance(origin, str):
            return None
        match = re.fullmatch(r"http://(?:localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?", origin)
        if match and (match[1] is None or 0 < int(match[1]) <= 65535):
            return origin
        # 1103 补(远端接管 CORS):my-nodes 侧栏在远端引擎 webview 里打回
        # 本 sidecar(取工作流/分镜/动作),origin=生效引擎地址(如
        # http://192.168.0.101:17000)不在 loopback 白名单=预检 403=侧栏
        # 恒「取不到工作流」。放行=当前生效引擎 origin(remote-engine.json
        # 解析),仍要过鉴权闸(令牌不变)。非引擎源仍拒。
        try:
            from engines.image_engine.comfyui_bridge import remote_engine_url_from_settings
            remote = remote_engine_url_from_settings()
            if remote and origin == remote.rstrip("/"):
                return origin
        except Exception:  # noqa: BLE001 — CORS 判定面失败不拒已白名单的源
            pass
        return None

    def _send_json(self, payload, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        origin = self._cors_origin()
        if origin is not None:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Headers", "content-type,authorization,x-manying-image-token")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def _send_error_json(self, status: int, message: str, code: str = "error") -> None:
        self._send_json({"error": {"message": message, "code": code}, "status": int(status)}, status)

    def _remote_sidecar_credentials(self) -> dict:
        """远端 sidecar 代理凭据(11-02 S4 复核修+11-03 文件优先,见 REMOTE_TOKEN_ENV 注释)。

        优先 comfyui 家 remote-image-token.txt(deploy-dual.sh B7 自动同步
        Windows 侧令牌,免手工配 env);次优 MANYING_REMOTE_IMAGE_TOKEN;
        缺省回落转发入站凭据(双机对齐令牌的部署可用)。三者皆空=裸请求,
        远端 403 由调用方诚实分报(remote-sidecar-auth),不再误诊未运行。
        """
        remote_token = _remote_sidecar_token_from_file() or os.environ.get(REMOTE_TOKEN_ENV, "").strip()
        if remote_token:
            return {"X-Manying-Image-Token": remote_token}
        credentials: dict = {}
        inbound_token = self.headers.get("X-Manying-Image-Token", "")
        if inbound_token:
            credentials["X-Manying-Image-Token"] = inbound_token
        inbound_auth = self.headers.get("Authorization", "")
        if inbound_auth:
            credentials["Authorization"] = inbound_auth
        return credentials

    def _forward_remote_sidecar_get(self, base: str, path: str, query: dict) -> None:
        """GET 转发远端 sidecar(11-02 S4/C4,probe 代理同范式:urllib+超时)。

        远端 sidecar 不可达(Windows App 未开)=诚实错,绝不静默回落本机
        (PRD 验收线:防「看着本机以为在用 Windows」的错位);可达=远端应答
        原样透传(同款 sidecar 同端点,形状天然一致,前端零改动即吃)。
        11-02 S4 复核修:①携带凭据(装机令牌双机各异,见 _remote_sidecar_credentials);
        ②HTTPError 与不可达分报——远端 401/403=鉴权失败(服务在跑),不再被
        URLError 兜底误诊成 502「未运行或不可达」。
        11-03 R2②:403 → SSH SFTP 自动重取远端令牌(15s 超时)→ 重试一次;
        刷新失败/重试仍 403 = 诚实 403 文案(不循环,C8)。SSH 未配置/依赖
        未装 = 不触发自愈,保持 11-03 S4 行为(fail-open)。
        """
        import urllib.request
        from urllib.parse import urlencode

        target = f"{base}{path}"
        if query:
            target = f"{target}?{urlencode(query, doseq=True)}"
        request = urllib.request.Request(target, headers=self._remote_sidecar_credentials())
        try:
            with urllib.request.urlopen(request, timeout=10) as resp:
                reply = json.loads(resp.read().decode("utf-8", "replace"))
        except urllib_error.HTTPError as exc:
            if exc.code in (401, 403):
                if self._retry_remote_get_with_refreshed_token(target):
                    return  # 自愈重试已应答(无论成败)
                self._send_error_json(
                    HTTPStatus.FORBIDDEN,
                    "远端引擎管理服务鉴权失败(令牌未配或不一致):Windows 侧 MYStudio App "
                    "的装机令牌与本机不同——请重跑 deploy-dual.sh(其 B7 步自动同步 Windows "
                    "侧令牌到 comfyui 家 remote-image-token.txt),或手动写入该文件/设置 "
                    "MANYING_REMOTE_IMAGE_TOKEN=<Windows 侧令牌> 后重试",
                    "remote-sidecar-auth",
                )
                return
            self._send_error_json(
                HTTPStatus.BAD_GATEWAY,
                f"远端引擎管理服务应答异常(HTTP {exc.code});请检查 Windows 侧 MYStudio App",
                "remote-sidecar-error",
            )
            return
        except (OSError, urllib_error.URLError, json.JSONDecodeError) as exc:
            self._send_error_json(
                HTTPStatus.BAD_GATEWAY,
                f"远端引擎管理服务未运行或不可达({exc});请开启 Windows 侧 MYStudio App 后重试",
                "remote-sidecar-unreachable",
            )
            return
        self._send_json(reply)

    def _retry_remote_get_with_refreshed_token(self, target: str) -> bool:
        """403 令牌自愈重试(11-03 R2②):同步 refresh_remote_token(15s 超时)
        成功才用**新凭据**重发一次。

        返回 True=本次请求已应答(重试成功透传,或重试中网络面错误已按原口径
        分报);False=未应答(刷新失败/未配置/重试仍 403),交回调用方发诚实
        403 文案——单次重试不循环(C8)。
        """
        import urllib.request

        print(f"[remote-ssh] 远端 401/403 触发令牌自愈重试: {target.split('?', 1)[0]}", flush=True)
        svc = _ssh_service()
        if svc is None or not svc.available():
            print("[remote-ssh] 自愈跳过: SSH 服务不可用", flush=True)
            return False  # SSH 不可用:不触发自愈(保持 11-03 S4 行为)
        if not svc.refresh_remote_token(timeout_s=15):
            print("[remote-ssh] 自愈失败: 令牌刷新未成功(SSH 未连接/路径全 miss/正则拒/15s 超时,详见逐路径日志)", flush=True)
            return False  # 刷新失败(未连接/双 miss/正则拒/超时):交回 403 文案
        request = urllib.request.Request(target, headers=self._remote_sidecar_credentials())
        try:
            with urllib.request.urlopen(request, timeout=10) as resp:
                reply = json.loads(resp.read().decode("utf-8", "replace"))
        except urllib_error.HTTPError as exc:
            if exc.code in (401, 403):
                print("[remote-ssh] 自愈后仍被拒: 请检查 Windows 侧 config.json", flush=True)
                return False  # 新令牌仍被拒:交回外层诚实 403 文案(不循环)
            self._send_error_json(
                HTTPStatus.BAD_GATEWAY,
                f"远端引擎管理服务应答异常(HTTP {exc.code});请检查 Windows 侧 MYStudio App",
                "remote-sidecar-error",
            )
            return True
        except (OSError, urllib_error.URLError, json.JSONDecodeError) as exc:
            self._send_error_json(
                HTTPStatus.BAD_GATEWAY,
                f"远端引擎管理服务未运行或不可达({exc});请开启 Windows 侧 MYStudio App 后重试",
                "remote-sidecar-unreachable",
            )
            return True
        print("[remote-ssh] 自愈成功: 新令牌重试通过", flush=True)
        self._send_json(reply)
        return True

    def _remote_token_route_allowed(self, method: str, path: str) -> bool:
        """远端引擎页面的 token 只允许桥接数据和精确队列撤回。"""
        allowed_methods = {
            ("GET", "/comfy/bridge/engine-queue"),
            ("DELETE", "/comfy/bridge/engine-queue"),
            ("POST", "/comfy/bridge/writeback"),
            ("POST", "/comfy/bridge/reference"),
            ("POST", "/comfy/bridge/storyboards/reader"),
            ("GET", "/comfy/bridge/storyboards"),
            ("POST", "/comfy/bridge/storyboards"),
            ("GET", "/comfy/bridge/writebacks"),
            ("POST", "/comfy/bridge/writebacks/ack"),
            ("GET", "/comfy/bridge/actions"),
            ("POST", "/comfy/bridge/actions"),
            ("POST", "/comfy/bridge/actions/ack"),
            ("POST", "/comfy/bridge/workbench/context"),
            ("GET", "/comfy/bridge/workbench"),
            ("GET", "/comfy/bridge/workbench/project"),
            ("POST", "/comfy/bridge/workbench/project"),
            ("POST", "/comfy/bridge/workbench/export-status"),
            ("GET", "/comfy/bridge/final-video"),
            ("POST", "/comfy/bridge/final-video"),
        }
        if (method, path) in allowed_methods:
            return True
        if path.startswith(("/comfy/bridge/workbench/", "/comfy/bridge/stage/")):
            return method in ("GET", "POST")
        return False

    def _authorized(self) -> bool:
        token = local_token()
        if not token:
            # 令牌未注入(如手工终端起服):fail-closed,一切鉴权路由全拒
            return False
        if self.headers.get("Origin") is not None and self._cors_origin() is None:
            return False
        header = self.headers.get("Authorization", "")
        if header == f"Bearer {token}":
            return True
        presented = self.headers.get("X-Manying-Image-Token", "")
        if presented == token:
            return True
        # 远端令牌只授权桥接面;本机 token 仍是完整管理面凭据。
        if _remote_sidecar_base_url():
            remote_token = _remote_sidecar_token_from_file() or os.environ.get(REMOTE_TOKEN_ENV, "").strip()
            if remote_token and presented == remote_token:
                method = getattr(self, "command", "GET")
                request_path = getattr(self, "path", "/comfy/bridge/storyboards")
                return self._remote_token_route_allowed(method, urlparse(request_path).path)
        return False

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            value = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise ValueError(f"无效 JSON 请求体: {exc}") from exc
        if not isinstance(value, dict):
            raise ValueError("请求体必须是 JSON 对象")
        return value

    # -- routing ----------------------------------------------------------

    def do_OPTIONS(self):  # noqa: N802
        origin = self._cors_origin()
        if self.headers.get("Origin") is not None and origin is None:
            self._send_error_json(HTTPStatus.FORBIDDEN, "不允许的本地服务请求来源", "invalid_origin")
            return
        self.send_response(HTTPStatus.NO_CONTENT)
        if origin is not None:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Headers", "content-type,authorization,x-manying-image-token")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
        self.end_headers()

    def do_GET(self):  # noqa: N802
        path = urlparse(self.path).path
        if path == "/health":
            self._send_json(
                {
                    "ok": True,
                    "service": "manying-local-image",
                    "version": __version__,
                    "routes": ["/health", "/v1/images/generations", "/v1/images/sheet-i2i", "/models/status", "/models/download", "/models/progress-json/{name}", "/comfy/*"],
                }
            )
            return
        # An explicit chapter read must never fall through to the full snapshot.
        reader = self.headers.get("Authorization", "") if path == "/comfy/bridge/storyboards" else ""
        if reader.startswith("Storyboard "):
            if self.path == path and local_token():
                from comfyui import storyboard_reader
                chapter = storyboard_reader.read(self.headers.get("Origin", ""), reader)
                if chapter is not None:
                    self._send_json(chapter)
                    return
            self._send_error_json(HTTPStatus.FORBIDDEN, "画布读取权限已失效", "invalid_storyboard_reader")
            return
        if not self._authorized():
            self._send_error_json(HTTPStatus.FORBIDDEN, "无效本地令牌", "invalid_local_token")
            return
        if path == "/models/status":
            # 11-02 远端接管 S4(H4):远端生效时模型库存以引擎侧实况为准——本端点
            # 是 sidecar 端点(本地 inventory),转发远端 sidecar(C4 修正:代理目标
            # ≠远端引擎,是 Windows App 自带同款 sidecar:17595);不可达=诚实错。
            remote_sidecar = _remote_sidecar_base_url()
            if remote_sidecar:
                self._forward_remote_sidecar_get(
                    remote_sidecar, path, parse_qs(urlparse(self.path).query)
                )
                return
            # Keep the HTTP status contract aligned with the offline inventory:
            # every engine (Qwen/Z/FLUX.2) must expose its own big-file source,
            # pointed paths, and small-piece readiness rather than silently
            # reporting only Qwen's state.
            from .model_inventory import build_model_status

            models = build_model_status()
            self._send_json({"models": models})
            return
        if path.startswith("/models/progress-json/"):
            name = path.rsplit("/", 1)[-1]
            self._send_json({"model_name": name, **_get_progress(name)})
            return
        # 1121 设定卡 B线 i2i(裁定B 异步任务):任务态轮询(盘上子步产物真源
        # 重建)与终卡取件;契约见 _handle_sheet_i2i_create 头注
        if path.startswith("/v1/images/sheet-i2i/"):
            self._handle_sheet_i2i_get(path)
            return
        if path.startswith("/comfy/"):
            self._comfy("GET", path, {}, parse_qs(urlparse(self.path).query))
            return
        self._send_error_json(HTTPStatus.NOT_FOUND, "Route not found")

    def do_POST(self):  # noqa: N802
        path = urlparse(self.path).path
        if not self._authorized():
            self._send_error_json(HTTPStatus.FORBIDDEN, "无效本地令牌", "invalid_local_token")
            return
        if path == "/shutdown":
            _shutdown_via_http.set()
            request_runtime_shutdown()
            engine_stopped, events = _wait_for_runtime_shutdown()
            payload = {"ok": engine_stopped, "shutdown": True, "engine_stopped": engine_stopped, "events": events}
            try:
                self._send_json(payload, HTTPStatus.OK if engine_stopped else HTTPStatus.SERVICE_UNAVAILABLE)
            finally:
                _shutdown_response_sent.set()
            return
        # 第四期 P3:工作台工程体上限 2 MiB——读体前按 Content-Length 拒 413,
        # 绝不截断(F4:工程体不经动作 note,走本路由文件暂存)。
        if path == "/comfy/bridge/workbench/project":
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length > WORKBENCH_PROJECT_MAX_BYTES:
                self._send_error_json(
                    413,
                    f"工作台工程体 {length} 字节超过上限 {WORKBENCH_PROJECT_MAX_BYTES}(绝不截断,拒绝保存)",
                    "bridge-workbench-project-too-large",
                )
                return
        # 1201 第三期 T2/T3:/comfy/bridge/stage/<段> 画布侧结构化载荷暂存同款前置
        # 拒收(人审载荷/文档全文;读体前按 Content-Length 拒 413,绝不截断)。
        elif path.startswith("/comfy/bridge/stage/"):
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length > STAGE_STASH_MAX_BYTES:
                self._send_error_json(
                    413,
                    f"画布暂存载荷 {length} 字节超过上限 {STAGE_STASH_MAX_BYTES}(绝不截断)",
                    "bridge-stage-stash-too-large",
                )
                return
        # 1201 第三期 R8:成片版本清单槽载荷几十 KB 级——读体前按 Content-Length 粗拒
        # (精帽 64 KiB 在入段校验;此处 256 KiB 含 JSON 开销的粗门只防大包进内存)。
        elif path == "/comfy/bridge/final-video":
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length > FINAL_VIDEO_BODY_GUARD_BYTES:
                self._send_error_json(
                    400,
                    f"成片清单暂存件 {length} 字节超过上限 {FINAL_VIDEO_BODY_GUARD_BYTES}(绝不截断)",
                    "bridge-final-video-too-large",
                )
                return
        try:
            payload = self._read_json()
        except ValueError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc), "invalid_payload")
            return

        if path == "/v1/images/generations":
            self._handle_generate(payload)
            return
        if path == "/v1/images/uncloth":
            self._handle_uncloth(payload)
            return
        if path == "/v1/images/cancel":
            # 服务端真取消(09-02):置位取消事件,在途推理逐步中止,锁即释放
            from .pipeline import cancel_generation

            cancel_generation()
            self._send_json({"ok": True, "cancelled": True})
            return
        # 1121 设定卡 B线 i2i(裁定B 异步任务):POST 建任务/续跑;进度/结果/取消
        # 见 GET /v1/images/sheet-i2i/{id}[/result] 与 POST .../cancel
        if path == "/v1/images/sheet-i2i":
            self._handle_sheet_i2i_create(payload)
            return
        if path.startswith("/v1/images/sheet-i2i/") and path.endswith("/cancel"):
            self._handle_sheet_i2i_cancel(path)
            return
        if path == "/models/download":
            self._handle_download(payload)
            return
        if path.startswith("/comfy/"):
            self._comfy("POST", path, payload, parse_qs(urlparse(self.path).query))
            return
        self._send_error_json(HTTPStatus.NOT_FOUND, "Route not found")

    def do_DELETE(self):  # noqa: N802 — stdlib signature
        path = urlparse(self.path).path
        if not self._authorized():
            self._send_error_json(HTTPStatus.FORBIDDEN, "无效本地令牌", "invalid_local_token")
            return
        if path == "/comfy/bridge/engine-queue":
            try:
                payload = self._read_json()
                prompt_ids = payload.get("promptIds")
                if (
                    not isinstance(prompt_ids, list)
                    or not prompt_ids
                    or any(not isinstance(pid, str) or not pid.strip() for pid in prompt_ids)
                    or len(set(prompt_ids)) != len(prompt_ids)
                ):
                    raise ValueError("promptIds 须为非空且不重复的单号字符串数组")
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用", "ssh-unavailable")
                    return
                self._send_json(svc.abandon_remote_engine_queue(prompt_ids))
            except ValueError as exc:
                self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc), "engine-queue-invalid")
            except Exception as exc:
                self._send_error_json(HTTPStatus.BAD_GATEWAY, f"远端引擎队列撤回失败: {exc}", "engine-queue-failed")
            return
        if path.startswith("/comfy/"):
            self._comfy("DELETE", path, {}, parse_qs(urlparse(self.path).query))
            return
        self._send_error_json(HTTPStatus.NOT_FOUND, "Route not found")

    # -- handlers ---------------------------------------------------------

    def _play_success_chime(self) -> None:
        """1021 出图成功响一声;测试替身可能没 headers 属性,缺省按响(替身会打桩)。"""
        if should_play_success_chime(getattr(self, "headers", None)):
            play_generation_success_chime()

    def _handle_generate(self, payload: dict) -> None:
        model = resolve_image_model_name(str(payload.get("model") or DEFAULT_IMAGE_MODEL))
        prompt = payload.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            self._send_error_json(HTTPStatus.BAD_REQUEST, "prompt 必须是非空字符串", "invalid_prompt")
            return
        aspect_ratio = str(payload.get("aspect_ratio") or payload.get("size") or "1:1")
        if aspect_ratio not in ("1:1", "16:9", "9:16", "4:3", "3:4"):
            # Tolerate OpenAI-style size strings like "1024x1024".
            if "x" in aspect_ratio:
                try:
                    w, h = aspect_ratio.lower().split("x", 1)
                    ratio = int(w) / int(h)
                    aspect_ratio = "16:9" if ratio > 1.2 else ("9:16" if ratio < 0.83 else "1:1")
                except Exception:
                    aspect_ratio = "1:1"
            else:
                aspect_ratio = "1:1"
        resolution = str(payload.get("resolution") or "1024")
        negative_prompt = payload.get("negative_prompt")
        if not isinstance(negative_prompt, str):
            negative_prompt = None

        # Reference images (character/scene consistency): collect data-URI
        # entries in order, with the same four-image soft cap used by the
        # bridge engine. Keep the first item in the legacy single-image field.
        reference_images_b64: list[str] = []
        image_urls = payload.get("image_urls")
        if isinstance(image_urls, list):
            for item in image_urls:
                if not isinstance(item, str) or item.startswith("http"):
                    continue
                if item.startswith("data:image"):
                    reference_images_b64.append(item)
                else:
                    reference_images_b64.append(f"data:image/png;base64,{item}")
                if len(reference_images_b64) == 4:
                    break
        reference_b64 = reference_images_b64[0] if reference_images_b64 else None

        # NSFW/identity LoRA 显式开关(默认关;仅 Krea2 消费,其余引擎经 **ctx 吸收)
        use_lora = payload.get("use_lora") is True

        try:
            b64 = generate_image(
                model,
                prompt,
                aspect_ratio=aspect_ratio,
                resolution=resolution,
                negative_prompt=negative_prompt,
                reference_image_b64=reference_b64,
                reference_images_b64=reference_images_b64 or None,
                use_lora=use_lora,
                upscale_mode=(payload.get("upscale_mode") if isinstance(payload.get("upscale_mode"), str) else None),
                asset_kind=(payload.get("asset_kind") if isinstance(payload.get("asset_kind"), str) else None),
                template=(payload.get("template") if isinstance(payload.get("template"), str) else None),
                base_type=(payload.get("base_type") if isinstance(payload.get("base_type"), str) else None),
                checkpoint=(payload.get("checkpoint") if isinstance(payload.get("checkpoint"), str) else None),
                loras=(
                    payload.get("loras")
                    if isinstance(payload.get("loras"), list)
                    and all(isinstance(item, dict) and "file" in item for item in payload["loras"])
                    else None
                ),
            )
        except PipelineError as exc:
            if exc.code == "model-not-downloaded":
                status = HTTPStatus.SERVICE_UNAVAILABLE
            elif exc.code in ("generation-busy", "bridge-template-paused"):
                status = HTTPStatus.CONFLICT
            elif exc.code == "generation-cancelled":
                status = HTTPStatus.OK
            elif exc.code in ("reference-unsupported", "invalid-upscale-mode"):
                status = HTTPStatus.BAD_REQUEST
            elif exc.code == "bridge-unreachable":
                status = HTTPStatus.SERVICE_UNAVAILABLE
                # 1104 全场景提示(用户令:远端出问题必须提示+建议本地启动):
                # 按本地引擎是否已配置,在错误消息尾追加分场景可操作建议——
                # 前端 toast.error 直透此消息,零前端改动即吃到。
                # 1104 修(实弹:兜底探针探错对象):bridge 布局的 find_cached 探的
                # 是 bridge_url()/system_stats——远端模式下 bridge_url() 就是刚
                # 死掉的远端,探它=白等 ~4s(2s 超时×2 布局)且恒 False,误报
                # 「本地未配置备胎」。远端模式改查本机引擎安装账本
                # (engine_installed:纯读账本,快,不探网络不启引擎——pipeline
                # 预检闸 A3 同款零引擎判据);本地模式照旧探活。
                _local_ready = False
                try:
                    from engines.image_engine.comfyui_bridge import remote_engine_url_from_settings
                    remote_mode = bool(remote_engine_url_from_settings())
                except Exception:  # noqa: BLE001 — 判定面失败回落本地探活口径
                    remote_mode = False
                try:
                    if remote_mode:
                        from comfyui.manifest import engine_installed as _engine_installed
                        _local_ready = _engine_installed()
                    else:
                        from engines.image_engine.model_cache import find_cached_image_model_for_spec
                        from engines.image_engine.model_cache import IMAGE_MODELS
                        _local_ready = any(
                            find_cached_image_model_for_spec(spec)
                            for spec in IMAGE_MODELS.values()
                            if spec.get("layout") in ("comfyui-bridge", "qwen21-viggle")
                        )
                except Exception:  # noqa: BLE001 — 探测失败不覆盖原错误
                    _local_ready = False
                if _local_ready:
                    exc.message += "。建议:可在 设置→引擎地址 列表点「本机引擎」行切换备胎;或检查远端 Windows ComfyUI 是否在运行"
                else:
                    exc.message += "。本地未配置备胎引擎——可在 设置→本地配置→本地图片生成 准备本机引擎;或检查远端 Windows ComfyUI 是否在运行"
            elif exc.code == "bridge-timeout":
                status = HTTPStatus.GATEWAY_TIMEOUT
            elif exc.code == "bridge-blank-output":
                # 空片门禁判废(blank-gate-1024 §5):网关侧产物不合格
                status = HTTPStatus.BAD_GATEWAY
            elif exc.code == "engine-degraded":
                # 步时信号确认的引擎性能退化(§8.2):服务暂不可用,重启可恢复
                status = HTTPStatus.SERVICE_UNAVAILABLE
            else:
                status = HTTPStatus.INTERNAL_SERVER_ERROR
            self._send_error_json(status, exc.message, exc.code)
            return
        except Exception as exc:
            from .pipeline import is_generation_cancelled

            if is_generation_cancelled():
                # 用户主动停止:取消位在锁释放前保持,下一个请求持锁后会清位
                self._send_error_json(HTTPStatus.OK, "已停止", "generation-cancelled")
                return
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, f"生成失败: {exc}")
            return

        self._play_success_chime()
        self._send_json({"created": int(time.time()), "data": [{"b64_json": b64}]})

    def _handle_uncloth(self, payload: dict) -> None:
        """无衣物管线(09-04):双分割+两遍 masked SDEdit,全参数经 params 传入。"""
        prompt = payload.get("prompt")
        input_image = payload.get("input_image")
        params = payload.get("params") or {}
        if not isinstance(prompt, str) or not prompt.strip():
            self._send_error_json(HTTPStatus.BAD_REQUEST, "prompt 必须是非空字符串", "invalid_prompt")
            return
        if not isinstance(input_image, str) or not input_image:
            self._send_error_json(HTTPStatus.BAD_REQUEST, "input_image 必须是 base64/data URL", "invalid_input")
            return
        try:
            from .pipeline import _CANCEL_EVENT
            from engines.image_engine import model_cache
            from engines.image_engine import krea2
            from .uncloth_pipeline import run_uncloth_pipeline

            # 取消位是一次性的(服务端真取消 09-02):每个新请求入口复位,
            # 防止上一次在途生成的取消毒化本请求(引擎步进回调懒读即抛)。
            _CANCEL_EVENT.clear()
            small_repo = getattr(krea2, "SMALL_REPO", getattr(krea2, "IMAGE_REPO", None))
            b64 = run_uncloth_pipeline(
                prompt,
                input_image,
                params if isinstance(params, dict) else {},
                {
                    "models_dir": model_cache.comfyui_models_dir(),
                    "snapshot_dir": model_cache.hf_snapshot_dir(small_repo) if small_repo else None,
                },
            )
            self._send_json({"created": int(time.time()), "data": [{"b64_json": b64}]})
        except Exception as exc:
            from .pipeline import is_generation_cancelled

            if is_generation_cancelled():
                self._send_error_json(HTTPStatus.OK, "已停止", "generation-cancelled")
                return
            self._send_error_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                f"无衣物管线失败: {exc}",
            )

    # -- 设定卡 B线 i2i(1121 trellis 11-21-asset-sheet-bline-i2i R1;裁定B) --
    # 契约(布局 qwen21-sheet-i2i;引擎=engines/image_engine/qwen21_sheet):
    #   POST /v1/images/sheet-i2i {model, prompt(主体句), reference_image(master
    #        角色图 b64), extra:{角名, sheet_format="全卡", sheet_bg="纯白"},
    #        taskId?(同 id 重发=续跑,已落盘子步跳过)} → {taskId, status, progress}
    #   GET  /v1/images/sheet-i2i/{id}        → 任务态(盘上子步产物真源重建;
    #        status=running/partial-failed/cancelled/done;partial-failed/cancelled
    #        带 resumable=true,续跑口=同 taskId 再 POST)
    #   GET  /v1/images/sheet-i2i/{id}/result → {b64_json}(仅 done;未完 409)
    #   POST /v1/images/sheet-i2i/{id}/cancel → 引擎单发秒杀在途子步,已落盘保留
    # 任一子步失败=任务级失败可续跑,禁半卡返回(转移表危险语义)。

    def _sheet_error_response(self, exc) -> None:
        code = getattr(exc, "code", "error")
        message = str(getattr(exc, "message", exc))
        if code in ("invalid-prompt", "invalid-input", "invalid-model", "invalid-payload"):
            status = HTTPStatus.BAD_REQUEST
        elif code in ("generation-busy", "engine-queue-busy"):
            status = HTTPStatus.CONFLICT
        elif code == "bridge-unreachable":
            status = HTTPStatus.SERVICE_UNAVAILABLE
        elif code == "sheet-task-not-found":
            status = HTTPStatus.NOT_FOUND
        else:
            status = HTTPStatus.INTERNAL_SERVER_ERROR
        self._send_error_json(status, message, code)

    def _handle_sheet_i2i_create(self, payload: dict) -> None:
        from engines.image_engine import qwen21_sheet

        try:
            doc = qwen21_sheet.start_task(payload)
        except Exception as exc:  # noqa: BLE001 — PipelineError 归一映射,兜底 500
            from .pipeline import PipelineError

            if isinstance(exc, PipelineError):
                self._sheet_error_response(exc)
            else:
                self._send_error_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR, f"B线任务发车失败: {exc}", "sheet-task-failed")
            return
        self._send_json(doc)

    def _handle_sheet_i2i_get(self, path: str) -> None:
        """GET 面两路由:任务态(id)与终卡取件(id/result)。"""
        from engines.image_engine import qwen21_sheet

        rest = path[len("/v1/images/sheet-i2i/"):]
        if rest.endswith("/result"):
            self._handle_sheet_i2i_result(rest[: -len("/result")].strip())
            return
        task_id = rest.strip("/")
        if not task_id or "/" in task_id:
            self._send_error_json(HTTPStatus.NOT_FOUND, "Route not found")
            return
        doc = qwen21_sheet.task_status(task_id)
        if doc is None:
            self._send_error_json(HTTPStatus.NOT_FOUND, f"任务不存在: {task_id}", "sheet-task-not-found")
            return
        self._send_json(doc)

    def _handle_sheet_i2i_result(self, task_id: str) -> None:
        from engines.image_engine import qwen21_sheet

        doc = qwen21_sheet.task_status(task_id)
        if doc is None:
            self._send_error_json(HTTPStatus.NOT_FOUND, f"任务不存在: {task_id}", "sheet-task-not-found")
            return
        b64 = qwen21_sheet.task_result_b64(task_id)
        if b64 is None:
            # 禁半卡:终卡未合成(任务在途/失败/取消)即无产物可取
            self._send_error_json(
                HTTPStatus.CONFLICT,
                f"终卡未就绪(状态 {doc.get('status')},进度 {doc.get('progress', {}).get('done')}"
                f"/{doc.get('progress', {}).get('total')})——部分成功不交付",
                "sheet-result-not-ready",
            )
            return
        self._send_json({"created": int(time.time()), "data": [{"b64_json": b64}]})

    def _handle_sheet_i2i_cancel(self, path: str) -> None:
        from engines.image_engine import qwen21_sheet

        task_id = path[len("/v1/images/sheet-i2i/"):-len("/cancel")].strip()
        if not task_id:
            self._send_error_json(HTTPStatus.NOT_FOUND, "Route not found")
            return
        result = qwen21_sheet.cancel_task(task_id)
        if result is None:
            self._send_error_json(HTTPStatus.NOT_FOUND, f"任务不存在: {task_id}", "sheet-task-not-found")
            return
        self._send_json(result)

    def _handle_download(self, payload: dict) -> None:
        model_name = resolve_image_model_name(str(payload.get("model") or ""))
        spec = IMAGE_MODELS.get(model_name)
        if not spec:
            self._send_error_json(HTTPStatus.BAD_REQUEST, f"未知模型: {model_name}", "unknown_model")
            return

        layout = spec.get("layout", "")
        if layout == "qwen21-viggle":
            from engines.image_engine import qwen21

            if not qwen21.resolve_big_files():
                self._send_error_json(
                    HTTPStatus.SERVICE_UNAVAILABLE,
                    "ComfyUI 没在运行，请先打开它再试",
                    "bridge-unreachable",
                )
                return
            template_status = qwen21.small_pieces_status()
            if not template_status["ready"]:
                self._send_error_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    f"Qwen-Image-2.1 工作流模板不可用: {', '.join(template_status['missing'])}",
                    "bridge-template-missing",
                )
                return
            _set_progress(model_name, status="complete", progress=100, current=0, total=0)
            self._send_json({"message": "Qwen-Image-2.1 使用已运行的 ComfyUI 服务，无需下载"})
            return
        if layout == "comfyui-bridge":
            from engines.image_engine import comfyui_bridge

            if not comfyui_bridge.resolve_big_files():
                self._send_error_json(
                    HTTPStatus.SERVICE_UNAVAILABLE,
                    "ComfyUI 没在运行，请先打开它再试",
                    "bridge-unreachable",
                )
                return
            template_status = comfyui_bridge.small_pieces_status()
            if not template_status["ready"]:
                self._send_error_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    f"ComfyUI 工作流模板不可用: {', '.join(template_status['missing'])}",
                    "bridge-template-missing",
                )
                return
            _set_progress(model_name, status="complete", progress=100, current=0, total=0)
            self._send_json({"message": "ComfyUI 桥接使用已运行服务，无需下载"})
            return
        if "pointed" in layout:
            # 缺什么下什么:大件在 → 只补小件;大件缺 → 完整(引擎分派)
            from engines.image_engine import ALL_ENGINES as _ENGINES
            engine = next((e for e in _ENGINES if e.LAYOUT == layout), None)
            if engine is None:
                self._send_error_json(HTTPStatus.BAD_REQUEST, f"未知布局: {layout}", "unknown_layout")
                return

            models_dir = z_image_comfyui_models_dir() if layout == "z-image-pointed" else comfyui_models_dir()
            cache_dir = Path(download_hf_cache_dir())
            if model_name == "qwen-image-edit-2511":
                resolved = engine.resolve_big_files(models_dir, hf_snapshot_dir, cache_dir)
            else:
                resolved = engine.resolve_big_files(models_dir)
            full_mode = resolved is None
            small_mb = getattr(engine, "SMALL_PIECES_SIZE_MB", 400)
            total_bytes = spec["size_mb"] * 1024 * 1024 if full_mode else small_mb * 1024 * 1024
            display_label = "Krea2" if model_name == "krea2-turbo" else ("FLUX.2" if model_name == "flux2-klein-9b" else spec["label"])

            if full_mode and not hasattr(engine, "fetch_big_files"):
                self._send_error_json(
                    HTTPStatus.BAD_REQUEST,
                    f"{display_label} 大件缺失,当前引擎不支持自动下载完整模型",
                    "full-download-unsupported",
                )
                return
            if full_mode:
                required_bytes = max(
                    total_bytes,
                    38 * 1024**3 if model_name == "qwen-image-edit-2511" else total_bytes,
                )
                try:
                    free_bytes = shutil.disk_usage(
                        _nearest_existing_dir(cache_dir)
                    ).free
                except OSError as exc:
                    self._send_error_json(HTTPStatus.INSUFFICIENT_STORAGE, f"无法检查磁盘空间: {exc}", "disk-space-check-failed")
                    return
                if free_bytes < required_bytes:
                    self._send_error_json(
                        HTTPStatus.INSUFFICIENT_STORAGE,
                        f"磁盘空间不足:至少需要 {required_bytes / 1024**3:.1f} GiB",
                        "insufficient-disk-space",
                    )
                    return

            def _download_pieces() -> None:
                _set_progress(model_name, status="downloading", progress=0, current=0,
                              total=total_bytes,
                              filename=(f"{display_label} 完整模型" if full_mode
                                        else f"{display_label} 小件"))
                try:
                    from .download_model import _hf_download, _ms_download
                    engine.fetch_small_pieces(str(cache_dir), _hf_download, _ms_download)
                    if full_mode and hasattr(engine, "fetch_big_files"):
                        engine.fetch_big_files(str(cache_dir), _hf_download, _ms_download)
                    _set_progress(model_name, status="complete", progress=100)
                except Exception as exc:
                    _set_progress(model_name, status="error", progress=0, error=str(exc))

            threading.Thread(target=_download_pieces, daemon=True).start()
            self._send_json({"message": f"Model {model_name} {'full' if full_mode else 'small pieces'} download started"})
            return

        def _download() -> None:
            _set_progress(model_name, status="downloading", progress=0, current=0,
                          total=spec["size_mb"] * 1024 * 1024, filename=spec["repo_id"])
            try:
                from huggingface_hub import snapshot_download

                cache_dir = str(Path(os.environ.get("MYSTUDIO_IMAGE_MODEL_DIR", "") or Path.home() / ".cache" / "huggingface" / "hub").expanduser())
                try:
                    snapshot_download(repo_id=spec["repo_id"], cache_dir=cache_dir, endpoint="https://modelscope.cn")
                except Exception:
                    snapshot_download(repo_id=spec["repo_id"], cache_dir=cache_dir, endpoint="https://huggingface.co")
                _set_progress(model_name, status="complete", progress=100)
            except Exception as exc:
                _set_progress(model_name, status="error", progress=0, error=str(exc))

        threading.Thread(target=_download, daemon=True).start()
        self._send_json({"message": f"Model {model_name} download started"})

    # -- /comfy/* 组(ComfyUI 引擎托管+插件管理,一期后端流 A) -----------
    # 契约:tasks/09-08-comfy-ecosystem-migration/design.md 十一节。
    # 重操作(install/update/reset/start/插件装卸)返回 jobId,进度轮询
    # GET /comfy/jobs/{id}(既有 job/进度范式的 HTTP 化);轻操作同步应答。

    def _comfy(self, method: str, path: str, payload: dict, query: dict) -> None:
        from comfyui.engine_manager import EngineOpError, engine_manager, jobs
        from comfyui import plugin_manager as pm
        from comfyui import bridge_inbox

        def q(name: str) -> str:
            return (query.get(name) or [""])[0]

        try:
            # ── 引擎 ──
            # ── my 自研节点 + bridge 回写(swap 阶段1)──
            if method == "POST" and path == "/comfy/my/sync":
                result = pm.sync_my_nodes()
                result["restartRequired"] = engine_manager().status().get("state") == "running"
                self._send_json(result)
                return
            if method == "GET" and path == "/comfy/my/status":
                self._send_json(pm.my_sync_state())
                return
            if method == "POST" and path == "/comfy/bridge/writeback":
                image_b64 = payload.get("imageB64")
                video_b64 = payload.get("videoB64")
                has_image = isinstance(image_b64, str) and bool(image_b64)
                has_video = isinstance(video_b64, str) and bool(video_b64)
                if has_image == has_video:
                    self._send_error_json(400, "回写必须二选一提供imageB64或videoB64", "bridge-writeback-invalid")
                    return
                # Reject poison entries before durable publication: a malformed
                # target or timestamp otherwise blocks every later writeback.
                if any(key in payload and not isinstance(payload[key], str) for key in ("client", "shotTarget", "prompt")):
                    raise ValueError("回写 client/shotTarget/prompt 必须是字符串")
                if "meta" in payload and not isinstance(payload["meta"], dict):
                    raise ValueError("回写 meta 必须是对象")
                if "ts" in payload and (type(payload["ts"]) is not int or not 0 < payload["ts"] <= 2 ** 53 - 1):
                    raise ValueError("回写 ts 必须是正安全整数")
                try:
                    decoded = base64.b64decode(video_b64 if has_video else image_b64, validate=True)
                except ValueError as exc:
                    raise ValueError("回写内容必须是有效 base64") from exc
                if not decoded:
                    raise ValueError("回写内容不能为空")
                del decoded
                meta = payload.get("meta") if isinstance(payload.get("meta"), dict) else {}
                if has_video:
                    subfolder = meta.get("subfolder")
                    policy = meta.get("policy")
                    segments = subfolder.split("/") if isinstance(subfolder, str) else []
                    if (
                        meta.get("kind") != "video"
                        or len(segments) != 4
                        or segments[:2] != ["video", "漫影"]
                        or any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", segment) for segment in segments[2:])
                        or not isinstance(policy, str)
                        or not re.fullmatch(r"[A-Za-z0-9._-]+", policy)
                    ):
                        self._send_error_json(400, "视频回写缺少meta.kind/subfolder/policy", "bridge-writeback-invalid")
                        return
                item_id = bridge_inbox.append(
                    {
                        "kind": "video" if has_video else "image",
                        "client": payload.get("client") or "my-nodes",
                        "shotTarget": payload.get("shotTarget") or "",
                        "prompt": payload.get("prompt") or "",
                        "meta": meta,
                        "ts": payload.get("ts") or int(time.time() * 1000),
                    },
                    video_b64 if has_video else image_b64,
                    "videoB64" if has_video else "imageB64",
                )
                self._send_json({"accepted": True, "id": item_id})
                return
            if method == "GET" and path == "/comfy/bridge/writebacks":
                cursor = int(q("cursor") or 0)
                self._send_json(bridge_inbox.list_since(
                    cursor, include_image=q("include_image") != "0", project=q("project") or None))
                return
            if method == "GET" and path == "/comfy/bridge/engine-queue":
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用", "ssh-unavailable")
                    return
                try:
                    self._send_json(svc.list_remote_engine_queue())
                except Exception as exc:
                    self._send_error_json(HTTPStatus.BAD_GATEWAY, f"远端引擎队列查询失败: {exc}", "engine-queue-failed")
                return
            if method == "POST" and path == "/comfy/bridge/reference":
                # 参考图上传闭环(swap 阶段2 批2):占位名同名覆写进引擎 input 目录
                image_b64 = payload.get("imageB64")
                name = payload.get("name")
                if not isinstance(image_b64, str) or not image_b64 or not isinstance(name, str) or not name:
                    self._send_error_json(400, "参考图上传缺少 name/imageB64", "bridge-reference-invalid")
                    return
                if "/" in name or "\\" in name or ".." in name:
                    self._send_error_json(400, "参考图文件名不合法(禁止路径段)", "bridge-reference-invalid")
                    return
                from comfyui import uploads
                result = uploads.upload_reference(image_b64, name)
                self._send_json({"accepted": True, "name": result.get("name"), "subfolder": result.get("subfolder", "")})
                return
            if method == "POST" and path == "/comfy/bridge/storyboards/reader":
                from comfyui import storyboard_reader
                token = local_token()
                if (not token or self.headers.get("Authorization") != f"Bearer {token}"
                        or not storyboard_reader.register(payload)):
                    self._send_error_json(403, "无法登记当前画布", "invalid_storyboard_reader")
                    return
                self._send_json({"accepted": True})
                return
            if method == "POST" and path == "/comfy/bridge/storyboards":
                # 业务侧栏数据面(阶段2 批3):渲染层推分镜快照
                from comfyui import bridge_sidepanel
                try:
                    result = bridge_sidepanel.update(payload.get("shots") or [], payload)
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-storyboards-invalid")
                    return
                self._send_json(result)
                return
            if method == "GET" and path == "/comfy/bridge/storyboards":
                from comfyui import bridge_sidepanel
                self._send_json(bridge_sidepanel.snapshot())
                return
            if method == "POST" and path == "/comfy/bridge/actions":
                # 制作动作通道(09-11):引擎漫影侧栏提交,宿主渲染层消费执行;
                # note=付费生成的补充要求(09-12 功能差异补齐 B1)
                from comfyui import bridge_actions
                try:
                    self._send_json(bridge_actions.submit(
                        str(payload.get("kind") or ""),
                        str(payload.get("note") or ""),
                        origin_project_id=payload.get("originProjectId"),
                        origin_episode_id=payload.get("originEpisodeId"),
                    ))
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-actions-invalid")
                return
            if method == "GET" and path == "/comfy/bridge/actions":
                from comfyui import bridge_actions
                self._send_json(bridge_actions.list_since(int(q("cursor") or 0)))
                return
            if method == "POST" and path == "/comfy/bridge/actions/ack":
                from comfyui import bridge_actions
                ids = payload.get("ids")
                if not isinstance(ids, list) or any(type(item_id) is not int or not 0 < item_id <= 2 ** 53 - 1 for item_id in ids):
                    raise ValueError("动作确认 ids 必须是正安全整数列表")
                self._send_json({
                    "deleted": bridge_actions.ack(queue_id=payload.get("queueId"), ids=ids),
                    "ackMode": "exact",
                })
                return
            if method == "POST" and path == "/comfy/bridge/workbench/context":
                # 第四期 P3:宿主现算工作台上下文后推到 sidecar 暂存(内存,单会话
                # 覆盖式);页面 GET /comfy/bridge/workbench 轮询取。项目体不经动作
                # note(2000 字上限会截断,F4)。
                from comfyui import bridge_actions
                try:
                    bridge_actions.stash_workbench_context(payload)
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-workbench-context-invalid")
                    return
                self._send_json({"stashed": True})
                return
            if method == "GET" and path == "/comfy/bridge/workbench":
                # 页面轮询取上下文(令牌鉴权同其余 bridge 路由);无暂存=404 语义
                from comfyui import bridge_actions
                context = bridge_actions.read_workbench_context()
                if context is None:
                    self._send_error_json(404, "工作台上下文未暂存(先从节点打开工作台)", "bridge-workbench-context-missing")
                    return
                self._send_json(context)
                return
            if method == "POST" and path == "/comfy/bridge/workbench/project":
                # 页面存盘:工程体 JSON(≤2 MiB,超限 413 绝不截断)→ 原子落盘
                # <comfyui-home>/bridge-inbox/workbench/<saveId>.json → 回 saveId;
                # 页面随后发 workbench-save 动作(note=saveId),宿主取件校验后追加修订。
                from comfyui import bridge_actions
                try:
                    reply = bridge_actions.stash_workbench_project(payload)
                except ValueError as exc:
                    code = "bridge-workbench-project-too-large" if "超过" in str(exc) else "bridge-workbench-project-invalid"
                    self._send_error_json(413 if "超过" in str(exc) else 400, str(exc), code)
                    return
                self._send_json(reply)
                return
            if method == "POST" and path == "/comfy/bridge/workbench/export-status":
                # 第四期 P4:导出状态 {state,progress,message,finalPath} 进上下文端点
                # (结果环 message 200 字上限带不了进度;页面 GET context 轮询合并读取)
                from comfyui import bridge_actions
                try:
                    bridge_actions.stash_workbench_export_status(payload)
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-workbench-export-status-invalid")
                    return
                self._send_json({"stashed": True})
                return
            if method == "GET" and path == "/comfy/bridge/workbench/project":
                # 第四期 P3:宿主按 saveId 取暂存工程体(取件即摘除=同 saveId 重复
                # workbench-save 幂等空回执,AC-P3 ④);404=件不存在(已消费/无此件)
                from comfyui import bridge_actions
                save_id = q("saveId")
                try:
                    payload = bridge_actions.read_workbench_project(save_id)
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-workbench-project-invalid")
                    return
                if payload is None:
                    self._send_error_json(404, "工作台暂存件不存在(已消费或未提交)", "bridge-workbench-project-missing")
                    return
                self._send_json(payload)
                return
            if method == "POST" and path == "/comfy/bridge/stage/review":
                # 1201 第三期 T2:画布内图片人审载荷暂存(结构化 JSON ≤2 MiB,超限 413
                # 绝不截断)→ 原子落 <comfyui-home>/bridge-inbox/stage/storyboard-review/
                # <saveId>.json → 回 saveId;页面随后发 storyboard-review 动作(note=saveId),
                # 宿主取件校验身份后调既有唯一写入口 reviewStoryboardImage(载荷不经 note)。
                from comfyui import bridge_actions
                try:
                    reply = bridge_actions.stash_stage_payload("storyboard-review", payload)
                except ValueError as exc:
                    oversize = "超过" in str(exc)
                    self._send_error_json(
                        413 if oversize else 400, str(exc),
                        "bridge-stage-review-too-large" if oversize else "bridge-stage-review-invalid",
                    )
                    return
                self._send_json(reply)
                return
            if method == "GET" and path == "/comfy/bridge/stage/review":
                # 宿主按 saveId 取人审暂存件(取件即摘除=同 saveId 重复动作幂等空回执);
                # 404=件不存在(已消费/无此件)
                from comfyui import bridge_actions
                try:
                    stash = bridge_actions.read_stage_payload("storyboard-review", q("saveId"))
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-stage-review-invalid")
                    return
                if stash is None:
                    self._send_error_json(404, "人审暂存件不存在(已消费或未提交)", "bridge-stage-review-missing")
                    return
                self._send_json(stash)
                return
            if method == "POST" and path == "/comfy/bridge/stage/doc":
                # 1201 第三期 T3:画布内文档编辑保存的载荷暂存(与 T2 人审暂存同管线不同段:
                # 结构化 JSON ≤2 MiB,超限 413 绝不截断)→ 原子落 bridge-inbox/stage/stage-doc-save/
                # <saveId>.json → 回 saveId;页面随后发 stage-doc-save 动作(note=saveId),宿主取件
                # 校验身份后调既有三型保存管线(scriptPlan 审计不过即拦、分镜表校验不过禁存)。
                from comfyui import bridge_actions
                try:
                    reply = bridge_actions.stash_stage_payload("stage-doc-save", payload)
                except ValueError as exc:
                    oversize = "超过" in str(exc)
                    self._send_error_json(
                        413 if oversize else 400, str(exc),
                        "bridge-stage-doc-too-large" if oversize else "bridge-stage-doc-invalid",
                    )
                    return
                self._send_json(reply)
                return
            if method == "GET" and path == "/comfy/bridge/stage/doc":
                # 宿主按 saveId 取文档暂存件(取件即摘除);404=件不存在(已消费/无此件)
                from comfyui import bridge_actions
                try:
                    stash = bridge_actions.read_stage_payload("stage-doc-save", q("saveId"))
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-stage-doc-invalid")
                    return
                if stash is None:
                    self._send_error_json(404, "文档暂存件不存在(已消费或未提交)", "bridge-stage-doc-missing")
                    return
                self._send_json(stash)
                return
            if method == "POST" and path == "/comfy/bridge/stage/chapter-audio":
                # 1210 第五期第二段:画布「章节音频」面板本地生成的载荷暂存(与 T3 文档暂存同管线
                # 不同段:结构化 JSON ≤2 MiB,超限 413 绝不截断)→ 原子落 bridge-inbox/stage/
                # chapter-audio-generate/<saveId>.json → 回 saveId;页面随后发 chapter-audio-generate
                # 动作(note=saveId),宿主取件校验身份后按 mode 调既有生成编排(歌词/谱文本不走 note)。
                from comfyui import bridge_actions
                try:
                    reply = bridge_actions.stash_stage_payload("chapter-audio-generate", payload)
                except ValueError as exc:
                    oversize = "超过" in str(exc)
                    self._send_error_json(
                        413 if oversize else 400, str(exc),
                        "bridge-stage-chapter-audio-too-large" if oversize else "bridge-stage-chapter-audio-invalid",
                    )
                    return
                self._send_json(reply)
                return
            if method == "GET" and path == "/comfy/bridge/stage/chapter-audio":
                # 宿主按 saveId 取章节音频生成暂存件(取件即摘除);404=件不存在(已消费或未提交)
                from comfyui import bridge_actions
                try:
                    stash = bridge_actions.read_stage_payload("chapter-audio-generate", q("saveId"))
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-stage-chapter-audio-invalid")
                    return
                if stash is None:
                    self._send_error_json(404, "章节音频生成暂存件不存在(已消费或未提交)", "bridge-stage-chapter-audio-missing")
                    return
                self._send_json(stash)
                return
            if method == "POST" and path == "/comfy/bridge/stage/shot-sfx":
                # 1210 第五期第二段:画布单镜详情音频区「生成音效」的载荷暂存(同管线不同段:
                # 结构化 JSON ≤2 MiB,超限 413 绝不截断)→ 原子落 bridge-inbox/stage/shot-sfx-generate/
                # <saveId>.json → 回 saveId;页面随后发 shot-sfx-generate 动作(note=saveId),宿主取件
                # 校验身份后调既有本地音效生成(提示词不走 note)。
                from comfyui import bridge_actions
                try:
                    reply = bridge_actions.stash_stage_payload("shot-sfx-generate", payload)
                except ValueError as exc:
                    oversize = "超过" in str(exc)
                    self._send_error_json(
                        413 if oversize else 400, str(exc),
                        "bridge-stage-shot-sfx-too-large" if oversize else "bridge-stage-shot-sfx-invalid",
                    )
                    return
                self._send_json(reply)
                return
            if method == "GET" and path == "/comfy/bridge/stage/shot-sfx":
                # 宿主按 saveId 取音效生成暂存件(取件即摘除);404=件不存在(已消费或未提交)
                from comfyui import bridge_actions
                try:
                    stash = bridge_actions.read_stage_payload("shot-sfx-generate", q("saveId"))
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-stage-shot-sfx-invalid")
                    return
                if stash is None:
                    self._send_error_json(404, "音效生成暂存件不存在(已消费或未提交)", "bridge-stage-shot-sfx-missing")
                    return
                self._send_json(stash)
                return
            if method == "POST" and path == "/comfy/bridge/final-video":
                # 1201 第三期 R8(T4;主会话 1202 当场裁定):宿主推成片版本清单进内存独立槽
                # (1–2 个版本的媒体桥能力 URL+显示名+mtime+size;或读不到成片的失败暂存
                # {failed:{message}})。几十 KB 级上限,超限 400(裁定口径;绝不截断)。
                from comfyui import bridge_actions
                try:
                    bridge_actions.stash_final_video(payload)
                except ValueError as exc:
                    self._send_error_json(
                        400, str(exc),
                        "bridge-final-video-too-large" if "超过" in str(exc) else "bridge-final-video-invalid",
                    )
                    return
                self._send_json({"stashed": True})
                return
            if method == "GET" and path == "/comfy/bridge/final-video":
                # 页面取(画布→sidecar 一律 bridgeFetch 带令牌):身份+requestId 全对号才给且
                # 取件即摘;未就绪/不对号=404(页面有界重试,不留常驻轮询);缺参=400
                from comfyui import bridge_actions
                try:
                    stash = bridge_actions.read_final_video(
                        q("projectId"), q("episodeId"), q("requestId"))
                except ValueError as exc:
                    self._send_error_json(400, str(exc), "bridge-final-video-invalid")
                    return
                if stash is None:
                    self._send_error_json(404, "成片清单未就绪或不对号(宿主尚未推送)", "bridge-final-video-missing")
                    return
                self._send_json(stash)
                return
            if method == "POST" and path == "/comfy/bridge/writebacks/ack":
                ids = payload.get("ids")
                if not isinstance(ids, list) or any(type(item_id) is not int or not 0 < item_id <= 2 ** 53 - 1 for item_id in ids):
                    raise ValueError("回写确认 ids 必须是正安全整数列表")
                self._send_json({"deleted": bridge_inbox.ack(ids=ids), "ackMode": "exact"})
                return

            # ── SSH 远端信任(11-03 sidecar-ssh-module R5;鉴权同 /comfy 组) ──
            if method == "GET" and path == "/comfy/ssh/status":
                svc = _ssh_service()
                self._send_json(
                    svc.status() if svc is not None else {"available": False, "configured": False, "connected": False, "lastError": "remote_ssh 模块不可用"}
                )
                return
            if method == "POST" and path == "/comfy/ssh/config":
                # 设置页 SSH 配置保存(host 空时预填远端引擎 hostname;写后
                # 触发 service 热重载)。空 host 可清配置(=未配置态)。
                from remote_ssh import config as ssh_config

                try:
                    self._send_json(ssh_config.save_config(payload))
                except ValueError as exc:
                    self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc), "ssh-config-invalid")
                return
            if method == "POST" and path == "/comfy/ssh/test":
                # R4「测试连接」:登录用户/服务器版本/令牌读取(len 掩码)/隧道探活
                svc = _ssh_service()
                self._send_json(
                    svc.test_connection() if svc is not None else {"ok": False, "reason": "unavailable", "message": "remote_ssh 模块不可用"}
                )
                return
            if method == "POST" and path == "/comfy/ssh/token-refresh":
                # R2③ 设置页手动「立即刷新令牌」(SFTP 自动重取;15s 超时)
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用", "ssh-unavailable")
                    return
                refreshed = svc.refresh_remote_token(timeout_s=15)
                self._send_json({"ok": refreshed, "tokenRefreshedAt": svc.status().get("tokenRefreshedAt")})
                return

            if method == "POST" and path == "/comfy/ssh/sync-plugins":
                # 1104 插件同步:Mac→Windows(版本+插件+依赖,全走 SSH)
                # R4(11-04 engine-sync):UI 入口已撤换引擎同步面板;端点保留兼容。
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用(paramiko 未装?)", "ssh-unavailable")
                    return
                if not svc.status().get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接——请先在 SSH 列表点一条连接", "ssh-disconnected")
                    return
                try:
                    result = svc.sync_plugins(timeout_s=300)
                    self._send_json(result)
                except Exception as exc:
                    self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, f"插件同步失败: {exc}", "sync-failed")
                return

            # ── 1104 引擎同步中心(tasks/11-04-engine-sync R2)──
            if method == "GET" and path == "/comfy/ssh/engine-sync-manifest":
                # 单真源清单+双侧实况(读 engine-sync.json+扫 Mac+SSH 读 Win)
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用(paramiko 未装?)", "ssh-unavailable")
                    return
                if not svc.status().get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接——需先连接 SSH 才能取同步清单", "ssh-disconnected")
                    return
                from remote_ssh.service import SSHServiceError

                try:
                    self._send_json(svc.get_engine_sync_manifest())
                except SSHServiceError as exc:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, f"取清单失败(SSH): {exc}", "ssh-disconnected")
                return
            # ── 1107 自愈可见化(11-07-engine-dep-selfheal):Win 引擎插件加载健康图 ──
            if method == "GET" and path == "/comfy/ssh/engine-plugin-health":
                # 引擎日志最新启动段挂件+挂因 + deps-install.log 近期 pip 欠账
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用(paramiko 未装?)", "ssh-unavailable")
                    return
                if not svc.status().get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接——需先连接 SSH 才能取插件健康", "ssh-disconnected")
                    return
                from remote_ssh.service import SSHServiceError

                try:
                    self._send_json(svc.get_engine_plugin_health())
                except SSHServiceError as exc:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, f"取插件健康失败(SSH): {exc}", "ssh-disconnected")
                return
            if method == "POST" and path == "/comfy/ssh/sync-engine":
                # 逐项同步(并集 Q1+强制对齐 Q6;body={items:[名字...],timeoutS?:剩余秒数},整体 10min Q3)
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用(paramiko 未装?)", "ssh-unavailable")
                    return
                if not svc.status().get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接——需先连接 SSH 再同步", "ssh-disconnected")
                    return
                items = payload.get("items")
                if not isinstance(items, list) or not items or any(not isinstance(n, str) or not n.strip() for n in items):
                    self._send_error_json(HTTPStatus.BAD_REQUEST, "同步清单为空或格式不对(items 须为非空名字数组)", "sync-engine-invalid")
                    return
                # 可选 timeoutS(秒,正数):前端逐件单发时带剩余预算,让整体 10min
                # 超时(Q3)跨批次生效(缺省=后端默认 600s 单批口径)
                timeout_s = payload.get("timeoutS")
                if timeout_s is not None and (
                    not isinstance(timeout_s, (int, float))
                    or isinstance(timeout_s, bool)
                    or timeout_s <= 0
                ):
                    self._send_error_json(HTTPStatus.BAD_REQUEST, "timeoutS 须为正数(秒)", "sync-engine-invalid")
                    return
                from remote_ssh.service import SSHServiceError
                from remote_ssh.service_engine_sync import EngineSyncHostMismatch

                # 1221:同步目标必须是当前生效引擎那台——路由把它的主机交给服务层核对
                # (与 /comfy/ssh/torch-info、upgrade-torch 同一取法)
                remote = engine_manager().remote_engine_status()
                remote_url = remote.get("url")
                remote_active = remote.get("source") == "settings" and isinstance(remote_url, str) and bool(remote_url)
                if not remote_active:
                    self._send_error_json(
                        HTTPStatus.CONFLICT,
                        "远端引擎未生效，拒绝经 SSH 同步",
                        "sync-engine-remote-inactive",
                    )
                    return
                remote_host = urlparse(remote_url).hostname
                try:
                    if timeout_s is None:
                        self._send_json(svc.sync_engine(items, expected_host=remote_host))
                    else:
                        self._send_json(
                            svc.sync_engine(items, timeout_s=float(timeout_s), expected_host=remote_host)
                        )
                except EngineSyncHostMismatch as exc:
                    self._send_error_json(
                        HTTPStatus.CONFLICT,
                        f"{exc}——先在下方 SSH 连接里切到这台机器",
                        "sync-host-mismatch",
                    )
                except SSHServiceError as exc:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, f"同步失败(SSH): {exc}", "ssh-disconnected")
                except Exception as exc:
                    self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, f"引擎同步失败: {exc}", "sync-failed")
                return
            if method == "GET" and path == "/comfy/ssh/torch-info":
                mode = (query.get("mode") or [""])[0]
                if mode not in ("local", "remote"):
                    self._send_error_json(HTTPStatus.BAD_REQUEST, "引擎模式 mode 必须为 local 或 remote", "torch-upgrade-invalid")
                    return
                remote = engine_manager().remote_engine_status()
                remote_url = remote.get("url")
                remote_active = remote.get("source") == "settings" and bool(remote_url)
                if mode == "remote" and not remote_active:
                    self._send_error_json(HTTPStatus.CONFLICT, "远端引擎未生效", "torch-upgrade-remote-inactive")
                    return
                if mode == "local":
                    from comfyui.torch_upgrade_local import get_engine_torch_info
                    self._send_json(get_engine_torch_info())
                    return
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用", "ssh-unavailable")
                    return
                remote_host = urlparse(remote_url).hostname if remote.get("source") == "settings" and isinstance(remote_url, str) else None
                self._send_json({**svc.get_engine_torch_info(expected_host=remote_host, expected_url=remote_url), "mode": "remote"})
                return
            if method == "POST" and path == "/comfy/ssh/upgrade-torch":
                from remote_ssh.service import TORCH_TV_MAP

                target = payload.get("target")
                channel = payload.get("channel", "cu132")
                mode = payload.get("mode")
                if mode not in ("local", "remote"):
                    self._send_error_json(HTTPStatus.BAD_REQUEST, "引擎模式 mode 必须为 local 或 remote", "torch-upgrade-invalid")
                    return
                if not isinstance(target, str) or not re.fullmatch(r"\d+\.\d+\.\d+", target) or channel not in ("cu128", "cu130", "cu132"):
                    self._send_error_json(HTTPStatus.BAD_REQUEST, "无效的 PyTorch 版本或 CUDA 通道", "torch-upgrade-invalid")
                    return
                if target not in TORCH_TV_MAP:
                    self._send_error_json(HTTPStatus.BAD_REQUEST, "仅支持 " + " / ".join(TORCH_TV_MAP), "torch-upgrade-invalid")
                    return
                remote = engine_manager().remote_engine_status()
                remote_url = remote.get("url")
                remote_active = remote.get("source") == "settings" and bool(remote_url)
                if mode == "remote" and not remote_active:
                    self._send_error_json(HTTPStatus.CONFLICT, "远端引擎未生效", "torch-upgrade-remote-inactive")
                    return
                if mode == "local":
                    from comfyui.torch_upgrade_local import upgrade_engine_torch
                    try:
                        self._send_json({"jobId": upgrade_engine_torch(target), "mode": "local"})
                    except RuntimeError as exc:
                        self._send_error_json(HTTPStatus.CONFLICT, str(exc), "torch-upgrade-busy")
                    return
                svc = _ssh_service()
                ssh_status = svc.status() if svc is not None else {}
                if not ssh_status.get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接", "ssh-disconnected")
                    return
                remote_host = urlparse(remote_url).hostname if isinstance(remote_url, str) else None
                ssh_host = ssh_status.get("host")
                if remote.get("source") != "settings" or not remote_host or not isinstance(ssh_host, str) or remote_host.casefold() != ssh_host.casefold():
                    self._send_error_json(HTTPStatus.CONFLICT, "当前远端引擎与 SSH 主机不一致，拒绝升级", "torch-upgrade-host-mismatch")
                    return
                try:
                    self._send_json({"jobId": svc.upgrade_engine_torch(target, channel, expected_host=remote_host), "mode": "remote"})
                except RuntimeError as exc:
                    self._send_error_json(HTTPStatus.CONFLICT, str(exc), "torch-upgrade-busy")
                return
            if method == "POST" and path == "/comfy/ssh/restart-engine":
                # 结果弹窗[重启引擎](R3):队列守卫→在跑先停→EngineDurable 拉起→轮询就绪。
                # 可选 body={abandonPromptIds:[单号...]}(1208 晚):允许一并放弃的单号——
                # 队列里只有清单内的单时放行;不带或空数组=队列非空即拒(同旧)。
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用(paramiko 未装?)", "ssh-unavailable")
                    return
                if not svc.status().get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接——需先连接 SSH 再重启", "ssh-disconnected")
                    return
                abandon = payload.get("abandonPromptIds")
                if abandon is not None and (
                    not isinstance(abandon, list)
                    or any(not isinstance(pid, str) or not pid.strip() for pid in abandon)
                ):
                    self._send_error_json(HTTPStatus.BAD_REQUEST, "abandonPromptIds 须为单号字符串数组", "restart-engine-invalid")
                    return
                if abandon:
                    self._send_json(svc.restart_remote_engine(abandon))
                else:
                    self._send_json(svc.restart_remote_engine())
                return
            if method == "GET" and path == "/comfy/ssh/engine-queue":
                # 只读(1209):列远端引擎队列里的单——结果弹窗被队列拦住时列出、
                # 勾选后带 abandonPromptIds 重发。只发探针,不动引擎。
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用(paramiko 未装?)", "ssh-unavailable")
                    return
                if not svc.status().get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接——需先连接 SSH 才能取引擎队列", "ssh-disconnected")
                    return
                from remote_ssh.service import SSHServiceError

                try:
                    self._send_json(svc.list_remote_engine_queue())
                except SSHServiceError as exc:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, f"取引擎队列失败(SSH): {exc}", "ssh-disconnected")
                return

            if method == "POST" and path in ("/comfy/ssh/launch-mystudio", "/comfy/ssh/shutdown-mystudio"):
                svc = _ssh_service()
                if svc is None:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "remote_ssh 模块不可用", "ssh-unavailable")
                    return
                if not svc.status().get("connected"):
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, "SSH 未连接——先在列表点一条连接", "ssh-disconnected")
                    return
                from remote_ssh.service import SSHServiceError

                try:
                    action = svc.launch_remote_mystudio if path.endswith("launch-mystudio") else svc.shutdown_remote_mystudio
                    self._send_json(action())
                except SSHServiceError as exc:
                    self._send_error_json(HTTPStatus.SERVICE_UNAVAILABLE, str(exc), "ssh-action-failed")
                return

            if method == "GET" and path == "/comfy/engine/snapshots":
                self._send_json(engine_manager().list_snapshots())
                return
            if method == "GET" and path == "/comfy/engine/status":
                self._send_json(engine_manager().status())
                return
            if method == "GET" and path == "/comfy/engine/models":
                # 模型库清单(09-10 用户裁定:模型页展示 comfyui/models 真实内容)
                self._send_json(engine_manager().list_models())
                return
            if method == "POST" and path == "/comfy/engine/install":
                self._send_json({"jobId": engine_manager().install_job()})
                return
            if method == "POST" and path == "/comfy/engine/start":
                # 冷启动含 torch 加载(最长 2 分钟),走 job 由前端轮询就绪
                self._send_json({"jobId": engine_manager().start_job()})
                return
            if method == "POST" and path == "/comfy/engine/restart":
                # 1230 R4:引擎「在跑但不健康」时的一键重启——队列不空不碰引擎,停旧(停不掉且
                # 三道闸齐才强停)后走现有启动链;同样走 job 由前端轮询
                self._send_json({"jobId": engine_manager().restart_job()})
                return
            if method == "POST" and path == "/comfy/engine/stop":
                # 用户显式点停止:应用没接管引擎时名下无进程,要先认领再停
                self._send_json(engine_manager().stop(claim_unmanaged=True))
                return
            if method == "POST" and path == "/comfy/engine/update-check":
                self._send_json(engine_manager().update_check())
                return
            if method == "POST" and path == "/comfy/engine/update":
                self._send_json({"jobId": engine_manager().update_job()})
                return
            if method == "POST" and path == "/comfy/engine/reset":
                self._send_json({"jobId": engine_manager().reset_job()})
                return
            if method == "POST" and path == "/comfy/engine/rollback":
                # 一键回滚(更新失败报告携带 snapshotId;缺省回最近一次快照)。
                snapshot_id = str(payload.get("snapshotId") or "")
                if not snapshot_id:
                    snapshots = engine_manager().list_snapshots()
                    if not snapshots:
                        raise EngineOpError("没有可回滚的快照")
                    snapshot_id = str(snapshots[0].get("id") or "")
                self._send_json(engine_manager().rollback_snapshot(snapshot_id))
                return
            if method == "GET" and path == "/comfy/engine/object-info":
                # object_info 摘要(工作流库缺插件检测口径);引擎未跑给 null 不误报。
                # ?class=X → 单类详情(09-08 三期B 通用节点直放的 schema 拉取)。
                engine = engine_manager()
                detail_class = q("class")
                if detail_class:
                    if not engine.is_healthy():
                        self._send_json({"engineOnline": False, "detail": None})
                        return
                    try:
                        from comfyui import execute as comfy_execute

                        self._send_json({"engineOnline": True, "detail": comfy_execute.object_info_detail(detail_class)})
                    except (EngineOpError, OSError, urllib_error.URLError, json.JSONDecodeError) as exc:
                        self._send_json({"engineOnline": False, "error": str(exc), "detail": None})
                    return
                if not engine.is_healthy():
                    self._send_json({"engineOnline": False, "classTypes": None})
                    return
                try:
                    self._send_json({"engineOnline": True, "classTypes": sorted(engine.object_info_names())})
                except (EngineOpError, OSError, urllib_error.URLError, json.JSONDecodeError):
                    self._send_json({"engineOnline": False, "classTypes": None})
                return
            if method == "POST" and path == "/comfy/engine/config":
                # 引擎卡设置区(模型目录/性能档;契约外的补充端点)
                self._send_json(engine_manager().update_config(payload))
                return
            if method == "GET" and path == "/comfy/engine/remote":
                # 设置页「ComfyUI 引擎地址」回显(10-29 D1 终裁;全局机器级)
                self._send_json(engine_manager().remote_engine_status())
                return
            if method == "GET" and path == "/comfy/audio-gen/status":
                # 音乐/音效就绪状态(1216 音乐/音效生成改走引擎):当前引擎有没有
                # MyMusicGen 节点 + 节点自己报的模型状态;只读探测,恒 200,四态看 reason。
                from comfyui import audio_gen_status

                self._send_json(audio_gen_status.probe_engine_audio_gen())
                return
            if method == "POST" and path == "/comfy/engine/remote":
                # 设置页「ComfyUI 引擎地址」写入(空串=恢复本地发现)
                self._send_json(engine_manager().set_remote_engine(payload))
                return
            if method == "GET" and path == "/comfy/engine/probe":
                # 引擎连通探测代理(11-02「测试连接」):渲染层 CSP connect-src 不放行
                # http+局域网 IP,引擎直探改由 sidecar 服务端代理;?url= 可选(缺省=
                # 当前生效引擎)。恒 200,结果看 ok 字段。
                target = (q("url") or "").strip() or engine_manager().remote_engine_status().get("effective", "")
                if not re.match(r"^https?://", target):
                    self._send_json({"ok": False, "url": target, "error": "引擎地址须为 http(s)://主机[:端口] 形态"})
                    return
                try:
                    import urllib.request

                    with urllib.request.urlopen(f"{target.rstrip('/')}/system_stats", timeout=10) as resp:
                        stats = json.loads(resp.read().decode("utf-8", "replace"))
                    s = stats or {}
                    devices = s.get("devices") or [{}]
                    self._send_json(
                        {
                            "ok": True,
                            "url": target,
                            "comfyui_version": s.get("comfyui_version") or (s.get("system") or {}).get("comfyui_version"),
                            "device": _clean_device_name((devices[0] or {}).get("name") if devices else None),
                        }
                    )
                except (OSError, urllib_error.URLError, json.JSONDecodeError) as exc:
                    self._send_json({"ok": False, "url": target, "error": str(exc)})
                return

            if method == "POST" and path == "/comfy/engine/free":
                # 引擎显存释放代理(1112 recavsr-mainline:三采两段拆链的段间动作,
                # Note103 运行法则①):包 engine_health.free_memory(unload_models=
                # True+free_memory=True,短超时吞错恒不抛)。base 与执行链同一真源
                # (comfyui.execute._engine_url → comfyui_bridge.bridge_url,env 覆写
                # →manifest 端口→17598)——段间 /free 必须打在与段A/B 提交相同的
                # 引擎上(含远端 settings 模式)。引擎不可达降级应答(freed=false+
                # engineOnline=false),不 5xx——free 是优化动作不是正确性依赖。
                from comfyui.execute import _engine_url

                from engines.image_engine import engine_health

                base = _engine_url()
                freed = engine_health.free_memory(base)
                self._send_json({"freed": freed, "engineOnline": freed, "url": base})
                return

            # ── 存储位置(09-09 comfyui-frontend-swap 0a:四目录配置/校验/迁移) ──
            if method == "GET" and path == "/comfy/paths":
                self._send_json(engine_manager().paths_status())
                return
            if method == "POST" and path == "/comfy/paths/validate":
                self._send_json(engine_manager().validate_paths(payload))
                return
            if method == "POST" and path == "/comfy/paths/set":
                # 未安装态直接改;已安装抛错指路 migrate
                self._send_json(engine_manager().set_paths(payload))
                return
            if method == "POST" and path == "/comfy/paths/io":
                # 输入/输出目录更改(09-11:可迁出源码目录;引擎须停,改完重启生效)
                self._send_json(engine_manager().set_io_dirs(payload))
                return
            if method == "POST" and path == "/comfy/paths/migrate":
                self._send_json({"jobId": engine_manager().migrate_paths_job(payload)})
                return

            # ── 插件 ──
            if method == "GET" and path == "/comfy/plugins":
                self._send_json({"plugins": pm.list_plugins()})
                return
            if method == "POST" and path == "/comfy/plugins/clean-orphans":
                self._send_json(pm.clean_orphan_plugins())
                return
            if method == "GET" and path == "/comfy/plugins/doctor":
                self._send_json(pm.doctor())
                return
            if method == "POST" and path == "/comfy/plugins/install":
                result = pm.install_plugin_job(
                    str(payload.get("source") or ""), str(payload.get("ref") or ""),
                    dry_run=payload.get("dryRun") is True,
                )
                self._send_json(result)
                return
            if method == "POST" and path.endswith("/update") and path.startswith("/comfy/plugins/"):
                plugin_id = unquote(path[len("/comfy/plugins/"):-len("/update")])
                self._send_json({"jobId": pm.update_plugin_job(plugin_id)})
                return
            if method == "GET" and path.endswith("/references") and path.startswith("/comfy/plugins/"):
                plugin_id = unquote(path[len("/comfy/plugins/"):-len("/references")])
                self._send_json(pm.plugin_references(plugin_id))
                return
            if method == "DELETE" and path.startswith("/comfy/plugins/"):
                plugin_id = unquote(path[len("/comfy/plugins/"):])
                if q("confirm") != "true":
                    # 卸载杀手锏:先给引用清单(哪些工作流在用它),确认由前端做
                    references = pm.plugin_references(plugin_id)
                    self._send_json({"needsConfirmation": True, **references})
                    return
                self._send_json({"jobId": pm.uninstall_plugin_job(plugin_id)})
                return

            # ── 目录搜索(策展 + Registry 合并;离线仅策展) ──
            if method == "GET" and path == "/comfy/catalog/search":
                self._send_json(pm.catalog_search(q("q")))
                return

            # ── 工作流库(纯文件操作组) ──
            if method == "GET" and path == "/comfy/workflows":
                # 11-02 远端接管 S4(H3):远端生效时工作流列表以引擎侧库为准——
                # 本端点是 sidecar 端点,转发远端 sidecar(C4 修正:代理目标≠远端
                # 引擎,是 Windows App 自带同款 sidecar:17595);不可达=诚实错。
                remote_sidecar = _remote_sidecar_base_url()
                if remote_sidecar:
                    self._forward_remote_sidecar_get(remote_sidecar, path, query)
                    return
                # 09-12 workflow-single-open:prefix=路径前缀过滤/light=轻量清单
                # (跳过逐文件解析;海量库性能)。缺省两者皆无=旧行为不变。
                self._send_json(pm.list_workflows(
                    prefix=(q("prefix") or None),
                    light=q("light") in ("1", "true", "yes"),
                ))
                return
            if method == "POST" and path == "/comfy/workflows/import":
                self._send_json(pm.import_workflows(payload.get("files"), overwrite=payload.get("overwrite") is True))
                return
            workflow_prefix = "/comfy/workflows/"
            if path.startswith(workflow_prefix) and path.endswith("/content") and method == "GET":
                self._send_json(pm.read_workflow(unquote(path[len(workflow_prefix):-len("/content")])))
                return
            for action in ("rename", "move", "delete"):
                suffix = f"/{action}"
                if path.startswith(workflow_prefix) and path.endswith(suffix) and method == "POST":
                    workflow_id = unquote(path[len(workflow_prefix):-len(suffix)])
                    if action == "rename":
                        self._send_json(pm.rename_workflow(workflow_id, str(payload.get("name") or "")))
                    elif action == "move":
                        self._send_json(pm.move_workflow(workflow_id, str(payload.get("to") or "")))
                    else:
                        self._send_json(pm.delete_workflow(workflow_id, confirm=payload.get("confirm") is True or q("confirm") == "true"))
                    return

            # ── 任意工作流执行(09-08 二期/三期收官共用;job 化,进度轮询) ──
            if method == "POST" and path == "/comfy/execute":
                from comfyui import execute as comfy_execute

                self._send_json({"jobId": comfy_execute.execute_job(payload)})
                return

            # ── job 取消转发(10-27 H3 双通道硬取消 Q2) ──
            # 停止是清理性操作,取消永不 5xx:除未知 job 404 外一律 200 降级
            # (terminal/not-submitted/engine-unreachable),失败由前端按软停兜底。
            if method == "POST" and path.startswith("/comfy/jobs/") and path.endswith("/cancel"):
                from comfyui import execute as comfy_execute

                job = jobs.get(path[len("/comfy/jobs/"):-len("/cancel")])
                if not job:
                    self._send_error_json(HTTPStatus.NOT_FOUND, "任务不存在或已过期(服务重启会丢失进行中的任务)", "job-not-found")
                    return
                if job.get("status") != "running":
                    self._send_json({"cancelled": False, "reason": "terminal"})
                    return
                result = job.get("result")
                prompt_id = result.get("promptId") if isinstance(result, dict) else None
                if not isinstance(prompt_id, str) or not prompt_id:
                    # 上传段未提交引擎(promptId 未生;JobRegistry 实读形状)
                    self._send_json({"cancelled": False, "reason": "not-submitted"})
                    return
                try:
                    reply = comfy_execute.forward_engine_job_cancel(prompt_id)
                except Exception:  # noqa: BLE001 — 引擎不可达等降级,取消永不 5xx
                    self._send_json({"cancelled": False, "reason": "engine-unreachable"})
                    return
                cancelled = isinstance(reply, dict) and bool(reply.get("cancelled"))
                self._send_json({"cancelled": cancelled, "reason": "forwarded"})
                return

            # ── job 进度(重操作的轮询通道) ──
            if method == "GET" and path.startswith("/comfy/jobs/"):
                job = jobs.get(path.rsplit("/", 1)[-1])
                if job and job.get("kind") == "torch-upgrade":
                    mode = (query.get("mode") or [""])[0]
                    remote = engine_manager().remote_engine_status() if mode == "remote" else {}
                    remote_url = remote.get("url")
                    host = urlparse(remote_url).hostname if remote.get("source") == "settings" and isinstance(remote_url, str) else None
                    origin = job.get("origin_host")
                    if mode not in ("local", "remote") or mode != job.get("mode") or not isinstance(origin, str) or (mode == "local" and origin != "local") or (mode == "remote" and (not host or host.casefold() != origin.casefold())):
                        job = None
                if job:
                    self._send_json(job)
                    return
                self._send_error_json(HTTPStatus.NOT_FOUND, "任务不存在或已过期(服务重启会丢失进行中的任务)", "job-not-found")
                return

            self._send_error_json(HTTPStatus.NOT_FOUND, "Route not found")
        except EngineOpError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc), "comfy-op-error")
        except ValueError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc), "invalid_payload")
        except Exception as exc:  # noqa: BLE001 — 面向前端的大白话兜底
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, f"操作失败: {exc}", "comfy-internal-error")


def _shutdown_signals() -> list:
    """优雅退出信号集(Windows 无 SIGHUP 常量,守卫注册)。

    Windows 上 CTRL_BREAK 与控制台关闭事件都由 CPython 映射成 SIGBREAK;
    SIGBREAK 未装处理器时 CPython 走默认终止(退出码 0xC000013A,锁不释放),
    所以必须把它并进同一优雅收摊路径。
    """
    sigs = [signal.SIGTERM, signal.SIGINT]
    if hasattr(signal, "SIGHUP"):
        sigs.append(signal.SIGHUP)
    if hasattr(signal, "SIGBREAK"):
        sigs.append(signal.SIGBREAK)
    return sigs


def _install_shutdown_signal_handlers(stop_requested, log=print) -> list:
    """把退出信号绑到优雅收摊;单路注册失败不拦其余信号。"""
    installed: list = []

    def _handler(*_args) -> None:
        _handle_shutdown_signal(stop_requested)

    for sig in _shutdown_signals():
        try:
            signal.signal(sig, _handler)
            installed.append(sig)
        except (OSError, ValueError) as exc:  # noqa: BLE001 — 非主线程/平台不支持
            log(f"[image-sidecar] 注册退出信号 {sig!r} 失败: {exc}")
    return installed


def request_runtime_shutdown(log=print) -> None:
    """一次性封禁引擎守卫并唤醒主线程;重复信号不重入管理器单例锁。"""
    global _shutdown_request_started
    with _shutdown_request_lock:
        if _shutdown_request_started:
            _runtime_stop_requested.set()
            return
        _shutdown_request_started = True
    try:
        from comfyui.engine_manager import engine_manager

        engine_manager().request_shutdown()
    except Exception as exc:  # noqa: BLE001 — 封禁失败也必须继续退出
        log(f"[image-sidecar] 退出时封禁引擎守卫失败: {exc}")
    finally:
        _runtime_stop_requested.set()


def _handle_shutdown_signal(stop_requested, log=print) -> None:
    """信号处理器先封禁引擎守卫,再唤醒主线程收摊,避免退出途中重启。"""
    request_runtime_shutdown(log)
    stop_requested.set()


def _wait_for_runtime_shutdown(timeout: float = 30.0) -> tuple[bool, list[str]]:
    if not _runtime_shutdown_complete.wait(timeout):
        return False, ["shutdown-timeout"]
    result = _runtime_shutdown_result
    return result if result is not None else (False, ["shutdown-result-missing"])


def _publish_runtime_shutdown(engine_stopped: bool, events: list[str]) -> None:
    global _runtime_shutdown_result
    _runtime_shutdown_result = (engine_stopped, list(events))
    _runtime_shutdown_complete.set()


def _shutdown_sequence(server, log=print) -> list[str]:
    """先放端口,再停引擎;仅确认停止成功才释放锁,失败保留所有权。"""
    events: list[str] = []
    try:
        server.shutdown()
        server.server_close()
        events.append("port-released")
    except Exception as exc:  # noqa: BLE001 — 收摊路径不因单步失败弃守其余步
        log(f"[image-sidecar] 释放监听端口失败: {exc}")
    engine_stopped = False
    try:
        from comfyui.engine_manager import engine_manager

        result = engine_manager().stop()
        engine_stopped = (
            isinstance(result, dict)
            and result.get("stopped") is True
            and result.get("running") is False
        )
        if engine_stopped:
            events.append("engine-stopped")
        else:
            events.append("engine-stop-failed")
            log("[image-sidecar] 引擎仍存活;保留 engine.lock 与进程所有权,禁止硬杀兜底")
    except Exception as exc:  # noqa: BLE001
        events.append("engine-stop-failed")
        log(f"[image-sidecar] 退出时停引擎失败;保留 engine.lock 与进程所有权: {exc}")
    # 1103 补:SSH 模块干净收摊(keeper/隧道/paramiko 连接显式断,不靠 OS 强杀)
    try:
        from remote_ssh import service as _ssh_service_mod

        _ssh_service_mod.ssh_service().stop()
        events.append("ssh-stopped")
    except Exception as exc:  # noqa: BLE001 — SSH 未配置/未起=幂等空操作
        log(f"[image-sidecar] 退出时停 SSH 失败(不阻断): {exc}")
    if engine_stopped:
        try:
            from comfyui.engine_manager import release_engine_lock

            release_engine_lock()
        except Exception as exc:  # noqa: BLE001
            log(f"[image-sidecar] 退出时释放引擎锁失败: {exc}")
    _publish_runtime_shutdown(engine_stopped, events)
    # 画布 RSS 测量会话:把事件表连同引擎停机结果写进回执文件,并让会话线程收工(会话外空操作)。
    # 回执只是留证:写不出不拖垮收摊。
    try:
        from comfyui import canvas_rss_session

        canvas_rss_session.shutdown_receipt(engine_stopped, events)
    except Exception as exc:  # noqa: BLE001 — 回执写失败不阻断收摊
        log(f"[image-sidecar] 测量会话收摊回执写入失败(不阻断): {exc}")
    return events


def _retain_runtime_ownership(log=print) -> None:
    while True:
        try:
            from comfyui.engine_manager import engine_manager, release_engine_lock

            result = engine_manager().stop()
            if (isinstance(result, dict) and result.get("stopped") is True
                    and result.get("running") is False):
                release_engine_lock()
                return
            log("[image-sidecar] 引擎仍未停止;sidecar 继续持有 engine.lock 并重试")
        except Exception as exc:  # noqa: BLE001
            log(f"[image-sidecar] 停机重试异常;继续持有 engine.lock: {exc}")
        time.sleep(1.0)


def run(host: str = "127.0.0.1", port: int = 17595) -> None:
    global _shutdown_request_started, _runtime_shutdown_result
    _shutdown_request_started = False
    _runtime_shutdown_result = None
    _runtime_stop_requested.clear()
    _runtime_shutdown_complete.clear()
    _shutdown_via_http.clear()
    _shutdown_response_sent.clear()
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"[image-sidecar] listening on http://{host}:{port}", flush=True)
    # serve_forever 挪进工作线程、主线程等信号:信号处理器在主线程执行,
    # 若在 serve_forever 所属线程里调 server.shutdown() 会自死锁。
    _install_shutdown_signal_handlers(_runtime_stop_requested)
    # poll_interval 收紧到 0.1s:收到信号后 shutdown() 最长等一轮轮询才放端口,
    # 默认 0.5s 会撞上 Electron 侧回收器 TERM 后 ~300ms 的端口复验窗,被误升级
    # SIGKILL、废掉整条优雅收摊路径。
    server_thread = threading.Thread(
        target=lambda: server.serve_forever(poll_interval=0.1),
        name="image-sidecar-http", daemon=True)
    server_thread.start()
    # 画布 RSS 测量会话:会话变量存在才起一个守护线程读信箱、写回执(会话外不起线程)。
    # 与下方 SSH 启动钩子同样 fail-open:起不来只打日志,绝不阻断 sidecar 启动。
    try:
        from comfyui import canvas_rss_session

        canvas_rss_session.start_session_thread()
    except Exception as exc:  # noqa: BLE001 — fail-open 到现状
        print(f"[image-sidecar] 测量会话线程未启动(继续常规运行): {exc}", flush=True)
    # 11-03 R5 启动钩子:daemon 线程惰性起 SSH 服务(有 ssh 配置或远端引擎
    # 在才连;paramiko 未装=打印一行不连,fail-open 不拦 sidecar)。
    threading.Thread(target=_ssh_bootstrap, name="remote-ssh-bootstrap", daemon=True).start()
    _runtime_stop_requested.wait()
    print("[image-sidecar] 收到退出信号,收摊:放端口 → 停引擎 → 释放锁", flush=True)
    _shutdown_sequence(server)
    if _shutdown_via_http.is_set():
        _shutdown_response_sent.wait(5.0)
    if _runtime_shutdown_result is None or not _runtime_shutdown_result[0]:
        _retain_runtime_ownership()
    print("[image-sidecar] shutdown complete", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="MYStudio local image generation sidecar")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("MANYING_LOCAL_IMAGE_PORT", "17595")))
    args = parser.parse_args()
    # 冷启动序列第一步:旧家 <userData>/python/comfyui 一次性收编到
    # <userData>/comfyui(09-09 用户裁定;此刻引擎进程必未起,move 安全)
    try:
        from comfyui.manifest import ensure_home_migrated

        ensure_home_migrated()
    except Exception as exc:  # noqa: BLE001 — 迁移失败不拦 sidecar 起服
        print(f"[image-sidecar] home migration skipped: {exc}", flush=True)
    run(args.host, args.port)


if __name__ == "__main__":
    main()
