// @vitest-environment jsdom
/**
 * 工作台打开全链契约(1201 评审修订 P0/验证缺口):真 loader(workbench-loader.js 缺省真桥)+ 真宿主
 * (main-workbench-chapter.handleWorkbenchBridgeAction,只 mock electron/重装配件)+ sidecar 数据面
 * (语义逐条移植自 apps/backend/comfyui/bridge_actions.py 的 JS 桩,经真 fetch 调用面)。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/workbench-chapter/
 *
 * 为什么要有这一件:此前节点包例用假桥、宿主例用源码正则,两边的「我以为的接口」对不上真 sidecar——
 * loader 把 submit() 的入队回执 {id,kind,duplicate} 当宿主结果判 ok,回执没有 ok → 生产缺省桥下每次打开
 * 都被判成拒答,而宿主照常建会话暂存;单元例全绿。本件把三方接在同一条真调用链上:
 *   loader POST actions → 队列 → 渲染层消费(ComfyCanvasStudio HEAD:282-293 同形:bridgeAction(note=item.note)
 *   → toast.info(reply.message) → ack)→ 宿主 handleWorkbenchOpen → POST workbench/context → loader GET 轮询
 *   (只认本次 openId)→ postMessage 给页面。
 *
 * 钉面:
 *  E1 缺素材章:页面收到 open-failed=宿主拒答原文(逐条清单+处置);渲染层拿到 {ok:false,清单}
 *  E2 紧接着重开素材齐全章:旧拒答暂存不被误读;页面收到上下文+openId;白名单 2 视频+5 音频,
 *     capability URL 经真 MediaBridgeServer 真可取
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MediaBridgeServer } from "@rendering/plugins/remotion/media-bridge/media-bridge-server";
import { makeChapterAudioBindingV2, makeChapterManifestV2 } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";

const h = vi.hoisted(() => ({ dataRoot: "", stored: null as unknown }));
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));
// 与 loader 缺省 BRIDGE_URL 同值(workbench-loader.js:BRIDGE_URL 兜底 127.0.0.1:17595)
vi.mock("@rendering/plugins/image_gen/image-gen-runtime-controller", () => ({ LOCAL_IMAGE_BASE_URL: "http://127.0.0.1:17595" }));
vi.mock("../../../electron/ipc/files/file-storage-ipc", () => ({ withFileStorageMutationLock: (_p: string, fn: () => unknown) => fn() }));
vi.mock("../../../electron/ipc/studio/remotion-studio-ipc", () => ({ broadcastRemotionStudioEditingUpdated: vi.fn() }));
vi.mock("../../../electron/main/main-hosted-studio", () => ({ disposeHostedStudio: async () => undefined }));
vi.mock("../../../electron/main/main-paths", () => ({ getDataDir: () => h.dataRoot }));
vi.mock("../../../electron/main/main-chapter-projection", () => ({
  isRecord: (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value),
  readEditingProjectSnapshot: async () => h.stored,
  readRemotionCurrentShotSlots: async () => [],
}));

import {
  bindWorkbenchChapterRuntime,
  handleWorkbenchBridgeAction,
  resetWorkbenchChapterSessionForTests,
} from "../../../electron/main/main-workbench-chapter";

// 节点包是 JS(无 .d.ts):压 TS7016;loader 的 BRIDGE_URL/令牌在模块加载时从 window 读一次,先设再动态 import
(window as unknown as Record<string, string>).MY_BRIDGE_TOKEN = "test-token";
// @ts-expect-error 节点包 JS 件(无 .d.ts)
const loader = await import("../../../../backend/comfyui/my_nodes/web/workbench-loader.js");
// @ts-expect-error 节点包 JS 件(无 .d.ts)
const overlay = await import("../../../../backend/comfyui/my_nodes/web/stage-ui/overlay.js");

const PROJECT_ID = "project-a";
const CHAPTER_ID = "chapter-001";
const sha = (digit: number) => String(digit).repeat(64);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until<T>(probe: () => T | undefined, label: string, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = probe();
    if (value !== undefined) return value;
    await sleep(50);
  }
  throw new Error(`等不到:${label}`);
}

type ActionItem = { id: number; kind: string; submittedAt: number; originProjectId: string; originEpisodeId: string; note?: string };

/** sidecar 数据面桩:逐条移植 bridge_actions.py(submit:81-115 / list_since:118-121 / ack:124-135 /
 *  stash_workbench_context:154-173 / read_workbench_context:190-199)与 image_gen/server.py:1107-1155 的路由语义。 */
