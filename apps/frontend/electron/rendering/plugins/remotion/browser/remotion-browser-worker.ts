import { createRemotionBrowserWorkerDependencies } from "./remotion-browser-worker-dependencies";
import { createRemotionBrowserWorkerService } from "./remotion-browser-worker-service";
import { installUncaughtExceptionGuard } from "../../../../runtime/uncaught-exception-guard";

// utility 子进程有独立运行时,主进程的 uncaughtException 守卫罩不到这里;
// undici setTypeOfService EINVAL(上游 undici#5544)必须各自过滤。
installUncaughtExceptionGuard({
  writeLog: (entry) => {
    console.warn(`[remotion-browser-worker] ${entry.level}: ${entry.message}`);
  },
});

// Handle exactly one request per fresh utility process. The no-download status
// sentinel rejects Remotion's module-global ensureBrowser chain, so reusing the
// same process could poison the following status/download request.
const parentPort = process.parentPort;
if (!parentPort) {
  throw new Error("Remotion browser worker 必须运行在 Electron utility process");
}

const service = createRemotionBrowserWorkerService({
  ...createRemotionBrowserWorkerDependencies({ runtimeDir: process.cwd() }),
  downloadTimeoutMs: readDownloadTimeoutMs(),
});

function readDownloadTimeoutMs(): number | undefined {
  const raw = process.env.MYSTUDIO_REMOTION_BROWSER_DOWNLOAD_TIMEOUT_MS;
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("MYSTUDIO_REMOTION_BROWSER_DOWNLOAD_TIMEOUT_MS 必须是正数");
  }
  return value;
}

// 终态事件刚交给 IPC,此刻自行退出会把还在路上的消息一起带走——主进程只等到 exit(code=0)、
// 拿不到结果(1226 实录:浏览器已装时点「更新」立刻返回,结果丢失)。
// 发完就留在这里,由 supervisor 收到终态事件后结束本进程;兜底定时器只防没人来收时一直挂着。
const EXIT_FALLBACK_MS = 5_000;

const holdUntilTerminated = (exitCode: number): void => {
  setTimeout(() => process.exit(exitCode), EXIT_FALLBACK_MS);
};

parentPort.once("message", (messageEvent) => {
  void service.handle(messageEvent.data, (event) => {
    parentPort.postMessage(event);
  }).then((terminal) => {
    holdUntilTerminated(terminal.kind === "error" ? 1 : 0);
  }).catch((error: unknown) => {
    parentPort.postMessage({
      kind: "error",
      requestId: "invalid-request",
      message: error instanceof Error ? error.message : String(error),
    });
    holdUntilTerminated(1);
  });
});
