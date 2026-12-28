"""HTTP contract tests for the local image-generation sidecar."""

from __future__ import annotations

import json
import signal
import tempfile
import threading
import unittest
from io import BytesIO
from email.message import Message
from http import HTTPStatus
from pathlib import Path
from unittest.mock import Mock, patch

from image_gen import server


class _StatusHandler(server.Handler):
    def _authorized(self) -> bool:
        return True

    def _send_json(self, payload, status: int = HTTPStatus.OK) -> None:
        self.response = (payload, status)

    def _send_error_json(self, status: int, message: str, code: str = "error") -> None:
        self.response = ({"error": {"message": message, "code": code}}, status)


class _GenerateHandler(server.Handler):
    def _send_json(self, payload, status: int = HTTPStatus.OK) -> None:
        self.response = (payload, status)

    def _send_error_json(self, status: int, message: str, code: str = "error") -> None:
        self.response = ({"error": {"message": message, "code": code}}, status)


class _ComfyHandler(_GenerateHandler):
    def _authorized(self) -> bool:
        return True


class BridgeOriginBoundaryTests(unittest.TestCase):
    def setUp(self) -> None:
        # 0924 令牌随机化:令牌经 MANYING_LOCAL_IMAGE_TOKEN env 注入(装机
        # 由 electron main 生成 UUID);fail-closed 语义见下方专项测试。
        self._env = patch.dict("os.environ", {"MANYING_LOCAL_IMAGE_TOKEN": "token-1"})
        self._env.start()
        self.addCleanup(self._env.stop)

    def handler(self, origin: str | None) -> _GenerateHandler:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        handler.headers = Message()
        handler.headers["Authorization"] = f"Bearer {server.local_token()}"
        if origin is not None:
            handler.headers["Origin"] = origin
        handler.send_response = Mock()
        handler.send_header = Mock()
        handler.end_headers = Mock()
        return handler

    def test_missing_token_env_fails_closed_for_every_authed_route(self) -> None:
        # 令牌未注入(手工终端起服/异常环境):Bearer/自定义头一律拒,
        # 公开仓库里不存在任何可用令牌字面量
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(server.local_token(), "")
            handler = self.handler(None)
            self.assertFalse(handler._authorized())
            handler.headers["X-Manying-Image-Token"] = "manying-local-image"
            self.assertFalse(handler._authorized())
            handler.headers.replace_header("Authorization", "Bearer manying-local-image")
            self.assertFalse(handler._authorized())

    def test_native_file_renderer_and_local_http_origins_remain_supported(self) -> None:
        for origin in (None, "null", "http://localhost:5173", "http://127.0.0.1:17001", "http://[::1]:5173"):
            with self.subTest(origin=origin):
                handler = self.handler(origin)
                self.assertTrue(handler._authorized())
                handler.do_OPTIONS()
                handler.send_response.assert_called_once_with(HTTPStatus.NO_CONTENT)
                if origin is not None:
                    handler.send_header.assert_any_call("Access-Control-Allow-Origin", origin)
                handler.headers.replace_header("Authorization", "Bearer invalid")
                self.assertFalse(handler._authorized())

    def test_remote_engine_view_token_federates_current_remote_token_1108(self) -> None:
        # 1108 修复(用户三报 403):远端引擎视图下侧栏令牌=远端 sidecar 的
        # controlToken(引擎 /my_bridge/config 下发,双机装机各异)——本机门禁
        # 必须放行「当前远端令牌」;凭据链与出站代理同源(文件→env)。
        engine_origin = "http://192.168.0.101:17000"
        remote_token = "remote-token-9"
        for file_token, env_token in (("remote-token-9", ""), ("", "remote-token-9")):
            with self.subTest(file_token=bool(file_token), env_token=bool(env_token)):
                with patch.object(server, "_remote_sidecar_base_url", return_value="http://192.168.0.101:17595", create=True), \
                        patch.object(server, "_remote_sidecar_token_from_file", return_value=file_token, create=True), \
                        patch("engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
                              return_value=engine_origin), \
                        patch.dict("os.environ", {"MANYING_REMOTE_IMAGE_TOKEN": env_token}):
                    handler = self.handler(engine_origin)
                    handler.headers.replace_header("Authorization", "Bearer wrong-token")  # 隔离 Bearer 路,专测 X 头
                    self.assertIs(handler._cors_origin(), engine_origin)
                    handler.headers["X-Manying-Image-Token"] = remote_token
                    self.assertTrue(handler._authorized())
                    # 错令牌/空令牌仍拒(fail-closed 不松)
                    handler.headers.replace_header("X-Manying-Image-Token", "wrong-token")
                    self.assertFalse(handler._authorized())
                    del handler.headers["X-Manying-Image-Token"]
                    self.assertFalse(handler._authorized())

    def test_remote_token_only_reaches_bridge_routes(self) -> None:
        engine_origin = "http://192.168.0.101:17000"
        with patch.object(server, "_remote_sidecar_base_url", return_value="http://192.168.0.101:17595", create=True), \
                patch.object(server, "_remote_sidecar_token_from_file", return_value="remote-token-9", create=True), \
                patch("engines.image_engine.comfyui_bridge.remote_engine_url_from_settings", return_value=engine_origin):
            handler = self.handler(engine_origin)
            handler.headers.replace_header("Authorization", "Bearer wrong-token")
            handler.headers["X-Manying-Image-Token"] = "remote-token-9"
            for method, path, allowed in (
                ("GET", "/comfy/bridge/storyboards", True),
                ("POST", "/comfy/bridge/workbench/project", True),
                ("GET", "/comfy/bridge/engine-queue", True),
                ("DELETE", "/comfy/bridge/engine-queue", True),
                ("POST", "/shutdown", False),
                ("GET", "/comfy/paths", False),
                ("GET", "/comfy/ssh/status", False),
                ("GET", "/comfy/engine/status", False),
                ("POST", "/models/download", False),
                ("POST", "/v1/images/generations", False),
            ):
                handler.command = method
                handler.path = path
                self.assertEqual(handler._authorized(), allowed, (method, path))

    def test_remote_token_rejected_when_no_remote_engine_effective(self) -> None:
        # 非远端态(本机引擎视图)零放行面变化:远端令牌照拒
        with patch.object(server, "_remote_sidecar_base_url", return_value=None, create=True), \
                patch.object(server, "_remote_sidecar_token_from_file", return_value="remote-token-9", create=True), \
                patch("engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
                      return_value=None):
            handler = self.handler("http://127.0.0.1:17001")
            handler.headers.replace_header("Authorization", "Bearer wrong-token")  # 隔离 Bearer 路,专测 X 头
            handler.headers["X-Manying-Image-Token"] = "remote-token-9"
            self.assertFalse(handler._authorized())

    def test_remote_or_malformed_origin_cannot_reach_bridge_even_with_known_token(self) -> None:
        origins = (
            "https://attacker.invalid", "http://localhost.attacker.invalid:5173",
            "http://127.0.0.1.attacker.invalid", "http://attacker.invalid@127.0.0.1:17001",
            "http://127.0.0.1:17001/path", "http://127.0.0.1:0", "http://127.0.0.1:65536",
            "http://127.0.0.1:abc", "http://127.0.0.1:17001?query", "null null", "",
            "http://127.0.0.1:" + "9" * 5000,
        )
        for origin in origins:
            with self.subTest(origin=origin):
                handler = self.handler(origin)
                self.assertFalse(handler._authorized())
                self.assertIsNone(handler._cors_origin())
                handler.path = "/comfy/bridge/actions"
                handler._read_json = Mock(return_value={"kind": "generate-images"})
                handler._comfy = Mock()
                handler.do_POST()
                self.assertEqual(handler.response[1], HTTPStatus.FORBIDDEN)
                handler._read_json.assert_not_called()
                handler._comfy.assert_not_called()
                handler.do_OPTIONS()
                self.assertEqual(handler.response[1], HTTPStatus.FORBIDDEN)
                handler.send_header.assert_not_called()

    def test_json_response_does_not_echo_rejected_origin(self) -> None:
        for origin in ("https://attacker.invalid", "null", "http://127.0.0.1:17001", None):
            with self.subTest(origin=origin):
                handler = self.handler(origin)
                handler.wfile = BytesIO()
                server.Handler._send_json(handler, {"ok": True})
                allowed = [call.args[1] for call in handler.send_header.call_args_list if call.args[0] == "Access-Control-Allow-Origin"]
                self.assertEqual(allowed, [] if origin in (None, "https://attacker.invalid") else [origin])
                handler.send_header.assert_any_call("Vary", "Origin")


class ImageStatusRouteTests(unittest.TestCase):
    def test_models_status_delegates_to_shared_three_engine_inventory(self) -> None:
        rows = [
            {
                "modelName": "qwen-image-edit-2511",
                "bigFilesSource": "comfyui",
                "pointedFiles": ["/models/qwen.gguf", "/models/qwen-te.safetensors"],
                "smallPiecesReady": True,
            },
            {
                "modelName": "flux2-klein-9b",
                "bigFilesSource": "comfyui",
                "pointedFiles": ["/models/flux2.safetensors", "/models/qwen3.safetensors"],
                "smallPiecesReady": True,
            },
            {
                "modelName": "z-image-turbo",
                "bigFilesSource": None,
                "pointedFiles": [],
                "smallPiecesReady": False,
            },
        ]
        handler = _StatusHandler.__new__(_StatusHandler)
        handler.path = "/models/status"

        # 11-02 S4 起本路由先判远端 sidecar 代理;钉死「未配远端」保本机路径
        # 密封(机器级 remote-engine.json 真值不得渗入契约测)。
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=None,
        ), patch("image_gen.model_inventory.build_model_status", return_value=rows) as build_status:
            handler.do_GET()

        build_status.assert_called_once_with()
        self.assertEqual(handler.response, ({"models": rows}, HTTPStatus.OK))


class ImageGenerateRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        # 1021 出图提示音:不打桩会在 pytest 里真 afplay 放声
        self._chime = patch("image_gen.server.play_generation_success_chime")
        self._chime.start()
        self.addCleanup(self._chime.stop)

    def test_bridge_actions_forward_explicit_origin(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        with patch("comfyui.bridge_actions.submit", return_value={"id": 1}) as submit:
            handler._comfy("POST", "/comfy/bridge/actions", {
                "kind": "generate-images", "note": "test", "originProjectId": "project-a", "originEpisodeId": "episode-1",
            }, {})
        submit.assert_called_once_with("generate-images", "test", origin_project_id="project-a", origin_episode_id="episode-1")

    def test_bridge_actions_missing_origin_is_rejected_by_real_submit(self) -> None:
        from comfyui import bridge_actions
        handler = _ComfyHandler.__new__(_ComfyHandler)
        bridge_actions.reset_for_tests()
        handler._comfy("POST", "/comfy/bridge/actions", {"kind": "generate-images"}, {})
        self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
        self.assertEqual(bridge_actions.list_since(0)["items"], [])

    def test_bridge_actions_missing_episode_is_rejected_by_real_submit(self) -> None:
        from comfyui import bridge_actions
        handler = _ComfyHandler.__new__(_ComfyHandler)
        bridge_actions.reset_for_tests()
        handler._comfy("POST", "/comfy/bridge/actions", {
            "kind": "generate-images", "originProjectId": "project-a",
        }, {})
        self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
        self.assertEqual(bridge_actions.list_since(0)["items"], [])

    def test_action_ack_route_preserves_restarted_and_foreign_actions(self) -> None:
        from comfyui import bridge_actions
        handler = _ComfyHandler.__new__(_ComfyHandler)
        bridge_actions.reset_for_tests()
        bridge_actions.submit("generate-images", origin_project_id="project-a", origin_episode_id="episode-1")
        old_queue = bridge_actions.list_since(0)["queueId"]
        bridge_actions.reset_for_tests()
        foreign = bridge_actions.submit("generate-images", origin_project_id="project-a", origin_episode_id="episode-1")
        selected = bridge_actions.submit("generate-images", origin_project_id="project-b", origin_episode_id="episode-1")
        queue = bridge_actions.list_since(0)["queueId"]
        handler._comfy("POST", "/comfy/bridge/actions/ack", {"queueId": old_queue, "ids": [foreign["id"]]}, {})
        self.assertEqual(handler.response[0], {"deleted": 0, "ackMode": "exact"})
        handler._comfy("POST", "/comfy/bridge/actions/ack", {"queueId": queue, "ids": [selected["id"]]}, {})
        self.assertEqual(handler.response[0], {"deleted": 1, "ackMode": "exact"})
        self.assertEqual([item["id"] for item in bridge_actions.list_since(0)["items"]], [foreign["id"]])
        bridge_actions.reset_for_tests()

    def test_bridge_exact_ack_routes_forward_only_selected_ids(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        with patch("comfyui.bridge_inbox.ack", return_value=1) as ack:
            handler._comfy("POST", "/comfy/bridge/writebacks/ack", {"ids": [3], "upTo": 99}, {})
        ack.assert_called_once_with(ids=[3])
        self.assertEqual(handler.response, ({"deleted": 1, "ackMode": "exact"}, HTTPStatus.OK))
        with patch("comfyui.bridge_actions.ack", return_value=1) as ack:
            handler._comfy("POST", "/comfy/bridge/actions/ack", {"queueId": "epoch", "ids": [3], "upTo": 99}, {})
        ack.assert_called_once_with(queue_id="epoch", ids=[3])
        self.assertEqual(handler.response, ({"deleted": 1, "ackMode": "exact"}, HTTPStatus.OK))

    def test_bridge_writeback_listing_passes_cursor_scope_and_project_through(self) -> None:
        # 1225:渲染层带上活动项目取回写(不属于它的只回元数据);一页的字节上限与续取游标由收件箱定、原样回
        handler = _ComfyHandler.__new__(_ComfyHandler)
        with patch("comfyui.bridge_inbox.list_since", return_value={"cursor": 4, "items": [], "more": True}) as listing:
            handler._comfy("GET", "/comfy/bridge/writebacks", {},
                           {"cursor": ["3"], "include_image": ["1"], "project": ["project-a"]})
        listing.assert_called_once_with(3, include_image=True, project="project-a")
        self.assertEqual(handler.response, ({"cursor": 4, "items": [], "more": True}, HTTPStatus.OK))
        with patch("comfyui.bridge_inbox.list_since", return_value={"cursor": 0, "items": []}) as listing:
            handler._comfy("GET", "/comfy/bridge/writebacks", {}, {"cursor": ["0"], "include_image": ["0"], "project": [""]})
        listing.assert_called_once_with(0, include_image=False, project=None)

    def test_bridge_ack_routes_reject_missing_or_invalid_ids_without_deletion(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        for queue in ("writebacks", "actions"):
            module = "bridge_inbox" if queue == "writebacks" else "bridge_actions"
            for payload in ({"upTo": 99}, {"ids": None}, {"ids": [True]}, {"ids": [1, "2"]}, {"ids": [2 ** 53]}):
                with self.subTest(queue=queue, payload=payload), patch(f"comfyui.{module}.ack") as ack:
                    handler._comfy("POST", f"/comfy/bridge/{queue}/ack", payload, {})
                self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
                ack.assert_not_called()

    def test_bridge_rejects_poison_writebacks_before_publication(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        valid = {"imageB64": "aGk=", "meta": {"originProjectId": "project-a"}}
        invalid_fields = [
            {"shotTarget": ["S01"]}, {"prompt": {"text": "test"}},
            {"client": ["my-nodes"]}, {"meta": "not-an-object"},
            {"ts": "../../target"}, {"ts": True}, {"ts": -1}, {"ts": 2 ** 53},
            {"imageB64": "not base64!"}, {"imageB64": "aGk"},
        ]
        for fields in invalid_fields:
            with self.subTest(fields=fields), patch("comfyui.bridge_inbox.append") as append:
                handler._comfy("POST", "/comfy/bridge/writeback", {**valid, **fields}, {})
                self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
                append.assert_not_called()

    def test_bridge_rejects_unconsumable_video_metadata_before_publication(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        meta = {
            "kind": "video", "originProjectId": "project-a", "policy": "ambient",
            "subfolder": "video/漫影/chapter-001/sb-chapter-001-001",
        }
        for change in ({"policy": "坏档"}, {"subfolder": "video/漫影/chapter/shot?invalid"}):
            with self.subTest(change=change), patch("comfyui.bridge_inbox.append") as append:
                handler._comfy("POST", "/comfy/bridge/writeback", {
                    "videoB64": "bXA0", "shotTarget": "sb-chapter-001-001", "meta": {**meta, **change},
                }, {})
                self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
                append.assert_not_called()

    def test_bridge_image_legacy_optional_fields_stay_compatible(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        with patch("comfyui.bridge_inbox.append", return_value=7) as append:
            handler._comfy("POST", "/comfy/bridge/writeback", {"imageB64": "aGk="}, {})
        self.assertEqual(handler.response, ({"accepted": True, "id": 7}, HTTPStatus.OK))
        self.assertEqual(append.call_args.args[0]["meta"], {})

    def test_bridge_accepts_video_writeback_shape(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        payload = {
            "shotTarget": "sb-chapter-001-001",
            "videoB64": "bXA0",
            "meta": {
                "kind": "video",
                "subfolder": "video/漫影/chapter-001/sb-chapter-001-001",
                "policy": "ambient",
            },
        }
        with patch("comfyui.bridge_inbox.append", return_value=9) as append:
            handler._comfy("POST", "/comfy/bridge/writeback", payload, {})

        append.assert_called_once()
        self.assertEqual(append.call_args.args[2], "videoB64")
        self.assertEqual(handler.response, ({"accepted": True, "id": 9}, HTTPStatus.OK))

    def test_bridge_rejects_mixed_or_unscoped_video_payload(self) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        with patch("comfyui.bridge_inbox.append") as append:
            handler._comfy(
                "POST",
                "/comfy/bridge/writeback",
                {"imageB64": "png", "videoB64": "mp4"},
                {},
            )
        self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
        append.assert_not_called()

        for subfolder in ("video/漫影_S01", "video/ComfyUI/chapter-001/sb-1"):
            with self.subTest(subfolder=subfolder), patch("comfyui.bridge_inbox.append") as append:
                handler._comfy(
                    "POST",
                    "/comfy/bridge/writeback",
                    {
                        "videoB64": "mp4",
                        "meta": {"kind": "video", "subfolder": subfolder, "policy": "ambient"},
                    },
                    {},
                )
            self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
            append.assert_not_called()

        with patch("comfyui.bridge_inbox.append") as append:
            handler._comfy(
                "POST",
                "/comfy/bridge/writeback",
                {"videoB64": "mp4", "meta": {"kind": "video", "policy": "ambient"}},
                {},
            )
        self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)
        append.assert_not_called()

    def test_use_lora_payload_is_forwarded_to_pipeline(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        with patch("image_gen.server.generate_image", return_value="ZmFrZQ==") as generate:
            handler._handle_generate({"model": "krea2-turbo", "prompt": "水墨山水", "use_lora": True})

        generate.assert_called_once()
        self.assertIs(generate.call_args.kwargs["use_lora"], True)
        self.assertEqual(handler.response[1], HTTPStatus.OK)

    def test_use_lora_defaults_to_false(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        with patch("image_gen.server.generate_image", return_value="ZmFrZQ==") as generate:
            handler._handle_generate({"model": "krea2-turbo", "prompt": "水墨山水"})

        self.assertIs(generate.call_args.kwargs["use_lora"], False)

    def test_upscale_intent_and_asset_kind_are_forwarded(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        for mode in (None, "自动", "开启", "关闭"):
            with self.subTest(mode=mode), patch("image_gen.server.generate_image", return_value="ZmFrZQ==") as generate:
                handler._handle_generate({"model": "qwen-image-2-1", "prompt": "钥匙",
                                          "upscale_mode": mode, "asset_kind": "tool"})
                self.assertEqual(generate.call_args.kwargs["upscale_mode"], mode)
                self.assertEqual(generate.call_args.kwargs["asset_kind"], "tool")

    def test_invalid_upscale_mode_returns_bad_request(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        with patch("image_gen.server.generate_image", side_effect=server.PipelineError("invalid-upscale-mode", "未知超分模式")):
            handler._handle_generate({"model": "qwen-image-2-1", "prompt": "钥匙", "upscale_mode": "yes"})
        self.assertEqual(handler.response[1], HTTPStatus.BAD_REQUEST)

    def test_reference_urls_are_forwarded_in_order_with_four_image_cap(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        refs = [f"data:image/png;base64,cmVm{index}" for index in range(5)]
        refs.append("https://example.invalid/ignored.png")
        with patch("image_gen.server.generate_image", return_value="ZmFrZQ==") as generate:
            handler._handle_generate({"model": "comfyui-bridge", "prompt": "编辑", "image_urls": refs})

        kwargs = generate.call_args.kwargs
        self.assertEqual(kwargs["reference_image_b64"], refs[0])
        self.assertEqual(kwargs["reference_images_b64"], refs[:4])

    def test_bridge_error_codes_map_to_service_unavailable_and_gateway_timeout(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        for code, expected in (("bridge-unreachable", HTTPStatus.SERVICE_UNAVAILABLE), ("bridge-timeout", HTTPStatus.GATEWAY_TIMEOUT)):
            with self.subTest(code=code), patch(
                "image_gen.server.generate_image",
                side_effect=server.PipelineError(code, "bridge error"),
            ):
                handler._handle_generate({"model": "comfyui-bridge", "prompt": "编辑"})
            self.assertEqual(handler.response[1], expected)
            self.assertEqual(handler.response[0]["error"]["code"], code)

    def test_paused_bridge_templates_return_conflict_before_preflight(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        cases = [
            {"model": "comfyui-bridge", **fields}
            for fields in ({}, {"template": "manying_t2i"}, {"template": "t2i-fast"},
                           {"image_urls": ["cmVm"], "use_lora": True}, {"use_lora": True})
        ] + [{"model": "qwen-image-2-1", "template": "manying_t2i"}]
        with patch("image_gen.pipeline._preflight_engine_gate") as preflight, patch(
            "image_gen.pipeline._require_downloaded"
        ) as require_downloaded, patch("engines.image_engine.comfyui_bridge.generate") as generate, patch(
            "engines.image_engine.qwen21.generate"
        ) as generate_qwen:
            for fields in cases:
                with self.subTest(fields=fields):
                    handler._handle_generate({"prompt": "测试", **fields})
                    payload, status = handler.response
                    self.assertEqual(status, HTTPStatus.CONFLICT)
                    self.assertEqual(payload["error"]["code"], "bridge-template-paused")
                    self.assertIn("模型缺失", payload["error"]["message"])
            preflight.assert_not_called()
            require_downloaded.assert_not_called()
            generate.assert_not_called()
            generate_qwen.assert_not_called()

    def _bridge_unreachable_response(self) -> tuple[dict, HTTPStatus]:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        with patch(
            "image_gen.server.generate_image",
            side_effect=server.PipelineError("bridge-unreachable", "远端引擎不可达"),
        ):
            handler._handle_generate({"model": "comfyui-bridge", "prompt": "编辑"})
        payload, status = handler.response
        return payload, status

    def test_remote_mode_fallback_probe_skips_local_engine_probe(self) -> None:
        """1104 修(实弹:兜底探针探错对象):远端模式下 find_cached 探的是
        bridge_url()/system_stats=刚死掉的远端——白等 ~4s 还恒 False 误报「本地
        未配置备胎」。远端模式须跳过该探针,改查安装账本(engine_installed)。"""
        probe = Mock(name="find_cached_image_model_for_spec")
        with (
            patch(
                "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
                return_value="http://192.168.0.101:8188",
            ),
            patch("engines.image_engine.model_cache.find_cached_image_model_for_spec", probe),
            patch("comfyui.manifest.engine_installed", return_value=True) as installed,
        ):
            payload, status = self._bridge_unreachable_response()
        self.assertEqual(status, HTTPStatus.SERVICE_UNAVAILABLE)
        probe.assert_not_called()  # 不再探死掉的远端(零网络等待)
        installed.assert_called_once()  # 改查安装账本(快,不启引擎)
        self.assertIn("切换备胎", payload["error"]["message"])

    def test_remote_mode_without_local_engine_reports_not_configured_via_ledger(self) -> None:
        """远端模式+账本无安装记录 → 诚实报「本地未配置备胎」(同样零网络探针)。"""
        probe = Mock(name="find_cached_image_model_for_spec")
        with (
            patch(
                "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
                return_value="http://192.168.0.101:8188",
            ),
            patch("engines.image_engine.model_cache.find_cached_image_model_for_spec", probe),
            patch("comfyui.manifest.engine_installed", return_value=False),
        ):
            payload, _ = self._bridge_unreachable_response()
        probe.assert_not_called()
        self.assertIn("本地未配置备胎引擎", payload["error"]["message"])

    def test_local_mode_fallback_probe_still_uses_service_liveness(self) -> None:
        """本地模式(无远端配置)照旧探活(find_cached=探 system_stats)。"""
        probe = Mock(name="find_cached_image_model_for_spec", side_effect=lambda spec: {"size_mb": 0})
        with (
            patch(
                "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
                return_value=None,
            ),
            patch("engines.image_engine.model_cache.find_cached_image_model_for_spec", probe),
        ):
            payload, _ = self._bridge_unreachable_response()
        self.assertTrue(probe.called)  # 本地模式保留探活(any 命中即短路)
        self.assertIn("切换备胎", payload["error"]["message"])

    def test_blank_output_and_degraded_codes_map_to_502_and_503(self) -> None:
        # blank-gate-1024 测试 D:空片判废→502、引擎退化→503(贴 bridge 家族映射样式)
        handler = _GenerateHandler.__new__(_GenerateHandler)
        for code, expected in (("bridge-blank-output", HTTPStatus.BAD_GATEWAY), ("engine-degraded", HTTPStatus.SERVICE_UNAVAILABLE)):
            with self.subTest(code=code), patch(
                "image_gen.server.generate_image",
                side_effect=server.PipelineError(code, "门禁文案"),
            ):
                handler._handle_generate({"model": "comfyui-bridge", "prompt": "编辑"})
            self.assertEqual(handler.response[1], expected)
            self.assertEqual(handler.response[0]["error"]["code"], code)
            self.assertEqual(handler.response[0]["error"]["message"], "门禁文案")

    def test_explicit_bridge_cancellation_keeps_existing_http_200_contract(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        with patch("image_gen.server.generate_image", side_effect=server.PipelineError("generation-cancelled", "已停止")):
            handler._handle_generate({"model": "comfyui-bridge", "prompt": "生成中止"})
        self.assertEqual(handler.response, ({"error": {"message": "已停止", "code": "generation-cancelled"}}, HTTPStatus.OK))

    def test_bridge_download_is_a_noop_when_service_and_templates_are_ready(self) -> None:
        handler = _GenerateHandler.__new__(_GenerateHandler)
        with patch("image_gen.server.comfyui_models_dir", return_value=None), patch(
            "engines.image_engine.comfyui_bridge.resolve_big_files",
            return_value={"source": "comfyui-service", "cache_dir": "http://127.0.0.1:17598"},
        ), patch(
            "engines.image_engine.comfyui_bridge.small_pieces_status",
            return_value={"ready": True, "missing": [], "snapshot_dirs": {}},
        ):
            handler._handle_download({"model": "comfyui-bridge"})

        self.assertEqual(handler.response[1], HTTPStatus.OK)
        self.assertIn("无需下载", handler.response[0]["message"])


class ComfyJobCancelRouteTests(unittest.TestCase):
    """POST /comfy/jobs/{id}/cancel(10-27 H3 双通道硬取消 Q2,PRD §14.2.2):
    四态降级,取消永不 5xx——停止是清理性操作,失败只降级不报红。"""

    def _cancel(self, job_id: str):
        handler = _ComfyHandler.__new__(_ComfyHandler)
        handler._comfy("POST", f"/comfy/jobs/{job_id}/cancel", {}, {})
        return handler.response

    def test_unknown_job_returns_404_job_not_found(self):
        self.assertEqual(self._cancel("no-such-job")[1], HTTPStatus.NOT_FOUND)
        self.assertEqual(self._cancel("no-such-job")[0]["error"]["code"], "job-not-found")

    def test_terminal_job_degrades_to_cancelled_false_terminal(self):
        from comfyui.engine_manager import jobs

        for terminal in ("complete", "error"):
            with self.subTest(terminal=terminal), patch("comfyui.execute.forward_engine_job_cancel") as forward:
                job_id = jobs.create("comfy-execute")
                if terminal == "complete":
                    jobs.update(job_id, result={"promptId": "p-1"})
                else:
                    jobs.update(job_id, error="ComfyUI 执行失败")
                self.assertEqual(
                    self._cancel(job_id),
                    ({"cancelled": False, "reason": "terminal"}, HTTPStatus.OK),
                )
                forward.assert_not_called()

    def test_running_job_without_prompt_id_degrades_to_not_submitted(self):
        from comfyui.engine_manager import jobs

        job_id = jobs.create("comfy-execute")  # running + result=None(上传段未提交引擎)
        with patch("comfyui.execute.forward_engine_job_cancel") as forward:
            self.assertEqual(
                self._cancel(job_id),
                ({"cancelled": False, "reason": "not-submitted"}, HTTPStatus.OK),
            )
            forward.assert_not_called()

    def test_running_job_with_prompt_id_forwards_and_passes_cancelled_through(self):
        from comfyui.engine_manager import jobs

        job_id = jobs.create("comfy-execute")
        # 提交段已过:result 带 promptId 且 job 仍 running(complete=False,JobRegistry 实读形状)
        jobs.update(job_id, result={"promptId": "p-run", "nodeErrors": {}, "warnings": []}, complete=False)
        with patch("comfyui.execute.forward_engine_job_cancel", return_value={"cancelled": True}) as forward:
            self.assertEqual(
                self._cancel(job_id),
                ({"cancelled": True, "reason": "forwarded"}, HTTPStatus.OK),
            )
            forward.assert_called_once_with("p-run")

    def test_forward_failure_degrades_to_200_engine_unreachable_never_5xx(self):
        from comfyui.engine_manager import EngineOpError, jobs

        job_id = jobs.create("comfy-execute")
        jobs.update(job_id, result={"promptId": "p-down"}, complete=False)
        with patch("comfyui.execute.forward_engine_job_cancel", side_effect=EngineOpError("引擎没在运行")) as forward:
            self.assertEqual(
                self._cancel(job_id),
                ({"cancelled": False, "reason": "engine-unreachable"}, HTTPStatus.OK),
            )
            forward.assert_called_once_with("p-down")


class ShutdownSequenceTests(unittest.TestCase):
    """退出收摊顺序契约(09-14 生命周期审计 P3;1103 补 SSH 收摊):放端口 → 停引擎 → 停 SSH → 释放锁。"""

    def setUp(self) -> None:
        server._shutdown_request_started = False
        server._runtime_stop_requested.clear()
        server._runtime_shutdown_complete.clear()
        server._shutdown_via_http.clear()
        server._shutdown_response_sent.clear()

    def tearDown(self) -> None:
        server._shutdown_request_started = False
        server._runtime_stop_requested.clear()
        server._runtime_shutdown_complete.clear()
        server._shutdown_via_http.clear()
        server._shutdown_response_sent.clear()

    class _FakeServer:
        def __init__(self, calls: list) -> None:
            self._calls = calls

        def shutdown(self) -> None:
            self._calls.append("shutdown")

        def server_close(self) -> None:
            self._calls.append("server_close")

    class _FakeManager:
        def __init__(self, calls: list, fail: bool = False, stopped: bool = True,
                     result: dict | None = None) -> None:
            self._calls = calls
            self._fail = fail
            self._stopped = stopped
            self._result = result

        def stop(self) -> dict:
            self._calls.append("engine_stop")
            if self._fail:
                raise RuntimeError("boom")
            if self._result is not None:
                return self._result
            return {"running": not self._stopped, "stopped": self._stopped}

    class _FakeSshService:
        def __init__(self, calls: list) -> None:
            self._calls = calls

        def stop(self) -> None:
            self._calls.append("ssh_stop")

    def test_shutdown_releases_port_then_stops_engine_then_releases_lock(self) -> None:
        calls: list = []
        manager = self._FakeManager(calls)

        def fake_release() -> None:
            calls.append("release_lock")

        with patch("comfyui.engine_manager.engine_manager", return_value=manager), \
                patch("comfyui.engine_manager.release_engine_lock", fake_release), \
                patch("remote_ssh.service.ssh_service", return_value=self._FakeSshService(calls)):
            events = server._shutdown_sequence(self._FakeServer(calls), log=lambda *_: None)

        self.assertEqual(events, ["port-released", "engine-stopped", "ssh-stopped"])
        self.assertEqual(calls, ["shutdown", "server_close", "engine_stop", "ssh_stop", "release_lock"])
        self.assertEqual(server._wait_for_runtime_shutdown(0), (True, events))

    def test_shutdown_survives_engine_stop_failure(self) -> None:
        """停引擎抛错:不弃守后续步,保留引擎锁,由主线程持续持有所有权。"""
        calls: list = []
        logged: list = []
        manager = self._FakeManager(calls, fail=True)

        def fake_release() -> None:
            calls.append("release_lock")

        with patch("comfyui.engine_manager.engine_manager", return_value=manager), \
                patch("comfyui.engine_manager.release_engine_lock", fake_release), \
                patch("remote_ssh.service.ssh_service", return_value=self._FakeSshService(calls)):
            events = server._shutdown_sequence(self._FakeServer(calls), log=logged.append)

        self.assertEqual(events, ["port-released", "engine-stop-failed", "ssh-stopped"])
        self.assertEqual(calls, ["shutdown", "server_close", "engine_stop", "ssh_stop"])
        self.assertTrue(any("停引擎失败" in line for line in logged))
        self.assertEqual(server._wait_for_runtime_shutdown(0), (False, events))

    def test_shutdown_rejects_inconsistent_stopped_while_running_result(self) -> None:
        calls: list = []
        manager = self._FakeManager(calls, result={"running": True, "stopped": True})

        with patch("comfyui.engine_manager.engine_manager", return_value=manager), \
                patch("comfyui.engine_manager.release_engine_lock") as release, \
                patch("remote_ssh.service.ssh_service", return_value=self._FakeSshService(calls)):
            events = server._shutdown_sequence(self._FakeServer(calls), log=lambda *_: None)

        self.assertIn("engine-stop-failed", events)
        release.assert_not_called()
        self.assertEqual(server._wait_for_runtime_shutdown(0), (False, events))

    def test_authenticated_shutdown_route_reports_engine_stop_failure(self) -> None:
        handler = _StatusHandler.__new__(_StatusHandler)
        handler.path = "/shutdown"
        handler.headers = Message()
        handler.headers["X-Manying-Image-Token"] = "token-1"
        with patch.object(server, "local_token", return_value="token-1"), \
                patch.object(server, "request_runtime_shutdown") as request_stop, \
                patch.object(server, "_wait_for_runtime_shutdown", return_value=(False, ["engine-stop-failed"])):
            handler.do_POST()
        request_stop.assert_called_once()
        self.assertEqual(handler.response, (
            {"ok": False, "shutdown": True, "engine_stopped": False, "events": ["engine-stop-failed"]},
            HTTPStatus.SERVICE_UNAVAILABLE,
        ))

    def test_reentrant_shutdown_signal_does_not_deadlock(self) -> None:
        calls: list[str] = []
        done = threading.Event()

        class _Manager:
            def request_shutdown(self) -> None:
                calls.append("guard-disabled")
                server.request_runtime_shutdown(log=lambda *_: None)

        def signal() -> None:
            with patch("comfyui.engine_manager.engine_manager", return_value=_Manager()):
                server.request_runtime_shutdown(log=lambda *_: None)
            done.set()

        thread = threading.Thread(target=signal, daemon=True)
        thread.start()
        self.assertTrue(done.wait(1), "shutdown signal handler deadlocked")
        self.assertEqual(calls, ["guard-disabled"])

    def test_ownership_retention_retries_until_engine_stops(self) -> None:
        calls: list = []
        manager = self._FakeManager(calls, stopped=False)

        def stop() -> dict:
            calls.append("engine_stop")
            return {"running": len(calls) < 3, "stopped": len(calls) >= 3}

        manager.stop = stop
        with patch("comfyui.engine_manager.engine_manager", return_value=manager), \
                patch("comfyui.engine_manager.release_engine_lock", lambda: calls.append("release_lock")), \
                patch.object(server.time, "sleep", lambda _seconds: None):
            server._retain_runtime_ownership(log=lambda *_: None)

        self.assertEqual(calls, ["engine_stop", "engine_stop", "engine_stop", "release_lock"])

    def test_run_waits_for_http_shutdown_response_before_exit(self) -> None:
        fake_server = Mock()
        stop_requested = Mock()
        via_http = Mock()
        via_http.is_set.return_value = True
        response_sent = Mock()
        shutdown = Mock(side_effect=lambda _server: server._publish_runtime_shutdown(
            True, ["engine-stopped"]))

        with patch.object(server, "ThreadingHTTPServer", return_value=fake_server), \
                patch.object(server, "_runtime_stop_requested", stop_requested), \
                patch.object(server, "_shutdown_via_http", via_http), \
                patch.object(server, "_shutdown_response_sent", response_sent), \
                patch.object(server, "_shutdown_signals", return_value=[]), \
                patch.object(server.threading, "Thread"), \
                patch.object(server, "_shutdown_sequence", shutdown), \
                patch.object(server, "_retain_runtime_ownership") as retain:
            server.run()

        shutdown.assert_called_once_with(fake_server)
        response_sent.wait.assert_called_once_with(5.0)
        retain.assert_not_called()

    def test_run_retains_ownership_when_shutdown_fails(self) -> None:
        fake_server = Mock()
        stop_requested = Mock()
        via_http = Mock()
        via_http.is_set.return_value = False

        events: list[str] = []
        shutdown = Mock(side_effect=lambda _server: server._publish_runtime_shutdown(
            False, ["engine-stop-failed"]))

        def retain() -> None:
            events.append("ownership-retained")

        def printed(*args, **_kwargs) -> None:
            if args and "shutdown complete" in str(args[0]):
                events.append("complete")

        with patch.object(server, "ThreadingHTTPServer", return_value=fake_server), \
                patch.object(server, "_runtime_stop_requested", stop_requested), \
                patch.object(server, "_shutdown_via_http", via_http), \
                patch.object(server, "_shutdown_signals", return_value=[]), \
                patch.object(server.threading, "Thread"), \
                patch.object(server, "_shutdown_sequence", shutdown), \
                patch.object(server, "_retain_runtime_ownership", side_effect=retain) as retain_mock, \
                patch("builtins.print", side_effect=printed):
            server.run()

        retain_mock.assert_called_once_with()
        self.assertEqual(events, ["ownership-retained", "complete"])

    def test_shutdown_retains_lock_when_engine_survives_stop(self) -> None:
        calls: list = []
        logged: list = []
        manager = self._FakeManager(calls, stopped=False)

        def fake_release() -> None:
            calls.append("release_lock")

        with patch("comfyui.engine_manager.engine_manager", return_value=manager), \
                patch("comfyui.engine_manager.release_engine_lock", fake_release), \
                patch("remote_ssh.service.ssh_service", return_value=self._FakeSshService(calls)):
            events = server._shutdown_sequence(self._FakeServer(calls), log=logged.append)

        self.assertEqual(events, ["port-released", "engine-stop-failed", "ssh-stopped"])
        self.assertEqual(calls, ["shutdown", "server_close", "engine_stop", "ssh_stop"])
        self.assertTrue(any("仍存活" in line for line in logged))

    def test_authenticated_shutdown_route_requests_runtime_stop(self) -> None:
        handler = _StatusHandler.__new__(_StatusHandler)
        handler.path = "/shutdown"
        handler.headers = Message()
        handler.headers["X-Manying-Image-Token"] = "token-1"
        with patch.object(server, "local_token", return_value="token-1"), \
                patch.object(server, "request_runtime_shutdown") as request_stop, \
                patch.object(server, "_wait_for_runtime_shutdown", return_value=(True, ["engine-stopped"])):
            handler.do_POST()
        request_stop.assert_called_once()
        self.assertEqual(handler.response, (
            {"ok": True, "shutdown": True, "engine_stopped": True, "events": ["engine-stopped"]},
            HTTPStatus.OK,
        ))

    def test_shutdown_signal_disables_engine_guard_before_waking_main_thread(self) -> None:
        calls: list[str] = []

        class _Manager:
            def request_shutdown(self) -> None:
                calls.append("guard-disabled")

        class _Event:
            def set(self) -> None:
                calls.append("wake-main")

        with patch("comfyui.engine_manager.engine_manager", return_value=_Manager()):
            server._handle_shutdown_signal(_Event())

        self.assertEqual(calls, ["guard-disabled", "wake-main"])

    def test_repeated_shutdown_signals_enter_manager_once(self) -> None:
        calls: list[str] = []

        class _Manager:
            def request_shutdown(self) -> None:
                calls.append("guard-disabled")

        class _Event:
            def set(self) -> None:
                calls.append("wake-main")

        with patch("comfyui.engine_manager.engine_manager", return_value=_Manager()):
            server._handle_shutdown_signal(_Event())
            server._handle_shutdown_signal(_Event())

        self.assertEqual(calls, ["guard-disabled", "wake-main", "wake-main"])

    def test_shutdown_signal_still_wakes_main_thread_when_guard_request_fails(self) -> None:
        calls: list[str] = []
        logged: list[str] = []

        class _Manager:
            def request_shutdown(self) -> None:
                raise RuntimeError("boom")

        class _Event:
            def set(self) -> None:
                calls.append("wake-main")

        with patch("comfyui.engine_manager.engine_manager", return_value=_Manager()):
            server._handle_shutdown_signal(_Event(), log=logged.append)

        self.assertEqual(calls, ["wake-main"])
        self.assertTrue(logged)

    def test_shutdown_signals_cover_term_int_and_hup(self) -> None:
        sigs = server._shutdown_signals()
        self.assertIn(signal.SIGTERM, sigs)
        self.assertIn(signal.SIGINT, sigs)
        if hasattr(signal, "SIGHUP"):
            self.assertIn(signal.SIGHUP, sigs)
        if hasattr(signal, "SIGBREAK"):
            self.assertIn(signal.SIGBREAK, sigs)

    def test_install_shutdown_signal_handlers_binds_every_reported_signal(self) -> None:
        stop_requested = Mock()
        installed: list = []

        def fake_signal(sig, handler) -> None:
            installed.append(sig)
            handler(sig, None)

        logged: list[str] = []
        with patch.object(server, "request_runtime_shutdown") as request_stop, \
                patch.object(server.signal, "signal", fake_signal):
            bound = server._install_shutdown_signal_handlers(stop_requested, log=logged.append)

        self.assertEqual(bound, server._shutdown_signals())
        self.assertEqual(installed, bound)
        self.assertEqual(request_stop.call_count, len(bound))
        stop_requested.set.assert_called()
        self.assertEqual(logged, [])

    def test_install_shutdown_signal_handlers_survives_unsupported_signal(self) -> None:
        stop_requested = Mock()
        logged: list[str] = []

        def fake_signal(sig, _handler) -> None:
            if sig == server._shutdown_signals()[0]:
                raise ValueError("signal only works in main thread")

        with patch.object(server, "request_runtime_shutdown"), \
                patch.object(server.signal, "signal", fake_signal):
            bound = server._install_shutdown_signal_handlers(stop_requested, log=logged.append)

        self.assertEqual(len(bound), len(server._shutdown_signals()) - 1)
        self.assertTrue(logged)


class CancelRouteTests(unittest.TestCase):
    """服务端真取消路由(09-02):置位 pipeline 取消事件并应答 ok。"""

    def test_cancel_route_sets_event_and_responds(self) -> None:
        handler = _StatusHandler.__new__(_StatusHandler)
        handler.path = "/v1/images/cancel"
        payload_holder = {}

        class _Reader:
            def __call__(self):
                payload_holder["called"] = True
                return {}

        handler._read_json = _Reader()
        from image_gen import pipeline
        pipeline._CANCEL_EVENT.clear()
        try:
            with patch("image_gen.pipeline.cancel_generation") as cancel_mock:
                handler.do_POST()
            cancel_mock.assert_called_once_with()
            self.assertEqual(
                handler.response,
                ({"ok": True, "cancelled": True}, HTTPStatus.OK),
            )
        finally:
            pipeline._CANCEL_EVENT.clear()


class EngineProbeRouteTests(unittest.TestCase):
    """GET /comfy/engine/probe(11-02「测试连接」:sidecar 服务端代理探引擎,绕渲染层
    CSP connect-src 不放行 http+局域网 IP 的限制)。"""

    def _probe(self, query: dict) -> None:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        handler._comfy("GET", "/comfy/engine/probe", {}, query)
        return handler  # type: ignore[return-value]

    def test_default_probes_effective_engine_and_reports_version_device(self) -> None:
        import json as _json

        class _Resp:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return _json.dumps({
                    "system": {"comfyui_version": "0.42.0"},
                    "devices": [{"name": "cuda:0 NVIDIA RTX PRO 4000 Blackwell : cudaMallocAsync"}],
                }).encode()

        with patch("comfyui.engine_manager.engine_manager") as em, patch(
            "urllib.request.urlopen", return_value=_Resp()
        ) as urlopen:
            em.return_value.remote_engine_status.return_value = {
                "url": "http://192.168.0.101:17000",
                "effective": "http://192.168.0.101:17000",
                "source": "settings",
            }
            handler = self._probe({})
        urlopen.assert_called_once_with("http://192.168.0.101:17000/system_stats", timeout=10)
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.OK)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["comfyui_version"], "0.42.0")
        self.assertEqual(payload["device"], "NVIDIA RTX PRO 4000 Blackwell")

    def test_explicit_url_param_wins_over_effective(self) -> None:
        import json as _json

        class _Resp:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return _json.dumps({"comfyui_version": "0.42.0", "devices": []}).encode()

        with patch("comfyui.engine_manager.engine_manager") as em, patch(
            "urllib.request.urlopen", return_value=_Resp()
        ) as urlopen:
            em.return_value.remote_engine_status.return_value = {"effective": "http://127.0.0.1:17000", "source": "managed"}
            handler = self._probe({"url": ["http://192.168.0.101:17000/"]})
        urlopen.assert_called_once_with("http://192.168.0.101:17000/system_stats", timeout=10)
        self.assertEqual(handler.response[0]["url"], "http://192.168.0.101:17000/")
        self.assertTrue(handler.response[0]["ok"])

    def test_bad_scheme_is_rejected_without_probe(self) -> None:
        with patch("urllib.request.urlopen") as urlopen:
            handler = self._probe({"url": ["ftp://192.168.0.101:17000"]})
        urlopen.assert_not_called()
        payload, _ = handler.response
        self.assertFalse(payload["ok"])
        self.assertIn("http(s)", payload["error"])

    def test_engine_unreachable_reports_ok_false_with_error(self) -> None:
        from urllib import error as urllib_error

        with patch("comfyui.engine_manager.engine_manager") as em, patch(
            "urllib.request.urlopen", side_effect=urllib_error.URLError("Connection refused")
        ):
            em.return_value.remote_engine_status.return_value = {"effective": "http://192.168.0.101:17000", "source": "settings"}
            handler = self._probe({})
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.OK)
        self.assertFalse(payload["ok"])
        self.assertIn("Connection refused", payload["error"])


class RemoteSidecarProxyRouteTests(unittest.TestCase):
    """远端 sidecar 代理契约(11-02 S4;C4 修正:远端引擎≠远端 sidecar——代理
    目标=远端引擎 URL 的主机名+固定 sidecar 端口 17595,引擎端口不作数):
    GET /comfy/workflows(H3)与 GET /models/status(H4)远端生效时转发远端
    sidecar 并透传应答;未配远端=本机行为零迁移;远端断=诚实错
    (remote-sidecar-unreachable),绝不静默回落本机库/本机 inventory。
    11-02 S4 复核修:①代理须携带凭据(远端 sidecar 非 /health 全令牌闸且装机
    令牌双机各异——MANYING_REMOTE_IMAGE_TOKEN 优先,缺省转发入站凭据);
    ②远端 401/403=鉴权失败诚实分报(remote-sidecar-auth),不得被 URLError
    兜底误诊成「未运行或不可达」。"""

    REMOTE_ENGINE = "http://192.168.0.101:17000"
    REMOTE_SIDECAR = "http://192.168.0.101:17595"

    def setUp(self) -> None:
        # 11-03 令牌文件优先源:密封 comfyui 家——机器级 remote-image-token.txt
        # 真值不得渗入契约测(否则本类 env 优先/入站回落/裸请求断言被装机文件劫持)。
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        seal_home = patch("comfyui.manifest.comfy_home", return_value=Path(self._tmp.name))
        seal_home.start()
        self.addCleanup(seal_home.stop)

    class _Resp:
        def __init__(self, payload: dict) -> None:
            import json as _json

            self._body = _json.dumps(payload, ensure_ascii=False).encode()

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return self._body

    def _workflows(self, query: dict | None = None, headers: dict | None = None):
        handler = _ComfyHandler.__new__(_ComfyHandler)
        handler.headers = Message()
        for key, value in (headers or {}).items():
            handler.headers[key] = value
        handler._comfy("GET", "/comfy/workflows", {}, query or {})
        return handler

    def _models_status(self, headers: dict | None = None):
        handler = _StatusHandler.__new__(_StatusHandler)
        handler.headers = Message()
        for key, value in (headers or {}).items():
            handler.headers[key] = value
        handler.path = "/models/status"
        handler.do_GET()
        return handler

    @staticmethod
    def _proxied_request(urlopen):
        """断言面:代理恒以 (urllib Request, timeout=10) 单次调用 urlopen。"""
        urlopen.assert_called_once()
        args, kwargs = urlopen.call_args
        assert kwargs == {"timeout": 10}
        return args[0]

    @staticmethod
    def _request_headers(request) -> dict:
        """Request 自定义头小写化快照(urllib 存储键名经 capitalize,比小写键稳)。"""
        return {key.lower(): value for key, value in request.header_items()}

    def test_sidecar_base_takes_remote_host_with_fixed_sidecar_port(self) -> None:
        # C4 核心契约:主机名跟远端引擎走,端口恒 sidecar 17595(≠引擎 17000)
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ):
            self.assertEqual(server._remote_sidecar_base_url(), self.REMOTE_SIDECAR)
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=None,
        ):
            self.assertIsNone(server._remote_sidecar_base_url())

    def test_remote_workflows_forwards_to_remote_sidecar_and_passes_reply_through(self) -> None:
        from urllib.parse import urlencode

        reply = {"workflows": [{"id": "1_图片/krea2-daojie-t2i.json", "nodeCount": 12}]}
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch.dict("os.environ", {server.REMOTE_TOKEN_ENV: ""}), patch(
            "urllib.request.urlopen", return_value=self._Resp(reply)
        ) as urlopen, patch("comfyui.plugin_manager.list_workflows") as list_local:
            handler = self._workflows({"prefix": ["1_图片"], "light": ["1"]})
        expected_query = urlencode({"prefix": ["1_图片"], "light": ["1"]}, doseq=True)
        request = self._proxied_request(urlopen)
        self.assertEqual(
            request.full_url, f"{self.REMOTE_SIDECAR}/comfy/workflows?{expected_query}"
        )
        # 远端令牌未配+入站无凭据=裸请求(403 由远端诚实分报,见专项用例)
        self.assertEqual(self._request_headers(request), {})
        list_local.assert_not_called()  # 远端生效=列表以引擎侧库为准,不读本机库
        self.assertEqual(handler.response, (reply, HTTPStatus.OK))

    def test_local_workflows_unchanged_without_remote_engine(self) -> None:
        reply = {"workflows": [{"id": "1_图片/krea2-daojie-t2i.json"}]}
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=None,
        ), patch("urllib.request.urlopen") as urlopen, patch(
            "comfyui.plugin_manager.list_workflows", return_value=reply
        ) as list_local:
            handler = self._workflows({"prefix": ["1_图片"], "light": ["1"]})
        urlopen.assert_not_called()
        list_local.assert_called_once_with(prefix="1_图片", light=True)
        self.assertEqual(handler.response, (reply, HTTPStatus.OK))

    def test_remote_workflows_unreachable_reports_honest_error_without_local_fallback(self) -> None:
        from urllib import error as urllib_error

        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch(
            "urllib.request.urlopen", side_effect=urllib_error.URLError("Connection refused")
        ) as urlopen, patch("comfyui.plugin_manager.list_workflows") as list_local:
            handler = self._workflows({})
        request = self._proxied_request(urlopen)
        self.assertEqual(request.full_url, f"{self.REMOTE_SIDECAR}/comfy/workflows")
        list_local.assert_not_called()  # 不静默回落本机
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.BAD_GATEWAY)
        self.assertEqual(payload["error"]["code"], "remote-sidecar-unreachable")
        self.assertIn("远端引擎管理服务未运行", payload["error"]["message"])

    def test_remote_models_status_forwards_to_remote_sidecar(self) -> None:
        reply = {"models": [{"modelName": "qwen-image-edit-2511", "bigFilesSource": "comfyui"}]}
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch("urllib.request.urlopen", return_value=self._Resp(reply)) as urlopen, patch(
            "image_gen.model_inventory.build_model_status"
        ) as build_local:
            handler = self._models_status()
        request = self._proxied_request(urlopen)
        self.assertEqual(request.full_url, f"{self.REMOTE_SIDECAR}/models/status")
        build_local.assert_not_called()  # 库存以引擎侧实况为准
        self.assertEqual(handler.response, (reply, HTTPStatus.OK))

    def test_local_models_status_unchanged_without_remote_engine(self) -> None:
        rows = [
            {
                "modelName": "qwen-image-edit-2511",
                "bigFilesSource": "comfyui",
                "pointedFiles": [],
                "smallPiecesReady": True,
            }
        ]
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=None,
        ), patch("urllib.request.urlopen") as urlopen, patch(
            "image_gen.model_inventory.build_model_status", return_value=rows
        ) as build_local:
            handler = self._models_status()
        urlopen.assert_not_called()
        build_local.assert_called_once_with()
        self.assertEqual(handler.response, ({"models": rows}, HTTPStatus.OK))

    def test_remote_models_status_unreachable_reports_honest_error(self) -> None:
        from urllib import error as urllib_error

        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch(
            "urllib.request.urlopen", side_effect=urllib_error.URLError("timed out")
        ), patch("image_gen.model_inventory.build_model_status") as build_local:
            handler = self._models_status()
        build_local.assert_not_called()  # 不静默回落本机 inventory
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.BAD_GATEWAY)
        self.assertEqual(payload["error"]["code"], "remote-sidecar-unreachable")
        self.assertIn("远端引擎管理服务未运行", payload["error"]["message"])

    # ── 11-02 S4 复核修:凭据携带与 403 诚实分报 ──────────────────────

    def test_remote_proxy_carries_remote_token_env_credential(self) -> None:
        # 装机令牌双机各异:转发入站(本机)令牌对远端必 403——远端令牌经
        # MANYING_REMOTE_IMAGE_TOKEN 配到 Mac(electron spawn env 透传),优先携带
        reply = {"workflows": []}
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch.dict("os.environ", {server.REMOTE_TOKEN_ENV: "win-side-token"}), patch(
            "urllib.request.urlopen", return_value=self._Resp(reply)
        ) as urlopen:
            handler = self._workflows({}, headers={"X-Manying-Image-Token": "mac-local-token"})
        request = self._proxied_request(urlopen)
        self.assertEqual(
            self._request_headers(request),
            {"x-manying-image-token": "win-side-token"},  # env 优先,不吃本机入站令牌
        )
        self.assertEqual(handler.response, (reply, HTTPStatus.OK))

    def test_remote_proxy_forwards_inbound_credentials_without_env(self) -> None:
        # env 未配(空串)=回落转发入站凭据(双机手工对齐令牌的部署可用)
        reply = {"models": []}
        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch.dict("os.environ", {server.REMOTE_TOKEN_ENV: ""}), patch(
            "urllib.request.urlopen", return_value=self._Resp(reply)
        ) as urlopen:
            handler = self._models_status(
                headers={
                    "Authorization": "Bearer mac-local-token",
                    "X-Manying-Image-Token": "mac-local-token",
                }
            )
        request = self._proxied_request(urlopen)
        self.assertEqual(
            self._request_headers(request),
            {
                "authorization": "Bearer mac-local-token",
                "x-manying-image-token": "mac-local-token",
            },
        )
        self.assertEqual(handler.response, (reply, HTTPStatus.OK))

    def test_remote_proxy_403_reports_auth_failure_not_service_down(self) -> None:
        # 远端在跑但拒令牌:403≠「服务未运行」——HTTPError⊂URLError,旧代码被
        # 兜底 except 误诊成 502 unreachable;修后如实分报鉴权失败+配置指引
        from urllib import error as urllib_error

        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch(
            "urllib.request.urlopen",
            side_effect=urllib_error.HTTPError(
                f"{self.REMOTE_SIDECAR}/comfy/workflows", 403, "Forbidden", None, None
            ),
        ), patch("comfyui.plugin_manager.list_workflows") as list_local:
            handler = self._workflows({})
        list_local.assert_not_called()  # 不静默回落本机
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.FORBIDDEN)
        self.assertEqual(payload["error"]["code"], "remote-sidecar-auth")
        self.assertIn("鉴权失败", payload["error"]["message"])
        self.assertIn(server.REMOTE_TOKEN_ENV, payload["error"]["message"])
        self.assertNotIn("未运行", payload["error"]["message"])

    def test_remote_proxy_other_http_error_reports_actual_status(self) -> None:
        from urllib import error as urllib_error

        with patch(
            "engines.image_engine.comfyui_bridge.remote_engine_url_from_settings",
            return_value=self.REMOTE_ENGINE,
        ), patch(
            "urllib.request.urlopen",
            side_effect=urllib_error.HTTPError(
                f"{self.REMOTE_SIDECAR}/models/status", 500, "Internal Server Error", None, None
            ),
        ), patch("image_gen.model_inventory.build_model_status") as build_local:
            handler = self._models_status()
        build_local.assert_not_called()  # 不静默回落本机
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.BAD_GATEWAY)
        self.assertEqual(payload["error"]["code"], "remote-sidecar-error")
        self.assertIn("HTTP 500", payload["error"]["message"])


class RemoteSidecarProxyTokenFileTests(unittest.TestCase):
    """11-03 S4 远端代理鉴权修:凭据链文件优先——comfyui 家 remote-image-token.txt
    (deploy-dual.sh B7 自动同步 Windows 侧装机令牌)优先于
    MANYING_REMOTE_IMAGE_TOKEN,再回落转发入站凭据。三路:文件存在/不存在/
    内容空白→凭据选择正确(双机令牌各异,转发本机令牌对远端必 403)。"""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self._home = Path(self._tmp.name)

    def _seal_home(self):
        return patch("comfyui.manifest.comfy_home", return_value=self._home)

    @staticmethod
    def _handler(headers: dict | None = None) -> _ComfyHandler:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        handler.headers = Message()
        for key, value in (headers or {}).items():
            handler.headers[key] = value
        return handler

    def test_token_file_present_wins_over_env_and_inbound(self) -> None:
        # 文件存在(带尾随空白/CRLF):文件令牌胜出——env 与入站(本机)令牌都
        # 不带;trailing whitespace strip 后干净投递
        (self._home / server.REMOTE_TOKEN_FILE_NAME).write_text(
            "win-file-token \r\n", encoding="utf-8"
        )
        with self._seal_home(), patch.dict(
            "os.environ", {server.REMOTE_TOKEN_ENV: "win-env-token"}
        ):
            handler = self._handler({"X-Manying-Image-Token": "mac-local-token"})
            self.assertEqual(
                handler._remote_sidecar_credentials(),
                {"X-Manying-Image-Token": "win-file-token"},
            )

    def test_token_file_missing_falls_through_to_env_then_inbound(self) -> None:
        # 文件不存在:env 配了=env 令牌;env 也空=回落转发入站凭据(11-02 现行链)
        with self._seal_home(), patch.dict(
            "os.environ", {server.REMOTE_TOKEN_ENV: "win-env-token"}
        ):
            self.assertEqual(
                self._handler()._remote_sidecar_credentials(),
                {"X-Manying-Image-Token": "win-env-token"},
            )
        with self._seal_home(), patch.dict(
            "os.environ", {server.REMOTE_TOKEN_ENV: ""}
        ):
            handler = self._handler(
                {
                    "Authorization": "Bearer mac-local-token",
                    "X-Manying-Image-Token": "mac-local-token",
                }
            )
            self.assertEqual(
                handler._remote_sidecar_credentials(),
                {
                    "Authorization": "Bearer mac-local-token",
                    "X-Manying-Image-Token": "mac-local-token",
                },
            )

    def test_token_file_blank_falls_through_to_env(self) -> None:
        # 内容空白(纯空白字符):视同未配,继续 env→inbound 链
        (self._home / server.REMOTE_TOKEN_FILE_NAME).write_text(
            "   \r\n\n", encoding="utf-8"
        )
        with self._seal_home(), patch.dict(
            "os.environ", {server.REMOTE_TOKEN_ENV: "win-env-token"}
        ):
            self.assertEqual(
                self._handler()._remote_sidecar_credentials(),
                {"X-Manying-Image-Token": "win-env-token"},
            )


class EngineFreeRouteTests(unittest.TestCase):
    """POST /comfy/engine/free(1112 recavsr-mainline:三采两段拆链的段间动作):
    包 engine_health.free_memory(unload_models=true+free_memory=true,短超时吞错),
    base 与执行链同源(comfyui.execute._engine_url);引擎不可达降级应答不 5xx。"""

    def _free(self) -> "_ComfyHandler":
        handler = _ComfyHandler.__new__(_ComfyHandler)
        handler._comfy("POST", "/comfy/engine/free", {}, {})
        return handler

    def test_free_proxies_engine_health_with_execute_chain_base(self) -> None:
        with patch("comfyui.execute._engine_url", return_value="http://127.0.0.1:17598") as url_mock, patch(
            "engines.image_engine.engine_health.free_memory", return_value=True
        ) as free_mock:
            handler = self._free()
        url_mock.assert_called_once_with()
        free_mock.assert_called_once_with("http://127.0.0.1:17598")
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.OK)
        self.assertEqual(payload, {"freed": True, "engineOnline": True, "url": "http://127.0.0.1:17598"})

    def test_engine_unreachable_degrades_to_freed_false_not_5xx(self) -> None:
        with patch("comfyui.execute._engine_url", return_value="http://192.168.0.101:17000"), patch(
            "engines.image_engine.engine_health.free_memory", return_value=False
        ):
            handler = self._free()
        payload, status = handler.response
        self.assertEqual(status, HTTPStatus.OK)
        self.assertFalse(payload["freed"])
        self.assertFalse(payload["engineOnline"])


class BridgeActionAccessLogTests(unittest.TestCase):
    """R-F1(1207 桥动作收尾):GET /comfy/bridge/actions 的 2xx 行不进访问日志(宿主 500
    毫秒快轮询取件,r5 一个会话 3012 行占 55%,10MB 封顶后停写);非 2xx(403 无效本地
    令牌)、同路径的 POST(提交)、别的端点照记——真机取证靠提交行对「点击→入队」时刻。"""

    _PATH = "/comfy/bridge/actions"

    @staticmethod
    def _log_request(command: str, path: str, code, size: str = "-"):
        """裸处理器上调一次 log_request,返回替身 print(既例见本件对 builtins.print 的 patch)。"""
        handler = server.Handler.__new__(server.Handler)
        handler.command = command
        handler.path = path
        handler.requestline = f"{command} {path} HTTP/1.1"
        with patch("builtins.print") as printed:
            handler.log_request(code, size)
        return printed

    def test_take_actions_success_line_is_not_logged_but_403_and_other_endpoints_are(self) -> None:
        # 成功行不记:int 与 HTTPStatus 两种状态码写法;裸路径与带查询串(宿主取件恒带 ?cursor=)
        silent = [
            (self._PATH, 200, "-"),
            (self._PATH, HTTPStatus.OK, "123"),
            (f"{self._PATH}?cursor=12", 200, "-"),
            (f"{self._PATH}?cursor=12", HTTPStatus.OK, "123"),
        ]
        for path, code, size in silent:
            with self.subTest(path=path, code=code):
                self._log_request("GET", path, code, size).assert_not_called()

        # 照记且各一行、行里带状态码:同路径的 403、同路径的 POST、别的端点
        logged = [
            ("GET", self._PATH, 403),
            ("GET", self._PATH, HTTPStatus.FORBIDDEN),
            ("POST", self._PATH, 200),
            ("GET", "/comfy/bridge/storyboards", 200),
        ]
        for command, path, code in logged:
            with self.subTest(command=command, path=path, code=code):
                printed = self._log_request(command, path, code)
                printed.assert_called_once()
                self.assertIn(str(code), printed.call_args.args[0])


class BridgeAudioStageStashRouteTests(unittest.TestCase):
    """1210 第五期第二段:两组暂存路由(与 T2 人审/T3 文档暂存同管线不同段)——
    POST /comfy/bridge/stage/chapter-audio、/comfy/bridge/stage/shot-sfx:画布把生成载荷
    (歌词/谱文本/提示词,必超 note 2000 字上限)暂存进引擎家 bridge-inbox/stage/<段>/
    <saveId>.json,回 saveId;宿主 GET 同路由按 saveId 取件,取件即摘。状态码与错误码同 doc
    那组:形状不对 400(-invalid)、超限 413(-too-large)、件不存在 404(-missing)。
    例里密封 comfyui 家:暂存件只落临时目录。"""

    _CHAPTER_PATH = "/comfy/bridge/stage/chapter-audio"
    _SFX_PATH = "/comfy/bridge/stage/shot-sfx"

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        seal_home = patch("comfyui.manifest.comfy_home", return_value=Path(self._tmp.name))
        seal_home.start()
        self.addCleanup(seal_home.stop)

    @staticmethod
    def _chapter_payload(**overrides) -> dict:
        payload = {
            "projectId": "project-a",
            "episodeId": "chapter-001",
            "mode": "single",
            "style": "国风管弦,中速,庄重",
            "lyrics": "[intro]\n[verse]\n[chorus]\n[bridge]\n[outro]",
        }
        payload.update(overrides)
        return payload

    @staticmethod
    def _sfx_payload(**overrides) -> dict:
        payload = {
            "projectId": "project-a",
            "episodeId": "chapter-001",
            "shotId": "sb-c1-001",
            "prompt": "短促的呼啸声,快速掠过",
            "seed": 42,
            "seconds": 2,
        }
        payload.update(overrides)
        return payload

    def _comfy(self, method: str, path: str, payload: dict | None = None, query: dict | None = None) -> _ComfyHandler:
        handler = _ComfyHandler.__new__(_ComfyHandler)
        handler._comfy(method, path, payload or {}, query or {})
        return handler

    def _assert_error(self, handler: _ComfyHandler, status: HTTPStatus, code: str) -> None:
        body, actual = handler.response
        self.assertEqual(actual, status)
        self.assertEqual(body["error"]["code"], code)

    def test_chapter_audio_stash_post_then_host_get_consumes(self) -> None:
        # 谱文本 >2000 字(note 上限)=结构化暂存的立项理由;完整到达不截断
        payload = self._chapter_payload(mode="render-by-score", abcText="X:1\n" + "|:GABc d2 e2 |\n" * 900)
        handler = self._comfy("POST", self._CHAPTER_PATH, payload)
        body, status = handler.response
        self.assertEqual(status, HTTPStatus.OK)
        self.assertEqual(set(body), {"saveId", "bytes"})
        self.assertRegex(body["saveId"], r"^[0-9a-f]{32}$")
        self.assertGreater(body["bytes"], 2000)
        save_id = body["saveId"]
        taken = self._comfy("GET", self._CHAPTER_PATH, query={"saveId": [save_id]})
        self.assertEqual(taken.response, (payload, HTTPStatus.OK))
        # 取件即摘除:再取=404(宿主消费一次;重复动作幂等空回执)
        self._assert_error(self._comfy("GET", self._CHAPTER_PATH, query={"saveId": [save_id]}),
                           HTTPStatus.NOT_FOUND, "bridge-stage-chapter-audio-missing")

    def test_chapter_audio_stash_get_unknown_save_id_is_404(self) -> None:
        self._assert_error(self._comfy("GET", self._CHAPTER_PATH, query={"saveId": ["0" * 32]}),
                           HTTPStatus.NOT_FOUND, "bridge-stage-chapter-audio-missing")

    def test_chapter_audio_stash_invalid_is_400_and_oversize_is_413(self) -> None:
        self._assert_error(self._comfy("POST", self._CHAPTER_PATH, self._chapter_payload(style=" ")),
                           HTTPStatus.BAD_REQUEST, "bridge-stage-chapter-audio-invalid")
        self._assert_error(
            self._comfy("POST", self._CHAPTER_PATH,
                        self._chapter_payload(mode="render-by-score", abcText="X" * (65_536 + 1))),
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "bridge-stage-chapter-audio-too-large")
        self._assert_error(
            self._comfy("POST", self._CHAPTER_PATH, self._chapter_payload(lyrics="词" * (2 * 1024 * 1024))),
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "bridge-stage-chapter-audio-too-large")
        self._assert_error(self._comfy("GET", self._CHAPTER_PATH, query={"saveId": ["../escape"]}),
                           HTTPStatus.BAD_REQUEST, "bridge-stage-chapter-audio-invalid")

    def test_shot_sfx_stash_post_then_host_get_consumes(self) -> None:
        payload = self._sfx_payload(seconds=2.5)
        handler = self._comfy("POST", self._SFX_PATH, payload)
        body, status = handler.response
        self.assertEqual(status, HTTPStatus.OK)
        self.assertEqual(set(body), {"saveId", "bytes"})
        save_id = body["saveId"]
        taken = self._comfy("GET", self._SFX_PATH, query={"saveId": [save_id]})
        self.assertEqual(taken.response, (payload, HTTPStatus.OK))
        self._assert_error(self._comfy("GET", self._SFX_PATH, query={"saveId": [save_id]}),
                           HTTPStatus.NOT_FOUND, "bridge-stage-shot-sfx-missing")

    def test_shot_sfx_stash_get_unknown_save_id_is_404(self) -> None:
        self._assert_error(self._comfy("GET", self._SFX_PATH, query={"saveId": ["0" * 32]}),
                           HTTPStatus.NOT_FOUND, "bridge-stage-shot-sfx-missing")

    def test_shot_sfx_stash_invalid_is_400_and_oversize_is_413(self) -> None:
        self._assert_error(self._comfy("POST", self._SFX_PATH, self._sfx_payload(seed="42")),
                           HTTPStatus.BAD_REQUEST, "bridge-stage-shot-sfx-invalid")
        self._assert_error(self._comfy("POST", self._SFX_PATH, self._sfx_payload(prompt="效" * (2 * 1024 * 1024))),
                           HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "bridge-stage-shot-sfx-too-large")
        self._assert_error(self._comfy("GET", self._SFX_PATH, query={"saveId": ["../escape"]}),
                           HTTPStatus.BAD_REQUEST, "bridge-stage-shot-sfx-invalid")

    def test_stash_routes_only_read_their_own_section(self) -> None:
        """件只认自己的段:章音频的 saveId 从音效路由取不到(404);不对号的取件不摘件。"""
        posted, _ = self._comfy("POST", self._CHAPTER_PATH, self._chapter_payload()).response
        self._assert_error(self._comfy("GET", self._SFX_PATH, query={"saveId": [posted["saveId"]]}),
                           HTTPStatus.NOT_FOUND, "bridge-stage-shot-sfx-missing")
        taken = self._comfy("GET", self._CHAPTER_PATH, query={"saveId": [posted["saveId"]]})
        self.assertEqual(taken.response, (self._chapter_payload(), HTTPStatus.OK))

    def test_post_body_over_cap_rejected_before_reading(self) -> None:
        """do_POST 读体前按 Content-Length 拒 413:两组新路由与 T2/T3 同一道前置门,不读体、不截断。"""

        class _NoRead:
            def read(self, *_args, **_kwargs):
                raise AssertionError("超限请求体不得被读取")

        for path in (self._CHAPTER_PATH, self._SFX_PATH):
            with self.subTest(path=path):
                handler = _ComfyHandler.__new__(_ComfyHandler)
                handler.headers = {"Content-Length": str(2 * 1024 * 1024 + 1)}
                handler.path = path
                handler.rfile = _NoRead()
                handler.do_POST()
                self._assert_error(handler, HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "bridge-stage-stash-too-large")

    def test_do_post_then_do_get_roundtrip_over_http_entry(self) -> None:
        """走真入口 do_POST/do_GET(读体、解析查询串)各一次:合法件往返一致。"""
        payload = self._sfx_payload(seconds=2.5)
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        posted = _ComfyHandler.__new__(_ComfyHandler)
        posted.headers = Message()
        posted.headers["Content-Length"] = str(len(body))
        posted.path = self._SFX_PATH
        posted.rfile = BytesIO(body)
        posted.do_POST()
        self.assertEqual(posted.response[1], HTTPStatus.OK)
        save_id = posted.response[0]["saveId"]
        fetched = _ComfyHandler.__new__(_ComfyHandler)
        fetched.path = f"{self._SFX_PATH}?saveId={save_id}"
        fetched.do_GET()
        self.assertEqual(fetched.response, (payload, HTTPStatus.OK))


if __name__ == "__main__":
    unittest.main()