function sidecarEmulator() {
  const state = { actions: [] as ActionItem[], nextId: 1, queueId: "q-open-chain", context: null as Record<string, unknown> | null };
  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = String(init?.method ?? "GET").toUpperCase();
    const payload = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
    if (method === "POST" && url.pathname === "/comfy/bridge/actions") {
      const item: ActionItem = {
        id: state.nextId++, kind: String(payload.kind ?? ""), submittedAt: Date.now(),
        originProjectId: String(payload.originProjectId ?? ""), originEpisodeId: String(payload.originEpisodeId ?? ""),
      };
      const note = String(payload.note ?? "").trim();
      if (note) item.note = note;
      state.actions.push(item);
      // 入队回执——没有 ok/message:这就是 loader 此前误当「宿主结果」的那个回包
      return respond(200, { id: item.id, kind: item.kind, duplicate: false });
    }
    if (method === "GET" && url.pathname === "/comfy/bridge/actions") {
      const cursor = Number(url.searchParams.get("cursor") ?? "0");
      return respond(200, { cursor, queueId: state.queueId, items: state.actions.filter((item) => item.id > cursor).map((item) => ({ ...item })) });
    }
    if (method === "POST" && url.pathname === "/comfy/bridge/actions/ack") {
      if (payload.queueId !== state.queueId || !Array.isArray(payload.ids)) return respond(200, { deleted: 0, ackMode: "exact" });
      const before = state.actions.length;
      const ids = new Set<number>(payload.ids as number[]);
      state.actions = state.actions.filter((item) => !ids.has(item.id));
      return respond(200, { deleted: before - state.actions.length, ackMode: "exact" });
    }
    if (method === "POST" && url.pathname === "/comfy/bridge/workbench/context") {
      const missing = ["originProjectId", "originEpisodeId", "baseRevision", "chapterProject", "mediaUrls", "updatedAt"].filter((key) => !(key in payload));
      if (missing.length) return respond(400, { error: `工作台上下文缺字段: ${missing.join("/")}`, status: 400 });
      const project = payload.chapterProject as Record<string, unknown> | undefined;
      if (String(project?.projectId ?? "") !== String(payload.originProjectId) || String(project?.episodeId ?? "") !== String(payload.originEpisodeId)) {
        return respond(400, { error: "工作台上下文的章节工程与来源项目/章不一致", status: 400 });
      }
      state.context = { ...payload };
      return respond(200, { stashed: true });
    }
    if (method === "GET" && url.pathname === "/comfy/bridge/workbench") {
      if (!state.context) return respond(404, { error: "工作台上下文未暂存(先从节点打开工作台)", status: 404 });
      return respond(200, { ...state.context });
    }
    throw new Error(`sidecar 桩未预料的请求 ${method} ${url.pathname}`);
  });
  return { fetchImpl, state };
}

