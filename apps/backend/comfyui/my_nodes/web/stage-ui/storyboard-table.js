// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/** 分镜表(storyboardTable 型):md 表格渲染——正文是 markdown(## 场/### 片段
 * + 15 列 | 表格),但生成器按 50 字软换行把宽表行拆碎了;先做表格行回接
 * (非块标记行接回上一行)再喂 markdown-it,成型为真表格+标题层级。
 * 载荷已解析出 tableRows(结构化)时优先两行制表行(零解析依赖)。 */
import { emptyHTML, esc, renderMarkdown } from "./common.js";

const BLOCK_START = /^(#|<|\||```|\s*$)/;

/** 画面首句的切分点:句末标点(中英文句号/叹号/问号/分号)与换行。 */
const SENTENCE_END = /[。！？!?；;\r\n]/;

/** 1201 第三期 T1(R5):画面首句=画面描述第一句(分句符 。！？!?；; 与换行),
 *  含句末标点;无分句符=全文;空=空串。紧凑行只铺首句且完整渲染不省略
 *  (PRD「镜号、场景、画面首句完整可见」);全文在铺满表格/单镜详情。 */
export function firstSentence(text) {
  const source = String(text ?? "");
  const match = SENTENCE_END.exec(source);
  if (!match) return source;
  // 句末标点属首句(含标点);换行只是切分点,不进首句
  return /[\r\n]/.test(match[0])
    ? source.slice(0, match.index) : source.slice(0, match.index + 1);
}

/** 宽表行回接:上一行以 | 开头且当前行不是新块(标题/新行/空)→并回;
 * 分隔行续段(纯 -|: 字符)同样并回。 */
function reflowTableLines(lines) {
  const out = [];
  for (const line of lines) {
    const text = String(line || "").trim();
    const prev = out.length > 0 ? out[out.length - 1] : "";
    const isContinuation = prev.startsWith("|") && text !== "" && !BLOCK_START.test(text);
    // 分隔行续段:不以 | 开头(整条分隔行是新块)且由 -|: 空格组成、含 |
    const isSeparatorTail = prev.startsWith("|") && !text.startsWith("|") && /^[-| :]+\|/.test(text);
    if (isContinuation || isSeparatorTail) {
      out[out.length - 1] = prev + (prev.endsWith("|") ? " " : "") + text;
    } else {
      out.push(text);
    }
  }
  return out.join("\n");
}

export default {
  key: "storyboardTable",
  render(payload) {
    if (Array.isArray(payload.tableRows) && payload.tableRows.length > 0) {
      const rows = payload.tableRows.map((row) => {
        // 1201 第三期 T1(R5):镜号/场景/画面首句完整可见不截断(首句元素 textContent
        // =源文首句;「还有下文」只挂类、标记走 CSS 伪元素,不掺进 textContent);
        // 台词/动作/音效/资产 sub 行截断语义保留。解除省略只在本行的 .main--wrap
        // (stage-node.js 专用规则),其它型的 .ms-row 行不变
        const head = firstSentence(row.title);
        const more = head.length < String(row.title ?? "").length;
        return `
        <div class="ms-row" data-act="shot-detail" data-shot-id="${esc(row.id || "")}" data-idx="${Number(row.index) || 0}">
          <span class="idx">#${String(row.index).padStart(2, "0")}</span>
          <span class="main main--wrap${more ? " is-more" : ""}"><span class="scene">${esc(row.scene)}</span><span class="first">${esc(head)}</span>
            <span class="sub">「${esc(row.lines || "—")}」${row.action ? " · " + esc(row.action) : ""}${row.sound ? " · ♪" + esc(row.sound) : ""}${row.assets ? " · 【" + esc(row.assets) + "】" : ""}</span>
          </span>
          <span class="meta">${esc(row.shotSize)}${row.cameraMove ? "·" + esc(row.cameraMove) : ""} ${row.duration}s</span>
        </div>`;
      }).join("");
      return `<div class="ms-rows">${rows}</div>`;
    }
    const text = reflowTableLines(payload.previewLines || []);
    if (!text.trim() || text.trim() === "暂无分镜表") return emptyHTML("还没有分镜表 · 点「生成分镜表」");
    return `<div class="ms-md ms-md--table">${renderMarkdown(text)}</div>`;
  },
};
