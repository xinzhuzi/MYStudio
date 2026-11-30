// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import React from "react";
import { useT } from "../i18n";

/** 素材面板(并入版):素材只来自本章素材白名单——没有外部素材库、没有本地文件入口、
 *  没有素材库 → 时间轨的拖拽协议。P1 只立面板与说明;本章素材清单(宿主上下文管线,P3)
 *  接上后在这里列出。 */
export const LibraryPanel: React.FC = () => {
  const t = useT();
  return (
    <div className="library">
      <div className="panel-title">{t("lib.title")}</div>
      <div className="library-list">
        <div className="lib-note">{t("lib.chapterOnly")}</div>
      </div>
    </div>
  );
};
