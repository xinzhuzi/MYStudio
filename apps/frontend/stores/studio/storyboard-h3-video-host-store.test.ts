import { describe, expect, it } from "vitest";
import { useStoryboardH3VideoHostStore } from "./storyboard-h3-video-host-store";
import { H3_PROMPT_EXTEND_DEFAULT } from "@/lib/comfyui/h3/h3-prompt-extender";

describe("storyboard-h3-video-host-store(分镜 H3 出片的宿主开关,1209)", () => {
  it("扩写开关的初值取共享常量(1209 起为开);拨动后读到新值;只放内存不落盘", () => {
    expect(H3_PROMPT_EXTEND_DEFAULT).toBe(true);
    expect(useStoryboardH3VideoHostStore.getState().promptExtend).toBe(H3_PROMPT_EXTEND_DEFAULT);
    useStoryboardH3VideoHostStore.getState().setPromptExtend(false);
    expect(useStoryboardH3VideoHostStore.getState().promptExtend).toBe(false);
    useStoryboardH3VideoHostStore.getState().setPromptExtend(true);
    expect(useStoryboardH3VideoHostStore.getState().promptExtend).toBe(true);
    // 不挂持久化中间件(应用重启回到缺省;不往项目库或本地存储写这个开关)
    expect((useStoryboardH3VideoHostStore as unknown as { persist?: unknown }).persist).toBeUndefined();
  });
});
