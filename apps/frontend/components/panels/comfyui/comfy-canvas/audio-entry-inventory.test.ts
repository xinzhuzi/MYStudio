// 对照表闭集例(第五期第二段 WP-6;AC-22.3)。
//
// 钉的是:旧「视频工作台」页「章节共享音频」「分镜音频操作」两块的每一个控件(A01–A27、B01–B07),
// 画布节点侧都有一个落了地的标记;反过来画布侧也没有表外的键——两头都闭。
//
// 例里只有一张常量表(ROWS),照抄详设 design.md §3.11 的逐行锚表,每行三个字段:
//   id            编号,同对照表 research/audio-entry-inventory-1207.md §1、§2 的 `#` 列;
//   legacyAnchor  旧页侧锚:源文本子串(有 data-* 的用属性名,没有的用标签那一段的原串);
//   nodeMarkers   节点侧标记:字符串数组,形如 data-audio-act="import-bgm"(A 部分在
//                 stage-ui/chapter-audio.js,B 部分在 stage-ui/detail.js)。
// 四条断言(编号照施工案):
//   ① 行数与编号  表恰 34 行,id 依次 A01…A27、B01…B07,与对照表 §1、§2 逐行对上;
//   ② 旧页侧      每个不同的锚在源文本里恰出现一次;data-bgm- 属性名闭集;
//   ③ 节点侧      每个标记在对应画布件源文本里恰出现一次;三族标记取值闭集;
//   ④ 表自身      标记的属性名只有 act / field / ui 三种;同一个「属性名=取值」不跨两行。
// 另按主会话 1210 裁定(施工案文末「主会话裁定记录」的「WP-4 收尾待办」第 ③ 条),面板件新用的
// data-audio-part 一族也算进枚举:属性族闭集 + 分区取值闭集(最后两例)。
//
// 只读源文本,不起应用、不碰存盘、零网络。vitest 恒自 apps/ 起,路径走 cwd 相对
// (jsdom 环境 import.meta.url 是 http 协议,ComfyCanvasStudio.test.tsx 同款写法)。
// 跑法:cd apps && npx vitest run --config frontend/config/vite.config.ts \
//        frontend/components/panels/comfyui/comfy-canvas/audio-entry-inventory.test.ts
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

type AnchorRow = {
  /** 编号,同对照表 §1、§2 的 `#` 列 */
  id: string;
  /** 旧页侧锚:源文本子串 */
  legacyAnchor: string;
  /** 节点侧标记,形如 data-audio-act="import-bgm" */
  nodeMarkers: string[];
};

