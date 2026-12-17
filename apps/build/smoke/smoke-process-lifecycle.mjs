import { spawnSync } from "node:child_process";
import { createServer } from "node:net";

// ── 1217 装机复核残余风险加固:探测调用的超时与「查不到≠clean」──
// 评审指出 lsof/ps 的 spawnSync 无超时且不看退出码:lsof 卡死会吊死整条冒烟;
// lsof 失效时分类返回空,strict 收尾把「查不到」当口上干净放行。默认执行器统一
// 5s 超时;超时 spawnSync 以 error(ETIMEDOUT)/status null 交回,由下方状态闸
// 判为「无法确认身份」并抛错,调用方 strict 收尾即 fail closed。
export const PROCESS_PROBE_TIMEOUT_MS = 5_000;

/** 造默认探测执行器(各函数的 run 注入点同款);超时可按调用覆盖,测试零真实等待。 */
export function createProcessExec({ timeoutMs = PROCESS_PROBE_TIMEOUT_MS } = {}) {
  return (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", timeout: timeoutMs });
}

const defaultProcessExec = createProcessExec();

function isProcessRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}

function signalSpawnedApp(childProcess, signal, detached) {
  const pid = childProcess.pid;
  if (!pid) return;
  if (detached && process.platform !== "win32") {
    try {
      process.kill(-pid, signal);
      return;
    } catch (error) {
      if (error?.code === "ESRCH") return;
    }
  }
  try {
    childProcess.kill(signal);
  } catch (error) {
    if (error?.code !== "ESRCH") throw error;
  }
}

// 1129 根修:SIGKILL 兜底发完信号后要等进程真退。此前发完就返回——调用方紧接着判它
// 死活、或清它脚下的目录时,它还在咽气:真项目冒烟的出口钩子因此把已收掉的 App 当
// 「在用」,克隆连同令牌件留在盘上;self-media-ui-audit 也早已在调用后自己再等一遍
// 才敢删档案。进程触碰(isAlive/delay)与下方 terminatePidsPrecisely 同款依赖注入,
// 两段等待都按迭代数有界(墙钟无关),零真实进程可测。返回「进程是否已不在」。
export async function terminateSpawnedApp(
  childProcess,
  {
    detached = true,
    logPrefix = "[smoke]",
    graceMs = 2_500,
    isAlive = isProcessRunning,
    delay = (ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms)),
  } = {},
) {
  const pid = childProcess.pid;
  if (!pid) return true;
  const maxWaits = Math.max(1, Math.ceil(graceMs / 100));
  signalSpawnedApp(childProcess, "SIGTERM", detached);
  for (let waits = 0; isAlive(pid) && waits < maxWaits; waits += 1) {
    await delay(100);
  }
  if (isAlive(pid)) signalSpawnedApp(childProcess, "SIGKILL", detached);
  for (let waits = 0; isAlive(pid) && waits < maxWaits; waits += 1) {
    await delay(100);
  }
  childProcess.unref();
  console.log(`${logPrefix} terminated smoke app: pid=${pid}`);
  return !isAlive(pid);
}

// ── 10-15 audit4-residuals R20:自起 PID 精收 + 三态 prekill 守卫的可测核 ──
// 背景(复核账 L4):杀进程一律按自起 PID 精确收,禁 pkill 名字盲杀/-9 全杀;
// prekill(杀运行前既存实例)无自起 pid 可言,统一对齐 f5166c75 三态守卫:
// 默认=pgrep 探测实例在即中止 / MYSTUDIO_SMOKE_SKIP_PREKILL=1 跳过不杀 /
// MYSTUDIO_SMOKE_PREKILL_FORCE=1 旧盲杀语义显式口(SKIP 优先于 FORCE)。
// 本节全部依赖注入(runner/isAlive/delay),测试零真实进程零真实等待。

