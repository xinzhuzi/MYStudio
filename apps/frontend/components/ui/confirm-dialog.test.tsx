// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./confirm-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "./dropdown-menu";
import { GlobalConfirmDialog } from "@/components/GlobalConfirmDialog";
import { requestConfirm, useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { SimpleTimeline } from "@/components/SimpleTimeline";
import { useSimpleTimelineStore } from "@/stores/editing/simple-timeline-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";

afterEach(() => {
  cleanup();
  useConfirmDialogStore.getState().cancelAll();
  useSimpleTimelineStore.setState(useSimpleTimelineStore.getInitialState());
});

const options = { title: "清空时间轴", description: "移除全部视频和音频片段。此操作无法恢复。", confirmText: "清空片段" };
const finishClose = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe("confirmation queue", () => {
  it.each(["confirm", "cancel", "submenu", "route change", "disabled trigger", "new focus"])(
    "preserves keyboard focus from a dropdown after %s",
    async (action) => {
      let result!: Promise<boolean>;
      const item = <DropdownMenuItem onSelect={() => { result = requestConfirm(options); }}>Clear draft</DropdownMenuItem>;
      const view = (disabled = false) => <>
        <DropdownMenu>
          <DropdownMenuTrigger disabled={disabled}>Draft actions</DropdownMenuTrigger>
          <DropdownMenuContent>
            {action === "submenu" ? <DropdownMenuSub defaultOpen>
              <DropdownMenuSubTrigger>More actions</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>{item}</DropdownMenuSubContent>
            </DropdownMenuSub> : item}
          </DropdownMenuContent>
        </DropdownMenu>
        <input aria-label="Destination" />
        <GlobalConfirmDialog />
      </>;
      const { rerender } = render(view());
      const trigger = screen.getByRole("button", { name: "Draft actions" });
      const destination = screen.getByRole("textbox", { name: "Destination" });
      const { activeTab } = useMediaPanelStore.getState();
      try {
        trigger.focus();
        fireEvent.keyDown(trigger, { key: "ArrowDown" });
        const menuItem = await screen.findByRole("menuitem", { name: "Clear draft" });
        menuItem.focus();
        fireEvent.keyDown(menuItem, { key: "Enter" });
        const cancel = await screen.findByRole("button", { name: "取消" });
        await finishClose();
        expect(document.activeElement).toBe(cancel);
        expect(menuItem.isConnected).toBe(false);
        if (action === "route change") {
          act(() => useMediaPanelStore.setState({ activeTab: activeTab === "settings" ? "dashboard" : "settings" }));
        }
        if (action === "disabled trigger") rerender(view(true));
        fireEvent.click(action === "confirm" ? screen.getByRole("button", { name: "清空片段" }) : cancel);
        if (action === "new focus") destination.focus();
        await expect(result).resolves.toBe(action === "confirm");
        await finishClose();
        const expected = action === "new focus" ? destination :
          action === "route change" || action === "disabled trigger" ? document.body : trigger;
        expect(document.activeElement).toBe(expected);
      } finally {
        useMediaPanelStore.setState({ activeTab });
      }
    },
  );

  it.each(["confirm", "cancel", "escape"])("focuses cancel and returns to the original input after %s", async (action) => {
    render(<><input aria-label="Draft" defaultValue="Draft text" /><GlobalConfirmDialog /></>);
    const input = screen.getByRole<HTMLInputElement>("textbox");
    input.focus();
    input.setSelectionRange(2, 2);
    let result!: Promise<boolean>;
    act(() => { result = requestConfirm(options); });
    const dialog = await screen.findByRole("alertdialog");
    const cancel = screen.getByRole("button", { name: "取消" });
    expect(document.activeElement).toBe(cancel);
    if (action === "confirm") fireEvent.click(screen.getByRole("button", { name: "清空片段" }));
    else if (action === "cancel") fireEvent.click(cancel);
    else fireEvent.keyDown(dialog, { key: "Escape" });
    await expect(result).resolves.toBe(action === "confirm");
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.selectionStart).toBe(2);
  });

  it("serializes simultaneous requests and ignores stale duplicate answers", async () => {
    render(<><input aria-label="Queue origin" /><GlobalConfirmDialog /></>);
    const input = screen.getByRole("textbox");
    input.focus();
    const refocus = vi.spyOn(input, "focus");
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
    await finishClose();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "取消" }));
    expect(refocus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await expect(second).resolves.toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(refocus).toHaveBeenCalledOnce();
  });

  it("holds the original focus for a request opened in the first result callback", async () => {
    render(<><input aria-label="Queue origin" /><GlobalConfirmDialog /></>);
    const input = screen.getByRole("textbox");
    input.focus();
    const refocus = vi.spyOn(input, "focus");
    let result!: Promise<boolean>;
    act(() => {
      result = requestConfirm(options).then(() => requestConfirm({ ...options, title: "Second confirmation" }));
    });
    fireEvent.click(screen.getByRole("button", { name: "清空片段" }));
    await screen.findByRole("alertdialog", { name: "Second confirmation" });
    await finishClose();
    const cancel = screen.getByRole("button", { name: "取消" });
    expect(document.activeElement).toBe(cancel);
    expect(refocus).not.toHaveBeenCalled();
    fireEvent.click(cancel);
    await expect(result).resolves.toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it.each(["same route", "changed route"])("returns focus to the next request's own input on the %s", async (route) => {
    render(<><input aria-label="Origin" /><input aria-label="Destination" /><GlobalConfirmDialog /></>);
    const origin = screen.getByRole("textbox", { name: "Origin" });
    const destination = screen.getByRole("textbox", { name: "Destination" });
    const { activeTab } = useMediaPanelStore.getState();
    origin.focus();
    const refocus = vi.spyOn(origin, "focus");
    try {
      let result!: Promise<boolean>;
      act(() => {
        result = requestConfirm(options).then(() => {
          if (route === "changed route") {
            useMediaPanelStore.setState({ activeTab: activeTab === "settings" ? "dashboard" : "settings" });
          }
          destination.focus();
          expect(document.activeElement).toBe(destination);
          return requestConfirm({ ...options, title: "Second confirmation" });
        });
      });
      fireEvent.click(screen.getByRole("button", { name: "清空片段" }));
      await screen.findByRole("alertdialog", { name: "Second confirmation" });
      await finishClose();
      const cancel = screen.getByRole("button", { name: "取消" });
      expect(document.activeElement).toBe(cancel);
      fireEvent.click(cancel);
      await expect(result).resolves.toBe(false);
      await waitFor(() => expect(document.activeElement).toBe(destination));
      expect(refocus).not.toHaveBeenCalled();
    } finally {
      useMediaPanelStore.setState({ activeTab });
    }
  });

  it.each(["removed", "disabled", "route change", "new focus"])("skips an obsolete origin after %s", async (change) => {
    const view = (changed = false) => <>
      {!(changed && change === "removed") && <input aria-label="Origin" disabled={changed && change === "disabled"} />}
      <input aria-label="Destination" />
      <GlobalConfirmDialog />
    </>;
    const { rerender } = render(view());
    const input = screen.getByRole("textbox", { name: "Origin" });
    const destination = screen.getByRole("textbox", { name: "Destination" });
    input.focus();
    const refocus = vi.spyOn(input, "focus");
    const { activeTab } = useMediaPanelStore.getState();
    try {
      let result!: Promise<boolean>;
      act(() => { result = requestConfirm(options); });
      rerender(view(true));
      if (change === "route change") {
        act(() => useMediaPanelStore.setState({ activeTab: activeTab === "settings" ? "dashboard" : "settings" }));
      }
      fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
      if (change === "new focus") destination.focus();
      await expect(result).resolves.toBe(false);
      await finishClose();
      expect(refocus).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(change === "new focus" ? destination : document.body);
    } finally {
      useMediaPanelStore.setState({ activeTab });
    }
  });

  it("cancels all pending promises when the host unmounts", async () => {
    const { unmount } = render(<GlobalConfirmDialog />);
    let pending!: Promise<boolean>[];
    act(() => { pending = [requestConfirm(options), requestConfirm(options)]; });
    unmount();
    await expect(Promise.all(pending)).resolves.toEqual([false, false]);
  });

  it("keeps a request through the StrictMode mount probe", async () => {
    const { rerender } = render(<StrictMode><input aria-label="Draft" /></StrictMode>);
    const input = screen.getByRole("textbox");
    input.focus();
    const pending = requestConfirm(options);
    rerender(<StrictMode><input aria-label="Draft" /><GlobalConfirmDialog /></StrictMode>);
    await finishClose();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await expect(pending).resolves.toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it("preserves an open request and its focus through host replacement", async () => {
    const view = (key: string) => <><input aria-label="Draft" /><GlobalConfirmDialog key={key} /></>;
    const { rerender } = render(view("first"));
    const input = screen.getByRole("textbox");
    input.focus();
    const refocus = vi.spyOn(input, "focus");
    let pending!: Promise<boolean>;
    act(() => { pending = requestConfirm(options); });
    rerender(view("second"));
    await finishClose();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "取消" }));
    expect(refocus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await expect(pending).resolves.toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(input));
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

  it.each(["clip replacement", "project switch"])("preserves the timeline after %s while waiting for confirmation", async (change) => {
    const activeProjectId = useProjectStore.getState().activeProjectId;
    const clips = [clip];
    useSimpleTimelineStore.setState({ clips, totalDuration: 5 });
    render(<><SimpleTimeline /><GlobalConfirmDialog /></>);
    fireEvent.click(screen.getByRole("button", { name: "清空时间线" }));
    await screen.findByRole("alertdialog");
    const expected = change === "clip replacement" ? [{ ...clip, id: "clip-two" }] : clips;
    try {
      act(() => {
        if (change === "clip replacement") useSimpleTimelineStore.setState({ clips: expected });
        else useProjectStore.setState({ activeProjectId: activeProjectId === "another-project" ? null : "another-project" });
      });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "清空片段" })); });
      expect(useConfirmDialogStore.getState().current).toBeNull();
      await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "清空时间线" }).disabled).toBe(false));
      expect(useSimpleTimelineStore.getState().clips).toBe(expected);
    } finally {
      useProjectStore.setState({ activeProjectId });
    }
  });
});