describe("工作台打开全链:真 loader + 真宿主 + sidecar 数据面(bridge_actions.py 语义)", () => {
  let tmp: string;
  let clipFiles: string[];
  let sidecar: ReturnType<typeof sidecarEmulator>;
  let realFetch: typeof globalThis.fetch;
  let toasts: Array<{ message: string; kind: string }>;
  let pagePosted: Array<Record<string, unknown>>;
  let rendererToasts: string[];
  let host: { open: (input: { projectId: string; episodeId: string }) => boolean; close: () => boolean };

  /** 渲染层消费(ComfyCanvasStudio HEAD:282-293 同形):取队列 → bridgeAction(note=item.note) → toast.info → ack */
  const consumeAsRenderer = async () => {
    const list = (await (await fetch("http://127.0.0.1:17595/comfy/bridge/actions?cursor=0")).json()) as { queueId: string; items: ActionItem[] };
    const item = list.items.find((entry) => entry.kind === "workbench-open");
    if (!item) return undefined;
    const reply = await handleWorkbenchBridgeAction({
      kind: item.kind, note: item.note || "", originProjectId: item.originProjectId, originEpisodeId: item.originEpisodeId,
    }) as { ok: boolean; message: string };
    if (reply?.message) rendererToasts.push(`info:${reply.message}`);
    await fetch("http://127.0.0.1:17595/comfy/bridge/actions/ack", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ queueId: list.queueId, ids: list.items.map((entry) => entry.id) }),
    });
    return { item, reply };
  };

  /** 从节点按钮视角打开(真 loader 缺省宿主=真桥),再等动作进队列后按渲染层同形消费 */
  const openFromNode = async () => {
    toasts = [];
    pagePosted = [];
    rendererToasts = [];
    document.body.innerHTML = "";
    const created = loader.createWorkbenchHost({
      overlay: { open: overlay.open, close: overlay.close, state: overlay.state },
      feedback: { toast: (message: string, options?: { kind?: string }) => toasts.push({ message, kind: options?.kind ?? "" }) },
    }) as typeof host;
    host = created;
    expect(created.open({ projectId: PROJECT_ID, episodeId: CHAPTER_ID })).toBe(true);
    const iframe = document.querySelector("iframe[data-my-workbench]") as HTMLIFrameElement;
    iframe.contentWindow!.addEventListener("message", (event) => pagePosted.push(event.data as Record<string, unknown>));
    // 页面就绪握手(bridge.ts:挂好监听即回声 ready)
    window.dispatchEvent(new MessageEvent("message", { source: iframe.contentWindow, data: { source: "manying-workbench-page", type: "ready" } }));
    let consumed: Awaited<ReturnType<typeof consumeAsRenderer>> | undefined;
    for (let i = 0; i < 40 && !consumed; i += 1) {
      await sleep(100);
      consumed = await consumeAsRenderer().catch(() => undefined);
    }
    if (!consumed) throw new Error("动作始终没进 sidecar 队列");
    return consumed as { item: ActionItem; reply: { ok: boolean; message: string } };
  };

  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wb-open-chain-"));
    h.dataRoot = tmp;
    const clipDir = path.join(tmp, "clips");
    fs.mkdirSync(clipDir, { recursive: true });
    clipFiles = [1, 2].map((i) => {
      const file = path.join(clipDir, `s0${i}.mp4`);
      fs.writeFileSync(file, "mp4");
      return file;
    });
    h.stored = {
      schemaVersion: 1, id: `editing-${CHAPTER_ID}-workbench`, projectId: PROJECT_ID, episodeId: CHAPTER_ID, name: "x", revision: 27,
      sourceSnapshotHash: "a".repeat(64), createdBy: "auto", manuallyEdited: false, stale: false,
      renderSettings: { fps: 30, width: 1920, height: 1080, codec: "h264", subtitleMode: "none", loudnessLufs: -16, truePeakDbtp: -1 },
      tracks: [], clips: clipFiles.map((file, index) => ({
        id: `c${index}`, trackId: "t-video", name: `镜头 ${index + 1}`,
        source: { kind: "storyboardVideo", path: file, evidence: {} },
        startUs: 0, durationUs: 1_000_000, trimStartUs: 0, speed: 1, volume: 1, muted: false,
      })),
      transitions: [], effects: [], proposals: [], createdAt: 1, updatedAt: 1,
    };
    // 章 manifest 与 5 条音频落盘(宿主缺省读法:<项目根>/remotion/chapters/<章>.json)
    const manifest = await makeChapterManifestV2();
    const bindings = [];
    for (let i = 1; i <= 5; i += 1) {
      bindings.push(await makeChapterAudioBindingV2({
        bindingId: `bgm-${CHAPTER_ID}-seg${i}`, sourceFingerprint: sha(i),
        chapterStartUs: (i - 1) * 45_000_000, durationUs: 45_000_000, sourceDurationUs: 50_000_000,
      }));
    }
    const projectRoot = path.join(tmp, "_p", PROJECT_ID);
    fs.mkdirSync(path.join(projectRoot, "remotion", "chapters"), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, "remotion", "chapters", `${CHAPTER_ID}.json`), JSON.stringify({ ...manifest, sharedAudioBindings: bindings }));
    for (let i = 1; i <= 5; i += 1) {
      const file = path.join(projectRoot, "remotion", "audio", CHAPTER_ID, "shared", "bgm", `${sha(i)}.wav`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, "RIFF....WAVEfmt ");
    }
    sidecar = sidecarEmulator();
    realFetch = globalThis.fetch; // 媒体桥 capability URL 要走真 fetch(桩只管 sidecar 路由)
    vi.stubGlobal("fetch", sidecar.fetchImpl);
    bindWorkbenchChapterRuntime({ getControlToken: () => "test-token", media: new MediaBridgeServer() });
  });
  afterAll(() => {
    resetWorkbenchChapterSessionForTests();
    vi.unstubAllGlobals();
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  afterEach(() => {
    overlay.close(loader.WORKBENCH_LAYER_ID, { force: true });
  });

  it("E1 缺素材章:loader 入队(回执无 ok,不得判拒)→ 渲染层消费 → 宿主拒答 → 暂存 openFailed → loader 轮询取 → 页面收到拒答原文", async () => {
    fs.rmSync(clipFiles[1]!);
    const { item, reply } = await openFromNode();
    // 先钉 P0 症状面:页面收到的说明必须是宿主的拒答清单原文(修前=「宿主拒绝了打开工作台的请求」)
    const failed = await until(() => pagePosted.find((m) => m.type === "open-failed"), "页面 open-failed") as { message: string };
    expect(reply.ok).toBe(false);
    expect(failed.message).toBe(reply.message);
    expect(failed.message).toMatch(/本章有 1\/2 条素材盘上不存在或为空,工作台无法打开/);
    expect(failed.message).toContain("处置:");
    expect(item.note).toMatch(/^wb-open-/);
    expect(pagePosted.some((m) => m.type === "context")).toBe(false);
    expect(rendererToasts).toEqual([`info:${reply.message}`]);
    expect(toasts.filter((t) => t.kind === "error").map((t) => t.message)).toEqual(["工作台未能打开:原因见工作台内说明"]);
    // 宿主发的暂存载荷过了 sidecar 形状校验(桩与 bridge_actions.stash_workbench_context 同判据)
    expect(sidecar.state.context).toMatchObject({ openId: item.note, openFailed: { message: reply.message }, mediaUrls: [] });
  });

  it("E2 紧接着重开素材齐全章:旧拒答暂存不被误读;页面收到上下文+openId;白名单 2 视频+5 音频,capability URL 真可取", async () => {
    fs.writeFileSync(clipFiles[1]!, "mp4");
    const { item, reply } = await openFromNode();
    expect(reply.ok).toBe(true);
    const context = await until(() => pagePosted.find((m) => m.type === "context")?.context as Record<string, unknown> | undefined, "页面 context") as Record<string, unknown>;
    expect(context.openId).toBe(item.note);
    expect(pagePosted.some((m) => m.type === "open-failed")).toBe(false);
    expect(rendererToasts).toEqual(["info:工作台上下文已就绪(revision 基线 27)"]);
    const mediaUrls = context.mediaUrls as Array<{ kind: string; label: string; url: string }>;
    expect(mediaUrls.filter((m) => m.kind === "video").map((m) => m.label)).toEqual(["镜头 1", "镜头 2"]);
    expect(mediaUrls.filter((m) => m.kind === "audio").map((m) => m.label)).toEqual(["背景音乐 1", "背景音乐 2", "背景音乐 3", "背景音乐 4", "背景音乐 5"]);
    // 真 MediaBridgeServer:音频 capability URL 经真 HTTP 可取,带 Range 支持
    const audio = mediaUrls.find((m) => m.kind === "audio")!;
    const served = await realFetch(audio.url);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("audio/wav");
    expect(served.headers.get("accept-ranges")).toBe("bytes");
    expect(toasts).toEqual([]);
  });
});
