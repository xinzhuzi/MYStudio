import { RemotionRenderWorker } from "./remotion-render-worker";
import {
  validateRemotionRenderWorkerCommand,
  validateRemotionRenderWorkerEvent,
  type RemotionRenderWorkerCommand,
  type RemotionRenderWorkerEvent,
} from "./remotion-render-worker-protocol";
import { installUncaughtExceptionGuard } from "../../../../runtime/uncaught-exception-guard";

// utility 子进程有独立运行时,主进程的 uncaughtException 守卫罩不到这里;
// undici setTypeOfService EINVAL(上游 undici#5544)必须各自过滤。
installUncaughtExceptionGuard({
  writeLog: (entry) => {
    console.warn(`[remotion-render-worker] ${entry.level}: ${entry.message}`);
  },
});

const parentPort = process.parentPort;
if (!parentPort) {
  throw new Error("Remotion render worker 必须运行在 Electron utility process");
}

let activeRequestId: string | null = null;
let renderPromise: Promise<void> | null = null;

const emit = (event: RemotionRenderWorkerEvent): void => {
  const validated = validateRemotionRenderWorkerEvent(event);
  if (!validated.success) {
    throw new Error(validated.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
  }
  parentPort.postMessage(validated.value);
};

// 终态事件刚交给 IPC,此刻自行退出会把还在路上的消息一起带走——主进程只等到 exit(code=0)、
// 拿不到结果(1226 夜实录:镜 8 渲成却报「render utility process 退出(code=0)」)。
// 发完就留在这里,由主进程收到终态事件后结束本进程;兜底定时器只防没人来收时一直挂着。
const EXIT_FALLBACK_MS = 5_000;

const worker = new RemotionRenderWorker({
  emitProgress: (progress) => {
    if (!activeRequestId) return;
    emit({ kind: "progress", requestId: activeRequestId, progress });
  },
});

parentPort.on("message", (messageEvent) => {
  const validated = validateRemotionRenderWorkerCommand(messageEvent.data);
  if (!validated.success) {
    emit({
      kind: "error",
      requestId: extractRequestId(messageEvent.data),
      message: validated.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "),
    });
    process.exitCode = 1;
    return;
  }
  void handleCommand(validated.value);
});

async function handleCommand(command: RemotionRenderWorkerCommand): Promise<void> {
  if (command.action === "cancel") {
    if (activeRequestId === null || renderPromise === null) {
      emit({ kind: "error", requestId: command.requestId, message: `未找到运行中的 Remotion 任务: ${command.jobId}` });
      return;
    }
    worker.cancel(command.jobId);
    return;
  }
  if (renderPromise) {
    emit({ kind: "error", requestId: command.requestId, message: "Remotion utility process 只允许一个渲染任务" });
    return;
  }
  activeRequestId = command.requestId;
  renderPromise = worker.render(command.input)
    .then((result) => emit({ kind: "result", requestId: command.requestId, result }))
    .catch((error: unknown) => emit({
      kind: "error",
      requestId: command.requestId,
      message: error instanceof Error ? error.message : String(error),
    }))
    .finally(() => {
      activeRequestId = null;
      renderPromise = null;
      setTimeout(() => process.exit(0), EXIT_FALLBACK_MS);
    });
}

function extractRequestId(value: unknown): string {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const requestId = (value as { requestId?: unknown }).requestId;
    if (typeof requestId === "string" && requestId.trim()) return requestId.trim();
  }
  return "invalid-request";
}
