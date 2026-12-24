# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""bridge 回写收件箱:落盘/cursor 轮询/ack 清理。"""

from __future__ import annotations

import importlib
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor, TimeoutError

import pytest

from comfyui import bridge_inbox, manifest as cm


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("MYSTUDIO_COMFYUI_HOME", str(tmp_path / "comfyui"))
    cm._read_cache.clear()
    bridge_inbox._HEADS.clear()
    yield tmp_path / "comfyui"
    cm._read_cache.clear()
    bridge_inbox._HEADS.clear()


def test_append_list_ack_roundtrip(home):
    first = bridge_inbox.append({"shotTarget": "S01-01"}, "aGVsbG8=")
    second = bridge_inbox.append({"shotTarget": "S01-02"}, "d29ybGQ=")
    assert (first, second) == (1, 2)

    listing = bridge_inbox.list_since(0)
    assert listing["cursor"] == 2
    assert [item["shotTarget"] for item in listing["items"]] == ["S01-01", "S01-02"]
    assert listing["items"][0]["imageB64"] == "aGVsbG8="

    assert bridge_inbox.list_since(1)["items"][0]["shotTarget"] == "S01-02"
    slim = bridge_inbox.list_since(1, include_image=False)
    assert "imageB64" not in slim["items"][0]

    bridge_inbox.append({"shotTarget": "S01-03", "meta": {"kind": "video"}}, "bXA0", "videoB64")
    video = bridge_inbox.list_since(1)["items"][1]
    assert video["videoB64"] == "bXA0"
    assert "videoB64" not in bridge_inbox.list_since(1, include_image=False)["items"][1]

    assert bridge_inbox.ack(1) == 1
    assert bridge_inbox.list_since(0)["items"][0]["shotTarget"] == "S01-02"


def test_exact_ack_retains_skipped_items_and_durable_sequence(home):
    first = bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "eg==")
    second = bridge_inbox.append({"meta": {"originProjectId": "project-b"}}, "eg==")
    third = bridge_inbox.append({}, "eg==")
    assert bridge_inbox.ack(ids=[second, second]) == 1
    assert [item["id"] for item in bridge_inbox.list_since(0)["items"]] == [first, third]
    assert bridge_inbox.ack(ids=[second]) == 0
    assert bridge_inbox.ack(ids=[]) == 0
    assert bridge_inbox.ack(ids=[first, third]) == 2
    importlib.reload(bridge_inbox)
    assert bridge_inbox.append({}, "eg==") == third + 1


@pytest.mark.parametrize("ids", [[True], [0], [-1], [1.5], ["1"], "1", [1, None], [2 ** 53]])
def test_invalid_exact_ack_fails_before_deleting_any_item(home, ids):
    first = bridge_inbox.append({}, "eg==")
    with pytest.raises(ValueError, match="确认"):
        bridge_inbox.ack(ids=ids)
    assert bridge_inbox.list_since(0)["items"][0]["id"] == first


def test_inbox_survives_module_reload(home):
    bridge_inbox.append({"shotTarget": "S01"}, "eg==")
    import importlib

    importlib.reload(bridge_inbox)
    assert bridge_inbox.list_since(0)["items"][0]["shotTarget"] == "S01"  # 落盘为源


def test_ids_increase_after_full_ack_and_reload(home):
    first = bridge_inbox.append({"shotTarget": "first"}, "eg==")
    assert bridge_inbox.ack(first) == 1
    importlib.reload(bridge_inbox)

    second = bridge_inbox.append({"shotTarget": "second"}, "eg==")

    assert second > first
    assert bridge_inbox.list_since(first)["items"][0]["id"] == second


def test_ids_increase_after_full_ack_and_new_process(home):
    first = bridge_inbox.append({}, "eg==")
    bridge_inbox.ack(first)
    env = dict(os.environ, PYTHONPATH=str(Path(__file__).resolve().parents[2]))
    child = subprocess.run(
        [sys.executable, "-c", "from comfyui import bridge_inbox; print(bridge_inbox.append({}, 'eg=='))"],
        env=env, capture_output=True, text=True, check=True, timeout=10,
    )

    assert int(child.stdout.strip()) > first


def test_legacy_ids_survive_ack_before_first_new_append(home):
    directory = home / "bridge-inbox"
    directory.mkdir(parents=True)
    (directory / "42.json").write_text(json.dumps({"id": 42, "imageB64": "eg=="}))

    assert bridge_inbox.ack(42) == 1
    importlib.reload(bridge_inbox)

    assert bridge_inbox.append({}, "eg==") > 42


