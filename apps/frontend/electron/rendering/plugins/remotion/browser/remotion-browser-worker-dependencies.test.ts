// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { ensureBrowser } from "@remotion/renderer";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRemotionBrowserWorkerDependencies } from "./remotion-browser-worker-dependencies";
import {
  createRemotionBrowserWorkerService,
  createRemotionEnsureBrowserAdapters,
} from "./remotion-browser-worker-service";
import type { RemotionBrowserWorkerEvent } from "./remotion-browser-worker-protocol";

const require = createRequire(import.meta.url);
// 浏览器该装在哪由库自己算。这个函数不在包的对外出口里(主入口之外只有 client/pure/error-handling),
// 按文件路径取;只用来在临时目录里摆一个假浏览器,不硬编码版本号和目录名。
const { getRevisionInfo } = require(
  path.join(path.dirname(require.resolve("@remotion/renderer")), "browser", "BrowserFetcher.js"),
) as {
  getRevisionInfo(options: { chromeMode: "headless-shell"; version: null }): {
    folderPath: string;
    executablePath: string;
    local: boolean;
  };
};
const REMOTION_VERSION = (require("@remotion/renderer/package.json") as { version: string }).version;
const ABORT = Symbol("test-no-download");

function command(action: "status" | "download") {
  return { schemaVersion: 1, requestId: `request-${action}`, action, remotionVersion: REMOTION_VERSION };
}

function listFilesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();
}

// 真库按「从当前目录往上找第一个 package.json」定下载缓存目录,所以临时运行时目录里要放一个,
// 用例期间把当前目录切过去。
// 用例次序有讲究:最后一条会让真库那条模块级 Promise 链停在一次拒绝上,之后同一进程里的调用都会
// 跟着被拒(所以 worker 一笔请求起一个新进程);探测走错入口的那条同样会连带后面的用例。
describe("Remotion browser worker dependencies × real @remotion/renderer", () => {
  let runtimeDir: string;
  let originalCwd: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "mystudio-remotion-boundary-"));
    fs.writeFileSync(path.join(runtimeDir, "package.json"), "{}\n");
    process.chdir(runtimeDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    // 只清本次建的临时目录:先核对它确实在系统临时目录下、带本次的前缀。
    const resolved = path.resolve(runtimeDir);
    if (resolved.startsWith(`${path.resolve(os.tmpdir())}${path.sep}mystudio-remotion-boundary-`)) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  });

  // 按库自己的算法摆一个「已装好」的浏览器:版本目录下一份 VERSION、库认的那个可执行文件。
  function installFakeBrowser(): { versionFolder: string; executablePath: string } {
    const revision = getRevisionInfo({ chromeMode: "headless-shell", version: null });
    const versionFolder = path.dirname(revision.folderPath);
    fs.mkdirSync(versionFolder, { recursive: true });
    fs.writeFileSync(path.join(versionFolder, "VERSION"), "fake\n", { flag: "wx" });
    fs.mkdirSync(path.dirname(revision.executablePath), { recursive: true });
    fs.writeFileSync(revision.executablePath, "#!/bin/sh\nexit 0\n", { flag: "wx" });
    fs.chmodSync(revision.executablePath, 0o755);
    // 自检:库认这个摆法(两处都在才算已装)。
    expect(getRevisionInfo({ chromeMode: "headless-shell", version: null }).local).toBe(true);
    return { versionFolder, executablePath: revision.executablePath };
  }

  function createService() {
    return createRemotionBrowserWorkerService(createRemotionBrowserWorkerDependencies({ runtimeDir }));
  }

  it("documents why the status probe cannot ride the public ensureBrowser: it calls onBrowserDownload even when installed", async () => {
    installFakeBrowser();
    let hookCalls = 0;

    const status = await ensureBrowser({
      chromeMode: "headless-shell",
      logLevel: "warn",
      onBrowserDownload: () => {
        hookCalls += 1;
        return { version: null, onProgress: () => {} };
      },
    });

    expect(status).toMatchObject({ type: "local-puppeteer-browser" });
    expect(hookCalls).toBe(1);
  });

  it("download on an installed browser records the prepared version without fetching anything", async () => {
    const { versionFolder, executablePath } = installFakeBrowser();
    const events: RemotionBrowserWorkerEvent[] = [];

    const terminal = await createService().handle(command("download"), (event) => events.push(event));

    expect(terminal).toMatchObject({
      kind: "result",
      executablePath,
      status: { state: "ready", preparedForRemotionVersion: REMOTION_VERSION },
    });
    expect(JSON.parse(fs.readFileSync(path.join(runtimeDir, "browser-state.json"), "utf8"))).toEqual({
      schemaVersion: 1,
      preparedForRemotionVersion: REMOTION_VERSION,
    });
    // 版本目录里还是只有摆进去的那两样:没有下载包、没有下载锁。
    expect(listFilesUnder(versionFolder)).toEqual(
      ["VERSION", path.relative(versionFolder, executablePath)].sort(),
    );
  });

  it("status reads ready when the default browser is already installed", async () => {
    const { executablePath } = installFakeBrowser();
    const events: RemotionBrowserWorkerEvent[] = [];

    const terminal = await createService().handle(command("status"), (event) => events.push(event));

    expect(terminal).toMatchObject({
      kind: "result",
      executablePath,
      status: { state: "ready", remotionVersion: REMOTION_VERSION },
    });
    expect(events).toHaveLength(1);
  });

  it("the status probe asks the download hook once when no browser is there, and the abort stops before any download", async () => {
    const { probe } = createRemotionEnsureBrowserAdapters(
      createRemotionBrowserWorkerDependencies({ runtimeDir }).ensureBrowser,
    );
    let hookCalls = 0;

    await expect(probe.ensureBrowser({ onDownload: () => {
      hookCalls += 1;
      throw ABORT;
    } })).rejects.toBe(ABORT);

    expect(hookCalls).toBe(1);
    // 真要下载,库会先建版本目录再联网;运行时目录里除了 package.json 什么都没多 = 一步都没走。
    expect(fs.readdirSync(runtimeDir)).toEqual(["package.json"]);
  });
});
