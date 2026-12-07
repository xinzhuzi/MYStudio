// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GlobalConfirmDialog } from "@/components/GlobalConfirmDialog";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { SkillsView } from "./index";

const initialNavigation = useMediaPanelStore.getState();

afterEach(() => {
  cleanup();
  useConfirmDialogStore.getState().cancelAll();
  useMediaPanelStore.setState(initialNavigation, true);
  vi.unstubAllGlobals();
});

async function mountSkills() {
  useMediaPanelStore.getState().setActiveTab("skills");
  const paths = ["agent_skills/fixture-a.md", "agent_skills/fixture-b.md"];
  const bridge = {
    list: vi.fn().mockResolvedValue(paths.map((relativePath) => ({ relativePath, sourceExists: true, isCustomized: true }))),
    readText: vi.fn().mockImplementation((path) => Promise.resolve({ success: true, content: `# ${path}` })),
    deleteText: vi.fn().mockResolvedValue({ success: true }),
    restoreText: vi.fn().mockResolvedValue({ success: true, relativePath: paths[0] }),
  };
  vi.stubGlobal("studioSkills", bridge);
  render(<><SkillsView /><GlobalConfirmDialog /></>);
  const draft = screen.getByPlaceholderText<HTMLTextAreaElement>("选择左侧技能文件后编辑 Markdown");
  await waitFor(() => expect(draft.value).toBe(`# ${paths[0]}`));
  return { bridge, draft, paths };
}

it("rejects a destructive approval after leaving and reopening the kept-alive panel", async () => {
  const { bridge } = await mountSkills();
  fireEvent.click(screen.getByRole("button", { name: "删除" }));
  await act(async () => {
    const { setActiveTab } = useMediaPanelStore.getState();
    setActiveTab("settings");
    setActiveTab("skills");
    fireEvent.click(screen.getByRole("button", { name: "删除技能" }));
  });
  expect(bridge.deleteText).not.toHaveBeenCalled();
});

it("declines competing intents and a draft change that returns to the same text", async () => {
  const { bridge, draft } = await mountSkills();
  const reload = screen.getByRole("button", { name: "重载" });
  const remove = screen.getByRole("button", { name: "删除" });
  const next = screen.getByRole("button", { name: /fixture-b/ });
  fireEvent.change(draft, { target: { value: "draft A" } });
  fireEvent.click(next);
  const dialog = screen.getByRole("alertdialog", { name: /切换.*fixture-b/ });
  fireEvent.click(reload);
  fireEvent.click(remove);
  fireEvent.click(next);
  expect(useConfirmDialogStore.getState().queue).toHaveLength(0);

  fireEvent.change(draft, { target: { value: "draft B" } });
  fireEvent.change(draft, { target: { value: "draft A" } });
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "切换文件" })); });
  expect(draft.value).toBe("draft A");
  expect(bridge.readText).toHaveBeenCalledTimes(1);
  expect(bridge.deleteText).not.toHaveBeenCalled();
});

it("cancels each risky action without losing the draft and deletes only after a fresh confirmation", async () => {
  const { bridge, draft, paths } = await mountSkills();
  fireEvent.change(draft, { target: { value: "unsaved fixture" } });
  for (const [button, title] of [
    [/fixture-b/, /切换.*fixture-b/],
    ["重载", /重载.*fixture-a/],
    ["恢复", /恢复.*fixture-a/],
    ["删除", /删除.*fixture-a/],
  ] as const) {
    fireEvent.click(screen.getByRole("button", { name: button }));
    const dialog = screen.getByRole("alertdialog", { name: title });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "取消" })); });
    expect(draft.value).toBe("unsaved fixture");
  }
  expect(bridge.readText).toHaveBeenCalledTimes(1);
  expect(bridge.deleteText).not.toHaveBeenCalled();
  expect(bridge.restoreText).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "删除" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "删除技能" })); });
  expect(bridge.deleteText).toHaveBeenCalledExactlyOnceWith(paths[0]);
  expect(draft.value).toBe(`# ${paths[1]}`);
});

it("applies confirmed reload, restore and switch only to their named file", async () => {
  const { bridge, draft, paths } = await mountSkills();
  for (const [button, confirm] of [
    ["重载", "重载文件"],
    ["恢复", "恢复内置副本"],
    [/fixture-b/, "切换文件"],
  ] as const) {
    fireEvent.change(draft, { target: { value: "draft to replace" } });
    fireEvent.click(screen.getByRole("button", { name: button }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: confirm })); });
  }
  expect(bridge.restoreText).toHaveBeenCalledExactlyOnceWith(paths[0]);
  expect(bridge.readText.mock.calls.map(([path]) => path)).toEqual([paths[0], paths[0], paths[0], paths[1]]);
  expect(draft.value).toBe(`# ${paths[1]}`);
});