def test_legacy_files_are_listed_in_numeric_order(home):
    directory = home / "bridge-inbox"
    directory.mkdir(parents=True)
    for item_id in [2, 10, 99999999, 100000000]:
        (directory / f"{item_id}.json").write_text(json.dumps({"id": item_id}))

    assert [item["id"] for item in bridge_inbox.list_since(0)["items"]] == [2, 10, 99999999, 100000000]


def test_list_cursor_never_moves_backwards(home):
    bridge_inbox.append({}, "eg==")

    assert bridge_inbox.list_since(50) == {"cursor": 50, "items": []}


@pytest.mark.parametrize("broken", ['{"id": 2', "[]", "null"])
def test_unreadable_legacy_item_blocks_later_cumulative_ack(home, broken):
    for _ in range(3):
        bridge_inbox.append({}, "eg==")
    damaged = home / "bridge-inbox/00000002.json"
    damaged.write_text(broken)

    listing = bridge_inbox.list_since(0)

    assert listing["cursor"] == 1
    assert [item["id"] for item in listing["items"]] == [1]
    bridge_inbox.ack(listing["cursor"])
    assert damaged.read_text() == broken
    assert (home / "bridge-inbox/00000003.json").exists()


def test_metadata_cannot_override_allocated_id(home):
    item_id = bridge_inbox.append({"id": 999}, "eg==")

    assert bridge_inbox.list_since(0)["items"][0]["id"] == item_id


def test_legacy_payload_id_uses_durable_filename(home):
    directory = home / "bridge-inbox"
    directory.mkdir(parents=True)
    legacy = directory / "00000002.json"
    original = json.dumps({"id": 999, "imageB64": "eg=="})
    legacy.write_text(original)

    assert bridge_inbox.list_since(0)["items"][0]["id"] == 2
    assert legacy.read_text() == original


def test_failed_serialization_does_not_publish_partial_item(home):
    with pytest.raises(TypeError):
        bridge_inbox.append({"unserializable": object()}, "eg==")

    assert bridge_inbox.list_since(0) == {"cursor": 0, "items": []}
    assert not list((home / "bridge-inbox").glob("[0-9]*.json"))
    assert bridge_inbox.append({}, "eg==") > 1


def test_failed_item_publication_reserves_id_across_reload(home, monkeypatch):
    replace = Path.replace

    def fail_item(self, target):
        if Path(target).stem.isdigit():
            raise OSError("simulated publication failure")
        return replace(self, target)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "replace", fail_item)
        with pytest.raises(OSError, match="publication failure"):
            bridge_inbox.append({}, "eg==")

    assert bridge_inbox.list_since(0) == {"cursor": 0, "items": []}
    importlib.reload(bridge_inbox)
    assert bridge_inbox.append({}, "eg==") == 2


def test_failed_sequence_publication_keeps_pending_items(home, monkeypatch):
    first = bridge_inbox.append({}, "eg==")
    replace = Path.replace

    def fail_sequence(self, target):
        if Path(target).name == ".sequence.json":
            raise OSError("simulated sequence failure")
        return replace(self, target)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "replace", fail_sequence)
        with pytest.raises(OSError, match="sequence failure"):
            bridge_inbox.append({}, "eg==")
        with pytest.raises(OSError, match="sequence failure"):
            bridge_inbox.ack(first)

    assert [item["id"] for item in bridge_inbox.list_since(0)["items"]] == [first]
    assert bridge_inbox.append({}, "eg==") == first + 1


@pytest.mark.parametrize("state", ["{", "[]", '{"lastId": true}', '{"lastId": -1}', '{"lastId": "3"}'])
def test_corrupt_sequence_fails_closed_without_deleting_items(home, state):
    first = bridge_inbox.append({}, "eg==")
    path = home / "bridge-inbox/.sequence.json"
    path.write_text(state)

    with pytest.raises(RuntimeError, match="序号"):
        bridge_inbox.append({}, "eg==")
    with pytest.raises(RuntimeError, match="序号"):
        bridge_inbox.ack(first)

    assert path.read_text() == state
    assert bridge_inbox.list_since(0)["items"][0]["id"] == first


def test_existing_legacy_item_advances_stale_sequence(home):
    bridge_inbox.append({}, "eg==")
    (home / "bridge-inbox/00000080.json").write_text('{"id": 80, "imageB64": "eg=="}')

    assert bridge_inbox.append({}, "eg==") == 81


