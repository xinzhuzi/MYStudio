// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/** 后期制作(workbench 型)节点体:轨道行(名称/镜数/素材/时长+状态徽章)+ 工作台开放态。 */
import { emptyHTML, esc, badge } from "./common.js";
import { WORKBENCH_UNAVAILABLE_TEXT, workbenchAvailability } from "../workbench-loader.js";

export default {
  key: "workbench",
  render(payload) {
    const rows = (payload.tracks || []).map((track) => `
      <div class="ms-row"><span class="main">${esc(track.name)}</span>
        <span class="meta">${track.count > 0 ? esc(track.count) + " 镜 · " : ""}${track.mediaCount > 0 ? esc(track.mediaCount) + " 素材 · " : ""}${track.duration > 0 ? Math.floor(track.duration / 60) + ":" + String(track.duration % 60).padStart(2, "0") : ""}</span>
        ${track.state ? `<span class="ms-badges">${badge(track.state === "ready" ? "ok" : "wait", esc(track.state))}</span>` : ""}
      </div>`).join("");
    // C23 平台开关(第四期 P2):并入版工作台在本机未开放(载荷没给可用的平台格、也没开
    // 调试开关)→ 节点体明示,「打开工作台」钮同时不可点(开关在 stage-node 的 docButtons 同源判)
    const notice = workbenchAvailability(payload).available
      ? "" : `<div class="ms-wb-state" data-workbench-state="unavailable">${esc(WORKBENCH_UNAVAILABLE_TEXT)}</div>`;
    return `${notice}${rows ? `<div class="ms-rows">${rows}</div>` : emptyHTML("暂无轨道 · 点「详情」看轨道概览")}`;
  },
};
