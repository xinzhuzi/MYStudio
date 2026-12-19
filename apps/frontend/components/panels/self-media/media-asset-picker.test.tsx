// @vitest-environment jsdom
/**
 * MediaAssetPicker 契约(12-18 WP4 / 12-18-ui-visual-polish):
 * 原生 select multiple 换成 ui/Select(视频档)+ 主题化复选清单(图文档),
 * assetIds 对外契约不变——回传数组、未选=空数组、顺序=清单顺序(同原生 selectedOptions)。
 */

import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaAssetPicker } from "./media-asset-picker";

// 故意不按 id 顺序排:清单顺序由调用方(媒体库)决定,回传必须跟随清单顺序
const media = [
  { id: "img-b", name: "图B.png" },
  { id: "img-a", name: "图A.png" },
  { id: "img-c", name: "图C.png" },
];

beforeEach(() => {
  // Radix Select 在 jsdom 缺 scrollIntoView
  Element.prototype.scrollIntoView ??= vi.fn();
});

afterEach(cleanup);

describe("MediaAssetPicker 视频档(ui/Select 单选)", () => {
  it("占位项回显「选择当前项目素材」;选中素材回传 [id],受控值回显素材名", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <MediaAssetPicker media={media} contentType="video" value={[]} onChange={onChange} emptyLabel="素材库暂无可用" />,
    );
    const trigger = screen.getByRole("combobox", { name: "媒体资产" });
    expect(trigger.textContent).toContain("选择当前项目素材");

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "图A.png" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(["img-a"]);

    rerender(
      <MediaAssetPicker media={media} contentType="video" value={["img-a"]} onChange={onChange} emptyLabel="素材库暂无可用" />,
    );
    expect(screen.getByRole("combobox", { name: "媒体资产" }).textContent).toContain("图A.png");
  });

  it("占位项禁用:选了素材后点占位不回传(不能退回未选,同原生 disabled option)", () => {
    const onChange = vi.fn();
    render(
      <MediaAssetPicker media={media} contentType="video" value={["img-a"]} onChange={onChange} emptyLabel="素材库暂无可用" />,
    );
    fireEvent.keyDown(screen.getByRole("combobox", { name: "媒体资产" }), { key: "ArrowDown" });
    const placeholder = screen.getByRole("option", { name: "选择当前项目素材" });
    expect(placeholder.getAttribute("data-disabled")).toBe("");
    fireEvent.click(placeholder);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("没有可选素材时触发器回显空提示", () => {
    render(<MediaAssetPicker media={[]} contentType="video" value={[]} onChange={vi.fn()} emptyLabel="素材库暂无可用" />);
    expect(screen.getByRole("combobox", { name: "媒体资产" }).textContent).toContain("素材库暂无可用");
  });
});

describe("MediaAssetPicker 图文档(主题化复选清单)", () => {
  // 受控组件:挂具把回写值存回 state,勾选才会累积(与发布表单的用法一致)
  function mountPicker(initialValue: string[], candidates = media, emptyLabel = "空") {
    const onChange = vi.fn();
    function Harness() {
      const [value, setValue] = useState<string[]>(initialValue);
      return (
        <MediaAssetPicker
          media={candidates}
          contentType="image-text"
          value={value}
          onChange={(next) => { onChange(next); setValue(next); }}
          emptyLabel={emptyLabel}
        />
      );
    }
    render(<Harness />);
    return { onChange, group: screen.getByRole("group", { name: "媒体资产" }) };
  }

  it("清单带可访问名称、限高滚动;回传顺序=清单顺序而不是点选顺序", () => {
    const { onChange, group } = mountPicker([]);
    expect(group.className).toContain("overflow-y-auto");
    expect(within(group).getAllByRole("checkbox").map((node) => node.getAttribute("aria-label"))).toEqual(["图B.png", "图A.png", "图C.png"]);

    fireEvent.click(within(group).getByRole("checkbox", { name: "图A.png" }));
    fireEvent.click(within(group).getByRole("checkbox", { name: "图C.png" }));
    fireEvent.click(within(group).getByRole("checkbox", { name: "图B.png" }));
    expect(onChange.mock.calls.map(([ids]) => ids)).toEqual([
      ["img-a"],
      ["img-a", "img-c"],
      ["img-b", "img-a", "img-c"],
    ]);
  });

  it("受控值回显;取消勾选即移除;不在清单里的旧值随下一次勾选丢弃(同原生 selectedOptions)", () => {
    const { onChange, group } = mountPicker(["img-c", "stale-id"]);
    expect(within(group).getByRole("checkbox", { name: "图C.png" }).getAttribute("aria-checked")).toBe("true");
    expect(within(group).getByRole("checkbox", { name: "图A.png" }).getAttribute("aria-checked")).toBe("false");
    // 旧值不计入提示
    expect(within(group).getByText("已选 1 个")).toBeTruthy();

    fireEvent.click(within(group).getByRole("checkbox", { name: "图A.png" }));
    expect(onChange).toHaveBeenLastCalledWith(["img-a", "img-c"]);
    expect(within(group).getByRole("checkbox", { name: "图A.png" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(within(group).getByRole("checkbox", { name: "图C.png" }));
    expect(onChange).toHaveBeenLastCalledWith(["img-a"]);
    expect(within(group).getByRole("checkbox", { name: "图C.png" }).getAttribute("aria-checked")).toBe("false");

    fireEvent.click(within(group).getByRole("checkbox", { name: "图A.png" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(within(group).getByText("尚未选择素材")).toBeTruthy();
  });

  it("复选框是可聚焦的原生 button(Tab 可达、Space/Enter 走浏览器原生激活)", () => {
    const { group } = mountPicker([]);
    const checkbox = within(group).getByRole("checkbox", { name: "图A.png" });
    expect((checkbox as HTMLElement).tagName).toBe("BUTTON");
    checkbox.focus();
    expect(document.activeElement).toBe(checkbox);
  });

  it("没有可选素材时只给空提示,不渲染复选框", () => {
    const { group } = mountPicker([], [], "素材库暂无可用图片");
    expect(within(group).queryByRole("checkbox")).toBeNull();
    expect(within(group).getByText("素材库暂无可用图片")).toBeTruthy();
  });
});