def test_poll_waits_for_atomic_publication(home, monkeypatch):
    before_publish = threading.Event()
    release_publish = threading.Event()
    poll_started = threading.Event()
    replace = Path.replace

    def pause_item(self, target):
        if Path(target).stem.isdigit():
            before_publish.set()
            assert release_publish.wait(5)
        return replace(self, target)

    def poll():
        poll_started.set()
        return bridge_inbox.list_since(0)

    monkeypatch.setattr(Path, "replace", pause_item)
    with ThreadPoolExecutor(max_workers=2) as executor:
        producer = executor.submit(bridge_inbox.append, {}, "eg==")
        try:
            assert before_publish.wait(5)
            assert not list((home / "bridge-inbox").glob("[0-9]*.json"))
            consumer = executor.submit(poll)
            assert poll_started.wait(5)
            with pytest.raises(TimeoutError):
                consumer.result(timeout=0.05)
        finally:
            release_publish.set()
        item_id = producer.result(timeout=5)
        result = consumer.result(timeout=5)

    assert result["cursor"] == item_id
    assert result["items"] == [{"id": item_id, "imageB64": "eg=="}]


def test_ack_waits_for_consistent_poll_snapshot(home, monkeypatch):
    first = bridge_inbox.append({}, "eg==")
    second = bridge_inbox.append({}, "eg==")
    read_started = threading.Event()
    release_read = threading.Event()
    ack_started = threading.Event()
    read_text = Path.read_text

    def pause_read(self, *args, **kwargs):
        if self.name == "00000001.json":
            read_started.set()
            assert release_read.wait(5)
        return read_text(self, *args, **kwargs)

    def acknowledge():
        ack_started.set()
        return bridge_inbox.ack(second)

    monkeypatch.setattr(Path, "read_text", pause_read)
    with ThreadPoolExecutor(max_workers=2) as executor:
        consumer = executor.submit(bridge_inbox.list_since, 0)
        try:
            assert read_started.wait(5)
            acknowledger = executor.submit(acknowledge)
            assert ack_started.wait(5)
            with pytest.raises(TimeoutError):
                acknowledger.result(timeout=0.05)
        finally:
            release_read.set()
        result = consumer.result(timeout=5)
        assert acknowledger.result(timeout=5) == 2

    assert [item["id"] for item in result["items"]] == [first, second]
    assert result["cursor"] == second


def test_concurrent_appends_allocate_unique_ids(home):
    with ThreadPoolExecutor(max_workers=8) as executor:
        ids = list(executor.map(lambda n: bridge_inbox.append({"shotTarget": str(n)}, "eg=="), range(24)))

    assert sorted(ids) == list(range(1, 25))
    assert [item["id"] for item in bridge_inbox.list_since(0)["items"]] == list(range(1, 25))
    bridge_inbox.ack(max(ids))
    assert bridge_inbox.append({}, "eg==") == 25


def test_interrupted_legacy_ack_preserves_sequence_before_deletion(home, monkeypatch):
    directory = home / "bridge-inbox"
    directory.mkdir(parents=True)
    for item_id in [11, 12]:
        (directory / f"{item_id:08d}.json").write_text(json.dumps({"id": item_id}))
    unlink = Path.unlink
    deleted = []

    def interrupt_ack(self, *args, **kwargs):
        if self.stem.isdigit():
            if deleted:
                raise OSError("simulated ack interruption")
            deleted.append(self.name)
        return unlink(self, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "unlink", interrupt_ack)
        with pytest.raises(OSError, match="ack interruption"):
            bridge_inbox.ack(12)

    assert len(deleted) == 1
    importlib.reload(bridge_inbox)
    assert bridge_inbox.ack(12) == 1
    assert bridge_inbox.append({}, "eg==") == 13


def test_failed_fsync_does_not_publish_item(home, monkeypatch):
    def fail_sync(_descriptor):
        raise OSError("simulated flush failure")

    with monkeypatch.context() as patch:
        patch.setattr(bridge_inbox.os, "fsync", fail_sync)
        with pytest.raises(OSError, match="flush failure"):
            bridge_inbox.append({}, "eg==")

    assert bridge_inbox.list_since(0) == {"cursor": 0, "items": []}
    assert bridge_inbox.append({}, "eg==") == 1


# ── 1225:渲染层一口吞不下积压的整箱(Windows 实测 148 件 1.68 GB,渲染进程内存耗尽崩溃)——
# 一页按字节封顶、游标停在页末;不属于所问项目的只回元数据。
def _weight(home: Path, item_id: int = 1) -> int:
    return (home / "bridge-inbox" / f"{item_id:08d}.json").stat().st_size


