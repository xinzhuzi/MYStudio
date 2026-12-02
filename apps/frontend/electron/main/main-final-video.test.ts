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
 *  - F-1(1202 晚整改)跨语言契约:宿主真 POST 体喂真 Python 校验器(bridge_actions.
 *    stash_final_video 子进程),真机实文件形状(浮点 mtime)须被受理——见下方 sidecarFetch。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";
import type { MediaBridgeSession } from "@rendering/plugins/remotion/media-bridge/media-bridge-session";
import { LAYOUT_MARKER_FILE, STORE_LAYOUT_DIR } from "../storage/project-store-layout";
import { writeStudioWorkflowStore } from "../storage/studio-workflow-store-io";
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

// ── F-1(1202 晚整改)跨语言契约:真宿主载荷喂真 sidecar 校验器 ─────────────────
// 1202 真机未过根因:宿主 statServable 回的 fs.StatStats.mtimeMs 带亚毫秒小数(实文件
// 1796175889398.1418),原样 JSON 发出=浮点;sidecar bridge_actions._validate_final_video
// 要求整数毫秒 → POST /comfy/bridge/final-video 400。此前两边各写各的手写夹具(本件
// writeVideo 落整秒 mtime=整数值;test_bridge_actions.py 手写 1761900000000),谁都没量到
// 接缝(错题集 TOOL-20/27:手写回执=假绿)。本段把宿主真 POST 体(真 fs.stat → 真编排 →
// 真 JSON.stringify)原样喂真 Python 校验器:子进程跑的就是 sidecar 路由那一行的全部逻辑
// (json.loads 体 → bridge_actions.stash_final_video;ValueError=路由回 400)。
// 载荷禁手写:只许由 handleFinalVideoOpen 对真文件产出。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(HERE, "../../../backend");
const PYTHON = process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3");
const SIDECAR_VALIDATOR = [
  "import json, sys",
  "sys.path.insert(0, sys.argv[1])",
  "from comfyui import bridge_actions",
  "bridge_actions.reset_for_tests()",
  "payload = json.loads(sys.stdin.buffer.read().decode('utf-8'))",
  "try:",
  "    bridge_actions.stash_final_video(payload)",
  "except ValueError as exc:",
  "    print('REJECT ' + str(exc))",
  "    sys.exit(3)",
  "print('ACCEPT')",
].join("\n");

interface SidecarVerdict { status: 200 | 400; detail: string }
let verdicts: SidecarVerdict[] = [];

/** 宿主 POST 体(原样字节)→ 真 sidecar 校验器裁决:退出 0=受理(200)/3=拒收(400+原因) */
function sidecarVerdict(body: string): SidecarVerdict {
  const run = spawnSync(PYTHON, ["-c", SIDECAR_VALIDATOR, BACKEND_ROOT], {
    input: body, encoding: "utf8", timeout: 30_000,
  });
  // 校验器起不来=契约量不了,一律红(不 skip 判绿)
  if (run.error) throw new Error(`真 sidecar 校验器(${PYTHON})起不来,跨语言契约无法量:${run.error.message}`);
  if (run.status === 0) return { status: 200, detail: String(run.stdout).trim() };
  if (run.status === 3) return { status: 400, detail: String(run.stdout).trim() };
  throw new Error(`真 sidecar 校验器异常退出(exit ${run.status}):${run.stderr || run.stdout}`);
}

