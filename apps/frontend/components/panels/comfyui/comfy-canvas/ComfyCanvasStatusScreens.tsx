import type { HTMLAttributes, ReactNode } from "react";
import { Loader2, PlayCircle, ServerCog } from "lucide-react";
import { Button } from "@/components/ui/button";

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

export function ComfyCanvasNotRunning({ isStarting, onStart }: { isStarting: boolean; onStart: () => void }) {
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
