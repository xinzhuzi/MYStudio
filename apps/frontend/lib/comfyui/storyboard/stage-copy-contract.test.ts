import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { buildProductionFlowModel } from "@/components/panels/studio/workflow-node-model";
import { mapProductionFlowNodesToStagePayloads } from "@/components/panels/comfyui/comfy-canvas/stage-payload-map";
import { buildStudioFlowData } from "@/lib/studio/studio-flow-data";
import type { StoryboardItem } from "@/types/studio";
import type { RemotionStudioEnsureSessionReply } from "@/electron/ipc/studio/remotion-studio-ipc";
import type { RemotionStudioRenderQueueBridge } from "@rendering/plugins/remotion/studio";
import { buildStageNodePayload } from "./storyboard-pipeline-comfy";

const web = "backend/comfyui/my_nodes/web";
const studio = "frontend/components/panels/studio";
const canvas = "frontend/components/panels/comfyui/comfy-canvas";
const main = "frontend/electron/main";
const hostFiles = [
  `${studio}/index.tsx`,
  `${canvas}/ComfyCanvasStudio.tsx`,
  `${canvas}/comfy-canvas-bridge-actions.ts`,
  `${studio}/image-workflow/use-storyboard-h3-video-batch.ts`,
  "frontend/lib/comfyui/h3/h3-orphan-importer.ts",
  `${main}/main-final-video-pure.ts`,
  `${main}/main-final-video.ts`,
  `${main}/main-workbench-chapter.ts`,
  // 1210 P5(甲-10):装机版 Remotion Studio 那句的宿主落在这件(主进程 ensureSession 包装入口拒)
  `${main}/main-hosted-studio.ts`,
  // 1226 分镜视频渲染失败提示(任务 render-failure-notice):归并提示与整章路径首报的宿主
  `${studio}/remotion-batch-failure.ts`,
  `${studio}/chapter-auto-video-utils.ts`,
];

// The parser distinguishes comments from URLs and comment-like text in strings.
function withoutComments(file: string, source = readFileSync(resolve(file), "utf8")) {
  return ts.createPrinter({ removeComments: true }).printFile(
    ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true),
  );
}

