// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * 分镜版本对对比入口(09-15 teman-absorption P1b):
 * - ShotImageCompareDialog:本镜关键帧 帧一 vs 帧二(图,ABCompare 滑帘+放大镜);
 * - ShotVideoCompareDialog:单镜视频 当前版 vs 上一版(videoCandidates 版本史,
 *   ABVideoCompare 同步对比,probeVideo=主进程 ffprobe 桥判帧对齐)。
 * 数据源结论(探查):09-03 生成记录弹窗随图片工作室退役(09-10),现役版本对
 * =分镜 keyframes(图)与 videoCandidates(单镜视频);兄弟落位分镜面板目录。
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { create } from "zustand";
import { ABCompare } from "@/components/ui/ab-compare";
import { ABVideoCompare, type ABVideoMeta } from "@/components/ui/ab-video-compare";
import { ImagePreviewModal } from "@/components/ui/media-preview-modal";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toPreviewSrc } from "@/lib/media/preview-src";
import { effectiveKeyframes } from "@/lib/studio/keyframes";
import { videoChecklistRequiredKeys } from "@/lib/studio/storyboard-video-review-gate";
import type { StoryboardItem } from "@/types/studio";
import type { VideoCandidate } from "@/types/studio-production-types";

function CompareOverlay({
  title,
  onClose,
  closeDisabled,
  children,
}: {
  title: string;
  onClose: () => void;
  closeDisabled?: boolean;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // 焦点接管/归还只随挂载跑(不依赖 onClose,避免宿主重渲染把焦点抢回)
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);
  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[998] flex items-center justify-center bg-black/80 p-4 outline-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      data-shot-compare-overlay
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col gap-3 rounded-lg border border-border/50 bg-card p-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-foreground">{title}</h4>
          <button
            type="button"
            aria-label="关闭对比"
            disabled={closeDisabled}
            onClick={onClose}
            className="rounded-full border border-border/40 bg-background/80 p-2 text-foreground transition-colors enabled:hover:bg-background focus-visible:ring-2 focus-visible:ring-primary/70 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

/** 关键帧两帧对比(帧一 vs 帧二):帧不足 2 时不渲染(调用方守门) */
export function ShotImageCompareDialog({
  storyboard,
  open,
  onClose,
}: {
  storyboard: StoryboardItem;
  open: boolean;
  onClose: () => void;
}) {
  const frames = useMemo(
    () => effectiveKeyframes(storyboard).filter((frame) => frame.mediaRef?.path).slice(0, 2),
    [storyboard],
  );
  if (!open || frames.length < 2) return null;
  return (
    <CompareOverlay
      title={`S${String(storyboard.index).padStart(2, "0")} 关键帧对比`}
      onClose={onClose}
    >
      <ABCompare
        urlA={toPreviewSrc(frames[0]!.mediaRef!.path)}
        urlB={toPreviewSrc(frames[1]!.mediaRef!.path)}
        labelA="第 1 帧"
        labelB="第 2 帧"
        height={480}
      />
    </CompareOverlay>
  );
}

/** 候选版本号(id 形如 h3-<shotId>-<N>;取不出回退时间序) */
function candidateVersionLabel(candidate: VideoCandidate, ordinal: number): string {
  const match = /-(\d+)$/.exec(candidate.id);
  return match ? `第 ${match[1]} 版` : `较早一版(${ordinal + 1})`;
}

/**
 * 单镜视频版本对:当前成片(mediaRef)vs 最近一个历史候选。
 * probeVideo 注入主进程 ffprobe 桥(仅桌面+项目内视频可用;缺失时对比器
 * 自动降级「按时间对齐(估)」,不弹错)。
 */
export function ShotVideoCompareDialog({
  projectId,
  storyboard,
  candidates,
  open,
  onClose,
}: {
  projectId?: string;
  storyboard: StoryboardItem;
  candidates: VideoCandidate[];
  open: boolean;
  onClose: () => void;
}) {
  const pair = useMemo(() => {
    const currentPath = storyboard.mediaRef?.kind === "video" ? storyboard.mediaRef.path : undefined;
    if (!currentPath) return null;
    const history = candidates
      .filter((candidate) => candidate.provider === "h3-comfyui" && candidate.trackId === storyboard.trackId && candidate.filePath)
      .sort((left, right) => right.createdAt - left.createdAt);
    // 当前版若即最新候选,对比对象取次新;当前版不在候选史里(如手迁)则取最新
    const previous = history[0]?.filePath === currentPath ? history[1] : history[0];
    if (!previous?.filePath) return null;
    return { currentPath, previousPath: previous.filePath, previous };
  }, [candidates, storyboard]);

  // probeVideo 身份须稳定(useCallback):ABVideoCompare 的换源 effect 依赖该
  // 函数身份,漂移会把「面板重渲染」误判成换源——滑帘/进度/播放态归零、
  // 同步循环被杀(store 刷新/后台任务回写都会触发面板重渲染)。
  // 须在早退 return 之前调用(rules-of-hooks,4d775ec 遗留红债 09-19 补):
  // 弹窗关闭态也照常走钩子,身份稳定语义不变。
  const probeVideo = useCallback(
    (url: string): Promise<ABVideoMeta | null> => {
      if (!projectId) return Promise.resolve(null);
      const bridge = typeof window !== "undefined" ? window.shotKeyframes : undefined;
      if (!bridge || !url.startsWith("project-file://")) return Promise.resolve(null);
      return bridge.probeVideo({ schemaVersion: 1, projectId, videoUrl: url }).then((reply) =>
        reply.success
          ? {
              durationS: reply.durationS,
              ...(reply.fps !== undefined ? { fps: reply.fps } : {}),
              ...(reply.frameCount !== undefined
                ? { frameCount: reply.frameCount, frameCountEstimated: reply.frameCountEstimated }
                : {}),
            }
          : null,
      );
    },
    [projectId],
  );
  if (!open || !pair) return null;

  return (
    <CompareOverlay
      title={`S${String(storyboard.index).padStart(2, "0")} 视频对比上一版`}
      onClose={onClose}
    >
      <ABVideoCompare
        urlA={toPreviewSrc(pair.previousPath)}
        urlB={toPreviewSrc(pair.currentPath)}
        labelA={candidateVersionLabel(pair.previous, 0)}
        labelB="当前版"
        probeVideo={projectId ? probeVideo : undefined}
        height={440}
      />
    </CompareOverlay>
  );
}

/** 分镜卡版本对入口可用性:图=帧≥2;视频=当前成片+至少一条历史候选 */
export function shotCompareAvailability(
  storyboard: StoryboardItem,
  videoCandidates: VideoCandidate[],
): { frames: boolean; video: boolean } {
  const frames = effectiveKeyframes(storyboard).filter((frame) => frame.mediaRef?.path);
  const currentPath = storyboard.mediaRef?.kind === "video" ? storyboard.mediaRef.path : undefined;
  const history = videoCandidates.filter(
    (candidate) => candidate.provider === "h3-comfyui" && candidate.trackId === storyboard.trackId && candidate.filePath,
  );
  const hasPrevious = currentPath
    ? history.some((candidate) => candidate.filePath !== currentPath) || history.length >= 2
    : history.length >= 2;
  return { frames: frames.length >= 2, video: Boolean(currentPath) && hasPrevious };
}

/** 审片弹窗(1201 候选门,design §7.2):当前版 vs 待审候选对比(ABVideoCompare
 *  逐时点滑帘,probeVideo 桥注入照 ShotVideoCompareDialog 同款)/在役不在=单源
 *  video;机检行(帧数/音轨/可解码+「机检不含台词」恒显,AC12);六项清单
 *  (画外项仅画外镜显示,shotDialogueChannels 判据真源经 videoChecklistRequiredKeys
 *  单一出处);通过提升(适用项全勾才 enable)/驳回(原因必填);未检候选挂载时
 *  自动补跑一次机检(自愈);截帧放大=extract 指定时刻单帧进 ImagePreviewModal
 *  (滚轮缩放)——看不清就能审。 */
const EMPTY_VIDEO_CHECKLIST = {
  offscreenNoTalkingMouth: false,
  peopleCountCorrect: false,
  handsNormal: false,
  propsCountCorrect: false,
  noFakeText: false,
  dialogueAligned: false,
};

// Chapter navigation unmounts the dialog, not the review already sent to the store.
const usePendingVideoActions = create<{ keys: ReadonlySet<string> }>(() => ({ keys: new Set() }));

export function ShotCandidateReviewDialog({
  projectId,
  storyboard,
  candidate,
  open,
  onClose,
  onReviewVideo,
  onRestoreVideo,
  onAutoMachineCheck,
}: {
  projectId?: string;
  storyboard: StoryboardItem;
  candidate: VideoCandidate;
  open: boolean;
  onClose: () => void;
  onReviewVideo?: (storyboardId: string, input: {
    candidateId: string;
    status: "approved" | "rejected";
    checklist: { offscreenNoTalkingMouth: boolean; peopleCountCorrect: boolean; handsNormal: boolean; propsCountCorrect: boolean; noFakeText: boolean; dialogueAligned: boolean };
    reasons: string[];
    evidencePath?: string;
  }) => Promise<void>;
  onRestoreVideo?: (storyboardId: string, candidateId: string) => Promise<void>;
  onAutoMachineCheck?: (candidateId: string) => Promise<unknown>;
}) {
  const [checklist, setChecklist] = useState(EMPTY_VIDEO_CHECKLIST);
  const [rejectReason, setRejectReason] = useState("");
  const [previewFrameUrl, setPreviewFrameUrl] = useState<string | null>(null);
  const [extractTimestamp, setExtractTimestamp] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const session = useRef(0);
  const actionKey = JSON.stringify([projectId, storyboard.episodeId, storyboard.id, candidate.id]);
  const busy = usePendingVideoActions((state) => state.keys.has(actionKey));
  useLayoutEffect(() => {
    setChecklist(EMPTY_VIDEO_CHECKLIST);
    setRejectReason("");
    setPreviewFrameUrl(null);
    setExtractTimestamp(0);
    setExtracting(false);
    return () => { session.current += 1; };
  }, [open, actionKey]);
  const machineCheck = candidate.meta?.machineCheck as
    | { status?: string; issues?: string[]; frameCount?: number; expectedFrameCount?: number; frameCountEstimated?: boolean; hasAudio?: boolean; decodable?: boolean }
    | undefined;
  const requiredKeys = useMemo(() => videoChecklistRequiredKeys(storyboard.lines), [storyboard.lines]);
  const offscreenApplicable = requiredKeys.includes("offscreenNoTalkingMouth");
  const allChecked = requiredKeys.every((key) => checklist[key]);

  const probeVideo = useCallback(
    (url: string): Promise<ABVideoMeta | null> => {
      if (!projectId) return Promise.resolve(null);
      const bridge = typeof window !== "undefined" ? window.shotKeyframes : undefined;
      if (!bridge || !url.startsWith("project-file://")) return Promise.resolve(null);
      return bridge.probeVideo({ schemaVersion: 1, projectId, videoUrl: url }).then((reply) =>
        reply.success
          ? {
              durationS: reply.durationS,
              ...(reply.fps !== undefined ? { fps: reply.fps } : {}),
              ...(reply.frameCount !== undefined
                ? { frameCount: reply.frameCount, frameCountEstimated: reply.frameCountEstimated }
                : {}),
            }
          : null,
      );
    },
    [projectId],
  );

  // 未检候选挂载时自动补跑一次机检(自愈路,design §3;结果经 store setter 落候选行)
  const autoCheckedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !onAutoMachineCheck) return;
    if (machineCheck || autoCheckedFor.current === candidate.id) return;
    autoCheckedFor.current = candidate.id;
    void onAutoMachineCheck(candidate.id);
  }, [open, onAutoMachineCheck, candidate.id, machineCheck]);

  if (!open) return null;
  const inServicePath = storyboard.mediaRef?.kind === "video" ? storyboard.mediaRef.path : undefined;
  const candidatePath = candidate.filePath ?? "";

  const extractFrame = async () => {
    const bridge = typeof window !== "undefined" ? window.shotKeyframes : undefined;
    if (extracting) return;
    if (!bridge || !projectId || !candidatePath.startsWith("project-file://")) {
      toast.error("无法截帧：当前候选视频不在项目存储中或截帧服务不可用");
      return;
    }
    const origin = session.current;
    setExtracting(true);
    try {
      const reply = await bridge.extract({
        schemaVersion: 1,
        projectId,
        videoUrl: candidatePath,
        relativeOutDir: `media/video-review-frames/review/${candidate.id}`,
        fileStem: candidate.id,
        mode: { kind: "single", timestampS: Math.max(0, extractTimestamp) },
        maxWidth: 1280,
      });
      if (session.current !== origin) return;
      const frameUrl = reply.success ? reply.frames[0]?.url : undefined;
      if (frameUrl) setPreviewFrameUrl(frameUrl);
      else toast.error("未能提取画面，请确认视频可播放后重试");
    } catch (error) {
      if (session.current === origin) toast.error(error instanceof Error ? error.message : "截帧失败");
    } finally {
      if (session.current === origin) setExtracting(false);
    }
  };

  const submit = async (status: "approved" | "rejected" | "restore") => {
    const { keys } = usePendingVideoActions.getState();
    if (keys.has(actionKey) || (status === "restore" ? !onRestoreVideo : !onReviewVideo)) return;
    const origin = session.current;
    usePendingVideoActions.setState({ keys: new Set(keys).add(actionKey) });
    try {
      if (status === "restore") {
        await onRestoreVideo?.(storyboard.id, candidate.id);
      } else {
        await onReviewVideo?.(storyboard.id, {
          candidateId: candidate.id,
          status,
          checklist,
          reasons: status === "rejected" ? [rejectReason.trim()] : [],
        });
        if (session.current === origin) onClose();
      }
    } catch (error) {
      if (session.current === origin) toast.error(error instanceof Error ? error.message : "视频审核操作失败");
    } finally {
      usePendingVideoActions.setState(({ keys: pending }) => {
        const next = new Set(pending);
        next.delete(actionKey);
        return { keys: next };
      });
    }
  };

  return (
    <CompareOverlay
      title={`S${String(storyboard.index).padStart(2, "0")} 审片:${candidate.state === "rejected" ? "已驳回候选" : candidate.state === "ready" ? "已审历史版" : "待审候选"}`}
      onClose={() => { if (!usePendingVideoActions.getState().keys.has(actionKey)) onClose(); }}
      closeDisabled={busy}
    >
      <div data-shot-candidate-review-dialog className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>候选:{candidatePath || "(无文件)"}</span>
          <span data-machine-check
            data-machine-check-status={machineCheck?.status ?? "unchecked"}
            data-machine-check-frames={machineCheck?.frameCount !== undefined ? `${machineCheck.frameCount}${machineCheck.frameCountEstimated ? "(估)" : ""}/${machineCheck.expectedFrameCount ?? "不判"}` : "未检"}
            data-machine-check-audio={machineCheck?.hasAudio === true ? "true" : machineCheck?.hasAudio === false ? "false" : "unknown"}
            data-machine-check-decodable={machineCheck?.decodable === true ? "true" : machineCheck?.decodable === false ? "false" : "unknown"}
          >
            机检:{machineCheck?.status === "passed" ? "过" : machineCheck?.status === "failed" ? `未过(${(machineCheck.issues ?? []).length} 项)` : "未检"}
            {machineCheck?.frameCount !== undefined ? ` 帧数 ${machineCheck.frameCount}${machineCheck.frameCountEstimated ? "(估)" : ""}/${machineCheck.expectedFrameCount ?? "不判"}` : ""}
            {machineCheck?.hasAudio !== undefined ? ` 音轨${machineCheck.hasAudio ? "有" : "无"}` : ""}
            {machineCheck?.decodable !== undefined ? ` 可解码${machineCheck.decodable ? "是" : "否"}` : ""}
          </span>
        </div>
        <p className="text-xs text-muted-foreground" data-machine-check-no-dialogue="true">机检不含台词(台词对位请人耳听或用会话侧工具)</p>
        {inServicePath ? (
          <ABVideoCompare
            urlA={toPreviewSrc(inServicePath)}
            urlB={toPreviewSrc(candidatePath)}
            labelA="当前版(已审)"
            labelB="待审候选"
            probeVideo={projectId ? probeVideo : undefined}
            height={420}
          />
        ) : (
          <video controls src={toPreviewSrc(candidatePath)} className="max-h-[420px] w-full" />
        )}
        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="shot-candidate-extract-t">截帧时刻(秒)</label>
          <input
            id="shot-candidate-extract-t"
            type="number"
            min={0}
            step={0.5}
            value={extractTimestamp}
            onChange={(event) => setExtractTimestamp(Number(event.target.value) || 0)}
            className="w-20 rounded border bg-background px-1 py-0.5"
          />
          <Button size="sm" variant="outline" disabled={extracting} onClick={() => void extractFrame()}>截帧放大</Button>
        </div>
        <div className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
          {offscreenApplicable ? (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                aria-label="画外镜无人张嘴"
                checked={checklist.offscreenNoTalkingMouth}
                onChange={(event) => setChecklist((prev) => ({ ...prev, offscreenNoTalkingMouth: event.target.checked }))}
              />
              画外镜无人张嘴
            </label>
          ) : null}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label="人数正确"
              checked={checklist.peopleCountCorrect}
              onChange={(event) => setChecklist((prev) => ({ ...prev, peopleCountCorrect: event.target.checked }))}
            />
            人数正确
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label="手部正常"
              checked={checklist.handsNormal}
              onChange={(event) => setChecklist((prev) => ({ ...prev, handsNormal: event.target.checked }))}
            />
            手部正常
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label="道具数量正确"
              checked={checklist.propsCountCorrect}
              onChange={(event) => setChecklist((prev) => ({ ...prev, propsCountCorrect: event.target.checked }))}
            />
            道具数量正确
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label="无假字"
              checked={checklist.noFakeText}
              onChange={(event) => setChecklist((prev) => ({ ...prev, noFakeText: event.target.checked }))}
            />
            无假字
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label="台词对位"
              checked={checklist.dialogueAligned}
              onChange={(event) => setChecklist((prev) => ({ ...prev, dialogueAligned: event.target.checked }))}
            />
            台词对位
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button
            size="sm"
            data-testid="shot-candidate-approve"
            disabled={!allChecked || busy || candidate.state !== "pending-review"}
            onClick={() => void submit("approved")}
          >
            通过提升
          </Button>
          <Textarea
            aria-label="驳回原因"
            rows={2}
            placeholder="驳回必填原因(如:构图漂移:主体已不成近景)"
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
            className="min-w-[240px] flex-1"
          />
          <Button
            size="sm"
            variant="destructive"
            data-testid="shot-candidate-reject"
            disabled={rejectReason.trim().length === 0 || busy || candidate.state !== "pending-review"}
            onClick={() => void submit("rejected")}
          >
            驳回
          </Button>
          {candidate.state === "ready" && candidate.meta?.humanReview ? (
            <Button
              size="sm"
              variant="outline"
              data-testid="shot-candidate-restore"
              disabled={!onRestoreVideo || busy}
              onClick={() => void submit("restore")}
            >
              回退为在役
            </Button>
          ) : null}
        </div>
      </div>
      {previewFrameUrl ? (
        <ImagePreviewModal
          imageUrl={toPreviewSrc(previewFrameUrl)}
          isOpen
          onClose={() => setPreviewFrameUrl(null)}
        />
      ) : null}
    </CompareOverlay>
  );
}
