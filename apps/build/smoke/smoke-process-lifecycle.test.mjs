// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * smoke-process-lifecycle 纯函数测试(10-15 audit4-residuals R20:八处盲杀改自起
 * PID 精收/三态守卫的可测核。runner 适配同 open-workflow-decision.test.mjs:10-15
 * 定谳:VT 全量默认 glob 会拾取 apps/ 下任意 *.test.mjs,node:test 用例 vitest 不
 * 认领 → 「No test suite found」套件红;按 runner 取注册 API,两门禁同锁同一断言面。
 * 跑法①:node --test apps/build/smoke/smoke-process-lifecycle.test.mjs
 *
 * 进程触碰(runner/isAlive/delay)全部依赖注入,零真实进程零真实等待。
 */

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { createServer } from "node:net";
import {
  classifyImageGenPortHolders,
  diffSelfStartedPids,
  parseLsofListenPids,
  parsePgrepPids,
  probeRunningInstances,
  reclaimOrphanImageGenSidecarPort,
  resolvePrekillMode,
  terminatePidsPrecisely,
  terminateSpawnedApp,
} from "./smoke-process-lifecycle.mjs";
// 1217 加固的默认探测执行器用命名空间取:缺口时用例自身红(而非整文件 import 载入失败),
// 其余用例照跑,红态能逐个看清哪条判定没兑现。
import * as lifecycleModule from "./smoke-process-lifecycle.mjs";

test("parsePgrepPids:pgrep stdout→pid 数组;空/脏行/非正整数剔除", () => {
  assert.deepEqual(parsePgrepPids(""), []);
  assert.deepEqual(parsePgrepPids("  \n"), []);
  assert.deepEqual(parsePgrepPids("401\n402\n"), [401, 402]);
  assert.deepEqual(parsePgrepPids("401\n\nabc\n403"), [401, 403]);
  assert.deepEqual(parsePgrepPids("0\n-5\n404"), [404]);
});

test("diffSelfStartedPids:现存在−launch 前快照=自起差集(顺序保持,before 集合化)", () => {
  assert.deepEqual(diffSelfStartedPids([], [401, 402]), [401, 402]);
  assert.deepEqual(diffSelfStartedPids([401], [401, 402]), [402]);
  assert.deepEqual(diffSelfStartedPids([401, 402], [401, 402]), []);
  assert.deepEqual(diffSelfStartedPids([401, 401], [401, 401, 402]), [402]);
  assert.deepEqual(diffSelfStartedPids([401], []), []);
});

test("resolvePrekillMode 三态:默认=guard/SKIP=skip/FORCE=force;SKIP 优先于 FORCE(f5166c75 定序)", () => {
  assert.equal(resolvePrekillMode({}), "guard");
  assert.equal(resolvePrekillMode({ skipPrekill: false, prekillForce: false }), "guard");
  assert.equal(resolvePrekillMode({ skipPrekill: true }), "skip");
  assert.equal(resolvePrekillMode({ prekillForce: true }), "force");
  assert.equal(resolvePrekillMode({ skipPrekill: true, prekillForce: true }), "skip");
});

test("probeRunningInstances:注入 runner,pgrep 命中解析为 pid 数组;零命中/无 stdout=空数组", () => {
  const calls = [];
  const pids = probeRunningInstances({
    pattern: "漫影工作室",
    run: (cmd, args) => {
      calls.push([cmd, args]);
      return { status: 0, stdout: "401\n" };
    },
  });
  assert.deepEqual(pids, [401]);
  // 1122 根修断言:进程名精确匹配(-x),不再 -f 宽匹配误报他链 shell
  assert.deepEqual(calls, [["pgrep", ["-x", "漫影工作室"]]]);
  assert.deepEqual(
    probeRunningInstances({ run: () => ({ status: 1, stdout: "" }) }),
    [],
  );
});

test("probeRunningInstances:pgrep 故障(ENOENT/超时/非 0 非 1/无回包)=抛错,不静默当没有实例", () => {
  for (const probe of [
    null,
    { status: 2, stdout: "" },
    { status: 127, stdout: "" },
    { status: 0, stdout: "" },
    { status: 0, stdout: "  \n" },
    { status: null, signal: "SIGTERM", error: Object.assign(new Error("ETIMEDOUT"), { code: "ETIMEDOUT" }) },
    { status: null, signal: "SIGTERM" },
    { error: Object.assign(new Error("ENOENT"), { code: "ENOENT" }) },
  ]) {
    assert.throws(
      () => probeRunningInstances({ run: () => probe }),
      /pgrep/,
      `pgrep 回包 ${JSON.stringify(probe)} 须抛错`,
    );
  }
});

