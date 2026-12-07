// @vitest-environment jsdom
// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/** 生图引擎选择行(09-12 生图路由设置,Q1a 下拉/Q4a 生图设置页落位)。 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, fireEvent } from "@testing-library/react";
import { ImageSizeSettingsTab } from "./ImageSizeSettingsTab";
import type { ImageGenerationSettings } from "@/stores/app/app-settings-store";

const baseSettings: ImageGenerationSettings = {
  defaultImageModel: "",
  defaultAspectRatio: "1:1",
  defaultResolution: "1K",
  autoDenoiseEnabled: false,
  localImageLoraEnabled: false,
      localImageBaseType: "",
  compatibilityRetryEnabled: true,
  compatibilityRetryAspectRatio: "1:1",
  compatibilityRetryResolution: "1K",
};

/** 仓库惯例属性名非 data-testid(照 data-compatibility-retry-checkbox 同款)。 */
const engineOption = (value: string) =>
  document.querySelector(`[data-image-engine-option="${value}"]`) as HTMLButtonElement | null;

describe("ImageSizeSettingsTab 生图引擎行(09-12)", () => {
  afterEach(() => cleanup());
  it("渲染引擎候选(自动/本地/云端)且选中态跟随设置值", () => {
    render(<ImageSizeSettingsTab settings={baseSettings} onChange={() => {}} />);
    expect(engineOption("auto")).toBeTruthy();
    // 1102 G1:qi21 现役主力补位;krea2 缺件(10-19 定谳)按 blocked 降级不在本页
    expect(engineOption("qwen-image-2-1")).toBeTruthy();
    expect(engineOption("flux2-klein-9b")).toBeTruthy();
    expect(engineOption("gpt-image-2")).toBeTruthy();
    const selected = engineOption("auto");
    const unselected = engineOption("qwen-image-2-1");
    expect(selected?.getAttribute("aria-pressed")).toBe("true");
    expect(selected?.classList).toContain("bg-primary");
    expect(selected?.classList).toContain("text-primary-foreground");
    expect(selected?.querySelector("span")?.classList).toContain("text-primary-foreground/80");
    expect(unselected?.getAttribute("aria-pressed")).toBe("false");
    expect(unselected?.classList).toContain("bg-transparent");
  });

  it("点击候选回调 defaultImageModel;选中云端模型后对应按钮高亮", () => {
    const onChange = vi.fn();
    const { rerender } = render(<ImageSizeSettingsTab settings={baseSettings} onChange={onChange} />);
    fireEvent.click(engineOption("gpt-image-2")!);
    expect(onChange).toHaveBeenCalledWith({ defaultImageModel: "gpt-image-2" });
    rerender(<ImageSizeSettingsTab settings={{ ...baseSettings, defaultImageModel: "gpt-image-2" }} onChange={onChange} />);
    const selected = engineOption("gpt-image-2");
    const unselected = engineOption("auto");
    expect(selected?.getAttribute("aria-pressed")).toBe("true");
    expect(selected?.classList).toContain("bg-primary");
    expect(selected?.querySelector("span")?.classList).toContain("text-primary-foreground/80");
    expect(unselected?.getAttribute("aria-pressed")).toBe("false");
    expect(unselected?.classList).toContain("bg-transparent");
  });
});
