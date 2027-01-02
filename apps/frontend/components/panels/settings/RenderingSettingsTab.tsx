import { Check, ChevronDown, CloudFog, Download, Film, Loader2, Palette, Plus, RefreshCw, RotateCcw, Type, Volume2, Wrench } from "lucide-react";
import React from "react";
import { toast } from "sonner";
import "@fontsource/noto-sans-sc/900.css";
import "@fontsource/noto-serif-sc/900.css";
import "@fontsource/ma-shan-zheng/400.css";
import "@fontsource/zhi-mang-xing/400.css";
import "@fontsource/long-cang/400.css";
import "@fontsource/liu-jian-mao-cao/400.css";
import "lxgw-wenkai-webfont/lxgwwenkai-regular.css";
import { Button } from "@/components/ui/button";
import { HyperFramesRegistrySection } from "./HyperFramesRegistrySection";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useRemotionRuntimeSettings } from "./useRemotionRuntimeSettings";
import { useVideoWorkflowPlugins } from "./useVideoWorkflowPlugins";
import type { VideoWorkflowPluginId, VideoWorkflowPluginStatusV1 } from "@rendering/contracts/video-workflow";
import { useStudioStore } from "@/stores/studio/studio-store";
import { CINEMATIC_LUTS } from "@/lib/studio/remotion/cinematic-luts";
import { detectChapterGradeTemperatureConflict } from "@/lib/studio/remotion/chapter-grade-conflict";
import { getExtendedStoryboardFactionData } from "@/lib/studio/visual-manual-style-tokens";
import {
  DEFAULT_SUBTITLE_FONT_ID,
  SUBTITLE_FONT_CATEGORIES,
  SUBTITLE_FONT_CATEGORY_LABELS,
  SUBTITLE_FONT_IDS,
  SUBTITLE_FONT_STYLES,
  resolveSubtitleFontStyle,
  subtitleTextShadow,
} from "@/lib/studio/remotion/subtitle-fonts";

const SUBTITLE_FONT_SAMPLE_TEXT = "道劫风云，剑指苍穹。";

/** 章节色调下拉选项：32 张 cn-* 中国风卡（中文名取 description 冒号前，
 * 情绪摘要取冒号后破折号前的场景短语；权威=cinematic-luts.ts 闭集）。 */
const CN_LUT_OPTIONS = CINEMATIC_LUTS
  .filter((lut) => lut.lutId.startsWith("cn-"))
  .map((lut) => {
    const [name, ...rest] = lut.description.split(":");
    const mood = rest.join(":").split("——")[0]?.trim() ?? "";
    return { lutId: lut.lutId, label: mood ? `${name} · ${mood}` : name };
  });

