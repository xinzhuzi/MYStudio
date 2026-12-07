// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDevelopmentSettings } from "./useDevelopmentSettings";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  useConfirmDialogStore.getState().cancelAll();
  vi.clearAllMocks();
  Object.defineProperty(window, "diagnosticsLog", { configurable: true, value: undefined });
});

describe("useDevelopmentSettings", () => {
  it("does not clear logs until accepted, and ignores duplicate requests", async () => {
    const diagnosticsLog = {
      getInfo: vi.fn().mockResolvedValue({ directory: "/logs", fileCount: 2 }),
      clear: vi.fn().mockResolvedValue({ success: true, removedFiles: 2 }),
    };
    Object.defineProperty(window, "diagnosticsLog", { configurable: true, value: diagnosticsLog });
    const { result } = renderHook(() => useDevelopmentSettings());
    await waitFor(() => expect(result.current.diagnosticsInfo?.directory).toBe("/logs"));
    for (const ok of [false, true]) {
      let pending!: Promise<void>;
      await act(async () => { pending = result.current.clearDiagnostics(); });
      await act(async () => result.current.clearDiagnostics());
      const { current, queue, answer } = useConfirmDialogStore.getState();
      expect(current?.title).toContain("诊断日志");
      expect(queue).toHaveLength(0);
      expect(diagnosticsLog.clear).not.toHaveBeenCalled();
      await act(async () => {
        answer(current!.id, ok);
        await pending;
      });
    }
    expect(diagnosticsLog.clear).toHaveBeenCalledOnce();
  });
  it("loads diagnostics information when the desktop bridge is present", async () => {
    const diagnosticsLog = {
      getInfo: vi.fn().mockResolvedValue({ directory: "/logs", fileCount: 2, totalBytes: 2048 }),
    };
    Object.defineProperty(window, "diagnosticsLog", { configurable: true, value: diagnosticsLog });

    const { result } = renderHook(() => useDevelopmentSettings());

    await waitFor(() => expect(result.current.diagnosticsInfo?.fileCount).toBe(2));
    expect(result.current.hasDiagnostics).toBe(true);
    expect(diagnosticsLog.getInfo).toHaveBeenCalledOnce();
  });

  it("stays available without desktop diagnostics bridges", () => {
    const { result } = renderHook(() => useDevelopmentSettings());
    expect(result.current.hasDiagnostics).toBe(false);
    expect(result.current.hasDevTools).toBe(false);
  });
});