const positiveHostCopy: Array<[string, string[]]> = [
  [`${main}/main-final-video-pure.ts`, ["更多 › 生成视频草稿"]],
  [`${main}/main-final-video.ts`, [";另有上一版「"]],
  [`${studio}/index.tsx`, ["暂无预看成片:请先在后期制作工作台「导出成片」", "更多 › 生成视频草稿"]],
  [`${studio}/index.tsx`, ["组已出的 H3 视频不属于本章分镜,未导入"]],
  [`${studio}/index.tsx`, ["没有已出但还没挂到分镜上的 H3 视频"]],
  [`${studio}/index.tsx`, ["条 H3 视频为候选(未逐一验播)", ",跳过 ${skipped} 条"]],
  [`${studio}/index.tsx`, ["项目文件桥不可用(把 H3 视频挂回分镜只能在桌面应用里做)"]],
  [`${studio}/index.tsx`, ["没有挂回:媒体库里还没挂到分镜上的视频(", "条)与待挂的分镜(", "镜)条数对不上,不硬配"]],
  [`${studio}/index.tsx`, ["已把 ${landed} 镜挂回分镜", "镜条件不符跳过", "镜本来就有视频"]],
  [`${studio}/index.tsx`, ['"出片未在运行"']],
  ["frontend/lib/comfyui/h3/h3-orphan-importer.ts", ["项目文件桥不可用(导入已出的 H3 视频只能在桌面应用里做)"]],
  ["frontend/lib/comfyui/h3/h3-orphan-importer.ts", ["H3 视频目录列举失败"]],
  [`${studio}/image-workflow/use-storyboard-h3-video-batch.ts`, ["`出片:${queue.length} 镜可出片"]],
  [`${studio}/image-workflow/use-storyboard-h3-video-batch.ts`, ["`出片完成:${done} 镜已出片待审,请走工作台『视频人审』区逐镜通过"]],
  [`${studio}/image-workflow/use-storyboard-h3-video-batch.ts`, ["`出片全部失败(${failed} 镜),详见控制台与失败清单"]],
  [`${studio}/image-workflow/use-storyboard-h3-video-batch.ts`, ["本轮无可出片镜:${orphanSkipCount} 镜之前已出过视频,跳过(候选可走版本对查看)"]],
  [`${studio}/image-workflow/use-storyboard-h3-video-batch.ts`, [",${orphanSkipCount} 镜之前已出过视频,跳过"]],
  [`${studio}/image-workflow/use-storyboard-h3-video-batch.ts`, ["出视频时自动带配音,各镜用的素材:"]],
  [`${canvas}/comfy-canvas-bridge-actions.ts`, ["Remotion Studio 仅在桌面应用中可用"]],
  [`${canvas}/comfy-canvas-bridge-actions.ts`, ["本章还没有可编辑的修订版"]],
  [`${main}/main-workbench-chapter.ts`, ["文件不存在"]],
  [`${main}/main-workbench-chapter.ts`, ["条素材文件不存在或为空,工作台无法打开:"]],
  [`${main}/main-workbench-chapter.ts`, ["条章共享音频文件缺失,已跳过:"]],
  // 1210 P5(甲-9):拒空态处置句去内部词(slot 输出)
  [`${main}/main-workbench-chapter.ts`, ["处置:在产品里重新出本章的分镜视频,或改用素材齐全的章节。"]],
  // 1210 P5(甲-10):装机版 Remotion Studio 说人话的那句(与节点悬停句同一个说法)
  [`${main}/main-hosted-studio.ts`, ["Remotion Studio 安装版暂不可用"]],
  // 1226 分镜视频渲染失败提示(任务 render-failure-notice):提示只说人话(渲染浏览器那一种原因与
  // 设置页同一个说法),指路指向真在的键——单镜详情的「重试分镜」、设置分区里的「下载」。「其它原因」
  // 指向诊断日志并写明怎么打开:装机版的开发者工具入口是关的,「详见控制台」是走不通的指路。
  // 这一批真渲过的,指路多一条「再点一次生成视频草稿」(1226 起队列入队时把同身份的失败任务按重试重新排队);
  // 没有重新渲染的那批不提它。
  [`${studio}/remotion-batch-failure.ts`, ["Headless Shell 缓存与当前 Remotion 版本不匹配，需要手动更新", "没有与当前 Remotion 版本匹配的 Headless Shell，需要先下载", "其它原因，报错原文见诊断日志"]],
  [`${studio}/remotion-batch-failure.ts`, ["分镜视频渲染失败：", "分镜视频没有重新渲染，仍是失败状态：", "最近一次失败的原因：", "原因：", " 镜", "没能读到失败原因。"]],
  [`${studio}/remotion-batch-failure.ts`, ["诊断日志在 设置 › 开发 里，点「打开文件夹」就能看到。", "已失败的分镜可以再点一次「生成视频草稿」，或在该镜的「单镜详情」点「重试分镜」", "已失败的分镜要在各镜的「单镜详情」点「重试分镜」才会重新渲染", "到 设置 › 本地配置 › 视频生产 里点「下载」后，", "去更新", "去下载"]],
  // 整章路径的首报不再带任务号哈希(用户取消的分镜单独说)
  [`${studio}/chapter-auto-video-utils.ts`, ["Remotion 分镜没有渲染成功（", "分镜已取消"]],
];

