import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, utilityProcess } from "electron";

export async function runRenderWorkerEntrySmoke({
  workerPath = process.env.MYSTUDIO_REMOTION_WORKER_SMOKE_PATH
    || path.resolve(process.cwd(), "out/main/remotion-render-worker.cjs"),
} = {}) {
  if (!path.isAbsolute(workerPath) || !fs.existsSync(workerPath)) {
    throw new Error(`Remotion render worker 构建产物不存在: ${workerPath}`);
  }
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-remotion-entry-smoke-"));
  let child;
  let exited = false;
  try {
    await app.whenReady();
    await new Promise((resolve, reject) => {
      let completed = false;
      const timer = setTimeout(() => {
        if (completed) return;
        completed = true;
        reject(new Error("Remotion render worker entry smoke 超时"));
      }, 10_000);
      child = utilityProcess.fork(workerPath, [], {
        cwd: runtimeDir,
        serviceName: "MYStudio Remotion Render Entry Smoke",
      });
      child.on("message", (message) => {
        if (completed) return;
        // 计划校验不过时 worker 先发一条 failed 进度,再发失败结果;这里只认终态那一条。
        if (message?.kind === "progress") return;
        // 合法形状的渲染命令、计划校验不过:走的是真渲染那条路(回一条失败结果),
        // 终态事件发出后的退出行为只有这条路才看得出。
        if (message?.kind !== "result"
          || message.requestId !== "entry-smoke"
          || message.result?.success !== false
          || message.result?.jobId !== "entry-smoke"
          || typeof message.result?.error !== "string"
          || !message.result.error) {
          completed = true;
          clearTimeout(timer);
          reject(new Error(`Remotion render worker 返回异常事件: ${JSON.stringify(message)}`));
          return;
        }
        completed = true;
        clearTimeout(timer);
        resolve();
      });
      child.on("exit", (code) => {
        exited = true;
        if (completed) return;
        completed = true;
        clearTimeout(timer);
        reject(new Error(`Remotion render worker 在响应前退出(code=${code})`));
      });
      child.postMessage({
        schemaVersion: 1,
        requestId: "entry-smoke",
        action: "render",
        input: {
          plan: { jobId: "entry-smoke" },
          bundlePath: path.join(runtimeDir, "missing-bundle"),
          outputPath: path.join(runtimeDir, "out.mp4"),
          browserExecutable: path.join(runtimeDir, "missing-headless-shell"),
          remotionVersion: "0.0.0-smoke",
          mediaUrlByClipId: {},
        },
      });
    });
    // 终态事件发出后 worker 不能自行退出(发完即退会丢结果),要等主进程来结束;等一秒确认它还活着。
    await new Promise((resolve) => setTimeout(resolve, 1000));
    if (exited) throw new Error("Remotion render worker 发完终态事件后自行退出了(应等主进程结束它)");
    console.log(`Remotion render worker entry smoke 通过: ${workerPath}`);
  } finally {
    child?.kill();
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    app.quit();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runRenderWorkerEntrySmoke().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
