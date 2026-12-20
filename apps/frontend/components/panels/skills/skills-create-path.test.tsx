// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { SkillsView } from "./index";

// 12-20-ui-polish-followups R1:「新增技能文件」弹窗的「文件路径」输入框填的是路径,不是自然语言。
// 不关拼写检查时,聚焦后默认值 new_skill.md 下面会出红色拼写波浪线(12-18 视觉验收的聚焦态截图四主题都有);
// 仓内路径类输入框(McpSshForms / McpDeviceForms)都写 spellCheck={false},这里补齐同款。
const initialNavigation = useMediaPanelStore.getState();

afterEach(() => {
  cleanup();
  useMediaPanelStore.setState(initialNavigation, true);
  vi.unstubAllGlobals();
});

async function mountSkillsAndOpenCreateDialog() {
  useMediaPanelStore.getState().setActiveTab("skills");
  vi.stubGlobal("studioSkills", {
    list: vi.fn().mockResolvedValue([]),
    readText: vi.fn().mockResolvedValue({ success: false, error: "no file" }),
    writeText: vi.fn(),
    deleteText: vi.fn(),
    restoreText: vi.fn(),
  });
  render(<SkillsView />);
  fireEvent.click(screen.getByRole("button", { name: "新增" }));
  return screen.findByLabelText<HTMLInputElement>("文件路径");
}

it("turns spell checking off on the new-skill file path input", async () => {
  const input = await mountSkillsAndOpenCreateDialog();
  expect(input.getAttribute("spellcheck")).toBe("false");
});

it("still prefills the default file name for a non-visual category", async () => {
  const input = await mountSkillsAndOpenCreateDialog();
  expect(input.value).toBe("new_skill.md");
});
