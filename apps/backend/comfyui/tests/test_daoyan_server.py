# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""导演台面板路由测试(11-13-director-console-remake 阶段3.5,1114)。

被测对象 = my_nodes/daoyan_server.py:
- 纯函数注入 tmp app-home:projects 合并(locations 路径权威覆盖 store
  location)+activeProjectId;chapters 扫 drama 文件+章名双 fallback
  (chapters/ 首行→drama 首行→空)+缺目录 error;logs 尾读 N 行+chapter
  含 /、\\、..、>80 拒收
- 双环境降级:store 缺→error+空表;MYSTUDIO_APP_HOME 已设但缺=响亮
  print 原路返回不偷滑
- install 壳:伪 aiohttp/server 模块(零真 aiohttp)断言三路由响应形状
  (projects 200/chapters 200+404/logs 200+400+404)
"""
from __future__ import annotations

import asyncio
import json
import sys
import types
from urllib.parse import parse_qs, quote, urlsplit

import pytest

from comfyui.my_nodes import daoyan_data as dd
from comfyui.my_nodes import daoyan_server as ds


def _mk_app_home(tmp_path, projects=None, active=None, locations=None):
    home = tmp_path / "apphome"
    home.mkdir(parents=True, exist_ok=True)
    (home / "projects").mkdir(exist_ok=True)
    if projects is not None:
        (home / "projects" / "mystudio-project-store.json").write_text(
            json.dumps({"state": {"projects": projects,
                                  "activeProjectId": active}, "version": 0},
                       ensure_ascii=False), encoding="utf-8")
    if locations is not None:
        (home / "project-locations.json").write_text(
            json.dumps({"version": 1, "locations": locations},
                       ensure_ascii=False), encoding="utf-8")
    return home


def _mk_project(tmp_path, name="p1", chapters=(), chapter_titles=None,
                drama_first_lines=None):
    root = tmp_path / "proj" / name
    (root / "novel" / "drama").mkdir(parents=True, exist_ok=True)
    (root / "novel" / "chapters").mkdir(exist_ok=True)
    for i in chapters:
        (root / "novel" / "drama" / f"chapter-{i:03d}_漫剧.md").write_text(
            (drama_first_lines or {}).get(i, f"# 道劫 EP{i:02d}"),
            encoding="utf-8")
        title = (chapter_titles or {}).get(i)
        if title is not None:
            (root / "novel" / "chapters" / f"chapter-{i:03d}.md").write_text(
                f"# {title}", encoding="utf-8")
    return root


# ── 纯函数:projects/chapters/logs ────────────────────────────────────

def test_projects_merge_locations_store_active(tmp_path):
    root = _mk_project(tmp_path)
    home = _mk_app_home(
        tmp_path,
        projects=[{"id": "p1", "name": "道劫", "location": "/old/path"},
                  {"id": "p2", "name": "备选", "location": str(root)}],
        active="p1",
        locations={"p1": str(root)})
    data = ds.list_projects(home)
    assert data["activeProjectId"] == "p1"
    assert not data.get("error")
    by_id = {p["id"]: p for p in data["projects"]}
    assert by_id["p1"]["location"] == str(root)  # locations=路径权威覆盖
    assert by_id["p2"]["location"] == str(root)  # 无 locations 条目→store 兜底
    assert by_id["p1"]["name"] == "道劫"


def test_projects_store_missing_error(tmp_path):
    data = ds.list_projects(_mk_app_home(tmp_path))
    assert data["projects"] == [] and data["activeProjectId"] is None
    assert data["error"]  # 缺/坏→error 字段+空表,不炸


def test_chapters_scan_dual_fallback(tmp_path):
    root = _mk_project(tmp_path, chapters=[1, 2],
                       chapter_titles={1: "第1章：断剑为谁而鸣"},
                       drama_first_lines={2: "# 道劫 EP01：断剑初醒"})
    home = _mk_app_home(tmp_path,
                        projects=[{"id": "p1", "name": "道劫",
                                   "location": str(root)}],
                        active="p1")
    data = ds.list_chapters(home, "p1")
    assert data["count"] == 2 and not data.get("error")
    c1, c2 = data["chapters"]
    assert c1["id"] == "chapter-001" and c1["n"] == 1
    assert c1["title"] == "第1章：断剑为谁而鸣"  # chapters/ 首行
    assert c2["id"] == "chapter-002"
    assert c2["title"] == "道劫 EP01：断剑初醒"  # fallback:drama 首行


def test_chapters_missing_project_or_dir(tmp_path):
    home = _mk_app_home(tmp_path, projects=[], active=None)
    assert ds.list_chapters(home, "nope").get("error")  # pid 不在册
    home2 = _mk_app_home(
        tmp_path,
        projects=[{"id": "p1", "name": "x", "location": str(tmp_path / "gone")}])
    data = ds.list_chapters(home2, "p1")
    assert data["chapters"] == [] and data["count"] == 0
    assert data.get("error")  # 位置盘上不存在


def test_read_run_log_tail_and_reject(tmp_path):
    out_root = tmp_path / "out"
    log_dir = out_root / "video/导演台" / "c001"
    log_dir.mkdir(parents=True)
    (log_dir / "run-log.txt").write_text(
        "\n".join(f"L{i}" for i in range(10)), encoding="utf-8")
    data = ds.read_run_log(out_root, "c001", 3)
    assert data["lines"] == ["L7", "L8", "L9"]
    assert "run-log.txt" in data["path"] and not data.get("error")
    # 拒收:路径分隔/../超长(防穿越真边界;中文章名放行=缺失面)
    for bad in ("a/b", "a\\b", "..", "x" * 81, "第" * 41 + "章" * 40):
        assert ds.read_run_log(out_root, bad)["error"], bad
    assert "不存在" in ds.read_run_log(out_root, "不存在的章")["error"]


def test_app_home_env_loud_missing(tmp_path, monkeypatch, capsys):
    gone = tmp_path / "gone-home"
    monkeypatch.setenv("MYSTUDIO_APP_HOME", str(gone))
    home = ds._app_home()
    assert home == gone  # 已设但缺=响亮降级原路返回,不偷滑低层
    assert "MYSTUDIO_APP_HOME" in capsys.readouterr().out
    data = ds.list_projects(home)  # 双环境降级:error+空表
    assert data["projects"] == [] and data["error"]


# ── install 壳:伪 aiohttp/server 断言路由响应形状 ────────────────────

class _Resp:
    def __init__(self, payload, status=200):
        self.payload = payload
        self.status = status


class _Req:
    def __init__(self, query):
        self.rel_url = types.SimpleNamespace(query=query)  # dict.get 同面


def test_install_routes_shape(tmp_path, monkeypatch):
    root = _mk_project(tmp_path, chapters=[1],
                       chapter_titles={1: "第1章：断剑为谁而鸣"})
    home = _mk_app_home(
        tmp_path,
        projects=[{"id": "p1", "name": "道劫", "location": str(root)}],
        active="p1")
    monkeypatch.setenv("MYSTUDIO_APP_HOME", str(home))

    aiohttp = types.ModuleType("aiohttp")

    class _Web:
        @staticmethod
        def json_response(data, status=200):
            return _Resp(data, status)

    aiohttp.web = _Web()
    routes: dict = {}

    class _Routes:
        def get(self, path):
            def deco(fn):
                routes[path] = fn
                return fn
            return deco

        def post(self, path):
            def deco(fn):
                routes[path] = fn
                return fn
            return deco

    server = types.ModuleType("server")
    server.PromptServer = types.SimpleNamespace(
        instance=types.SimpleNamespace(routes=_Routes()))
    monkeypatch.setitem(sys.modules, "aiohttp", aiohttp)
    monkeypatch.setitem(sys.modules, "server", server)
    monkeypatch.setattr(ds, "_installed", False)
    ds.install()
    assert set(routes) == {"/my_daoyan/projects", "/my_daoyan/chapters",
                           "/my_daoyan/logs", "/my_daoyan/chapter_data",
                           "/my_daoyan/chapter_image",
                           "/my_daoyan/import_storyboard",
                           "/my_daoyan/input_media",
                           "/my_daoyan/upload_audio",
                           "/my_daoyan/shot_detail",
                           "/my_daoyan/chapter_videos",  # 1115 详情+章成片清单路由计入
                           "/my_daoyan/shot_table"}  # 1201 第三期 T1 整章 16 列

    # projects:200+activeProjectId
    out = asyncio.run(routes["/my_daoyan/projects"](_Req({})))
    assert out.status == 200
    assert out.payload["activeProjectId"] == "p1"
    assert [p["id"] for p in out.payload["projects"]] == ["p1"]

    # chapters:在册 200/不在册 404 带 error
    ch = asyncio.run(routes["/my_daoyan/chapters"](_Req({"project": "p1"})))
    assert ch.status == 200 and ch.payload["count"] == 1
    assert ch.payload["chapters"][0]["id"] == "chapter-001"
    miss = asyncio.run(routes["/my_daoyan/chapters"](_Req({"project": "zz"})))
    assert miss.status == 404 and miss.payload["error"]

    # logs:伪输出根注入(folder_paths 惰性位);400 非法/404 缺失/200 尾读
    out_root = tmp_path / "outroot"
    fake_fp = types.ModuleType("folder_paths")
    fake_fp.get_output_directory = lambda: str(out_root)
    monkeypatch.setitem(sys.modules, "folder_paths", fake_fp)
    bad = asyncio.run(routes["/my_daoyan/logs"](_Req({"chapter": "a/b"})))
    assert bad.status == 400 and bad.payload["error"]
    missing = asyncio.run(routes["/my_daoyan/logs"](_Req({"chapter": "c1"})))
    assert missing.status == 404 and missing.payload["error"]
    log_dir = out_root / "video/导演台" / "c1"
    log_dir.mkdir(parents=True)
    (log_dir / "run-log.txt").write_text("a\nb\nc\n", encoding="utf-8")
    ok = asyncio.run(routes["/my_daoyan/logs"](
        _Req({"chapter": "c1", "limit": "2"})))
    assert ok.status == 200
    assert ok.payload["lines"] == ["b", "c"]
    assert ok.payload["chapter"] == "c1"


# ══ 1115 缺口2/5/6:input_media/save_upload_audio/enhance_prompt ═════

def test_list_input_media_walk_order_whitelist_limit(tmp_path):
    """os.walk 递归含子夹;mtime 倒序(并列 name 稳定序);非图滤除;
    相对 posix 名;limit 钳;目录缺=error 不炸。"""
    media = tmp_path / "input"
    media.mkdir()

    def touch(rel, mtime):
        f = media / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"x")
        st = f.stat()
        import os
        os.utime(f, (st.st_atime, mtime))

    touch("a.png", 100)
    touch("b.jpg", 200)
    touch("3d/x.png", 300)
    touch("note.txt", 400)  # 非图滤除
    data = ds.list_input_media(media)
    assert data["count"] == 3 and not data.get("error")
    assert [f["name"] for f in data["files"]] \
        == ["3d/x.png", "b.jpg", "a.png"]  # mtime 倒序;子夹相对 posix 名
    # 并列 mtime→name 稳定序
    touch("z.png", 500)
    touch("y.png", 500)
    head = ds.list_input_media(media, 2)
    assert [f["name"] for f in head["files"]] == ["y.png", "z.png"]
    # limit 钳:m 系造足 500(盘上 510 图)→9999 钳 500 恒咬合;默认 200
    for i in range(500):
        touch(f"m{i:03d}.png", 600)
    full = ds.list_input_media(media, "9999")
    assert full["count"] == 500  # 510 件盘上,钳 500
    capped = ds.list_input_media(media)  # 默认 200
    assert capped["count"] == 200 and len(capped["files"]) == 200
    assert capped["files"][0]["name"] == "m000.png" \
        and capped["files"][-1]["name"] == "m199.png"
    assert ds.list_input_media(media, "0")["count"] == 1
    # 目录缺=error 不炸
    gone = ds.list_input_media(tmp_path / "gone")
    assert gone["files"] == [] and gone["count"] == 0 and gone.get("error")





def test_save_upload_audio_gates(tmp_path):
    """X-Filename sanitize(取 basename 防穿越)+后缀白名单+50MB 帽+落盘。"""
    inp = tmp_path / "input"
    ok = ds.save_upload_audio(inp, "ref.mp3", b"ID3data")
    assert ok["ok"] is True and ok["name"] == "ref.mp3"
    assert (inp / "ref.mp3").read_bytes() == b"ID3data"
    # sanitize:穿越名取 basename(父目录不落件)
    trav = ds.save_upload_audio(inp, "../evil.wav", b"x")
    assert trav["ok"] is True and (inp / "evil.wav").exists()
    assert not (tmp_path / "evil.wav").exists()
    # 白名单外/无后缀/空体/超 50MB 帽=拒
    assert not ds.save_upload_audio(inp, "a.exe", b"x")["ok"]
    assert not ds.save_upload_audio(inp, "noext", b"x")["ok"]
    assert not ds.save_upload_audio(inp, "a.mp3", b"")["ok"]
    assert not ds.save_upload_audio(
        inp, "big.mp3", b"x" * (50 * 1024 * 1024 + 1))["ok"]
    assert not (inp / "big.mp3").exists()


class _PostReq:
    """伪 POST request:raw read()+headers(enhance/upload_audio 消费面)。"""

    def __init__(self, body=b"", headers=None):
        self._body = body
        self.headers = headers or {}
        self.rel_url = types.SimpleNamespace(query={})

    async def read(self):
        return self._body


def test_install_new_routes_shape(tmp_path, monkeypatch):
    """三新路由注册+响应形状:input_media {files,count};upload_audio 落
    input/。"""
    routes: dict = {}
    aiohttp = types.ModuleType("aiohttp")

    class _Web:
        @staticmethod
        def json_response(data, status=200):
            return _Resp(data, status)

    aiohttp.web = _Web()

    class _Routes:
        def get(self, path):
            def deco(fn):
                routes[path] = fn
                return fn
            return deco

        post = get

    server = types.ModuleType("server")
    server.PromptServer = types.SimpleNamespace(
        instance=types.SimpleNamespace(routes=_Routes()))
    monkeypatch.setitem(sys.modules, "aiohttp", aiohttp)
    monkeypatch.setitem(sys.modules, "server", server)
    monkeypatch.setattr(ds, "_installed", False)
    ds.install()
    assert {"/my_daoyan/input_media", "/my_daoyan/upload_audio"} <= set(routes)
    assert "/my_daoyan/enhance_prompt" not in routes  # 1115 撤裁

    inp = tmp_path / "input"
    inp.mkdir()
    (inp / "p1.png").write_bytes(b"x")
    (inp / "p2.png").write_bytes(b"x")
    fake_fp = types.ModuleType("folder_paths")
    fake_fp.get_output_directory = lambda: str(tmp_path / "out")
    fake_fp.get_input_directory = lambda: str(inp)
    monkeypatch.setitem(sys.modules, "folder_paths", fake_fp)

    # input_media:200+{files,count},mtime 序缩略名
    out = asyncio.run(routes["/my_daoyan/input_media"](
        _Req({"limit": "10"})))
    assert out.status == 200
    assert out.payload["count"] == 2
    assert {f["name"] for f in out.payload["files"]} == {"p1.png", "p2.png"}

    # upload_audio:原始 body+X-Filename→落 input/
    up = asyncio.run(routes["/my_daoyan/upload_audio"](
        _PostReq(body=b"ID3data", headers={"X-Filename": "ref.mp3"})))
    assert up.status == 200 and up.payload["ok"] is True
    assert (inp / "ref.mp3").read_bytes() == b"ID3data"
    bad = asyncio.run(routes["/my_daoyan/upload_audio"](
        _PostReq(body=b"x", headers={"X-Filename": "a.exe"})))
    assert bad.status == 400 and bad.payload["ok"] is False


# ══ 1115 详情入 ComfyUI:shot_detail 路由 + print 九路由清单 ═══════

_LONG_PROMPT = "镜" * 300  # >160 字:证详情路由零截断(chapter_payload 才截)


def _mk_shard_project(tmp_path):
    """分片夹具:两分片并集(后片胜)+mediaRef/state 造三态。"""
    root = tmp_path / "proj" / "sb"
    cdir = root / "store" / "studio-workflow" / "chapters" / "chapter-001"
    cdir.mkdir(parents=True)

    def shard(name, shots):
        (cdir / name).write_text(json.dumps(
            {"state": {"storyboards": shots}, "version": 0},
            ensure_ascii=False), encoding="utf-8")

    shard("storyboards-001-aaa.json", [{
        "index": 1, "id": "sb-c1-001", "state": "ready",
        "prompt": _LONG_PROMPT, "videoDesc": "描述一", "lines": "台词一",
        "duration": 6, "trackKey": "001-01",
        "mediaRef": {"kind": "image", "path":
                     "project-file://p1/workflow-images/c1/sb1.png"},
        "associateAssetsNames": ["独孤剑尘", "青盐鞭"],
        # 1120 绑定三件套:镜级绑定(写入乱序,列按 slot 升序渲染)
        "assetBindings": [
            {"assetId": "char-1", "name": "独孤剑尘",
             "kind": "character", "slot": 2},
            {"assetId": "scene-1", "name": "夜街", "kind": "scene", "slot": 1},
            {"assetId": "prop-1", "name": "青盐鞭", "kind": "prop", "slot": 3},
        ],
        "shotSemantics": {"shotSize": "全景", "cameraMove": "极缓移",
                          "actionIn": "入画", "actionOut": "出画"},
        "orientation": "正面", "spatialRelation": "中轴", "emotion": "紧绷",
        "line": "旁白一", "sound": "音效:风", "revision": 3,
    }, {
        # state 非 ready+mediaRef 空:imageReady 必须 False(语义换算)
        "index": 2, "id": "sb-c1-002", "state": "pending",
        "prompt": "描述二", "lines": "", "duration": 8,
        "mediaRef": None,
    }])
    shard("storyboards-002-bbb.json", [{
        # mediaRef kind=video(H3 回写态):videoUrl 出、imageUrl 空
        "index": 3, "id": "sb-c1-003", "state": "ready",
        "prompt": "描述三", "lines": "台词三", "duration": 5,
        "mediaRef": {"kind": "video", "path":
                     "project-file://p1/media/ai-video/2026-11/s3.mp4"},
    }])
    return root


def test_shot_detail_sixteen_columns_uncut(tmp_path):
    """单镜模式:16 列全量(长 prompt 零截断)+imageReady 语义+URL 换算。"""
    root = _mk_shard_project(tmp_path)
    data = ds.shot_detail(root, "chapter-001", "sb-c1-001", "p1")
    shot = data["shot"]
    cols = shot["columns"]
    assert len(cols) == 16  # 16 列契约
    assert [c[0] for c in cols] == [
        "镜号", "场次", "画面描述", "视频描述", "时长", "景别", "运镜",
        "动作", "朝向", "空间关系", "情绪", "台词", "旁白", "音效",
        "关联资产", "绑定参考"]
    by_label = dict(cols)
    assert by_label["画面描述"] == _LONG_PROMPT  # 300 字全量≠160 截断
    assert by_label["台词"] == "台词一" and by_label["旁白"] == "旁白一"
    assert by_label["动作"] == "入画 → 出画"
    assert by_label["关联资产"] == "独孤剑尘、青盐鞭"
    # 1120 绑定三件套:镜级绑定列(写入乱序→slot 升序,类型映射)
    assert by_label["绑定参考"] == \
        "①夜街(场景)、②独孤剑尘(角色)、③青盐鞭(道具)"
    assert shot["imageReady"] is True  # state ready+mediaRef 可定位
    assert shot["imageUrl"] == ("/my_daoyan/chapter_image?project=p1"
                                "&rel=workflow-images%2Fc1%2Fsb1.png")
    assert shot["videoUrl"] == ""  # 图期镜无视频
    assert shot["revision"] == 3
    # 换算语义:pending 镜 imageReady False(分片无字面键)
    d2 = ds.shot_detail(root, "chapter-001", "sb-c1-002", "p1")
    assert d2["shot"]["imageReady"] is False
    assert d2["shot"]["imageUrl"] == ""
    # H3 回写态:videoUrl 出、imageUrl 空
    d3 = ds.shot_detail(root, "chapter-001", "sb-c1-003", "p1")
    assert d3["shot"]["videoUrl"].startswith("/my_daoyan/chapter_image")
    assert "media%2Fai-video%2F" in d3["shot"]["videoUrl"]
    assert d3["shot"]["imageUrl"] == ""
    # 缺镜/非法章
    assert ds.shot_detail(root, "chapter-001", "sb-xx", "p1").get("error")
    assert ds.shot_detail(root, "../etc", "sb-c1-001").get("error")


def test_shot_detail_asset_bindings_column(tmp_path):
    """1120 绑定三件套:「绑定参考」列 slot 排序+缺席空列+跨分片透传。"""
    root = _mk_shard_project(tmp_path)
    # 缺席镜(旧章无 assetBindings)=空列 None(渲染端退化「—」;
    # 不猜序,不重复「关联资产」纯名字展示)
    d2 = ds.shot_detail(root, "chapter-001", "sb-c1-002", "p1")
    assert dict(d2["shot"]["columns"])["绑定参考"] is None
    # 跨分片透传:后片同 index 整 item 胜,assetBindings 原样到列
    cdir = root / "store" / "studio-workflow" / "chapters" / "chapter-001"
    (cdir / "storyboards-003-ccc.json").write_text(json.dumps(
        {"state": {"storyboards": [{
            "index": 2, "id": "sb-c1-002", "state": "pending",
            "prompt": "描述二", "duration": 8,
            "assetBindings": [{"assetId": "scene-9", "name": "官道",
                               "kind": "scene", "slot": 1}]}]},
         "version": 0}, ensure_ascii=False), encoding="utf-8")
    d2b = ds.shot_detail(root, "chapter-001", "sb-c1-002", "p1")
    assert dict(d2b["shot"]["columns"])["绑定参考"] == "①官道(场景)"


def test_shot_detail_chapter_list_mode(tmp_path):
    """清单模式:无 shot_id=整章 id 清单(浮层下钻+旧行对齐兜底双用)。"""
    root = _mk_shard_project(tmp_path)
    data = ds.shot_detail(root, "chapter-001", "", "p1")
    assert data["count"] == 3 and not data.get("error")
    assert [s["id"] for s in data["shots"]] \
        == ["sb-c1-001", "sb-c1-002", "sb-c1-003"]
    assert data["shots"][0]["imageReady"] is True
    assert data["shots"][1]["imageReady"] is False
    assert data["shots"][0]["title"] == _LONG_PROMPT[:18]  # 清单行短标题


def test_chapter_shot_table_sixteen_columns_one_fetch(tmp_path):
    """1201 第三期 T1:整章一次取 16 列(铺满表格数据面,列集与单镜同源)。"""
    root = _mk_shard_project(tmp_path)
    data = ds.chapter_shot_table(root, "chapter-001", "p1")
    assert not data.get("error") and data["count"] == 3
    # 表头=单镜 16 列 label(同一 _shot_columns 单源,不在渲染端拼第二套)
    single = ds.shot_detail(root, "chapter-001", "sb-c1-001", "p1")
    assert data["labels"] == [c[0] for c in single["shot"]["columns"]]
    assert len(data["labels"]) == 16
    rows = data["rows"]
    assert [r["id"] for r in rows] == ["sb-c1-001", "sb-c1-002", "sb-c1-003"]
    # 行值与单镜逐列一致、零截断(300 字画面描述全量)
    assert rows[0]["values"] == [c[1] for c in single["shot"]["columns"]]
    assert rows[0]["values"][2] == _LONG_PROMPT
    assert rows[0]["imageReady"] is True and rows[1]["imageReady"] is False
    assert rows[1]["state"] == "pending"
    # 非法章
    assert ds.chapter_shot_table(root, "../etc", "p1").get("error")


# ══ 1206:「本镜 H3 视频」钮的专用就绪位 h3EntryReady(imageReady 语义不动) ══
# 症状(1205 装机真机):已出 H3 视频、图片人审已通过的镜(主素材 kind=video、
# state=ready)→ imageReady 为真 → 单镜详情「本镜 H3 视频」钮亮;宿主那一关只认
# 图片(mediaRef.kind!=="image" 即拒「该镜还没有关键帧」)=钮亮着点不通。
# imageReady 不动(主素材可定位即为真,不分 kind;整章镜清单行置灰读它——本章
# 全是视频镜,改它=清单行全变暗,用户没有要这个变化);另给这枚钮一个专用就绪位:
# 在 imageReady 之上再要求主素材是图片。shot_detail 的清单与单镜两处取数面都带。

def test_h3_entry_ready_three_states(tmp_path):
    """图片素材=True、视频素材=False、无素材=False;清单与单镜两处取数面都带。"""
    root = _mk_shard_project(tmp_path)
    single = lambda sid: ds.shot_detail(root, "chapter-001", sid, "p1")["shot"]
    assert single("sb-c1-001")["h3EntryReady"] is True  # 图镜
    assert single("sb-c1-002")["h3EntryReady"] is False  # 无素材
    assert single("sb-c1-003")["h3EntryReady"] is False  # H3 回写态:主素材是视频
    listing = ds.shot_detail(root, "chapter-001", "", "p1")
    assert [s["h3EntryReady"] for s in listing["shots"]] == [True, False, False]


def test_image_ready_unchanged_by_h3_entry_ready(tmp_path):
    """imageReady 与改前相同(不分 kind):视频镜仍为 True——整章镜清单行置灰读
    它,语义不动;清单/单镜/整章表三处同值。"""
    root = _mk_shard_project(tmp_path)
    video = ds.shot_detail(root, "chapter-001", "sb-c1-003", "p1")["shot"]
    assert video["imageReady"] is True
    listing = ds.shot_detail(root, "chapter-001", "", "p1")
    assert [s["imageReady"] for s in listing["shots"]] == [True, False, True]
    table = ds.chapter_shot_table(root, "chapter-001", "p1")
    assert [r["imageReady"] for r in table["rows"]] == [True, False, True]


@pytest.mark.parametrize("label, shot, expected", [
    ("图镜", {"state": "ready",
              "mediaRef": {"kind": "image", "path": "project-file://p/a.png"}}, True),
    # 在 imageReady 之上:imageReady 不成立的一律 False
    ("待出图", {"state": "pending",
                "mediaRef": {"kind": "image", "path": "project-file://p/a.png"}}, False),
    ("路径不可定位", {"state": "ready",
                      "mediaRef": {"kind": "image", "path": "/abs/a.png"}}, False),
    ("无素材", {"state": "ready"}, False),
    # 再要求主素材是图片:kind 缺席/视频/音频都不认(与宿主 mediaRef?.kind==="image" 同判)
    ("视频素材", {"state": "ready",
                  "mediaRef": {"kind": "video", "path": "project-file://p/a.mp4"}}, False),
    ("音频素材", {"state": "ready",
                  "mediaRef": {"kind": "audio", "path": "project-file://p/a.mp3"}}, False),
    ("kind 缺席", {"state": "ready",
                   "mediaRef": {"path": "project-file://p/a.png"}}, False),
])
def test_h3_entry_ready_builds_on_image_ready(label, shot, expected):
    """专用就绪位 = imageReady 且 mediaRef.kind=='image'(逐分支钉)。"""
    assert dd._h3_entry_ready(shot) is expected, label


# ══ 1201 第三期 T2(U-P10 主会话代裁=B):单镜详情只读扩展——对比/视频镜人审取数面 ══
# keyframeUrls(生效帧序列的图 URL)/videoVersions(本镜轨的 H3 视频候选史)=可选字段:
# 存量分片缺 keyframes/无候选=空数组不报错;零新增引擎写入(只读 storyboards 分片与
# 同目录同信封的 video-candidates-*.json,字节仍走 chapter_image 路)。

def _add_keyframes_and_candidates(root):
    """夹具增补:S1 两帧关键帧;S3(视频镜)关键帧首图+同轨三条候选+异轨一条。"""
    cdir = root / "store" / "studio-workflow" / "chapters" / "chapter-001"

    def rewrite(name, mutate):
        shard = json.loads((cdir / name).read_text(encoding="utf-8"))
        mutate(shard["state"]["storyboards"][0])
        (cdir / name).write_text(json.dumps(shard, ensure_ascii=False),
                                 encoding="utf-8")

    def first(shot):
        shot["keyframes"] = [
            {"frameId": "sb-c1-001-kf-1", "inUs": 0,
             "mediaRef": {"kind": "image", "path": "project-file://p1/workflow-images/c1/sb1.png"}},
            {"frameId": "sb-c1-001-kf-2", "inUs": 1500000,
             "mediaRef": {"kind": "image", "path": "project-file://p1/workflow-images/c1/sb1-k2.png"}},
        ]

    def third(shot):
        shot["trackId"] = "track-3"
        shot["keyframes"] = [
            {"frameId": "sb-c1-003-kf-1", "inUs": 0,
             "mediaRef": {"kind": "image", "path": "project-file://p1/workflow-images/c3/poster.png"}},
        ]

    rewrite("storyboards-001-aaa.json", first)
    rewrite("storyboards-002-bbb.json", third)
    (cdir / "video-candidates-001-aaa.json").write_text(json.dumps({
        "state": {"videoCandidates": [
            {"id": "h3-sb-c1-003-1", "trackId": "track-3", "provider": "h3-comfyui",
             "filePath": "project-file://p1/media/ai-video/2026-11/s3-old.mp4", "createdAt": 100},
            {"id": "h3-sb-c1-003-2", "trackId": "track-3", "provider": "h3-comfyui",
             "filePath": "project-file://p1/media/ai-video/2026-11/s3.mp4", "createdAt": 300},
        ]}, "version": 0}, ensure_ascii=False), encoding="utf-8")
    (cdir / "video-candidates-002-bbb.json").write_text(json.dumps({
        "state": {"videoCandidates": [
            {"id": "other-track", "trackId": "track-9", "provider": "h3-comfyui",
             "filePath": "project-file://p1/media/ai-video/2026-11/x.mp4", "createdAt": 250},
            {"id": "h3-sb-c1-003-mid", "trackId": "track-3", "provider": "h3-comfyui",
             "filePath": "project-file://p1/media/ai-video/2026-11/s3-mid.mp4", "createdAt": 200},
            # 异 provider / 缺 filePath:不进本镜版本史
            {"id": "not-h3", "trackId": "track-3", "provider": "other",
             "filePath": "project-file://p1/media/ai-video/2026-11/y.mp4", "createdAt": 400},
            {"id": "no-path", "trackId": "track-3", "provider": "h3-comfyui", "createdAt": 350},
        ]}, "version": 0}, ensure_ascii=False), encoding="utf-8")


def test_shot_detail_keyframe_urls_follow_effective_frames(tmp_path):
    """keyframeUrls=生效帧序列(effectiveKeyframes 同语义):有 keyframes 按序;
    缺 keyframes 的单图时代数据由 mediaRef 合成单帧;无画面=空数组。"""
    root = _mk_shard_project(tmp_path)
    # 存量分片(未增补):S1 无 keyframes → 由 mediaRef 合成单帧;S2 无画面 → 空
    legacy = ds.shot_detail(root, "chapter-001", "sb-c1-001", "p1")["shot"]
    assert legacy["keyframeUrls"] == [legacy["imageUrl"]]
    bare = ds.shot_detail(root, "chapter-001", "sb-c1-002", "p1")["shot"]
    assert bare["keyframeUrls"] == [] and bare["videoVersions"] == []
    _add_keyframes_and_candidates(root)
    shot = ds.shot_detail(root, "chapter-001", "sb-c1-001", "p1")["shot"]
    assert shot["keyframeUrls"] == [
        "/my_daoyan/chapter_image?project=p1&rel=workflow-images%2Fc1%2Fsb1.png",
        "/my_daoyan/chapter_image?project=p1&rel=workflow-images%2Fc1%2Fsb1-k2.png",
    ]
    # 既有字段不回归:imageUrl 仍是 mediaRef(不是关键帧首图)
    assert shot["imageUrl"] == "/my_daoyan/chapter_image?project=p1&rel=workflow-images%2Fc1%2Fsb1.png"
    assert shot["videoUrl"] == ""


def _shot_with_image_paths(root, main_rel, keyframe_rel=None):
    shot = {
        "index": 1, "id": "encoded-shot",
        "mediaRef": {"kind": "image", "path": f"project-file://p1/{main_rel}"},
    }
    if keyframe_rel is not None:
        shot["keyframes"] = [
            {"mediaRef": {"kind": "image", "path": f"project-file://p1/{keyframe_rel}"}}
        ]
    chapter = "chapter-001"
    shard = root / "store" / "studio-workflow" / "chapters" / chapter / "storyboards-001.json"
    shard.parent.mkdir(parents=True)
    shard.write_text(json.dumps({"state": {"storyboards": [shot]}}), encoding="utf-8")
    return ds.shot_detail(root, chapter, "encoded-shot", "p1")["shot"]


def test_shot_detail_reads_chinese_main_and_keyframe_images(tmp_path):
    main_rel = "workflow-images/c1/分镜-%20.png"
    keyframe_rel = "workflow-images/c1/关键帧 2.png"
    (tmp_path / main_rel).parent.mkdir(parents=True)
    (tmp_path / main_rel).write_bytes(b"main image")
    (tmp_path / keyframe_rel).write_bytes(b"keyframe image")
    shot = _shot_with_image_paths(tmp_path, quote(main_rel), quote(keyframe_rel))

    for url, expected in [(shot["imageUrl"], b"main image"),
                          (shot["keyframeUrls"][0], b"keyframe image")]:
        rel = parse_qs(urlsplit(url).query)["rel"][0]
        assert ds.chapter_image_bytes(tmp_path, rel) == (expected, None)


def test_shot_detail_image_path_keeps_parent_guard(tmp_path):
    shot = _shot_with_image_paths(tmp_path, "workflow-images/c1/%2E%2E/shot.png")
    rel = parse_qs(urlsplit(shot["imageUrl"]).query)["rel"][0]
    assert ds.chapter_image_bytes(tmp_path, rel) == (None, "非法路径")


def test_shot_detail_video_versions_history_and_current_flag(tmp_path):
    """videoVersions=本镜轨 H3 候选(createdAt 降序,current 标记=当前 mediaRef);
    视频镜的 keyframeUrls=关键帧首图(=视频镜的人审受审图,ec7ede610 判据同源)。"""
    root = _mk_shard_project(tmp_path)
    _add_keyframes_and_candidates(root)
    shot = ds.shot_detail(root, "chapter-001", "sb-c1-003", "p1")["shot"]
    assert shot["videoUrl"] == "/my_daoyan/chapter_image?project=p1&rel=media%2Fai-video%2F2026-11%2Fs3.mp4"
    assert shot["keyframeUrls"] == [
        "/my_daoyan/chapter_image?project=p1&rel=workflow-images%2Fc3%2Fposter.png"]
    versions = shot["videoVersions"]
    assert [(v["id"], v["current"]) for v in versions] == [
        ("h3-sb-c1-003-2", True),    # 300 当前版
        ("h3-sb-c1-003-mid", False),  # 200
        ("h3-sb-c1-003-1", False),    # 100
    ]
    assert versions[1]["url"] == "/my_daoyan/chapter_image?project=p1&rel=media%2Fai-video%2F2026-11%2Fs3-mid.mp4"
    assert versions[1]["createdAt"] == 200
    # 异 provider/缺 filePath/异轨(含更新的 250/350/400)一律不进本镜版本史
    # 图片镜(S1)无候选史=空数组
    first = ds.shot_detail(root, "chapter-001", "sb-c1-001", "p1")["shot"]
    assert first["videoVersions"] == []


def test_shot_detail_route_carries_compare_fields(tmp_path, monkeypatch):
    """路由面:GET shot_detail?shot_id= 回 keyframeUrls/videoVersions(与既有字段同包)。"""
    root = _mk_shard_project(tmp_path)
    _add_keyframes_and_candidates(root)
    home = _mk_app_home(tmp_path, projects=[{"id": "p1", "name": "道劫", "location": str(root)}],
                        active="p1", locations={"p1": str(root)})
    monkeypatch.setenv("MYSTUDIO_APP_HOME", str(home))
    routes: dict = {}
    aiohttp = types.ModuleType("aiohttp")

    class _Web:
        @staticmethod
        def json_response(data, status=200):
            return _Resp(data, status)

        @staticmethod
        def Response(body=None, content_type=None):
            return _Resp({"body": body, "ctype": content_type})

    aiohttp.web = _Web()

    class _Routes:
        def get(self, path):
            def deco(fn):
                routes[path] = fn
                return fn
            return deco

        post = get

    server = types.ModuleType("server")
    server.PromptServer = types.SimpleNamespace(
        instance=types.SimpleNamespace(routes=_Routes()))
    monkeypatch.setitem(sys.modules, "aiohttp", aiohttp)
    monkeypatch.setitem(sys.modules, "server", server)
    monkeypatch.setattr(ds, "_installed", False)
    ds.install()
    out = asyncio.run(routes["/my_daoyan/shot_detail"](
        _Req({"project": "p1", "chapter": "chapter-001", "shot_id": "sb-c1-003"})))
    assert out.status == 200
    assert len(out.payload["shot"]["keyframeUrls"]) == 1
    assert len(out.payload["shot"]["videoVersions"]) == 3
    assert len(out.payload["shot"]["columns"]) == 16  # 既有 16 列不回归


def test_shot_detail_video_media_whitelist(tmp_path):
    """chapter_image 视频扩:media/ai-video/*.mp4 可读;白名单外语义不变。"""
    root = _mk_shard_project(tmp_path)
    vdir = root / "media" / "ai-video" / "2026-11"
    vdir.mkdir(parents=True)
    (vdir / "s3.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42")
    data, err = ds.chapter_image_bytes(root, "media/ai-video/2026-11/s3.mp4")
    assert data is not None and data.startswith(b"\x00\x00") and not err
    # 白名单外/穿越/非图语义逐字保留(test_daoyan_cockpit 同钉)
    assert ds.chapter_image_bytes(
        root, "../projects/store.json")[0] is None
    assert ds.chapter_image_bytes(
        root, "novel/drama/x.md")[1] == "路径不在分镜图/连续性资产白名单"
    assert ds.chapter_image_bytes(
        root, "media/ai-video/2026-11/note.txt")[1] == "图不存在或非图件"


def test_install_shot_detail_route_and_print(tmp_path, monkeypatch, capsys):
    """路由注册+响应形状+print 九路由逐名断言(1115 print 修正钉)。"""
    root = _mk_shard_project(tmp_path)
    home = _mk_app_home(
        tmp_path,
        projects=[{"id": "p1", "name": "道劫", "location": str(root)}],
        active="p1",
        locations={"p1": str(root)})
    monkeypatch.setenv("MYSTUDIO_APP_HOME", str(home))

    routes: dict = {}
    aiohttp = types.ModuleType("aiohttp")

    class _Web:
        @staticmethod
        def json_response(data, status=200):
            return _Resp(data, status)

        @staticmethod
        def Response(body=None, content_type=None):
            return _Resp({"body": body, "ctype": content_type})

    aiohttp.web = _Web()

    class _Routes:
        def get(self, path):
            def deco(fn):
                routes[path] = fn
                return fn
            return deco

        post = get

    server = types.ModuleType("server")
    server.PromptServer = types.SimpleNamespace(
        instance=types.SimpleNamespace(routes=_Routes()))
    monkeypatch.setitem(sys.modules, "aiohttp", aiohttp)
    monkeypatch.setitem(sys.modules, "server", server)
    monkeypatch.setattr(ds, "_installed", False)
    ds.install()

    # print 清单=九路由逐名在案(chapter_data/chapter_image/
    # import_storyboard 旧漏三路由回补+shot_detail 计入+不悬「、」)
    out = capsys.readouterr().out
    for name in ("/my_daoyan/projects", "/my_daoyan/chapters",
                 "/my_daoyan/logs", "/my_daoyan/chapter_data",
                 "/my_daoyan/chapter_image",
                 "/my_daoyan/import_storyboard", "/my_daoyan/input_media",
                 "/my_daoyan/upload_audio", "/my_daoyan/shot_detail"):
        assert name in out, name
    assert not out.rstrip("\n").endswith("、")  # 旧悬「、」退役

    # shot_detail 路由:清单 200/单镜 200/缺镜 404/缺项目 404
    lst = asyncio.run(routes["/my_daoyan/shot_detail"](
        _Req({"project": "p1", "chapter": "chapter-001"})))
    assert lst.status == 200 and lst.payload["count"] == 3
    one = asyncio.run(routes["/my_daoyan/shot_detail"](
        _Req({"project": "p1", "chapter": "chapter-001",
              "shot_id": "sb-c1-001"})))
    assert one.status == 200 and len(one.payload["shot"]["columns"]) == 16
    miss = asyncio.run(routes["/my_daoyan/shot_detail"](
        _Req({"project": "p1", "chapter": "chapter-001",
              "shot_id": "sb-xx"})))
    assert miss.status == 404 and miss.payload["error"]
    noproj = asyncio.run(routes["/my_daoyan/shot_detail"](
        _Req({"project": "zz", "chapter": "chapter-001"})))
    assert noproj.status == 404 and noproj.payload["error"]

    # 1201 第三期 T1:shot_table 整章 16 列路由(200/非法章 400/缺项目 404)
    assert "/my_daoyan/shot_table" in out
    tbl = asyncio.run(routes["/my_daoyan/shot_table"](
        _Req({"project": "p1", "chapter": "chapter-001"})))
    assert tbl.status == 200 and tbl.payload["count"] == 3
    assert len(tbl.payload["labels"]) == 16
    bad = asyncio.run(routes["/my_daoyan/shot_table"](
        _Req({"project": "p1", "chapter": "../etc"})))
    assert bad.status == 400 and bad.payload["error"]
    nop = asyncio.run(routes["/my_daoyan/shot_table"](
        _Req({"project": "zz", "chapter": "chapter-001"})))
    assert nop.status == 404 and nop.payload["error"]


# ══ 1115 分镜面板「导入导演台视频」:chapter_videos 章成片清单 ═══════

_MP4_PAYLOAD = b"\x00\x00\x00\x18ftypmp42"


def _mk_video_tree(tmp_path):
    """tmp output 树:两 seg 各一枚 p3 mp4(同 _mk_app_home 注入纪律)。"""
    out = tmp_path / "out"
    for seg in ("seg-001", "seg-002"):
        d = out / "video/导演台" / "chapter-001" / seg
        d.mkdir(parents=True)
        (d / "p3-recavsr-001.mp4").write_bytes(_MP4_PAYLOAD)
    return out


def test_list_chapter_videos_enumerate_and_url(tmp_path):
    """正常枚举:多 seg 按 id 排序;行字段六件;url=/view 口 quote 逐段。"""
    out = _mk_video_tree(tmp_path)
    data = ds.list_chapter_videos(out, "chapter-001")
    assert data["chapter"] == "chapter-001"
    assert data["count"] == 2 and not data.get("error")
    assert [v["seg_id"] for v in data["videos"]] == ["seg-001", "seg-002"]
    v = data["videos"][0]
    assert v["filename"] == "p3-recavsr-001.mp4"
    assert v["subfolder"] == "video/导演台/chapter-001/seg-001"
    assert v["size"] == len(_MP4_PAYLOAD) and isinstance(v["mtime"], int)
    # url 形状=emit_preview 同款 /view 口(query 全 quote(safe=''):
    # 斜杠 %2F、中文百分号编码,=验收口径 subfolder=video%2F导演台%2F{章}%2F{seg})
    from urllib.parse import quote
    assert v["url"] == (
        f"/view?filename={quote('p3-recavsr-001.mp4', safe='')}"
        f"&type=output&subfolder="
        f"{quote('video/导演台/chapter-001/seg-001', safe='')}")


def test_list_chapter_videos_latest_and_exclusions(tmp_path):
    """同 seg 多发:.bak 让名件后缀出局;白名单内取 mtime 最新;p1/p2
    前缀 glob 不入围;.txt/.latent 白名单出局。"""
    out = tmp_path / "out"
    seg = out / "video/导演台" / "chapter-001" / "seg-001"
    seg.mkdir(parents=True)
    old = seg / "p3-recavsr-old.mp4"
    new = seg / "p3-recavsr-new.mp4"
    bak = seg / "p3-recavsr-new.mp4.bak"  # rerun 让名件
    old.write_bytes(b"o")
    new.write_bytes(b"n")
    bak.write_bytes(b"b")
    (seg / "p1-draft.mp4").write_bytes(b"1")  # 前缀不符 glob
    (seg / "p2-final.mp4").write_bytes(b"2")
    (seg / "p3-recavsr-x.txt").write_bytes(b"t")  # 前缀符但后缀出局
    (seg / "p3-recavsr-y.latent").write_bytes(b"l")
    import os
    os.utime(old, (100, 100))
    os.utime(new, (200, 200))
    os.utime(bak, (300, 300))  # .bak mtime 最新但后缀白名单出局
    data = ds.list_chapter_videos(out, "chapter-001")
    assert data["count"] == 1
    v = data["videos"][0]
    assert v["seg_id"] == "seg-001"
    assert v["filename"] == "p3-recavsr-new.mp4"  # 白名单内最新胜
    assert v["mtime"] == 200


def test_list_chapter_videos_whitelist_covers_mkv(tmp_path):
    """hit() 口径四后缀全收(.mkv 是 _VIDEO_EXTS 缺口,本地常量钉)。"""
    out = tmp_path / "out"
    seg = out / "video/导演台" / "c1" / "seg-1"
    seg.mkdir(parents=True)
    import os
    for name, mtime in (("p3-recavsr.mkv", 300),
                        ("p3-recavsr-a.webm", 100),
                        ("p3-recavsr-b.mov", 200)):
        f = seg / name
        f.write_bytes(b"x")
        os.utime(f, (mtime, mtime))
    data = ds.list_chapter_videos(out, "c1")
    assert data["count"] == 1  # 同 seg 恒一枚
    assert data["videos"][0]["filename"] == "p3-recavsr.mkv"  # 最新胜=.mkv 在案
    # .mkv 单独 seg 亦入围(非 mp4 不弃)
    seg2 = out / "video/导演台" / "c1" / "seg-2"
    seg2.mkdir(parents=True)
    (seg2 / "p3-recavsr-only.mkv").write_bytes(b"x")
    data2 = ds.list_chapter_videos(out, "c1")
    assert {v["seg_id"] for v in data2["videos"]} == {"seg-1", "seg-2"}


def test_list_chapter_videos_guards_and_empty(tmp_path):
    """非法 chapter 拒收(/、..、空、>80);章目录缺=空清单非 error;
    空 seg 目录与无 p3 件不产行。"""
    out = tmp_path / "out"
    for bad in ("a/b", "..", "", "x" * 81):
        data = ds.list_chapter_videos(out, bad)
        assert data["videos"] == [] and data["count"] == 0
        assert data.get("error"), repr(bad)
    miss = ds.list_chapter_videos(out, "chapter-404")  # 还没跑过=常态
    assert miss == {"chapter": "chapter-404", "videos": [], "count": 0}
    (out / "video/导演台" / "chapter-001" / "seg-empty").mkdir(parents=True)
    seg_log = out / "video/导演台" / "chapter-001" / "seg-log"
    seg_log.mkdir(parents=True)
    (seg_log / "run-log.txt").write_text("x", encoding="utf-8")  # 非 p3 件
    data = ds.list_chapter_videos(out, "chapter-001")
    assert data["videos"] == [] and data["count"] == 0


def test_install_chapter_videos_route_and_print(tmp_path, monkeypatch,
                                                capsys):
    """路由挂载+响应形状(200 枚举/400 非法/空 200/带 project 不报错)
    +print 清单十条逐名对齐。"""
    routes: dict = {}
    aiohttp = types.ModuleType("aiohttp")

    class _Web:
        @staticmethod
        def json_response(data, status=200):
            return _Resp(data, status)

    aiohttp.web = _Web()

    class _Routes:
        def get(self, path):
            def deco(fn):
                routes[path] = fn
                return fn
            return deco

        post = get

    server = types.ModuleType("server")
    server.PromptServer = types.SimpleNamespace(
        instance=types.SimpleNamespace(routes=_Routes()))
    monkeypatch.setitem(sys.modules, "aiohttp", aiohttp)
    monkeypatch.setitem(sys.modules, "server", server)
    monkeypatch.setattr(ds, "_installed", False)
    ds.install()

    # print 清单 10 条:十条路由逐名在案+计数 (10) 对齐+不悬「、」
    printed = capsys.readouterr().out
    for name in ("/my_daoyan/projects", "/my_daoyan/chapters",
                 "/my_daoyan/logs", "/my_daoyan/chapter_data",
                 "/my_daoyan/chapter_image", "/my_daoyan/import_storyboard",
                 "/my_daoyan/input_media", "/my_daoyan/upload_audio",
                 "/my_daoyan/shot_detail", "/my_daoyan/chapter_videos",
                 "/my_daoyan/shot_table"):
        assert name in printed, name
    assert "(11)" in printed
    assert not printed.rstrip("\n").endswith("、")

    # 伪输出根注入(folder_paths 惰性位)
    out_root = tmp_path / "outroot"
    for seg in ("seg-001", "seg-002"):
        d = out_root / "video/导演台" / "chapter-001" / seg
        d.mkdir(parents=True)
        (d / "p3-recavsr-001.mp4").write_bytes(_MP4_PAYLOAD)
    fake_fp = types.ModuleType("folder_paths")
    fake_fp.get_output_directory = lambda: str(out_root)
    monkeypatch.setitem(sys.modules, "folder_paths", fake_fp)

    # 200:两 seg 枚举+行字段六件+url 形状;带 project 不报错(兼容参数)
    ok = asyncio.run(routes["/my_daoyan/chapter_videos"](
        _Req({"chapter": "chapter-001", "project": "p1"})))
    assert ok.status == 200
    assert ok.payload["count"] == 2
    row = ok.payload["videos"][0]
    assert row["seg_id"] == "seg-001"
    assert set(row) == {"seg_id", "filename", "subfolder", "url",
                        "size", "mtime"}
    assert row["url"].startswith("/view?filename=")
    assert "&type=output&subfolder=video%2F" in row["url"]
    assert "%E5%AF%BC%E6%BC%94%E5%8F%B0" in row["url"]  # 「导演台」quote 在案

    # 400:非法 chapter(防穿越拒收)
    bad = asyncio.run(routes["/my_daoyan/chapter_videos"](
        _Req({"chapter": "a/b"})))
    assert bad.status == 400 and bad.payload["error"]

    # 200 空清单:章目录缺非 500
    miss = asyncio.run(routes["/my_daoyan/chapter_videos"](
        _Req({"chapter": "chapter-404"})))
    assert miss.status == 200
    assert miss.payload["videos"] == [] and miss.payload["count"] == 0

