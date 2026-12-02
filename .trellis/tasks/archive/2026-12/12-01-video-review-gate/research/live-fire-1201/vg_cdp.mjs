#!/usr/bin/env node
// 1201 视频审片门 UI 全链走查工具(CDP;装机版后台模式,不弹窗)。
// 用法: CDP_PORT=9333 node vg_cdp.mjs <cmd> [args]
//   eval <expr>                 Runtime.evaluate(awaitPromise+returnByValue)
//   clicksel <css>              真鼠标点击元素中心(Input.dispatchMouseEvent;合成 click 不触发 React)
//   click <x> <y>               真鼠标点击 CSS 像素坐标
//   type <css> <text>           点元素→Input.insertText
//   key <Enter|Tab|Escape>      真按键
//   wait <css> <timeoutMs>      轮询到元素出现(打印 rect),超时退出码 2
//   text <css>                  元素 innerText
//   rect <css>                  元素矩形(CSS 像素)
//  shot <out.png> [clipJson]   Page.captureScreenshot(只截页面自身)
import { writeFileSync } from "node:fs";

const PORT = Number(process.env.CDP_PORT || 9333);
const HTTP = `http://127.0.0.1:${PORT}`;

async function pageWsUrl() {
  const list = await (await fetch(`${HTTP}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  if (!page) throw new Error("CDP 无 page target");
  return page.webSocketDebuggerUrl;
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.next = 1;
    this.pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(`${msg.error.message} (${msg.error.code})`));
        else res(msg.result);
      }
    };
  }
  send(method, params = {}) {
    const id = this.next++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async eval(expression) {
    const out = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (out.exceptionDetails) {
      throw new Error("eval 抛错: " + (out.exceptionDetails.exception?.description || out.exceptionDetails.text));
    }
    return out.result.value;
  }
  async rect(css) {
    return this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(css)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2,
               disabled: Boolean(el.disabled), vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio };
    })()`);
  }
  async mouse(type, x, y, extra = {}) {
    await this.send("Input.dispatchMouseEvent", { type, x, y, button: "none", pointerType: "mouse", ...extra });
  }
  async clickAt(x, y) {
    await this.mouse("mouseMoved", x, y);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" });
  }
}

async function connect() {
  const ws = new WebSocket(await pageWsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("CDP 连接失败")); });
  return new Cdp(ws);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const cdp = await connect();
  try {
    switch (cmd) {
      case "eval": {
        const v = await cdp.eval(args[0]);
        console.log(typeof v === "string" ? v : JSON.stringify(v));
        break;
      }
      case "rect": {
        console.log(JSON.stringify(await cdp.rect(args[0])));
        break;
      }
      case "text": {
        const v = await cdp.eval(`document.querySelector(${JSON.stringify(args[0])})?.innerText ?? null`);
        console.log(typeof v === "string" ? v : JSON.stringify(v));
        break;
      }
      case "clicksel": {
        const r = await cdp.rect(args[0]);
        if (!r) { console.error("NO ELEMENT " + args[0]); process.exitCode = 2; break; }
        if (r.w === 0 || r.h === 0) { console.error("ZERO SIZE " + JSON.stringify(r)); process.exitCode = 2; break; }
        await cdp.clickAt(r.cx, r.cy);
        console.log(JSON.stringify({ clicked: args[0], cx: r.cx, cy: r.cy, disabled: r.disabled }));
        break;
      }
      case "clickeval": {
        // 表达式须返回 DOM 元素(按文本/结构找元素再真鼠标点)
        const r = await cdp.eval(`(() => {
          const el = (${args[0]});
          if (!el) return null;
          el.scrollIntoView({ block: "center", inline: "center" });
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2, text: (el.innerText || el.getAttribute("aria-label") || "").slice(0, 40) };
        })()`);
        if (!r || r.w === 0 || r.h === 0) { console.error("NO ELEMENT " + JSON.stringify(r)); process.exitCode = 2; break; }
        await cdp.clickAt(r.cx, r.cy);
        console.log(JSON.stringify(r));
        break;
      }
      case "click": {
        await cdp.clickAt(Number(args[0]), Number(args[1]));
        console.log(JSON.stringify({ clicked: [Number(args[0]), Number(args[1])] }));
        break;
      }
      case "type": {
        const r = await cdp.rect(args[0]);
        if (!r) { console.error("NO ELEMENT " + args[0]); process.exitCode = 2; break; }
        await cdp.clickAt(r.cx, r.cy);
        await sleep(120);
        await cdp.send("Input.insertText", { text: args.slice(1).join(" ") });
        console.log(JSON.stringify({ typedInto: args[0], chars: args.slice(1).join(" ").length }));
        break;
      }
      case "key": {
        // 支持 "Enter" / "Meta+A" / "Shift+Tab"
        const parts = args[0].split("+");
        const k = parts.pop();
        const mods = { Alt: 1, Ctrl: 2, Meta: 4, Shift: 8 };
        let modifiers = 0;
        for (const m of parts) { if (!(m in mods)) throw new Error("未知修饰键 " + m); modifiers |= mods[m]; }
        const map = { Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
                      Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
                      Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
                      a: { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, text: "a" } };
        const base = map[k];
        if (!base) throw new Error("未知按键 " + k);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, modifiers, text: modifiers ? undefined : base.text });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...base, modifiers, text: undefined });
        console.log(JSON.stringify({ key: args[0] }));
        break;
      }
      case "wait": {
        const css = args[0];
        const timeout = Number(args[1] || 15000);
        const t0 = Date.now();
        for (;;) {
          const r = await cdp.rect(css);
          if (r && r.w > 0 && r.h > 0) { console.log(JSON.stringify({ found: css, ms: Date.now() - t0, ...r })); break; }
          if (Date.now() - t0 > timeout) { console.error("TIMEOUT " + css); process.exitCode = 2; break; }
          await sleep(400);
        }
        break;
      }
      case "shot": {
        const params = { format: "png", captureBeyondViewport: false };
        if (args[1]) params.clip = { ...JSON.parse(args[1]), scale: 1 };
        const out = await cdp.send("Page.captureScreenshot", params);
        writeFileSync(args[0], Buffer.from(out.data, "base64"));
        console.log(JSON.stringify({ shot: args[0], bytes: Buffer.from(out.data, "base64").length }));
        break;
      }
      default:
        throw new Error("未知命令 " + cmd);
    }
  } finally {
    cdp.ws.close();
  }
}

main().catch((e) => { console.error("FATAL: " + e.message); process.exit(1); });
