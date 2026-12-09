// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ManualsTab } from "./ManualsTab";
import { ManualEditDialog } from "./ManualEditDialog";
import type { StudioManualPreset } from "@/types/studio";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

(globalThis as any).matchMedia ??= () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});

afterEach(() => {
  cleanup();
  delete window.studioSkills;
  vi.clearAllMocks();
});

function manual(
  id: string,
  kind: StudioManualPreset["kind"],
  name: string,
): StudioManualPreset {
  return {
    id,
    kind,
    name,
    modules: {},
    images: [],
    builtin: true,
    source: "bundled",
    completenessScore: 1,
    moduleCount: 0,
    imageCount: 0,
  };
}

describe("ManualsTab", () => {
  it("keeps the current draft open while saving, then permits cancel and reopen after a failure", async () => {
    const failures: ((error: Error) => void)[] = [];
    const writeText = vi.fn(() => new Promise((_resolve, fail) => { failures.push(fail); }));
    window.studioSkills = { writeText } as unknown as NonNullable<Window["studioSkills"]>;
    const visual = { ...manual("ink", "visual", "水墨国风"), modules: { README: "原文" } };
    render(<ManualsTab workflowConfig={{}} setWorkflowConfig={vi.fn()} manualCatalog={{ visual: [visual] }} />);
    const edit = () => fireEvent.click(screen.getByRole("button", { name: "编辑视觉手册 水墨国风" }));
    edit();
    const editor = screen.getByPlaceholderText("该文档暂无内容，可在此编辑");
    fireEvent.change(editor, { target: { value: "未保存草稿" } });
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "保存" });
    const close = screen.getByRole("button", { name: "Close" });
    act(() => {
      save.click();
      save.click();
    });
    const writes = writeText.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(close);
    fireEvent.keyDown(document, { key: "Escape" });
    const keptOpen = screen.queryByRole("dialog") !== null;
    await act(async () => { failures.forEach((fail) => fail(new Error("手册写入失败"))); });
    expect(writes).toBe(1);
    expect(keptOpen).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("手册写入失败");
    expect(save.disabled).toBe(false);
    expect(editor).toHaveProperty("value", "未保存草稿");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    edit();
    expect(screen.getByPlaceholderText("该文档暂无内容，可在此编辑")).toHaveProperty("value", "原文");
  });

  it("does not close a replacement manual when an earlier save returns", async () => {
    let resolve!: (value: { success: boolean }) => void;
    const writeText = vi.fn(() => new Promise<{ success: boolean }>((finish) => { resolve = finish; }));
    window.studioSkills = { writeText } as unknown as NonNullable<Window["studioSkills"]>;
    const first = manual("ink", "visual", "水墨国风");
    const next = manual("other", "visual", "另一手册");
    const onOpenChange = vi.fn();
    const view = render(<ManualEditDialog open kind="visual" manual={first} onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "第一份草稿" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    view.rerender(<ManualEditDialog open kind="visual" manual={next} onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "第二份草稿" } });
    await act(async () => { resolve({ success: true }); });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveProperty("value", "第二份草稿");
  });

  it("renders project config and visual/director manual choices", () => {
    render(
      <ManualsTab
        workflowConfig={{
          visualManualId: "ink",
          directorManualId: "narrative",
          episodeDurationMin: 8,
        }}
        setWorkflowConfig={vi.fn()}
        manualCatalog={{
          visual: [manual("ink", "visual", "水墨国风")],
          director: [manual("narrative", "director", "叙事导演")],
        }}
      />,
    );

    expect(screen.getByText("项目配置")).toBeTruthy();
    expect(screen.getByText("单集参考时长（分钟，上限 3）")).toBeTruthy();
    // 存量超限值(8)显示层即钳制为 3
    const durationInput = screen.getByPlaceholderText("例如 3") as HTMLInputElement;
    expect(durationInput.value).toBe("3");
    expect(screen.getByText("视觉手册（画风）")).toBeTruthy();
    expect(screen.getByText("导演手册")).toBeTruthy();
    expect(screen.getByText("水墨国风")).toBeTruthy();
    expect(screen.getByText("叙事导演")).toBeTruthy();
    expect(screen.getByPlaceholderText("请输入小说简介").className).toContain("flex-1");
  });

  it("loads studio manual catalogs through the split hook", () => {
    const indexSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/index.tsx",
      ),
      "utf8",
    );
    const viewModelSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useStudioViewModel.ts",
      ),
      "utf8",
    );
    const hookSource = readFileSync(
      join(
        process.cwd(),
        "frontend/components/panels/studio/useStudioManualCatalog.ts",
      ),
      "utf8",
    );

    expect(indexSource).toContain("useStudioViewModel");
    expect(indexSource).not.toContain("useStudioManualCatalog");
    expect(viewModelSource).toContain("useStudioManualCatalog");
    expect(indexSource).not.toContain("listStudioManualPresets");
    expect(indexSource).not.toContain("buildStudioManualsFromSkillFiles");
    expect(indexSource).not.toContain("studioSkills.list");
    expect(hookSource).toContain("listStudioManualPresets");
    expect(hookSource).toContain("buildStudioManualsFromSkillFiles");
    expect(hookSource).toContain("isManualSkillMarkdownPath");
  });
});
