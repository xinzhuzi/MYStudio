/**
 * 工作台↔章节翻译器·回译(P3):工作台工程 + 基线章节工程 → 新章节工程(追加修订)。
 *
 * 保真规则(F3)的落法——回译以**基线工程为底**,不重新生成:
 *  - 存活 clip/track 的 id、trackId、source.evidence、transform、fadeInUs/fadeOutUs、
 *    envelope、subtitle、stale、renderSettings、sourceRunId、transitions/effects/proposals
 *    逐字取自基线;
 *  - 可译编辑闭集 = 镜头/字幕/配音/音乐 clip 的移动(start)、裁剪(duration/inOffset)、
 *    删除、从素材白名单新增(video/audio)、音量与静音。工作台对「基线的前向投影」的任何
 *    闭集外差异(变速、变换、换卡、跨轨、增删轨、改轨名、字幕文本、适配方式…)一律
 *    fail-closed 拒绝并给出可读信息,绝不静默丢弃后照存(P0 铁律三);
 *  - us 保真:未动字段的值取基线原值(wb 帧与基线的前向帧相等即视为未动,不因帧取整
 *    漂移——回译以基线为底,不靠工作台侧携带);动过的字段=round(帧×1e6/fps);
 *  - 引用被删 clip 的转场与特效随之剔除并在回执计数告知;proposals 逐字保留(F3);
 *  - 存盘=追加修订:revision=基线+1,updatedAt=宿主 now,manuallyEdited=有编辑即 true
 *    (宿主持久化前再过 validateEditingProject/compileTimelineRenderPlan/互斥锁)。
 *
 * 本件零外部依赖。
 */
import type { ChapterClip, ChapterProject, WorkbenchClip, WorkbenchMediaEntry, WorkbenchProject } from "./chapter-shapes";
import { TRACK_KIND_TO_WB } from "./forward";
import { WB_CLIP_PREFIX, WB_TRACK_PREFIX, forwardClipOfBase } from "./forward-clip";

export interface BackwardReceipt {
  /** 移动或裁剪过的存活片段数 */
  moved: number;
  /** 删除的片段数 */
  deleted: number;
  /** 从素材白名单新增的片段数 */
  added: number;
  /** 音量或静音被改的片段数(与 moved 可重叠) */
  audioAdjusted: number;
  /** 工程名被改(0/1) */
  renamed: number;
  /** 因引用被删片段而剔除的转场数(存盘回执告知) */
  prunedTransitions: number;
  /** 因引用被删片段而剔除的特效数(存盘回执告知) */
  prunedEffects: number;
  /** 因目标片段被删/被移动出提案时间窗而剔除的提案数(存盘回执告知;提案窗失效即
   *  无法通过 validateEditingProject,持久化前必须剔除) */
  prunedProposals: number;
  /** 回执可读摘要 */
  summary: string;
}

export type BackwardResult =
  | { success: true; project: ChapterProject; receipt: BackwardReceipt }
  | { success: false; message: string };

const deepEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const frameOf = (us: number, fps: number) => Math.round((us * fps) / 1e6);
const usOf = (frame: number, fps: number) => Math.round((frame * 1e6) / fps);

