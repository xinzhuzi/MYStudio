#!/usr/bin/env python3
"""白膜九宫格实弹 · 通道拉起(1207)。

App 不在驾 → 照仓内固定调用器 apps/build/scripts/qi21_sidecar_api.py 的
spawn_sidecar / hold_engine 同款命令,拉「引擎保活守护」(engine_manager 的
ensure_engine_ready 须常驻父进程抱着)。本脚本只起保活守护(直投引擎 /prompt
不经 sidecar 生成链),PID 落盘 pids.json,收尾按 PID 停。
不起 App 窗口、不碰 store。令牌只读不打印。
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

USER_DATA = Path.home() / "Library" / "Application Support" / "漫影工作室"
BACKEND = Path("/Applications/漫影工作室.app/Contents/Resources/backend")
PY = USER_DATA / "python" / "bin" / "python3"
HERE = Path(__file__).resolve().parent
ENGINE = "http://127.0.0.1:17001"


def log(m: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {m}", flush=True)


def engine_ok() -> bool:
    try:
        with urllib.request.urlopen(f"{ENGINE}/system_stats", timeout=3) as r:
            return r.status == 200
    except Exception:
        return False


def clean_env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items()
           if k.lower() not in {"http_proxy", "https_proxy", "all_proxy"}}
    env["PYTHONPATH"] = str(BACKEND)
    env["MYSTUDIO_IMAGE_MODEL_DIR"] = str(USER_DATA / "model" / "imagegen")
    return env


def main() -> None:
    if engine_ok():
        log("引擎已在跑,不另起")
        return
    holder = HERE / "engine_hold.py"
    holder.write_text(
        "from comfyui import engine_manager\n"
        "import time\n"
        "engine_manager.engine_manager().ensure_engine_ready()\n"
        "print('engine ready', flush=True)\n"
        "while True:\n"
        "    time.sleep(60)\n",
        encoding="utf-8",
    )
    lf = open(HERE / "engine_hold.log", "wb")
    proc = subprocess.Popen(
        [str(PY), str(holder)], cwd=str(BACKEND), env=clean_env(),
        stdout=lf, stderr=subprocess.STDOUT, start_new_session=True,
    )
    (HERE / "pids.json").write_text(
        json.dumps({"holder": proc.pid, "started": time.strftime("%Y-%m-%d %H:%M:%S")}),
        encoding="utf-8",
    )
    log(f"保活守护 pid={proc.pid},等引擎冷启(1–3 分钟)")
    t0 = time.time()
    while time.time() - t0 < 420:
        if engine_ok():
            log(f"引擎就绪,冷启 {time.time() - t0:.0f}s")
            return
        if proc.poll() is not None:
            log(f"守护进程已退出 rc={proc.returncode},见 engine_hold.log")
            sys.exit(2)
        time.sleep(3)
    log("420s 未就绪,见 engine_hold.log")
    sys.exit(3)


if __name__ == "__main__":
    main()
