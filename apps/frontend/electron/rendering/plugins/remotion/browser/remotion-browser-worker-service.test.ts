import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createPreparedVersionFileStore,
  createRemotionBrowserWorkerService,
  type RemotionEnsureBrowser,
} from "./remotion-browser-worker-service";
import type { RemotionBrowserWorkerEvent } from "./remotion-browser-worker-protocol";

const VERSION = "4.0.534";
const EXECUTABLE = process.execPath;

function command(action: "status" | "download") {
  return { schemaVersion: 1, requestId: `request-${action}`, action, remotionVersion: VERSION };
}

// Remotion 4.0.550 的 ensureBrowser 语义模型(dist/ensure-browser.js):
// 本机已有默认浏览器、且调用方没要求「由回调定版本」(preferRequestedVersion=false)→ 直接返回,不调回调;
// 否则一律先调 onBrowserDownload 让调用方定版本——回报 null 且本机已有 → 不下载直接返回;本机没有 → 下载(报进度)后才返回。
// 同一组断言对着真库再走一遍的在 remotion-browser-worker-dependencies.test.ts。
function fakeRemotion(options: { installed?: boolean; percents?: number[] } = {}) {
  let installed = options.installed ?? false;
  const state = {
    downloads: 0,
    hookCalls: 0,
    hookModes: [] as string[],
    hookVersions: [] as Array<string | null>,
  };
  const ensureBrowser: RemotionEnsureBrowser = async (request) => {
    const local = () => ({ type: "local-puppeteer-browser" as const, path: EXECUTABLE });
    if (installed && !request.preferRequestedVersion) return local();
    state.hookCalls += 1;
    state.hookModes.push(request.chromeMode);
    const download = request.onBrowserDownload({ chromeMode: request.chromeMode });
    state.hookVersions.push(download.version);
    if (installed) return local();
    state.downloads += 1;
    for (const percent of options.percents ?? [0.5, 1]) {
      download.onProgress({ alreadyAvailable: false, percent, downloadedBytes: percent * 10, totalSizeInBytes: 10 });
    }
    installed = true;
    return local();
  };
  return { ensureBrowser, state };
}

describe("createPreparedVersionFileStore", () => {
  it("persists only the prepared Remotion version inside the runtime directory", () => {
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-remotion-state-"));
    const store = createPreparedVersionFileStore(runtimeDir);
    expect(store.read()).toBeUndefined();
    store.write(VERSION);
    expect(store.read()).toBe(VERSION);
    expect(JSON.parse(fs.readFileSync(path.join(runtimeDir, "browser-state.json"), "utf8"))).toEqual({
      schemaVersion: 1,
      preparedForRemotionVersion: VERSION,
    });
  });
});

