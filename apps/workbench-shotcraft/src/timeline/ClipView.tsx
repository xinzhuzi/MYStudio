// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import React from "react";
import { inOffsetFps } from "../cards/types";
import type { ClipData } from "../types";
import { CARDS } from "../cards/registry";
import { findClip, useChapterProject, useStore } from "../store";
import { cardName, tx } from "../i18n";

const SNAP_PX = 6;
const DRAG_THRESHOLD = 3;

function trackPointer(pointerId: number, move: (event: PointerEvent) => void) {
  const onMove = (event: PointerEvent) => {
    if (event.pointerId === pointerId) move(event);
  };
  const finish = (event: Event) => {
    if (event.type !== "blur" && (event as PointerEvent).pointerId !== pointerId) return;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    window.removeEventListener("blur", finish);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
  window.addEventListener("blur", finish);
}

/** 吸附候选：其他 clip 的首尾 + 播放头（帧） */
const collectSnaps = (excludeClipId: string): number[] => {
  const s = useStore.getState();
  const out: number[] = [s.playhead, 0];
  for (const t of s.project?.tracks ?? [])
    for (const c of t.clips) {
      if (c.id === excludeClipId) continue;
      out.push(c.start, c.start + c.duration);
    }
  return out;
};

export const ClipView: React.FC<{
  clip: ClipData;
  trackId: string;
  trackIdAt: (clientY: number) => string | null;
}> = ({ clip, trackId, trackIdAt }) => {
  const ppf = useStore((s) => s.pxPerFrame);
  const selected = useStore((s) => s.selectedClipId === clip.id);
  const select = useStore((s) => s.select);
  const commit = useStore((s) => s.commit);
  const updateClip = useStore((s) => s.updateClip);
  const moveClipToTrack = useStore((s) => s.moveClipToTrack);

  const card = CARDS[clip.cardId];

  const applySnap = (frame: number, dur: number): number => {
    const tol = SNAP_PX / ppf;
    for (const snap of collectSnaps(clip.id)) {
      if (Math.abs(frame - snap) < tol) return Math.round(snap);
      if (Math.abs(frame + dur - snap) < tol) return Math.round(snap - dur);
    }
    return frame;
  };

  const onBodyDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    select(clip.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { start: clip.start, duration: clip.duration };
    let committed = false;
    trackPointer(e.pointerId, (ev) => {
      if (!committed && Math.max(Math.abs(ev.clientX - startX), Math.abs(ev.clientY - startY)) < DRAG_THRESHOLD) return;
      const project = useStore.getState().project;
      const hit = findClip(project, clip.id);
      if (!hit) return;
      const df = (ev.clientX - startX) / ppf;
      let ns = Math.max(0, Math.round(orig.start + df));
      ns = Math.max(0, applySnap(ns, orig.duration));
      const tid = trackIdAt(ev.clientY);
      const moveTrack = tid !== hit.track.id && project?.tracks.some((track) => track.id === tid);
      if (ns === hit.clip.start && !moveTrack) return;
      if (!committed) {
        commit();
        committed = true;
      }
      if (ns !== hit.clip.start) updateClip(clip.id, { start: ns });
      if (tid && moveTrack) moveClipToTrack(clip.id, tid);
    });
  };

  const onTrimDown = (side: "left" | "right") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    select(clip.id);
    const startX = e.clientX;
    const orig = {
      start: clip.start,
      duration: clip.duration,
      inOffset: clip.inOffset,
      speed: clip.speed,
    };
    let committed = false;
    trackPointer(e.pointerId, (ev) => {
      if (!committed && Math.abs(ev.clientX - startX) < DRAG_THRESHOLD) return;
      const current = findClip(useStore.getState().project, clip.id)?.clip;
      if (!current) return;
      const df = Math.round((ev.clientX - startX) / ppf);
      let patch: Partial<ClipData>;
      if (side === "left") {
        let d = df;
        d = Math.max(d, -orig.start); // 不越过时间轴 0 点
        d = Math.max(d, Math.ceil(-orig.inOffset / orig.speed)); // 裁入点不为负
        d = Math.min(d, orig.duration - 2);
        patch = {
          start: orig.start + d,
          duration: orig.duration - d,
          inOffset: Math.max(0, orig.inOffset + d * orig.speed),
        };
      } else {
        const d = Math.max(df, 2 - orig.duration);
        patch = { duration: orig.duration + d };
      }
      if (Object.entries(patch).every(([key, value]) => current[key as keyof ClipData] === value)) return;
      if (!committed) {
        commit();
        committed = true;
      }
      updateClip(clip.id, patch);
    });
  };

  const fps = useChapterProject().fps;
  const accent = card?.accent ?? "#666";
  const durSec = (clip.duration / fps).toFixed(1);

  return (
    <div
      className={`clip${selected ? " selected" : ""}`}
      data-track-id={trackId}
      style={{
        left: clip.start * ppf,
        width: Math.max(8, clip.duration * ppf),
        borderLeftColor: accent,
      }}
      onPointerDown={onBodyDown}
    >
      <div className="clip-label">
        <span className="clip-name">{clip.label ? tx(clip.label) : card ? cardName(card) : clip.cardId}</span>
        <span className="clip-meta">
          {durSec}s
          {clip.speed !== 1 && <em className="badge">{clip.speed}×</em>}
          {clip.inOffset > 0 && <em className="badge">✂{(clip.inOffset / inOffsetFps(card, fps)).toFixed(1)}s</em>}
          {clip.opacity < 1 && <em className="badge">{Math.round(clip.opacity * 100)}%</em>}
        </span>
      </div>
      <div className="trim trim-l" onPointerDown={onTrimDown("left")} />
      <div className="trim trim-r" onPointerDown={onTrimDown("right")} />
    </div>
  );
};
