// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CharacterSelector } from "./character-selector";
import { MediaLibrarySelector } from "./media-library-selector";
import { SceneLibrarySelector } from "./scene-library-selector";

const imageUrl = "local-image://test/missing.png";

vi.mock("@/stores/library/character-library-store", () => ({
  useCharacterLibraryStore: () => ({
    characters: [{
      id: "character",
      name: "主角",
      views: [{ imageUrl }],
      variations: [{ id: "variant", name: "雨衣", referenceImage: imageUrl }],
    }],
  }),
}));

vi.mock("@/stores/library/scene-store", () => ({
  useSceneStore: () => ({
    scenes: [{ id: "scene", name: "庭院", referenceImage: imageUrl }],
  }),
}));

vi.mock("@/stores/media/media-store", () => ({
  useMediaStore: () => ({
    mediaFiles: [{ id: "media", name: "参考照片", type: "image", url: imageUrl }],
    folders: [],
  }),
}));

vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: () => ({
    resourceSharing: { shareCharacters: true, shareScenes: true, shareMedia: true },
  }),
}));

vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: () => ({ activeProjectId: "project" }),
}));

afterEach(cleanup);

it("keeps character thumbnails and variation selection usable after a failed image", () => {
  const onChangeVariation = vi.fn();
  render(<CharacterSelector selectedIds={["character"]} onChange={vi.fn()} onChangeVariation={onChangeVariation} />);
  fireEvent.click(screen.getByRole("button", { name: "已选 1 个" }));

  for (const name of ["主角", "基础定妆照", "雨衣"]) {
    fireEvent.error(screen.getByAltText(name));
    const option = screen.getByRole("button", { name });
    expect(within(option).getByText("图片加载失败").parentElement?.classList).toContain(name === "主角" ? "w-6" : "w-8");
  }

  fireEvent.click(screen.getByRole("button", { name: "雨衣" }));
  expect(onChangeVariation).toHaveBeenCalledWith("character", "variant");
});

it("keeps a failed scene thumbnail at 48 pixels and still selects its original reference", () => {
  const onChange = vi.fn();
  render(<SceneLibrarySelector sceneId={1} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "场景参考" }));
  fireEvent.error(screen.getByAltText("庭院"));

  const option = screen.getByRole("button", { name: "庭院" });
  const placeholder = within(option).getByText("图片加载失败").parentElement;
  expect(placeholder?.classList).toContain("w-12");
  expect(placeholder?.classList).toContain("h-12");
  fireEvent.click(option);
  expect(onChange).toHaveBeenCalledWith("scene", undefined, imageUrl, undefined);
});

it("shows a media failure within its tile without changing the chosen URL", () => {
  const onSelect = vi.fn();
  render(<MediaLibrarySelector sceneId={1} onSelect={onSelect} />);
  fireEvent.click(screen.getByRole("button", { name: "从素材库" }));

  const option = screen.getByRole("button", { name: "参考照片" });
  fireEvent.error(within(option).getByAltText("参考照片"));
  expect(within(option).getByText("图片加载失败")).toBeTruthy();
  fireEvent.click(option);
  expect(onSelect).toHaveBeenCalledWith(imageUrl);
});
