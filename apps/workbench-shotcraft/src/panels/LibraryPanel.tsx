// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
// P3 素材面板:只列本章素材白名单(MediaBridgeServer capability URL)——
// 无外部素材库、无本地文件入口、无拖拽协议;点击即上轨(可译闭集:
// 从本章素材白名单新增 video/audio 两个卡型),素材只来自宿主下发的清单。
import React from "react";
import { useT } from "../i18n";
import { useChapterProject, useStore } from "../store";
import type { WorkbenchMediaEntry } from "../../../frontend/lib/studio/workbench-chapter/chapter-shapes";

/** 章节素材面板(并入版):context.mediaUrls 由宿主桥(bridge.ts)载入后经
 *  useChapterMedia 注入;P1 静态空态在无上下文时仍成立(Contract D3 面)。 */
export const LibraryPanel: React.FC<{ mediaUrls?: WorkbenchMediaEntry[] }> = ({ mediaUrls }) => {
  const t = useT();
  const addClip = useStore((s) => s.addClip);
  const playhead = useStore((s) => s.playhead);
  const project = useChapterProject();
  const hasTrack = project.tracks.length > 0;
  // 上轨目标轨:与素材同卡型的第一条轨(镜头/配音),缺省最后一条
  const trackForCard = (cardId: string) => {
    const withCard = project.tracks.find((track) => track.clips.some((clip) => clip.cardId === cardId));
    return withCard?.id;
  };
  const addToTrack = (entry: WorkbenchMediaEntry) => {
    const cardId = entry.kind === "audio" ? "audio-clip" : "video-clip";
    addClip(cardId, trackForCard(cardId), playhead, {
      props: entry.kind === "audio"
        ? { file: entry.url, volume: 1 }
        : { file: entry.url, muted: false, volume: 1, fit: "cover" },
      label: entry.label,
      duration: entry.kind === "audio" ? 90 : 150,
    });
  };
  const entries = mediaUrls ?? [];
  return (
    <div className="library">
      <div className="panel-title">{t("lib.title")}</div>
      <div className="library-list">
        {entries.length === 0 ? (
          <div className="lib-note">{t("lib.chapterOnly")}</div>
        ) : (
          <div className="lib-media-list">
            {entries.map((entry) => (
              <button
                key={entry.url}
                type="button"
                className="lib-media-row"
                title={hasTrack ? entry.path : t("tl.addTrack.title")}
                disabled={!hasTrack}
                onClick={() => addToTrack(entry)}
              >
                <span className="lib-dot" style={{ background: entry.kind === "audio" ? "#ff9f0a" : "#30d158" }} />
                <span className="lib-name">{entry.label}</span>
                <span className="lib-dim">{entry.kind === "audio" ? "音频" : "视频"} · 点击上轨</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