export function backwardProject(input: {
  base: ChapterProject;
  wb: WorkbenchProject;
  /** 宿主素材白名单(与打开时同一份;新增片段还原与闭集 diff 共用) */
  mediaUrls: readonly WorkbenchMediaEntry[];
  now: number;
}): BackwardResult {
  const { base, wb, now } = input;
  const fps = base.renderSettings.fps;
  const urlByPath = new Map(input.mediaUrls.map((entry) => [entry.path, entry.url]));
  const pathByUrl = new Map(input.mediaUrls.map((entry) => [entry.url, entry.path]));
  const baseClipById = new Map(base.clips.map((clip) => [clip.id, clip]));
  const baseTrackById = new Map(base.tracks.map((track) => [track.id, track]));
  const reject = (message: string): BackwardResult => ({ success: false, message });
  const rejectClip = (clip: WorkbenchClip, what: string): BackwardResult =>
    reject(`片段「${clip.label || clip.id}」${what}(不在可译闭集内:移动/裁剪/删除/白名单新增/音量与静音)`);

  // ── 1. 工程名(可译;计入回执) ─────────────────────────────────────────────
  const renamed = wb.name !== base.name ? 1 : 0;

  // ── 2. 轨道:回译侧反转对回基线轨;数量/身份/名字全对齐 ─────────────────────
  const wbTracksReversed = [...wb.tracks].reverse();
  if (wbTracksReversed.length !== base.tracks.length) {
    return reject(`轨道数被改:基线 ${base.tracks.length} 条,工作台 ${wb.tracks.length} 条(增删轨不在可译闭集内)`);
  }
  const baseTrackIdByWbId = new Map<string, string>();
  for (let index = 0; index < wbTracksReversed.length; index += 1) {
    const wbTrack = wbTracksReversed[index];
    const baseTrack = base.tracks[index];
    if (!wbTrack.id.startsWith(WB_TRACK_PREFIX)) {
      return reject(`轨道「${wbTrack.name}」不是本章工作台轨道(缺 ${WB_TRACK_PREFIX} 前缀):新增轨不在可译闭集内`);
    }
    const baseTrackId = wbTrack.id.slice(WB_TRACK_PREFIX.length);
    if (baseTrackById.get(baseTrackId) !== baseTrack) {
      return reject(`轨道「${wbTrack.name}」与基线轨序不一致(${WB_TRACK_PREFIX}${baseTrackId} 不在第 ${index} 层):工作台轨序被改`);
    }
    // 前向把轨名按 kind 规范化(镜头/配音/字幕/音乐/音效)——工作台侧轨名恒等于
    // 规范名;与规范名的任何偏差(改名)都不在可译闭集内,拒绝后轨名从基线逐字还原
    const projectedName = TRACK_KIND_TO_WB[baseTrack.kind];
    if (wbTrack.name !== projectedName) {
      return reject(`轨道「${baseTrack.name}」的名字被改为「${wbTrack.name}」(不在可译闭集内)`);
    }
    baseTrackIdByWbId.set(wbTrack.id, baseTrackId);
  }

  // ── 3. 片段配对与闭集 diff:对基线前向投影逐字段比,只放行闭集键 ─────────────
  const survivors: Array<{ base: ChapterClip; wb: WorkbenchClip }> = [];
  const additions: WorkbenchClip[] = [];
  const addedIds = new Set<string>();
  const deletedIds = new Set<string>(base.clips.map((clip) => clip.id));
  const seenWbClipIds = new Set<string>();
  // 逐轨成员集(跨轨移动检测用:成员=基线轨存活片段 ∪ 本轨新增;多了/少了都不行)
  const wbMembersByTrackId = new Map<string, Set<string>>();
  let moved = 0;
  let audioAdjusted = 0;

  for (const wbTrack of wb.tracks) {
    const baseTrackId = baseTrackIdByWbId.get(wbTrack.id);
    if (!baseTrackId) continue;
    const members = new Set<string>();
    for (const wbClip of wbTrack.clips) {
      if (seenWbClipIds.has(wbClip.id)) {
        return reject(`片段「${wbClip.label || wbClip.id}」在工作台工程里重复出现(数据异常,拒绝保存)`);
      }
      seenWbClipIds.add(wbClip.id);
      members.add(wbClip.id);
      if (!wbClip.id.startsWith(WB_CLIP_PREFIX)) {
        if (wbClip.cardId !== "video-clip" && wbClip.cardId !== "audio-clip") {
          return rejectClip(wbClip, `卡型 ${wbClip.cardId} 不可从素材面板新增(白名单只含镜头与音频素材)`);
        }
        if (wbClip.speed !== 1) return rejectClip(wbClip, "的新增带变速");
        if (!pathByUrl.has(String(wbClip.props.file ?? ""))) {
          return rejectClip(wbClip, "的素材不在本章白名单内(无法还原为章节素材路径)");
        }
        addedIds.add(wbClip.id);
        additions.push(wbClip);
        continue;
      }
      const baseClip = baseClipById.get(wbClip.id.slice(WB_CLIP_PREFIX.length));
      if (!baseClip) return rejectClip(wbClip, "不是本章基线片段(外来片段)");
      deletedIds.delete(baseClip.id);
      const projection = forwardClipOfBase(baseClip, fps, (path) => urlByPath.get(path));
      if (!projection.success) return reject(projection.message);
      const expected = projection.clip;
      if (wbClip.cardId !== expected.cardId) return rejectClip(wbClip, "换了卡型");
      for (const key of ["speed", "opacity", "scale", "x", "y"] as const) {
        if (!deepEqual(wbClip[key], expected[key])) return rejectClip(wbClip, `的 ${key} 被改`);
      }
      const propKeys = new Set([...Object.keys(wbClip.props ?? {}), ...Object.keys(expected.props ?? {})]);
      for (const propKey of propKeys) {
        if (deepEqual((wbClip.props ?? {})[propKey], (expected.props ?? {})[propKey])) continue;
        if (propKey === "volume" || propKey === "muted") continue; // 闭集内:音量与静音
        return rejectClip(wbClip, `的属性 ${propKey} 被改`);
      }
      survivors.push({ base: baseClip, wb: wbClip });
    }
    wbMembersByTrackId.set(baseTrackId, members);
  }
  // 跨轨移动/外来片段:每条基线轨的成员集必须 = 基线轨片段 ∪ 本轨新增,不多不少
  for (const [baseTrackId, members] of wbMembersByTrackId) {
    const expected = new Set(
      (baseTrackById.get(baseTrackId)?.clipIds ?? []).map((id) => `${WB_CLIP_PREFIX}${id}`),
    );
    for (const id of members) {
      if (expected.has(id) || addedIds.has(id)) continue;
      return reject(`轨道「${baseTrackById.get(baseTrackId)?.name ?? baseTrackId}」出现了外来片段「${seenLabel(wb, id)}」(跨轨移动不在可译闭集内)`);
    }
    for (const id of expected) {
      if (members.has(id)) continue;
      if (deletedIds.has(id.slice(WB_CLIP_PREFIX.length))) continue; // 本轨删除,合法
      return reject(`片段「${seenLabel(wb, id)}」被移出了原轨(跨轨移动不在可译闭集内)`);
    }
  }
  const deleted = deletedIds.size;

  // ── 4. 重建片段与轨道(基线为底;闭集内差异落字段) ──────────────────────────
  // clips 数组序 = 基线序(存活件按基线原序),新增件排尾——零编辑往返与基线逐字节一致
  const survivorByBaseId = new Map(survivors.map((entry) => [entry.base.id, entry]));
  const clipsByTrack = new Map<string, ChapterClip[]>();
  const survivingBaseIds = new Set<string>();
  let addedSeq = 0;

  const placeClip = (trackId: string, clip: ChapterClip) => {
    const list = clipsByTrack.get(trackId) ?? [];
    list.push(clip);
    clipsByTrack.set(trackId, list);
  };

  for (const baseClip of base.clips) {
    const survivor = survivorByBaseId.get(baseClip.id);
    if (!survivor) continue;
    const { wb: wbClip } = survivor;
    const expected = forwardClipOfBase(baseClip, fps, (path) => urlByPath.get(path));
    if (!expected.success) return reject(expected.message);
    const startEdited = wbClip.start !== frameOf(baseClip.startUs, fps);
    const durationEdited = wbClip.duration !== frameOf(baseClip.durationUs, fps);
    const trimEdited = wbClip.inOffset !== frameOf(baseClip.trimStartUs, fps);
    const labelEdited = (wbClip.label ?? "") !== baseClip.name;
    const volumeEdited = !deepEqual(wbClip.props.volume, expected.clip.props.volume);
    const mutedEdited = !deepEqual(wbClip.props.muted, expected.clip.props.muted);
    if (startEdited || durationEdited || trimEdited || labelEdited || volumeEdited || mutedEdited) moved += 1;
    if (volumeEdited || mutedEdited) audioAdjusted += 1;
    const clip: ChapterClip = {
      ...baseClip,
      // 未动字段取基线原值(不因帧取整漂移);动过才换算
      startUs: startEdited ? usOf(wbClip.start, fps) : baseClip.startUs,
      durationUs: durationEdited ? usOf(wbClip.duration, fps) : baseClip.durationUs,
      trimStartUs: trimEdited ? usOf(wbClip.inOffset, fps) : baseClip.trimStartUs,
      name: labelEdited ? String(wbClip.label ?? baseClip.name) : baseClip.name,
      volume: volumeEdited ? Number(wbClip.props.volume ?? baseClip.volume) : baseClip.volume,
      muted: mutedEdited ? Boolean(wbClip.props.muted) : baseClip.muted,
    };
    if (!Number.isSafeInteger(clip.startUs) || clip.startUs < 0 || clip.durationUs < 1 || clip.trimStartUs < 0) {
      return reject(`片段「${clip.name}」的编辑结果无效(起点 ${clip.startUs}us / 时长 ${clip.durationUs}us / 裁入 ${clip.trimStartUs}us)`);
    }
    survivingBaseIds.add(clip.id);
    placeClip(baseClip.trackId, clip);
  }
  const clips: ChapterClip[] = base.clips
    .filter((baseClip) => survivingBaseIds.has(baseClip.id))
    .map((baseClip) => clipsByTrack.get(baseClip.trackId)!.find((candidate) => candidate.id === baseClip.id)!);

  for (const wbClip of additions) {
    addedSeq += 1;
    const baseTrackId = baseTrackIdByWbId.get(trackIdOfWbClip(wb, wbClip)) ?? "";
    if (!baseTrackId) return reject(`新增片段「${wbClip.label || wbClip.id}」所在轨道无法定位`);
    const clip: ChapterClip = {
      id: `wbx-${now.toString(36)}-${addedSeq}`,
      trackId: baseTrackId,
      name: String(wbClip.label || String(wbClip.props.file ?? "").split("/").pop() || `新增素材 ${addedSeq}`),
      source: { kind: "asset", path: pathByUrl.get(String(wbClip.props.file ?? "")) ?? "", evidence: {} },
      startUs: usOf(wbClip.start, fps),
      durationUs: usOf(wbClip.duration, fps),
      trimStartUs: usOf(wbClip.inOffset, fps),
      speed: 1,
      volume: Number(wbClip.props.volume ?? 1),
      muted: wbClip.cardId === "video-clip" ? Boolean(wbClip.props.muted) : false,
    };
    if (clip.startUs < 0 || clip.durationUs < 1 || clip.trimStartUs < 0) {
      return reject(`新增片段「${clip.name}」的时间无效(起点 ${clip.startUs}us / 时长 ${clip.durationUs}us)`);
    }
    placeClip(baseTrackId, clip);
    clips.push(clip);
  }

  const tracks = base.tracks.map((track, index) => ({
    ...track,
    order: index,
    clipIds: orderClipIds(clipsByTrack.get(track.id) ?? [], track.clipIds),
  }));

  // ── 5. 转场/特效剪枝(引用被删片段者剔除,计数告知;proposals 窗口失效剔除) ──────
  const newClipById = new Map(clips.map((clip) => [clip.id, clip]));
  const transitions = base.transitions.filter(
    (transition) => survivingBaseIds.has(transition.fromClipId) && survivingBaseIds.has(transition.toClipId),
  );
  const prunedTransitions = base.transitions.length - transitions.length;
  const effects = base.effects.filter(
    (effect) => !effect.targetClipId || survivingBaseIds.has(effect.targetClipId),
  );
  const prunedEffects = base.effects.length - effects.length;
  // 覆盖目标的特效随片段窗口走(标准 NLE 语义):全片段型(panZoom/speed)精确
  // 跟随新窗口;窗口型夹回目标窗内。片段被删的特效已在上面剔除,不在此列。
  const adjustedEffects = effects.map((effect) => {
    if (!effect.targetClipId) return effect;
    const target = newClipById.get(effect.targetClipId);
    if (!target) return effect;
    const targetEndUs = target.startUs + target.durationUs;
    let startUs = effect.startUs;
    let durationUs = effect.durationUs;
    if (effect.effectId === "panZoom" || effect.effectId === "speed") {
      startUs = target.startUs;
      durationUs = target.durationUs;
    } else {
      if (startUs < target.startUs) startUs = target.startUs;
      if (startUs + durationUs > targetEndUs) durationUs = Math.max(1, targetEndUs - startUs);
    }
    if (startUs !== effect.startUs || durationUs !== effect.durationUs) {
      return { ...effect, startUs, durationUs };
    }
    return effect;
  });
  // 提案:目标被删或窗口不再覆盖目标片段(目标被移动)时,提案无法通过
  // validateEditingProject(proposal-effect-links/effects 窗口规则)——剔除并计数。
  // F3 的「proposals 逐字保留」在「窗口仍有效」的前提下成立;失效提案留在数据里
  // 会让存盘校验恒红,属于必须随剪辑更新的派生数据。
  const proposals = base.proposals.filter((proposal) => {
    if (!proposal.targetClipId) return true;
    const target = newClipById.get(proposal.targetClipId);
    if (!target) return false;
    const targetEndUs = target.startUs + target.durationUs;
    if (proposal.startUs < target.startUs || proposal.startUs + proposal.durationUs > targetEndUs) return false;
    if ((proposal.effectId === "panZoom" || proposal.effectId === "speed")
      && (proposal.startUs !== target.startUs || proposal.durationUs !== target.durationUs)) return false;
    return true;
  });
  const prunedProposals = base.proposals.length - proposals.length;

  const editsApplied = moved > 0 || deleted > 0 || additions.length > 0 || renamed > 0
    || prunedTransitions > 0 || prunedEffects > 0 || prunedProposals > 0;
  const receipt = {
    moved,
    deleted,
    added: additions.length,
    audioAdjusted,
    renamed,
    prunedTransitions,
    prunedEffects,
    prunedProposals,
    summary: [
      moved > 0 ? `移动/裁剪 ${moved}` : "",
      audioAdjusted > 0 ? `音量/静音 ${audioAdjusted}` : "",
      additions.length > 0 ? `新增 ${additions.length}` : "",
      deleted > 0 ? `删除 ${deleted}` : "",
      renamed > 0 ? "改名" : "",
      prunedTransitions > 0 ? `剔除转场 ${prunedTransitions}` : "",
      prunedEffects > 0 ? `剔除特效 ${prunedEffects}` : "",
      prunedProposals > 0 ? `剔除失效提案 ${prunedProposals}` : "",
    ].filter(Boolean).join(" · ") || "无编辑改动",
  };

  return {
    success: true,
    project: {
      ...base,
      name: wb.name,
      revision: base.revision + 1,
      manuallyEdited: base.manuallyEdited || editsApplied,
      tracks,
      clips,
      transitions,
      effects: adjustedEffects,
      proposals,
      updatedAt: now,
    },
    receipt,
  };

  function trackIdOfWbClip(wbProject: WorkbenchProject, clip: WorkbenchClip): string {
    for (const track of wbProject.tracks) {
      if (track.clips.some((candidate) => candidate.id === clip.id)) return track.id;
    }
    return "";
  }

  function seenLabel(wbProject: WorkbenchProject, wbClipId: string): string {
    for (const track of wbProject.tracks) {
      const hit = track.clips.find((candidate) => candidate.id === wbClipId);
      if (hit) return hit.label || hit.id;
    }
    const baseHit = baseClipById.get(wbClipId.slice(WB_CLIP_PREFIX.length));
    return baseHit?.name ?? wbClipId;
  }
}

/** 轨内 clipIds 顺序:按 startUs 升序,平局按基线原序(新增件排同级尾部) */
function orderClipIds(clips: ChapterClip[], baseOrder: string[]): string[] {
  const baseIndex = new Map(baseOrder.map((id, index) => [id, index]));
  let addedIndex = 0;
  return clips
    .map((clip) => ({
      clip,
      tie: baseIndex.has(clip.id) ? (baseIndex.get(clip.id) as number) : 1e9 + (addedIndex += 1),
    }))
    .sort((a, b) => (a.clip.startUs - b.clip.startUs) || (a.tie - b.tie))
    .map((entry) => entry.clip.id);
}

export { WB_CLIP_PREFIX };
