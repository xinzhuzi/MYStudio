"""ComfyUI REST bridge for versioned, repository-owned image workflows.

The bridge deliberately has no local model loading.  It only talks to an
already-running ComfyUI instance and fails closed when its template contract
or response contract is not met.
"""
from __future__ import annotations

import base64
import copy
import json
import math
import os
import re
import time
import uuid
from pathlib import Path
from typing import Any
from urllib import error, parse, request

MODEL_NAME = "comfyui-bridge"
LAYOUT = "comfyui-bridge"
SUPPORTS_REFERENCE = True
SUPPORTS_MULTI_REFERENCE = True

SPEC = {
    "label": "ComfyUI 桥接（多参考编辑）",
    "repo_id": "ComfyUI 服务(本机)",
    "repo_ids": ("ComfyUI 服务(本机)",),
    "size_mb": 0,
    "license": "本机 ComfyUI 配置",
    "steps": 8,
    "description": "连接已运行的 ComfyUI，支持仓内白名单工作流和最多四张参考图",
    "layout": LAYOUT,
}

ASPECT_RATIOS = {
    "1:1": (1024, 1024), "16:9": (1152, 640), "9:16": (640, 1152),
    "4:3": (1072, 808), "3:4": (808, 1072),
}
# 09-14 三次修订(用户裁定:正途归位):桥模板并入漫影静态库真源
# comfyui/workflows/ 按域分类(krea2/1_文生图·2_图生图·3_改图),
# 此目录不再有独立 workflows/——模板按文件名全库检索,分类挪动零映射。
_WORKFLOWS_DIR = Path(__file__).resolve().parents[2] / "comfyui" / "workflows"
_REQUIRED_TEMPLATES = ("krea2_t2i", "krea2_edit_ref", "krea2_nsfw_pro", "krea2_uncloth_instruct")
# P2: Krea2 缺模型期间暂停执行，保留模板供查看和契约检查。
_PAUSED_TEMPLATE_FILES = frozenset({
    "krea2-t2i.json", "krea2-edit-ref.json", "krea2-nsfw-pro.json",
    "krea2-uncloth-instruct.json", "krea2-daojie-t2i.json", "krea2-daojie-i2i.json",
    "t2i.json", "t2i-fast.json",
})


def _version_tuple(value: Any) -> tuple[int, ...]:
    numbers = re.findall(r"\d+", str(value))
    return tuple(int(number) for number in numbers[:3]) or (0,)


# ── 缺插件预检(09-09,ComfyUI Manager「Install Missing Custom Nodes」语义) ──
# 提交前对 /object_info 差分:缺的节点类映射到策展包名,大白话指路安装,
# 不让 ComfyUI 的原始 node_errors JSON 糊用户一脸。
_OBJECT_INFO_TTL_S = 60.0
_object_info_cache: tuple[float, frozenset[str]] | None = None


def graph_node_classes(graph: dict[str, Any]) -> list[str]:
    """图里引用的全部节点类名(保序去重;坏节点条目跳过)。"""
    classes: list[str] = []
    for node in graph.values():
        if isinstance(node, dict) and isinstance(node.get("class_type"), str):
            if node["class_type"] not in classes:
                classes.append(node["class_type"])
    return classes


def curated_node_class_packs(curated: list[dict[str, Any]] | None = None) -> dict[str, str]:
    """策展包 provides 映射:节点类 → 包中文名(装哪个包能补上这个节点)。"""
    if curated is None:
        try:
            from comfyui import plugin_manager as _pm

            curated = _pm.load_curated()
        except Exception:  # 策展清单读不到不阻塞生成主链
            curated = []
    mapping: dict[str, str] = {}
    for entry in curated:
        pack_name = str(entry.get("name") or entry.get("id") or "")
        for node_class in entry.get("provides") or []:
            if isinstance(node_class, str) and node_class:
                mapping.setdefault(node_class, pack_name)
    return mapping


