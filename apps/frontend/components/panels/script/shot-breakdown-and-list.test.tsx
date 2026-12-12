// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ScriptData, Shot } from "@/types/script";
import { EpisodeTree } from "./episode-tree";
import { EpisodeTreeCharacterCalibrationDialogs } from "./episode-tree-character-calibration-dialogs";
import { EpisodeTreeTrailerPanel } from "./episode-tree-trailer-panel";
import { ScriptInputSettings } from "./script-input-settings";
import { ShotBreakdown } from "./shot-breakdown";
import { ShotList } from "./shot-list";

const mocks = vi.hoisted(() => ({
  batch: vi.fn(),
  image: vi.fn(),
  updateShot: vi.fn(),
  setBatchProgress: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: { featureConfig: () => ({ apiKey: "fixture", baseUrl: "https://example.invalid", models: ["fixture"] }) },
}));
vi.mock("@/lib/script/shot-generator", () => ({
  batchGenerateShotImages: mocks.batch,
  generateShotImage: mocks.image,
  generateShotVideo: vi.fn(),
}));
vi.mock("@/stores/script/script-store", () => ({
  useScriptStore: () => ({ updateShot: mocks.updateShot, setBatchProgress: mocks.setBatchProgress }),
}));
vi.mock("@/stores/library/character-library-store", () => ({
  useCharacterLibraryStore: () => ({ characters: [], getCharacterById: vi.fn(), getVariationById: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: vi.fn(), info: mocks.info } }));

const shots: Shot[] = [1, 2].map((index) => ({
  id: `shot-${index}`, index, sceneRefId: "scene", actionSummary: `动作 ${index}`,
  dialogue: index === 1 ? "对白" : undefined, characterIds: [], characterVariations: {},
  imageStatus: "idle", imageProgress: 0, videoStatus: "idle", videoProgress: 0,
}));
const scriptData: ScriptData = {
  title: "试镜", language: "中文", characters: [], episodes: [], storyParagraphs: [],
  scenes: [{ id: "scene", location: "客厅", time: "白天", atmosphere: "安静" }],
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("places each index beside the corresponding shot and keeps the sticky scene surface valid", () => {
  const onShotClick = vi.fn();
  const { container } = render(<ShotBreakdown shots={shots} scriptData={scriptData} onShotClick={onShotClick} />);
  expect(container.querySelector('[class*="bg-muted/60/"]')).toBeNull();
  const index = screen.getByText("01").closest("button");
  const shot = screen.getByText("动作 1").closest("button");
  expect(index?.parentElement).toBe(shot?.parentElement);
  fireEvent.click(index!);
  expect(onShotClick).toHaveBeenCalledWith(shots[0]);
});

it("clears the batch lock and progress after rejection", async () => {
  mocks.batch.mockRejectedValue(new Error("batch rejected"));
  render(<ShotList projectId="a" shots={shots} styleId="" />);
  fireEvent.click(screen.getByRole("button", { name: "批量生成图片" }));

  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("batch rejected")));
  expect(mocks.setBatchProgress).toHaveBeenLastCalledWith("a", null);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "批量生成图片" }).disabled).toBe(false);
});

it("does not report completion while a shot image is still generating elsewhere", () => {
  render(<ShotList projectId="a" styleId="" shots={[
    { ...shots[0], imageStatus: "completed" },
    { ...shots[1], imageStatus: "generating" },
  ]} />);
  fireEvent.click(screen.getByRole("button", { name: "批量生成图片" }));
  expect(mocks.info).toHaveBeenCalledExactlyOnceWith("分镜图片正在生成，请稍候");
  expect(mocks.batch).not.toHaveBeenCalled();
});

it("starts only one batch in the same event turn and unlocks after progress then failure", async () => {
  let reject!: (error: Error) => void;
  mocks.batch.mockImplementation((_shots, _config, onProgress) => {
    onProgress(shots[0].id, 30);
    return new Promise((_resolve, fail) => { reject = fail; });
  });
  render(<ShotList projectId="a" shots={shots} styleId="" />);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "批量生成图片" });
  act(() => {
    button.click();
    button.click();
  });
  const launches = mocks.batch.mock.calls.length;
  await act(async () => { reject(new Error("interrupted after progress")); });
  expect(launches).toBe(1);
  expect(mocks.updateShot).toHaveBeenLastCalledWith("a", shots[0].id, {
    imageStatus: "failed",
    imageError: "interrupted after progress",
  });
  expect(mocks.setBatchProgress).toHaveBeenLastCalledWith("a", null);
  expect(button.disabled).toBe(false);
});