def test_listing_is_capped_per_page_and_the_cursor_stops_at_the_page_end(home, monkeypatch):
    mine = {"originProjectId": "project-a"}
    for index in range(5):
        bridge_inbox.append({"shotTarget": f"S0{index + 1}", "meta": mine}, "YQ==" * 300)
    monkeypatch.setattr(bridge_inbox, "PAGE_BUDGET_BYTES", _weight(home) * 2 + _weight(home) // 2)  # 一页两件

    page = bridge_inbox.list_since(0, project="project-a")
    assert [item["id"] for item in page["items"]] == [1, 2]
    assert (page["cursor"], page["more"]) == (2, True)
    page = bridge_inbox.list_since(2, project="project-a")
    assert [item["id"] for item in page["items"]] == [3, 4]
    assert (page["cursor"], page["more"]) == (4, True)
    # 最后一页:取完了就不带 more
    last = bridge_inbox.list_since(4, project="project-a")
    assert last == {"cursor": 5, "items": last["items"]}
    assert [item["id"] for item in last["items"]] == [5]


def test_an_item_larger_than_the_page_budget_goes_alone(home, monkeypatch):
    mine = {"meta": {"originProjectId": "project-a"}}
    first = bridge_inbox.append({"shotTarget": "S01", **mine}, "YQ==" * 400)
    second = bridge_inbox.append({"shotTarget": "S02", **mine}, "YQ==" * 100)
    monkeypatch.setattr(bridge_inbox, "PAGE_BUDGET_BYTES", _weight(home) // 2)

    page = bridge_inbox.list_since(0, project="project-a")
    assert ([item["id"] for item in page["items"]], page["cursor"], page["more"]) == ([first], first, True)
    page = bridge_inbox.list_since(first, project="project-a")
    assert ([item["id"] for item in page["items"]], page["cursor"], "more" in page) == ([second], second, False)


def test_items_of_other_projects_are_listed_without_their_payload(home, monkeypatch):
    other = bridge_inbox.append({"meta": {"originProjectId": "project-b"}}, "b3RoZXI=", "videoB64")
    legacy = bridge_inbox.append({}, "bGVnYWN5")
    mine = bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "bWluZQ==")

    by_id = {item["id"]: item for item in bridge_inbox.list_since(0, project="project-a")["items"]}
    assert by_id[mine]["imageB64"] == "bWluZQ=="
    assert "videoB64" not in by_id[other]
    assert "imageB64" not in by_id[legacy]
    # 不带项目(老调用面)照旧全带
    everything = {item["id"]: item for item in bridge_inbox.list_since(0)["items"]}
    assert everything[other]["videoB64"] == "b3RoZXI="
    assert everything[legacy]["imageB64"] == "bGVnYWN5"
    # 排在前面的元数据件不算页重:本项目的大件不会因为它们顺延一页
    monkeypatch.setattr(bridge_inbox, "PAGE_BUDGET_BYTES", 1)
    page = bridge_inbox.list_since(0, project="project-a")
    assert ([item["id"] for item in page["items"]], "more" in page) == ([other, legacy, mine], False)


# 轮询每 5 秒一来:看过一眼的件记下来源项目,不再为它把载荷重新读一遍;载荷只在排进这一页时才读。
def _count_reads(monkeypatch) -> list[Path]:
    reads: list[Path] = []
    read_text = Path.read_text

    def counting(self, *args, **kwargs):
        reads.append(self)
        return read_text(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", counting)
    return reads


def test_polling_does_not_reread_items_it_has_already_seen(home, monkeypatch):
    other = bridge_inbox.append({"meta": {"originProjectId": "project-b"}}, "b3RoZXI=")
    mine = bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "bWluZQ==")
    reads = _count_reads(monkeypatch)

    bridge_inbox.list_since(0, project="project-a")
    assert sorted(path.name for path in reads) == [f"{other:08d}.json", f"{mine:08d}.json"]  # 头一回每件读一遍
    reads.clear()
    page = bridge_inbox.list_since(0, project="project-a")
    assert [item["id"] for item in page["items"]] == [other, mine]
    assert [path.name for path in reads] == [f"{mine:08d}.json"]  # 别人的不再读;排进这一页的照读
    reads.clear()
    bridge_inbox.list_since(0, project="project-b")
    bridge_inbox.list_since(0, include_image=False)
    assert [path.name for path in reads] == [f"{other:08d}.json"]  # 不带载荷的问法一件都不读


def test_an_item_rewritten_on_disk_is_read_again(home):
    item_id = bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "bWluZQ==")
    path = home / "bridge-inbox" / f"{item_id:08d}.json"
    head = {"meta": {"originProjectId": "project-a"}, "id": item_id}
    assert bridge_inbox.list_since(0, project="project-b")["items"] == [head]  # 别人的:只回元数据
    # 同样长度的内容:只改了改动时间,也要重读
    path.write_text(json.dumps({"meta": {"originProjectId": "project-b"}, "imageB64": "b3RoZXI=", "id": item_id}))
    assert path.stat().st_size == bridge_inbox._HEADS[path][0]
    os.utime(path, ns=(0, bridge_inbox._HEADS[path][1] + 1_000_000_000))
    page = bridge_inbox.list_since(0, project="project-b")
    assert [(item["id"], item["imageB64"]) for item in page["items"]] == [(item_id, "b3RoZXI=")]