/** pgrep stdout(每行一 pid)→ 正整数 pid 数组;空/脏行/非正整数剔除。 */
export function parsePgrepPids(stdout) {
  return String(stdout ?? "")
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

/** 现存在 pids − launch 前快照 pids = 自起实例差集(顺序保持,before 集合化)。 */
export function diffSelfStartedPids(beforePids, afterPids) {
  const before = new Set(beforePids ?? []);
  return (afterPids ?? []).filter((pid) => !before.has(pid));
}

/** 三态决策(纯):skip > force > guard。与 smoke-desktop f5166c75 定序逐字一致。 */
export function resolvePrekillMode({ skipPrekill = false, prekillForce = false } = {}) {
  if (skipPrekill) return "skip";
  if (prekillForce) return "force";
  return "guard";
}

/** pgrep 探测实例 pids(默认真跑 pgrep;测试注入 run)。零命中/无 stdout=空数组。
 * 1122 根修(与 build-mac 链首守卫同病同修):旧默认 `pgrep -f "漫影工作室.app"`
 * 宽匹配误报面巨大——任何命令行/env 含该串的进程都算(他链会话 zsh 的
 * MYSTUDIO_COMFYUI_HOME 路径、装机链自身的检查文本),App 已退仍假红×5 连败。
 * 改按可执行名精确匹配(-x,进程名=漫影工作室,无 .app 后缀):只认真身;
 * Electron Helper 进程名不同,不受影响。pattern 参数保留给测试注入旧形态。 */
export function probeRunningInstances({ pattern = "漫影工作室", run } = {}) {
  const exec = run ?? defaultProcessExec;
  const probe = exec("pgrep", ["-x", pattern]);
  // 1217:pgrep 自身故障(ENOENT/超时/其它退出码)同样不许当「没有实例」——
  // 否则 prekill guard 会在探测失灵时静默放行,装/冒烟与在驾实例互踩。
  if (!probe || probe.error || (probe.status !== 0 && probe.status !== 1)) {
    const detail = probe?.error?.code ?? probe?.error?.message
      ?? (probe ? `status ${String(probe.status)}` : "no result");
    throw new Error(`pgrep probe failed (${detail}); cannot verify running instances`);
  }
  const pids = parsePgrepPids(probe.stdout);
  if (probe.status === 0 && pids.length === 0) {
    // -x 精确名命中时 pgrep 必给 pid;status 0 却解析不出=回包异常,同样 fail closed。
    throw new Error("pgrep exited 0 without parsable pids; cannot verify running instances");
  }
  return pids;
}

/**
 * 自起实例精收:对给定 pids 逐一 SIGTERM → 宽限轮询(迭代有界,墙钟无关)→
 * 幸存者补 SIGKILL。去重并滤除 pid≤1(永不碰 init/自己)。返回实际下刀的 pids。
 */
export async function terminatePidsPrecisely(
  pids,
  {
    run = (cmd, args) =>
      spawnSync(cmd, args, { stdio: "ignore", timeout: PROCESS_PROBE_TIMEOUT_MS }),
    isAlive = isProcessRunning,
    delay = (ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms)),
    graceMs = 2_500,
    logPrefix = "[smoke]",
  } = {},
) {
  const targets = [...new Set(pids ?? [])].filter(
    (pid) => Number.isInteger(pid) && pid > 1,
  );
  if (!targets.length) return [];
  for (const pid of targets) {
    try {
      run("kill", ["-TERM", String(pid)]);
    } catch {
      /* 可选:pid 已退 */
    }
  }
  let survivors = targets.filter((pid) => isAlive(pid));
  const maxWaits = Math.max(1, Math.ceil(graceMs / 100));
  for (let i = 0; i < maxWaits && survivors.length > 0; i += 1) {
    await delay(100);
    survivors = survivors.filter((pid) => isAlive(pid));
  }
  for (const pid of survivors) {
    try {
      run("kill", ["-KILL", String(pid)]);
    } catch {
      /* 可选:竞态已退 */
    }
  }
  console.log(
    `${logPrefix} precisely terminated self-started instance pids: ${targets.join(", ")}` +
      (survivors.length ? ` (SIGKILL after grace: ${survivors.join(", ")})` : ""),
  );
  return targets;
}