/** 字体选项卡：内置与自定义共用，样式经注册表统一解析（含 custom:*）。 */
function FontOptionCard(props: { id: string; selected: boolean; onSelect: () => void }) {
  const style = resolveSubtitleFontStyle(props.id);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      onClick={props.onSelect}
      className={`w-full rounded-xl border p-4 text-left transition-colors ${props.selected ? "border-primary bg-primary/10" : "border-border hover:bg-muted/40"}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-foreground">{style.label}</span>
        {props.selected && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{style.description}</p>
      {/* 样张=该字体成片输出的真实样式(同字体/字重/暖白/描边),缩放到卡片尺寸 */}
      <div className="mt-3 flex justify-center overflow-hidden rounded-lg bg-black/80 px-3 py-2.5" aria-hidden="true">
        <span
          style={{
            fontFamily: style.fontFamily,
            fontWeight: style.fontWeight,
            fontSize: 24,
            lineHeight: 1.4,
            letterSpacing: style.letterSpacing,
            color: style.color,
            textShadow: subtitleTextShadow(2),
            whiteSpace: "nowrap",
          }}
        >
          {SUBTITLE_FONT_SAMPLE_TEXT}
        </span>
      </div>
    </button>
  );
}

/** 折叠状态记忆键：值为被折叠模块 id 数组；无记忆时默认全折叠（08-18 用户拍板）。 */
const COLLAPSE_STORAGE_KEY = "mystudio.settings.rendering.collapsedModules";

function readCollapsedModules(): Set<string> {
  try {
    const raw = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
    // null = 从未手动折叠过 → 全折叠起步；有记忆则完全按用户的显式选择。
    if (raw === null) return new Set(ALL_MODULE_IDS);
    const ids = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(ids) ? ids.map(String) : ALL_MODULE_IDS);
  } catch {
    return new Set(ALL_MODULE_IDS);
  }
}

const RENDERER_OPTIONS = [
  {
    id: "remotion" as const,
    title: "Remotion",
    description: "使用原生 Remotion Composition、Studio 与 renderMedia 生成分镜和章节视频。",
  },
];

const PLUGIN_DEFINITIONS: Array<{ id: VideoWorkflowPluginId; title: string; description: string }> = [
  { id: "remotion", title: "Remotion", description: "最后一步:正式的 Composition、Studio 与章节视频渲染;浏览器运行时在下方 Headless Shell 区准备。" },
  { id: "hyperframes", title: "HyperFrames", description: "第二步(时间线确认后):生成透明动效 overlay,无动效也会记录 no-op artifact;复用 Electron 内置 Node,无需额外下载。" },
  { id: "video-use", title: "video-use", description: "第一步:原文对齐、EDL、字幕时间轴、调色、preview 与自评;复用本地配置页的 Python 3.12。" },
  { id: "video-shotcraft", title: "Video ShotCraft", description: "镜头配方卡知识库（152 卡 + Remotion 参考实现 + 制作方法论，Apache-2.0）；供镜头动效决策与人工查阅，不进入执行门禁。" },
  { id: "seedance-prompt", title: "Seedance Prompt Skill", description: "仅提供 Seedance 提示词能力，不进入视频执行门禁。" },
];

const ALL_MODULE_IDS = ["ffmpeg-shared", ...PLUGIN_DEFINITIONS.map((definition) => `plugin-${definition.id}`)];

type VideoWorkflowPluginsController = ReturnType<typeof useVideoWorkflowPlugins>;

type RenderingSettingsTabProps = {
  embedded?: boolean;
  /** 父级(PluginSettingsTab)已持有的那一份插件状态——行胶囊就是从它算的;传入则卡与行胶囊同源。 */
  videoPlugins?: VideoWorkflowPluginsController;
};

export function RenderingSettingsTab(props: RenderingSettingsTabProps) {
  // 0102:拿到父级传入的那一份就直接用,不再自取(否则两份 state 各更新各的,点卡内「刷新状态」
  // 行胶囊不跟着变);独立渲染(没拿到 prop)才自己调。
  return props.videoPlugins
    ? <RenderingSettingsTabContent {...props} plugins={props.videoPlugins} />
    : <RenderingSettingsTabSelfHosted {...props} />;
}

function RenderingSettingsTabSelfHosted(props: RenderingSettingsTabProps) {
  const plugins = useVideoWorkflowPlugins();
  return <RenderingSettingsTabContent {...props} plugins={plugins} />;
}

function RenderingSettingsTabContent({ embedded = false, plugins }: RenderingSettingsTabProps & { plugins: VideoWorkflowPluginsController }) {
  const runtime = useRemotionRuntimeSettings();
  const workflowConfig = useStudioStore((state) => state.workflowConfig);
  const setWorkflowConfig = useStudioStore((state) => state.setWorkflowConfig);
  const storyboards = useStudioStore((state) => state.storyboards);
  const selectedSubtitleFont = workflowConfig.subtitleFont ?? DEFAULT_SUBTITLE_FONT_ID;
  // 自定义字体：主进程 <userData>/SubtitleFonts 管理，UI 侧 FontFace 挂样张。
  const [customFonts, setCustomFonts] = React.useState<Array<{ id: string; label: string; family: string; fileName: string; sizeBytes: number }>>([]);
  const [importingFont, setImportingFont] = React.useState(false);
  const refreshCustomFonts = React.useCallback(async () => {
    try {
      const list = await window.subtitleFonts?.list();
      if (Array.isArray(list)) setCustomFonts(list);
    } catch {
      // 桥未接入（测试环境）保持空列表
    }
  }, []);
  React.useEffect(() => { void refreshCustomFonts(); }, [refreshCustomFonts]);
  const ensureCustomFontFace = React.useCallback(async (fontId: string, family: string) => {
    if (document.fonts.check(`400 24px "${family}"`)) return;
    try {
      const reply = await window.subtitleFonts?.read(fontId);
      if (!reply?.success || !reply.data) return;
      const loaded = new FontFace(family, reply.data);
      await loaded.load();
      document.fonts.add(loaded);
    } catch {
      // 读取/加载失败：样张回退系统楷体，不阻塞设置页
    }
  }, []);
  React.useEffect(() => {
    for (const font of customFonts) void ensureCustomFontFace(font.id, font.family);
  }, [customFonts, ensureCustomFontFace]);
  const importCustomFont = async () => {
    setImportingFont(true);
    try {
      const reply = await window.subtitleFonts?.import();
      if (!reply) throw new Error("当前环境未接入字体导入");
      if (!reply.success) {
        if (reply.code !== "canceled") toast.error(`导入失败: ${reply.message ?? reply.code}`);
        return;
      }
      await refreshCustomFonts();
      toast.success(`已导入「${reply.font.label}」，选择后对新发起的渲染生效`);
    } catch (error) {
      toast.error(`导入失败: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setImportingFont(false);
    }
  };
  // 模块折叠：默认全折叠（08-18 用户改拍板），手动展开/折叠后 localStorage 记忆。
  const [collapsedModules, setCollapsedModules] = React.useState<Set<string>>(() => readCollapsedModules());
  // D3 硬件加速渲染开关（render-hw.json 经 IPC；严禁进 plan.renderSettings——M2）。
  const [hwRendering, setHwRendering] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    let alive = true;
    window.renderHw?.get().then((s) => { if (alive) setHwRendering(s.hardwareAcceleration); }).catch(() => { if (alive) setHwRendering(false); });
    return () => { alive = false; };
  }, []);
  const toggleHwRendering = (next: boolean) => {
    setHwRendering(next);
    window.renderHw?.set({ hardwareAcceleration: next }).then((s) => setHwRendering(s.hardwareAcceleration))
      .then(() => toast.success(next ? "硬件加速渲染已开启：后续渲染使用系统 Chrome（Metal GPU）" : "已切回默认软渲（headless-shell + swangle）"))
      .catch(() => toast.error("硬件加速渲染设置写入失败"));
  };
  const toggleModuleCollapsed = (moduleId: string) => {
    setCollapsedModules((previous) => {
      const next = new Set(previous);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        // 记忆失败不影响本轮交互
      }
      return next;
    });
  };
  const moduleChevron = (moduleId: string) => (
    <ChevronDown
      className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${collapsedModules.has(moduleId) ? "-rotate-90" : ""}`}
      aria-hidden="true"
    />
  );
  const statusLabel = runtime.isCheckingStatus
    ? "检查中"
    : runtime.verificationState === "error" || runtime.progress?.phase === "failed"
      ? "下载失败"
      : runtime.verificationState === "ready"
        ? "下载成功"
        : runtime.isLoading || runtime.progress?.phase === "downloading" || runtime.progress?.phase === "starting"
          ? "下载中"
          : "未下载";
  const downloadLabel = runtime.verificationState === "ready"
    ? "已下载"
    : runtime.verificationState === "error"
      ? "重新下载"
      : "下载";
  const statusText = (plugin: VideoWorkflowPluginStatusV1 | undefined) => {
    switch (plugin?.runtimeState) {
      case "ready": return "已就绪";
      case "needs-runtime": return "需要准备运行时";
      case "update-available": return "有可用更新";
      case "blocked": return "已阻塞";
      case "error": return "检查失败";
      case "deferred": return "本轮暂缓";
      default: return "检查中";
    }
  };
  const content = (
    <div className="p-8 w-full space-y-8">
        {embedded ? null : (
          <div>
            <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Film className="h-5 w-5" />
              视频工作流插件
            </h3>
            <p className="text-sm text-muted-foreground mt-1">在同一区域查看和管理 Remotion、HyperFrames、video-use 与 Seedance Prompt Skill；所有失败都在 UI 中阻塞并可重试。</p>
          </div>
        )}

        <div className={embedded ? "space-y-4" : "p-6 border border-border rounded-xl bg-card space-y-4"}>
          {/* 硬件加速渲染（D3）：开关只影响渲染调用参数，不进 plan/缓存哈希。 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-4">
            <div>
              <h4 className="font-semibold text-foreground">硬件加速渲染</h4>
              <p className="text-sm leading-6 text-muted-foreground mt-1">开启后章节渲染使用系统 Chrome（Metal GPU）替代默认软渲（headless-shell + swangle）；需要本机安装 Google Chrome，未安装时自动回退软渲。对已渲染产物缓存无影响。</p>
            </div>
            <Switch
              aria-label="硬件加速渲染"
              checked={hwRendering === true}
              disabled={hwRendering === null}
              onCheckedChange={toggleHwRendering}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-semibold text-foreground">插件运行时</h4>
              <p className="text-xs text-muted-foreground mt-1">点击「准备当前工作流」一键准备所有插件，或单独准备某个插件。任一插件失败会阻塞后续流程，在对应插件卡内点「准备」或「修复」重试即可，无需重启应用。</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void plugins.refresh()} disabled={plugins.isBusy}>
                <RefreshCw className="h-4 w-4" /> 刷新状态
              </Button>
              <Button size="sm" onClick={() => void plugins.prepareCurrentWorkflow()} disabled={plugins.isBusy || !plugins.status}>
                <Wrench className="h-4 w-4" /> 准备当前工作流
              </Button>
            </div>
          </div>
          <div className="space-y-4" aria-label="视频工作流插件状态">
            {/* 共享 FFmpeg/ffprobe 信息 */}
            <Collapsible
              open={!collapsedModules.has("ffmpeg-shared")}
              onOpenChange={() => toggleModuleCollapsed("ffmpeg-shared")}
              className="rounded-lg border border-border p-4 space-y-2"
            >
              <CollapsibleTrigger className="w-full flex items-center justify-between gap-3 text-left">
                <div className="flex items-center gap-3">
                  <h4 className="font-semibold text-foreground">FFmpeg / ffprobe</h4>
                  <span className="text-xs text-muted-foreground">视频工作流共享</span>
                </div>
                {moduleChevron("ffmpeg-shared")}
              </CollapsibleTrigger>
              <CollapsibleContent>
                <p className="text-xs leading-5 text-muted-foreground">视频工作流的所有插件复用同一组 FFmpeg 与 ffprobe，不按项目独立安装；整章成片要烧字幕，这套 FFmpeg 必须带 tpad、apad、subtitles 滤镜与 libx264 编码器（Mac 装 Homebrew 官方 ffmpeg-full 并把默认链接切过去；Windows 装 gyan.dev 的 full 或 essentials 版并把它的 bin 加进 PATH）。</p>
                <div className="space-y-1 pt-1">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">使用位置</p>
                  <ul className="space-y-1 text-xs leading-5 text-muted-foreground">
                    <li><span className="text-foreground/80">素材预备(video-use)</span>——视频转码、抽帧与对齐探测</li>
                    <li><span className="text-foreground/80">出片后质检</span>——逐帧画面比对、读取成片规格</li>
                    <li><span className="text-foreground/80">章节成片导出</span>——音轨响度归一,保持各章音量一致</li>
                    <li><span className="text-foreground/80">特效 overlay(HyperFrames)</span>——校验产物时长与画面规格</li>
                    <li><span className="text-foreground/80">深度估计 / 图片超分</span>——探测与校验输入媒体规格</li>
                  </ul>
                </div>
                {(() => {
                  const videoUsePlugin = plugins.getPlugin("video-use");
                  const ffmpegVersion = videoUsePlugin?.dependencies?.ffmpeg;
                  const ffprobeVersion = videoUsePlugin?.dependencies?.ffprobe;
                  const ffmpegPath = videoUsePlugin?.ffmpegPath;
                  const ffprobePath = videoUsePlugin?.ffprobePath;
                  if (!ffmpegPath && !ffprobePath && !ffmpegVersion && !ffprobeVersion) {
                    return (
                      <p className="text-[10px] leading-4 text-muted-foreground">
                        尚未探测到共享工具链——点上方「刷新状态」重试。
                      </p>
                    );
                  }
                  const toolRow = (label: string, exePath?: string, version?: string) => (
                    (exePath || version) ? (
                      <div className="grid grid-cols-[5rem_1fr] gap-2">
                        <dt>{label}</dt>
                        <dd className="min-w-0">
                          {exePath && <span className="block truncate font-mono" title={exePath}>{exePath}</span>}
                          {version && <span className="block truncate" title={version}>{version}</span>}
                        </dd>
                      </div>
                    ) : null
                  );
                  return (
                    <dl className="grid gap-1.5 text-[10px] text-muted-foreground">
                      {toolRow("ffmpeg", ffmpegPath, ffmpegVersion)}
                      {toolRow("ffprobe", ffprobePath, ffprobeVersion)}
                    </dl>
                  );
                })()}
              </CollapsibleContent>
            </Collapsible>
            {PLUGIN_DEFINITIONS.map((definition) => {
              const plugin = plugins.getPlugin(definition.id);
              const deferred = plugin?.runtimeState === "deferred" || definition.id === "seedance-prompt";
              const updateAvailable = plugin?.runtimeState === "update-available";
              const busy = plugins.busyAction?.pluginId === definition.id;
              const open = !collapsedModules.has(`plugin-${definition.id}`);
              const runUpdate = async () => {
                const reply = await plugins.update(definition.id);
                if (reply?.success) toast.success(`${definition.title} 更新完成`);
                else if (reply && !reply.success) toast.error(`${definition.title} 更新失败: ${reply.message ?? "未知错误"}`);
              };
              return (
                <Collapsible
                  key={definition.id}
                  open={open}
                  onOpenChange={() => toggleModuleCollapsed(`plugin-${definition.id}`)}
                  className="rounded-lg border border-border p-4 space-y-3"
                  aria-labelledby={`video-plugin-${definition.id}`}
                >
                  {/* 有可用更新时标题行内联「更新」——状态可见处动作即可达(折叠态也一键更新,卡片默认全折叠不埋按钮) */}
                  <div className="flex items-center gap-2">
                    <CollapsibleTrigger className="flex-1 flex items-center justify-between gap-3 text-left">
                      <h4 id={`video-plugin-${definition.id}`} className="font-medium text-foreground">{definition.title}</h4>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{statusText(plugin)}</span>
                        {moduleChevron(`plugin-${definition.id}`)}
                      </div>
                    </CollapsibleTrigger>
                    {updateAvailable && !deferred ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void runUpdate()}
                        disabled={plugins.isBusy}
                        aria-label={`${definition.title} 更新`}
                      >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                        更新
                      </Button>
                    ) : null}
                  </div>
                  <CollapsibleContent>
                  <p className="text-xs leading-5 text-muted-foreground">{definition.description}</p>
                  {plugin?.message ? (
                    <p className={plugin.runtimeState === "error" || plugin.runtimeState === "blocked" || plugin.runtimeState === "needs-runtime" ? "text-xs text-warning" : "text-xs text-muted-foreground"}>{plugin.message}</p>
                  ) : null}
                  {plugin ? (
                    <dl className="grid gap-1 text-[10px] text-muted-foreground">
                      {plugin.runtimePath ? (
                        <div className="grid grid-cols-[5rem_1fr] gap-2">
                          <dt>运行时路径</dt>
                          <dd className="truncate" title={plugin.runtimePath}>{plugin.runtimePath}</dd>
                        </div>
                      ) : null}
                      {plugin.profilePath ? (
                        <div className="grid grid-cols-[5rem_1fr] gap-2">
                          <dt>Profile</dt>
                          <dd className="truncate" title={plugin.profilePath}>{plugin.profilePath}</dd>
                        </div>
                      ) : null}
                      {Object.entries(plugin.dependencies)
                        .filter(([key]) => key !== "ffmpeg" && key !== "ffprobe" && key !== "node")
                        .map(([key, value]) => value ? (
                        <div key={key} className="grid grid-cols-[5rem_1fr] gap-2">
                          <dt>{key}</dt>
                          <dd className="truncate" title={value}>{value}</dd>
                        </div>
                      ) : null)}
                    </dl>
                  ) : null}
                  {definition.id === "hyperframes" ? (
                    <HyperFramesRegistrySection />
                  ) : null}
                  {definition.id === "remotion" ? (
                    <div className="space-y-4 border-t border-border pt-4">
                      <div className="space-y-1">
                        <h5 className="font-medium text-foreground">全局渲染器</h5>
                        <p className="text-xs text-muted-foreground">Remotion 是正式生产路径，不按项目复制工程或依赖。</p>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2" role="radiogroup" aria-label="时间线渲染器">
                        {RENDERER_OPTIONS.map((option) => {
                          const selected = runtime.renderer === option.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => runtime.selectRenderer(option.id)}
                              className={`rounded-xl border p-4 text-left transition-colors ${selected ? "border-primary bg-primary/10" : "border-border hover:bg-muted/40"}`}
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="font-medium text-foreground">{option.title}</span>
                                {selected && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                              </div>
                              <p className="mt-2 text-sm leading-6 text-muted-foreground">{option.description}</p>
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-1">
                        <h5 className="font-medium text-foreground flex items-center gap-2">
                          <Type className="h-4 w-4" aria-hidden="true" />
                          字幕字体
                        </h5>
                        <p className="text-xs text-muted-foreground">烧录字幕的字体，按风格分组；对新发起的分镜与章节渲染生效（缺省=思源黑体(1028 用户令换掉狂草)）。</p>
                        {SUBTITLE_FONT_CATEGORIES.filter((category) => category !== "custom").map((category) => (
                          <div key={category} className="space-y-2 pt-2">
                            <h6 className="text-xs font-medium text-muted-foreground">{SUBTITLE_FONT_CATEGORY_LABELS[category]}</h6>
                            <div
                              className="grid gap-3 md:grid-cols-3"
                              role="radiogroup"
                              aria-label={`字幕字体：${SUBTITLE_FONT_CATEGORY_LABELS[category]}`}
                            >
                              {SUBTITLE_FONT_IDS
                                .filter((id) => SUBTITLE_FONT_STYLES[id].category === category)
                                .map((id) => (
                                  <FontOptionCard
                                    key={id}
                                    id={id}
                                    selected={selectedSubtitleFont === id}
                                    onSelect={() => setWorkflowConfig({ subtitleFont: id })}
                                  />
                                ))}
                            </div>
                          </div>
                        ))}
                        <div className="space-y-2 pt-2">
                          <h6 className="text-xs font-medium text-muted-foreground">{SUBTITLE_FONT_CATEGORY_LABELS.custom}</h6>
                          {customFonts.length === 0 ? (
                            <p className="text-xs text-muted-foreground">尚未导入自定义字体；导入后可用于烧录字幕。</p>
                          ) : (
                            <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="字幕字体：自定义">
                              {customFonts.map((font) => (
                                <div key={font.id} className="relative">
                                  <FontOptionCard
                                    id={font.id}
                                    selected={selectedSubtitleFont === font.id}
                                    onSelect={() => setWorkflowConfig({ subtitleFont: font.id })}
                                  />
                                  <button
                                    type="button"
                                    aria-label={`删除字体 ${font.label}`}
                                    className="absolute right-2 top-2 rounded-md p-1 text-muted-foreground/60 hover:bg-muted hover:text-foreground"
                                    onClick={async () => {
                                      const reply = await window.subtitleFonts?.delete(font.id);
                                      if (reply?.success) {
                                        toast.success(`已删除「${font.label}」`);
                                        if (selectedSubtitleFont === font.id) setWorkflowConfig({ subtitleFont: DEFAULT_SUBTITLE_FONT_ID });
                                        await refreshCustomFonts();
                                      } else {
                                        toast.error(`删除失败: ${reply?.message ?? "未知错误"}`);
                                      }
                                    }}
                                  >
                                    <span className="text-xs">删除</span>
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="pt-1">
                            <Button variant="outline" size="sm" onClick={() => void importCustomFont()} disabled={importingFont}>
                              {importingFont ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
                              导入自定义字体（.ttf / .otf / .woff2，≤20MB）
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* 章节色调（08-19 导演定调）：钉死一张中国风成片调色卡统一全章 grade */}
                      <div className="space-y-3 border-t border-border pt-4">
                        <div className="space-y-1">
                          <h5 className="font-medium text-foreground flex items-center gap-2">
                            <Palette className="h-4 w-4" aria-hidden="true" />
                            章节色调（导演定调）
                          </h5>
                          <p className="text-xs text-muted-foreground">钉死一张中国风成片调色卡统一全章调色，跳过 AI 逐镜选卡；缺省=AI 自动。对新发起的一键成片生效。这里选的是成片渲染期的整体调色（LUT），与分镜生图的配色盘（画面内容色）是两个阶段。</p>
                        </div>
                        <div className="grid gap-3 md:grid-cols-[5rem_minmax(0,1fr)_auto] items-center">
                          <span className="text-xs text-muted-foreground">成片调色卡</span>
                          <Select
                            value={workflowConfig.chapterGrade?.lutId ?? "auto"}
                            onValueChange={(value) => {
                              if (value === "auto") {
                                setWorkflowConfig({ chapterGrade: undefined });
                                return;
                              }
                              setWorkflowConfig({
                                chapterGrade: { lutId: value, blend: workflowConfig.chapterGrade?.blend ?? 0.5 },
                              });
                            }}
                          >
                            <SelectTrigger className="min-w-0" aria-label="章节色调成片调色卡">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="auto">AI 自动（逐镜选卡）</SelectItem>
                              {CN_LUT_OPTIONS.map((option) => (
                                <SelectItem key={option.lutId} value={option.lutId}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {workflowConfig.chapterGrade ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setWorkflowConfig({ chapterGrade: undefined })}
                            >
                              恢复 AI 自动
                            </Button>
                          ) : null}
                        </div>
                        <div className="grid gap-3 md:grid-cols-[5rem_minmax(0,1fr)_auto] items-center">
                          <span className="text-xs text-muted-foreground">强度</span>
                          <Slider
                            disabled={!workflowConfig.chapterGrade}
                            value={[workflowConfig.chapterGrade?.blend ?? 0.5]}
                            min={0.2}
                            max={0.9}
                            step={0.05}
                            onValueChange={(values) => {
                              const blend = values[0];
                              if (workflowConfig.chapterGrade && blend !== undefined) {
                                setWorkflowConfig({ chapterGrade: { ...workflowConfig.chapterGrade, blend } });
                              }
                            }}
                            aria-label="章节色调混合强度"
                          />
                          <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
                            {(workflowConfig.chapterGrade?.blend ?? 0.5).toFixed(2)}
                          </span>
                        </div>
                        {/* 钉死卡与本章主导阵营盘温感反向→非阻塞提示(08-28 两套色彩系统衔接;
                            数据未预热/无阵营命中/neutral 一律不显示,永不误报) */}
                        {(() => {
                          const conflict = detectChapterGradeTemperatureConflict(
                            workflowConfig.chapterGrade?.lutId,
                            storyboards,
                            getExtendedStoryboardFactionData(),
                          );
                          if (!conflict) return null;
                          return (
                            <p className="text-xs leading-5 text-warning" role="status">
                              {conflict.message}
                            </p>
                          );
                        })()}
                      </div>

                      {/* 氛围层（08-19 multilayer Child2）：全章关闭=人工覆盖最小面 */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <div className="min-w-0">
                          <h5 className="font-medium text-foreground flex items-center gap-2">
                            <CloudFog className="h-4 w-4" aria-hidden="true" />
                            氛围层
                          </h5>
                          <p className="text-xs text-muted-foreground">多层合成的程序化前景（雾带/光尘/花瓣等），AI 按剧情逐镜选层；关闭=全章不渲染氛围层。对新发起的一键成片生效。</p>
                        </div>
                        <Select
                          value={workflowConfig.atmosphereMode ?? "ai"}
                          onValueChange={(value) => {
                            setWorkflowConfig({ atmosphereMode: value === "off" ? "off" : undefined });
                          }}
                        >
                          <SelectTrigger className="min-w-0" aria-label="氛围层模式">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ai">AI 自动（逐镜选层）</SelectItem>
                            <SelectItem value="off">关闭（全章无氛围层）</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* 分镜提示词构句模式（1120 Toonflow 一期件三 A/B 并轨）：正典 vs 全文注入 */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <div className="min-w-0">
                          <h5 className="font-medium text-foreground flex items-center gap-2">
                            <Type className="h-4 w-4" aria-hidden="true" />
                            分镜提示词构句模式
                          </h5>
                          <p className="text-xs text-muted-foreground">A/B 并轨试验开关：正典=五项序构句（缺省，默认路径字节级零变化）；全文注入=设计卡身份段整段以「参考 N」注入（1126 核查：该写法未消除重复人物）。对新发起的分镜生图生效。</p>
                        </div>
                        <Select
                          value={workflowConfig.storyboardPromptMode ?? "canonical"}
                          onValueChange={(value) => {
                            setWorkflowConfig({ storyboardPromptMode: value === "identity-injection" ? "identity-injection" : undefined });
                          }}
                        >
                          <SelectTrigger className="min-w-0" aria-label="分镜提示词构句模式">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="canonical">正典五项序（缺省）</SelectItem>
                            <SelectItem value="identity-injection">设计卡全文注入（试验）</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* 字幕音效（08-19 音效随字幕）：文字诉说时插入克制音效 */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <div className="min-w-0">
                          <h5 className="font-medium text-foreground flex items-center gap-2">
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                            字幕音效
                          </h5>
                          <p className="mt-1 text-xs text-muted-foreground">按字幕句语义（刀剑/雷鸣/水声等）在文字出现时插入短音效，每镜至多一条、音量克制；默认关闭，对新发起的一键成片生效。</p>
                        </div>
                        <Switch
                          aria-label="字幕音效"
                          checked={workflowConfig.subtitleSfxEnabled === true}
                          onCheckedChange={(next) => setWorkflowConfig({ subtitleSfxEnabled: next })}
                        />
                      </div>

                      {/* 章头章尾（10-10 批D 章级能力）：vsc 章级配方段，默认关 */}
                      <div className="space-y-3 border-t border-border pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <h5 className="font-medium text-foreground flex items-center gap-2">
                              <Film className="h-4 w-4" aria-hidden="true" />
                              章头墨线开篇
                            </h5>
                            <p className="mt-1 text-xs text-muted-foreground">正片前加约 3.5 秒水墨开篇（墨线准星描画→字标逐字压印→副标打字机→静止消散）；字标留空则不启用。对新发起的章节渲染生效。</p>
                          </div>
                          <Switch
                            aria-label="章头墨线开篇"
                            checked={Boolean(workflowConfig.chapterOpening?.wordmark?.trim())}
                            onCheckedChange={(next) => setWorkflowConfig({
                              chapterOpening: next
                                ? { wordmark: workflowConfig.chapterOpening?.wordmark ?? "", kicker: workflowConfig.chapterOpening?.kicker }
                                : undefined,
                            })}
                          />
                        </div>
                        {workflowConfig.chapterOpening ? (
                          <div className="grid gap-3 md:grid-cols-2">
                            <label className="grid gap-1.5 text-xs text-muted-foreground">
                              字标（作品名，留空则不注入）
                              <Input
                                value={workflowConfig.chapterOpening.wordmark ?? ""}
                                placeholder="例：道劫"
                                aria-label="章头字标"
                                onChange={(event) => setWorkflowConfig({
                                  chapterOpening: {
                                    wordmark: event.target.value,
                                    ...(workflowConfig.chapterOpening?.kicker ? { kicker: workflowConfig.chapterOpening.kicker } : {}),
                                  },
                                })}
                              />
                            </label>
                            <label className="grid gap-1.5 text-xs text-muted-foreground">
                              副标（可选，小字打字机行）
                              <Input
                                value={workflowConfig.chapterOpening.kicker ?? ""}
                                placeholder="例：第一卷 · 风起云涌"
                                aria-label="章头副标"
                                onChange={(event) => setWorkflowConfig({
                                  chapterOpening: {
                                    wordmark: workflowConfig.chapterOpening?.wordmark ?? "",
                                    kicker: event.target.value,
                                  },
                                })}
                              />
                            </label>
                          </div>
                        ) : null}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                          <div className="min-w-0">
                            <h5 className="font-medium text-foreground">章尾砂化凝聚</h5>
                            <p className="mt-1 text-xs text-muted-foreground">正片后加约 2 秒章尾（整行字爆裂成颗粒噪点后凝聚成发光短标）；短标与整行句须指同一对象，留空则不启用。</p>
                          </div>
                          <Switch
                            aria-label="章尾砂化凝聚"
                            checked={Boolean(workflowConfig.chapterOutro?.shortMark?.trim())}
                            onCheckedChange={(next) => setWorkflowConfig({
                              chapterOutro: next
                                ? {
                                  shortMark: workflowConfig.chapterOutro?.shortMark ?? "",
                                  tagline: workflowConfig.chapterOutro?.tagline ?? "",
                                }
                                : undefined,
                            })}
                          />
                        </div>
                        {workflowConfig.chapterOutro ? (
                          <div className="grid gap-3 md:grid-cols-2">
                            <label className="grid gap-1.5 text-xs text-muted-foreground">
                              凝聚短标（建议 ≤6 字，留空则不注入）
                              <Input
                                value={workflowConfig.chapterOutro.shortMark ?? ""}
                                placeholder="例：道劫"
                                aria-label="章尾短标"
                                onChange={(event) => setWorkflowConfig({
                                  chapterOutro: {
                                    shortMark: event.target.value,
                                    tagline: workflowConfig.chapterOutro?.tagline ?? "",
                                  },
                                })}
                              />
                            </label>
                            <label className="grid gap-1.5 text-xs text-muted-foreground">
                              整行句式（砂化前的一句话）
                              <Input
                                value={workflowConfig.chapterOutro.tagline ?? ""}
                                placeholder="例：{ 道劫 · 本章完 }"
                                aria-label="章尾整行句式"
                                onChange={(event) => setWorkflowConfig({
                                  chapterOutro: {
                                    shortMark: workflowConfig.chapterOutro?.shortMark ?? "",
                                    tagline: event.target.value,
                                  },
                                })}
                              />
                            </label>
                          </div>
                        ) : null}
                      </div>

                      {/* 节拍切点吸附（10-10 批D，决议 D5）：BGM 有节拍才激活 */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                        <div className="min-w-0">
                          <h5 className="font-medium text-foreground flex items-center gap-2">
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                            节拍切点吸附
                          </h5>
                          <p className="mt-1 text-xs text-muted-foreground">带转场的镜头切点向 BGM 节拍（能量峰）吸附，每镜内容时长不变（硬切不动）；默认关闭，且 BGM 无节拍时恒不生效。对新发起的章节渲染生效。</p>
                        </div>
                        <Switch
                          aria-label="节拍切点吸附"
                          checked={workflowConfig.beatSnapEnabled === true}
                          onCheckedChange={(next) => setWorkflowConfig({ beatSnapEnabled: next })}
                        />
                      </div>

                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h5 className="font-medium text-foreground">Remotion Headless Shell</h5>
                            <p className="text-xs text-muted-foreground mt-1">导出前先下载官方浏览器运行时。</p>
                          </div>
                          {!runtime.runtimeAvailable ? null : (
                            <div className="flex items-center gap-4 text-sm">
                              <span className="text-muted-foreground">下载状态</span>
                              <span className="font-medium text-foreground">{statusLabel}</span>
                              <Button size="sm" onClick={() => void runtime.downloadBrowser()} disabled={!runtime.canDownload || runtime.isBusy}>
                                {runtime.isLoading
                                  ? <Loader2 className="h-4 w-4 animate-spin" />
                                  : runtime.verificationState === "ready"
                                    ? <Check className="h-4 w-4" />
                                    : <Download className="h-4 w-4" />}
                                {downloadLabel}
                              </Button>
                            </div>
                          )}
                        </div>

                        {!runtime.runtimeAvailable ? (
                          <p className="text-sm text-muted-foreground rounded-lg border border-border bg-muted/30 p-4">浏览器运行时设置仅在桌面版中可用。</p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={async () => {
                      const reply = await plugins.prepare(definition.id);
                      if (reply?.success) toast.success(`${definition.title} 准备完成`);
                      else if (reply && !reply.success) toast.error(`${definition.title} 准备失败: ${reply.message ?? "未知错误"}`);
                      else if (plugins.error) toast.error(`${definition.title} 准备失败: ${plugins.error}`);
                    }} disabled={deferred || plugins.isBusy || plugin?.runtimeState === "ready"}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
                      {definition.id === "hyperframes" && plugin?.runtimeState === "needs-runtime" ? "下载并准备" : "准备"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void runUpdate()} disabled={deferred || !updateAvailable || plugins.isBusy}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true" /> 更新
                    </Button>
                    <Button size="sm" variant="ghost" onClick={async () => {
                      const reply = await plugins.repair(definition.id);
                      if (reply?.success) toast.success(`${definition.title} 修复完成`);
                      else if (reply && !reply.success) toast.error(`${definition.title} 修复失败: ${reply.message ?? "未知错误"}`);
                    }} disabled={deferred || plugins.isBusy || plugin?.runtimeState === "ready"}>
                      <Wrench className="h-4 w-4" /> 修复
                    </Button>
                    <Button size="sm" variant="ghost" onClick={async () => {
                      const reply = await plugins.rollback(definition.id);
                      if (reply?.success) toast.success(`${definition.title} 回滚完成`);
                      else if (reply && !reply.success) toast.error(`${definition.title} 回滚失败: ${reply.message ?? "未知错误"}`);
                    }} disabled={deferred || plugins.isBusy || plugin?.runtimeState === "ready"}>
                      <RotateCcw className="h-4 w-4" /> 回滚
                    </Button>
                  </div>
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
          </div>
          {plugins.error && <p className="text-sm text-destructive" role="alert">{plugins.error}</p>}
        </div>

    </div>
  );

  return embedded ? content : <ScrollArea className="h-full">{content}</ScrollArea>;
}
