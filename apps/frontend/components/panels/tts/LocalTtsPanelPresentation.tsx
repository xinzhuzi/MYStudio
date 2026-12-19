import type { ReactNode } from "react";
import { AlertCircle, Download, Loader2, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PanelHeader } from "@/components/ui/panel-header";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusPill, type StatusPillState } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";
import type { TtsModelRow, TtsRuntimeStatus } from "@/types/tts";
import { formatBytes, formatSizeMb } from "./local-tts-formatters";
import {
  LocalTtsModelDetailsDialog,
  ModelStateIcon,
  ModelStateLabel,
  PendingScanLabel,
} from "./LocalTtsModelDetailsDialog";
import {
  getLocalTtsModelState,
  type ModelProgressEvent,
} from "./local-tts-model-state";

export { LocalTtsModelDetailsDialog };

/** Radix SelectItem 禁 value="":声线库「音色」未选项用哨兵项占位,对外仍回空串 voiceId。 */
export const NO_VOICE_OPTION = "__none__";

/**
 * 声线库表单下拉(12-18 WP4 起=ui/Select)。children 为 <SelectItem>;
 * value 的空串 ↔ 哨兵项双向映射,调用方契约(空串=未选)不变。
 */
export function VoiceProfileSelect({
  id,
  value,
  onValueChange,
  children,
  className,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Select
      value={value || NO_VOICE_OPTION}
      onValueChange={(next) => onValueChange(next === NO_VOICE_OPTION ? "" : next)}
    >
      <SelectTrigger id={id} className={cn("w-full", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

/**
 * 引擎状态口径:与母版卡 LocalTtsRuntimeCard「状态」行同一五支、文案逐字相同
 * (running / 已安装未运行 / Python 就绪依赖未配置 / 未配置 / 未安装;母版卡不改,
 * 同口径由 local-tts-engine-status-parity.test.tsx 并排渲染比对)。
 * starting 是页头独有的进行时覆盖——卡片里同一信息由启动按钮转圈与 RuntimeSetupProgress 横幅承担。
 */
export function getLocalTtsEngineStatus(
  status: TtsRuntimeStatus | null,
  { statusError = false, starting = false }: { statusError?: boolean; starting?: boolean } = {},
): { state: StatusPillState; label: string } {
  if (starting) return { state: "checking", label: "引擎启动中…" };
  if (!status) return statusError ? { state: "missing", label: "检测失败" } : { state: "checking", label: "检测中…" };
  if (status.running) {
    return { state: "ready", label: status.managed === false ? "运行中（残留进程）" : "运行中" };
  }
  if (status.pythonInstalled && status.dependenciesReady) return { state: "unknown", label: "已安装，未运行" };
  if (status.pythonInstalled) return { state: "unknown", label: "Python 就绪，依赖未配置" };
  if (status.sidecarAvailable) return { state: "unknown", label: "未配置" };
  return { state: "missing", label: "未安装" };
}

/**
 * TTS 面板页头(图标瓦 + 标题 + 引擎状态胶囊),只在独立态渲染:全仓唯一挂载点是设置页
 * PluginSettingsTab 的 <LocalTtsPanelLazy embedded />,那一行头自带 h4 标题与状态胶囊,
 * 嵌入态再叠一层页头会同屏三层标题 + 两枚口径不同的胶囊(PanelHeader 硬编码 h1,在 h4 折叠行里层级倒挂)。
 */
export function LocalTtsPanelHeader({
  status,
  statusError = false,
  starting,
}: {
  status: TtsRuntimeStatus | null;
  statusError?: boolean;
  starting: boolean;
}) {
  const engine = getLocalTtsEngineStatus(status, { statusError, starting });
  return (
    <PanelHeader
      icon={Mic}
      overline="LOCAL TTS"
      title="本地配音"
      className="items-center"
      badge={<StatusPill state={engine.state} label={engine.label} />}
    />
  );
}

export function RuntimeStatusLine({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2 leading-6">
      <span className="shrink-0 text-muted-foreground">{label}：</span>
      <span className="min-w-0 break-all text-muted-foreground">{value}</span>
    </div>
  );
}

const runtimeSetupMessages: Record<NonNullable<TtsRuntimeStatus["setupStage"]>, string> = {
  idle: "本地 TTS 后端未启动",
  checking: "正在检查 Python 运行环境",
  "downloading-python": "正在下载 Python 运行环境",
  "extracting-python": "正在配置 Python 仓库",
  "installing-deps": "正在安装 TTS 依赖",
  "starting-backend": "本地 TTS 后端启动中",
  "downloading-model": "正在准备 Whisper 对齐模型",
  ready: "本地 TTS 后端已就绪",
  failed: "本地 TTS 后端启动失败",
};

export function RuntimeSetupProgress({
  status,
  starting,
}: {
  status: TtsRuntimeStatus | null;
  starting: boolean;
}) {
  const setupStage = status?.setupStage ?? "idle";
  const active = starting || ["checking", "downloading-python", "extracting-python", "installing-deps", "starting-backend", "downloading-model"].includes(setupStage);
  const failed = setupStage === "failed";
  if (!active && !failed) return null;

  const progress = typeof status?.setupProgress === "number" ? Math.max(0, Math.min(100, status.setupProgress)) : undefined;
  const message = status?.setupMessage || runtimeSetupMessages[setupStage];

  return (
    <div className={cn(
      "mt-4 rounded-xl border p-3",
      failed ? "border-destructive/20 bg-destructive/[0.06]" : "border-primary/20 bg-primary/[0.04]",
    )}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <div className={cn("flex min-w-0 items-center gap-2 font-medium", failed ? "text-destructive" : "text-foreground")}>
          {failed ? <AlertCircle className="h-4 w-4 shrink-0" /> : <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />}
          <span className="truncate">{message}</span>
        </div>
        {!failed && typeof progress === "number" && (
          <span className="shrink-0 text-xs leading-5 text-muted-foreground">{Math.round(progress)}%</span>
        )}
      </div>
      {/* A failed setup is an error state, not an active 0% progress bar. */}
      {!failed && (
        <Progress value={progress ?? (active ? 35 : 0)} className={cn("mt-3 h-1.5", progress === undefined && active && "opacity-60")} />
      )}
      {status?.pythonRuntimeDir && (
        <div className="mt-2 break-all text-xs leading-5 text-muted-foreground">
          Python 路径：{status.pythonRuntimeDir}
        </div>
      )}
    </div>
  );
}

export function ErrorBanner({ errors, onClear }: { errors: Record<string, string>; onClear: () => void }) {
  const entries = Object.entries(errors);
  if (entries.length === 0) return null;

  return (
    <div className="rounded-2xl border border-destructive/20 bg-destructive/5 backdrop-blur-lg p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-destructive">
          <AlertCircle className="h-4 w-4" />
          下载/运行错误
        </div>
        <Button size="sm" variant="ghost" onClick={onClear}>清除</Button>
      </div>
      <div className="space-y-2">
        {entries.map(([key, message]) => (
          <div key={key} className="rounded-md bg-background px-3 py-2 text-sm leading-6 text-muted-foreground">
            <span className="font-mono text-foreground">{key}</span>：{message}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ModelRow({
  row,
  progress,
  canDownload,
  busy = false,
  onOpen,
  onDownload,
  onCancel,
}: {
  row: TtsModelRow;
  progress?: ModelProgressEvent;
  canDownload: boolean;
  busy?: boolean;
  onOpen: (row: TtsModelRow) => void;
  onDownload: (row: TtsModelRow) => void;
  onCancel: (row: TtsModelRow) => void;
}) {
  const state = getLocalTtsModelState(row, progress);
  const progressValue = progress?.progress ?? (state === "downloaded" || state === "loaded" ? 100 : 0);

  return (
    <div className="grid grid-cols-[minmax(220px,1.4fr)_120px_160px_120px_180px] gap-3 items-center border-b border-border/60 px-4 py-3 last:border-b-0 transition-colors hover:bg-muted/35">
      <button type="button" onClick={() => onOpen(row)} className="min-w-0 text-left rounded-md">
        <div className="flex items-center gap-2">
          <ModelStateIcon state={state} />
          <span className="truncate text-sm font-medium text-foreground">{row.displayName}</span>
        </div>
        <div className="mt-1 truncate text-xs text-muted-foreground">{row.description}</div>
      </button>
      <div className="text-xs text-muted-foreground">{row.engine}</div>
      <div className="truncate text-xs text-muted-foreground">{row.languages.join(" / ")}</div>
      <div className="font-mono text-xs tabular-nums text-muted-foreground">{formatSizeMb(row.sizeMb)}</div>
      <div className="flex items-center justify-end gap-2">
        {state === "downloading" ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} aria-busy={busy} onClick={() => onCancel(row)}>
            <Square className="mr-1 h-3.5 w-3.5" />
            {busy ? "正在停止…" : "停止"}
          </Button>
        ) : !canDownload && (state === "missing" || state === "failed") ? (
          <PendingScanLabel />
        ) : state === "missing" || state === "failed" ? (
          <Button type="button" size="sm" variant={state === "failed" ? "outline" : "default"} disabled={busy} onClick={() => onDownload(row)}>
            <Download className="mr-1 h-3.5 w-3.5" />
            {state === "failed" ? "重试" : "下载"}
          </Button>
        ) : (
          <ModelStateLabel state={state} />
        )}
        <Button size="sm" variant="ghost" onClick={() => onOpen(row)}>
          详情
        </Button>
      </div>
      {(state === "downloading" || state === "failed") && (
        <div className="col-span-5 pl-6 pr-2">
          <Progress value={progressValue} className="h-1.5" />
          <div className="mt-1 flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span className="truncate">{progress?.filename || (state === "failed" ? progress?.error || "下载失败" : "准备下载...")}</span>
            <span className="shrink-0">
              {state === "downloading"
                ? `${Math.round(progressValue)}% · ${formatBytes(progress?.current)} / ${formatBytes(progress?.total)}`
                : "失败"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