// ── 详设 §3.11 逐行锚表(例里只有这一张表;行序、锚、标记都照抄)────────────────────
const ROWS: AnchorRow[] = [
  { id: "A01", legacyAnchor: "{chapterAudioStatus}{chapterManifest ?", nodeMarkers: ['data-audio-ui="status"'] },
  { id: "A02", legacyAnchor: "void importSharedAudio(role);", nodeMarkers: ['data-audio-act="import-bgm"'] },
  // A03 与 A02 共用一个锚(旧页一个 .map 出两枚)
  { id: "A03", legacyAnchor: "void importSharedAudio(role);", nodeMarkers: ['data-audio-act="import-ambience"'] },
  { id: "A04", legacyAnchor: "data-bgm-local-generate", nodeMarkers: ['data-audio-act="toggle-generate"'] },
  { id: "A05", legacyAnchor: "data-bgm-style-input", nodeMarkers: ['data-audio-field="style"'] },
  { id: "A06", legacyAnchor: "data-bgm-lyrics-input", nodeMarkers: ['data-audio-field="lyrics"'] },
  { id: "A07", legacyAnchor: "data-bgm-generate-run", nodeMarkers: ['data-audio-act="run-single"'] },
  { id: "A08", legacyAnchor: "setBgmPanelOpen(false)}>收起", nodeMarkers: ['data-audio-act="collapse"'] },
  { id: "A09", legacyAnchor: "data-bgm-score-run", nodeMarkers: ['data-audio-act="run-score"'] },
  { id: "A10", legacyAnchor: "data-bgm-score-render", nodeMarkers: ['data-audio-act="render-by-score"'] },
  { id: "A11", legacyAnchor: "清空乐谱", nodeMarkers: ['data-audio-act="clear-score"'] },
  { id: "A12", legacyAnchor: "data-bgm-score-abc-input", nodeMarkers: ['data-audio-field="abcText"'] },
  { id: "A13", legacyAnchor: "data-bgm-score-preview", nodeMarkers: ['data-audio-ui="score-preview"'] },
  { id: "A14", legacyAnchor: "data-bgm-batch-count-select", nodeMarkers: ['data-audio-field="count"'] },
  { id: "A15", legacyAnchor: "data-bgm-batch-run", nodeMarkers: ['data-audio-act="run-batch"'] },
  { id: "A16", legacyAnchor: "data-bgm-batch-results", nodeMarkers: ['data-audio-ui="batch-candidates"'] },
  { id: "A17", legacyAnchor: "data-bgm-batch-pick", nodeMarkers: ['data-audio-act="bind-batch"'] },
  { id: "A18", legacyAnchor: "清空抽卡结果", nodeMarkers: ['data-audio-act="discard-batch"'] },
  { id: "A19", legacyAnchor: "data-bgm-cover-asset-select", nodeMarkers: ['data-audio-field="assetId"'] },
  { id: "A20", legacyAnchor: "data-bgm-cover-refresh", nodeMarkers: ['data-audio-act="refresh-assets"'] },
  { id: "A21", legacyAnchor: "data-bgm-cover-style-input", nodeMarkers: ['data-audio-field="coverStyle"'] },
  { id: "A22", legacyAnchor: "data-bgm-cover-lyrics-input", nodeMarkers: ['data-audio-field="coverLyrics"'] },
  { id: "A23", legacyAnchor: "data-bgm-cover-run", nodeMarkers: ['data-audio-act="run-cover"'] },
  {
    id: "A24",
    legacyAnchor: '["源起点(s)", binding.sourceStartUs',
    nodeMarkers: [
      'data-audio-field="sourceStart"',
      'data-audio-field="chapterStart"',
      'data-audio-field="duration"',
      'data-audio-field="volume"',
      'data-audio-field="fadeIn"',
      'data-audio-field="fadeOut"',
      'data-audio-field="envelopeGain"',
    ],
  },
  { id: "A25", legacyAnchor: "checked={binding.ducking.enabled}", nodeMarkers: ['data-audio-field="ducking.enabled"'] },
  {
    id: "A26",
    legacyAnchor: 'aria-label="对白 ducking reduction(dB)"',
    nodeMarkers: [
      'data-audio-field="ducking.reductionDb"',
      'data-audio-field="ducking.attackMs"',
      'data-audio-field="ducking.releaseMs"',
    ],
  },
  { id: "A27", legacyAnchor: "{chapterAudioError ? <p", nodeMarkers: ['data-audio-ui="error"'] },
  {
    id: "B01",
    legacyAnchor: '旁白配音 {voice?.ttsInputFingerprint ? "已绑定" : "缺失"}',
    nodeMarkers: ['data-audio-ui="voice-state"'],
  },
  { id: "B02", legacyAnchor: '音效 {sfx ? "已绑定" : "未添加"}', nodeMarkers: ['data-audio-ui="sfx-state"'] },
  { id: "B03", legacyAnchor: "void importShotSfx(storyboard.id);", nodeMarkers: ['data-audio-act="sfx-import"'] },
  {
    id: "B04",
    legacyAnchor: "openSfxGenerate(storyboard.id,",
    nodeMarkers: ['data-audio-act="sfx-generate"', 'data-audio-act="sfx-cancel"'],
  },
  {
    id: "B05",
    legacyAnchor: "onClick={() => void handleGenerate()}",
    nodeMarkers: [
      'data-audio-act="sfx-run"',
      'data-audio-field="prompt"',
      'data-audio-field="seed"',
      'data-audio-field="seconds"',
    ],
  },
  {
    id: "B06",
    legacyAnchor: 'handleShotQueueAction(job, "retry");',
    nodeMarkers: ['data-audio-act="queue-retry"'],
  },
  {
    id: "B07",
    legacyAnchor: 'handleShotQueueAction(job, "cancel");',
    nodeMarkers: ['data-audio-act="queue-cancel"'],
  },
];

