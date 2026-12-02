"""Run serialized, real QI21 cases and record WebSocket execution evidence."""
import asyncio
import copy
import hashlib
import json
import time
import uuid
from pathlib import Path

import aiohttp

ROOT = Path(__file__).resolve().parent
URL = "http://127.0.0.1:17000"


def ancestors(graph, key):
    seen, pending = set(), [key]
    while pending:
        current = pending.pop()
        if current in seen:
            continue
        seen.add(current)
        for value in graph[current]["inputs"].values():
            if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str):
                pending.append(value[0])
    return seen


async def run_case(session, name, graph, expected, *, legacy=False):
    queue = await (await session.get(URL + "/queue")).json()
    assert not queue["queue_running"] and not queue["queue_pending"], "engine busy"
    client = "upscale-acceptance-" + uuid.uuid4().hex
    observed = []
    history_path = ROOT / (name + "-history.json")
    if history_path.exists():
        history = json.loads(history_path.read_text(encoding="utf-8"))
        observed = json.loads((ROOT / (name + "-events.json")).read_text(encoding="utf-8"))
        pid = history["prompt"][1]
        return await inspect_result(session, name, graph, expected, legacy, history, observed, pid)
    async with session.ws_connect(URL + "/ws?clientId=" + client) as ws:
        before = time.monotonic()
        response = await session.post(URL + "/prompt", json={"prompt": graph, "client_id": client})
        reply = await response.json()
        assert response.status == 200 and not reply.get("node_errors"), reply
        pid = reply["prompt_id"]
        (ROOT / (name + "-submission.json")).write_text(json.dumps({"prompt_id": pid, "graph": graph}), encoding="utf-8")
        deadline = time.monotonic() + 900
        history = None
        while time.monotonic() < deadline:
            try:
                message = await asyncio.wait_for(ws.receive(), timeout=3)
                if message.type == aiohttp.WSMsgType.TEXT:
                    event = json.loads(message.data)
                    if event.get("data", {}).get("prompt_id") == pid:
                        observed.append(event)
            except asyncio.TimeoutError:
                pass
            result = await (await session.get(URL + "/history/" + pid)).json()
            if pid in result:
                history = result[pid]
                break
        assert history is not None, "job timed out: " + pid
        (ROOT / (name + "-history.json")).write_text(json.dumps(history), encoding="utf-8")
        (ROOT / (name + "-events.json")).write_text(json.dumps(observed), encoding="utf-8")
        return await inspect_result(session, name, graph, expected, legacy, history, observed, pid)


async def inspect_result(session, name, graph, expected, legacy, history, observed, pid):
        assert history["status"]["status_str"] == "success", history["status"]
        executed = {str(e["data"]["node"]) for e in observed if e["type"] == "executing" and e["data"].get("node") is not None}
        cached = {str(n) for e in observed if e["type"] == "execution_cached" for n in e["data"].get("nodes", [])}
        actual_graph = history["prompt"][2]
        assert actual_graph["504"]["class_type"] == "MyQi21UpscaleGate"
        branch = ancestors(graph, "504") - ancestors(graph, "8") - {"504"}
        outputs = history["outputs"]
        base = outputs.get("8", {}).get("images", [])
        upscaled = outputs.get("504", {}).get("images", [])
        assert base, "base output missing"
        if expected:
            assert upscaled, "explicit or automatic upscale missing"
            assert "8104" in executed and "8114" in executed, (executed, "upscale encoder/sampler must execute")
        else:
            assert not upscaled, "disabled upscale was saved"
            assert not (executed & branch), ("disabled branch executed", executed & branch)
            # ComfyUI execution_cached inventories the whole graph before
            # scheduling; listed cache entries do not prove branch execution.
            # The executed-node set plus no saved upscale is the runtime gate.
        receipts = []
        for output in [*base, *upscaled]:
            response = await session.get(URL + "/view", params={k: output[k] for k in ("filename", "subfolder", "type")})
            data = await response.read()
            assert response.status == 200 and data[:8] == b"\x89PNG\r\n\x1a\n"
            receipts.append({**output, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data),
                             "width": int.from_bytes(data[16:20], "big"), "height": int.from_bytes(data[20:24], "big")})
        timestamps = [event[1]["timestamp"] for event in history["status"]["messages"] if "timestamp" in event[1]]
        receipt = {"name": name, "prompt_id": pid, "seconds": round((max(timestamps)-min(timestamps))/1000, 3),
                   "legacy": legacy, "expected_upscale": expected, "executed": sorted(executed),
                   "cached": sorted(cached), "upscale_branch": sorted(branch), "images": receipts, "pass": True}
        (ROOT / (name + "-receipt.json")).write_text(json.dumps(receipt, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(receipt, ensure_ascii=True), flush=True)
        return receipt


async def main():
    template = json.loads((ROOT / "qwen21-t2i-api.json").read_text(encoding="utf-8"))["graph"]
    cases = [("prop-auto", "自动", "道具", "", False),
             ("prop-on", "开启", "道具", "tool", True),
             ("prop-off", "关闭", "道具", "tool", False),
             ("other-auto", "自动", "自由", "", True),
             ("asset-prop-auto", "自动", "自由", "tool", False),
             ("legacy-prop-auto", "自动", "道具", "", False)]
    results = []
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60)) as session:
        for index, (name, mode, base, kind, expected) in enumerate(cases):
            if (ROOT / (name + "-receipt.json")).exists():
                results.append(json.loads((ROOT / (name + "-receipt.json")).read_text(encoding="utf-8")))
                continue
            graph = copy.deepcopy(template)
            graph["6:4010"]["inputs"]["base"] = base
            graph["400"]["inputs"]["value"] = "一把古朴的青铜钥匙，单件居中，完整轮廓，简洁背景"
            graph["7:7014"]["inputs"]["value"] = 11280000 + index
            for key in ("8", "504"):
                graph[key]["inputs"]["filename_prefix"] = "acceptance-upscale-1128/" + name + "-" + key
            graph["504"]["inputs"].update(mode=mode, asset_kind=kind)
            legacy = name.startswith("legacy")
            if legacy:
                graph["504"]["class_type"] = "SaveImage"
                for field in ("mode", "asset_kind", "型名"):
                    graph["504"]["inputs"].pop(field)
            results.append(await run_case(session, name, graph, expected, legacy=legacy))
    (ROOT / "acceptance.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    asyncio.run(main())
