// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SfxGenModelRow, SfxGenRuntimeStatus } from "@/types/sfx-gen";
import { checkSfxModelReady } from "./sfx-generation-precheck";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/stores/navigation/media-panel-store", () => ({
  useMediaPanelStore: { getState: () => ({ requestSettingsTab: vi.fn(), setActiveTab: vi.fn() }) },
}));

const model = (over: Partial<SfxGenModelRow> = {}): SfxGenModelRow => ({
  modelName: "sfx-musicgen-small",
  label: "音效生成(MusicGen 引擎)",
  downloaded: true,
  sizeMb: 2479.97,
  repoId: "facebook/musicgen-small",
  enabled: true,
  ...over,
});
const statusWith = (models: SfxGenModelRow[]): SfxGenRuntimeStatus => ({
  setupStage: "idle",
  setupMessage: undefined,
  models,
  downloadStatus: "idle",
  downloadProgress: 0,
  downloadError: undefined,
  modelCacheDir: "/cache/sfx",
});

interface Bridge {
  status: ReturnType<typeof vi.fn>;
  scanModel?: ReturnType<typeof vi.fn>;
}
let bridge: Bridge;
const install = (next: Bridge) => {
  bridge = next;
  vi.stubGlobal("sfxGenRuntime", next);
};
afterEach(() => {
  vi.unstubAllGlobals();
});

// 1215 F5:主进程那份模型清单只有扫过盘才有内容——应用新启动后是空的,进过设置页才补上。
// 预检只读清单,所以模型明明在盘上也判成「未就绪」;清单空着时先扫一次盘再判。
describe("checkSfxModelReady(生成音效前的模型预检)", () => {
  it("应用新启动、清单还空着:先扫一次盘,模型在盘上就判就绪", async () => {
    const scanned = statusWith([model()]);
    const status = vi.fn().mockResolvedValueOnce(statusWith([])).mockResolvedValue(scanned);
    install({ status, scanModel: vi.fn(async () => ({ models: scanned.models })) });

    await expect(checkSfxModelReady()).resolves.toBe("ready");
    expect(bridge.scanModel).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledTimes(2);
  });

  it("扫完盘模型确实不在:仍是「缺模型」", async () => {
    const status = vi.fn().mockResolvedValue(statusWith([]));
    install({ status, scanModel: vi.fn(async () => ({ models: [] })) });

    await expect(checkSfxModelReady()).resolves.toBe("missing");
    expect(bridge.scanModel).toHaveBeenCalledTimes(1);
  });

  it("清单里已有启用的模型:不扫盘,直接按它判(在=就绪;没下载=缺)", async () => {
    const status = vi.fn().mockResolvedValue(statusWith([model()]));
    install({ status, scanModel: vi.fn(async () => ({ models: [] })) });
    await expect(checkSfxModelReady()).resolves.toBe("ready");
    expect(bridge.scanModel).not.toHaveBeenCalled();

    install({ status: vi.fn().mockResolvedValue(statusWith([model({ downloaded: false })])), scanModel: vi.fn() });
    await expect(checkSfxModelReady()).resolves.toBe("missing");
    expect(bridge.scanModel).not.toHaveBeenCalled();
  });

  it("扫盘这一步出错:照原来的判法给「缺模型」,不变成「不可用」", async () => {
    const status = vi.fn().mockResolvedValue(statusWith([]));
    install({ status, scanModel: vi.fn(async () => { throw new Error("python 起不来"); }) });

    await expect(checkSfxModelReady()).resolves.toBe("missing");
  });

  it("旧桥上没有扫盘口:只读清单,清单空着就是「缺模型」", async () => {
    install({ status: vi.fn().mockResolvedValue(statusWith([])) });
    await expect(checkSfxModelReady()).resolves.toBe("missing");
  });

  it("没有桥(网页模式):不可用", async () => {
    vi.stubGlobal("sfxGenRuntime", undefined);
    await expect(checkSfxModelReady()).resolves.toBe("unknown");
  });
});
