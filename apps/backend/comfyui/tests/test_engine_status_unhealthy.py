# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""1227 Windows 显卡上下文坏死:status 把「没在跑」与「在跑但不健康」分开报。

实录(任务 12-27-win-engine-dead-cuda-unadoptable):显卡驱动超时复位后引擎进程还在、
端口照常应答,只有要用显卡的 /system_stats 一律 HTTP 500(引擎日志
torch.AcceleratorError: CUDA error: unknown error)。改前 status 只认 is_healthy 的布尔
——这与「没在跑」是同一个读数(state=stopped):画布落「ComfyUI 已就绪 [启动 ComfyUI]」,
手动启动与静默确保都走「先停旧再重启」且每次倒在停旧上,界面没有一句说明出了什么事。

改后:status 的健康探走 health_reading——同一发 /system_stats,多带一个失败形态:
5xx → system_stats_http_error、2xx 非 JSON/非对象 → system_stats_bad_json = 在跑但
不健康(state=unhealthy);拒连/超时/4xx 一律照旧 stopped。请求数不变(每次 status 只
打一发 /system_stats:多一发就多一段引擎日志堆栈),原因码是稳定短码、不带报错原文。
全部桩替身(_get_json 按口分流),零网络。
"""
from __future__ import annotations

import json
from urllib import error

from comfyui import bridge_contract
from comfyui import engine_manager as em
from comfyui import manifest as cm
from comfyui.engine_manager import EngineManager

PORT = 17600
STATS_URL = f"http://127.0.0.1:{PORT}/system_stats"
QUEUE_URL = f"http://127.0.0.1:{PORT}/queue"
HEALTHY_STATS = {"system": {"os": "nt"}, "devices": [{"name": "cuda:0", "type": "cuda"}]}
EMPTY_QUEUE = {"queue_running": [], "queue_pending": []}


def _plant_installed_engine(tmp_path, monkeypatch) -> None:
    """已装引擎的家:账本带版本+端口,源码目录一棵小树(照 hardening 口径)。"""
    home = tmp_path / "comfyui"
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
    cm.mutate_manifest(lambda m: m.update({"engine": {"version": "v0.9.2", "port": PORT}}))
    src = cm.engine_source_dir()
    src.mkdir(parents=True, exist_ok=True)
    (src / "main.py").write_text("print('engine')\n", encoding="utf-8")


def _http_error(url: str, code: int) -> error.HTTPError:
    # 实录原文(500):「Internal Server Error — Server got itself in trouble」
    return error.HTTPError(url, code, "Internal Server Error", {}, None)


def _refused() -> error.URLError:
    return error.URLError(ConnectionRefusedError(111, "Connection refused"))


def _route(monkeypatch, *, stats, queue=EMPTY_QUEUE) -> list[str]:
    """_get_json 认 /system_stats 与 /queue 两种应答(后者只在不健康读数后为「重启引擎」
    按钮的队列闸多发一发,1230 R4),并记下每一次探测打到的口。"""
    hits: list[str] = []

    def fake_get_json(url: str, timeout: float = 5.0):
        hits.append(url)
        if url == QUEUE_URL:
            if isinstance(queue, Exception):
                raise queue
            return queue
        assert url == STATS_URL, f"意外的探测口: {url}"
        if isinstance(stats, Exception):
            raise stats
        return stats

    monkeypatch.setattr(em, "_get_json", fake_get_json)
    return hits


class TestStatusUnhealthy:
    def test_system_stats_http_500_reports_unhealthy(self, tmp_path, monkeypatch):
        """实录主案:/system_stats 应答 500 → 在跑但不健康,不再是 stopped。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        hits = _route(monkeypatch, stats=_http_error(STATS_URL, 500))
        status = EngineManager().status()

        assert status["state"] == "unhealthy"
        assert status["running"] is False  # 对应用不可用:画布不得按「在跑」去连
        assert status["unhealthyReason"] == "system_stats_http_error"
        assert status["port"] == PORT
        # 判不健康不加确认探(只这一发 /system_stats);其后那一发 /queue 是 1230 R4 给
        # 「重启引擎」按钮读队列用的(纯 GET,不碰显卡)
        assert hits == [STATS_URL, QUEUE_URL]
        assert status["queueState"] == "empty"

    def test_system_stats_non_json_reports_unhealthy(self, tmp_path, monkeypatch):
        """/system_stats 应答不是 JSON(2xx 非 JSON)同样是在跑但不健康。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        _route(monkeypatch, stats=json.JSONDecodeError("Expecting value", "<html>", 0))
        status = EngineManager().status()

        assert status["state"] == "unhealthy"
        assert status["unhealthyReason"] == "system_stats_bad_json"

    def test_system_stats_non_object_json_reports_unhealthy(self, tmp_path, monkeypatch):
        """2xx 是 JSON 但不是对象(形状不像 ComfyUI 的 system_stats):同 bad_json。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        _route(monkeypatch, stats=[1, 2, 3])
        status = EngineManager().status()

        assert status["state"] == "unhealthy"
        assert status["unhealthyReason"] == "system_stats_bad_json"

    def test_connection_refused_still_reports_stopped(self, tmp_path, monkeypatch):
        """没在跑(拒连):照旧 stopped、无原因码——两种情形不再同一个读数。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        hits = _route(monkeypatch, stats=_refused())
        status = EngineManager().status()

        assert status["state"] == "stopped"
        assert status["running"] is False
        assert status["unhealthyReason"] is None
        assert hits == [STATS_URL]

    def test_client_error_status_still_reports_stopped(self, tmp_path, monkeypatch):
        """4xx(口上是别的服务/要鉴权,如本机侧车占着 17600 时的 403):不算不健康,
        照旧按没在跑上报——本机实弹:侧车在 17600 上对任何路径都回 403。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        _route(monkeypatch, stats=_http_error(STATS_URL, 403))
        status = EngineManager().status()

        assert status["state"] == "stopped"
        assert status["unhealthyReason"] is None

    def test_healthy_engine_reports_running_without_unhealthy_fields(self, tmp_path, monkeypatch):
        """健康探通过:照旧 running,原因码为空。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        hits = _route(monkeypatch, stats=HEALTHY_STATS)
        status = EngineManager().status()

        assert status["state"] == "running"
        assert status["running"] is True
        assert status["unhealthyReason"] is None
        assert hits == [STATS_URL]

    def test_unhealthy_reading_carries_no_internal_error_text(self, tmp_path, monkeypatch):
        """原因码是稳定短码,不带引擎报错原文/堆栈(界面不出现内部文字)。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        _route(monkeypatch, stats=_http_error(STATS_URL, 500))
        status = EngineManager().status()

        assert set(status) >= {"state", "running", "unhealthyReason"}
        dumped = json.dumps(status, ensure_ascii=False)
        for forbidden in ("Traceback", "AcceleratorError", "CUDA", "Internal Server Error", "server.py"):
            assert forbidden not in dumped

    def test_token_mismatch_stays_stopped_not_unhealthy(self, tmp_path, monkeypatch):
        """健康但令牌失配的孤儿:仍按 stopped 上报(前端闸门放行 → 自愈链照常接管),
        不被改报 unhealthy——那条链靠「未跑」读数触达(0929 S2 根修,语义不动)。"""
        _plant_installed_engine(tmp_path, monkeypatch)
        _route(monkeypatch, stats=HEALTHY_STATS)
        manager = EngineManager()
        monkeypatch.setattr(bridge_contract, "resolve_bridge_token", lambda: "tok-sidecar")
        monkeypatch.setattr(manager, "_engine_bridge_token", lambda port: "tok-stale")
        status = manager.status()

        assert status["running"] is False
        assert status["state"] == "stopped"
        assert status["unhealthyReason"] is None

    def test_unhealthy_reading_during_install_job_keeps_job_state(self, tmp_path, monkeypatch):
        """安装/更新/复位任务在途时任务态优先(界面要显示进度),不健康读数不外露。"""
        from comfyui.engine_manager import jobs

        _plant_installed_engine(tmp_path, monkeypatch)
        _route(monkeypatch, stats=_http_error(STATS_URL, 500))
        job_id = jobs.create("engine-update", "更新中")
        try:
            status = EngineManager().status()
            assert status["state"] == "updating"
            assert status["unhealthyReason"] is None
        finally:
            jobs.update(job_id, error="test teardown")  # 收尾置终态,不漏给后续用例


class TestUnhealthyRequiresPort:
    def test_no_port_never_probes(self, tmp_path, monkeypatch):
        """账本没端口(未装/未记录):不发任何探测,照旧 not_installed。"""
        home = tmp_path / "comfyui"
        monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(home))
        hits = _route(monkeypatch, stats=_http_error(STATS_URL, 500))
        status = EngineManager().status()

        assert status["state"] == "not_installed"
        assert status["unhealthyReason"] is None
        assert hits == []


def test_reason_codes_are_stable_literals():
    """原因码是前端文案分支的键:只许这两种写法。"""
    assert em.ENGINE_UNHEALTHY_REASON_HTTP == "system_stats_http_error"
    assert em.ENGINE_UNHEALTHY_REASON_JSON == "system_stats_bad_json"
