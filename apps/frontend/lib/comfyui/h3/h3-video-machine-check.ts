// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.

/**
 * H3 视频候选机检执行器(1201 候选门,R4/U-B4):登记流程内异步补齐三项机检——
 * 音轨(probeMedia streams)/实物帧数(shotKeyframes.probeVideo)/可解码
 * (shotKeyframes.extract 单帧代理)。**契约:永不抛错**(内部全捕获);
 * 缺省 deps=window 桥,桥缺=对应项「未检」(如实,不判过)。
 *
 * 判定口径(design §3):
 *  - 一次 probeMedia 拿音轨+指纹+时长(sha256=全文件哈希,作候选登记指纹);
 *  - 期望基准=镜时长 ≤15.08s(362/24 钳位上界,i2v 族)时
 *    snapH3LengthFrames(durationTarget ?? duration);超钳位长镜(multiseg)
 *    期望未知,只记录实得帧数不判(不硬造第二套基准);
 *  - frameCountEstimated=true 如实标「估算」,不判不过;
 *  - 抽帧成功=解码链路通(可解码代理,非全片逐帧);
 *  - issues 非空 → "failed";桥缺/IPC 抛 → "unchecked"(未检不判过);
 *    全过 → "passed"。**机检不过不拦人审、不自动驳回**(R4,只标红);
 *  - 结果经 store setter recordVideoCandidateMachineCheck 落候选 meta
 *    (meta.contentSha256 是提升对账基准,AC2)。
 */
import { parseProjectFileUrl } from "@/lib/upscale/project-file-url";
import { sanitizePathSegment } from "@/lib/comfyui/storyboard/shot-keyframe-extraction";
import { snapH3LengthFrames } from "./h3-shot-prompt";
import { useStudioStore } from "@/stores/studio/studio-store";

/** 机检结果(落候选 meta.machineCheck;design §1.2 形状)。 */
export interface H3VideoMachineCheck {
  status: "passed" | "failed" | "unchecked";
  checkedAt: number;
  issues: string[];
  frameCount?: number;
  frameCountEstimated?: boolean;
  expectedFrameCount?: number;
  hasAudio?: boolean;
  decodable?: boolean;
}

export interface MachineCheckDeps {
  probeMedia?: (url: string) => Promise<{ path: string; sha256: string; duration: number; streams: string[] }>;
  probeVideo?: (payload: { schemaVersion: 1; projectId: string; videoUrl: string }) => Promise<{
    success: boolean;
    durationS?: number;
    frameCount?: number;
    frameCountEstimated?: boolean;
  }>;
  extract?: (payload: {
    schemaVersion: 1;
    projectId: string;
    videoUrl: string;
    relativeOutDir: string;
    fileStem: string;
    mode: { kind: "single"; timestampS: number };
    maxWidth?: number;
  }) => Promise<{ success: boolean; frames: { url: string }[]; message?: string }>;
}

/** 15.08s = 362/24(snapH3LengthFrames 钳位上界);超过=multiseg 长镜,帧数只记录不判。 */
const FRAME_JUDGE_MAX_SECONDS = 362 / 24;

/** 机检帧目录:media/video-review-frames/{章}/{镜}/(项目内;不命中孤儿扫描的
 *  {章}/{镜}/h3/ 三段形状,不会误收)。 */
export function videoReviewFramesDir(episodeId: string, storyboardId: string): string {
  return `media/video-review-frames/${sanitizePathSegment(episodeId)}/${sanitizePathSegment(storyboardId)}`;
}

/** 永不抛错(内部全捕获);返回检查结果并经 store setter 落候选 meta。
 *  deps 全可选注入(测试桩);缺省走 window.studioRenderer.probeMedia /
 *  window.shotKeyframes。候选不存在=返回 unchecked 且零写。 */