test("terminatePidsPrecisely:TERM 全员→宽限内存活者补 KILL;去重/滤 pid≤1", async () => {
  const killed = [];
  const alive = new Set([401, 402]); // 402 不退出等 KILL;401 首次等待后已退
  await terminatePidsPrecisely([401, 402, 402, 0, -3], {
    run: (cmd, args) => killed.push([cmd, args[0], args[1]]),
    isAlive: (pid) => alive.has(pid),
    delay: async () => {
      alive.delete(401);
    },
    graceMs: 300,
    logPrefix: "[t]",
  });
  assert.deepEqual(killed, [
    ["kill", "-TERM", "401"],
    ["kill", "-TERM", "402"],
    ["kill", "-KILL", "402"],
  ]);
});

test("terminatePidsPrecisely:全员即退则只有 TERM 零 KILL;空表零 kill 调用", async () => {
  const killed = [];
  await terminatePidsPrecisely([501], {
    run: (cmd, args) => killed.push([cmd, args[0], args[1]]),
    isAlive: () => false,
    delay: async () => {},
    graceMs: 300,
    logPrefix: "[t]",
  });
  assert.deepEqual(killed, [["kill", "-TERM", "501"]]);

  const none = [];
  await terminatePidsPrecisely([], {
    run: (cmd, args) => none.push([cmd, args]),
    isAlive: () => true,
    delay: async () => {},
    graceMs: 300,
  });
  assert.deepEqual(none, []);
});

// ── 1129 AC11 403 根修:image-gen sidecar 固定口卫生(依赖注入,零真实进程) ──

test("parseLsofListenPids:lsof stdout→监听 pid 数组;表头/脏行/非正整数剔除+去重", () => {
  assert.deepEqual(parseLsofListenPids(""), []);
  assert.deepEqual(parseLsofListenPids(null), []);
  // 真实 macOS 形态:COMMAND PID USER …;表头行第二列非数字自然剔除
  assert.deepEqual(
    parseLsofListenPids(
      "COMMAND   PID USER   FD   TYPE  DEVICE SIZE/OFF NODE NAME\n" +
        "python3.1 81064 zhengbingjin 3u IPv4 0xa4c3 0t0 TCP 127.0.0.1:17595 (LISTEN)\n",
    ),
    [81064],
  );
  assert.deepEqual(parseLsofListenPids("a 401 x\nb 402 y\na 401 z\n"), [401, 402]);
  assert.deepEqual(parseLsofListenPids("x 0 y\nx -5 y\nx abc y\n"), []);
});

test("classifyImageGenPortHolders:命令行含 image_gen.main=sidecar;其余 ps 可查=foreign;ps status 1=已退出;ps 0 空=身份不明归 foreign", () => {
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, args[0]]);
    if (cmd === "lsof") {
      return {
        status: 0,
        stdout:
          "COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\n" +
          "python3.1 501 u 3u IPv4 0x1 0t0 TCP 127.0.0.1:17595 (LISTEN)\n" +
          "otherd 502 u 4u IPv4 0x2 0t0 TCP 127.0.0.1:17595 (LISTEN)\n" +
          "vanish 503 u 5u IPv4 0x3 0t0 TCP 127.0.0.1:17595 (LISTEN)\n" +
          "blank 504 u 6u IPv4 0x4 0t0 TCP 127.0.0.1:17595 (LISTEN)\n",
      };
    }
    if (cmd === "ps") {
      const pid = args[args.indexOf("-p") + 1];
      if (pid === "501") return { status: 0, stdout: "/…/python3 -m image_gen.main --host 127.0.0.1 --port 17595\n" };
      if (pid === "502") return { status: 0, stdout: "/usr/sbin/otherd --explain\n" };
      if (pid === "503") return { status: 1, stdout: "" }; // lsof 与 ps 之间自行退出
      return { status: 0, stdout: "" }; // 504:ps 在、命令行读不到 → 身份不明
    }
    return { status: 0, stdout: "" };
  };
  const result = classifyImageGenPortHolders({ port: 17595, run });
  assert.deepEqual(result.sidecarPids, [501]);
  assert.deepEqual(result.foreignPids, [502, 504]);
  // 先 lsof 一次,再对每个占口 pid 各 ps 一次
  assert.deepEqual(calls[0], ["lsof", "-nP"]);
  assert.equal(calls.filter(([cmd]) => cmd === "lsof").length, 1);
  assert.equal(calls.filter(([cmd]) => cmd === "ps").length, 4);
  // 零占口=两类皆空
  const empty = classifyImageGenPortHolders({ run: () => ({ status: 1, stdout: "" }) });
  assert.deepEqual(empty, { sidecarPids: [], foreignPids: [] });
});

