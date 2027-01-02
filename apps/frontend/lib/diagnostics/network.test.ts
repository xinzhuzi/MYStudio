import { describe, expect, it, vi } from "vitest";
import { observedFetch } from "./network";

describe("observedFetch", () => {
  it("logs start and completion with sanitized network metadata", async () => {
    const logEvent = vi.fn();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const response = await observedFetch(
      "https://relay.example.com/v1/chat/completions?api_key=secret",
      {
        method: "POST",
        headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt", prompt: "长提示词".repeat(80) }),
      },
      {
        operationId: "op-1",
        endpointFamily: "chat-completions",
        providerId: "relay",
        providerName: "Relay",
        model: "gpt",
        fetcher,
        logEvent,
      },
    );

    expect(response.status).toBe(200);
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({
      level: "debug",
      category: "network",
      operationId: "op-1",
      message: "HTTP request started",
    }));
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({
      level: "info",
      category: "network",
      operationId: "op-1",
      message: "HTTP request completed",
      context: expect.objectContaining({
        baseUrlHost: "relay.example.com",
        pathTemplate: "/v1/chat/completions",
        status: 200,
        endpointFamily: "chat-completions",
      }),
    }));
    expect(JSON.stringify(logEvent.mock.calls)).not.toContain("secret");
  });

  it("summarizes JSON request bodies without storing full prompts", async () => {
    const logEvent = vi.fn();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: [{ url: "https://cdn.example.com/a.png" }] }), { status: 200 }));
    const prompt = "生成一个白底红色圆形，测试图片接口。".repeat(20);

    await observedFetch(
      "https://relay.example.com/v1/images/generations",
      {
        method: "POST",
        headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "gpt-image-2",
          prompt,
          n: 1,
          stream: false,
          aspect_ratio: "1:1",
          resolution: "1K",
          image_urls: ["data:image/png;base64," + "A".repeat(800)],
        }),
      },
      {
        operationId: "op-body",
        endpointFamily: "images-generations",
        templateName: "provider-extension",
        fetcher,
        logEvent,
      },
    );

    const startCall = logEvent.mock.calls.find(([entry]) => entry.message === "HTTP request started");
    expect(startCall?.[0].context).toMatchObject({
      bodyKeys: expect.arrayContaining(["model", "prompt", "aspect_ratio", "resolution", "image_urls"]),
      requestModel: "gpt-image-2",
      templateName: "provider-extension",
      aspectRatio: "1:1",
      resolution: "1K",
      referenceImageCount: 1,
      prompt: expect.objectContaining({
        promptLength: prompt.length,
        promptHash: expect.any(String),
        truncated: true,
      }),
    });
    expect(JSON.stringify(logEvent.mock.calls)).not.toContain(prompt);
    expect(JSON.stringify(logEvent.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(logEvent.mock.calls)).not.toContain("A".repeat(200));
  });

  it("logs HTTP errors with a bounded response summary", async () => {
    const logEvent = vi.fn();
    const fetcher = vi.fn(async () => new Response("bad key ".repeat(300), {
      status: 401,
      statusText: "Unauthorized",
    }));

    await observedFetch("https://relay.example.com/v1/images/generations", {}, {
      operationId: "op-2",
      endpointFamily: "images-generations",
      fetcher,
      logEvent,
    });

    const errorCall = logEvent.mock.calls.find(([entry]) => entry.message === "HTTP request failed");
    expect(errorCall?.[0]).toMatchObject({
      level: "error",
      category: "network",
      operationId: "op-2",
      context: expect.objectContaining({
        status: 401,
        statusText: "Unauthorized",
        responseSummary: expect.any(String),
      }),
    });
    expect(errorCall?.[0].context.responseSummary.length).toBeLessThanOrEqual(1024);
  });

  it("logs thrown network errors with elapsed time", async () => {
    const logEvent = vi.fn();
    const fetcher = vi.fn(async () => {
      throw new DOMException("The operation was aborted", "AbortError");
    });

    await expect(observedFetch("https://relay.example.com/v1/chat/completions", {}, {
      operationId: "op-3",
      endpointFamily: "chat-completions",
      timeoutMs: 15_000,
      fetcher,
      logEvent,
    })).rejects.toThrow("The operation was aborted");

    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({
      level: "error",
      category: "network",
      operationId: "op-3",
      message: "HTTP request errored",
      context: expect.objectContaining({
        timeoutMs: 15_000,
        errorName: "AbortError",
      }),
    }));
  });

  it("routes image requests through the Electron main-process proxy when available", async () => {
    const logEvent = vi.fn();
    const directFetch = vi.fn();
    const imageRequest = vi.fn(async (_payload: any) => ({
      ok: true,
      status: 200,
      statusText: "OK",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: [{ b64_json: "aGVsbG8=" }] }),
    }));
    vi.stubGlobal("fetch", directFetch);
    vi.stubGlobal("window", { electronAPI: { imageRequest } });

    const response = await observedFetch(
      "https://relay.example.com/v1/images/generations",
      {
        method: "POST",
        headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-image-2", prompt: "old laborer", size: "1024x1024" }),
      },
      {
        operationId: "op-image",
        endpointFamily: "images-generations",
        providerId: "relay",
        providerName: "Relay",
        model: "gpt-image-2",
        timeoutMs: 180_000,
        templateName: "openai-size",
        logEvent,
      },
    );

    expect(response.status).toBe(200);
    expect(directFetch).not.toHaveBeenCalled();
    expect(imageRequest).toHaveBeenCalledWith(expect.objectContaining({
      url: "https://relay.example.com/v1/images/generations",
      method: "POST",
      operationId: "op-image",
      endpointFamily: "images-generations",
      model: "gpt-image-2",
      timeoutMs: 180_000,
      templateName: "openai-size",
    }));
    const payload = imageRequest.mock.calls[0]?.[0];
    expect(payload).toBeDefined();
    expect(JSON.parse(payload!.body)).toMatchObject({
      model: "gpt-image-2",
      size: "1024x1024",
    });
  });

  /**
   * 防回归(09-02 停止失效根修):本地生图走 imageRequest IPC,此前代理层把
   * init.signal 整体丢弃——用户点「停止」后请求挂到主进程完成(界面卡生成中)。
   * 契约=信号 abort 瞬间以 AbortError 出队;IPC 未取消也不产生未处理拒绝。
   */
  it("image proxy aborts immediately when the caller's signal fires (stop button)", async () => {
    const logEvent = vi.fn();
    let releaseIpc: (value: unknown) => void = () => {};
    const imageRequest = vi.fn(
      (_payload: unknown) => new Promise((resolve) => { releaseIpc = resolve as (value: unknown) => void; }),
    );
    // 取消通知(服务端真取消):本地 sidecar 域才会发
    const cancelFetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", cancelFetch);
    vi.stubGlobal("window", { electronAPI: { imageRequest } });

    const controller = new AbortController();
    const pending = observedFetch(
      "http://127.0.0.1:17595/v1/images/generations",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
        body: JSON.stringify({ model: "krea2-turbo", prompt: "x" }),
        signal: controller.signal,
      },
      {
        operationId: "op-stop",
        endpointFamily: "images-generations",
        providerId: "local",
        providerName: "本地",
        model: "krea2-turbo",
        timeoutMs: 900_000,
        logEvent,
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    // 停止即对 sidecar 顺发 /v1/images/cancel(在途推理中止,生成锁立即释放)
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cancelFetch).toHaveBeenCalledWith(
      "http://127.0.0.1:17595/v1/images/cancel",
      expect.objectContaining({ method: "POST" }),
    );
    // IPC 侧迟到完成不炸未处理拒绝
    releaseIpc({ ok: true, status: 200, statusText: "OK", headers: {}, body: "{}" });
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  it("cloud image abort does NOT fire local cancel", async () => {
    const imageRequest = vi.fn(
      () => new Promise(() => {}),
    );
    const cancelFetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", cancelFetch);
    vi.stubGlobal("window", { electronAPI: { imageRequest } });
    const controller = new AbortController();
    const pending = observedFetch(
      "https://relay.example.com/v1/images/generations",
      { method: "POST", body: "{}", signal: controller.signal },
      {
        operationId: "op-stop3",
        endpointFamily: "images-generations",
        providerId: "relay",
        providerName: "Relay",
        model: "gpt-image-2",
        timeoutMs: 180_000,
        logEvent: vi.fn(),
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cancelFetch).not.toHaveBeenCalled();
  });

  it("image proxy rejects immediately when the signal is already aborted", async () => {
    const imageRequest = vi.fn(async () => ({ ok: true, status: 200, statusText: "OK", headers: {}, body: "{}" }));
    vi.stubGlobal("fetch", vi.fn());
    vi.stubGlobal("window", { electronAPI: { imageRequest } });
    const controller = new AbortController();
    controller.abort();
    await expect(
      observedFetch(
        "http://127.0.0.1:17595/v1/images/generations",
        { method: "POST", signal: controller.signal },
        {
          operationId: "op-stop2",
          endpointFamily: "images-generations",
          providerId: "local",
          providerName: "本地",
          model: "krea2-turbo",
          timeoutMs: 900_000,
          logEvent: vi.fn(),
        },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(imageRequest).not.toHaveBeenCalled();
  });

  it("adds the local-sidecar chime-suppress header only for 127.0.0.1:17595 requests", async () => {
    const logEvent = vi.fn();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response("{}", { status: 200 }));

    await observedFetch(
      "http://127.0.0.1:17595/v1/images/generations",
      { method: "POST", headers: { Authorization: "Bearer local" }, body: "{}" },
      { operationId: "op-chime-1", endpointFamily: "images-generations", fetcher, logEvent },
    );
    await observedFetch(
      "https://cloud.example.com/v1/images/generations",
      { method: "POST", headers: { Authorization: "Bearer cloud" }, body: "{}" },
      { operationId: "op-chime-2", endpointFamily: "images-generations", fetcher, logEvent },
    );

    // 1021 API 出图提示音:本地 sidecar 请求带「已响」抑制头(渲染层自响防
    // 双响),云端请求不受影响;原.headers 保留不丢。
    const inits = fetcher.mock.calls.map(([, init]) => init);
    const [localInit, cloudInit] = [inits[0], inits[1]];
    expect(localInit).toBeDefined();
    expect(cloudInit).toBeDefined();
    expect(new Headers(localInit!.headers).get("X-Manying-Chime-Suppress")).toBe("1");
    expect(new Headers(localInit!.headers).get("Authorization")).toBe("Bearer local");
    expect(new Headers(cloudInit!.headers).get("X-Manying-Chime-Suppress")).toBeNull();
  });

  it("quietFailures suppresses routine network entries for health probes on success and failure", async () => {
    const okLog = vi.fn();
    const okFetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    const ok = await observedFetch("http://127.0.0.1:17593/health", { method: "GET" }, {
      operationId: "op-health-ok", endpointFamily: "tts-runtime", fetcher: okFetcher, logEvent: okLog, quietFailures: true,
    });
    expect(ok.status).toBe(200);
    expect(okLog).not.toHaveBeenCalled();

    const failLog = vi.fn();
    const failFetcher = vi.fn(async () => { throw new TypeError("fetch failed"); });
    await expect(observedFetch("http://127.0.0.1:17593/health", { method: "GET" }, {
      operationId: "op-health-fail", endpointFamily: "tts-runtime", fetcher: failFetcher, logEvent: failLog, quietFailures: true,
    })).rejects.toThrow("fetch failed");
    expect(failLog).not.toHaveBeenCalled();

    const nonOkLog = vi.fn();
    const nonOkFetcher = vi.fn(async () => new Response("unavailable", { status: 503 }));
    const nonOk = await observedFetch("http://127.0.0.1:17593/health", { method: "GET" }, {
      operationId: "op-health-503", endpointFamily: "tts-runtime", fetcher: nonOkFetcher, logEvent: nonOkLog, quietFailures: true,
    });
    expect(nonOk.status).toBe(503);
    expect(nonOkLog).not.toHaveBeenCalled();
  });
});