export async function runH3VideoCandidateMachineCheck(
  candidateId: string,
  deps: MachineCheckDeps = {},
): Promise<H3VideoMachineCheck> {
  const result: H3VideoMachineCheck = { status: "unchecked", checkedAt: Date.now(), issues: [] };
  try {
    const store = useStudioStore.getState();
    const candidate = store.videoCandidates.find((item) => item.id === candidateId);
    if (!candidate) {
      return { ...result, issues: [`候选 ${candidateId} 不在册,机检未执行`] };
    }
    const storyboardId = typeof candidate.meta?.storyboardId === "string" ? candidate.meta.storyboardId : "";
    const storyboard = store.storyboards.find((item) => item.id === storyboardId);
    const fileUrl = candidate.filePath ?? "";
    const parsed = parseProjectFileUrl(fileUrl);
    const projectId = parsed?.projectId ?? "";
    if (!fileUrl || !parsed || !projectId) {
      return {
        ...result,
        issues: [`候选 ${candidateId} 的文件引用不是本项目 project-file://,机检未执行`],
      };
    }

    let anyProbeUnavailable = false;

    // ── 1. probeMedia:音轨+指纹+时长(一次拿全)──────────────────────────
    const probeMedia = deps.probeMedia ?? (typeof window !== "undefined" ? window.studioRenderer?.probeMedia.bind(window.studioRenderer) : undefined);
    let media: { sha256: string; streams: string[]; duration: number } | undefined;
    if (!probeMedia) {
      anyProbeUnavailable = true;
      result.issues.push("媒体探测桥不可用(未检):音轨与内容指纹未核对");
    } else {
      try {
        media = await probeMedia(fileUrl);
      } catch (error) {
        anyProbeUnavailable = true;
        result.issues.push(
          `媒体探测失败(未检):${error instanceof Error ? error.message : String(error)}——音轨与内容指纹未核对`,
        );
      }
    }
    if (media) {
      result.hasAudio = media.streams.includes("audio");
      if (!result.hasAudio) {
        result.issues.push("机检未过:无音轨(音轨缺失,出片静默)——请重掷或人工确认");
      }
    }

    // ── 2. probeVideo:实物帧数(期望基准只对 ≤15.08s 镜判)─────────────────
    const probeVideo =
      deps.probeVideo ??
      (typeof window !== "undefined" ? window.shotKeyframes?.probeVideo.bind(window.shotKeyframes) : undefined);
    const durationSec = storyboard?.durationTarget ?? storyboard?.duration;
    if (!probeVideo) {
      anyProbeUnavailable = true;
      result.issues.push("帧数探测桥不可用(未检):实物帧数未核对");
    } else if (!projectId) {
      anyProbeUnavailable = true;
      result.issues.push("帧数探测未执行:候选文件不属于本项目");
    } else {
      try {
        const reply = await probeVideo({ schemaVersion: 1, projectId, videoUrl: fileUrl });
        if (!reply.success) {
          anyProbeUnavailable = true;
          const message = (reply as { message?: string }).message;
          result.issues.push(`帧数探测失败(未检):${message ?? "主进程返回失败"}`);
        } else if (typeof reply.frameCount === "number") {
          result.frameCount = reply.frameCount;
          result.frameCountEstimated = reply.frameCountEstimated === true;
          if (typeof durationSec === "number" && durationSec > 0 && durationSec <= FRAME_JUDGE_MAX_SECONDS) {
            const expected = snapH3LengthFrames(durationSec);
            result.expectedFrameCount = expected;
            if (!result.frameCountEstimated && reply.frameCount !== expected) {
              result.issues.push(
                `机检未过:帧数不符(期望 ${expected} 帧,实得 ${reply.frameCount} 帧)——画面可能被截短或重排`,
              );
            }
          }
        } else {
          // 成功应答但缺帧数字段:不判过,如实标未检(R4;不静默当全过)
          anyProbeUnavailable = true;
          result.issues.push("帧数探测应答缺帧数字段(未检):实物帧数未核对");
        }
      } catch (error) {
        anyProbeUnavailable = true;
        result.issues.push(
          `帧数探测失败(未检):${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // ── 3. extract 单帧:可解码代理;帧落 media/video-review-frames/{章}/{镜}/ ──
    const extract =
      deps.extract ??
      (typeof window !== "undefined" ? window.shotKeyframes?.extract.bind(window.shotKeyframes) : undefined);
    if (!extract) {
      anyProbeUnavailable = true;
      result.issues.push("截帧桥不可用(未检):可解码代理未执行");
    } else if (!projectId || !storyboard) {
      anyProbeUnavailable = true;
      result.issues.push("截帧未执行:候选文件或所属镜不在册");
    } else {
      try {
        const reply = await extract({
          schemaVersion: 1,
          projectId,
          videoUrl: fileUrl,
          relativeOutDir: videoReviewFramesDir(storyboard.episodeId, storyboard.id),
          fileStem: sanitizePathSegment(candidateId),
          mode: { kind: "single", timestampS: 0 },
          maxWidth: 256,
        });
        const decodable = reply.success && reply.frames.length > 0;
        result.decodable = decodable;
        if (!decodable) {
          result.issues.push(`机检未过:截帧失败(解码链路不通)——${reply.message ?? "抽帧返回失败"}`);
        }
      } catch (error) {
        anyProbeUnavailable = true;
        result.issues.push(
          `截帧探测失败(未检):${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // ── 汇总:桥缺/抛=未检不判过;issues 非空=不过;全过=passed ─────────────
    result.status = anyProbeUnavailable ? "unchecked" : result.issues.length > 0 ? "failed" : "passed";

    // 落 meta 经 store 零跨域 setter(recordVideoCandidateMachineCheck)。
    useStudioStore.getState().recordVideoCandidateMachineCheck(candidateId, {
      ...(media?.sha256 ? { contentSha256: media.sha256 } : {}),
      machineCheck: result,
    });
    return result;
  } catch (error) {
    // 契约:永不抛错。任何未预期异常归入「未检」,并尽力落 meta。
    const failed: H3VideoMachineCheck = {
      ...result,
      issues: [...result.issues, `机检未检(内部异常):${error instanceof Error ? error.message : String(error)}`],
    };
    try {
      useStudioStore.getState().recordVideoCandidateMachineCheck(candidateId, { machineCheck: failed });
    } catch {
      // store 不可用时零写,结果仍返回(未检)
    }
    return failed;
  }
}
