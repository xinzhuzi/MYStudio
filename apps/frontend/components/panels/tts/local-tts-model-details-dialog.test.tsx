// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TtsModelRow } from "@/types/tts";
import { LocalTtsModelDetailsDialog } from "./LocalTtsModelDetailsDialog";

afterEach(cleanup);

const model: TtsModelRow = {
  modelName: "test-model",
  displayName: "测试模型",
  engine: "qwen",
  hfRepoId: "example/test-model",
  sizeMb: 100,
  languages: ["zh"],
  purpose: "presetVoice",
  description: "测试模型",
  downloaded: false,
  downloading: false,
  loaded: false,
};

function renderDialog(
  selectedState: "missing" | "failed" | "downloading" | "downloaded" | "loaded",
  modelRepoPath?: string,
) {
  return render(
    <LocalTtsModelDetailsDialog
      selectedModel={{
        ...model,
        modelRepoPath,
        downloaded: selectedState === "downloaded" || selectedState === "loaded",
        loaded: selectedState === "loaded",
      }}
      selectedState={selectedState}
      runtimeRunning
      onOpenChange={vi.fn()}
      onCancel={vi.fn()}
      onDownload={vi.fn()}
      onUnload={vi.fn()}
      onDelete={vi.fn()}
    />,
  );
}

describe("LocalTtsModelDetailsDialog", () => {
  it.each([["loaded", "卸载"], ["downloading", "取消"]] as const)(
    "keeps the %s action outside the scrollable details even with a long model path",
    (state, action) => {
      const path = `/models/${"long-model-path/".repeat(32)}weights`;
      renderDialog(state, path);

      const dialog = screen.getByRole("dialog", { name: model.displayName });
      const body = within(dialog).getByRole("region", { name: "模型信息" });
      expect(within(body).getByText(path)).toBeTruthy();
      expect(body.tabIndex).toBe(0);
      expect(body.classList.contains("overflow-y-auto")).toBe(true);
      expect(dialog.className).toMatch(/max-h-\[[^\]]*dvh[^\]]*\]/);
      expect(body.contains(within(dialog).getByRole("button", { name: action }))).toBe(false);
    },
  );

  it("does not show unload or delete actions for a missing model", () => {
    renderDialog("missing");

    expect(screen.getByRole("button", { name: "下载" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "卸载" })).toBeNull();
    expect(screen.queryByRole("button", { name: "删除" })).toBeNull();
  });

  it("shows delete for downloaded data and unload only for a loaded model", () => {
    const { rerender } = renderDialog("downloaded");
    expect(screen.queryByRole("button", { name: "卸载" })).toBeNull();
    expect(screen.getByRole("button", { name: "删除" })).toBeTruthy();

    rerender(
      <LocalTtsModelDetailsDialog
        selectedModel={{ ...model, downloaded: true, loaded: true }}
        selectedState="loaded"
        runtimeRunning
        onOpenChange={vi.fn()}
        onCancel={vi.fn()}
        onDownload={vi.fn()}
        onUnload={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "卸载" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "删除" })).toBeTruthy();
  });
});
