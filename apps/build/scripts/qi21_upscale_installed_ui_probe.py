"""Check QI21 upscale controls in a self-started, isolated installed App."""
import argparse
import asyncio
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import time

import aiohttp


async def probe(args):
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    profile = tempfile.mkdtemp(prefix="mystudio-smoke-qi21-")
    env = {**os.environ, "MYSTUDIO_SMOKE": "1", "MYSTUDIO_SMOKE_BACKGROUND": "1"}
    log = out.with_suffix(".app.log").open("wb")
    child = subprocess.Popen(
        [args.app, f"--remote-debugging-port={args.port}", f"--user-data-dir={profile}"],
        env=env, stdout=log, stderr=subprocess.STDOUT,
        start_new_session=os.name != "nt",
    )
    report = {"app": args.app, "pid": child.pid, "profile": profile, "pass": False}
    try:
        async with aiohttp.ClientSession() as session:
            pages = []
            for _ in range(120):
                if child.poll() is not None:
                    raise RuntimeError(f"App exited early: {child.returncode}")
                try:
                    async with session.get(f"http://127.0.0.1:{args.port}/json/list") as response:
                        pages = [p for p in await response.json() if p.get("type") == "page"]
                    if pages:
                        break
                except (aiohttp.ClientError, ValueError):
                    pass
                await asyncio.sleep(0.5)
            if not pages:
                raise RuntimeError("No installed App page")
            async with session.ws_connect(pages[0]["webSocketDebuggerUrl"], max_msg_size=16 * 1024 * 1024) as ws:
                seq = 0
                async def call(method, params=None):
                    nonlocal seq
                    seq += 1
                    await ws.send_json({"id": seq, "method": method, "params": params or {}})
                    while True:
                        msg = await asyncio.wait_for(ws.receive_json(), 40)
                        if msg.get("id") == seq:
                            if "error" in msg:
                                raise RuntimeError(msg["error"])
                            return msg.get("result", {})

                async def evaluate(expression):
                    r = await call("Runtime.evaluate", {"expression": expression, "awaitPromise": True, "returnByValue": True})
                    if r.get("exceptionDetails"):
                        raise RuntimeError(r["exceptionDetails"])
                    return r.get("result", {}).get("value")

                async def until(expression):
                    for _ in range(100):
                        value = await evaluate(expression)
                        if value:
                            return value
                        await asyncio.sleep(0.2)
                    report["body_at_timeout"] = await evaluate("document.body.innerText.slice(0, 5000)")
                    raise RuntimeError("UI condition timed out: " + expression)

                async def activate(expression):
                    await evaluate("""(() => { const n = """ + expression + """;
                      n.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, pointerId:1, button:0, buttons:1, pointerType:'mouse'}));
                      n.dispatchEvent(new MouseEvent('mousedown', {bubbles:true, button:0, buttons:1, view:window}));
                      n.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, pointerId:1, button:0, buttons:0, pointerType:'mouse'}));
                      n.dispatchEvent(new MouseEvent('mouseup', {bubbles:true, button:0, buttons:0, view:window}));
                      n.dispatchEvent(new MouseEvent('click', {bubbles:true, button:0, view:window}));
                    })()""")

                await until("document.readyState === 'complete' && document.body.innerText.length > 20")
                # Settings are available on the dashboard; avoid racing project hydration.
                await until("Array.from(document.querySelectorAll('.studio-nav-button')).some(n => n.textContent.includes('设置'))")
                await activate("Array.from(document.querySelectorAll('button.studio-nav-button')).find(n => n.textContent.includes('设置'))")
                await until("Array.from(document.querySelectorAll('.settings-tabs-bar button')).some(n => n.textContent.trim() === '远程配置')")
                await activate("Array.from(document.querySelectorAll('.settings-tabs-bar button')).find(n => n.textContent.trim() === '远程配置')")
                selector = "document.querySelector('select[aria-label=\"Qwen 图像超分\"]')"
                await until("!!" + selector)
                report["default"] = await evaluate(selector + ".value")
                report["options"] = await evaluate("Array.from(" + selector + ".options).map(n => n.value)")
                assert report["default"] == "自动", report
                assert report["options"] == ["自动", "开启", "关闭"], report
                report["selections"] = []
                for mode in ["开启", "关闭", "自动"]:
                    encoded = json.dumps(mode)
                    await evaluate("(() => { const n=" + selector + "; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(n," + encoded + "); n.dispatchEvent(new Event('change',{bubbles:true})); })()")
                    await asyncio.sleep(0.3)
                    value = await evaluate(selector + ".value")
                    assert value == mode, (value, mode)
                    report["selections"].append(value)
                screenshot = await call("Page.captureScreenshot", {"format": "png"})
                import base64
                out.with_suffix(".png").write_bytes(base64.b64decode(screenshot["data"]))
                report["pass"] = True
    except Exception as exc:
        report["error"] = str(exc)
        raise
    finally:
        if child.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True)
            else:
                os.killpg(child.pid, signal.SIGTERM)
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=5)
        log.close()
        report["stopped"] = child.poll() is not None
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--app", required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--out", required=True)
    asyncio.run(probe(parser.parse_args()))
