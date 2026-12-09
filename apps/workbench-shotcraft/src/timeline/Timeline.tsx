// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import React, { useRef, useState } from "react";
import { projectDuration, useChapterProject, useStore } from "../store";
import { Ruler } from "./Ruler";
import { ClipView } from "./ClipView";
import { useLocale, useT, useTx } from "../i18n";
import { ConfirmModal } from "../components/ConfirmModal";
import type { ProjectData, TrackData } from "../types";

const HEADER_W = 140;
const TRACK_COPY = {
  zh: { empty: "暂无轨道", add: "新建轨道", cancel: "取消", removeClips: (count: number) => `这条轨道上的 ${count} 个片段也会从时间轴移除。` },
  en: { empty: "No tracks", add: "Add track", cancel: "Cancel", removeClips: (count: number) => `This also removes the track's ${count} ${count === 1 ? "clip" : "clips"} from the timeline.` },
  ru: { empty: "Нет дорожек", add: "Добавить дорожку", cancel: "Отмена", removeClips: (count: number) => `Клипы на этой дорожке (${count}) также будут удалены с таймлайна.` },
};

/** 播放头竖线：唯一订阅 playhead 的时间轨组件——播放中每帧只动它 */
const PlayheadLine: React.FC = () => {
  const playhead = useStore((s) => s.playhead);
  const ppf = useStore((s) => s.pxPerFrame);
  return (
    <div className="playhead" style={{ left: HEADER_W + playhead * ppf }}>
      <div className="playhead-cap" />
    </div>
  );
};