// ── 1129 AC11 403 根修:冒烟侧 image-gen sidecar 固定口(17595)卫生 ──
// 定谳(trellis 11-28 p3-readings §6.2):真项目冒烟(后台模式)应用阶段
// webview/renderer 对 POST /comfy/bridge/reference 吃 403 ×2356——进门闸=
// server.py _authorized() 拒绝。根因链:①真项目克隆 userData 不含
// python/profiles/image-gen/config.json → 冒烟 App 实例令牌恒为临时新生;
// ②App 控制器 setup()/startServer() 开头对 17595 的 /health 无鉴权直通即
// 收编当 running(image-gen-runtime-controller.ts fetchHealth 路径)——凡跑前
// 口上立着旧 sidecar(前跑 App 被 SIGKILL 遗孤/装机 App 残留/手工终端起服),
// 冒烟令牌必 ≠ 旧令牌 → 一切鉴权路由恒 403,步骤工作流等待条件永不满足至
// 185s 总超时(分镜保鲜 5s tick 重试放大成风暴)。冒烟侧修法=镜像 App 自带
// reclaimOrphanSidecarPort 语义(image-gen-runtime-controller.ts):只精收
// 命令行含 image_gen.main 的监听者,不盲杀;非 image_gen 进程占口=上报中止
// 留人处置。进程触碰(run/isAlive/delay)全部依赖注入,零真实进程可测。

/** 生图 sidecar 固定口(App 侧 LOCAL_IMAGE_PORT 同值;仅冒烟侧用)。 */
export const IMAGE_GEN_SIDECAR_PORT = 17595;

/** lsof -nP -iTCP:<port> -sTCP:LISTEN stdout → 监听 pid 数组(去重保序)。
 * 表头行(COMMAND PID …)第二列非数字自然剔除;脏行/非正整数剔除。 */
export function parseLsofListenPids(stdout) {
  const seen = new Set();
  for (const line of String(stdout ?? "").split("\n")) {
    const pid = Number((line.trim().split(/\s+/) || [])[1]);
    if (Number.isInteger(pid) && pid > 0 && !seen.has(pid)) seen.add(pid);
  }
  return [...seen];
}

/** lsof 结果可用性闸:0=有监听、1=无监听,两者都是有效答案;error(ENOENT/超时)
 * 或其它退出码(含超时的 status null+signal)=无法确认口上状态,抛错交调用方
 * strict 收尾 fail closed。绝不许把「查不到」当「口上干净」。 */
function assertLsofProbeUsable(probe, port) {
  if (probe?.error) {
    const detail = probe.error?.code ?? probe.error?.message ?? String(probe.error);
    throw new Error(`lsof probe for :${port} failed (${detail}); cannot verify port holders`);
  }
  const status = probe?.status;
  if (status === 0 || status === 1) return;
  const signalSuffix = probe?.signal ? `, signal ${probe.signal}` : "";
  throw new Error(
    `lsof probe for :${port} exited with status ${String(status)}${signalSuffix}; cannot verify port holders`,
  );
}

/** 17595 占口者分类(注入 run;默认真跑 lsof+ps)。
 * sidecarPids=命令行含 image_gen.main 的占口者(sidecar 本尊,可精收);
 * foreignPids=非 image_gen 或命令行读不到的占口者(不明进程,禁杀);
 * lsof 与 ps 之间自行退出者(ps status 1)归入哪边都不算(race 无害)。
 * lsof 故障(status∉{0,1} 或 error)整段抛错;ps 非 0/1 或 error=身份无法确认,
 * 归入 foreignPids;ps status 0 但命令行为空同样归 foreignPids(宁可上报待人工
 * 确认,绝不下刀)。 */
