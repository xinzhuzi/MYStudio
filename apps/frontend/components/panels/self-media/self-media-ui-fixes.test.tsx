// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SelfMediaCreateTaskReply } from "@/lib/self-media/ipc-contract";
import type { SelfMediaDraft, SelfMediaTask } from "@/types/self-media";
import { SelfMediaPanel } from "./index";

const store = vi.hoisted(() => ({
  tasks: [] as SelfMediaTask[],
  drafts: [] as SelfMediaDraft[],
  upsertTask: vi.fn(),
}));
const DEFAULT_MEDIA_FILES = [
  { id: "v", name: "视频素材", type: "video", projectId: "project-1", url: "mock-video" },
  { id: "i", name: "图片素材", type: "image", projectId: "project-1", url: "mock-image" },
];
// 12-18 WP4:素材清单可按用例改写(验「没有可选素材」的空提示)
const media = vi.hoisted(() => ({ files: [] as Array<Record<string, unknown>> }));

vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: (select?: (state: { activeProjectId: string }) => unknown) => {
    const state = { activeProjectId: "project-1" };
    return select ? select(state) : state;
  },
}));
vi.mock("@/stores/self-media/self-media-store", () => ({
  useSelfMediaStore: (select: (state: object) => unknown) => select({
    activeProjectId: "project-1", accounts: [], ...store,
  }),
}));
vi.mock("@/stores/media/media-store", () => ({
  useMediaStore: (select: (state: object) => unknown) => select({ mediaFiles: media.files }),
}));
vi.mock("./use-self-media-ledger", () => ({ useSelfMediaLedger: () => null }));

beforeEach(() => {
  media.files = [...DEFAULT_MEDIA_FILES];
  // Radix Select 在 jsdom 缺 scrollIntoView,先补桩
  Element.prototype.scrollIntoView ??= vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  store.tasks = [];
  store.drafts = [];
  store.upsertTask.mockClear();
});

it("keeps the compose draft on tab changes and clears incompatible media when switching type", () => {
  render(<SelfMediaPanel />);
  const nav = within(screen.getByRole("navigation", { name: "自媒体分区" }));
  fireEvent.click(nav.getByRole("button", { name: "发布" }));
  fireEvent.change(screen.getByRole("textbox", { name: "标题" }), { target: { value: "未保存的标题" } });
  fireEvent.keyDown(screen.getByRole("combobox", { name: "媒体资产" }), { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: "视频素材" }));
  expect(screen.getByRole("combobox", { name: "媒体资产" }).textContent).toContain("视频素材");
  fireEvent.click(nav.getByRole("button", { name: "任务" }));
  fireEvent.click(nav.getByRole("button", { name: "发布" }));
  expect((screen.getByRole("textbox", { name: "标题" }) as HTMLInputElement).value).toBe("未保存的标题");
  // 受控值回显:切走再切回,所选素材仍挂在下拉上
  expect(screen.getByRole("combobox", { name: "媒体资产" }).textContent).toContain("视频素材");
  fireEvent.click(screen.getByRole("button", { name: "图文" }));
  fireEvent.click(screen.getByRole("button", { name: "视频" }));
  // 视频↔图文互切会清掉不适用的素材:回到视频档下拉不再回显旧选择
  expect(screen.getByRole("combobox", { name: "媒体资产" }).textContent).not.toContain("视频素材");
});

it("图文档的媒体资产是主题化复选清单:清单有可访问名称、可勾选可取消、能聚焦,切回视频档清空", () => {
  render(<SelfMediaPanel />);
  const nav = within(screen.getByRole("navigation", { name: "自媒体分区" }));
  fireEvent.click(nav.getByRole("button", { name: "发布" }));
  fireEvent.click(screen.getByRole("button", { name: "图文" }));
  // 清单自身带可访问名称(role=group + aria-label);外层不再用 <label> 包裹(否则点标题会误触首个复选框)
  const group = screen.getByRole("group", { name: "媒体资产" });
  // 限高滚动:清单容器自带纵向滚动
  expect(group.className).toContain("overflow-y-auto");
  expect(within(group).getByText("尚未选择素材")).toBeTruthy();
  // 图文档只列图片,不列视频
  expect(within(group).queryByRole("checkbox", { name: "视频素材" })).toBeNull();
  const image = within(group).getByRole("checkbox", { name: "图片素材" });
  expect(image.getAttribute("aria-checked")).toBe("false");
  // 复选框是原生 button:Tab 可达、Space/Enter 走浏览器原生激活(jsdom 不模拟按键激活,验元素类型与焦点)
  expect((image as HTMLElement).tagName).toBe("BUTTON");
  act(() => { image.focus(); });
  expect(document.activeElement).toBe(image);
  fireEvent.click(image);
  expect(image.getAttribute("aria-checked")).toBe("true");
  expect(within(group).getByText("已选 1 个")).toBeTruthy();
  fireEvent.click(image);
  expect(image.getAttribute("aria-checked")).toBe("false");
  expect(within(group).getByText("尚未选择素材")).toBeTruthy();
  fireEvent.click(image);
  fireEvent.click(screen.getByRole("button", { name: "视频" }));
  expect(screen.getByRole("combobox", { name: "媒体资产" }).textContent).not.toContain("图片素材");
});

