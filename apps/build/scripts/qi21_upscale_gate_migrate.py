"""Surgical QI21 canvas migration. Back up before changing the output gate."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]


def migrate(doc):
    nodes = {node["id"]: node for node in doc["nodes"]}
    gate, base = nodes[504], nodes[6]
    if gate["type"] == "MyQi21UpscaleGate":
        return doc
    assert gate["type"] == "SaveImage"
    assert len(gate["inputs"]) == 1 and gate["inputs"][0]["name"] == "images"
    assert not any(port.get("links") for port in gate.get("outputs", []))
    assert base["outputs"][4]["name"] == "型名"
    link_id = max(doc.get("last_link_id", 0), *(link[0] for link in doc["links"])) + 1
    prefix = gate["widgets_values"][0]
    gate["type"] = "MyQi21UpscaleGate"
    gate["title"] = "[504] 超分 · 自动 / 开启 / 关闭"
    gate["properties"]["Node name for S&R"] = "MyQi21UpscaleGate"
    gate["inputs"].append({"name": "型名", "type": "STRING", "link": link_id})
    gate["outputs"] = []
    gate["widgets_values"] = ["自动", prefix, ""]
    gate["widgets_values_named"] = {"mode": "自动", "filename_prefix": prefix, "asset_kind": ""}
    base["outputs"][4].setdefault("links", []).append(link_id)
    doc["links"].append([link_id, 6, 4, 504, 1, "STRING"])
    doc["last_link_id"] = link_id
    return doc


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    root = REPO / "apps/backend/comfyui/workflows"
    for name in ("qi21-道劫-t2i.json", "qi21-道劫-i2i.json"):
        paths = list(root.rglob(name))
        assert len(paths) == 1
        path = paths[0]
        raw = path.read_bytes()
        updated = migrate(json.loads(raw))
        encoded = (json.dumps(updated, ensure_ascii=False, indent=2) + "\n").encode()
        if args.apply and encoded != raw:
            backup = REPO / "apps/output/automation/qi21-upscale-1128/before" / name
            backup.parent.mkdir(parents=True, exist_ok=True)
            if not backup.exists():
                backup.write_bytes(raw)
            assert path.read_bytes() == raw, "concurrent canvas change"
            path.write_bytes(encoded)
        print(name, "apply" if args.apply else "check", hashlib.sha256(encoded).hexdigest())


if __name__ == "__main__":
    main()