/** 读 apps/ 下的源文本(vitest 恒自 apps/ 起) */
const readSource = (relativePath: string): string =>
  readFileSync(path.resolve(process.cwd(), relativePath), "utf8");

/** 旧页侧两个件:除 B05 在音效对话框里,其余锚都在 WorkbenchTab */
const LEGACY_SOURCES = {
  "WorkbenchTab.tsx": readSource("frontend/components/panels/studio/WorkbenchTab.tsx"),
  "SfxGenerateDialog.tsx": readSource("frontend/components/panels/studio/SfxGenerateDialog.tsx"),
} as const;
const legacyFileOf = (id: string): keyof typeof LEGACY_SOURCES =>
  id === "B05" ? "SfxGenerateDialog.tsx" : "WorkbenchTab.tsx";

/** 节点侧两个件:A 部分是「章节音频」面板,B 部分是单镜详情音频区 */
const NODE_SOURCES = {
  A: readSource("backend/comfyui/my_nodes/web/stage-ui/chapter-audio.js"),
  B: readSource("backend/comfyui/my_nodes/web/stage-ui/detail.js"),
} as const;
type Part = keyof typeof NODE_SOURCES;
const partOf = (id: string): Part => (id.startsWith("A") ? "A" : "B");

/** 旧页 data-bgm- 属性里不对应控件行、不进表的十六个(容器、进度、提示、候选行自身的标记;详设 §3.11) */
const NON_CONTROL_BGM_ATTRS: readonly string[] = [
  "data-bgm-generate-panel",
  "data-bgm-generate-progress",
  "data-bgm-score-row",
  "data-bgm-score-progress",
  "data-bgm-score-editor",
  "data-bgm-score-error",
  "data-bgm-batch-progress",
  "data-bgm-batch-summary",
  "data-bgm-batch-candidate",
  "data-bgm-batch-candidate-seed",
  "data-bgm-batch-candidate-name",
  "data-bgm-cover-panel",
  "data-bgm-cover-hint",
  "data-bgm-cover-progress",
  "data-bgm-cover-result",
  "data-bgm-cover-error",
];

/** 对照表任务档只留本机、不入库:缺件的那台机器上「与对照表逐行对上」那一例跳过。
 *  任务档归档后搬进 archive/<年-月>/,在办位与归档位都找(1215 归档时点名的引用随迁) */
const INVENTORY_DOC_CANDIDATES = [
  "../.trellis/tasks/12-04-stage-canvas-phase5b-audio-entry/research/audio-entry-inventory-1207.md",
  "../.trellis/tasks/archive/2026-12/12-04-stage-canvas-phase5b-audio-entry/research/audio-entry-inventory-1207.md",
].map((relativePath) => path.resolve(process.cwd(), relativePath));
const INVENTORY_DOC =
  INVENTORY_DOC_CANDIDATES.find((file) => existsSync(file)) ?? INVENTORY_DOC_CANDIDATES[0];

const FAMILY_NAMES = ["act", "field", "ui"] as const;
type Family = (typeof FAMILY_NAMES)[number];

/** 源文本里写成 data-audio-<族>="<值>" 的标记,原样收(动态写法带出的值照样进闭集比对) */
const NODE_MARKER_RE = /\bdata-audio-(act|field|ui)="([^"]*)"/g;
const nodeMarkersIn = (source: string): string[] =>
  [...source.matchAll(NODE_MARKER_RE)].map((match) => `data-audio-${match[1]}="${match[2]}"`);

const familyOf = (marker: string): Family | undefined =>
  FAMILY_NAMES.find((family) => marker.startsWith(`data-audio-${family}="`));

function countByFamily(markers: string[]): Record<Family, number> {
  const counts: Record<Family, number> = { act: 0, field: 0, ui: 0 };
  for (const marker of markers) {
    const family = familyOf(marker);
    if (family) counts[family] += 1;
  }
  return counts;
}

/** 子串出现次数(锚与标记里有括号、引号、点、花括号,不走正则;恰一次即 indexOf 等于 lastIndexOf) */
function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) count += 1;
  return count;
}

