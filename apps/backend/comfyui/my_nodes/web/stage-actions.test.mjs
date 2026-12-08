import { describe, expect, it } from "vitest";
import { popoverItemsOf, resolveStageSurfaces, runningSignalOf } from "./stage-actions.mjs";

const detail = { kind: "view-doc", label: "详情" };
const imageActions = [
  { kind: "generate-images", label: "一键生图" },
  { kind: "generate-images-force", label: "重出全部画面", paid: true, more: true },
  { kind: "generate-images-stop", label: "停止生图", stop: true, replaces: "generate-images" },
  { kind: "auto-bind-assets", label: "自动绑定素材", more: true },
  { kind: "chapter-pipeline-start", label: "章流水线", more: true },
  { kind: "daoyan-import", label: "导入导演台视频", more: true },
];
const videoActions = [
  { kind: "generate-videos", label: "生成视频草稿", more: true },
  { kind: "h3-start", label: "出片 · 草稿(480P)", group: "出片", noteKey: "480p" },
  { kind: "h3-start", label: "出片 · 正式(960P)", group: "出片", noteKey: "960p" },
  { kind: "h3-stop", label: "停止出片", stop: true, replaces: "h3-start" },
  { kind: "h3-import-orphans", label: "导入已出的 H3 视频", more: true },
  { kind: "h3-archive-backfill", label: "把媒体库里的 H3 视频挂回分镜", more: true },
  { kind: "open-final-video", label: "预看成片" },
  { kind: "set-h3-audio-ref-drive", label: "出视频时自动带配音", more: true, toggle: "audioRefDrive" },
];
const kinds = (actions) => actions.map((action) => action.kind);

