/**
 * 工作台页面桥(P3):与宿主 loader(workbench-loader.js,父页)的 postMessage 协议。
 *
 * 页面零网络动作(P0 过桥纪律):素材/工程体全部经 postMessage 交给宿主 loader,
 * loader 用 bridgeFetch/可等待动作提交走 sidecar 与宿主。页面自身只做:
 *  - 收 CONTEXT:章节工程(EditingProjectV1 JSON)前向翻译为工作台工程并载入;
 *  - 收 SAVE_REQUESTED(脏数据守卫)/用户保存 → 发 SAVE(工作台工程 JSON);
 *  - 收 SAVED:回执转 UI 状态;
 *  - 发 DIRTY:工程被编辑后通知宿主守卫。
 *
 * 本件零浏览器存储写(铁律一;P1 契约钉)。零外部依赖。
 */
import { forwardProject } from "../../frontend/lib/studio/workbench-chapter/forward";
import type { ChapterProject, WorkbenchChapterContext, WorkbenchMediaEntry } from "../../frontend/lib/studio/workbench-chapter/chapter-shapes";
import type { ProjectData } from "./types";

export const PAGE_SOURCE = "manying-workbench-page";
export const HOST_SOURCE = "manying-workbench-host";

export interface ChapterContext {
  originProjectId: string;
  originEpisodeId: string;
  baseRevision: number;
  /** 前向翻译后的工作台工程 */
  project: ProjectData;
  /** 本章素材白名单(media bridge capability URL) */
  mediaUrls: WorkbenchMediaEntry[];
  chapterAudio: Array<Record<string, unknown>>;
  raw: WorkbenchChapterContext;
}

export type ContextHandler = (context: ChapterContext) => void;
export type SavedHandler = (reply: { requestId: string; ok: boolean; message: string }) => void;

function isChapterContext(value: unknown): value is WorkbenchChapterContext {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.originProjectId === "string"
    && typeof record.originEpisodeId === "string"
    && record.chapterProject !== null
    && typeof record.chapterProject === "object";
}

/**
 * 装载页面↔宿主消息面。返回卸载函数与动作口(保存/脏状态)。
 * 加载失败(不可译)抛可读错误——由 App 呈现为空态与说明,绝不半开。
 */
export function attachPageBridge(handlers: { onContext: ContextHandler; onSaved: SavedHandler; onSaveRequested: (requestId: string) => void }): {
  detach: () => void;
  sendDirty: (dirty: boolean) => void;
  sendSave: (requestId: string, project: ProjectData) => void;
} {
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { source?: unknown; type?: unknown } | null;
    if (!data || typeof data !== "object" || data.source !== HOST_SOURCE) return;
    if (data.type === "context" && isChapterContext((data as { context?: unknown }).context)) {
      const context = (data as { context: WorkbenchChapterContext }).context;
      const forward = forwardProject(context.chapterProject, context.mediaUrls);
      if (!forward.success) throw new Error(forward.message);
      handlers.onContext({
        originProjectId: context.originProjectId,
        originEpisodeId: context.originEpisodeId,
        baseRevision: context.baseRevision,
        project: forward.project,
        mediaUrls: context.mediaUrls,
        chapterAudio: context.chapterAudio,
        raw: context,
      });
      return;
    }
    if (data.type === "save-requested") {
      handlers.onSaveRequested(String((data as { requestId?: unknown }).requestId ?? ""));
      return;
    }
    if (data.type === "saved") {
      const saved = data as { requestId?: unknown; ok?: unknown; message?: unknown };
      handlers.onSaved({
        requestId: String(saved.requestId ?? ""),
        ok: saved.ok === true,
        message: typeof saved.message === "string" ? saved.message : "",
      });
    }
  };
  window.addEventListener("message", onMessage);
  const parentWindow = window.parent !== window ? window.parent : null;
  // 1201 P6 第四轮定谳:宿主取到上下文即投递,而本监听在 useEffect 里才挂上——重开时上下文
  // 已暂存、t+10ms 即到,落在监听之前而丢,页面恒空态。就绪握手:挂好监听立刻回声 ready,
  // 宿主收到才投递(上下文先到则挂起待 ready)。
  parentWindow?.postMessage({ source: PAGE_SOURCE, type: "ready" }, "*");
  return {
    detach: () => window.removeEventListener("message", onMessage),
    sendDirty: (dirty: boolean) => {
      parentWindow?.postMessage({ source: PAGE_SOURCE, type: "dirty", dirty }, "*");
    },
    sendSave: (requestId: string, project: ProjectData) => {
      parentWindow?.postMessage({ source: PAGE_SOURCE, type: "save", requestId, project }, "*");
    },
  };
}

/** 类型兼容性冒烟(编译期):章节工程必须能直接赋给结构镜像 */
export type ChapterProjectCompat = ChapterProject;
