// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SelfMediaCreateTaskReply } from "@/lib/self-media/ipc-contract";
import type { SelfMediaDraft, SelfMediaTask } from "@/types/self-media";
import { SelfMediaPanel } from "./index";

const store = vi.hoisted(() => ({
  tasks: [] as SelfMediaTask[],
  drafts: [] as SelfMediaDraft[],
  upsertTask: vi.fn(),
}));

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
  useMediaStore: (select: (state: object) => unknown) => select({
    mediaFiles: [
      { id: "v", name: "视频素材", type: "video", projectId: "project-1", url: "mock-video" },
      { id: "i", name: "图片素材", type: "image", projectId: "project-1", url: "mock-image" },
    ],
  }),
}));
vi.mock("./use-self-media-ledger", () => ({ useSelfMediaLedger: () => null }));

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
  fireEvent.change(screen.getByLabelText("媒体资产"), { target: { value: "v" } });
  fireEvent.click(nav.getByRole("button", { name: "任务" }));
  fireEvent.click(nav.getByRole("button", { name: "发布" }));
  expect((screen.getByRole("textbox", { name: "标题" }) as HTMLInputElement).value).toBe("未保存的标题");
  expect((screen.getByLabelText("媒体资产") as HTMLSelectElement).value).toBe("v");
  fireEvent.click(screen.getByRole("button", { name: "图文" }));
  fireEvent.click(screen.getByRole("button", { name: "视频" }));
  expect((screen.getByLabelText("媒体资产") as HTMLSelectElement).value).toBe("");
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
