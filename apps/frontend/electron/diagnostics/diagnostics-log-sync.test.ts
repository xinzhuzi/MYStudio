import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDiagnosticsLogService } from "./diagnostics-log";

const tempRoots: string[] = [];

function createTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-diagnostics-sync-"));
  tempRoots.push(root);
  return root;
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("diagnostics log writeSync (退出前保存握手用)", () => {
  it("writeSync 返回时条目已经在盘上,与 write 落同一个文件、形状相同", async () => {
    const rootDir = createTempRoot();
    const service = createDiagnosticsLogService({ rootDir, now: () => new Date("2026-07-02T10:11:12.000Z") });
    const filePath = path.join(rootDir, "diagnostics-2026-07-02.jsonl");

    const returned = service.writeSync({
      level: "warn",
      category: "storage",
      operationId: "quitSaveHandshake",
      requestId: "hs-1",
      message: "退出前保存握手:timeout",
      durationMs: 55000,
      context: { outcome: "timeout", unpersisted: [{ requestId: "req-1" }] },
    });
    expect(fs.existsSync(filePath)).toBe(true);
    const firstLine = fs.readFileSync(filePath, "utf8").split("\n")[0];
    expect(JSON.parse(firstLine)).toEqual(returned);
    expect(returned).toMatchObject({
      level: "warn",
      category: "storage",
      operationId: "quitSaveHandshake",
      requestId: "hs-1",
      durationMs: 55000,
      timestamp: "2026-07-02T10:11:12.000Z",
    });
    expect((returned.context as Record<string, unknown>).outcome).toBe("timeout");
    // 没到字节上限:第二条同步写仍追加在同一个文件里。
    service.writeSync({ level: "info", category: "storage", operationId: "other-sync", requestId: "r", message: "sync-2", context: { a: 1 }, durationMs: 1 });
    expect(fs.readFileSync(path.join(rootDir, "diagnostics-2026-07-02.jsonl"), "utf8").split("\n").filter(Boolean)).toHaveLength(2);

    await service.write({ level: "info", category: "storage", operationId: "other", requestId: "r", message: "async", context: { a: 1 }, durationMs: 1 });

    const lines = fs.readFileSync(filePath, "utf8").split("\n").filter(Boolean);
    expect(lines).toHaveLength(3);
    expect(Object.keys(JSON.parse(lines[0]))).toEqual(Object.keys(JSON.parse(lines[2])));
    await expect(service.query({ operationId: "quitSaveHandshake" })).resolves.toMatchObject({ total: 1 });
  });

  it("writeSync 与 write 用同一套轮转判法:到字节上限就换下一个文件", () => {
    const rootDir = createTempRoot();
    const service = createDiagnosticsLogService({
      rootDir,
      maxFileBytes: 1,
      now: () => new Date("2026-07-02T12:00:00.000Z"),
    });

    service.writeSync({ level: "info", category: "runtime", message: "first" });
    service.writeSync({ level: "info", category: "runtime", message: "second" });
    service.writeSync({ level: "info", category: "runtime", message: "third" });

    expect(fs.existsSync(path.join(rootDir, "diagnostics-2026-07-02.jsonl"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "diagnostics-2026-07-02-1.jsonl"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "diagnostics-2026-07-02-2.jsonl"))).toBe(true);
  });

  it("writeSync 同样过一遍脱敏,不把信封与凭证原样写进日志", () => {
    const rootDir = createTempRoot();
    const service = createDiagnosticsLogService({ rootDir });
    service.writeSync({
      level: "warn",
      category: "storage",
      message: "x",
      context: { url: "https://example.test/v1?api_key=secret&task=1", headers: { Authorization: "Bearer real-key" } },
      error: new Error("boom"),
    });
    const files = fs.readdirSync(rootDir);
    expect(files).toHaveLength(1);
    const content = fs.readFileSync(path.join(rootDir, files[0]), "utf8");
    expect(content).not.toContain("api_key=secret");
    expect(content).not.toContain("real-key");
  });
});
