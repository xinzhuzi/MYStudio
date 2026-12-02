/**
 * 预看成片宿主件(1201 第三期 R8/T4;主会话 1202 当场裁定)——编排面行为例。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   electron/main/main-final-video.test.ts
 *
 * 用真 MediaBridgeServer(node http,无 Electron 依赖)在临时目录端到端跑:
 *  - 三源只读解析(productionPlan 登记行经注入;exports/<章>/ 实盘与 remotion 章 job
 *    记录写真文件)→ 开独立媒体会话(白名单只登记解析出的 1–2 件,绝不登记目录)
 *    → 能力 URL 真发 Range 请求得 206;
 *  - 读不到成片=推失败暂存(可读原因),不开会话;
 *  - 再开一次=先吊销上一个会话(旧 URL 失效;同时只有一个活的);
 *  - App 退出 dispose 收口;
 *  - 全程零写:打开前后 exports/ 文件清单+mtime、job 记录内容逐字不变。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";
import {
  bindFinalVideoRuntime,
  disposeFinalVideo,
  handleFinalVideoOpen,
  resetFinalVideoRuntimeForTests,
  type FinalVideoStashPayload,
  type FinalVideoStashVersion,
} from "./main-final-video";

const PROJECT_ID = "p-final";
const EPISODE = "chapter-001";

let dataRoot = "";
let projectRoot = "";
let pushes: FinalVideoStashPayload[] = [];
let media: MediaBridgeServer;

/** 假 fetch:只记宿主推 sidecar 的载荷(令牌不落记录) */
function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url.endsWith("/comfy/bridge/final-video") && init?.method === "POST") {
    expect((init.headers as Record<string, string>)["X-Manying-Image-Token"]).toBe("control-token-test");
    pushes.push(JSON.parse(String(init.body)) as FinalVideoStashPayload);
    return Promise.resolve(new Response(JSON.stringify({ stashed: true }), { status: 200 }));
  }
  throw new Error(`测试不该发别的请求: ${url}`);
}

function writeVideo(relative: string, mtimeSeconds: number, bytes = 4096): string {
  const target = path.join(projectRoot, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.alloc(bytes, 1));
  fs.utimesSync(target, mtimeSeconds, mtimeSeconds);
  return target;
}

function writeJobRecord(outputPath: string | null): void {
  const jobPath = path.join(projectRoot, "remotion", "jobs", "chapter", EPISODE, "current.json");
  fs.mkdirSync(path.dirname(jobPath), { recursive: true });
  fs.writeFileSync(jobPath, JSON.stringify({
    projectId: PROJECT_ID, target: { kind: "chapter", chapterId: EPISODE },
    status: "succeeded", outputPath,
  }));
}

function snapshotTree(): Array<[string, number, number]> {
  const out: Array<[string, number, number]> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push([path.relative(projectRoot, full), fs.statSync(full).mtimeMs, fs.statSync(full).size]);
    }
  };
  walk(projectRoot);
  return out;
}

async function statusOf(url: string, range?: string): Promise<Response> {
  return fetch(url, { headers: range ? { Range: range } : {} });
}

/** 能力 URL 是否还能出片:「失效」=拒绝连接(末会话吊销即关服)或非 200(令牌已撤=401) */
async function serves(url: string): Promise<boolean> {
  try {
    const response = await fetch(url);
    await response.arrayBuffer();
    return response.status === 200;
  } catch {
    return false;
  }
}

/** 联合类型取值面(测试断言用):版本暂存 / 失败暂存 */
function versionsOf(payload: FinalVideoStashPayload): FinalVideoStashVersion[] {
  if (!("versions" in payload)) throw new Error(`测试期望版本暂存,实得失败暂存:${payload.failed.message}`);
  return payload.versions;
}
function failedOf(payload: FinalVideoStashPayload): { message: string } {
  if (!("failed" in payload)) throw new Error("测试期望失败暂存,实得版本暂存");
  return payload.failed;
}

