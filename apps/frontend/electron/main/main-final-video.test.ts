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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";
import type { MediaBridgeSession } from "@rendering/plugins/remotion/media-bridge/media-bridge-session";
import { LAYOUT_MARKER_FILE, STORE_LAYOUT_DIR } from "../storage/project-store-layout";
import { setProjectLocationResolver } from "../storage/storage-paths";
import { createStudioWorkflowProjectGate, isStudioWorkflowProjectProtected } from "../storage/studio-workflow-project-gate";
import { writeStudioWorkflowStore } from "../storage/studio-workflow-store-io";
import {
  bindFinalVideoRuntime,
  disposeFinalVideo,
  handleFinalVideoOpen,
  prewarmFinalVideo,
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
  // 临时根按规范路径建:macOS 默认的临时目录写成 /var/…,是 /private/var/… 的别名,存盘层的读路径探测遇别名段就拒读
  // (studio-workflow-path-probe.ts:136);预读各例靠这道探测过门才命中,别名写法下它们会红(1215 归档时查出)
  dataRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "final-video-"));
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

// ── 1215 预读(预看成片首开提速,桥 AC-3)────────────────────────────────────
// 成因:点「预看成片」时主进程同步读一遍整份工作流存盘(真机剖析:主线程忙约 320 毫秒)。
// 改法:进画布后预读一遍;点击时只核「按章读会碰到的文件」的大小与修改时间,没动过就用预读结果。
// 本段存盘都是真落盘(仓内写入器 → 临时目录),作废靠真改文件来验;读口换成可计数的替身,
// 「用了预读结果」与「又读了一遍」靠调用次数分。真读口那一例在最后(看打开期间读没读存盘文件)。
describe("预读(1215,预看成片首开提速):进画布后预读一遍,点击时存盘没动过就用预读结果", () => {
  const planRow = (file: string) => ({ key: "productionPlan", episodeId: EPISODE, updatedAt: 1, data: `本地成片输出: ${file}` });

  /** 已迁移布局的真分片 store(仓内写入器落盘=真布局),登记行由入参给 */
  function writeShardedStore(rows: unknown[], version = 3): void {
    const storeDir = path.join(projectRoot, STORE_LAYOUT_DIR);
    fs.mkdirSync(storeDir, { recursive: true });
    fs.writeFileSync(path.join(storeDir, LAYOUT_MARKER_FILE), JSON.stringify({ migratedAt: "2026-11-01T00:00:00.000Z", version: 1 }));
    writeStudioWorkflowStore(dataRoot, PROJECT_ID, JSON.stringify({ version, state: { agentWorkData: rows } }));
  }

  /** 运行时换成带计数读口的那份(读口不真读:调没调、调几次一目了然) */
  function bindWithCountingReader(rows: unknown[]) {
    const reader = vi.fn((_projectId: string, _episodeId: string, _dataRoot: string) => rows);
    resetFinalVideoRuntimeForTests();
    bindFinalVideoRuntime({
      media, getControlToken: () => "control-token-test", baseUrl: "http://127.0.0.1:17595",
      getDataDir: () => dataRoot, fetch: fakeFetch as unknown as typeof fetch, readProductionPlanRows: reader,
    });
    return reader;
  }

  /** 登记成受保护会话,回撤销函数。真实使用的形态就是它:项目开着(渲染端读过分片),主存盘服务
   *  就登记保护;没登记的会话反而只在测试里有。登记法照生产(gate.protect),项目根用规范路径
   *  (登记要求根是规范目录)。登记表是模块级全局:撤销时原样放回,不串到别的例子。 */
  function protectProjectSession(): () => void {
    const root = fs.realpathSync(projectRoot);
    const protections = Reflect.get(globalThis, Symbol.for("mystudio.studio-workflow-protected-projects")) as Map<string, unknown>;
    const saved = new Map(protections);
    createStudioWorkflowProjectGate(() => ({ [PROJECT_ID]: root })).protect(PROJECT_ID);
    // 自证:确实处在受保护会话里(没登记上的话,受保护那两例与未受保护的例子没有区别)
    if (!isStudioWorkflowProjectProtected(PROJECT_ID)) throw new Error("测试夹具没登记成受保护会话");
    setProjectLocationResolver(() => root);
    return () => {
      setProjectLocationResolver(null);
      protections.clear();
      for (const [key, value] of saved) protections.set(key, value);
    };
  }

  /** 记存盘文件被读的路径(按路径段认:段 studio-workflow;临时目录在 macOS 上有 /var 与 /private/var 两种写法)。
   *  两种读法都记:按路径直接读;或先 openSync 再按描述符读。受保护会话下读口走的是后一种,只盯
   *  readFileSync 的路径会把它读的分片全漏掉(1215 写受保护例时当场抓出:探针自己空转)。 */
  function trackStoreReads() {
    const paths: string[] = [];
    const record = (file: unknown) => { if (typeof file === "string") paths.push(file); };
    const readFileSync = fs.readFileSync;
    const openSync = fs.openSync;
    const readSpy = vi.spyOn(fs, "readFileSync").mockImplementation(((file: unknown, ...rest: unknown[]) => {
      record(file);
      return (readFileSync as (...args: unknown[]) => unknown)(file, ...rest);
    }) as typeof fs.readFileSync);
    const openSpy = vi.spyOn(fs, "openSync").mockImplementation(((file: unknown, ...rest: unknown[]) => {
      record(file);
      return (openSync as (...args: unknown[]) => unknown)(file, ...rest);
    }) as typeof fs.openSync);
    const storeSegments = () => paths.map((file) => file.split(path.sep)).filter((parts) => parts.includes("studio-workflow"));
    return {
      storeSegments,
      chapterShardReads: () => storeSegments().filter((parts) => parts.includes("chapters")).length,
      clear: () => { paths.length = 0; },
      restore: () => { readSpy.mockRestore(); openSpy.mockRestore(); },
    };
  }

  /** 本章登记行所在的那一片分片(日常保存改的就是它) */
  function chapterShardPath(): string {
    const shardDir = path.join(projectRoot, STORE_LAYOUT_DIR, "studio-workflow", "chapters", EPISODE);
    return path.join(shardDir, fs.readdirSync(shardDir).find((name) => name.startsWith("agent-work-data-"))!);
  }

  const manifestPathOf = () => path.join(projectRoot, STORE_LAYOUT_DIR, "studio-workflow", "manifest.json");
  const currentOf = () => versionsOf(pushes.at(-1)!).map((version) => [version.label, version.current]);

  it("预读后打开:读口只在预读时被调一次,登记行仍是当前版(目录里有比它新、但从没登记过的件也不抢);预读与打开全程零写(文件树 mtime+size 不变)", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeVideo("exports/chapter-001/decoy-newer.mp4", 30); // 对照:更早读数里「登记失效」时它会被当成当前版
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    const before = snapshotTree();
    expect(prewarmFinalVideo(PROJECT_ID, EPISODE)).toEqual({ ok: true, message: "" });
    expect(reader).toHaveBeenCalledTimes(1);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-hit");
    expect(reader).toHaveBeenCalledTimes(1);
    expect(versionsOf(pushes.at(-1)!).map((version) => [version.label, version.current])).toEqual([["registered.mp4", true], ["decoy-newer.mp4", false]]);
    expect(snapshotTree()).toEqual(before);
  });

  it("没预读=每次打开都读一遍(与改前相同)", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-no-prewarm-1");
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-no-prewarm-2");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("预读之后存盘写了(整章出片登记了新成片)→ 打开时重新读,当前版是新登记的那件", async () => {
    const older = writeVideo("exports/chapter-001/older.mp4", 10);
    const current = writeVideo("exports/chapter-001/current.mp4", 20);
    writeVideo("exports/chapter-001/decoy-newer.mp4", 30); // 从没登记过、比两件都新:要还是旧读数,当前版会是 older 而不是它
    writeShardedStore([planRow(older)]);
    const reader = bindWithCountingReader([planRow(older)]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    writeShardedStore([planRow(current)], 4);
    reader.mockReturnValue([planRow(current)]);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-stale");
    expect(reader).toHaveBeenCalledTimes(2);
    expect(versionsOf(pushes.at(-1)!).map((version) => [version.label, version.current])).toEqual([["current.mp4", true], ["decoy-newer.mp4", false]]);
  });

  it("读口回的不是非空数组(读失败时缺省读口回空数组)→ 不缓存:那不是「没有登记行」的证据", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    reader.mockReturnValue([planRow(registered)]);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-empty-rows");
    expect(reader).toHaveBeenCalledTimes(2);
    expect(versionsOf(pushes.at(-1)!)[0]).toMatchObject({ label: "registered.mp4", current: true });
  });

  it("预读之后项目登记的位置变了(同一个项目号指向别的目录)→ 预读结果不能再用,照常读", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    setProjectLocationResolver(() => path.join(dataRoot, "elsewhere"));
    try {
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-relocated");
    } finally {
      setProjectLocationResolver(null);
    }
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("列文件的中途清单被换过(刚读完清单内容、还没取整份指纹时,存盘被整份重写)→ 不缓存:分片名单可能已经不是现在这份清单的", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    const manifestPath = path.join(projectRoot, STORE_LAYOUT_DIR, "studio-workflow", "manifest.json");
    const readFileSync = fs.readFileSync;
    let rewriting = false;
    const spy = vi.spyOn(fs, "readFileSync").mockImplementation(((file: unknown, ...rest: unknown[]) => {
      const raw = (readFileSync as (...args: unknown[]) => unknown)(file, ...rest);
      // 清单内容刚被读走的那一刻,别的写入方把存盘整份重写了一遍(重写自身也会读文件,用开关防递归)
      if (!rewriting && String(file) === manifestPath) {
        rewriting = true;
        try { writeShardedStore([planRow(registered)], 9); } finally { rewriting = false; }
      }
      return raw;
    }) as typeof fs.readFileSync);
    try {
      prewarmFinalVideo(PROJECT_ID, EPISODE);
    } finally {
      spy.mockRestore();
    }
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-manifest-swap");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("预读之后只有分片内容变了、文件名没变(日常保存的形态)→ 同样作废", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const rig = bindWithCountingReader([planRow(registered)]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    // 不经写入器,直接改一片分片的内容(文件名不变):大小变 → 指纹变
    const shardDir = path.join(projectRoot, STORE_LAYOUT_DIR, "studio-workflow", "chapters", EPISODE);
    const shard = fs.readdirSync(shardDir).find((name) => name.startsWith("agent-work-data-"))!;
    fs.appendFileSync(path.join(shardDir, shard), " ");
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-shard-only");
    expect(rig).toHaveBeenCalledTimes(2);
  });

  it("读的中途有人写盘 → 这一次不缓存(打开时照常读),不拿读了一半的结果", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    reader.mockImplementationOnce(() => {
      writeShardedStore([planRow(registered)], 4); // 读口被调的那一刻存盘被写
      return [planRow(registered)];
    });
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-racy");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("预读按「数据目录 + 项目 + 章」各记各的:本章预读过(非空读数),打开别章仍照常读、取别章的读数", async () => {
    writeVideo("exports/chapter-001/a.mp4", 10);
    writeVideo("exports/chapter-002/b.mp4", 10);
    writeShardedStore([{ ...planRow("a.mp4"), episodeId: "chapter-001" }, { ...planRow("b.mp4"), episodeId: "chapter-002" }]);
    const reader = bindWithCountingReader([planRow("a.mp4")]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    reader.mockReturnValue([{ ...planRow("b.mp4"), episodeId: "chapter-002" }]);
    await handleFinalVideoOpen(PROJECT_ID, "chapter-002", "req-prewarm-other-chapter");
    expect(reader).toHaveBeenCalledTimes(2);
    expect(versionsOf(pushes.at(-1)!).map((version) => [version.label, version.current])).toEqual([["b.mp4", true]]);
  });

  it("预读结果过了上限(10 分钟)→ 打开时照常读", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      prewarmFinalVideo(PROJECT_ID, EPISODE);
      vi.setSystemTime(Date.now() + 11 * 60 * 1000);
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-expired");
    } finally {
      vi.useRealTimers();
    }
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("旧单文件布局(未迁移)同样预读;文件变了同样作废;全程不触发布局迁移", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    const legacyStore = path.join(projectRoot, "studio-workflow-store");
    const writeLegacyStore = (file: string, mtime: Date) => {
      fs.writeFileSync(legacyStore, JSON.stringify({ state: { agentWorkData: [planRow(file)] }, version: 3 }));
      fs.utimesSync(legacyStore, mtime, mtime);
    };
    writeLegacyStore(registered, new Date(1_700_000_000_000));
    const reader = bindWithCountingReader([planRow(registered)]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-legacy-1");
    expect(reader).toHaveBeenCalledTimes(1);
    const next = writeVideo("exports/chapter-001/next.mp4", 20);
    writeLegacyStore(next, new Date(1_700_000_100_000));
    reader.mockReturnValue([planRow(next)]);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-legacy-2");
    expect(reader).toHaveBeenCalledTimes(2);
    expect(fs.existsSync(path.join(projectRoot, STORE_LAYOUT_DIR, LAYOUT_MARKER_FILE))).toBe(false);
  });

  it("存盘清单坏了:预读不抛,也不缓存(打开时照常读)——读数非空,挡住缓存的只能是清单坏掉这一条", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    fs.writeFileSync(path.join(projectRoot, STORE_LAYOUT_DIR, "studio-workflow", "manifest.json"), "{ 不是清单");
    expect(prewarmFinalVideo(PROJECT_ID, EPISODE)).toEqual({ ok: true, message: "" });
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-broken-manifest");
    expect(reader).toHaveBeenCalledTimes(2);
    expect(versionsOf(pushes.at(-1)!)[0]).toMatchObject({ label: "registered.mp4", current: true });
  });

  it("缺省读口(真读口)+ 真分片 store:预读那一步读了存盘(探针自证),预读后打开期间不读存盘里任何一个文件,登记行为当前版(目录里有比它新、但从没登记过的件也不抢),全程零写", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeVideo("exports/chapter-001/decoy-newer.mp4", 30); // 对照:预读到的要是空读数,当前版会是它
    writeShardedStore([planRow(registered)]);
    const before = snapshotTree();
    const tracker = trackStoreReads();
    try {
      prewarmFinalVideo(PROJECT_ID, EPISODE);
      // 探针自证:预读必须真读了存盘,而且读到的不只是清单——本章分片也在(只读清单也能让「个数大于 0」成立)
      expect(tracker.chapterShardReads(), "预读必须真读了本章分片(否则下面的零读取是空话)").toBeGreaterThan(0);
      tracker.clear();
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-real-reader");
      expect(tracker.storeSegments()).toEqual([]);
    } finally {
      tracker.restore();
    }
    expect(versionsOf(pushes.at(-1)!).map((version) => [version.label, version.current])).toEqual([["registered.mp4", true], ["decoy-newer.mp4", false]]);
    expect(snapshotTree()).toEqual(before);
  });

  it("受保护会话(项目开着=真实使用的形态,预读正是在项目打开之后才发的)· 真读口:照样预读命中,分片一动即作废", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeVideo("exports/chapter-001/decoy-newer.mp4", 30); // 对照:同上
    writeShardedStore([planRow(registered)]);
    const before = snapshotTree();
    const restore = protectProjectSession();
    const tracker = trackStoreReads();
    try {
      prewarmFinalVideo(PROJECT_ID, EPISODE);
      // 探针自证:预读必须真读了本章分片(否则下面的零读取是空话)
      expect(tracker.chapterShardReads()).toBeGreaterThan(0);
      tracker.clear();
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-protected-hit");
      expect(tracker.storeSegments()).toEqual([]);
      expect(versionsOf(pushes.at(-1)!).map((version) => [version.label, version.current])).toEqual([["registered.mp4", true], ["decoy-newer.mp4", false]]);
      expect(snapshotTree(), "预读与命中这一次打开全程零写").toEqual(before);
      // 日常保存的形态:分片内容变了、文件名没变 → 作废,重新读(受保护会话下写入器拒直写,这里直接改分片文件)
      fs.appendFileSync(chapterShardPath(), " ");
      tracker.clear();
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-protected-stale");
      expect(tracker.chapterShardReads()).toBeGreaterThan(0);
    } finally {
      tracker.restore();
      restore();
    }
  });

  it("受保护会话里,项目根下有删除日志(有清理没做完)→ 预读结果不能用:这种状态下读口会拒读", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    const journal = path.join(projectRoot, ".artifact-delete-journal.json");
    const restore = protectProjectSession();
    try {
      prewarmFinalVideo(PROJECT_ID, EPISODE);
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-protected-journal-control");
      expect(reader, "对照:日志出现之前是命中的").toHaveBeenCalledTimes(1);
      // 预读之后日志才出现 → 作废(日志文件本身在盯的名单里,出现即指纹变)
      fs.writeFileSync(journal, "{");
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-protected-journal-late");
      expect(reader).toHaveBeenCalledTimes(2);
      // 日志在场时预读:读口被调了,但这一次不许缓存(读口在这种状态下本来会拒读,预读到的作数不了)
      prewarmFinalVideo(PROJECT_ID, EPISODE);
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-protected-journal-present");
      expect(reader).toHaveBeenCalledTimes(4);
    } finally {
      restore();
    }
  });

  // ── 1215 独立评审第 2 轮(必改 / 边界):预读结果什么时候必须作废 ──

  it("预读过一次之后存盘读不出来了(再预读时读口回空)→ 头一回的读数作废:点击按「现在读不到」处理,与清掉缓存后直读相同", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeVideo("exports/chapter-001/decoy-newer.mp4", 30); // 对照:还拿着头一回的读数,当前版会是 registered 而不是它
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    reader.mockReturnValue([]); // 存盘变得读不出(缺省读口读失败时回空数组)
    prewarmFinalVideo(PROJECT_ID, EPISODE); // 再预读一次(重进画布)
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-evicted");
    expect(reader).toHaveBeenCalledTimes(3);
    expect(currentOf()).toEqual([["decoy-newer.mp4", true], ["registered.mp4", false]]);
  });

  it.skipIf(process.getuid?.() === 0)("预读之后有分片变得读不了(权限被收走)→ 点击时不用预读结果", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    fs.chmodSync(chapterShardPath(), 0o000);
    try {
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-unreadable");
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      fs.chmodSync(chapterShardPath(), 0o644);
    }
  });

  it("分片的编号、大小、时间都没变、只是读不了了(权限之外的原因)→ 同样不用预读结果", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    const shard = chapterShardPath();
    const accessSync = fs.accessSync;
    const spy = vi.spyOn(fs, "accessSync").mockImplementation(((file: unknown, ...rest: unknown[]) => {
      if (String(file) === shard) throw Object.assign(new Error("读不了"), { code: "EACCES" });
      return (accessSync as (...args: unknown[]) => unknown)(file, ...rest);
    }) as typeof fs.accessSync);
    try {
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-unreadable-quiet");
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("判完旧布局、取整份指纹之前,布局标记才出现(那一刻布局迁移了):读口走的是分片,名单却还是旧布局的 → 不缓存;之后分片登记更新,点击取到新读数", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    const current = writeVideo("exports/chapter-001/current.mp4", 20);
    writeShardedStore([planRow(registered)]);
    const markerPath = path.join(projectRoot, STORE_LAYOUT_DIR, LAYOUT_MARKER_FILE);
    fs.rmSync(markerPath); // 分片已在盘上、标记还没落:冒充「还没迁移」
    const reader = bindWithCountingReader([planRow(registered)]);
    const existsSync = fs.existsSync;
    let migrated = false;
    const spy = vi.spyOn(fs, "existsSync").mockImplementation(((file: unknown) => {
      const present = (existsSync as (...args: unknown[]) => boolean)(file);
      // 名单判完「旧布局」、还没取整份指纹的那一刻,布局迁移落下标记
      if (!migrated && String(file) === markerPath && !present) {
        migrated = true;
        fs.writeFileSync(markerPath, JSON.stringify({ migratedAt: "2026-11-01T00:00:00.000Z", version: 1 }));
      }
      return present;
    }) as typeof fs.existsSync);
    try {
      prewarmFinalVideo(PROJECT_ID, EPISODE);
    } finally {
      spy.mockRestore();
    }
    expect(migrated, "注入点必须真的触发过").toBe(true);
    reader.mockReturnValue([planRow(current)]);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-marker-switch");
    expect(reader).toHaveBeenCalledTimes(2);
    expect(currentOf()).toEqual([["current.mp4", true], ["registered.mp4", false]]);
  });

  /** 与清单等长的另一份(登记名改了一个字母):读口读到的 / 盘上换成的是它 */
  const otherManifest = () => {
    const raw = fs.readFileSync(manifestPathOf(), "utf8");
    const other = raw.replace("chapters/", "chApters/");
    if (other === raw) throw new Error("夹具清单里没有 chapters/ 登记项,换不成另一份");
    return { raw, other };
  };

  it("读的中途清单被原地改写、又改回原文(修改时间也调回去:编号、大小、修改时间全都一样)→ 不缓存", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    const { raw, other } = otherManifest();
    // 修改时间先定成整毫秒的时刻,改写之后调回同一个值(恢复工具保留修改时间的形态)
    const stamp0 = new Date(1_700_000_000_000);
    fs.utimesSync(manifestPathOf(), stamp0, stamp0);
    reader.mockImplementationOnce(() => {
      fs.writeFileSync(manifestPathOf(), other);
      fs.utimesSync(manifestPathOf(), stamp0, stamp0);
      fs.writeFileSync(manifestPathOf(), raw);
      fs.utimesSync(manifestPathOf(), stamp0, stamp0);
      return [planRow(registered)];
    });
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-manifest-restored-in-place");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("读的中途清单原件被挪走、换上另一份、又把原件挪回(编号与修改时间都是原件的)→ 不缓存", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    const { other } = otherManifest();
    const aside = `${manifestPathOf()}.aside`;
    reader.mockImplementationOnce(() => {
      fs.renameSync(manifestPathOf(), aside);
      fs.writeFileSync(manifestPathOf(), other);
      fs.renameSync(aside, manifestPathOf());
      return [planRow(registered)];
    });
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-manifest-restored-by-rename");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("读口读清单的那一刻拿到的不是列文件时那一份(清单在读口眼里变过又变回)→ 不缓存:名单只能出自列文件时读到的那一份", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    const { other } = otherManifest();
    let lying = false;
    const readFileSync = fs.readFileSync;
    const spy = vi.spyOn(fs, "readFileSync").mockImplementation(((file: unknown, ...rest: unknown[]) => {
      const raw = (readFileSync as (...args: unknown[]) => unknown)(file, ...rest);
      return lying && String(file) === manifestPathOf() ? other : raw;
    }) as typeof fs.readFileSync);
    try {
      reader.mockImplementationOnce(() => { lying = true; return [planRow(registered)]; });
      prewarmFinalVideo(PROJECT_ID, EPISODE);
    } finally {
      spy.mockRestore();
    }
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-manifest-lied");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("预读之后受保护状态变了(项目关掉又打开=保护身份换人)→ 预读结果不能用;反方向同样", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    const canonical = fs.realpathSync(projectRoot);
    const keepRoot = () => setProjectLocationResolver(() => canonical); // 两个阶段项目根的解析结果一样,变的只有保护身份
    keepRoot();
    try {
      prewarmFinalVideo(PROJECT_ID, EPISODE); // 未受保护时预读
      const restoreProtected = protectProjectSession();
      try {
        await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-then-protected");
        expect(reader, "未受保护时预读的,受保护之后不能用").toHaveBeenCalledTimes(2);
      } finally {
        restoreProtected();
        keepRoot();
      }
      const restoreAgain = protectProjectSession();
      try {
        prewarmFinalVideo(PROJECT_ID, EPISODE); // 受保护时预读
      } finally {
        restoreAgain();
        keepRoot();
      }
      await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-then-unprotected");
      expect(reader, "受保护时预读的,保护撤掉之后不能用").toHaveBeenCalledTimes(4);
    } finally {
      setProjectLocationResolver(null);
    }
  });

  it("项目根下有保存日志没结清(有保存做到一半)→ 预读不缓存:这种状态下读口会拒读", async () => {
    const registered = writeVideo("exports/chapter-001/registered.mp4", 10);
    writeShardedStore([planRow(registered)]);
    const reader = bindWithCountingReader([planRow(registered)]);
    fs.writeFileSync(path.join(projectRoot, ".studio-workflow-save-journal.json"), "{");
    prewarmFinalVideo(PROJECT_ID, EPISODE);
    await handleFinalVideoOpen(PROJECT_ID, EPISODE, "req-prewarm-save-journal");
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("运行时未装配=预读抛可读错;章 id 带路径分隔符 / 来源项目为空=拒", () => {
    expect(() => prewarmFinalVideo(PROJECT_ID, "../etc")).toThrow(/章/);
    expect(() => prewarmFinalVideo("  ", EPISODE)).toThrow(/缺来源项目\/章节/);
    resetFinalVideoRuntimeForTests();
    expect(() => prewarmFinalVideo(PROJECT_ID, EPISODE)).toThrow(/未装配/);
  });
});
