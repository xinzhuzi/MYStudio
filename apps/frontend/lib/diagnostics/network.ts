import type { DiagnosticsLogEntryInput } from "@/types/diagnostics";
import type { ImageRequestPayload, ImageRequestResult } from "@/types/api-image-request";
import { createOperationId, logEvent as defaultLogEvent } from "./logger";
import { summarizeResponseBody } from "./sanitize";

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type LogEventLike = (entry: DiagnosticsLogEntryInput) => void | Promise<void>;

export interface ObservedFetchMeta {
  operationId?: string;
  requestId?: string;
  endpointFamily: string;
  providerId?: string;
  providerName?: string;
  model?: string;
  timeoutMs?: number;
  attempt?: number;
  maxRetries?: number;
  retryBackoffMs?: number;
  templateName?: string;
  keyRotated?: boolean;
  taskId?: string;
  pollAttempt?: number;
  pollStatus?: string;
  fetcher?: FetchLike;
  logEvent?: LogEventLike;
  /** 探活/静默请求(如本机 TTS /health):不落常规网络诊断条目,成功失败都不记。 */
  quietFailures?: boolean;
}

function getInputUrl(input: RequestInfo | URL) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function hashText(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function summarizePrompt(value: string) {
  return {
    promptLength: value.length,
    promptHash: hashText(value),
    promptPreview: value.slice(0, 120),
    truncated: value.length > 120,
  };
}

function summarizeStringParts(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(summarizeStringParts).filter(Boolean).join("\n");
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  return [
    summarizeStringParts(record.text),
    summarizeStringParts(record.content),
    summarizeStringParts(record.prompt),
  ].filter(Boolean).join("\n");
}

function summarizeRequestBody(body: BodyInit | null | undefined) {
  if (typeof body !== "string" || !body.trim().startsWith("{")) return {};
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};

    const summary: Record<string, unknown> = {
      bodyKeys: Object.keys(parsed).sort(),
    };
    if (typeof parsed.model === "string") summary.requestModel = parsed.model;
    if (typeof parsed.stream === "boolean") summary.stream = parsed.stream;
    if (typeof parsed.n === "number") summary.n = parsed.n;
    if (typeof parsed.size === "string") summary.size = parsed.size;
    if (typeof parsed.aspect_ratio === "string") summary.aspectRatio = parsed.aspect_ratio;
    if (typeof parsed.resolution === "string") summary.resolution = parsed.resolution;
    if (typeof parsed.response_format === "string") summary.responseFormat = parsed.response_format;

    if (typeof parsed.prompt === "string") {
      summary.prompt = summarizePrompt(parsed.prompt);
    } else if (Array.isArray(parsed.messages)) {
      const messageText = summarizeStringParts(parsed.messages);
      summary.messageCount = parsed.messages.length;
      if (messageText) summary.prompt = summarizePrompt(messageText);
    }

    if (Array.isArray(parsed.image_urls)) summary.referenceImageCount = parsed.image_urls.length;
    if (Array.isArray(parsed.referenceImages)) summary.referenceImageCount = parsed.referenceImages.length;
    if (Array.isArray(parsed.input_image)) summary.referenceImageCount = parsed.input_image.length;

    return summary;
  } catch {
    return { bodyParseable: false };
  }
}

