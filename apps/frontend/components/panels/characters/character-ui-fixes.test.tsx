// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Character } from "@/stores/library/character-library-store";
import { CharacterCard } from "./character-card";
import { CharacterDetail } from "./character-detail";
import { CharacterGenerator } from "./character-generator";

const { updateCharacter, generateImage, generation, setGenerationStatus, setGeneratingCharacter } = vi.hoisted(() => {
  const generation = { generatingCharacterId: null as string | null };
  return {
    updateCharacter: vi.fn(),
    generateImage: vi.fn(),
    generation,
    setGenerationStatus: vi.fn(),
    setGeneratingCharacter: vi.fn((id: string | null) => { generation.generatingCharacterId = id; }),
  };
});
vi.mock("@/stores/library/character-library-store", () => ({
  useCharacterLibraryStore: Object.assign(
    () => ({ updateCharacter, setGenerationStatus, setGeneratingCharacter }),
    { getState: () => generation },
  ),
}));
vi.mock("@/lib/ai/ai-manager", () => ({ aiManager: { image: generateImage } }));
vi.mock("@/stores/media/media-store", () => ({
  useMediaStore: () => ({}),
}));
vi.mock("./wardrobe-modal", () => ({ WardrobeModal: () => null }));

afterEach(() => {
  cleanup();
  generation.generatingCharacterId = null;
  vi.clearAllMocks();
});

const character: Character = {
  id: "first",
  name: "云昭",
  description: "初始描述",
  visualTraits: "",
  variations: [],
  views: [
    { viewType: "front", imageUrl: "https://example.test/front.png", generatedAt: 1 },
    { viewType: "side", imageUrl: "https://example.test/side.png", generatedAt: 1 },
  ],
  createdAt: 1,
  updatedAt: 1,
};
const other: Character = {
  ...character,
  id: "second",
  name: "越衡",
  description: "另一角色的描述",
  views: [{ viewType: "front", imageUrl: "https://example.test/other.png", generatedAt: 1 }],
};

it("does not save a draft when focus moves to the rename cancel button", () => {
  const { container } = render(
    <CharacterCard character={character} isSelected={false} onSelect={vi.fn()} onDelete={vi.fn()} />,
  );
  const rename = screen.queryByRole("button", { name: "改名" }) ?? container.querySelector("button")!;
  fireEvent.click(rename);
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "未提交" } });
  const cancel = screen.queryByRole("button", { name: "取消改名" })
    ?? input.parentElement!.parentElement!.querySelectorAll("button")[1];
  if (fireEvent.mouseDown(cancel)) act(() => cancel.focus());
  fireEvent.click(cancel);
  expect(updateCharacter).not.toHaveBeenCalled();
  expect(screen.getByText(character.name)).toBeTruthy();
});

it("exposes an expanded view as a focusable control without nested buttons", () => {
  const onSelect = vi.fn();
  render(<CharacterCard character={character} isSelected onSelect={onSelect} onDelete={vi.fn()} />);
  const view = screen.getByRole("button", { name: "角色视图：正面" });
  view.focus();
  expect(document.activeElement).toBe(view);
  expect(view.parentElement?.closest('button, [role="button"]')).toBeNull();
  fireEvent.click(view);
  expect(onSelect).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "选择角色 云昭" }));
});

it("toggles a sheet checkbox exactly once per click", () => {
  render(<CharacterGenerator character={character} />);
  const checkbox = screen.getAllByRole("checkbox")[0];
  expect(checkbox.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(checkbox);
  expect(checkbox.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(screen.getByText("三视图"));
  expect(checkbox.getAttribute("aria-checked")).toBe("true");
});

it("shows the next character's description instead of the previous draft", () => {
  const { rerender } = render(<CharacterGenerator character={character} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "未提交" } });
  rerender(<CharacterGenerator character={other} />);
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(other.description);
});

it("does not settle the new character's generation when the old request finishes", async () => {
  let resolveFirst!: (result: { imageUrl: string }) => void;
  let resolveSecond!: (result: { imageUrl: string }) => void;
  generateImage
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve; }));
  const { rerender } = render(<CharacterGenerator character={character} />);
  fireEvent.click(screen.getByRole("button", { name: "重新生成设定图" }));
  rerender(<CharacterGenerator character={other} />);
  fireEvent.click(screen.getByRole("button", { name: "重新生成设定图" }));
  await act(async () => resolveFirst({ imageUrl: "/old.png" }));
  expect(generation.generatingCharacterId).toBe(other.id);
  expect(setGenerationStatus).toHaveBeenLastCalledWith("generating");
  expect(screen.queryByText("预览角色设定图")).toBeNull();
  await act(async () => resolveSecond({ imageUrl: "/new.png" }));
  expect(setGenerationStatus).toHaveBeenLastCalledWith("completed");
  expect(screen.getByText("预览角色设定图")).toBeTruthy();
});

it("keeps A2 in progress when A1 completes after switching from A to B and back", async () => {
  const settle: ((result: { imageUrl: string }) => void)[] = [];
  generateImage.mockImplementation(() => new Promise(resolve => { settle.push(resolve); }));
  const { rerender } = render(<CharacterGenerator character={character} />);
  const generate = () => fireEvent.click(screen.getByRole("button", { name: "重新生成设定图" }));
  generate();
  rerender(<CharacterGenerator character={other} />);
  generate();
  rerender(<CharacterGenerator character={character} />);
  generate();

  await act(async () => settle[0]({ imageUrl: "/old-a.png" }));
  expect(generation.generatingCharacterId).toBe(character.id);
  expect(setGenerationStatus).toHaveBeenLastCalledWith("generating");
  await act(async () => settle[1]({ imageUrl: "/old-b.png" }));
  expect(screen.queryByText("预览角色设定图")).toBeNull();
  await act(async () => settle[2]({ imageUrl: "/current-a.png" }));
  expect(setGenerationStatus).toHaveBeenLastCalledWith("completed");
  expect(screen.getByText("预览角色设定图")).toBeTruthy();
  generateImage.mockReset();
});

it("returns to the first view and closes rename when the character changes", () => {
  const { container, rerender } = render(<CharacterDetail character={character} />);
  fireEvent.click(screen.getByRole("button", { name: "侧面" }));
  expect(screen.getAllByAltText(`${character.name} - 侧面`)[0].getAttribute("src")).toContain("side.png");
  const rename = screen.queryByRole("button", { name: "改名" }) ?? container.querySelector("button")!;
  fireEvent.click(rename);
  fireEvent.change(screen.getByDisplayValue(character.name), { target: { value: "未提交" } });
  rerender(<CharacterDetail character={other} />);
  expect(screen.queryByDisplayValue("未提交")).toBeNull();
  expect(screen.getAllByAltText(`${other.name} - 正面`)[0].getAttribute("src")).toContain("other.png");
});
