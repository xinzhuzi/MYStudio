/**
 * 重启引擎被队列拦住后的列单(1209):逐条列出远端引擎队列里的单(在跑还是在排、
 * 单号、一句概要),每单一个勾选框,默认都不勾;勾选之后 [放弃勾选的 N 个任务并重启]
 * 才可点,点了带 abandonPromptIds 重发——点击本身就是二次确认。后端只在队列里所有
 * 的单都在清单内时才放行重启,所以提示要全部勾上;认不出单号的单不可勾(带上也会拦)。
 * 单多时列表自己滚动(上限高度),不把弹窗撑出窗口、底部按钮够得着。
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { RemoteEngineQueueJob } from "@/lib/comfyui/comfy/comfy-engine-queue-bridge";

export function EngineQueueAbandonList({
  jobs,
  onRestart,
}: {
  jobs: RemoteEngineQueueJob[];
  onRestart: (promptIds: string[]) => void;
}) {
  const [ticked, setTicked] = useState<string[]>([]);
  return (
    <div
      className="space-y-2 rounded-md border border-border p-2"
      data-testid="engine-sync-restart-queue"
    >
      <p className="text-xs text-muted-foreground">
        队列里的任务(勾选表示同意放弃这一单;队列里所有的单都勾上才会重启,没勾的会继续拦住重启)
      </p>
      <ul className="max-h-56 space-y-1 overflow-y-auto">
        {jobs.map((job, index) => {
          // 单号先去掉首尾空白:与发请求时的过滤同口径,纯空白单号按认不出处理;
          // 回执里单号缺失或不是字符串时同样按认不出(不让一行坏数据炸掉整个弹窗)
          const id = (job.promptId ?? "").trim();
          return (
            <li
              key={id || `unknown-${index}`}
              className="flex items-start gap-2 text-xs"
              data-testid="engine-sync-restart-queue-row"
              data-state={job.state}
            >
              <Checkbox
                className="mt-0.5"
                data-testid="engine-sync-restart-queue-job"
                aria-label={id ? `放弃任务 ${id}` : "认不出单号的任务,不可放弃"}
                checked={id ? ticked.includes(id) : false}
                disabled={!id}
                onCheckedChange={(checked) => {
                  if (!id) return;
                  setTicked((prev) =>
                    checked === true ? [...prev, id] : prev.filter((x) => x !== id),
                  );
                }}
              />
              <span className="min-w-0 break-all">
                <span className="text-muted-foreground">
                  {job.state === "running" ? "在跑" : "在排"}
                </span>
                {" · "}
                {id ? (
                  <span className="font-mono">{id}</span>
                ) : (
                  <span className="text-destructive">
                    认不出单号(带上也会拦,重启不了)
                  </span>
                )}
                {job.summary ? ` · ${job.summary}` : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <Button
        size="sm"
        variant="destructive"
        disabled={ticked.length === 0}
        data-testid="engine-sync-restart-abandon"
        onClick={() => onRestart(ticked)}
      >
        放弃勾选的 {ticked.length} 个任务并重启
      </Button>
    </div>
  );
}