describe("Remotion browser worker service", () => {
  it("reads an installed browser as ready without asking the download hook", async () => {
    const remotion = fakeRemotion({ installed: true });
    const events: RemotionBrowserWorkerEvent[] = [];
    const service = createRemotionBrowserWorkerService({
      ensureBrowser: remotion.ensureBrowser,
      store: { read: () => VERSION, write: vi.fn() },
    });

    const terminal = await service.handle(command("status"), (event) => events.push(event));

    expect(terminal).toMatchObject({
      kind: "result",
      executablePath: EXECUTABLE,
      status: { state: "ready", remotionVersion: VERSION, preparedForRemotionVersion: VERSION },
    });
    expect(events).toHaveLength(1);
    expect(remotion.state.hookCalls).toBe(0);
  });

  it("reads a missing browser as not-installed, stops at the download hook and never downloads", async () => {
    const remotion = fakeRemotion();
    const events: RemotionBrowserWorkerEvent[] = [];
    const service = createRemotionBrowserWorkerService({
      ensureBrowser: remotion.ensureBrowser,
      store: { read: () => undefined, write: vi.fn() },
    });

    const terminal = await service.handle(command("status"), (event) => events.push(event));

    expect(terminal).toMatchObject({ kind: "result", status: { state: "not-installed" } });
    expect(events).toHaveLength(1);
    expect(remotion.state.hookModes).toEqual(["headless-shell"]);
    expect(remotion.state.downloads).toBe(0);
  });

  it("downloads only Headless Shell with version null and validated progress", async () => {
    const remotion = fakeRemotion();
    const write = vi.fn();
    const events: RemotionBrowserWorkerEvent[] = [];
    const service = createRemotionBrowserWorkerService({
      ensureBrowser: remotion.ensureBrowser,
      store: { read: () => undefined, write },
    });

    const terminal = await service.handle(command("download"), (event) => events.push(event));

    expect(remotion.state.hookModes).toEqual(["headless-shell"]);
    expect(remotion.state.hookVersions).toEqual([null]);
    expect(remotion.state.downloads).toBe(1);
    expect(write).toHaveBeenCalledWith(VERSION);
    expect(events.filter((event) => event.kind === "progress").map((event) => event.kind === "progress" && event.progress.phase)).toEqual([
      "starting", "downloading", "downloading", "completed",
    ]);
    expect(terminal).toMatchObject({ kind: "result", executablePath: EXECUTABLE, status: { state: "ready" } });
  });

  it("download on an installed browser records the version without touching the download hook", async () => {
    const remotion = fakeRemotion({ installed: true });
    const write = vi.fn();
    const events: RemotionBrowserWorkerEvent[] = [];
    const service = createRemotionBrowserWorkerService({
      ensureBrowser: remotion.ensureBrowser,
      store: { read: () => undefined, write },
    });

    const terminal = await service.handle(command("download"), (event) => events.push(event));

    expect(remotion.state.hookCalls).toBe(0);
    expect(remotion.state.downloads).toBe(0);
    expect(write).toHaveBeenCalledWith(VERSION);
    expect(events.filter((event) => event.kind === "progress").map((event) => event.kind === "progress" && event.progress.phase)).toEqual([
      "starting", "completed",
    ]);
    expect(terminal).toMatchObject({
      kind: "result",
      executablePath: EXECUTABLE,
      status: { state: "ready", preparedForRemotionVersion: VERSION },
    });
  });

  it("fails closed on malformed progress without recording a prepared version", async () => {
    const remotion = fakeRemotion({ percents: [Number.NaN] });
    const write = vi.fn();
    const events: RemotionBrowserWorkerEvent[] = [];
    const service = createRemotionBrowserWorkerService({
      ensureBrowser: remotion.ensureBrowser,
      store: { read: () => undefined, write },
    });

    const terminal = await service.handle(command("download"), (event) => events.push(event));

    expect(terminal.kind).toBe("error");
    expect(write).not.toHaveBeenCalled();
    expect(events.some((event) => event.kind === "progress" && event.progress.phase === "failed")).toBe(true);
  });

  it("bounds a stalled Headless Shell download and emits a diagnostic failure", async () => {
    const ensureBrowser: RemotionEnsureBrowser = vi.fn(
      () => new Promise<never>(() => {}),
    );
    const events: RemotionBrowserWorkerEvent[] = [];
    const service = createRemotionBrowserWorkerService({
      ensureBrowser,
      store: { read: () => undefined, write: vi.fn() },
      downloadTimeoutMs: 5,
    });

    const terminal = await service.handle(command("download"), (event) => events.push(event));

    expect(terminal).toMatchObject({
      kind: "error",
      message: "Remotion Headless Shell 下载超过 5ms 未完成",
    });
    expect(events).toContainEqual(expect.objectContaining({
      kind: "progress",
      progress: expect.objectContaining({
        phase: "failed",
        message: "Remotion Headless Shell 下载超过 5ms 未完成",
      }),
    }));
  });

  it("rejects unknown worker command fields before ensureBrowser runs", async () => {
    const ensureBrowser: RemotionEnsureBrowser = vi.fn();
    const service = createRemotionBrowserWorkerService({
      ensureBrowser,
      store: { read: () => undefined, write: vi.fn() },
    });
    const terminal = await service.handle({ ...command("download"), source: "mirror" }, () => {});
    expect(terminal.kind).toBe("error");
    expect(ensureBrowser).not.toHaveBeenCalled();
  });
});