beforeEach(() => {
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "final-video-"));
  projectRoot = path.join(dataRoot, "_p", PROJECT_ID);
  fs.mkdirSync(projectRoot, { recursive: true });
  pushes = [];
  media = new MediaBridgeServer();
  bindFinalVideoRuntime({
    media,
    getControlToken: () => "control-token-test",
    baseUrl: "http://127.0.0.1:17595",
    getDataDir: () => dataRoot,
    fetch: fakeFetch as unknown as typeof fetch,
  });
});

afterEach(async () => {
  await disposeFinalVideo();
  resetFinalVideoRuntimeForTests();
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

describe("handleFinalVideoOpen(预看成片宿主半边)", () => {
  it("三源并集→当前版+上一版各登记一件→能力 URL 真可取(Range 206);全程零写", async () => {
    // ② exports 实盘两件(mtime:新 900 / 旧 100);③ 单槽记录指向在盘的 current.mp4(mtime 500)
    //   → 登记的当前路径在盘恒为当前版(即便 exports 里有 mtime 更新的件);上一版=mtime 次新的另一件
    writeVideo("exports/chapter-001/newer-export.mp4", 900);
    writeVideo("exports/chapter-001/older-export.mp4", 100);
    writeVideo("exports/chapter-001/sb-001/daoyan-p3.mp4", 950); // 子目录逐镜片:不是章成片
    writeVideo("exports/chapter-001/notes.txt", 990);            // 非视频
    writeVideo("remotion/outputs/chapters/chapter-001/current.mp4", 500);
    writeJobRecord("outputs/chapters/chapter-001/current.mp4");
    const before = snapshotTree();

    const reply = await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-1");
    expect(reply).toEqual({ ok: true, message: "" });
    expect(pushes).toHaveLength(1);
    const stash = pushes[0]!;
    expect(stash).toMatchObject({ projectId: PROJECT_ID, episodeId: EPISODE, requestId: "req-1" });
    const versions = versionsOf(stash);
    expect(versions).toHaveLength(2);
    expect(versions.map((v) => v.current)).toEqual([true, false]);
    expect(versions[0]!.label).toContain("current.mp4");
    expect(versions[1]!.label).toBe("newer-export.mp4");
    expect(versions[1]!.size).toBe(4096);
    expect(versions.every((v) => v.url.startsWith("http://127.0.0.1:"))).toBe(true);
    expect(JSON.stringify(stash)).not.toContain(projectRoot); // 能力 URL 不带本地路径

    // 能力 URL 真可取:整段 200 + Range 206(拖进度条靠它)
    const whole = await statusOf(versions[0]!.url);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("Accept-Ranges")).toBe("bytes");
    expect((await whole.arrayBuffer()).byteLength).toBe(4096);
    const partial = await statusOf(versions[1]!.url, "bytes=0-99");
    expect(partial.status).toBe(206);
    expect(partial.headers.get("Content-Range")).toBe("bytes 0-99/4096");

    // 全程只读:exports/ 清单+mtime、job 记录逐字不变
    expect(snapshotTree()).toEqual(before);
  });

  it("媒体白名单只登记解析出的成片(≤2 件),绝不登记目录", async () => {
    writeVideo("exports/chapter-001/a.mp4", 10);
    writeVideo("exports/chapter-001/b.mp4", 20);
    writeVideo("exports/chapter-001/c.mp4", 30);
    writeVideo("exports/chapter-001/d.mp4", 40);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-2");
    const versions = versionsOf(pushes[0]!);
    expect(versions.map((v) => v.label)).toEqual(["d.mp4", "c.mp4"]);
    // 未登记的件取不到(404:不在本会话白名单)
    const guess = versions[0]!.url.replace(/[^/]+$/, "fv-9-nope");
    expect((await statusOf(guess)).status).toBe(404);
  });

  it("源①:productionPlan 登记行也进并集(经注入的存盘读口)", async () => {
    const registered = writeVideo("exports/chapter-001/registered-elsewhere.mp4", 10);
    resetFinalVideoRuntimeForTests();
    bindFinalVideoRuntime({
      media, getControlToken: () => "control-token-test", baseUrl: "http://127.0.0.1:17595",
      getDataDir: () => dataRoot, fetch: fakeFetch as unknown as typeof fetch,
      readProductionPlanRows: () => [
        { key: "productionPlan", episodeId: EPISODE, updatedAt: 1, data: `本地成片输出: ${registered}` },
        { key: "productionPlan", episodeId: "chapter-002", updatedAt: 2, data: "本地成片输出: /elsewhere.mp4" },
      ],
    });
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-3");
    const versions = versionsOf(pushes[0]!);
    expect(versions.map((v) => [v.label, v.current])).toEqual([["registered-elsewhere.mp4", true]]);
  });

  it("读不到成片=推失败暂存(可读原因),不开会话、不留活口", async () => {
    writeJobRecord("outputs/chapters/chapter-001/current.mp4"); // 记录在、文件不在
    const reply = await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-4");
    expect(reply.ok).toBe(false);
    expect(pushes).toHaveLength(1);
    const failed = failedOf(pushes[0]!).message;
    expect(failed).toContain("尚无可播放的成片");
    expect(failed).toContain("另有 1 条");
    expect("versions" in pushes[0]!).toBe(false);
    // 没有会话=服务器不留活端口
    expect(() => media.port).toThrow();
  });

  it("再开一次=先吊销上一个会话:旧 URL 失效(拒绝/401),同时只有一个活的", async () => {
    writeVideo("exports/chapter-001/a.mp4", 10);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-5a");
    const first = versionsOf(pushes[0]!)[0]!.url;
    expect(await serves(first)).toBe(true);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-5b");
    expect(await serves(first)).toBe(false);
    const second = versionsOf(pushes[1]!)[0]!.url;
    expect(second).not.toBe(first);
    expect(await serves(second)).toBe(true);
  });

  it("dispose(App 退出)=吊销会话并关服", async () => {
    writeVideo("exports/chapter-001/a.mp4", 10);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-6");
    const url = versionsOf(pushes[0]!)[0]!.url;
    expect(await serves(url)).toBe(true);
    await disposeFinalVideo();
    expect(await serves(url)).toBe(false);
    expect(() => media.port).toThrow();
  });

  it("源①缺省读口零写:未迁移布局只读旧单文件(不触发 store 布局迁移),登记行进并集", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    // 旧单文件布局(无 store/_store-layout-v1.json 标记):若经会触发迁移的读口,标记会被写出
    fs.writeFileSync(path.join(projectRoot, "studio-workflow-store"), JSON.stringify({
      state: { agentWorkData: [
        { key: "productionPlan", episodeId: EPISODE, updatedAt: 1, data: `本地成片输出: ${registered}` },
      ] },
      version: 3,
    }));
    const before = snapshotTree();
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-legacy");
    expect(versionsOf(pushes[0]!)[0]).toMatchObject({
      label: "registered.mp4", current: true, // 登记行与目录件是同一真身(realpath 去重),登记当前在前
    });
    expect(fs.existsSync(path.join(projectRoot, "store", "_store-layout-v1.json"))).toBe(false);
    expect(snapshotTree()).toEqual(before);
  });

  it("宿主推 sidecar 失败=回报可读失败(不静默),且吊销刚开的会话", async () => {
    writeVideo("exports/chapter-001/a.mp4", 10);
    resetFinalVideoRuntimeForTests();
    const deadFetch = (_input: string | URL | Request) => Promise.reject(new Error("sidecar down"));
    bindFinalVideoRuntime({
      media, getControlToken: () => "control-token-test", baseUrl: "http://127.0.0.1:17595",
      getDataDir: () => dataRoot, fetch: deadFetch as unknown as typeof fetch,
    });
    const reply = await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-7");
    expect(reply.ok).toBe(false);
    expect(reply.message).toContain("sidecar down");
    expect(() => media.port).toThrow(); // 会话已吊销、服务器已关
  });

  it("运行时未装配=可读错误(不抛裸异常)", async () => {
    resetFinalVideoRuntimeForTests();
    await expect(handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-8")).rejects.toThrow(/未装配/);
  });

  it("章 id 带路径分隔符=拒(不拿它拼目录)", async () => {
    await expect(handleFinalVideoOpen(PROJECT_ID, "../etc", "req-9")).rejects.toThrow(/章/);
  });
});
