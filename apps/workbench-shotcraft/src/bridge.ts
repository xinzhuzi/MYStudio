/**
 * 工作台页面桥(P3):与宿主 loader(workbench-loader.js,父页)的 postMessage 协议。
 *
 * 页面零网络动作(P0 过桥纪律):素材/工程体全部经 postMessage 交给宿主 loader,
 * loader 用 bridgeFetch/可等待动作提交走 sidecar 与宿主。页面自身只做:
 *  - 收 CONTEXT:章节工程(EditingProjectV1 JSON)前向翻译为工作台工程并载入;
 *  - 收 SAVE_REQUESTED(脏数据守卫/导出前置)/用户保存 → 发 SAVE(工作台工程 JSON);
 *  - 空态没有工程可存(1202 第六轮 C)→ 发 SAVED ok:false 即时回绝:此前不回话,宿主
 *    (loader)要等满存盘窗口(15s)才报「未响应导出存盘请求」;
 *  - 收 SAVED:回执转 UI 状态;
 *  - 发 DIRTY:工程被编辑后通知宿主守卫。
 *
 * 本件零浏览器存储写(铁律一;P1 契约钉)。零外部依赖。
 *
 * 「打开失败说明面」(1201 U-P6-1(a) 呈现层):宿主 open 被拒(素材盘上缺失的可读拒清单)、
 * 取上下文失败、以及本件前向不可译——原因原文一律经 onOpenFailed 交 App 呈现在空态
 * (多行可读、含处置建议),不半开、不静默(铁律三),不再只留在控制台或 12px 提示条。
 */
import { forwardProject } from "../../frontend/lib/studio/workbench-chapter/forward";
import type { ChapterProject, WorkbenchChapterContext, WorkbenchMediaEntry } from "../../frontend/lib/studio/workbench-chapter/chapter-shapes";
import type { ProjectData } from "./types";

export const PAGE_SOURCE = "manying-workbench-page";
export const HOST_SOURCE = "manying-workbench-host";

export function sendCloseRequest() {
  if (window.parent !== window) {
    window.parent.postMessage({ source: PAGE_SOURCE, type: "close-request" }, "*");
  }
}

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
/** 打开失败说明(宿主可读拒清单 / 取上下文失败 / 前向不可译的拒因;原文多行) */
export type OpenFailedHandler = (failure: { message: string }) => void;
/** 空态没有工程可存时,对宿主存盘请求的即时回绝原因。宿主提示条是中文面(宿主应用行文恒为中文),这里恒给中文。 */
export const SAVE_DECLINED_NO_PROJECT = "本章工作台未载入工程,没有可导出的内容";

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
 * 加载失败(不可译)不半开:拒因经 onOpenFailed 交 App 呈现为空态说明(铁律三:不静默丢)。
 */
export function attachPageBridge(handlers: {
  onContext: ContextHandler;
  onSaved: SavedHandler;
  onSaveRequested: (requestId: string) => void;
  /** 必需口:没有它,打开失败的原因就没人承接(用户只见「No chapter loaded」) */
  onOpenFailed: OpenFailedHandler;
}): {
  detach: () => void;
  sendDirty: (dirty: boolean) => void;
  sendSave: (requestId: string, project: ProjectData) => void;
  /** 空态没有工程可存:即时回绝(saved ok:false + 原因),不让宿主等满存盘窗口才报「未响应」 */
  sendSaveDeclined: (requestId: string, reason: string) => void;
} {
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { source?: unknown; type?: unknown } | null;
    if (!data || typeof data !== "object" || data.source !== HOST_SOURCE) return;
    if (data.type === "open-failed") {
      // 1201 U-P6-1(a) 呈现层:宿主打开失败的原因原文(多行、含处置建议)→ 空态说明面
      const failed = data as { message?: unknown };
      const message = typeof failed.message === "string" ? failed.message.trim() : "";
      if (!message) return; // 空说明无从展示(与来源/类型不对的消息同样不认)
      handlers.onOpenFailed({ message });
      return;
    }
    if (data.type === "context" && isChapterContext((data as { context?: unknown }).context)) {
      const context = (data as { context: WorkbenchChapterContext }).context;
      const forward = forwardProject(context.chapterProject, context.mediaUrls);
      if (!forward.success) {
        // 铁律三(不可译不静默丢):绝不半开——逐条拒因交给说明面,由 App 呈现在空态
        // (此前是监听器内裸 throw:控制台有、页面只见空态)
        handlers.onOpenFailed({ message: forward.message });
        return;
      }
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
    // 复用页面→宿主的 saved 回执(宿主 loader 既有读口:readPageMessage SAVED),不新增消息类型
    sendSaveDeclined: (requestId: string, reason: string) => {
      parentWindow?.postMessage({ source: PAGE_SOURCE, type: "saved", requestId, ok: false, error: reason }, "*");
    },
  };
}

/** 类型兼容性冒烟(编译期):章节工程必须能直接赋给结构镜像 */
export type ChapterProjectCompat = ChapterProject;