describe("WP-9 命名与空态契约", () => {
  it("两路构建器的载荷不泄漏内部词或旧入口", () => {
    const storyboards: StoryboardItem[] = [{
      id: "shot-1", episodeId: "chapter-1", index: 1, trackKey: "track-1",
      trackId: "track-1", duration: 5, prompt: "雨夜", videoDesc: "雨夜",
      assetIds: [], state: "ready",
    }];
    for (const shots of [[], storyboards]) {
      const input = {
        episodeId: "chapter-1", agentWorkData: [], entityExtractions: [],
        scriptPlans: [], storyboards: shots, productionTracks: [], videoCandidates: [],
      };
      const production = mapProductionFlowNodesToStagePayloads(buildProductionFlowModel(input).nodes);
      const fallback = buildStageNodePayload({
        ...input, novelChapters: [], flowData: buildStudioFlowData(input),
      });
      for (const payloads of [production, fallback]) {
        const text = JSON.stringify(payloads);
        for (const forbidden of [
          "Remotion 单镜生产", "Remotion renderer", "原生 Remotion Studio",
          "等待 ChapterVideo", "ChapterVideo ·", "Studio Timeline", "个分镜 MP4",
          "一键生成所有视频", "打开预看成片", "H3 出片·", "存量回流", "盘上 H3",
        ]) expect(text).not.toContain(forbidden);
        expect(payloads.find((item) => item.key === "remotionProduction")?.description)
          .toBe("给本章每个分镜各出一条视频,带配音和音效。");
        expect(payloads.find((item) => item.key === "workbench")?.description)
          .toBe("摆本章的镜头、配音、字幕和音乐,导出章节成片;也可改用 Remotion Studio。");
      }
    }
  });

  it("画布文案无旧指路,保留产品名,三型空态直接渲染新句", async () => {
    const files = [
      "stage-node.js", "stage-canvas.js", "sidebar.js", "sidebar-chrome.js", "bridge-action.js",
      ...readdirSync(resolve(web, "stage-ui"))
        .filter((file) => file.endsWith(".js") && !file.includes(".test."))
        .map((file) => `stage-ui/${file}`),
    ];
    const text = files.map((file) => withoutComments(`${web}/${file}`)).join("\n");
    for (const forbidden of [
      "详情进分镜面板", "打开漫影分镜面板", "关闭(右下角", "9999 说明节点缺席",
      "在画布内打开本章的原生 Remotion Studio",
    ]) expect(text).not.toContain(forbidden);
    for (const product of ["H3", "Remotion Studio"]) expect(text).toContain(product);
    expect(withoutComments(`${web}/human-review-gate.js`)).toContain("导演台当章有");
    expect(text).toContain("这个画布没有带速查说明");
    for (const [file, payloads, copy] of [
      ["storyboard-table.js", [{}, { previewLines: ["暂无分镜表"] }], "还没有分镜表 · 点「生成分镜表」"],
      ["storyboard-panel.js", [{}], "还没有分镜 · 先到「分镜表」节点点「生成分镜表」"],
      ["shot-production.js", [{}], "本章还没有可出视频的分镜"],
    ] as const) {
      const { default: ui } = await import(resolve(web, "stage-ui", file)) as {
        default: { render: (payload: object) => string };
      };
      for (const payload of payloads) expect(ui.render(payload)).toContain(copy);
    }
  });

  it("剥注释保留字符串里的双斜线", () => {
    const source = withoutComments("fixture.ts", '/* 旧词 */ const url = "https://例子/盘上"; // 注释\nconst label = `H3 // 视频`;');
    expect(source).not.toContain("旧词");
    expect(source).not.toContain("注释");
    expect(source).toContain("https://例子/盘上");
    expect(source).toContain("H3 // 视频");
  });

  it("宿主八件闭集无旧词,定值表每行的新句都在", () => {
    const sources = new Map(hostFiles.map((file) => [file, withoutComments(file)]));
    for (const [file, text] of sources) {
      for (const forbidden of [
        "盘上", "存量回流", "存量配对", "政策不符", "原生 Remotion Studio",
        "H3 出片", "一键生成所有视频", "打开预看成片", "可编辑 revision",
      ]) expect(text, `${file}: ${forbidden}`).not.toContain(forbidden);
    }
    for (const [file, snippets] of positiveHostCopy) {
      for (const snippet of snippets) expect(sources.get(file), file).toContain(snippet);
    }
  });
});

// ── 1210 P5(甲-10):装机版 Remotion Studio 在主进程入口拒答 ─────────────────────
// 主进程 ensureSession 包装入口判 app.isPackaged:装机版直接给说人话的那句(经既有 IPC 包装成
// {status:"failed", message} 透出),不读盘、不建投影、不建会话;开发版不走这一句,照旧走到
// 读盘建投影。本件其余例只扫源码文本;这一例真装主进程件(electron 与重依赖全桩,零真盘)。
const PACKAGED_STUDIO_MESSAGE = "Remotion Studio 安装版暂不可用";
const HOSTED_STUDIO_MOCK_PATHS = [
  "electron",
  "@rendering/plugins/remotion/studio",
  "@rendering/plugins/remotion/media-bridge/media-bridge-server",
  "@/electron/ipc/files/file-storage-ipc",
  "@/electron/main/main-paths",
  "@/electron/main/main-chapter-projection",
] as const;