def test_acknowledged_and_unreadable_items_are_not_remembered(home):
    first = bridge_inbox.append({}, "eg==")
    bridge_inbox.append({}, "eg==")
    damaged = home / "bridge-inbox" / f"{first:08d}.json"
    damaged.write_text("[]")

    assert bridge_inbox.list_since(0)["items"] == []  # 头一件读不出:列表停在这里
    assert damaged not in bridge_inbox._HEADS
    damaged.write_text(json.dumps({"imageB64": "eg=="}))
    assert [item["id"] for item in bridge_inbox.list_since(0)["items"]] == [1, 2]
    assert damaged in bridge_inbox._HEADS
    bridge_inbox.ack(ids=[first])
    bridge_inbox.list_since(0)
    assert damaged not in bridge_inbox._HEADS  # 确认掉的:记的那份一并丢


def test_without_a_project_the_listing_is_not_paged(home, monkeypatch):
    ids = [bridge_inbox.append({"shotTarget": "S01"}, "YQ==" * 400), bridge_inbox.append({"shotTarget": "S02"}, "YQ==" * 400)]
    monkeypatch.setattr(bridge_inbox, "PAGE_BUDGET_BYTES", _weight(home) // 2)

    page = bridge_inbox.list_since(0)  # 不带项目的老调用面:照旧整箱一次回
    assert [item["id"] for item in page["items"]] == ids
    assert all(item["imageB64"] for item in page["items"])
    assert "more" not in page


def test_a_cut_right_after_a_metadata_only_item_resumes_after_it(home, monkeypatch):
    first = bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "YQ==" * 100)
    bridge_inbox.append({"meta": {"originProjectId": "project-b"}}, "YQ==" * 100)
    last = bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "YQ==" * 100)
    monkeypatch.setattr(bridge_inbox, "PAGE_BUDGET_BYTES", _weight(home))  # 一页一件带载荷的

    page = bridge_inbox.list_since(0, project="project-a")
    assert ([item["id"] for item in page["items"]], page["cursor"], page["more"]) == ([first, first + 1], first + 1, True)
    page = bridge_inbox.list_since(first + 1)
    assert ([item["id"] for item in page["items"]], "more" in page) == ([last], False)
    assert page["items"][0]["imageB64"]  # 从元数据件后面接着取,载荷照带


def test_an_in_page_payload_that_cannot_be_read_again_stops_the_listing(home, monkeypatch):
    first = bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "bWluZQ==")
    bridge_inbox.append({"meta": {"originProjectId": "project-a"}}, "bWluZQ==")
    monkeypatch.setattr(bridge_inbox, "PAGE_BUDGET_BYTES", _weight(home))  # 一页一件:第二件要等下一页
    assert [item["id"] for item in bridge_inbox.list_since(0, project="project-a")["items"]] == [first]

    read_text = Path.read_text
    blocked = home / "bridge-inbox" / f"{first + 1:08d}.json"

    def failing(self, *args, **kwargs):
        if self == blocked:
            raise OSError("读不出来")
        return read_text(self, *args, **kwargs)

    # 排得进这一页、轮到读载荷时读不出:列表停在这一件前面,不带 more;读得出来了下一问接着给
    monkeypatch.setattr(Path, "read_text", failing)
    page = bridge_inbox.list_since(first, project="project-a")
    assert page == {"cursor": first, "items": []}
    monkeypatch.setattr(Path, "read_text", read_text)
    assert [item["id"] for item in bridge_inbox.list_since(first, project="project-a")["items"]] == [first + 1]
