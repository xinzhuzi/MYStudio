// 12-15-multiseg-pe-in-graph:用真实 TS 实现导出对拍夹具(Python 单测读取)。
// 跑法(在 apps/ 下):./node_modules/.bin/vite-node --config frontend/config/vite.config.ts \
//   backend/comfyui/my_nodes/tests/h3_multiseg_pe_ts_export.ts /tmp/out.json
// 只调前端现有导出函数,不复制任何逻辑:
//   h3-shot-prompt.ts: buildShotH3MultisegPrompt / withMultisegSegmentTexts
//   h3-multiseg-prompt-extender.ts: buildMultisegExpandRawPrompt / formatMultisegMarkerTime /
//                                   resolveMultisegSegmentTexts
import { writeFileSync } from "node:fs";

import {
  buildMultisegExpandRawPrompt,
  formatMultisegMarkerTime,
  resolveMultisegSegmentTexts,
} from "../../../../frontend/lib/comfyui/h3/h3-multiseg-prompt-extender";
import {
  buildShotH3MultisegPrompt,
  withMultisegSegmentTexts,
  type H3MultisegPromptResult,
} from "../../../../frontend/lib/comfyui/h3/h3-shot-prompt";

const LINES = "甲：先走。\n乙：我知道。\n甲：小心脚下。\n乙：多谢。";

function segmentStart(plan: H3MultisegPromptResult, index: number): number {
  return plan.segments.slice(0, index).reduce((sum, segment) => sum + Number(segment.secondsText), 0);
}

/** 合法整镜扩写稿:每段正文原样,第 2 段起换成匹配计划时间的多镜头标记。 */
function validDraft(plan: H3MultisegPromptResult): string {
  const description = plan.segments.map((segment, i) => (i === 0
    ? segment.text
    : `[Shot ${segment.index}] At ${formatMultisegMarkerTime(segmentStart(plan, i))}, ${segment.text.slice("[Shot 1] ".length)}`
  )).join("\n");
  return `integrated_multimodal_description: ${description}\noverall_soundscape: ${plan.soundscape}`;
}

function planned(plan: H3MultisegPromptResult) {
  return {
    segments: plan.segments.map((segment) => ({
      index: segment.index,
      secondsText: segment.secondsText,
      text: segment.text,
    })),
    soundscape: plan.soundscape,
  };
}

function caseOf(name: string, plan: H3MultisegPromptResult, drafts: Array<[string, string]>) {
  return {
    name,
    longPrompt: plan.longPrompt,
    plan: planned(plan),
    markRawPrompt: buildMultisegExpandRawPrompt(plan),
    drafts: drafts.map(([label, draft]) => {
      const resolved = resolveMultisegSegmentTexts(draft, plan);
      return {
        label,
        draft,
        fellBack: resolved.fellBack,
        expectedText: withMultisegSegmentTexts(plan, resolved.texts).longPrompt,
      };
    }),
  };
}

const twoFull = buildShotH3MultisegPrompt({
  videoDesc: "雨夜石桥对峙。", durationTarget: 20, lines: "甲：先走。", policy: "full",
});
const twoDialogue = buildShotH3MultisegPrompt({
  videoDesc: "雨夜石桥对峙。", durationTarget: 20, lines: LINES, policy: "full",
});
const threeAmbient = buildShotH3MultisegPrompt({
  videoDesc: "剑修立于竹林。", durationTarget: 36, policy: "ambient",
});
const single = buildShotH3MultisegPrompt({
  videoDesc: "单人镜头。", durationTarget: 1, policy: "ambient",
});

const validTwo = validDraft(twoFull);
const validThree = validDraft(threeAmbient);
const validDialogue = validDraft(twoDialogue);
const validSingle = validDraft(single);

const cases = [
  caseOf("two_segments_dialogue_and_silent", twoFull, [
    ["valid", validTwo],
    ["empty", ""],
    ["marker_count_mismatch", `integrated_multimodal_description: ${twoFull.segments[0]!.text}\noverall_soundscape: ${twoFull.soundscape}`],
    ["time_mismatch", validTwo.replace(formatMultisegMarkerTime(segmentStart(twoFull, 1)), "00:10.000")],
    // 句中的 ASCII 段标签:TS 的 \d 只认 ASCII,必须回退(标签在正文里,不是在 [Shot 1] 之前)
    ["label_ascii_in_body", validTwo.replace("雨夜石桥对峙。", "雨夜石桥对峙。the shot at 段3:5.000秒 continues")],
    // 全角数字的段标签:TS 句中正则不认(行首那条才认 Unicode),必须放行
    ["label_fullwidth_in_body", validTwo.replace("雨夜石桥对峙。", "雨夜石桥对峙。the shot at 段２:5.000秒 continues")],
    ["empty_segment", "integrated_multimodal_description: [Shot 1] Only the first part. [Shot 2] At 00:10.125,"],
    ["dialogue_changed", validTwo.replace("<d>[Chinese] 先走。</d>", "<d>[Chinese] 走了。</d>")],
    ["missing_shot1", validTwo.replace("integrated_multimodal_description: [Shot 1]", "integrated_multimodal_description:")],
  ]),
  caseOf("three_segments", threeAmbient, [["valid", validThree]]),
  caseOf("dialogue_blocks", twoDialogue, [["valid", validDialogue]]),
  caseOf("no_dialogue", threeAmbient, [["valid", validThree]]),
  caseOf("single_segment", single, [["valid", validSingle]]),
];

const out = process.argv[2];
if (!out) throw new Error("usage: h3_multiseg_pe_ts_export.ts <out.json>");
writeFileSync(out, JSON.stringify({ cases }, null, 2), "utf8");
