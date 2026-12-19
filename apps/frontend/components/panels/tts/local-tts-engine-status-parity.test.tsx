// @vitest-environment jsdom
// 12-18 WP4 复审:页头引擎状态胶囊与母版卡 LocalTtsRuntimeCard「状态」行必须同一口径——
// 同一份 runtimeStatus 喂两处,文案逐字相同(含「Python 就绪，依赖未配置」这一支)。
// 母版卡不改,所以用并排渲染做行为比对,而不是读源码字符串。
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalTtsPanelHeader } from "./LocalTtsPanelPresentation";
import { LocalTtsRuntimeCard } from "./LocalTtsRuntimeCard";
import type { TtsRuntimeStatus } from "@/types/tts";

afterEach(cleanup);

const baseStatus: TtsRuntimeStatus = {
  running: false,
  installed: true,
  sidecarAvailable: true,
  pythonInstalled: true,
  dependenciesReady: true,
  managed: true,
  port: 17593,
  baseUrl: "http://127.0.0.1:17593",
  setupStage: "idle",
};

const cases: Array<[string, Partial<TtsRuntimeStatus> | null, boolean]> = [
  ["运行中", { running: true }, false],
  ["运行中（残留进程）", { running: true, managed: false }, false],
  ["已安装，未运行", {}, false],
  ["Python 就绪，依赖未配置", { dependenciesReady: false }, false],
  ["未配置", { pythonInstalled: false }, false],
  ["未安装", { pythonInstalled: false, sidecarAvailable: false, installed: false }, false],
  ["检测中…", null, false],
  ["检测失败", null, true],
];

function renderCard(status: TtsRuntimeStatus | null, statusError: boolean) {
  return render(
    <LocalTtsRuntimeCard
      runtimeStatus={status}
      modelCacheInfo={null}
      draftModelCacheDir=""
      starting={false}
      statusError={statusError}
      refreshing={false}
      applyingModelCacheDir={false}
      modelCacheDirty={false}
      migratingStorage={false}
      onModelCacheDirChange={vi.fn()}
      onApplyModelCacheDir={vi.fn()}
      onSelectModelCacheDir={vi.fn()}
      onOpenModelCacheDir={vi.fn()}
      onResetModelCacheDir={vi.fn()}
      onMigrateStorage={vi.fn()}
      onManualRefresh={vi.fn()}
      onStart={vi.fn()}
      onStop={vi.fn()}
    />,
  );
}

describe("LocalTtsPanelHeader 引擎状态口径跟随 LocalTtsRuntimeCard", () => {
  it.each(cases)("卡片写「%s」时页头胶囊同文案", (expected, overrides, statusError) => {
    const status = overrides === null ? null : { ...baseStatus, ...overrides };
    const card = renderCard(status, statusError);
    // 卡片的「状态：」行 = 标签后面紧跟的那个值
    const cardValue = within(card.container).getByText("状态：").nextElementSibling?.textContent;
    expect(cardValue).toBe(expected);
    cleanup();

    render(<LocalTtsPanelHeader status={status} statusError={statusError} starting={false} />);
    // PanelHeader 结构 = 标题块 + 右侧徽位,徽位(状态胶囊)是最后一个子元素
    const pill = screen.getByRole("banner").lastElementChild;
    expect(pill?.textContent).toBe(expected);
  });

  it("启动中是页头独有的进行时覆盖(卡片由启动按钮与进度横幅承担)", () => {
    render(<LocalTtsPanelHeader status={baseStatus} starting />);
    expect(screen.getByRole("banner").lastElementChild?.textContent).toBe("引擎启动中…");
  });

  it("页头 = PanelHeader(h1 标题块 + overline)+ 引擎状态胶囊", () => {
    render(<LocalTtsPanelHeader status={{ ...baseStatus, running: true }} starting={false} />);
    const header = screen.getByRole("banner");
    expect(header.querySelector("h1")?.textContent).toBe("本地配音");
    expect(header.textContent).toContain("LOCAL TTS");
    expect(header.textContent).toContain("运行中");
  });
});