it("keeps a second shot busy when the first completes", async () => {
  const finish: Array<(url: string) => void> = [];
  mocks.image.mockImplementation(() => new Promise((resolve) => { finish.push(resolve); }));
  render(<ShotList projectId="a" shots={shots} styleId="" />);
  const [first, second] = screen.getAllByRole<HTMLButtonElement>("button", { name: "生成图片" });
  fireEvent.click(first);
  fireEvent.click(second);
  expect(mocks.image).toHaveBeenCalledTimes(2);
  expect(first.disabled).toBe(true);
  expect(second.disabled).toBe(true);

  await act(async () => finish[0]("first.png"));
  expect(first.disabled).toBe(false);
  expect(second.disabled).toBe(true);
  await act(async () => finish[1]("second.png"));
  expect(second.disabled).toBe(false);
});

it("shows the stored non-preset shot count when switching modes or projects", () => {
  const props = {
    language: "中文", targetDuration: "auto", styleId: "", parseStatus: "idle" as const,
    onLanguageChange: vi.fn(), onDurationChange: vi.fn(), onStyleChange: vi.fn(),
  };
  const { rerender } = render(<ScriptInputSettings {...props} mode="import" shotCount="13" />);
  expect(screen.getByDisplayValue("13")).toBeTruthy();
  rerender(<ScriptInputSettings {...props} mode="create" shotCount="21" />);
  expect(screen.getByDisplayValue("21")).toBeTruthy();
  rerender(<ScriptInputSettings {...props} mode="create" shotCount="3" />);
  expect(screen.queryByRole("spinbutton")).toBeNull();
});

it("preserves the full record when keeping a manually removed character", () => {
  const character = { id: "original", name: "制片人", role: "发起项目", tags: ["supporting"] };
  const onConfirm = vi.fn();
  render(<EpisodeTreeCharacterCalibrationDialogs calibrationOpen pendingCharacters={[character]}
    filteredOpen={false} onFilteredOpenChange={vi.fn()} onConfirm={onConfirm} />);
  fireEvent.click(screen.getByRole("button", { name: "移除制片人" }));
  fireEvent.click(screen.getByRole("button", { name: "全部保留" }));
  expect(onConfirm).toHaveBeenCalledWith([character], []);
});

it("keeps the edited character draft and AI metadata after ignoring a closed lookup", async () => {
  const foundCharacter = { id: "found", name: "AI 名称", role: "制作人", tags: ["supporting"] };
  const found = { found: true, name: foundCharacter.name, message: "", character: foundCharacter };
  let finishOld!: (result: typeof found) => void;
  const lookup = vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
    .mockResolvedValueOnce(found);
  const onAddCharacter = vi.fn();
  render(<EpisodeTree scriptData={scriptData} shots={[]} selectedItemId={null} selectedItemType={null}
    onSelectItem={vi.fn()} onAIFindCharacter={lookup} onAddCharacter={onAddCharacter} />);
  const begin = (value: string) => {
    fireEvent.click(screen.getByRole("button", { name: "添加角色" }));
    const query = screen.getByPlaceholderText("输入角色名或描述...");
    fireEvent.change(query, { target: { value } });
    fireEvent.keyDown(query, { key: "Enter" });
  };
  begin("旧请求");
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  begin("新请求");
  fireEvent.click(await screen.findByRole("button", { name: "确认添加" }));
  const name = screen.getByLabelText("角色名");
  fireEvent.change(name, { target: { value: "手改名称" } });
  await act(async () => finishOld({ ...found, character: { ...foundCharacter, id: "old", name: "旧名称" } }));
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(onAddCharacter).toHaveBeenCalledWith(expect.objectContaining({ ...foundCharacter, name: "手改名称" }));
});

it("keeps trailer generation busy until the callback settles", async () => {
  let finish!: () => void;
  const generate = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  render(<EpisodeTreeTrailerPanel shots={shots} trailerApiOptions={{}} selectedItemId={null}
    selectedItemType={null} onSelectItem={vi.fn()} onGenerateTrailer={generate} />);
  fireEvent.click(screen.getByRole("button", { name: "AI 智能挑选分镜" }));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /AI 分析中/ }).disabled).toBe(true);
  await act(async () => finish());
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "AI 智能挑选分镜" }).disabled).toBe(false);
});
