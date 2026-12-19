// @vitest-environment jsdom
/**
 * 声线库下拉渲染行为(12-18 WP4,旧锁翻转的另一半:源码断言在 local-tts-panel-native-select.test.ts)。
 * NativeTtsSelect → VoiceProfileSelect(ui/Select):能展开、能选中、onValueChange 值正确;
 * 空串 ↔ 哨兵项双向映射,voiceId 对外契约不变。
 */

import { createElement, type ComponentProps, type RefObject } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SelectItem } from "@/components/ui/select";
import { NO_VOICE_OPTION, VoiceProfileSelect } from "./LocalTtsPanelPresentation";
import { VoiceProfileSection, type VoiceProfileSectionProps } from "./VoiceProfileSection";

const voices = [
  { id: "v-female", name: "温柔女声", gender: "female", engineLabel: "Qwen" },
  { id: "v-male", name: "沉稳男声", gender: "male", engineLabel: "Chatterbox" },
];

function sectionProps(overrides: Partial<VoiceProfileSectionProps> = {}): VoiceProfileSectionProps {
  return {
    profiles: [], name: "", language: "zh", mode: "preset", engine: "qwen", modelSize: "0.6B",
    voiceId: "", referencePath: "", referenceText: "", instruct: "", uploading: false,
    voices,
    presetSelection: { engine: "qwen" }, supportsInstruction: false,
    referenceInputRef: { current: null } as RefObject<HTMLInputElement | null>,
    Select: VoiceProfileSelect,
    onName: vi.fn(), onLanguage: vi.fn(), onMode: vi.fn(), onEngine: vi.fn(), onModelSize: vi.fn(),
    onVoice: vi.fn(), onReferencePath: vi.fn(), onReferenceText: vi.fn(), onInstruct: vi.fn(),
    onUpload: vi.fn(), onCreate: vi.fn(),
    ...overrides,
  };
}

function standalone(overrides: Partial<ComponentProps<typeof VoiceProfileSelect>> = {}) {
  return createElement(
    VoiceProfileSelect,
    { id: "pick-voice", value: "v-male", onValueChange: vi.fn(), ...overrides, children: null },
    createElement(SelectItem, { value: NO_VOICE_OPTION }, "未选音色"),
    createElement(SelectItem, { value: "v-male" }, "沉稳男声"),
  );
}

beforeEach(() => {
  // Radix Select 在 jsdom 缺 scrollIntoView
  Element.prototype.scrollIntoView ??= vi.fn();
});

afterEach(cleanup);

describe("VoiceProfileSection 音色下拉(ui/Select)", () => {
  it("未选时触发器回显占位文案;能展开;选中后 onVoice 回传音色 id", () => {
    const props = sectionProps();
    render(createElement(VoiceProfileSection, props));

    const trigger = screen.getByRole("combobox", { name: "音色" });
    expect(trigger.textContent).toContain("选择音色（引擎自动确定）"); // voiceId="" → 哨兵项回显

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "选择音色（引擎自动确定）",
      "温柔女声 · 女 · Qwen",
      "沉稳男声 · 男 · Chatterbox",
    ]);
    fireEvent.click(screen.getByRole("option", { name: "沉稳男声 · 男 · Chatterbox" }));
    expect(props.onVoice).toHaveBeenCalledTimes(1);
    expect(props.onVoice).toHaveBeenCalledWith("v-male");
  });

  it("占位项禁用(同原生 <option value=\"\" disabled>):点它不回传", () => {
    const props = sectionProps();
    render(createElement(VoiceProfileSection, props));

    fireEvent.keyDown(screen.getByRole("combobox", { name: "音色" }), { key: "ArrowDown" });
    const placeholder = screen.getByRole("option", { name: "选择音色（引擎自动确定）" });
    expect(placeholder.getAttribute("data-disabled")).toBe("");
    fireEvent.click(placeholder);
    expect(props.onVoice).not.toHaveBeenCalled();
  });

  it("受控值回显:已选音色名出现在触发器上", () => {
    render(createElement(VoiceProfileSection, sectionProps({ voiceId: "v-female" })));
    expect(screen.getByRole("combobox", { name: "音色" }).textContent).toContain("温柔女声");
  });

  it("没有可用音色时占位文案改为「当前语言下没有可用音色」", () => {
    render(createElement(VoiceProfileSection, sectionProps({ voices: [] })));
    expect(screen.getByRole("combobox", { name: "音色" }).textContent).toContain("当前语言下没有可用音色");
  });
});

describe("VoiceProfileSelect 空串哨兵双向映射", () => {
  it("id 落在触发器上(Label htmlFor 指向的即触发器),已选值回显", () => {
    render(standalone());
    const trigger = document.getElementById("pick-voice");
    expect(trigger?.tagName).toBe("BUTTON");
    expect(trigger?.textContent).toContain("沉稳男声");
  });

  it("哨兵项可选时回传空串;空串受控值回显哨兵项文案", () => {
    const onValueChange = vi.fn();
    const { rerender } = render(standalone({ onValueChange }));

    fireEvent.keyDown(document.getElementById("pick-voice")!, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "未选音色" }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith(""); // 哨兵项 → 空串

    rerender(standalone({ value: "", onValueChange }));
    expect(document.getElementById("pick-voice")?.textContent).toContain("未选音色"); // 空串 → 哨兵项
  });
});
