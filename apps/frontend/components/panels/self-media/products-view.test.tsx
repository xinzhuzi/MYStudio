// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProductUpsertReply, ProductUpsertRequest } from "@/lib/product/product-ipc-contract";
import { ProductsView } from "./products-view";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fillProductDraft() {
  fireEvent.click(screen.getByRole("button", { name: "新增" }));
  fireEvent.change(screen.getByRole("textbox", { name: "产品名称" }), { target: { value: "测试产品" } });
  fireEvent.change(screen.getByRole("textbox", { name: "URL 标识 (slug)" }), { target: { value: "test-product" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
}

describe("ProductsView save feedback", () => {
  it("shows the bridge error in the form and lets the same draft be saved again", async () => {
    const upsert = vi.fn<(input: ProductUpsertRequest) => Promise<ProductUpsertReply>>()
      .mockResolvedValueOnce({ success: false, error: { code: "TEST_ERROR", message: "产品存储暂不可用" } })
      .mockImplementation(async ({ product }) => ({ success: true, value: product }));
    vi.stubGlobal("productBridge", { list: async () => ({ success: true, value: [] }), upsert });
    render(<ProductsView />);

    fillProductDraft();
    expect((await screen.findByRole("alert")).textContent).toContain("产品存储暂不可用");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "产品名称" }).value).toBe("测试产品");
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByText("产品已保存")).toBeTruthy();
    expect(screen.getByText("测试产品")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains a missing bridge and clears the error when the form is reopened", async () => {
    vi.stubGlobal("productBridge", undefined);
    render(<ProductsView />);

    fillProductDraft();
    expect((await screen.findByRole("alert")).textContent).toContain("产品保存仅在桌面应用中可用");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "新增" }));

    expect(screen.queryByRole("alert")).toBeNull();
  });
});