it("图文档没有可选图片时清单给出空提示,视频档没有可选视频时下拉回空提示", () => {
  media.files = [{ id: "v", name: "视频素材", type: "video", projectId: "project-1", url: "mock-video" }];
  render(<SelfMediaPanel />);
  const nav = within(screen.getByRole("navigation", { name: "自媒体分区" }));
  fireEvent.click(nav.getByRole("button", { name: "发布" }));
  fireEvent.click(screen.getByRole("button", { name: "图文" }));
  const group = screen.getByRole("group", { name: "媒体资产" });
  expect(within(group).queryByRole("checkbox")).toBeNull();
  expect(within(group).getByText("素材库暂无可用图片或视频")).toBeTruthy();
  media.files = [{ id: "i", name: "图片素材", type: "image", projectId: "project-1", url: "mock-image" }];
  fireEvent.click(nav.getByRole("button", { name: "任务" }));
  fireEvent.click(nav.getByRole("button", { name: "发布" }));
  fireEvent.click(screen.getByRole("button", { name: "视频" }));
  expect(screen.getByRole("combobox", { name: "媒体资产" }).textContent).toContain("素材库暂无可用图片或视频");
});

it("keeps retry disabled when returning to Tasks before the request settles", async () => {
  const updatedAt = "2026-12-08T00:00:00.000Z";
  const draft: SelfMediaDraft = {
    id: "draft-1", projectId: "project-1", contentType: "video", title: "重试草稿",
    description: "", topics: [], accountIds: ["account-1"], visibility: "public",
    assets: [{ assetId: "v", projectId: "project-1", kind: "video" }],
    platformOptions: {}, updatedAt,
  };
  const task: SelfMediaTask = {
    id: "task-1", attemptId: "attempt-1", draftId: draft.id, projectId: draft.projectId,
    providerId: "aitoearn-local", accountId: "account-1", sourceAssetIds: ["v"],
    status: "failure", progress: 100, createdAt: updatedAt, updatedAt,
  };
  store.drafts = [draft];
  store.tasks = [task];
  let finish!: (reply: SelfMediaCreateTaskReply) => void;
  const request = new Promise<SelfMediaCreateTaskReply>((resolve) => { finish = resolve; });
  const createTask = vi.fn(() => request);
  vi.stubGlobal("selfMedia", { createTask });

  render(<SelfMediaPanel />);
  const nav = within(screen.getByRole("navigation", { name: "自媒体分区" }));
  fireEvent.click(nav.getByRole("button", { name: "任务" }));
  fireEvent.click(screen.getByRole("button", { name: "重试任务" }));
  expect((screen.getByRole("button", { name: "重试任务" }) as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(nav.getByRole("button", { name: "发布" }));
  fireEvent.click(nav.getByRole("button", { name: "任务" }));
  const retry = screen.getByRole<HTMLButtonElement>("button", { name: "重试任务" });
  expect(retry.disabled).toBe(true);
  fireEvent.click(retry);
  expect(createTask).toHaveBeenCalledTimes(1);

  await act(async () => finish({
    success: true,
    value: [{ ...task, id: "retry-1", attemptId: "attempt-2", previousTaskId: task.id, status: "draft", progress: 0 }],
  }));
  expect(retry.disabled).toBe(false);
  expect(screen.getByText("已创建 1 个重试任务，关联原任务 task-1。")).toBeTruthy();
});