/** 对照表某一节第一张表首列里的编号(节标题形如「## 1. 旧页…」,行首形如「| A01 |」;表后的补记段落、第二张表不算行) */
function inventoryIdsOf(doc: string, section: number): string[] {
  const ids: string[] = [];
  let inside = false;
  let tableEnded = false;
  for (const line of doc.split("\n")) {
    const heading = /^## (\d+)\. /.exec(line);
    if (heading) {
      inside = Number(heading[1]) === section;
      tableEnded = false;
      continue;
    }
    if (!inside || tableEnded) continue;
    if (ids.length > 0 && !line.startsWith("|")) {
      tableEnded = true;
      continue;
    }
    const firstCell = /^\| ([AB]\d{2}) \|/.exec(line);
    if (firstCell) ids.push(firstCell[1]);
  }
  return ids;
}

const pad2 = (value: number): string => String(value).padStart(2, "0");
const EXPECTED_IDS = [
  ...Array.from({ length: 27 }, (_, index) => `A${pad2(index + 1)}`),
  ...Array.from({ length: 7 }, (_, index) => `B${pad2(index + 1)}`),
];

describe("对照表闭集例(WP-6;AC-22.3):旧页音频两块的每个控件在画布节点侧都有落了地的标记,两头都闭", () => {
  it("① 行数与编号:表恰 34 行,id 依次是 A01…A27、B01…B07", () => {
    expect(ROWS).toHaveLength(34);
    expect(ROWS.map((row) => row.id)).toEqual(EXPECTED_IDS);
  });

  it.skipIf(!existsSync(INVENTORY_DOC))(
    "① 与对照表逐行对上:§1 的 # 列就是表的 A 部分,§2 的 # 列就是表的 B 部分",
    () => {
      const doc = readFileSync(INVENTORY_DOC, "utf8");
      const idsOf = (part: Part): string[] => ROWS.filter((row) => partOf(row.id) === part).map((row) => row.id);
      expect(inventoryIdsOf(doc, 1)).toEqual(idsOf("A"));
      expect(inventoryIdsOf(doc, 2)).toEqual(idsOf("B"));
    },
  );

  it("② 旧页侧:每个不同的锚在其源文本里恰出现一次(子串计数;A02、A03 共用一个锚,数一次;除 B05 外都在 WorkbenchTab.tsx)", () => {
    const counts = new Map<string, { file: keyof typeof LEGACY_SOURCES; anchor: string; count: number }>();
    for (const row of ROWS) {
      const file = legacyFileOf(row.id);
      const key = `${file}\u0000${row.legacyAnchor}`;
      if (!counts.has(key)) {
        counts.set(key, { file, anchor: row.legacyAnchor, count: countOccurrences(LEGACY_SOURCES[file], row.legacyAnchor) });
      }
    }
    const offending = [...counts.values()].filter((entry) => entry.count !== 1);
    expect(offending, "出现次数不是 1 的锚(0=旧页没了或改了名;大于 1=锚不唯一)").toEqual([]);
  });

  it("② 旧页侧闭集:WorkbenchTab.tsx 里 data-bgm- 属性名全集(33 个)减十六个非控件属性 = 表里 A 部分的 data-bgm- 锚(17 个)——旧页加了键而表没跟=红", () => {
    const all = new Set(LEGACY_SOURCES["WorkbenchTab.tsx"].match(/data-bgm-[a-z0-9-]+/g) ?? []);
    const controlAttrs = [...all].filter((name) => !NON_CONTROL_BGM_ATTRS.includes(name)).sort();
    const tableAttrs = [
      ...new Set(
        ROWS.filter((row) => partOf(row.id) === "A")
          .map((row) => row.legacyAnchor)
          .filter((anchor) => anchor.startsWith("data-bgm-")),
      ),
    ].sort();
    expect(controlAttrs, "旧页的控件属性里不在表里的 / 表里有而旧页没有的").toEqual(tableAttrs);
    expect(NON_CONTROL_BGM_ATTRS).toHaveLength(16);
    expect(controlAttrs).toHaveLength(17);
    expect(all.size).toBe(33);
  });

  it("③ 节点侧:每个标记在对应画布件源文本里恰出现一次(A 部分 chapter-audio.js、B 部分 detail.js;按卡、按候选出的键在源文本里也只写一次)", () => {
    const offending = ROWS.flatMap((row) =>
      row.nodeMarkers
        .map((marker) => ({ id: row.id, marker, count: countOccurrences(NODE_SOURCES[partOf(row.id)], marker) }))
        .filter((entry) => entry.count !== 1),
    );
    expect(offending, "在对应画布件里出现次数不是 1 的标记(0=画布少做了键或改了名;大于 1=源文本里写重了)").toEqual([]);
  });

  it("③ 节点侧闭集:两件源文本里 data-audio-act / data-audio-field / data-audio-ui 三个属性的取值全集(去重)= 表里节点侧标记(A 部分 35 个、B 部分 11 个)——画布多做一个键=红", () => {
    const expectedCounts: Record<Part, Record<Family, number>> = {
      A: { act: 13, field: 18, ui: 4 },
      B: { act: 6, field: 3, ui: 2 },
    };
    for (const part of ["A", "B"] as const) {
      const inTable = ROWS.filter((row) => partOf(row.id) === part).flatMap((row) => row.nodeMarkers);
      expect(
        [...new Set(nodeMarkersIn(NODE_SOURCES[part]))].sort(),
        `${part} 部分:源文本里的标记对表(多出来的=画布多做了键)`,
      ).toEqual([...new Set(inTable)].sort());
      expect(countByFamily(inTable), `${part} 部分的表按族计数`).toEqual(expectedCounts[part]);
    }
  });

  it("④ 表自身:节点侧标记的属性名只有 act / field / ui 三种;同一个「属性名=取值」不跨两行出现", () => {
    const malformed = ROWS.flatMap((row) =>
      row.nodeMarkers
        .filter((marker) => !/^data-audio-(act|field|ui)="[^"]+"$/.test(marker))
        .map((marker) => `${row.id} ${marker}`),
    );
    expect(malformed, "不写成 data-audio-<act|field|ui>=\"<非空值>\" 的标记").toEqual([]);

    const firstRowOf = new Map<string, string>();
    const crossRow = ROWS.flatMap((row) =>
      row.nodeMarkers.flatMap((marker) => {
        const firstRow = firstRowOf.get(marker);
        if (!firstRow) {
          firstRowOf.set(marker, row.id);
          return [];
        }
        return [`${marker}:${firstRow} 与 ${row.id}`];
      }),
    );
    expect(crossRow, "同一个标记出现在两行里").toEqual([]);
  });

  it("节点侧属性族闭集(主会话 1210 裁定):面板件 chapter-audio.js 里 data-audio-* 的属性名恰是 act / field / part / ui 四族,详情件 detail.js 恰是 act / field / ui 三族——多出一族=红", () => {
    const familiesIn = (source: string): string[] => [
      ...new Set([...source.matchAll(/\bdata-audio-([a-z]+)/g)].map((match) => match[1])),
    ].sort();
    expect(familiesIn(NODE_SOURCES.A)).toEqual(["act", "field", "part", "ui"]);
    expect(familiesIn(NODE_SOURCES.B)).toEqual(["act", "field", "ui"]);
  });

  it("节点侧 data-audio-part 取值闭集(主会话 1210 裁定):面板件的分区标记恰是七个固定分区加绑定卡一个动态分区;详情件不用这一族", () => {
    const raw = [...NODE_SOURCES.A.matchAll(/\bdata-audio-part="([^"]*)"/g)].map((match) => match[1]);
    expect([...new Set(raw.filter((value) => !value.includes("${")))].sort()).toEqual([
      "error",
      "gen-batch",
      "gen-cover",
      "gen-score",
      "gen-single",
      "imports",
      "status",
    ]);
    const dynamic = [...new Set(raw.filter((value) => value.includes("${")))];
    expect(dynamic, "绑定卡的分区标记(动态写法只此一种)").toHaveLength(1);
    expect(dynamic[0]?.startsWith("card:")).toBe(true);
    expect(NODE_SOURCES.B.includes("data-audio-part="), "单镜详情音频区不用分区标记").toBe(false);
  });
});