/** 假 fetch 的「真 sidecar」版:载荷照记,回码由真 Python 校验器裁决(拒收=400,同真路由) */
function sidecarFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url.endsWith("/comfy/bridge/final-video") && init?.method === "POST") {
    expect((init.headers as Record<string, string>)["X-Manying-Image-Token"]).toBe("control-token-test");
    const body = String(init.body);
    pushes.push(JSON.parse(body) as FinalVideoStashPayload);
    const verdict = sidecarVerdict(body);
    verdicts.push(verdict);
    return Promise.resolve(new Response(JSON.stringify(verdict.status === 200
      ? { stashed: true }
      : { error: { message: verdict.detail, code: "bridge-final-video-invalid" } }), { status: verdict.status }));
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
  verdicts = [];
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

describe("F-1 跨语言契约:真宿主载荷(真 fs.stat)喂真 sidecar 校验器(bridge_actions.stash_final_video)", () => {
  /** 装配「真 sidecar」版 fetch:载荷由宿主真路径产出,受理与否由真 Python 校验器裁决 */
  function bindSidecarBackedRuntime() {
    resetFinalVideoRuntimeForTests();
    bindFinalVideoRuntime({
      media, getControlToken: () => "control-token-test", baseUrl: "http://127.0.0.1:17595",
      getDataDir: () => dataRoot, fetch: sidecarFetch as unknown as typeof fetch,
    });
  }

  it("真机实文件形状(mtime 带亚毫秒小数):宿主首推被真校验器受理,mtime 为整数毫秒,不重推失败暂存", async () => {
    // 1202 真机读数:实文件 mtimeMs=1796175889398.1418(浮点)。显式落同形 mtime,并先证
    // 真 fs.stat 给的确实是浮点——本件其余例的 writeVideo 落整秒 mtime(=整数值,JSON 出来
    // 就是整数),恰好测不到这条接缝
    const video = writeVideo("exports/chapter-001/real-mtime.mp4", 1796175889.3981418);
    const realMtime = fs.statSync(video).mtimeMs;
    expect(Number.isInteger(realMtime), "前置:真 fs.stat 的 mtimeMs 须带亚毫秒小数(否则本例量不到浮点路径)").toBe(false);
    bindSidecarBackedRuntime();

    const reply = await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-xlang-1");

    expect(verdicts[0], "宿主首推须被真 sidecar 校验器受理").toEqual({ status: 200, detail: "ACCEPT" });
    expect(pushes, "首推受理=没有第二次「失败暂存」推送").toHaveLength(1);
    expect(reply).toEqual({ ok: true, message: "" });
    const [version] = versionsOf(pushes[0]!);
    expect(Number.isInteger(version!.mtime)).toBe(true);
    expect(version!.mtime).toBe(Math.round(realMtime));
  });

  it("自然写入的文件(不设 mtime):发出的 mtime 恒为整数毫秒且=真 stat 取整,真校验器受理", async () => {
    const video = path.join(projectRoot, "exports", EPISODE, "natural.mp4");
    fs.mkdirSync(path.dirname(video), { recursive: true });
    fs.writeFileSync(video, Buffer.alloc(4096, 1));
    const realMtime = fs.statSync(video).mtimeMs;
    bindSidecarBackedRuntime();

    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-xlang-2");

    expect(verdicts).toEqual([{ status: 200, detail: "ACCEPT" }]);
    expect(pushes).toHaveLength(1);
    expect(versionsOf(pushes[0]!)[0]!.mtime).toBe(Math.round(realMtime));
  });

  it("读不到成片的失败暂存同样过真校验器(失败如实到页面,不被 400 吞成页面超时)", async () => {
    bindSidecarBackedRuntime();
    const reply = await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-xlang-3");
    expect(verdicts).toEqual([{ status: 200, detail: "ACCEPT" }]);
    expect(pushes).toHaveLength(1);
    expect(reply.ok).toBe(false);
    expect(failedOf(pushes[0]!).message).toContain("尚无可播放的成片");
  });
});

// ── F-5(1202 晚整改):R8 零写对拍补「标记在场」夹具;当前版登记失败不冒充 ───────────

/** 媒体桥替身:真 MediaBridgeServer 全程承办,只让指定路径的登记失败
 *  (模拟 statServable 通过之后、register 之前文件被换走/变空/变不可读的竞态) */
function mediaRefusing(media: MediaBridgeServer, refusedPath: string): MediaBridgeServer {
  // 版本清单里的路径是 realpath(os.tmpdir() 的 /var → /private/var),按真身比对
  const refusedReal = fs.realpathSync.native(refusedPath);
  const delegate = {
    listen: (): Promise<void> => media.listen(),
    createSession: (): MediaBridgeSession => {
      const session = media.createSession();
      const register = session.register.bind(session);
      session.register = (assetId: string, absolutePath: string) => {
        if (fs.realpathSync.native(absolutePath) === refusedReal) throw new Error(`媒体桥素材不可读或为空: ${absolutePath}`);
        register(assetId, absolutePath);
      };
      return session;
    },
    buildUrls: (session: MediaBridgeSession, assetIds: readonly string[]) => media.buildUrls(session, assetIds),
    revokeSession: (session: MediaBridgeSession) => media.revokeSession(session),
    close: () => media.close(),
  };
  return delegate as unknown as MediaBridgeServer;
}

function bindWithMedia(nextMedia: MediaBridgeServer): void {
  resetFinalVideoRuntimeForTests();
  bindFinalVideoRuntime({
    media: nextMedia, getControlToken: () => "control-token-test", baseUrl: "http://127.0.0.1:17595",
    getDataDir: () => dataRoot, fetch: fakeFetch as unknown as typeof fetch,
  });
}

describe("F-5(1202 晚整改)R8 全程零写(生产分支)与当前版如实", () => {
  it("源①缺省读口零写·生产分支:布局标记在场走共享读口读分片 store——打开前后文件树(mtime+size)逐字不变,登记行为当前版", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    // 已迁移布局(真实项目即此形态):store/ 目录 + 标记在场 + 分片 store(用仓内写入器落盘=真布局)。
    // 此前零写对拍只测了「标记缺席→只读旧单文件」分支,生产分支(共享读口)无零写读数。
    const storeDir = path.join(projectRoot, STORE_LAYOUT_DIR);
    fs.mkdirSync(storeDir, { recursive: true });
    const marker = path.join(storeDir, LAYOUT_MARKER_FILE);
    fs.writeFileSync(marker, JSON.stringify({ migratedAt: "2026-11-01T00:00:00.000Z", version: 1 }));
    writeStudioWorkflowStore(dataRoot, PROJECT_ID, JSON.stringify({ version: 3, state: { agentWorkData: [
      { key: "productionPlan", episodeId: EPISODE, updatedAt: 1, data: `本地成片输出: ${registered}` },
      { key: "productionPlan", episodeId: "chapter-002", updatedAt: 2, data: "本地成片输出: /elsewhere.mp4" },
    ] } }));
    expect(fs.existsSync(path.join(storeDir, "studio-workflow", "manifest.json"))).toBe(true); // 前置:确是分片 store
    const before = snapshotTree();
    const markerBefore = fs.readFileSync(marker, "utf8");

    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prod-zero-write");

    expect(versionsOf(pushes[0]!)).toHaveLength(1);
    expect(versionsOf(pushes[0]!)[0]).toMatchObject({ label: "registered.mp4", current: true });
    expect(snapshotTree()).toEqual(before);
    expect(fs.readFileSync(marker, "utf8")).toBe(markerBefore);
  });

  it("当前版登记失败=如实失败暂存(点名当前版与原因),不拿上一版冒充当前版;会话吊销不留活口", async () => {
    writeVideo("exports/chapter-001/older.mp4", 10);
    const current = writeVideo("exports/chapter-001/current.mp4", 20);
    bindWithMedia(mediaRefusing(media, current));

    const reply = await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-current-fails");

    expect(reply.ok).toBe(false);
    expect(pushes).toHaveLength(1);
    expect("versions" in pushes[0]!).toBe(false); // 不发「上一版当当前版」的版本清单
    const failed = failedOf(pushes[0]!).message;
    expect(failed).toContain("current.mp4");
    expect(failed).toContain("媒体桥素材不可读或为空");
    expect(failed).toContain("older.mp4");
    expect(() => media.port).toThrow(); // 刚开的会话已吊销、服务器已关
  });

  it("上一版登记失败=只给当前版(current=true 的仍是真当前版),不虚报上一版", async () => {
    const older = writeVideo("exports/chapter-001/older.mp4", 10);
    writeVideo("exports/chapter-001/current.mp4", 20);
    bindWithMedia(mediaRefusing(media, older));

    const reply = await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-previous-fails");

    expect(reply).toEqual({ ok: true, message: "" });
    const versions = versionsOf(pushes[0]!);
    expect(versions.map((version) => [version.label, version.current])).toEqual([["current.mp4", true]]);
    expect((await statusOf(versions[0]!.url)).status).toBe(200);
  });
});
