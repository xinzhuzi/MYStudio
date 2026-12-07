import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaBridgeServer } from "./media-bridge-server";

interface FetchResult {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

function request(
  port: number,
  urlPath: string,
  options: { method?: string; range?: string } = {},
): Promise<FetchResult> {
  return new Promise<FetchResult>((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: urlPath, method: options.method ?? "GET" },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers as Record<string, string>,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    if (options.range) {
      req.setHeader("Range", options.range);
    }
    req.on("error", reject);
    req.end();
  });
}

/** 限时等流的 close(到点仍开着=断言红,不挂到用例超时):读句柄泄漏的形态正是「流留在半途、close 不来」。 */
async function waitForClose(
  stream: { once(event: "close", listener: () => void): unknown; off(event: "close", listener: () => void): unknown },
): Promise<"closed" | "open"> {
  return new Promise((resolve) => {
    const onClosed = () => {
      clearTimeout(timer);
      resolve("closed");
    };
    const timer = setTimeout(() => {
      stream.off("close", onClosed);
      resolve("open");
    }, 2000);
    stream.once("close", onClosed);
  });
}

describe("MediaBridgeServer", () => {
  let dir: string;
  let filePath: string;
  const payload = Buffer.from("hello media bridge payload");
  let server: MediaBridgeServer;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-bridge-"));
    filePath = path.join(dir, "clip.png");
    fs.writeFileSync(filePath, payload);
    server = new MediaBridgeServer();
    await server.listen();
  });

  afterEach(async () => {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("serves a full GET with correct headers", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const [{ url }] = server.buildUrls(session, ["a1"]);
    const res = await request(server.port, new URL(url).pathname);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["content-length"]).toBe(String(payload.length));
    expect(res.headers["accept-ranges"]).toBe("bytes");
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(res.body.equals(payload)).toBe(true);
  });

  it("returns 400 when route decoding fails", () => {
    const res = { setHeader: vi.fn(), writeHead: vi.fn().mockReturnThis(), end: vi.fn() };
    const decode = vi.spyOn(globalThis, "decodeURIComponent").mockImplementationOnce(() => {
      throw new URIError("synthetic decoding failure");
    });
    try {
      Reflect.get(server, "handle").call(server, { url: "/session/clip" }, res);
      expect(res.writeHead).toHaveBeenCalledWith(400);
      expect(res.end).toHaveBeenCalledOnce();
    } finally {
      decode.mockRestore();
    }
  });

  it.each([undefined, "bytes=0-4"])("closes only the failed response (range %s) and still serves the next request", async (range) => {
    const session = server.createSession();
    session.register("a1", filePath);
    const requestPath = new URL(server.buildUrls(session, ["a1"])[0].url).pathname;
    const source = new PassThrough();
    source.on("error", () => {}); // Keep the synthetic error inside the test even with the old handler.
    const res = Object.assign(new PassThrough(), {
      setHeader: vi.fn(),
      writeHead: vi.fn(),
    });
    res.on("error", () => {});
    const createStream = vi.spyOn(fs, "createReadStream").mockReturnValueOnce(source as unknown as fs.ReadStream);
    try {
      Reflect.get(server, "handle").call(server, { url: requestPath, headers: { range } }, res);
      const failure = new Promise<void>((resolve) => source.once("error", resolve));
      source.destroy(new Error("synthetic media read failure"));
      await failure;
      expect(res.destroyed).toBe(true);
      expect((await request(server.port, requestPath)).body.equals(payload)).toBe(true);
    } finally {
      createStream.mockRestore();
    }
  });

  it("answers HEAD without a body", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const res = await request(server.port, `/${session.token}/a1`, { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(res.headers["content-length"]).toBe(String(payload.length));
    expect(res.body.length).toBe(0);
  });

  it("serves a single Range as 206", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const res = await request(server.port, `/${session.token}/a1`, { range: "bytes=0-4" });
    expect(res.status).toBe(206);
    expect(res.headers["content-range"]).toBe(`bytes 0-4/${payload.length}`);
    expect(res.body.equals(payload.subarray(0, 5))).toBe(true);
  });

  it("returns 416 for an unsatisfiable range", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const res = await request(server.port, `/${session.token}/a1`, { range: "bytes=999999-" });
    expect(res.status).toBe(416);
    expect(res.headers["content-range"]).toBe(`bytes */${payload.length}`);
  });

  it("rejects methods other than GET/HEAD with 405", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const res = await request(server.port, `/${session.token}/a1`, { method: "DELETE" });
    expect(res.status).toBe(405);
    expect(res.headers["allow"]).toContain("GET");
  });

  it("returns 401 for an unknown token", async () => {
    const res = await request(server.port, `/deadbeef/a1`);
    expect(res.status).toBe(401);
  });

  it("returns 404 for an unknown asset in a valid session", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const res = await request(server.port, `/${session.token}/nope`);
    expect(res.status).toBe(404);
  });

  it("does not resolve traversal segments (route requires exactly token/assetId)", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const res = await request(server.port, `/${session.token}/..%2F..%2Fetc%2Fpasswd`);
    expect(res.status).toBe(404);
  });

  it("returns 401 after a session is revoked", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const token = session.token;
    // Second session keeps the server alive after revoking the first.
    server.createSession();
    await server.revokeSession(session);
    const res = await request(server.port, `/${token}/a1`);
    expect(res.status).toBe(401);
  });

  it("closes the server when the last session is revoked", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const port = server.port;
    await server.revokeSession(session);
    await expect(request(port, `/${session.token}/a1`)).rejects.toThrow();
  });

  it("revokes all sessions on close (app quit)", async () => {
    const s1 = server.createSession();
    const s2 = server.createSession();
    s1.register("a1", filePath);
    s2.register("b1", filePath);
    await server.close();
    expect(s1.isRevoked).toBe(true);
    expect(s2.isRevoked).toBe(true);
  });

  // ── 1203 预看成片「读句柄」:响应中断 / 读流出错两条路径,读流与响应都要拆掉 ───────────
  // 画布 <video> 每次打开发两条 Range、缓冲够后自行中止。旧实现 .pipe(res) 在响应中断时只 unpipe:
  // 读流停在半途的暂停态、fd 不关(每中止一条多留一个读句柄,到进程退出才释放);读流出错时响应也不拆。
  it.each([undefined, "bytes=0-4"])("destroys the read stream when the response aborts (range %s)", async (range) => {
    const session = server.createSession();
    session.register("a1", filePath);
    const requestPath = new URL(server.buildUrls(session, ["a1"])[0].url).pathname;
    const source = new PassThrough();
    const res = Object.assign(new PassThrough(), {
      setHeader: vi.fn(),
      writeHead: vi.fn(),
    });
    const createStream = vi.spyOn(fs, "createReadStream").mockReturnValueOnce(source as unknown as fs.ReadStream);
    try {
      Reflect.get(server, "handle").call(server, { url: requestPath, headers: { range } }, res);
      res.destroy();
      expect(await waitForClose(source)).toBe("closed");
      expect(source.destroyed).toBe(true);
    } finally {
      createStream.mockRestore();
    }
  });

  it.each([undefined, "bytes=0-4"])("destroys the response when the read stream fails (range %s)", async (range) => {
    const session = server.createSession();
    session.register("a1", filePath);
    const requestPath = new URL(server.buildUrls(session, ["a1"])[0].url).pathname;
    const source = new PassThrough();
    const res = Object.assign(new PassThrough(), {
      setHeader: vi.fn(),
      writeHead: vi.fn(),
    });
    source.on("error", () => {}); // Keep the synthetic error inside the test even with the old handler.
    res.on("error", () => {});
    const createStream = vi.spyOn(fs, "createReadStream").mockReturnValueOnce(source as unknown as fs.ReadStream);
    try {
      Reflect.get(server, "handle").call(server, { url: requestPath, headers: { range } }, res);
      source.destroy(new Error("synthetic media read failure"));
      expect(await waitForClose(res)).toBe("closed");
      expect(res.destroyed).toBe(true);
      expect(source.destroyed).toBe(true);
    } finally {
      createStream.mockRestore();
    }
  });

  it.each([undefined, "bytes=0-"])("releases the real read stream when the client disconnects mid-body (range %s)", async (range) => {
    // 真 socket + 真文件:稀疏大文件保证客户端读到首块就断开时服务端还没发完(200 走整文件流,206 走 Range 流)
    fs.truncateSync(filePath, 64 * 1024 * 1024);
    const session = server.createSession();
    session.register("a1", filePath);
    const requestPath = new URL(server.buildUrls(session, ["a1"])[0].url).pathname;
    const realCreateReadStream = fs.createReadStream;
    let opened: fs.ReadStream | undefined;
    const createStream = vi.spyOn(fs, "createReadStream").mockImplementation(((...args: unknown[]) => {
      opened = (realCreateReadStream as (...inner: unknown[]) => fs.ReadStream)(...args);
      return opened;
    }) as unknown as typeof fs.createReadStream);
    try {
      await new Promise<void>((resolve) => {
        const req = http.request(
          { host: "127.0.0.1", port: server.port, path: requestPath, headers: range ? { range } : {} },
          (message) => {
            message.on("error", () => {});
            message.once("data", () => {
              message.destroy();
              resolve();
            });
          },
        );
        req.on("error", () => {});
        req.end();
      });
      expect(opened).toBeDefined();
      expect(await waitForClose(opened!)).toBe("closed");
    } finally {
      createStream.mockRestore();
    }
  });

  it("does not open a read stream for HEAD requests", async () => {
    const session = server.createSession();
    session.register("a1", filePath);
    const createStream = vi.spyOn(fs, "createReadStream");
    try {
      const full = await request(server.port, `/${session.token}/a1`, { method: "HEAD" });
      const part = await request(server.port, `/${session.token}/a1`, { method: "HEAD", range: "bytes=0-4" });
      expect(createStream).not.toHaveBeenCalled();
      expect([full.status, part.status]).toEqual([200, 206]);
      expect(part.headers["content-range"]).toBe(`bytes 0-4/${payload.length}`);
      expect([full.body.length, part.body.length]).toEqual([0, 0]);
    } finally {
      createStream.mockRestore();
    }
  });

  it("streams a multi-chunk file byte-identically on full GET and Range 206", async () => {
    // 3 MiB+123 字节(64 KiB 一块=49 块,末块不满),每 4 KiB 写入自身偏移:截断/错位/错序都比对得出
    const big = Buffer.alloc(3 * 1024 * 1024 + 123);
    for (let offset = 0; offset + 4 <= big.length; offset += 4096) big.writeUInt32BE(offset, offset);
    fs.writeFileSync(filePath, big);
    const session = server.createSession();
    session.register("a1", filePath);
    const full = await request(server.port, `/${session.token}/a1`);
    expect(full.status).toBe(200);
    expect(full.headers["content-length"]).toBe(String(big.length));
    expect(full.body.equals(big)).toBe(true);
    const part = await request(server.port, `/${session.token}/a1`, { range: "bytes=1000000-2999999" });
    expect(part.status).toBe(206);
    expect(part.headers["content-range"]).toBe(`bytes 1000000-2999999/${big.length}`);
    expect(part.body.equals(big.subarray(1000000, 3000000))).toBe(true);
  });

  // 上一条响应还在传时关服,关服 200 毫秒内返回,读流随关闭(1207 R-B):
  // 客户端收到响应头就停读,读流停在半途、连接在途;关服须先断开全部连接、再等关闭回调,
  // 否则要等这条在途响应结束才返回。1500 毫秒安全阀到点销毁客户端请求:次序写反时是
  // 「耗时」断言红(约 1500 毫秒),而不是挂到用例超时。
  it("closes within 200ms while a response is still streaming and closes the read stream with it", async () => {
    fs.truncateSync(filePath, 64 * 1024 * 1024);
    const session = server.createSession();
    session.register("a1", filePath);
    const requestPath = new URL(server.buildUrls(session, ["a1"])[0].url).pathname;
    const realCreateReadStream = fs.createReadStream;
    let opened: fs.ReadStream | undefined;
    const createStream = vi.spyOn(fs, "createReadStream").mockImplementation(((...args: unknown[]) => {
      opened = (realCreateReadStream as (...inner: unknown[]) => fs.ReadStream)(...args);
      return opened;
    }) as unknown as typeof fs.createReadStream);
    let safetyValve: ReturnType<typeof setTimeout> | undefined;
    try {
      const { req, message } = await new Promise<{ req: http.ClientRequest; message: http.IncomingMessage }>((resolve) => {
        const pending = http.request(
          { host: "127.0.0.1", port: server.port, path: requestPath },
          (response) => {
            response.on("error", () => {});
            safetyValve = setTimeout(() => pending.destroy(), 1500);
            response.pause();
            resolve({ req: pending, message: response });
          },
        );
        pending.on("error", () => {});
        pending.end();
      });
      expect(opened).toBeDefined();
      // 客户端请求的 close 事件在关服返回之后才到:先登记再关服,不漏事件
      const requestClosed = waitForClose(req);
      const startedAt = performance.now();
      await server.close();
      const elapsed = performance.now() - startedAt;
      expect(elapsed).toBeLessThan(200);
      expect(await waitForClose(opened!)).toBe("closed");
      // 停读的客户端未必立刻看到对端已关(实测约 5% 要等到自己动):读完缓冲里剩下的数据就看到了
      message.resume();
      expect(await requestClosed).toBe("closed");
      expect(req.destroyed).toBe(true);
    } finally {
      clearTimeout(safetyValve);
      createStream.mockRestore();
    }
  });
});
