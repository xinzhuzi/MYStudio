import {
  CircleCheck,
  CircleX,
  Download,
  ExternalLink,
  HardDrive,
  Loader2,
  Play,
  Square,
  Trash2,
  Unplug,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import type { TtsModelRow } from "@/types/tts";
import { formatSizeMb } from "./local-tts-formatters";
import type { LocalTtsModelState, ModelProgressEvent } from "./local-tts-model-state";

export function ModelStateIcon({ state }: { state: LocalTtsModelState }) {
  if (state === "downloading") return <Loader2 className="h-4 w-4 animate-spin text-primary" />;
  if (state === "loaded") return <Play className="h-4 w-4 text-success" />;
  if (state === "downloaded") return <CircleCheck className="h-4 w-4 text-success" />;
  if (state === "failed") return <CircleX className="h-4 w-4 text-destructive" />;
  return <Download className="h-4 w-4 text-muted-foreground" />;
}

export function ModelStateLabel({ state }: { state: LocalTtsModelState }) {
  if (state === "loaded") return <span className="text-xs font-medium text-success">已加载</span>;
  if (state === "downloaded") return <span className="text-xs font-medium text-success">已下载</span>;
  if (state === "failed") return <span className="text-xs font-medium text-destructive">失败</span>;
  if (state === "downloading") return <span className="text-xs font-medium text-primary">下载中</span>;
  return <span className="text-xs text-muted-foreground">未下载</span>;
}

export function PendingScanLabel() {
  return <span className="text-xs text-muted-foreground">启动后扫描</span>;
}

export function LocalTtsModelDetailsDialog({
  selectedModel,
  selectedState,
  selectedProgress,
  runtimeRunning,
  busy = false,
  onOpenChange,
  onCancel,
  onDownload,
  onUnload,
  onDelete,
}: {
  selectedModel: TtsModelRow | null;
  selectedState: LocalTtsModelState;
  selectedProgress?: ModelProgressEvent;
  runtimeRunning: boolean;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onCancel: (row: TtsModelRow) => void;
  onDownload: (row: TtsModelRow) => void;
  onUnload: (row: TtsModelRow) => void;
  onDelete: (row: TtsModelRow) => void;
}) {
  return (
    <Dialog open={!!selectedModel} onOpenChange={onOpenChange}>
      <DialogContent className="tts-glass-dialog flex max-h-[85dvh] max-w-2xl flex-col gap-0 border-border/60 bg-[hsl(var(--popover))] p-0">
        {selectedModel && (
          <>
            <DialogHeader className="shrink-0 border-b border-border/60 px-4 pb-4 pt-5 pr-12 sm:pl-6">
              <DialogTitle className="flex min-w-0 items-center gap-2 text-left [&>svg]:shrink-0">
                <ModelStateIcon state={selectedState} />
                <span className="min-w-0 break-words">{selectedModel.displayName}</span>
              </DialogTitle>
            </DialogHeader>
            <section tabIndex={0} aria-label="模型信息" className="min-h-0 flex-1 space-y-4 overflow-y-auto scrollbar-thin px-4 py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6">
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0 rounded-lg border border-border/60 bg-muted/30 p-3">
                  <div className="text-xs text-muted-foreground">HuggingFace Repo</div>
                  <div className="mt-1 flex min-w-0 items-center gap-2 font-mono text-xs">
                    <span className="min-w-0 truncate" title={selectedModel.hfRepoId}>{selectedModel.hfRepoId}</span>
                    <a className="shrink-0" aria-label="在 Hugging Face 查看模型" href={`https://huggingface.co/${selectedModel.hfRepoId}`} target="_blank" rel="noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
                  <div className="text-xs text-muted-foreground">磁盘大小</div>
                  <div className="mt-1 flex items-center gap-2 text-sm">
                    <HardDrive className="h-4 w-4 text-muted-foreground" />
                    {formatSizeMb(selectedModel.sizeMb)}
                  </div>
                </div>
              </div>
              <DialogDescription className="break-words">{selectedModel.description}</DialogDescription>
              <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
                <div className="text-xs text-muted-foreground">模型位置</div>
                <div className="mt-1 break-all font-mono text-xs text-foreground">
                  {selectedModel.modelRepoPath || selectedModel.modelCacheDir || (selectedState === "missing" ? "未下载，未找到本地路径" : "启动后扫描")}
                </div>
                {selectedModel.modelRepoPath && selectedModel.modelCacheDir && (
                  <div className="mt-2 break-all text-xs text-muted-foreground">缓存目录：{selectedModel.modelCacheDir}</div>
                )}
              </div>
              <div className="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
                License 以 HuggingFace 模型页为准；MYStudio 仅管理本地缓存和运行入口。
              </div>
              {selectedProgress && (
                <div>
                  <Progress value={selectedProgress.progress} className="h-2" />
                  <div className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
                    <span className="truncate">{selectedProgress.filename || selectedProgress.status}</span>
                    <span>{Math.round(selectedProgress.progress)}%</span>
                  </div>
                </div>
              )}
            </section>
            <DialogFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 border-t border-border/60 bg-card/40 px-4 py-4 sm:space-x-0 sm:px-6">
              {selectedState === "downloading" ? (
                <Button type="button" variant="outline" disabled={busy} aria-busy={busy} onClick={() => onCancel(selectedModel)}>
                  <Square className="mr-2 h-4 w-4" />
                  {busy ? "正在取消…" : "取消"}
                </Button>
              ) : selectedState === "missing" || selectedState === "failed" ? (
                runtimeRunning ? (
                  <Button disabled={busy} onClick={() => onDownload(selectedModel)}>
                    <Download className="mr-2 h-4 w-4" />
                    {selectedState === "failed" ? "重试下载" : "下载"}
                  </Button>
                ) : (
                  <div className="flex h-9 items-center px-2">
                    <PendingScanLabel />
                  </div>
                )
              ) : (
                <div className="flex h-9 items-center px-2">
                  <ModelStateLabel state={selectedState} />
                </div>
              )}
              {selectedState === "loaded" && (
                <Button type="button" variant="outline" disabled={busy} aria-busy={busy} onClick={() => onUnload(selectedModel)}>
                  <Unplug className="mr-2 h-4 w-4" />
                  {busy ? "正在卸载…" : "卸载"}
                </Button>
              )}
              {(selectedState === "downloaded" || selectedState === "loaded") && (
                <Button variant="destructive" disabled={busy} onClick={() => onDelete(selectedModel)}>
                  <Trash2 className="mr-2 h-4 w-4" />
                  删除
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
