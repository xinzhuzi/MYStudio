import type { HTMLAttributes, ReactNode } from "react";
import { Loader2, PlayCircle, RotateCcw, ServerCog, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ENSURE_MAX_CONSECUTIVE_FAILURES,
  comfyEngineRestartBlockReason,
  formatComfyEngineAutoStartCapNote,
  type ComfyEngineStatus,
} from "@/components/panels/settings/comfy-engine/comfy-engine-contract";

export function CanvasCenter({ children, ...rest }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className="flex h-full min-h-[60vh] flex-col items-center justify-center p-6" data-comfy-canvas-placeholder {...rest}>
      {children}
    </div>
  );
}

export function ComfyCanvasNoBridge() {
  return (
    <CanvasCenter>
      <ServerCog className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden />
      <p className="text-sm text-muted-foreground">
        当前环境不支持引擎管理(webview 桥不可达),请在桌面应用中使用。
      </p>
    </CanvasCenter>
  );
}

export function ComfyCanvasRemotePending({ engineBase, remoteProbing, onRetest }: {
  engineBase: string | null;
  remoteProbing: boolean;
  onRetest: () => void;
}) {
  return (
    <CanvasCenter data-comfy-canvas-remote-pending>
      <ServerCog className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden />
      <h3 className="text-base font-medium text-foreground">远端引擎未就绪</h3>
      <p className="mb-4 max-w-md text-center text-sm text-muted-foreground">
        {`已配置远端引擎(${engineBase ?? "地址解析中"}),当前探活不可达——请确认 Windows 侧 ComfyUI 已启动。`}
      </p>
      {remoteProbing ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" data-comfy-canvas-remote-probing>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在测试连接…
        </div>
      ) : (
        <Button data-comfy-canvas-remote-retest onClick={onRetest}>
          重新测试连接
        </Button>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        可在 设置 → 引擎地址 里测试连接或切回本机引擎
      </p>
    </CanvasCenter>
  );
}

export function ComfyCanvasInstalling({ progress, message }: { progress: number; message: string }) {
  return (
    <CanvasCenter>
      <ServerCog className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden />
      <h3 className="text-base font-medium text-foreground">ComfyUI 画布</h3>
      <p className="mb-4 max-w-md text-center text-sm text-muted-foreground">
        {`正在安装引擎(${progress}%)——${message}`}
      </p>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        安装进行中…
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        安装位置/磁盘可在 设置 → 本地配置 → ComfyUI 引擎 → 存储位置 里自定义
      </p>
    </CanvasCenter>
  );
}

export function ComfyCanvasChecking() {
  return (
    <CanvasCenter data-comfy-canvas-checking>
      <Loader2 className="mb-3 h-8 w-8 animate-spin text-muted-foreground" aria-hidden />
      <p className="text-sm text-muted-foreground">正在确认引擎状态(本地服务未就绪,正在尝试拉起)…</p>
    </CanvasCenter>
  );
}

export function ComfyCanvasNotInstalled({ state, onInstall }: {
  state: "not-installed" | "needs-setup";
  onInstall: () => void;
}) {
  return (
    <CanvasCenter>
      <ServerCog className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden />
      <h3 className="text-base font-medium text-foreground">ComfyUI 画布</h3>
      <p className="mb-4 max-w-md text-center text-sm text-muted-foreground">
        {state === "needs-setup"
          ? "引擎装了一半(上次安装中断),点下面继续安装即可接上。"
          : "还没安装 ComfyUI 引擎。安装只在你点击时开始(源码+依赖体积较大);装好即可使用完整画布与两千多个生态节点。"}
      </p>
      <Button data-comfy-canvas-install onClick={onInstall}>
        {state === "needs-setup" ? "继续安装" : "安装引擎"}
      </Button>
      <p className="mt-4 text-xs text-muted-foreground">
        安装位置/磁盘可在 设置 → 本地配置 → ComfyUI 引擎 → 存储位置 里自定义
      </p>
    </CanvasCenter>
  );
}

/** 1227:引擎未就绪时给人看哪块面板——「在跑但不健康」与「没在跑」是同一副 running=false,
 *  在这里分开;主件 `ComfyCanvasStudio` 的早退序列因此不多一拍(行数贴着仓库行数门)。
 *  远端引擎生效时到不了这里(主件先走远端分支)。 */
export function ComfyCanvasStartGate({ status, isStarting, onStart, onRestart, isRestarting = false, autoStartFailures = 0 }: {
  status: ComfyEngineStatus | null;
  isStarting: boolean;
  onStart: () => void;
  /** 1230 R4:引擎「在跑但不健康」时的一键重启(不健康面板的入口);不传=不摆按钮。 */
  onRestart?: () => void;
  /** 1230 R4:重启请求在途(跨实例共享)。 */
  isRestarting?: boolean;
  /** 1227:静默自动拉起的连续失败数(到封顶在面板上摆一句说明)。 */
  autoStartFailures?: number;
}) {
  if (status?.unhealthyReason) {
    return (
      <ComfyCanvasUnhealthy
        isStarting={isStarting}
        autoStartFailures={autoStartFailures}
        queueState={status.queueState}
        onRestart={onRestart}
        isRestarting={isRestarting}
      />
    );
  }
  return <ComfyCanvasNotRunning isStarting={isStarting} onStart={onStart} autoStartFailures={autoStartFailures} />;
}

export function ComfyCanvasNotRunning({ isStarting, onStart, autoStartFailures = 0, autoStartCap = ENSURE_MAX_CONSECUTIVE_FAILURES }: {
  isStarting: boolean;
  onStart: () => void;
  /** 1227:静默自动拉起的连续失败数与封顶数;到顶在按钮下摆一句说明。 */
  autoStartFailures?: number;
  autoStartCap?: number;
}) {
  const capNote = autoStartCap === undefined ? null : formatComfyEngineAutoStartCapNote(autoStartFailures, autoStartCap);
  return (
    <CanvasCenter>
      <PlayCircle className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden />
      <h3 className="text-base font-medium text-foreground">ComfyUI 已就绪</h3>
      <p className="mb-4 max-w-md text-center text-sm text-muted-foreground">
        启动需要加载模型运行时(最长两分钟);启动完成后这里就是完整的 ComfyUI 界面。
      </p>
      {isStarting ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" data-comfy-canvas-starting>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在启动引擎…
        </div>
      ) : (
        <Button data-comfy-canvas-start onClick={onStart}>
          启动 ComfyUI
        </Button>
      )}
      {capNote ? (
        <p className="mt-3 text-xs text-muted-foreground" data-comfy-canvas-autostart-capped>
          {capNote}可手动启动。
        </p>
      ) : null}
    </CanvasCenter>
  );
}

