// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog, GlobalConfirmDialog } from "./confirm-dialog";
import { requestConfirm, useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { SimpleTimeline } from "@/components/SimpleTimeline";
import { useSimpleTimelineStore } from "@/stores/editing/simple-timeline-store";
import { useProjectStore } from "@/stores/project/project-store";

afterEach(() => {
  cleanup();
  useConfirmDialogStore.getState().cancelAll();
  useSimpleTimelineStore.setState(useSimpleTimelineStore.getInitialState());
});

const options = { title: "清空时间轴", description: "移除全部视频和音频片段。此操作无法恢复。", confirmText: "清空片段" };

describe("confirmation queue", () => {
  it("opens a request, focuses cancel and resolves true on confirmation", async () => {
    render(<GlobalConfirmDialog />);
    let result!: Promise<boolean>;
    act(() => { result = requestConfirm(options); });
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "清空片段" }));
    await expect(result).resolves.toBe(true);
  });

  it.each(["cancel", "escape"])("resolves false on %s", async (action) => {
    render(<GlobalConfirmDialog />);
    let result!: Promise<boolean>;
    act(() => { result = requestConfirm(options); });
    const dialog = await screen.findByRole("alertdialog");
    if (action === "cancel") fireEvent.click(screen.getByRole("button", { name: "取消" }));
    else fireEvent.keyDown(dialog, { key: "Escape" });
    await expect(result).resolves.toBe(false);
  });

  it("serializes simultaneous requests and ignores stale duplicate answers", async () => {
    render(<GlobalConfirmDialog />);
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    act(() => {
      first = requestConfirm(options);
      second = requestConfirm({ ...options, title: "删除音频片段" });
    });
    const firstId = useConfirmDialogStore.getState().current!.id;
    expect(screen.queryByText("删除音频片段")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "清空片段" }));
    await expect(first).resolves.toBe(true);
    expect(await screen.findByText("删除音频片段")).toBeTruthy();
    act(() => useConfirmDialogStore.getState().answer(firstId, false));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await expect(second).resolves.toBe(false);
    expect(useConfirmDialogStore.getState().current).toBeNull();
  });

  it("cancels all pending promises when the host unmounts", async () => {
    const { unmount } = render(<GlobalConfirmDialog />);
    let pending!: Promise<boolean>[];
    act(() => { pending = [requestConfirm(options), requestConfirm(options)]; });
    unmount();
    await expect(Promise.all(pending)).resolves.toEqual([false, false]);
  });

  it("keeps a request through the StrictMode mount probe", async () => {
    const pending = requestConfirm(options);
    render(<StrictMode><GlobalConfirmDialog /></StrictMode>);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await expect(pending).resolves.toBe(false);
  });

  it("does not let a retired host cancel requests owned by its replacement", async () => {
    const { rerender } = render(<GlobalConfirmDialog key="first" />);
    rerender(<GlobalConfirmDialog key="second" />);
    let pending!: Promise<boolean>;
    act(() => { pending = requestConfirm(options); });
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await expect(pending).resolves.toBe(false);
  });

  it("blocks cancel, escape and repeated confirmation while loading", async () => {
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn();
    const { rerender } = render(<ConfirmDialog {...options} open loading onOpenChange={onOpenChange} onConfirm={onConfirm} />);
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: /清空片段/ }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.pointerDown(dialog.previousElementSibling!);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    rerender(<ConfirmDialog {...options} open onOpenChange={onOpenChange} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "清空片段" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledOnce());
  });
});

describe("SimpleTimeline confirmation and keyboard controls", () => {
  const clip = { id: "clip-one", mediaId: "media-one", name: "第一段", url: "https://example.test/one.mp4", duration: 5, startTime: 0 };

  it("keeps delete controls outside the preview button and reveals them on group focus", () => {
    useSimpleTimelineStore.setState({ clips: [clip], totalDuration: 5 });
    render(<SimpleTimeline />);
    const remove = screen.getByRole("button", { name: "删除片段 第一段" });
    expect(remove.className).toContain("group-hover:opacity-100");
    expect(remove.className).toContain("group-focus-within:opacity-100");
    expect(remove.closest(".group")).not.toBeNull();
    expect(screen.getByRole("button", { name: "预览片段 第一段" }).contains(remove)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "收起时间线" }));
    expect(screen.getByRole("button", { name: "展开时间线" }).querySelector(".lucide-chevron-up")).toBeTruthy();
  });

  it("names the clear scope, preserves clips on cancel and clears only after confirmation", async () => {
    useSimpleTimelineStore.setState({ clips: [clip], totalDuration: 5 });
    render(<><SimpleTimeline /><GlobalConfirmDialog /></>);
    fireEvent.click(screen.getByRole("button", { name: "清空时间线" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText(/1 个视频片段/).textContent).toContain("原始媒体文件不会删除");
    expect(useSimpleTimelineStore.getState().clips).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "清空时间线" }) as HTMLButtonElement).disabled).toBe(false));
    expect(useSimpleTimelineStore.getState().clips).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "清空时间线" }));
    fireEvent.click(await screen.findByRole("button", { name: "清空片段" }));
    await waitFor(() => expect(useSimpleTimelineStore.getState().clips).toHaveLength(0));
  });

  it("does not clear a changed timeline or another project after waiting for confirmation", async () => {
    const activeProjectId = useProjectStore.getState().activeProjectId;
    useSimpleTimelineStore.setState({ clips: [clip], totalDuration: 5 });
    render(<><SimpleTimeline /><GlobalConfirmDialog /></>);
    fireEvent.click(screen.getByRole("button", { name: "清空时间线" }));
    await screen.findByRole("alertdialog");
    const replacement = [{ ...clip, id: "clip-two" }];
    act(() => { useSimpleTimelineStore.setState({ clips: replacement }); });
    act(() => { useProjectStore.setState({ activeProjectId: "another-project" }); });
    fireEvent.click(screen.getByRole("button", { name: "清空片段" }));
    expect(useConfirmDialogStore.getState().current).toBeNull();
    await waitFor(() => expect((screen.getByRole("button", { name: "清空时间线" }) as HTMLButtonElement).disabled).toBe(false));
    expect(useSimpleTimelineStore.getState().clips).toBe(replacement);
    useProjectStore.setState({ activeProjectId });
  });
});