function getNetworkContext(input: RequestInfo | URL, init: RequestInit | undefined, meta: ObservedFetchMeta) {
  const rawUrl = getInputUrl(input);
  let baseUrlHost = "unknown";
  let pathTemplate = rawUrl;
  try {
    const parsed = new URL(rawUrl);
    baseUrlHost = parsed.host;
    pathTemplate = parsed.pathname;
  } catch {
    // keep raw fallback
  }
  return {
    endpointFamily: meta.endpointFamily,
    providerId: meta.providerId,
    providerName: meta.providerName,
    model: meta.model,
    method: init?.method ?? (typeof input !== "string" && !(input instanceof URL) ? input.method : "GET"),
    baseUrlHost,
    pathTemplate,
    timeoutMs: meta.timeoutMs,
    attempt: meta.attempt,
    maxRetries: meta.maxRetries,
    retryBackoffMs: meta.retryBackoffMs,
    templateName: meta.templateName,
    keyRotated: meta.keyRotated,
    taskId: meta.taskId,
    pollAttempt: meta.pollAttempt,
    pollStatus: meta.pollStatus,
    ...summarizeRequestBody(init?.body),
  };
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isImageEndpoint(meta: ObservedFetchMeta, input: RequestInfo | URL) {
  const family = meta.endpointFamily.toLowerCase();
  if (family.includes("image")) return true;
  const rawUrl = getInputUrl(input).toLowerCase();
  return rawUrl.includes("/images/") || rawUrl.includes("/image/") || rawUrl.includes("/v1/images/generations");
}

/** 可打印 ASCII 之外出现任何码点的头值=非法(HTTP 头恒 ISO-8859-1)。 */
const NON_HEADER_ASCII = /[^\x20-\x7e\t]/;

function sanitizeNonAsciiHeaders(
  init: RequestInit | undefined,
  input: RequestInfo | URL,
  emit: LogEventLike,
  operationId: string,
  requestId: string,
): RequestInit | undefined {
  if (!init?.headers) return init;
  let record: Record<string, string> | undefined;
  if (init.headers instanceof Headers) {
    record = {};
    init.headers.forEach((value, key) => { record![key] = value; });
  } else if (Array.isArray(init.headers)) {
    record = Object.fromEntries(init.headers);
  } else {
    record = { ...init.headers };
  }
  const bad: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== "string" || !NON_HEADER_ASCII.test(value)) continue;
    bad.push(key);
    void emit({
      level: "error",
      category: "network",
      operationId,
      requestId,
      message: "非 ASCII 请求头已剥离(Headers.set 会抛非 ISO-8859-1 的真凶现场)",
      context: {
        url: getInputUrl(input).slice(0, 120),
        headerKey: key,
        headerKeyHasNonAscii: NON_HEADER_ASCII.test(key),
        valueLength: value.length,
        // 脱敏:只报码点指纹(十六进制)+首尾各 2 字符掩码,不落完整值
        codepoints: [...value].filter((ch) => NON_HEADER_ASCII.test(ch)).slice(0, 8).map((ch) => "U+" + ch.codePointAt(0)!.toString(16).toUpperCase()),
        valueHead: value.slice(0, 2),
        valueTail: value.slice(-2),
      },
    });
    delete record[key];
  }
  if (!bad.length) return init;
  return { ...init, headers: record };
}

function getElectronImageRequest() {
  if (typeof window === "undefined") return undefined;
  return window.electronAPI?.imageRequest;
}

function headersToRecord(headers?: HeadersInit): Record<string, string> | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) {
    const record: Record<string, string> = {};
    headers.forEach((value, key) => {
      record[key] = value;
    });
    return record;
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers.map(([key, value]) => [key, value]));
  }
  return { ...headers };
}

async function bodyToString(body: BodyInit | null | undefined): Promise<string | undefined> {
  if (body == null) return undefined;
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof Blob) return body.text();
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  if (ArrayBuffer.isView(body)) {
    return new TextDecoder().decode(body);
  }
  return undefined;
}

function resultToResponse(result: ImageRequestResult) {
  return new Response(result.body, {
    status: result.status,
    statusText: result.statusText,
    headers: result.headers,
  });
}

function createElectronImageProxyFetch(
  meta: ObservedFetchMeta & { operationId: string; requestId: string },
): FetchLike | undefined {
  const imageRequest = getElectronImageRequest();
  if (!imageRequest) return undefined;

  return async (input, init) => {
    const body = await bodyToString(init?.body);
    if (init?.body && body === undefined) {
      return fetch(input, init);
    }

    const payload: ImageRequestPayload = {
      url: getInputUrl(input),
      method: init?.method ?? (typeof input !== "string" && !(input instanceof URL) ? input.method : "GET"),
      headers: headersToRecord(init?.headers),
      body,
      operationId: meta.operationId,
      requestId: meta.requestId,
      endpointFamily: meta.endpointFamily,
      providerId: meta.providerId,
      providerName: meta.providerName,
      model: meta.model,
      timeoutMs: meta.timeoutMs,
      attempt: meta.attempt,
      maxRetries: meta.maxRetries,
      retryBackoffMs: meta.retryBackoffMs,
      templateName: meta.templateName,
      taskId: meta.taskId,
      pollAttempt: meta.pollAttempt,
      pollStatus: meta.pollStatus,
    };

    // 09-02 停止失效根修:此前 init.signal 被整体丢弃——本地生成走 imageRequest
    // IPC,渲染层 abort 后无人响应,请求一直挂到主进程完成(用户点停止无效)。
    // IPC 本身不可中途取消,这里与 abort 信号竞速:停止瞬间以 AbortError 出队
    // (上层 abortedByUser 分支按用户停止回 idle),主进程侧计算自然跑完丢弃。
    const signal = init instanceof Request ? init.signal : init?.signal;
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("用户已停止", "AbortError");
    }
    const pending = imageRequest(payload);
    if (!signal) {
      return resultToResponse(await pending);
    }
    return resultToResponse(
      await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              reject(signal.reason ?? new DOMException("用户已停止", "AbortError"));
              // 本地生图停止=服务端真取消(09-02):对 sidecar 顺发取消,在途推理
              // 逐步中止、生成锁立即释放——否则已开跑的图空转 2-3 分钟,期间
              // 再点生成只能排队。仅本地 sidecar 域生效;fire-and-forget。
              try {
                const target = getInputUrl(input);
                if (target.includes("127.0.0.1:17595")) {
                  void fetch(new URL("/v1/images/cancel", target).toString(), {
                    method: "POST",
                    headers: (init?.headers as Record<string, string> | undefined) ?? {},
                  }).catch(() => {});
                }
              } catch {
                /* 取消通知尽力而为 */
              }
            },
            { once: true },
          );
        }),
      ]),
    );
  };
}

