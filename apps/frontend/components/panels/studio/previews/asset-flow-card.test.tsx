// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AssetFlowCard } from "./asset-flow-card";

afterEach(cleanup);

it("offers the image and its workflow as independent controls", () => {
  const onOpenAssetImageWorkflow = vi.fn();
  render(<AssetFlowCard
    card={{
      id: "variant",
      name: "雪衣",
      typeLabel: "角色",
      runtimeType: "role",
      mediaPath: "https://example.test/snow.png",
      isDerived: true,
      imageWorkflowTarget: { kind: "asset", assetType: "character", id: "variant" },
    }}
    onOpenAssetImageWorkflow={onOpenAssetImageWorkflow}
  />);
  const image = screen.getByRole("button", { name: "展示大图 雪衣" });
  const workflow = screen.getByRole("button", { name: "打开雪衣图片工作流" });
  expect(workflow.contains(image)).toBe(false);
  fireEvent.click(image);
  expect(onOpenAssetImageWorkflow).not.toHaveBeenCalled();
  fireEvent.click(workflow);
  expect(onOpenAssetImageWorkflow).toHaveBeenCalledOnce();
});