// ── 1217 装机复核残余风险加固:探测故障不得把「查不到」当 clean ──
// 评审指出三处:①spawnSync 无超时,lsof 卡死会吊死整条冒烟;②不看 lsof 退出码,
// lsof 失效时分类返回空,strict 收尾当口上干净放行;③ps 失败的命令行被静默丢弃,
// 身份不明的占口者被当作已退出。下面钉住新的失败判定面。

function lsofListenLines(...pids) {
  return (
    "COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\n" +
    pids
      .map((pid) => `python3.1 ${pid} u 3u IPv4 0x1 0t0 TCP 127.0.0.1:17595 (LISTEN)\n`)
      .join("")
  );
}

test("classifyImageGenPortHolders:lsof 退出码非 0/1=抛错(查不到≠口上干净,调用方 strict fail closed)", () => {
  for (const status of [2, 127, null]) {
    assert.throws(
      () => classifyImageGenPortHolders({ run: () => ({ status, stdout: "" }) }),
      /lsof/,
      `lsof status=${String(status)} 须抛错`,
    );
  }
});

test("classifyImageGenPortHolders:lsof probe.error(ENOENT/超时)=抛错,不静默返回空", () => {
  for (const error of [
    Object.assign(new Error("spawnSync lsof ENOENT"), { code: "ENOENT" }),
    Object.assign(new Error("spawnSync lsof ETIMEDOUT"), { code: "ETIMEDOUT" }),
  ]) {
    assert.throws(
      () =>
        classifyImageGenPortHolders({
          run: () => ({ status: null, signal: "SIGTERM", error, stdout: "" }),
        }),
      /lsof/,
      `lsof error=${error.code} 须抛错`,
    );
  }
});

test("classifyImageGenPortHolders:ps status 1(进程已退)=忽略;ps 非 0/1 或 error=身份不明归 foreignPids 绝不下刀", () => {
  const psByPid = {
    // 退出码是权威:进程已不在,哪怕残留 stdout 也不认
    701: { status: 1, stdout: "python3 -m image_gen.main\n" },
    702: { status: 2, stdout: "" }, // ps 自身故障
    703: {
      status: null,
      signal: "SIGTERM",
      error: Object.assign(new Error("spawnSync ps ETIMEDOUT"), { code: "ETIMEDOUT" }),
    },
    704: "throw", // spawn 同步抛错(如 EINVAL)
  };
  const result = classifyImageGenPortHolders({
    run: (cmd, args) => {
      if (cmd === "lsof") return { status: 0, stdout: lsofListenLines(701, 702, 703, 704) };
      const pid = Number(args[args.indexOf("-p") + 1]);
      const ps = psByPid[pid];
      if (ps === "throw") throw new Error("spawnSync ps EINVAL");
      return ps;
    },
  });
  assert.deepEqual(result, { sidecarPids: [], foreignPids: [702, 703, 704] });
});

test("reclaimOrphanImageGenSidecarPort:CONT 唤醒→TERM 精收→复查;foreign 原样上报不动刀", async () => {
  const killed = [];
  let lsofRound = 0;
  const run = (cmd, args) => {
    if (cmd === "lsof") {
      lsofRound += 1;
      const sidecarAlive = lsofRound === 1; // 收刀后 501 消失,502(foreign)仍在
      const lines = ["COMMAND PID USER FD TYPE NODE NAME"];
      if (sidecarAlive) lines.push("python3.1 501 u 3u IPv4 TCP 127.0.0.1:17595 (LISTEN)");
      lines.push("otherd 502 u 4u IPv4 TCP 127.0.0.1:17595 (LISTEN)");
      return { status: 0, stdout: lines.join("\n") + "\n" };
    }
    if (cmd === "ps") {
      const pid = args[args.indexOf("-p") + 1];
      if (pid === "501") return { status: 0, stdout: "python3 -m image_gen.main --port 17595\n" };
      return { status: 0, stdout: "/usr/sbin/otherd\n" };
    }
    if (cmd === "kill") {
      killed.push([args[0], args[1]]);
      return { status: 0 };
    }
    return { status: 0, stdout: "" };
  };
  const result = await reclaimOrphanImageGenSidecarPort({
    port: 17595,
    run,
    isAlive: () => false, // TERM 即退,零 KILL
    delay: async () => {},
    logPrefix: "[t]",
  });
  assert.deepEqual(result, { terminated: [501], survivors: [], foreignPids: [502] });
  assert.deepEqual(killed, [
    ["-CONT", "501"], // SIGSTOP 冻结孤儿先唤醒(App reclaim 同款)
    ["-TERM", "501"], // 只对 sidecar 本尊下刀;foreign 502 零触碰
  ]);
});