export function classifyImageGenPortHolders({
  port = IMAGE_GEN_SIDECAR_PORT,
  run,
} = {}) {
  const exec = run ?? defaultProcessExec;
  const probe = exec("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"]);
  assertLsofProbeUsable(probe, port);
  const pids = parseLsofListenPids(probe?.stdout);
  const sidecarPids = [];
  const foreignPids = [];
  for (const pid of pids) {
    let ps;
    try {
      ps = exec("ps", ["-p", String(pid), "-o", "command="]);
    } catch {
      // spawn 本身失败(ENOENT/EINVAL…):身份无法确认,绝不当 sidecar 下刀
      foreignPids.push(pid);
      continue;
    }
    if (ps?.status === 1) continue; // lsof 与 ps 之间进程自行退出——无需处理
    if (ps?.error || ps?.status !== 0) {
      // 超时/信号/非 0 非 1:命令行不可信,按不明进程上报(调用方 strict 会 fail closed)
      foreignPids.push(pid);
      continue;
    }
    const command = String(ps?.stdout || "");
    if (command.includes("image_gen.main")) sidecarPids.push(pid);
    else foreignPids.push(pid); // 含 ps status 0 但命令行为空:身份无法确认,按 foreign 上报,绝不当已退出
  }
  return { sidecarPids, foreignPids };
}

/** 绑一下 127.0.0.1:<port>,看口上是否真的没人。lsof 对 root/他用户监听者可能
 * 报空(status 1);用 bind 兜底:绑不上(EADDRINUSE 等)=口上有 lsof 看不见的
 * 占口者,查不到≠干净,抛错交调用方 strict fail closed。 */
export function probePortBindable(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", (error) => resolve({ ok: false, code: error?.code ?? "error" }));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.close(() => resolve({ ok: true }));
    });
  });
}

async function assertPortNotInvisibleHeld(probeBind, port) {
  const result = await probeBind(port);
  if (result?.ok) return;
  const detail = result?.code ?? "unknown";
  throw new Error(
    `port :${port} is not bindable (${detail}) while lsof reported no listener; cannot verify holders`,
  );
}

/** 精收 17595 上的孤儿 image_gen sidecar(CONT 唤醒→TERM→宽限→KILL,
 * 镜像 App reclaimOrphanSidecarPort 语义;复用 terminatePidsPrecisely)。
 * 返回 {terminated, survivors, foreignPids}:survivors=收刀后仍占口的
 * sidecar(顽固孤儿);foreignPids=非 image_gen 或身份不明的占口者(原样上报,
 * 不动刀)。lsof 报无监听时再用 bind 兜底(见 probePortBindable),看不见的
 * 占口者同样抛错 fail closed。 */
export async function reclaimOrphanImageGenSidecarPort({
  port = IMAGE_GEN_SIDECAR_PORT,
  run,
  isAlive,
  delay,
  logPrefix = "[smoke]",
  probeBind,
} = {}) {
  const exec = run ?? defaultProcessExec;
  const bindProbe = probeBind ?? probePortBindable;
  const before = classifyImageGenPortHolders({ port, run: exec });
  if (before.sidecarPids.length === 0) {
    if (before.foreignPids.length > 0) {
      return { terminated: [], survivors: [], foreignPids: before.foreignPids };
    }
    await assertPortNotInvisibleHeld(bindProbe, port);
    return { terminated: [], survivors: [], foreignPids: [] };
  }
  // SIGSTOP 冻结的孤儿收不到 SIGTERM——先 CONT 唤醒(App 同款)
  for (const pid of before.sidecarPids) {
    try {
      exec("kill", ["-CONT", String(pid)]);
    } catch {
      /* 可选:竞态已退 */
    }
  }
  const terminateOptions = { run: exec, logPrefix };
  if (isAlive) terminateOptions.isAlive = isAlive;
  if (delay) terminateOptions.delay = delay;
  await terminatePidsPrecisely(before.sidecarPids, terminateOptions);
  const after = classifyImageGenPortHolders({ port, run: exec });
  if (after.sidecarPids.length === 0 && after.foreignPids.length === 0) {
    await assertPortNotInvisibleHeld(bindProbe, port);
  }
  return {
    terminated: before.sidecarPids,
    survivors: after.sidecarPids,
    foreignPids: after.foreignPids,
  };
}