describe("1210 P5(甲-10):装机版 Remotion Studio 在主进程入口拒答", () => {
  it("装机版:ensureSession 包装入口直接给说人话的那句,不读盘建投影;开发版不走这一句", async () => {
    const ipcMain = { handle: vi.fn(), removeHandler: vi.fn() };
    const fake = {
      isPackaged: true,
      assertProjectCanEnsure: vi.fn(),
      loadChapterStudioProjection: vi.fn(async () => { throw new Error("不应读盘建投影"); }),
    };
    vi.doMock("electron", () => ({
      ipcMain,
      BrowserWindow: { getAllWindows: () => [] },
      app: { get isPackaged() { return fake.isPackaged; } },
    }));
    vi.doMock("@rendering/plugins/remotion/studio", () => ({
      RemotionStudioService: class {
        assertProjectCanEnsure(projectId: string) { fake.assertProjectCanEnsure(projectId); }
      },
      RemotionStudioRenderQueueBridge: class {},
      buildMinimalRemotionStudioStartOptions: () => { throw new Error("不应建启动选项"); },
      generateChapterStudioProjection: () => { throw new Error("不应生成投影"); },
      watchChapterStudioProjection: () => ({ close: () => undefined }),
    }));
    vi.doMock("@rendering/plugins/remotion/media-bridge/media-bridge-server", () => ({
      MediaBridgeServer: class { async listen() { throw new Error("不应起媒体桥"); } },
    }));
    vi.doMock("@/electron/ipc/files/file-storage-ipc", () => ({
      withFileStorageMutationLock: (_path: string, run: () => unknown) => run(),
    }));
    vi.doMock("@/electron/main/main-paths", () => ({ getDataDir: () => "/tmp/p5-unused" }));
    vi.doMock("@/electron/main/main-chapter-projection", () => ({
      isRecord: (value: unknown) => typeof value === "object" && value !== null,
      loadChapterStudioProjection: fake.loadChapterStudioProjection,
      readEditingProjectSnapshot: vi.fn(),
    }));
    try {
      const { bindHostedStudioRuntime } = await import("@/electron/main/main-hosted-studio");
      const { REMOTION_STUDIO_ENSURE_SESSION_CHANNEL } = await import("@/electron/ipc/studio/remotion-studio-ipc");
      const registered = ipcMain.handle.mock.calls
        .filter(([channel]) => channel === REMOTION_STUDIO_ENSURE_SESSION_CHANNEL);
      expect(registered).toHaveLength(1);
      const ensureSession = registered[0]?.[1] as
        (event: unknown, payload: unknown) => Promise<RemotionStudioEnsureSessionReply>;
      const request = { projectId: "project-a", chapterId: "chapter-001", revision: 3 };
      // 装机版:入口即拒,给的那句与节点悬停句同一个说法;不碰会话服务、不读盘建投影
      fake.isPackaged = true;
      await expect(ensureSession({}, request)).resolves.toMatchObject({ status: "failed", message: PACKAGED_STUDIO_MESSAGE });
      expect(fake.assertProjectCanEnsure).not.toHaveBeenCalled();
      expect(fake.loadChapterStudioProjection).not.toHaveBeenCalled();
      // 开发版:不走这一句,照旧走到读盘建投影那一步
      fake.isPackaged = false;
      bindHostedStudioRuntime({} as RemotionStudioRenderQueueBridge);
      const devReply = await ensureSession({}, request);
      expect(devReply).toMatchObject({ status: "failed" });
      expect(devReply).not.toMatchObject({ message: PACKAGED_STUDIO_MESSAGE });
      expect(fake.assertProjectCanEnsure).toHaveBeenCalledTimes(1);
      expect(fake.assertProjectCanEnsure).toHaveBeenCalledWith("project-a");
      expect(fake.loadChapterStudioProjection).toHaveBeenCalledTimes(1);
      expect(fake.loadChapterStudioProjection).toHaveBeenCalledWith(request);
    } finally {
      for (const path of HOSTED_STUDIO_MOCK_PATHS) vi.doUnmock(path);
    }
  });
});