describe("stage surface derivation", () => {
  it.each([true, false, undefined])("sends the opposite audio reference value for %s without mutating state", (audioRefDrive) => {
    const payload = Object.freeze({ key: "remotionProduction", actions: videoActions, audioRefDrive });
    const result = resolveStageSurfaces(payload);
    expect(popoverItemsOf(result, "more").at(-1)).toMatchObject({
      action: { kind: "set-h3-audio-ref-drive" },
      text: "出视频时自动带配音",
      checked: Boolean(audioRefDrive),
      note: audioRefDrive ? "0" : "1",
    });
    expect(payload.audioRefDrive).toBe(audioRefDrive);
  });

  it.each([true, false, undefined])("sends the opposite prompt-extend value for %s through the same generic toggle path", (promptExtend) => {
    // 1207 提示词扩写开关:引擎侧没有按 kind 列的单子,任何带 toggle 的动作都走这一条
    const actions = [...videoActions, { kind: "set-h3-prompt-extend", label: "出视频前扩写提示词", more: true, toggle: "promptExtend", title: "每镜多等一到三分钟" }];
    const payload = Object.freeze({ key: "remotionProduction", actions, promptExtend });
    const result = resolveStageSurfaces(payload);
    expect(popoverItemsOf(result, "more").at(-1)).toMatchObject({
      action: { kind: "set-h3-prompt-extend", title: "每镜多等一到三分钟" },
      text: "出视频前扩写提示词",
      checked: Boolean(promptExtend),
      note: promptExtend ? "0" : "1",
    });
    expect(payload.promptExtend).toBe(promptExtend);
    // 前一个开关不受影响
    expect(popoverItemsOf(result, "more").at(-2)).toMatchObject({ text: "出视频时自动带配音", checked: false, note: "1" });
  });

  it.each([false, true, undefined])("derives storyboard state %s", (running) => {
    const input = { key: "storyboard", own: [detail], actions: imageActions, imageBatchRunning: running };
    const result = resolveStageSurfaces(input);
    expect(runningSignalOf(input)).toBe(running);
    expect(kinds(result.resident)).toEqual(["view-doc", running ? "generate-images-stop" : "generate-images"]);
    expect(kinds(result.more)).toEqual(imageActions.filter((a) => a.more || (running === undefined && a.stop)).map((a) => a.kind));
    expect(kinds(result.context)).toEqual(["view-doc", ...imageActions.filter((a) => running !== false || !a.stop).map((a) => a.kind)]);
  });

  it.each([false, true, undefined])("derives production state %s without losing tier notes", (running) => {
    const input = { key: "remotionProduction", own: [detail], actions: videoActions, h3VideoBatchRunning: running, audioRefDrive: true };
    const result = resolveStageSurfaces(input);
    expect(runningSignalOf(input)).toBe(running);
    expect(kinds(result.resident)).toEqual(["view-doc", running ? "h3-stop" : "h3-start", "open-final-video"]);
    if (!running) {
      expect(result.resident[1]).toMatchObject({ label: "出片", group: "出片", disabled: false, title: "点开选档位" });
      expect(popoverItemsOf(result, "tier").map(({ action, text }) => [action.noteKey, text])).toEqual([
        ["480p", "出片 · 草稿(480P)"], ["960p", "出片 · 正式(960P)"],
      ]);
    }
    expect(kinds(result.more)).toEqual(videoActions.filter((a) => a.more || (running === undefined && a.stop)).map((a) => a.kind));
    expect(kinds(result.context)).toEqual(["view-doc", ...videoActions.filter((a) => running !== false || !a.stop).map((a) => a.kind)]);
    expect(popoverItemsOf(result, "more").at(-1)).toMatchObject({ checked: true, text: "出视频时自动带配音" });
  });

  it("preserves workbench concatenation order", () => {
    const own = [
      { kind: "open-workbench", label: "打开工作台" },
      { kind: "workbench-open-studio", label: "Remotion Studio", more: true }, detail,
    ];
    const action = { kind: "workbench-rebuild-current-episode", label: "重建视频轨道(旧工作台)", more: true };
    const result = resolveStageSurfaces({ key: "workbench", own, actions: [action] });
    expect(kinds(result.resident)).toEqual(["open-workbench", "view-doc"]);
    expect(kinds(result.more)).toEqual(["workbench-open-studio", action.kind]);
    expect(kinds(result.context)).toEqual([...kinds(own), action.kind]);
  });

  it.each(["script", "scriptPlan", "assets", "storyboardTable"])("does not invent more actions for %s", (key) => {
    const actions = [{ kind: "edit-doc", label: "编辑" }];
    const result = resolveStageSurfaces({ key, own: [detail], actions });
    expect(result.resident).toEqual([detail, ...actions]);
    expect(result.context).toEqual([detail, ...actions]);
    expect(result.more).toEqual([]);
    expect(runningSignalOf({ key, imageBatchRunning: true, h3VideoBatchRunning: true })).toBeUndefined();
  });

  it("keeps legacy suffix stops reachable with missing signals", () => {
    const actions = [{ kind: "legacy", label: "原动作" }, { kind: "legacy-stop", label: "停止原动作" }];
    const result = resolveStageSurfaces({ key: "storyboard", actions });
    expect(result.resident).toEqual([actions[0]]);
    expect(result.more).toEqual([actions[1]]);
    expect(result.context).toEqual(actions);
  });

  it("only groups adjacent actions of matching kind and requires all tiers disabled", () => {
    const tiers = videoActions.slice(1, 3).map((action, index) => ({ ...action, disabled: index === 0 }));
    const result = resolveStageSurfaces({ key: "remotionProduction", actions: tiers });
    expect(result.resident).toHaveLength(1);
    expect(result.resident[0].disabled).toBe(false);
    expect(resolveStageSurfaces({ actions: tiers.map((action) => ({ ...action, disabled: true })) }).resident[0].disabled).toBe(true);
    expect(resolveStageSurfaces({ actions: [tiers[0], detail, tiers[1]] }).resident).toHaveLength(3);
    expect(resolveStageSurfaces({ actions: [tiers[0], { ...tiers[1], kind: "different" }] }).resident).toHaveLength(2);
  });

  it("uses exact labels, notes and disabled state without mutating the payload", () => {
    const action = Object.freeze({ kind: "run", label: "按钮", title: "悬停说明", noteKey: "480p", more: true, disabled: true });
    const result = resolveStageSurfaces({ actions: Object.freeze([action]) });
    expect(popoverItemsOf(result, "more")).toEqual([{ action, text: "按钮", disabled: true, note: "480p", checked: undefined }]);
  });
});