def missing_nodes_message(missing: list[str], class_packs: dict[str, str]) -> str | None:
    """缺节点 → 大白话指路(全齐返回 None;包名取策展映射,映射不到给通用指引)。"""
    if not missing:
        return None
    packs: list[str] = []
    for node_class in missing:
        pack = class_packs.get(node_class)
        if pack and pack not in packs:
            packs.append(pack)
    head = "、".join(missing[:6])
    if packs:
        hint = f"装「{'」和「'.join(packs)}」就能补上"
    else:
        hint = "到 生态插件 里搜索对应插件,或用高级安装填它的 git 地址"
    return f"缺自定义节点:{head}——引擎还没装对应的插件。{hint}(设置→本地配置→ComfyUI 图像引擎→生态插件),装完等它自动重启完成再试。"


def _available_node_classes() -> frozenset[str]:
    """引擎 /object_info 类名集(60s 缓存;拉不到=引擎不可达,交由上游报错)。"""
    global _object_info_cache
    now = time.monotonic()
    if _object_info_cache and now - _object_info_cache[0] < _OBJECT_INFO_TTL_S:
        return _object_info_cache[1]
    info = _http_json("GET", f"{bridge_url()}/object_info", timeout=30)
    names = frozenset(info.keys()) if isinstance(info, dict) else frozenset()
    _object_info_cache = (now, names)
    return names


def invalidate_object_info() -> None:
    """清空 object_info 类名缓存(10-29 T10①/G9;公开口,调用方勿直捅私变量)。

    设置页切换「ComfyUI 引擎地址」后由 engine_manager.set_remote_engine 调用:
    同进程(sidecar)的 60s TTL 缓存若不清,切换后首个提交仍按旧引擎的节点
    清单做缺插件预检(旧引擎少插件=误报缺节点,多插件=漏报)。仅清缓存,
    下次 _available_node_classes() 以新 base 重新拉取。
    """
    global _object_info_cache
    _object_info_cache = None


def _warn_if_version_below_min(stats: dict[str, Any], template: dict[str, Any]) -> None:
    minimum = template.get("comfyuiVersionMin")
    actual = stats.get("comfyui_version")
    if minimum and actual and _version_tuple(actual) < _version_tuple(minimum):
        print(
            f"[image-sidecar] comfyui-bridge: ComfyUI {actual} is below template minimum {minimum}; continuing for compatibility",
            flush=True,
        )


def remote_engine_url_from_settings() -> str | None:
    """设置页「ComfyUI 引擎地址」(10-29 D1 终裁)读取。

    真源 = App 家 comfyui/remote-engine.json 的 {"url": "http://host:port"};
    全局机器级配置(引擎路由是环境事实,非项目属性),由 sidecar
    POST /comfy/engine/remote 写入。缺文件/空串/解析失败=未配置(None),
    逐字节走本地发现,存量行为零变化。

    10-29 T15/G10:文件损坏(非法 JSON/非对象形态)时 sidecar 日志留一行告警
    再回本地——行为仍是静默回退,只补可观测(手工编辑坏文件不再无声无息)。
    """
    # 延迟 import 同 bridge_url 本体:krea2 链零额外加载
    from comfyui.manifest import comfy_home
    try:
        data = json.loads((comfy_home() / "remote-engine.json").read_text(encoding="utf-8"))
    except OSError:
        return None  # 缺文件=未配置(常态,静默)
    except json.JSONDecodeError:
        print("[comfyui-bridge] remote-engine.json 损坏,已忽略并回本地发现", flush=True)
        return None
    if not isinstance(data, dict):
        # 顶层数组/字符串等非对象形态:同判损坏(旧实现此处会 AttributeError 炸调用链)
        print("[comfyui-bridge] remote-engine.json 损坏,已忽略并回本地发现", flush=True)
        return None
    url = str(data.get("url") or "").strip().rstrip("/")
    return url or None


def bridge_url() -> str:
    # 发现顺序(10-29 D1 终裁后;design=trellis 10-29-dual-mystudio-control-arch §九):
    # ① 设置页「ComfyUI 引擎地址」(remote-engine.json;用户 UI 显式意图,最高)
    # ② MYSTUDIO_COMFYUI_BRIDGE_URL 覆写(部署/自动化测试不改桥契约)
    # ③ 自管实例实际端口(userData/comfyui/manifest.json 的 engine.port)
    # ④ 回落 17598(存量 Krea2 链过渡;未装引擎时仍指向本机已有服务)
    settings_url = remote_engine_url_from_settings()
    if settings_url:
        return settings_url
    override = os.environ.get("MYSTUDIO_COMFYUI_BRIDGE_URL")
    if override:
        return override.rstrip("/")
    # 延迟 import:comfy_manifest 零三方依赖,krea2 调用链行为零变化
    from comfyui import manifest as comfy_manifest
    port = comfy_manifest.recorded_port()
    if port:
        return f"http://127.0.0.1:{port}"
    return "http://127.0.0.1:17598"


