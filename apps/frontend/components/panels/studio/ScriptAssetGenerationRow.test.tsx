// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AssetGenerationRow } from "./ScriptAssetGenerationRow";
import type { AssetRow } from "./script-asset-generation-model";

afterEach(cleanup);

it("keeps opening the asset separate from keyboard access to storing it", () => {
  const row: AssetRow = { id: "prop-1", type: "prop", name: "道具样例" };
  const onOpenAsset = vi.fn();
  const onStoreAsset = vi.fn();
  render(<AssetGenerationRow row={row} onOpenAsset={onOpenAsset} onStoreAsset={onStoreAsset} />);
  const open = screen.getByRole("button", { name: "打开资产 道具样例" });
  const store = screen.getByRole("button", { name: "放入资产库" });

  store.focus();
  fireEvent.keyDown(store, { key: "Enter" });
  fireEvent.click(store);
  expect(onOpenAsset).not.toHaveBeenCalled();
  expect(onStoreAsset).toHaveBeenCalledExactlyOnceWith(row);
  expect(open.contains(store)).toBe(false);

  fireEvent.click(open);
  expect(onOpenAsset).toHaveBeenCalledExactlyOnceWith(row);
});
