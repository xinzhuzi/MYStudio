// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/** 分镜面板(storyboard 型):磁贴网格(1201 第三期 T2 起:按宽度自适应列数的
 * 横幅画幅,样式在 stage-node.js;缩略图三色态点;独立人审角标;台词次行 tile
 * 高度契约)。 */
import { emptyHTML, esc, inputImg } from "./common.js";

export default {
  key: "storyboard",
  render(payload) {
    const tiles = (payload.tiles || []).map((tile) => {
      const state = tile.hasVideo ? "#6ea8fe" : tile.hasImage ? "#4ec9a8" : "#7d8ba1";
      // 1201:预览带版本戳(宿主按分镜图内容下发),同名覆写后换 URL 破缓存
      const media = tile.preview ? inputImg(tile.preview, tile.previewVersion) : "";
      // 1201 第三期 T2(R6):占位字只在无图磁贴渲染(此前恒渲染压在图下)
      const placeholder = media ? "" : `<span class="ph">${esc(tile.title)}</span>`;
      // 1201 第三期 T2(U-P6① 磁贴态①):独立人审角标——有分镜图源的镜(图镜/视频镜)
      // 按 tiles.humanApproved 挂态(宿主 5s tick 回注,两路载荷构建器都带);缺字段
      // (老载荷)=未审(fail-closed,与硬门同向);无分镜图的镜不属本门=无角标。
      // 不动右上三色状态点语义;角标恒显不靠 hover=整图视图下未审镜一眼可辨。
      const hasShotImage = Boolean(tile.hasImage || tile.hasVideo || tile.preview);
      const approved = tile.humanApproved === true;
      const review = hasShotImage
        ? `<span class="ms-tile-review" data-approved="${approved ? "true" : "false"}" title="图片人审:${approved ? "已通过" : "待审"}">${approved ? "已审" : "待审"}</span>`
        : "";
      return `<div class="ms-tile" data-act="shot-detail" data-shot-id="${esc(tile.id || "")}" data-idx="${Number(tile.index) || 0}" title="${esc(tile.title)}${tile.lines ? "\n" + esc(tile.lines) : ""}">
        ${media}${placeholder}
        ${review}
        <i class="sd" style="background:${state}"></i>
        <span class="tt">${esc(tile.title)}</span>
      </div>`;
    }).join("");
    return tiles ? `<div class="ms-tiles">${tiles}</div>` : emptyHTML("还没有分镜 · 先到「分镜表」节点点「生成分镜表」");
  },
};
