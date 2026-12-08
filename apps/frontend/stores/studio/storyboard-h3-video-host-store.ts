/**
 * 分镜 H3 出片的宿主开关仓(1209,PRD 12-07-h3-gemma4-pe-graft AC66):
 * 「出视频前扩写提示词」——画布「单镜视频生产」节点「更多」菜单里那一项的宿主值。
 * 批量出片(舞台节点出片、Studio 批量出片)与制作台页的单镜「重生成视频(H3)」读同一个值:
 * 原先它只是 StudioView 的组件内状态,制作台的重生成按钮(宿主 WorkbenchTab)拿不到。
 * 只放内存、不落盘(与「音频参考驱动」开关同一口径:只改本轮派发载荷):应用重启回到
 * 缺省 H3_PROMPT_EXTEND_DEFAULT;StudioView 重挂(进出画布)后不再复位。
 */
import { create } from "zustand";
import { H3_PROMPT_EXTEND_DEFAULT } from "@/lib/comfyui/h3/h3-prompt-extender";

interface StoryboardH3VideoHostState {
  /** 出视频前扩写提示词(缺省开,1209 用户令「默认打开扩写」) */
  promptExtend: boolean;
  setPromptExtend: (value: boolean) => void;
}

export const useStoryboardH3VideoHostStore = create<StoryboardH3VideoHostState>()((set) => ({
  promptExtend: H3_PROMPT_EXTEND_DEFAULT,
  setPromptExtend: (value) => set({ promptExtend: value }),
}));