/** 1227 Windows 显卡上下文坏死:引擎进程在、端口应答,但状态接口报错(后端 state=unhealthy)。
 *  与「没在跑」(ComfyCanvasNotRunning)分开:这里没有「启动 ComfyUI」按钮——点了也只会走
 *  「停旧再启动」再失败一次;要说清出了什么事、给下一步。静默自愈链照旧在后台试,封顶后
 *  在这里摆明。
 *  1230 R4(用户裁定):下一步从一句指路文案换成动作——「重启引擎」按钮,一键走后端重启 job
 *  (队列不空/读不到置灰并说明原因,判据单源在 comfy-engine-contract;后端 job 里另有同一道闸)。 */
export function ComfyCanvasUnhealthy({
  isStarting, autoStartFailures = 0, autoStartCap = ENSURE_MAX_CONSECUTIVE_FAILURES,
  queueState, onRestart, isRestarting = false,
}: {
  isStarting: boolean;
  autoStartFailures?: number;
  autoStartCap?: number;
  /** 引擎 /queue 读数(读不到按不空,保守)。 */
  queueState?: ComfyEngineStatus["queueState"];
  onRestart?: () => void;
  isRestarting?: boolean;
}) {
  const capNote = autoStartCap === undefined ? null : formatComfyEngineAutoStartCapNote(autoStartFailures, autoStartCap);
  const blockReason = onRestart ? comfyEngineRestartBlockReason(queueState) : null;
  return (
    <CanvasCenter data-comfy-canvas-unhealthy>
      <TriangleAlert className="mb-3 h-10 w-10 text-warning" aria-hidden />
      <h3 className="text-base font-medium text-foreground">ComfyUI 引擎在运行,但状态异常</h3>
      <p className="mb-4 max-w-md text-center text-sm text-muted-foreground">
        引擎进程还在、端口有应答,但状态接口报错。画布暂时进不去,需要重启引擎才能恢复。
      </p>
      {isStarting ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" data-comfy-canvas-unhealthy-starting>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在尝试自动恢复(停旧再启动)…
        </div>
      ) : capNote ? (
        <p className="text-sm text-warning" data-comfy-canvas-autostart-capped>
          {capNote}
        </p>
      ) : null}
      {onRestart ? (
        <div className="mt-4 flex flex-col items-center gap-2">
          <Button
            data-comfy-canvas-restart
            onClick={onRestart}
            disabled={Boolean(blockReason) || isRestarting || isStarting}
          >
            {isRestarting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
            )}
            {isRestarting ? "正在重启引擎…" : "重启引擎"}
          </Button>
          {blockReason ? (
            <p className="max-w-md text-center text-xs text-muted-foreground" data-comfy-canvas-restart-blocked>
              {blockReason}
            </p>
          ) : null}
        </div>
      ) : null}
    </CanvasCenter>
  );
}

export function ComfyCanvasResolving() {
  return (
    <CanvasCenter data-comfy-canvas-resolving>
      <Loader2 className="mb-3 h-8 w-8 animate-spin text-muted-foreground" aria-hidden />
      <p className="text-sm text-muted-foreground">正在确认引擎地址…</p>
    </CanvasCenter>
  );
}

export function ComfyCanvasLoadingOverlay() {
  return (
    <div
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background"
      data-comfy-canvas-loading
    >
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium text-foreground">正在加载 ComfyUI 界面…</p>
      <p className="text-xs text-muted-foreground">
        连接引擎冷启动约 20-30 秒，界面就绪后自动进入
      </p>
    </div>
  );
}
