// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TtsStudio } from "./TtsStudio";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  create: vi.fn(async (_request: unknown) => ({ id: "profile" })),
  getStatus: vi.fn(),
}));
vi.mock("@/lib/bridge/studio-assets", () => ({
  getStudioAssetsBridge: () => ({
    list: async () => ({ items: [{ id: "a", name: "参考声线", filePath: "/mock.wav" }] }),
    get: mocks.get,
  }),
}));
vi.mock("@/lib/tts/client", () => ({
  createBackendVoiceProfile: mocks.create,
  fetchGenerationAudio: vi.fn(),
  getGenerationStatus: mocks.getStatus,
  getTtsRuntimeStatus: async () => ({ running: true }),
  startTtsRuntime: vi.fn(),
}));
vi.mock("@/lib/ai/ai-manager", () => ({
  aiManager: { tts: async () => ({ id: "generation", status: "generating" }) },
}));

it("submits the loaded reference text and cancels polling on unmount", async () => {
  let finish!: (detail: { description: string }) => void;
  mocks.get.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const { unmount } = render(<TtsStudio />);
  fireEvent.click(screen.getByRole("button", { name: /音色/ }));
  fireEvent.click(await screen.findByRole("button", { name: "参考声线" }));
  fireEvent.change(screen.getByPlaceholderText(/输入要合成的文本/), { target: { value: "合成样本" } });
  await act(async () => finish({ description: "数据库参考文本" }));
  vi.useFakeTimers();
  try {
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "生成语音" })));
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ referenceText: "数据库参考文本" }));
    unmount();
    await vi.advanceTimersByTimeAsync(2100);
    expect(mocks.getStatus).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