export const Timeline: React.FC = () => {
  const t = useT();
  const tx = useTx();
  const copy = TRACK_COPY[useLocale((state) => state.locale)];
  const project = useChapterProject();
  const [pendingDeletion, setPendingDeletion] = useState<{ project: ProjectData; track: TrackData } | null>(null);
  const deleteTrack = pendingDeletion?.project === project ? pendingDeletion.track : null;
  if (pendingDeletion && !deleteTrack) setPendingDeletion(null);
  const ppf = useStore((s) => s.pxPerFrame);
  const selectedClipId = useStore((s) => s.selectedClipId);
  const setZoom = useStore((s) => s.setZoom);
  const select = useStore((s) => s.select);
  const addTrack = useStore((s) => s.addTrack);
  const removeTrack = useStore((s) => s.removeTrack);
  const toggleTrackHidden = useStore((s) => s.toggleTrackHidden);
  const moveTrack = useStore((s) => s.moveTrack);
  const splitClip = useStore((s) => s.splitClip);
  const duplicateClip = useStore((s) => s.duplicateClip);
  const removeClip = useStore((s) => s.removeClip);

  const duration = projectDuration(project);
  const contentW = Math.ceil(duration * ppf) + 240;
  const laneRefs = useRef(new Map<string, HTMLDivElement>());
  const scrollerRef = useRef<HTMLDivElement>(null);

  const trackIdAt = (clientY: number): string | null => {
    for (const [id, el] of laneRefs.current) {
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) return id;
    }
    return null;
  };

  const fit = () => {
    const w = scrollerRef.current?.clientWidth;
    if (w) setZoom((w - HEADER_W - 80) / duration);
  };

  // —— 轨道拖拽排序：按住轨道头上下拖，蓝线标出插入位，松手落位（一步撤销）——
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  /** 拖动中：被拖轨道 id + 目标插入位（原数组下标，0..tracks.length） */
  const [trackDrag, setTrackDrag] = useState<{ id: string; to: number } | null>(null);

  const onTrackHeadDown = (trackId: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return; // 👁 / ✕ 照常点击
    e.preventDefault();
    const startY = e.clientY;
    const from = useStore.getState().project?.tracks.findIndex((t) => t.id === trackId) ?? -1;
    if (from < 0) return;
    let to = from;
    let dragging = false;
    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < 4) return; // 抖动阈值：点一下不算拖
        dragging = true;
        setTrackDrag({ id: trackId, to });
      }
      // 插入位 = 中线在指针上方的轨道数
      let idx = 0;
      for (const t of useStore.getState().project?.tracks ?? []) {
        const el = rowRefs.current.get(t.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (ev.clientY > r.top + r.height / 2) idx++;
      }
      // 指针贴近时间轨上下边时自动滚动，轨道多时能拖到看不见的位置
      const sc = scrollerRef.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (ev.clientY < r.top + 40) sc.scrollTop -= 10;
        else if (ev.clientY > r.bottom - 30) sc.scrollTop += 10;
      }
      if (idx !== to) {
        to = idx;
        setTrackDrag({ id: trackId, to: idx });
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      setTrackDrag(null);
      if (dragging) moveTrack(trackId, to); // 原位落下时 store 内部忽略
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  /** 插入线在 tl-content 内的 top；落回原位时不画 */
  const dropLineTop = (): number | null => {
    if (!trackDrag) return null;
    const tracks = project.tracks;
    const from = tracks.findIndex((t) => t.id === trackDrag.id);
    if (trackDrag.to === from || trackDrag.to === from + 1) return null;
    if (trackDrag.to < tracks.length) {
      const el = rowRefs.current.get(tracks[trackDrag.to].id);
      return el ? el.offsetTop : null;
    }
    const last = tracks.length ? rowRefs.current.get(tracks[tracks.length - 1].id) : null;
    return last ? last.offsetTop + last.offsetHeight : null;
  };
  const dropTop = dropLineTop();

  return (
    <div className={`timeline${trackDrag ? " track-dragging" : ""}`}>
      <div className="tl-toolbar">
        <button
          className="btn"
          disabled={!selectedClipId}
          title={t("tl.split.title")}
          onClick={() =>
            selectedClipId && splitClip(selectedClipId, useStore.getState().playhead)
          }
        >
          {t("tl.split")}
        </button>
        <button
          className="btn"
          disabled={!selectedClipId}
          title={t("tl.dup.title")}
          onClick={() => selectedClipId && duplicateClip(selectedClipId)}
        >
          {t("tl.dup")}
        </button>
        <button
          className="btn"
          disabled={!selectedClipId}
          title={t("tl.del.title")}
          onClick={() => selectedClipId && removeClip(selectedClipId)}
        >
          {t("tl.del")}
        </button>
        {project.tracks.length > 0 && (
          <>
            <span className="tl-sep" />
            <button type="button" className="btn" onClick={addTrack} title={t("tl.addTrack.title")}>
              {t("tl.addTrack")}
            </button>
          </>
        )}
        <span style={{ marginLeft: "auto" }} />
        <button className="btn" onClick={fit} title={t("tl.fit.title")}>
          {t("tl.fit")}
        </button>
        <span className="dim">{t("tl.zoom")}</span>
        <input
          type="range"
          min={0.3}
          max={10}
          step={0.1}
          value={ppf}
          aria-label={t("tl.zoom")}
          onChange={(e) => setZoom(Number(e.target.value))}
          style={{ width: 120 }}
        />
      </div>

      <div className="tl-scroller" ref={scrollerRef}>
        {project.tracks.length === 0 ? (
          <div className="tl-empty">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="3" y="4" width="18" height="6" rx="2" />
              <rect x="3" y="14" width="18" height="6" rx="2" />
            </svg>
            <span>{copy.empty}</span>
            <button type="button" className="btn primary" onClick={addTrack}>{copy.add}</button>
          </div>
        ) : <div className="tl-content" style={{ width: contentW + HEADER_W }}>
          <div className="tl-ruler-row">
            <div className="tl-corner" style={{ width: HEADER_W }} />
            <Ruler durationFrames={duration} contentW={contentW} />
          </div>

          {project.tracks.map((track) => (
            <div
              className={`tl-row${trackDrag?.id === track.id ? " dragging" : ""}`}
              key={track.id}
              ref={(el) => {
                if (el) rowRefs.current.set(track.id, el);
                else rowRefs.current.delete(track.id);
              }}
            >
              <div
                className="tl-track-head"
                style={{ width: HEADER_W }}
                title={t("tl.reorder.title")}
                onPointerDown={onTrackHeadDown(track.id)}
              >
                <span className="track-grip" aria-hidden>
                  ⋮⋮
                </span>
                <span className="track-name" title={tx(track.name)}>
                  {tx(track.name)}
                </span>
                <span className="track-actions">
                  <button
                    type="button"
                    className="mini"
                    title={track.hidden ? t("tl.showTrack") : t("tl.hideTrack")}
                    aria-label={track.hidden ? t("tl.showTrack") : t("tl.hideTrack")}
                    onClick={() => toggleTrackHidden(track.id)}
                  >
                    {track.hidden ? "🚫" : "👁"}
                  </button>
                  <button
                    type="button"
                    className="mini"
                    title={t("tl.deleteTrack")}
                    aria-label={t("tl.deleteTrack")}
                    onClick={() => {
                      if (useStore.getState().project !== project) return;
                      if (track.clips.length === 0) removeTrack(track.id);
                      else setPendingDeletion({ project, track });
                    }}
                  >
                    ✕
                  </button>
                </span>
              </div>
              <div
                className={`tl-lane${track.hidden ? " hidden-track" : ""}`}
                ref={(el) => {
                  if (el) laneRefs.current.set(track.id, el);
                  else laneRefs.current.delete(track.id);
                }}
                style={{ width: contentW }}
                onPointerDown={() => select(null)}
              >
                {track.clips.map((clip) => (
                  <ClipView key={clip.id} clip={clip} trackId={track.id} trackIdAt={trackIdAt} />
                ))}
              </div>
            </div>
          ))}

          {dropTop !== null && <div className="track-drop-line" style={{ top: dropTop - 1 }} />}
          <PlayheadLine />
        </div>}
      </div>
      {deleteTrack && (
        <ConfirmModal
          title={`${t("tl.deleteTrack")}: ${tx(deleteTrack.name)}`}
          description={copy.removeClips(deleteTrack.clips.length)}
          cancelText={copy.cancel}
          confirmText={t("tl.deleteTrack")}
          onCancel={() => setPendingDeletion(null)}
          onConfirm={() => {
            setPendingDeletion(null);
            // The host can reload the project before React replaces this dialog.
            const liveProject = useStore.getState().project;
            if (liveProject === project && liveProject.tracks.includes(deleteTrack)) removeTrack(deleteTrack.id);
          }}
        />
      )}
    </div>
  );
};