def _pipeline_error(code: str, message: str) -> Exception:
    # Deferred import prevents an engines -> pipeline import cycle at startup.
    from image_gen.pipeline import PipelineError
    return PipelineError(code, message)


def _url_origin(url: str) -> str:
    """url → scheme://netloc(错误文案展示用;解析失败回退原串)。"""
    try:
        parts = url.split("/", 3)
        return parts[0] + "//" + parts[2]
    except (IndexError, AttributeError):
        return url


def _http_json(method: str, url: str, payload: dict[str, Any] | None = None, timeout: float = 2) -> dict[str, Any]:
    from comfyui import canvas_rss_session

    if canvas_rss_session.dispatch_sealed(method, url):
        # 画布 RSS 测量会话:派发口封住(判别式同下方 /prompt 400 透传那一句),
        # 不发网络请求;GET /prompt 与其他路由照常
        raise _pipeline_error("canvas-rss-sealed", canvas_rss_session.DISPATCH_SEALED_MESSAGE)
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    req = request.Request(url, data=data, headers=headers, method=method)
    try:
        with request.urlopen(req, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except error.HTTPError as exc:
        if exc.code == 404 and method.upper() == "GET" and "/history/" in url:
            # A prompt can be submitted before ComfyUI has materialized its
            # history entry.  Treat that short window as queued, not offline.
            return {}
        # ComfyUI reports workflow/node validation failures as HTTP 400 with
        # a JSON body; preserve it so generate() can map node_errors to the
        # bridge-execution-failed contract instead of hiding it as unreachable.
        if method.upper() == "POST" and url.rstrip("/").endswith("/prompt"):
            try:
                return json.loads(exc.read().decode("utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                pass
        raise _pipeline_error("bridge-unreachable", f"ComfyUI 引擎不可达({_url_origin(url)})——远程地址请检查对端引擎/网络,本机请先打开它再试") from exc
    except (error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise _pipeline_error("bridge-unreachable", f"ComfyUI 引擎不可达({_url_origin(url)})——远程地址请检查对端引擎/网络,本机请先打开它再试") from exc


def _decode_reference(reference_b64: str) -> bytes:
    raw = reference_b64.split(",", 1)[-1] if reference_b64.startswith("data:") else reference_b64
    try:
        return base64.b64decode(raw, validate=True)
    except ValueError as exc:
        raise _pipeline_error("bridge-execution-failed", "参考图数据无效") from exc


def _upload_image(url: str, reference_b64: str, filename: str, timeout: float = 20) -> dict[str, Any]:
    boundary = f"----mystudio-{uuid.uuid4().hex}"
    image = _decode_reference(reference_b64)
    body = b"".join((
        f"--{boundary}\r\n".encode(),
        f'Content-Disposition: form-data; name="image"; filename="{filename}"\r\n'.encode(),
        b"Content-Type: image/png\r\n\r\n", image, b"\r\n",
        f"--{boundary}--\r\n".encode(),
    ))
    req = request.Request(url, data=body, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"}, method="POST")
    try:
        with request.urlopen(req, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except (error.URLError, error.HTTPError, TimeoutError, json.JSONDecodeError) as exc:
        raise _pipeline_error("bridge-unreachable", f"ComfyUI 引擎不可达({_url_origin(url)})——远程地址请检查对端引擎/网络,本机请先打开它再试") from exc


def _fetch_bytes(url: str, timeout: float = 30) -> bytes:
    try:
        with request.urlopen(url, timeout=timeout) as response:
            return response.read()
    except (error.URLError, error.HTTPError, TimeoutError) as exc:
        raise _pipeline_error("bridge-execution-failed", "ComfyUI 输出图片读取失败") from exc


def _template_path(name: str) -> Path:
    # 09-18 用户裁定:MY- 前缀废弃,文件名=API 面 id 去前缀+下划线转连字符
    # (manying_t2i → t2i.json;krea2_t2i → krea2-t2i.json);归位静态库后按名
    # 全库检索(_WORKFLOWS_DIR 下唯一),无命中返回不存在路径→load_template 报缺失
    file_id = name[len("manying_"):] if name.startswith("manying_") else name
    hits = sorted(_WORKFLOWS_DIR.rglob(f"{file_id.replace('_', '-')}.json"))
    return hits[0] if hits else _WORKFLOWS_DIR / f"{file_id.replace('_', '-')}.json"


def require_template_available(name: str) -> None:
    """按桥接模板实际文件名执行暂停检查，各分发路径共用。"""
    if _template_path(name).name.casefold() in _PAUSED_TEMPLATE_FILES:
        raise _pipeline_error("bridge-template-paused", f"Krea2 模型缺失，已暂停此工作流：{name}")


def require_generation_template(template: str | None, has_reference: bool, use_lora: bool) -> str:
    """按点名、参考图、LoRA、文生图的优先级选模板，并在接触引擎前执行暂停检查。"""
    if isinstance(template, str) and template:
        name = template
    elif has_reference:
        name = "krea2_edit_ref"
    elif use_lora:
        name = "krea2_nsfw_pro"
    else:
        name = "krea2_t2i"
    require_template_available(name)
    return name


def load_template(name: str) -> dict[str, Any]:
    try:
        template = json.loads(_template_path(name).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise _pipeline_error("bridge-template-missing", f"ComfyUI 工作流模板不可用: {name}") from exc
    if template.get("schemaVersion") != 1 or not isinstance(template.get("graph"), dict) or not isinstance(template.get("inputs"), dict):
        raise _pipeline_error("bridge-template-missing", f"ComfyUI 工作流模板格式无效: {name}")
    for key, binding in template["inputs"].items():
        bindings = binding if key == "references" else [binding]
        if not isinstance(bindings, list):
            bindings = [bindings]
        for item in bindings:
            node = template["graph"].get(str(item.get("node"))) if isinstance(item, dict) else None
            expected_class = item.get("class_type") if isinstance(item, dict) else None
            if (
                not isinstance(node, dict)
                or not node.get("class_type")
                or not isinstance(node.get("inputs"), dict)
                or not item.get("field")
                or not isinstance(expected_class, str)
                or node.get("class_type") != expected_class
            ):
                raise _pipeline_error("bridge-template-missing", f"ComfyUI 工作流节点缺失: {name}:{key}")
    if not any(node.get("class_type") == "SaveImage" for node in template["graph"].values() if isinstance(node, dict)):
        raise _pipeline_error("bridge-template-missing", f"ComfyUI 工作流缺少 SaveImage: {name}")
    return template


def _set_input(graph: dict[str, Any], binding: dict[str, str], value: Any) -> None:
    graph[str(binding["node"])]["inputs"][binding["field"]] = value


def instantiate_template(template: dict[str, Any], prompt: str, negative_prompt: str | None, steps: int, seed: int | None, aspect_ratio: str, reference_names: list[str], model_file: str | None = None) -> dict[str, Any]:
    graph = copy.deepcopy(template["graph"])
    bindings = template["inputs"]
    width, height = ASPECT_RATIOS.get(aspect_ratio, ASPECT_RATIOS["1:1"])
    values = {"prompt": prompt, "negative_prompt": negative_prompt or "", "steps": steps, "width": width, "height": height}
    if seed is not None:
        values["seed"] = seed
    if model_file:
        # 09-11 漫影专属生图:模型下拉选中的主模型文件注入 UNETLoader
        # (仅 manying_t2i 模板声明了该绑定;其余模板无此键=零影响)
        values["model_file"] = model_file
    for name, value in values.items():
        if name in bindings:
            _set_input(graph, bindings[name], value)
    for index, binding in enumerate(bindings.get("references", [])):
        slot = binding.get("slot", index)
        if isinstance(slot, int) and 0 <= slot < len(reference_names):
            _set_input(graph, binding, reference_names[slot])
    if template.get("name") == "qwen21_道劫_i2i_api":
        # 1116 §五.4 三槽手术随刀:模板常驻三参考链([11]/[17]→4015.images.image_2、
        # [12]/[18]→image_3,画布版逐字移植);按请求张数剪链=与画布旁路等价
        # (10-21 先例:未入槽的链+编码器槽物理摘除,悬空 LoadImage/官方示例图名
        # 永不进引擎校验)——1 张剪二/三链,2 张剪三链,3 张全留(App 渠道与
        # 批量脚本同享)
        if len(reference_names) < 3:
            for node_id in ("12", "18"):
                graph.pop(node_id, None)
            graph.get("4015", {}).get("inputs", {}).pop("images.image_3", None)
        if len(reference_names) < 2:
            for node_id in ("11", "17"):
                graph.pop(node_id, None)
            graph.get("4015", {}).get("inputs", {}).pop("images.image_2", None)
    if len(reference_names) < 2 and template.get("name") == "krea2_edit_ref":
        # The second Krea2 reference path is optional.  Remove its whole
        # LoadImage → scale → VAE chain for single-reference requests so an
        # empty LoadImage widget can never reach ComfyUI validation.
        for node_id in ("46", "52", "53"):
            graph.pop(node_id, None)
        for node_id in ("34", "36"):
            graph.get(node_id, {}).get("inputs", {}).pop("image_b", None)
        graph.get("35", {}).get("inputs", {}).pop("source_latent_b", None)
        graph.get("35", {}).get("inputs", {}).pop("source_image_b", None)
    return graph


def _template_status() -> dict[str, Any]:
    missing: list[str] = []
    for name in _REQUIRED_TEMPLATES:
        try:
            load_template(name)
        except Exception:
            missing.append(name)
    return {"ready": not missing, "missing": missing, "snapshot_dirs": {}}


def resolve_big_files(models_dir: Path | None = None, cache_dir: Path | None = None) -> dict[str, Any] | None:
    try:
        stats = _http_json("GET", f"{bridge_url()}/system_stats")
    except Exception:
        return None
    version = stats.get("comfyui_version") or stats.get("system", {}).get("comfyui_version")
    # 10-29 T15/G3:GPU 名透传——system_stats 直读 devices[].name 首个(设置页
    # 探活文案「ComfyUI x.y · GPU名」);无 devices/空名=不带键,消费方容错。
    devices = stats.get("devices")
    gpu_name = ""
    if isinstance(devices, list) and devices and isinstance(devices[0], dict):
        gpu_name = str(devices[0].get("name") or "").strip()
    resolved = {"source": "comfyui-service", "cache_dir": bridge_url(), "size_mb": 0, "comfyui_version": str(version or "unknown")}
    if gpu_name:
        resolved["gpu_name"] = gpu_name
    return resolved


def find_cached(models_dir: Path | None = None, cache_dir: Path | None = None) -> dict[str, Any] | None:
    resolved = resolve_big_files(models_dir, cache_dir)
    if not resolved:
        return None
    host = parse.urlparse(bridge_url()).netloc
    return {"repo_id": f"comfyui-service:{host}", "cache_dir": resolved["cache_dir"], "repo_cache_dir": resolved["cache_dir"], "size_mb": 0}


def small_pieces_status(*_args: Any, **_kwargs: Any) -> dict[str, Any]:
    return _template_status()


def fetch_small_pieces(*_args: Any, **_kwargs: Any) -> dict[str, Any]:
    return _template_status()


def _history_output(history: dict[str, Any], prompt_id: str) -> tuple[str, dict[str, Any] | None]:
    entry = history.get(prompt_id)
    if not isinstance(entry, dict):
        return "pending", None
    status = entry.get("status", {})
    state = status.get("status_str")
    if state == "error":
        detail = str(status.get("messages", "ComfyUI 执行失败"))[:500]
        raise _pipeline_error("bridge-execution-failed", f"ComfyUI 执行失败: {detail}")
    if state != "success":
        return "pending", None
    for output in entry.get("outputs", {}).values():
        images = output.get("images", []) if isinstance(output, dict) else []
        if images:
            return "success", images[0]
    return "success", None


def _is_local_engine_base(base: str) -> bool:
    """base 是否本机引擎(comfyui.execute._is_local_base 同款判定:
    127.0.0.1/localhost/::1;跨包不复用私有名,语义单源见 execute.py)。"""
    host = (parse.urlparse(base).hostname or "").lower()
    return host in ("127.0.0.1", "localhost", "::1")


def generate(prompt: str, aspect_ratio: str, negative_prompt: str | None, steps: int, seed: int | None, reference_b64: str | None = None, **ctx: Any) -> str:
    from image_gen.pipeline import is_generation_cancelled

    def check_cancelled(prompt_id: str | None = None) -> None:
        if not is_generation_cancelled():
            return
        if prompt_id:
            try:
                _http_json("POST", f"{bridge_url()}/api/jobs/{parse.quote(prompt_id, safe='')}/cancel", {}, timeout=5)
            except Exception:
                pass  # Local cancellation remains authoritative if cleanup fails.
        raise _pipeline_error("generation-cancelled", "已停止")

    check_cancelled()
    references = list(ctx.get("reference_images_b64") or ([] if not reference_b64 else [reference_b64]))[:4]
    use_lora = bool(ctx.get("use_lora"))
    forced_template = ctx.get("template")
    template_name = require_generation_template(forced_template, bool(references), use_lora)
    # 引擎前置门(10-29 D1 收账·H3 盲投修复):最终 base 非本机=远端模式——
    # 不拉本地引擎,改远端可达探测(GET {base}/system_stats 经 _http_json 可
    # mock 层,先例 resolve_big_files;2xx=可达,异常/非 2xx→fail-fast);
    # 本机=存量按需启动(09-08 补口)零变化,未装则回落 17598。
    gate_base = bridge_url()
    if _is_local_engine_base(gate_base):
        from comfyui import engine_manager as _em
        try:
            _em.engine_manager().ensure_engine_ready()
        except _em.EngineOpError as exc:
            raise _pipeline_error("engine-start-failed", str(exc)) from exc
    else:
        try:
            _http_json("GET", f"{gate_base}/system_stats")
        except Exception as exc:
            raise _pipeline_error(
                "bridge-unreachable",
                f"远端引擎不可达: {gate_base}——请检查对端引擎是否已启动/网络可达,"
                "或到 设置→本地配置 清除远端地址恢复本地引擎",
            ) from exc
    check_cancelled()
    stats = resolve_big_files()
    if not stats:
        raise _pipeline_error("bridge-unreachable", "ComfyUI 没在运行，请先打开它再试")
    if not (isinstance(forced_template, str) and forced_template) and references and use_lora:
        print("[image-sidecar] comfyui-bridge: use_lora 在编辑流中被忽略(参考图优先)", flush=True)
    # 无参考图可跑的纯文生图模板白名单(manying_t2i 09-11 漫影专属生图;
    # manying_t2i_fast 09-12 Krea2 加速档;其余点名模板编辑流需要参考图)
    if template_name not in ("krea2_t2i", "krea2_nsfw_pro", "manying_t2i", "manying_t2i_fast", "krea2_daojie_t2i") and not references:
        raise _pipeline_error("bridge-template-missing", f"模板需要参考图: {template_name}")
    template = load_template(template_name)
    _warn_if_version_below_min(stats, template)
    uploaded = []
    for image in references:
        check_cancelled()
        response = _upload_image(
            f"{bridge_url()}/upload/image",
            image,
            f"mystudio-bridge-{uuid.uuid4().hex[:8]}.png",
        )
        name = response.get("name")
        if not isinstance(name, str) or not name:
            raise _pipeline_error("bridge-execution-failed", "ComfyUI 未返回参考图文件名")
        subfolder = response.get("subfolder") or ""
        uploaded.append(f"{subfolder}/{name}" if subfolder else name)
    checkpoint = ctx.get("checkpoint")
    graph = instantiate_template(
        template, prompt, negative_prompt, steps, seed, aspect_ratio, uploaded,
        model_file=checkpoint if isinstance(checkpoint, str) else None)
    from comfyui.qi21_upscale import guard_upscale_graph
    try:
        graph = guard_upscale_graph(
            graph, mode=ctx.get("upscale_mode"), asset_kind=ctx.get("asset_kind"))
    except ValueError as exc:
        raise _pipeline_error("invalid-upscale-mode", str(exc)) from exc
    # 缺插件预检(09-09):差分后再提交,缺类直接大白话指路策展包。
    # 引擎中途失联时 _http_json 自带 bridge-unreachable 报错,不另包一层。
    message = missing_nodes_message(
        [cls for cls in graph_node_classes(graph) if cls not in _available_node_classes()],
        curated_node_class_packs(),
    )
    if message:
        raise _pipeline_error("bridge-missing-nodes", message)
    check_cancelled()
    # 退化防线接线(blank-gate-1024 §6):提交前处置(/free/重启,默认仅记日志);
    # 桶键=模板+checkpoint——同桶换模型步时差可达 3×+,分桶防互染
    bucket = template_name + "|" + (checkpoint if isinstance(checkpoint, str) else "")
    submit_started = time.time()  # 墙钟回落基准(测试 mock 只钉 monotonic;墙钟语义本就是客户端时钟)
    from . import engine_health
    engine_health.pre_submit(bridge_url())
    client_id = str(uuid.uuid4())
    submitted = _http_json("POST", f"{bridge_url()}/prompt", {"prompt": graph, "client_id": client_id}, timeout=20)
    prompt_id = submitted.get("prompt_id")
    if not isinstance(prompt_id, str) or not prompt_id.strip():
        if submitted.get("node_errors"):
            raise _pipeline_error("bridge-execution-failed", f"ComfyUI 拒绝工作流: {str(submitted['node_errors'])[:500]}")
        raise _pipeline_error("bridge-execution-failed", "ComfyUI 未返回任务编号")
    if submitted.get("node_errors"):
        print(f"[image-sidecar] comfyui-bridge: 任务 {prompt_id} 部分输出校验失败,继续跟踪已接受输出: {str(submitted['node_errors'])[:500]}", flush=True)
    try:
        timeout_s = float(os.environ.get("MYSTUDIO_COMFYUI_BRIDGE_TIMEOUT_S", "1500"))
    except (TypeError, ValueError, OverflowError):
        timeout_s = 1500.0
    if not math.isfinite(timeout_s) or timeout_s <= 0:
        timeout_s = 1500.0
    deadline = time.monotonic() + timeout_s
    from image_gen.pipeline import PipelineError as _PipelineError

    def _record(ok: bool, history_entry: dict | None = None) -> None:
        # 成功=喂锚定基线;失败(ok=False)只记不判(§6-③)
        engine_health.record_shot(bucket=bucket, steps=steps, history_entry=history_entry,
                                  wall_s=time.time() - submit_started, ok=ok)

    try:
        while time.monotonic() < deadline:
            check_cancelled(prompt_id)
            try:
                history = _http_json("GET", f"{bridge_url()}/history/{prompt_id}", timeout=5)
            except Exception:
                check_cancelled(prompt_id)
                raise
            check_cancelled(prompt_id)
            state, image = _history_output(history, prompt_id)
            if state == "success":
                if not image:
                    raise _pipeline_error("bridge-no-output", "ComfyUI 已完成但没有输出图片")
                query = parse.urlencode({"filename": image["filename"], "subfolder": image.get("subfolder", ""), "type": image.get("type", "output")})
                try:
                    content = _fetch_bytes(f"{bridge_url()}/view?{query}")
                except Exception:
                    check_cancelled(prompt_id)
                    raise
                check_cancelled(prompt_id)
                _record(True, history.get(prompt_id) if isinstance(history, dict) else None)
                return base64.b64encode(content).decode("ascii")
            time.sleep(1)
    except _PipelineError:
        _record(False)
        raise
    _record(False)  # 超时路径:引擎侧跑了整段超时预算,步时信号同样只记不判
    check_cancelled(prompt_id)
    try:
        _http_json("POST", f"{bridge_url()}/api/jobs/{parse.quote(prompt_id, safe='')}/cancel", {}, timeout=5)
    except Exception:
        # Interrupt is cleanup-only.  A ComfyUI instance may reject it after
        # the job has already left the queue; the timeout contract remains
        # authoritative for the caller.
        pass
    raise _pipeline_error("bridge-timeout", "ComfyUI 生成超时，请检查队列后重试")