test("reclaimOrphanImageGenSidecarPort:口上无 sidecar=零 kill;顽固幸存者如实上报", async () => {
  const killed = [];
  const idleRun = (cmd, args) => {
    if (cmd === "kill") killed.push([args[0], args[1]]);
    return { status: 1, stdout: "" };
  };
  const idle = await reclaimOrphanImageGenSidecarPort({
    run: idleRun,
    isAlive: () => false,
    delay: async () => {},
    probeBind: async () => ({ ok: true }),
  });
  assert.deepEqual(idle, { terminated: [], survivors: [], foreignPids: [] });
  assert.deepEqual(killed, []);

  // 顽固孤儿:TERM+KILL 后复查仍占口 → survivors 上报
  let lsofRound = 0;
  const stubbornRun = (cmd, args) => {
    if (cmd === "lsof") {
      lsofRound += 1;
      return {
        status: 0,
        stdout: "python3.1 601 u 3u IPv4 TCP 127.0.0.1:17595 (LISTEN)\n",
      };
    }
    if (cmd === "ps") return { status: 0, stdout: "python3 -m image_gen.main\n" };
    if (cmd === "kill") {
      killed.push([args[0], args[1]]);
      return { status: 0 };
    }
    return { status: 0, stdout: "" };
  };
  const stubborn = await reclaimOrphanImageGenSidecarPort({
    run: stubbornRun,
    isAlive: () => true, // 永远活着 → 宽限后补 KILL
    delay: async () => {},
    logPrefix: "[t]",
  });
  assert.deepEqual(stubborn.terminated, [601]);
  assert.deepEqual(stubborn.survivors, [601]);
  assert.deepEqual(killed, [
    ["-CONT", "601"],
    ["-TERM", "601"],
    ["-KILL", "601"],
  ]);
});

test("reclaimOrphanImageGenSidecarPort:lsof 失效=整段拒绝(fail closed),零 kill、不假报 clean", async () => {
  const killed = [];
  await assert.rejects(
    reclaimOrphanImageGenSidecarPort({
      run: (cmd, args) => {
        if (cmd === "kill") killed.push([args[0], args[1]]);
        return { status: 2, stdout: "" };
      },
      isAlive: () => true,
      delay: async () => {},
    }),
    /lsof/,
  );
  assert.deepEqual(killed, []);
});

test("reclaimOrphanImageGenSidecarPort:ps 身份不明=归 foreign 上报、零下刀(调用方 strict 会中止待人工确认)", async () => {
  const killed = [];
  const result = await reclaimOrphanImageGenSidecarPort({
    run: (cmd, args) => {
      if (cmd === "lsof") return { status: 0, stdout: lsofListenLines(901) };
      if (cmd === "ps") return { status: 2, stdout: "" };
      if (cmd === "kill") killed.push([args[0], args[1]]);
      return { status: 0 };
    },
    isAlive: () => false,
    delay: async () => {},
    logPrefix: "[t]",
  });
  assert.deepEqual(result, { terminated: [], survivors: [], foreignPids: [901] });
  assert.deepEqual(killed, []);
});

test("reclaimOrphanImageGenSidecarPort:lsof 报空但 bind 失败(EADDRINUSE)=抛错,不假报 clean", async () => {
  await assert.rejects(
    reclaimOrphanImageGenSidecarPort({
      run: () => ({ status: 1, stdout: "" }),
      probeBind: async () => ({ ok: false, code: "EADDRINUSE" }),
    }),
    /not bindable/,
  );
  const clean = await reclaimOrphanImageGenSidecarPort({
    run: () => ({ status: 1, stdout: "" }),
    probeBind: async () => ({ ok: true }),
  });
  assert.deepEqual(clean, { terminated: [], survivors: [], foreignPids: [] });
});

test("probePortBindable:真实占用口 EADDRINUSE、释放后可绑", async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen({ host: "127.0.0.1", port: 0 }, resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const busy = await lifecycleModule.probePortBindable(port);
  assert.deepEqual(busy, { ok: false, code: "EADDRINUSE" });
  await new Promise((resolve) => server.close(resolve));
  const free = await lifecycleModule.probePortBindable(port);
  assert.deepEqual(free, { ok: true });
});