/**
 * 1021 API 出图必响一声:本地 sidecar 请求自动带「已响」抑制头——渲染层
 * 自己会响(generation-chime),sidecar 见此头跳过 afplay 防双响;直连
 * 脚本/引擎侧 JS 不带头,sidecar 出图成功即响。头注入失败不阻断请求。
 */
function withLocalSidecarChimeSuppress(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): RequestInit | undefined {
  try {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes("127.0.0.1:17595")) return init;
    const headers = new Headers(init?.headers);
    headers.set("X-Manying-Chime-Suppress", "1");
    return { ...init, headers };
  } catch {
    return init;
  }
}

export async function observedFetch(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  meta: ObservedFetchMeta,
) {
  const startedAt = performance.now();
  const requestId = meta.requestId ?? createOperationId("req");
  const operationId = meta.operationId ?? createOperationId("op");
  const fetcher = meta.fetcher
    ?? (isImageEndpoint(meta, input) ? createElectronImageProxyFetch({ ...meta, operationId, requestId }) : undefined)
    ?? fetch;
  const emit = meta.logEvent ?? defaultLogEvent;
  const quiet = meta.quietFailures === true;
  const baseContext = getNetworkContext(input, init, meta);
  // 1021 非 ASCII 头哨兵:Headers.set 对非 ISO-8859-1 值直接抛 TypeError 打崩
  // 整条生成链(1020-21 装机实弹 fanren/mikoto/ikun 多轮复现,抛点被 SDK 吞
  // 成 errorReason 无栈)。汇流点先扫头:发现即脱敏落诊断(头键+码点+掩码预览)
  // 并剥掉该头放行——崩溃降级为干净的 401/缺权失败,同时点名真凶。
  const sanitizedInit = withLocalSidecarChimeSuppress(
    input,
    sanitizeNonAsciiHeaders(init, input, emit, operationId, requestId),
  );

  if (!quiet) await emit({
    level: "debug",
    category: "network",
    operationId,
    requestId,
    message: "HTTP request started",
    context: baseContext,
  });

  try {
    const response = await fetcher(input, sanitizedInit);
    const durationMs = Math.round(performance.now() - startedAt);
    const context = {
      ...baseContext,
      status: response.status,
      statusText: response.statusText,
      durationMs,
    };

    if (!response.ok) {
      const responseSummary = await response.clone().text()
        .then((text) => summarizeResponseBody(text, 1024))
        .catch(() => "");
      if (!quiet) await emit({
        level: "error",
        category: "network",
        operationId,
        requestId,
        message: "HTTP request failed",
        durationMs,
        context: {
          ...context,
          responseSummary,
        },
      });
      return response;
    }

    if (!quiet) await emit({
      level: "info",
      category: "network",
      operationId,
      requestId,
      message: "HTTP request completed",
      durationMs,
      context,
    });
    return response;
  } catch (error) {
    const durationMs = Math.round(performance.now() - startedAt);
    if (!quiet) await emit({
      level: "error",
      category: "network",
      operationId,
      requestId,
      message: "HTTP request errored",
      durationMs,
      context: {
        ...baseContext,
        durationMs,
        errorName: error instanceof Error ? error.name : undefined,
        errorMessage: getErrorMessage(error),
      },
      error,
    });
    throw error;
  }
}
