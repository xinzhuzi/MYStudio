import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 声线库下拉契约(12-18 WP4 翻转旧锁;渲染行为断言见同目录 voice-profile-select.test.tsx)。
 *
 * 旧锁(2026-05-29 提交 c824279f1,无说明的批量提交)写的是「独立 TTS 页不挂 Radix Select」;
 * 它的前提——独立 TTS 页 panels/tts/index.tsx(TTSView)——已于 2026-08-12 提交 3d437565a 删除,
 * 仓内没有任何成文理由。12-18-ui-visual-polish WP4 按主工作流裁决把声线库下拉迁到 ui/Select,
 * 本文件改锁新契约:Radix Select + 空串哨兵双向映射(voiceId 契约不变)。
 */
describe("声线库下拉 = ui/Select(12-18 WP4 翻转旧锁)", () => {
  const source = readFileSync(new URL("./LocalTtsPanel.tsx", import.meta.url), "utf8");
  const presentationSource = readFileSync(new URL("./LocalTtsPanelPresentation.tsx", import.meta.url), "utf8");
  const sectionSource = readFileSync(new URL("./VoiceProfileSection.tsx", import.meta.url), "utf8");

  it("声线库下拉挂 ui/Select:面板三件无原生 <select / <option,空串 ↔ 哨兵项双向映射", () => {
    expect(source).toContain('from "./LocalTtsPanelPresentation"');
    expect(source).toContain("Select={VoiceProfileSelect}");
    expect(presentationSource).toContain('from "@/components/ui/select"');
    expect(presentationSource).toContain("export function VoiceProfileSelect");
    expect(presentationSource).toContain("<SelectContent>");
    // 空串 → 哨兵项(未选时占位项回显);哨兵项 → 空串(对外仍回空 voiceId)
    expect(presentationSource).toContain("value={value || NO_VOICE_OPTION}");
    expect(presentationSource).toContain('onValueChange={(next) => onValueChange(next === NO_VOICE_OPTION ? "" : next)}');
    // 「音色」未选项:SelectItem 不收 value="",用哨兵
    expect(sectionSource).toContain('<SelectItem value={NO_VOICE_OPTION} disabled>');
    expect(sectionSource).toContain('from "./LocalTtsPanelPresentation"');
    expect(source).not.toMatch(/<select\b/);
    expect(presentationSource).not.toMatch(/<select\b/);
    expect(sectionSource).not.toMatch(/<select\b/);
    expect(sectionSource).not.toMatch(/<option\b/);
  });

  it("页头(PanelHeader + 引擎状态 StatusPill)只在独立态渲染;嵌入态不叠页头;状态口径与母版卡同一五支", () => {
    expect(presentationSource).toContain("export function LocalTtsPanelHeader");
    expect(presentationSource).toContain("<PanelHeader");
    expect(presentationSource).toContain("<StatusPill");
    // 全仓唯一挂载点是设置页 PluginSettingsTab 的 <LocalTtsPanelLazy embedded />:行头已有 h4 + 状态胶囊,
    // 嵌入态不再叠一层页头(ui/panel-header 硬编码 h1,在 h4 折叠行里会层级倒挂)
    expect(source).toMatch(/\{!embedded && \(\s*<LocalTtsPanelHeader /);
    // 面板里 <LocalTtsPanelHeader 只出现这一处(即上面那处受 embedded 门控的)
    expect(source.match(/<LocalTtsPanelHeader /g)?.length).toBe(1);
    expect(readFileSync(new URL("../settings/PluginSettingsTab.tsx", import.meta.url), "utf8"))
      .toContain("<LocalTtsPanelLazy embedded />");
    // 五支口径逐一与 LocalTtsRuntimeCard 的「状态」行对齐(含「Python 就绪，依赖未配置」;行为比对见
    // local-tts-engine-status-parity.test.tsx)
    expect(presentationSource).toContain("if (status.running)");
    expect(presentationSource).toContain("if (status.pythonInstalled && status.dependenciesReady)");
    expect(presentationSource).toContain("if (status.pythonInstalled)");
    expect(presentationSource).toContain("if (status.sidecarAvailable)");
    for (const label of ["运行中（残留进程）", "运行中", "已安装，未运行", "Python 就绪，依赖未配置", "未配置", "未安装", "检测中…", "检测失败"]) {
      expect(presentationSource).toContain(`"${label}"`);
    }
    // 母版卡不改
    const runtimeCardSource = readFileSync(new URL("./LocalTtsRuntimeCard.tsx", import.meta.url), "utf8");
    expect(runtimeCardSource).toContain('<Card variant="glass" className="p-5">');
    expect(runtimeCardSource).not.toContain("<PanelHeader");
  });
});

describe("LocalTtsPanel select controls", () => {
  it("keeps Zustand selectors referentially stable", () => {
    const source = readFileSync(new URL("./LocalTtsPanel.tsx", import.meta.url), "utf8");

    expect(source).not.toContain("Object.values(state.voiceProfiles)");
    expect(source).toContain("Object.values(voiceProfilesById)");
  });

  it("guards delayed polling and startup completion after unmount", () => {
    const source = readFileSync(new URL("./LocalTtsPanel.tsx", import.meta.url), "utf8");

    expect(source).toContain("let disposed = false;");
    expect(source).toContain("if (disposed) return;");
    expect(source).toContain("const mountedRef = useRef(true);");
    expect(source).toContain("if (!mountedRef.current) return;");
    expect(source).toContain("if (mountedRef.current) setStarting(false);");
  });

  it("does not offer download actions for already cached models", () => {
    const source = readFileSync(new URL("./LocalTtsPanel.tsx", import.meta.url), "utf8");
    const presentationSource = readFileSync(
      new URL("./LocalTtsPanelPresentation.tsx", import.meta.url),
      "utf8",
    );
    const modelStateSource = readFileSync(new URL("./local-tts-model-state.ts", import.meta.url), "utf8");
    const downloadedCheckIndex = modelStateSource.indexOf('if (row.downloaded) return "downloaded";');
    const progressErrorIndex = modelStateSource.indexOf('if (progress?.status === "error") return "failed";');

    expect(presentationSource).toContain('state === "missing" || state === "failed"');
    expect(presentationSource).toContain("ModelStateLabel");
    expect(presentationSource).toContain("PendingScanLabel");
    expect(presentationSource).not.toContain("重新下载");
    expect(presentationSource).not.toContain("更新");
    expect(downloadedCheckIndex).toBeGreaterThan(-1);
    expect(progressErrorIndex).toBeGreaterThan(-1);
    expect(downloadedCheckIndex).toBeLessThan(progressErrorIndex);
    expect(source).toContain("rows.find((row) => row.modelName === current.modelName)");
  });

  it("renders runtime status as full-width rows without a duplicate port field", () => {
    const source = readFileSync(new URL("./LocalTtsPanel.tsx", import.meta.url), "utf8");
    const runtimeCardSource = readFileSync(
      new URL("./LocalTtsRuntimeCard.tsx", import.meta.url),
      "utf8",
    );
    const presentationSource = readFileSync(
      new URL("./LocalTtsPanelPresentation.tsx", import.meta.url),
      "utf8",
    );

    expect(presentationSource).toContain("export function RuntimeStatusLine");
    expect(presentationSource).toContain("break-all");
    expect(source).toContain("handleManualRefresh");
    expect(source).toContain("已刷新");
    expect(source).toContain("LocalTtsRuntimeCard");
    expect(source).toContain("delete next.runtime");
    expect(runtimeCardSource).toContain("运行中（残留进程）");
    expect(runtimeCardSource).toContain('label="后端"');
    expect(runtimeCardSource).toContain('label="扫描路径"');
    expect(runtimeCardSource).not.toContain("端口：");
    expect(source).not.toContain("端口：");
  });

  it("shows the selected model cache location in the details dialog", () => {
    const source = readFileSync(new URL("./LocalTtsPanel.tsx", import.meta.url), "utf8");
    const dialogSource = readFileSync(new URL("./LocalTtsModelDetailsDialog.tsx", import.meta.url), "utf8");

    expect(source).toContain("LocalTtsModelDetailsDialog");
    expect(dialogSource).toContain("模型位置");
    expect(dialogSource).toContain("selectedModel.modelRepoPath");
    expect(dialogSource).toContain("selectedModel.modelCacheDir");
  });

  it("separates Python runtime setup progress from model downloads", () => {
    const source = readFileSync(new URL("./LocalTtsPanel.tsx", import.meta.url), "utf8");
    const runtimeCardSource = readFileSync(
      new URL("./LocalTtsRuntimeCard.tsx", import.meta.url),
      "utf8",
    );
    const presentationSource = readFileSync(
      new URL("./LocalTtsPanelPresentation.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toContain("LocalTtsRuntimeCard");
    expect(runtimeCardSource).toContain("RuntimeSetupProgress");
    expect(presentationSource).toContain("正在下载 Python 运行环境");
    expect(presentationSource).toContain("正在配置 Python 仓库");
    expect(presentationSource).toContain("正在安装 TTS 依赖");
    expect(presentationSource).toContain("本地 TTS 后端启动中");
    expect(runtimeCardSource).toContain("runtimeSetupActive");
    expect(runtimeCardSource).toContain(
      "disabled={starting || runtimeSetupActive || runtimeStatus?.installed === false}",
    );
  });

  it("keeps Python runtime configuration available in settings", () => {
    const settingsSource = readFileSync(new URL("../SettingsPanel.tsx", import.meta.url), "utf8");
    const tabsSource = readFileSync(new URL("../settings/SettingsTabsBar.tsx", import.meta.url), "utf8");
    const pythonSource = readFileSync(new URL("../settings/PythonSettingsTab.tsx", import.meta.url), "utf8");
    const hookSource = readFileSync(new URL("../settings/usePythonRuntimeSettings.ts", import.meta.url), "utf8");

    expect(tabsSource).toContain('value: "plugins"');
    expect(settingsSource).toContain("PluginSettingsTab");
    expect(pythonSource).toContain("Python 运行环境");
    expect(pythonSource).toContain("开始配置");
    expect(pythonSource).not.toContain("安装明细");
    expect(pythonSource).toContain("Python 下载源");
    expect(pythonSource).toContain("onClick={runtime.resetRuntimeUrl}");
    expect(hookSource).toContain("pythonRuntimeUrlDraft");
    expect(hookSource).toContain("setTtsRuntimeConfig");
  });
});