// ── 1129 根修:terminateSpawnedApp 收完须保证进程真退(依赖注入,零真实进程零真实等待) ──
// 背景:SIGKILL 兜底发完信号就返回,真项目冒烟的出口钩子把咽气中的 App 当「在用」,
// 克隆连同令牌件留在盘上(实跑抓到)。

function fakeChild(pid = 4242) {
  const child = { pid, signals: [], unrefed: 0 };
  child.kill = (signal) => {
    child.signals.push(signal);
  };
  child.unref = () => {
    child.unrefed += 1;
  };
  return child;
}

// 收掉测试期的 console.log(脚本日志),顺便钉那一行日志的字面
async function quietTerminate(child, options) {
  const lines = [];
  const originalLog = console.log;
  console.log = (message) => lines.push(String(message));
  try {
    return { exited: await terminateSpawnedApp(child, options), lines };
  } finally {
    console.log = originalLog;
  }
}

test("terminateSpawnedApp:TERM 后宽限内退出=零 KILL、unref、打一行日志、返回 true", async () => {
  const child = fakeChild();
  let delays = 0;
  const { exited, lines } = await quietTerminate(child, {
    detached: false,
    graceMs: 300,
    logPrefix: "[t]",
    isAlive: () => delays < 2, // 两次等待后报退
    delay: async () => {
      delays += 1;
    },
  });
  assert.equal(exited, true);
  assert.deepEqual(child.signals, ["SIGTERM"]);
  assert.equal(delays, 2, "报退即停,不等满宽限");
  assert.equal(child.unrefed, 1);
  assert.deepEqual(lines, ["[t] terminated smoke app: pid=4242"]);
});

test("terminateSpawnedApp:拖过宽限=补 KILL,且 KILL 之后要等它真退才返回(1129 实跑抓到的那一段)", async () => {
  const child = fakeChild();
  let afterKill = 0;
  let delays = 0;
  const { exited } = await quietTerminate(child, {
    detached: false,
    graceMs: 300,
    isAlive: () => {
      if (child.signals.length < 2) return true; // 还没补 KILL:一直活着
      afterKill += 1;
      return afterKill < 2; // KILL 后第一次探测仍在(咽气),第二次才报退
    },
    delay: async () => {
      delays += 1;
    },
  });
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(exited, true, "须等到 KILL 后进程报退再返回");
  assert.equal(delays, 4, "宽限段等满 3 次(300ms→每次 100ms)+ KILL 后再等 1 次");
  assert.equal(child.unrefed, 1);
});

test("terminateSpawnedApp:KILL 也杀不掉=两段等待都按宽限迭代数有界,如实返回 false;没有 pid=不发信号返回 true", async () => {
  const child = fakeChild();
  let delays = 0;
  const { exited } = await quietTerminate(child, {
    detached: false,
    graceMs: 300,
    isAlive: () => true,
    delay: async () => {
      delays += 1;
    },
  });
  assert.equal(exited, false, "杀不掉不许假报已退");
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(delays, 6, "每段 3 次,不无限等");
  assert.equal(child.unrefed, 1);

  const noPid = fakeChild(null); // 传 undefined 会吃到默认参数 4242,故用 null
  const none = await quietTerminate(noPid, { detached: false, isAlive: () => true, delay: async () => {} });
  assert.equal(none.exited, true, "没有 pid=没有进程可收,视为已不在");
  assert.deepEqual(noPid.signals, []);
  assert.deepEqual(none.lines, []);
});

// ── 1217:默认探测执行器的 spawnSync 超时(评审残余风险:lsof/ps 无超时) ──

test("createProcessExec:超时钉 5s;卡住的子进程被掐回 error=ETIMEDOUT,不吊死调用方", () => {
  const { PROCESS_PROBE_TIMEOUT_MS, createProcessExec } = lifecycleModule;
  assert.equal(PROCESS_PROBE_TIMEOUT_MS, 5_000, "默认超时须为 5000ms");
  const exec = createProcessExec({ timeoutMs: 200 });
  const startedAt = Date.now();
  const probe = exec(process.execPath, ["-e", "setTimeout(() => {}, 30_000)"]);
  const elapsedMs = Date.now() - startedAt;
  assert.equal(probe.error?.code, "ETIMEDOUT", "超时须以 error=ETIMEDOUT 交回,分类侧才判得了「查不到」");
  assert.equal(probe.status, null);
  assert.ok(elapsedMs < 5_000, `注入 200ms 超时须在数秒内返回(实测 ${elapsedMs}ms)`);
});
