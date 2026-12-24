import { describe, expect, it } from "vitest";
import type { ContinuityAssetVersion, StoryboardItem } from "@/types/studio";
import {
  approvedVisualReview,
  auditVisualContinuity,
  createHumanContinuityAssetApproval,
  createHumanVisualReview,
  normalizeContinuityAssetVersion,
  storyboardContinuityStateIssues,
  storyboardShotSemanticsFingerprint,
  visualContinuityFingerprint,
  visualReviewInputFingerprint,
} from "./visual-continuity";
import {
  storyboardSourceFingerprint,
  storyboardSourceFingerprintDrifted,
  storyboardTextLayerFingerprint,
} from "@/stores/studio/studio-store-continuity-helpers";
import {
  STORYBOARD_REUSE_PICTURE_REVIEW_REASON,
  reuseStoryboardPicture,
  stashSupersededContinuity,
  storyboardOffersPictureReuse,
} from "./storyboard-continuity-rebake";

const SAVE_REASON = "分镜表已修改，需重新生成并审核";

/** 结构完整的连续性资产版本(角色三视图 + 身份锚,场景带视点),口径同 visual-continuity.test 的夹具。 */
function assetVersions(): ContinuityAssetVersion[] {
  const build = (assetKind: ContinuityAssetVersion["assetKind"], assetId: string): ContinuityAssetVersion => {
    const character = assetKind === "character";
    const referenceImagePaths = character
      ? [`/${assetId}-front.png`, `/${assetId}-three-quarter.png`, `/${assetId}-side.png`]
      : [`/${assetId}.png`];
    const reviewEvidencePaths = referenceImagePaths.map((_path, index) => `/reviews/${assetId}-${index + 1}_thumb.png`);
    const version = normalizeContinuityAssetVersion({
      assetId,
      versionId: `${assetId}:v1`,
      assetKind,
      label: "v1",
      referenceImagePaths,
      reviewEvidencePaths,
      reviewEvidenceSha256: reviewEvidencePaths.map(() => "a".repeat(64)),
      reviewEvidenceVerifiedAt: 1,
      referenceViewTypes: character ? ["front", "three-quarter", "side"] : undefined,
      identityAnchors: character ? { faceShape: "清瘦长脸", uniqueMarks: ["银白长发"], hairStyle: "半束高髻" } : undefined,
      negativePrompt: character ? { avoid: ["黑发"] } : undefined,
      wardrobeVersion: character ? "grey-town" : undefined,
      sceneViewpointId: character ? undefined : "street:wide",
      spatialLayout: character ? undefined : "街巷与院墙位置固定",
      lightingDesign: character ? undefined : "冷青晨雾",
      colorPalette: character ? undefined : "墨青灰蓝",
      structurallyComplete: true,
      contentFingerprint: "",
      approved: true,
      source: "test-bible",
    });
    return createHumanContinuityAssetApproval(version, {
      status: "approved",
      evidencePaths: version.reviewEvidencePaths!,
      reviewedAt: 10,
    });
  };
  return [build("character", "character:zhaosi"), build("scene", "scene:street")];
}

const visible = (position: string) => ({
  name: "赵四",
  position,
  orientation: "正面",
  actionIn: "入画",
  actionOut: "出画",
});

/** 一镜已出图、连续性三层齐全、视觉审核已批准的盘上镜。第 1 镜是组首镜(无前序镜)。 */
function layeredShot(index = 2, position = "左上格"): StoryboardItem {
  const versions = assetVersions();
  const item: StoryboardItem = {
    id: `sb-chapter-001-${String(index).padStart(3, "0")}`,
    episodeId: "chapter-001",
    index,
    trackKey: "street",
    trackId: "",
    duration: 8,
    prompt: "街面中景：赵四持鞭而立",
    videoDesc: "街面",
    assetIds: ["character:zhaosi", "scene:street"],
    mediaRef: { kind: "image", path: `/frames/sb-${index}.png` },
    state: "ready",
    outputVersion: 7,
    shotSemantics: {
      sceneViewpointId: "street:wide",
      personFree: false,
      visibleCharacters: [visible(position)],
      visibleProps: [],
      actionIn: "赵四入画",
      actionOut: "赵四出画",
    },
    orderedReferenceManifest: [
      { order: 1, assetId: "scene:street", assetName: "街巷", assetKind: "scene", versionId: "scene:street:v1", imagePath: "/scene:street.png", referenceRole: "scene-viewpoint", sceneViewpointId: "street:wide" },
      { order: 2, assetId: "character:zhaosi", assetName: "赵四", assetKind: "character", versionId: "character:zhaosi:v1", imagePath: "/character:zhaosi.png", referenceRole: "canonical" },
    ],
    continuityState: {
      groupId: "chapter-001:scene:scene:street",
      previousStoryboardId: index > 1 ? `sb-chapter-001-${String(index - 1).padStart(3, "0")}` : undefined,
      sceneVersionId: "scene:street:v1",
      sceneViewpointId: "street:wide",
      lighting: "冷青晨雾",
      palette: "墨青灰蓝",
      actionIn: "赵四入画",
      actionOut: "赵四出画",
      characters: [{ characterId: "character:zhaosi", versionId: "character:zhaosi:v1", position, orientation: "正面", actionIn: "入画", actionOut: "出画" }],
      sourceSemanticsFingerprint: "",
      inputFingerprint: "",
    },
  };
  item.orderedReferenceManifest = item.orderedReferenceManifest?.map((reference) => {
    const version = versions.find((entry) => entry.assetId === reference.assetId && entry.versionId === reference.versionId);
    return { ...reference, contentFingerprint: version?.contentFingerprint, approvalFingerprint: version?.approvalFingerprint, approved: version?.approved };
  });
  item.continuityState!.sourceSemanticsFingerprint = storyboardShotSemanticsFingerprint(item.shotSemantics);
  item.continuityState!.inputFingerprint = visualContinuityFingerprint(item);
  item.visualReview = approvedVisualReview({
    reviewedAt: 1,
    evidencePaths: [`/frames/sb-${index}.png`],
    characterChecks: [{ characterId: "character:zhaosi", passed: true }],
    sceneChecks: [{ sceneVersionId: "scene:street:v1", passed: true }],
    propChecks: [],
    transitionChecks: index > 1 ? [{ previousStoryboardId: `sb-chapter-001-${String(index - 1).padStart(3, "0")}`, passed: true }] : [],
    textWatermarkCheck: { passed: true },
    inputFingerprint: visualReviewInputFingerprint(item),
  });
  item.imageReview = { status: "approved", reviewedAt: 1, reasons: [], singleAppearancePassed: true, contentSha256: "b".repeat(64) };
  return { ...item, sourceFingerprint: storyboardSourceFingerprint(item) };
}

/** 分镜表保存之后的盘上镜:文字改了、两层被清、标过期、留了底。 */
function savedShot(edit: Partial<StoryboardItem> = {}): StoryboardItem {
  const before = layeredShot();
  const patched: StoryboardItem = {
    ...before,
    ...edit,
    continuityState: undefined,
    orderedReferenceManifest: undefined,
  };
  return {
    ...patched,
    supersededContinuity: stashSupersededContinuity(before, patched, SAVE_REASON),
    stale: true,
    staleReason: SAVE_REASON,
    staleSince: 5,
    visualReview: { ...before.visualReview!, status: "pending", reasons: ["分镜画面或连续性输入已变化，必须重新审核"] },
    sourceFingerprint: storyboardSourceFingerprint({ ...patched, supersededContinuity: undefined }),
  };
}

const reapprove = (item: StoryboardItem) => createHumanVisualReview(item, {
  status: "approved",
  reasons: [],
  evidencePaths: [item.mediaRef!.path],
  characterChecks: item.continuityState!.characters.map((character) => ({ characterId: character.characterId, passed: true })),
  sceneChecks: [{ sceneVersionId: item.continuityState!.sceneVersionId, passed: true }],
  propChecks: [],
  transitionChecks: item.continuityState!.previousStoryboardId
    ? [{ previousStoryboardId: item.continuityState!.previousStoryboardId, passed: true }]
    : [],
  textWatermarkCheck: { passed: true },
}, assetVersions());

describe("stashSupersededContinuity（分镜表保存清两层时留底）", () => {
  it("有产出的镜:留底带被清的状态、清单、分镜图路径、产出代数、原因与时间", () => {
    const before = layeredShot();
    const patched: StoryboardItem = { ...before, continuityState: undefined, orderedReferenceManifest: undefined };
    const stash = stashSupersededContinuity(before, patched, SAVE_REASON);
    expect(stash).toMatchObject({
      continuityState: before.continuityState,
      orderedReferenceManifest: before.orderedReferenceManifest,
      imagePath: "/frames/sb-2.png",
      outputVersion: 7,
      reason: SAVE_REASON,
    });
    expect(typeof stash?.at).toBe("number");
  });

  it("留底同时记下改动前分镜文字说的谁在场、是否空镜、在哪、带什么道具(取改动前那一份,不是改后的)", () => {
    const semantics = layeredShot().shotSemantics!;
    const before = layeredShot();
    before.shotSemantics = { ...semantics, visibleCharacters: [visible("左上格"), { ...visible("右上格"), name: "小杂役" }], visibleProps: [{ name: "青盐鞭", position: "右手", state: "持握" }] };
    const patched: StoryboardItem = {
      ...before,
      shotSemantics: { ...before.shotSemantics!, visibleCharacters: [visible("左中")] }, // 改后少了人、改了站位
      continuityState: undefined,
      orderedReferenceManifest: undefined,
    };
    expect(stashSupersededContinuity(before, patched, SAVE_REASON)?.roster).toEqual({
      visibleCharacterNames: ["赵四", "小杂役"],
      personFree: false,
      sceneViewpointId: "street:wide",
      visiblePropNames: ["青盐鞭"],
    });
  });

  it("没有产出的镜不留;有产出但没有分镜图(只有配音或工作流编号)不留;上一层早已清掉的镜保留最早那份留底,不被 undefined 覆盖", () => {
    const bare = layeredShot();
    const noLayer: StoryboardItem = { ...bare, continuityState: undefined };
    const { mediaRef: _media, ...rest } = bare;
    // 没产出但带着连续性层(没出图的镜):不留底
    const withoutOutput: StoryboardItem = { ...rest };
    expect(withoutOutput.continuityState).toBeDefined();
    expect(stashSupersededContinuity(withoutOutput, withoutOutput, SAVE_REASON)).toBeUndefined();
    // 改前有图有层,但改后这镜没有产出字段:不留(反正要重新出图)
    const nextWithoutOutput = { mediaRef: undefined, audioRef: undefined, imageWorkflowId: undefined, imageWorkflowNodeId: undefined };
    expect(stashSupersededContinuity(bare, nextWithoutOutput, SAVE_REASON)).toBeUndefined();
    // 有产出(配音)、带着连续性层,但没有分镜图:底档永远用不上,不留
    const audioOnly: StoryboardItem = { ...rest, audioRef: { kind: "audio", path: "/audio/sb-2.wav" } };
    expect(stashSupersededContinuity(audioOnly, audioOnly, SAVE_REASON)).toBeUndefined();
    // 改动前没有逐镜语义(沿用时没得比对):不留
    const noSemantics: StoryboardItem = { ...bare, shotSemantics: undefined };
    const clearedNoSemantics: StoryboardItem = { ...noSemantics, continuityState: undefined };
    expect(stashSupersededContinuity(noSemantics, clearedNoSemantics, SAVE_REASON)).toBeUndefined();
    const earliest = stashSupersededContinuity(bare, noLayer, SAVE_REASON);
    const editedAgain: StoryboardItem = { ...bare, prompt: "再改一次" };
    const alreadyStashed: StoryboardItem = { ...bare, continuityState: undefined, supersededContinuity: earliest };
    expect(stashSupersededContinuity(alreadyStashed, editedAgain, "第二次的原因")).toBe(earliest);
  });
});

describe("storyboardOffersPictureReuse（面板何时给「沿用现有画面」）", () => {
  it("过期就给;不过期但连续性层没了、底档还在也给;其余不给", () => {
    const saved = savedShot();
    const cleared: StoryboardItem = { ...saved, stale: false, staleReason: undefined, staleSince: undefined };
    expect(storyboardOffersPictureReuse(saved)).toBe(true);
    expect(storyboardOffersPictureReuse(cleared)).toBe(true);
    expect(storyboardOffersPictureReuse(layeredShot())).toBe(false);
    expect(storyboardOffersPictureReuse({ ...layeredShot(), supersededContinuity: saved.supersededContinuity })).toBe(false);
  });
});

describe("reuseStoryboardPicture（人点「沿用现有画面」）", () => {
  it("按当前语义重烘:站位取新值、组与前序镜与场景不变、指纹一致、来源指纹不漂移、清过期、审核回待审、图片人审不动", () => {
    const saved = savedShot({ shotSemantics: { ...layeredShot().shotSemantics!, visibleCharacters: [visible("左后")] } });
    expect(storyboardContinuityStateIssues(saved)).toMatchObject([{ code: "continuity.missing" }]);
    const next = reuseStoryboardPicture(saved);
    expect(next.stale).toBe(false);
    expect(next.staleReason).toBeUndefined();
    expect(next.staleSince).toBeUndefined();
    expect(next.supersededContinuity).toBeUndefined();
    expect(next.continuityState?.characters).toEqual([
      { characterId: "character:zhaosi", versionId: "character:zhaosi:v1", position: "左后", orientation: "正面", actionIn: "入画", actionOut: "出画" },
    ]);
    expect(next.continuityState?.groupId).toBe("chapter-001:scene:scene:street");
    expect(next.continuityState?.previousStoryboardId).toBe("sb-chapter-001-001");
    expect(next.continuityState?.sceneVersionId).toBe("scene:street:v1");
    expect(next.continuityState?.sourceSemanticsFingerprint).toBe(storyboardShotSemanticsFingerprint(next.shotSemantics));
    expect(next.continuityState?.inputFingerprint).toBe(visualContinuityFingerprint(next));
    expect(next.orderedReferenceManifest).toEqual(layeredShot().orderedReferenceManifest);
    expect(storyboardContinuityStateIssues(next)).toEqual([]);
    expect(storyboardSourceFingerprintDrifted(next)).toBe(false);
    expect(next.sourceFingerprint).toBe(storyboardSourceFingerprint(next));
    expect(next.visualReview).toMatchObject({ status: "pending", reasons: [STORYBOARD_REUSE_PICTURE_REVIEW_REASON] });
    expect(next.imageReview).toEqual(saved.imageReview);
    expect(next.outputVersion).toBe(7);
    expect(saved.stale).toBe(true); // 纯函数:入参不动
  });

  it("沿用之后必须重新人工批准才过审:待审时报 review.missing,人工批准后整章审计 0 项", () => {
    const next = reuseStoryboardPicture(savedShot({ shotSemantics: { ...layeredShot().shotSemantics!, visibleCharacters: [visible("左后")] } }));
    // 前一镜的站位也在词表里,轴线机检才有判据(否则报的是待确认,不是本用例要验的待审)
    expect(auditVisualContinuity([layeredShot(1, "左后"), next], assetVersions()).issues).toMatchObject([{ code: "review.missing" }]);
    const approved = { ...next, visualReview: reapprove(next) };
    expect(auditVisualContinuity([layeredShot(1, "左后"), approved], assetVersions())).toMatchObject({ ok: true, issues: [], approved: 2 });
  });

  it("只改提示词(禁指代词修复):角色状态不变,输入指纹按新提示词重烘", () => {
    const next = reuseStoryboardPicture(savedShot({ prompt: "街面中景：赵四持鞭而立，随后迈步朝街尾走去" }));
    expect(next.continuityState?.characters[0]?.position).toBe("左上格");
    expect(next.continuityState?.inputFingerprint).toBe(visualContinuityFingerprint(next));
    expect(storyboardContinuityStateIssues(next)).toEqual([]);
  });

  it("拒绝:未过期 / 没有留底 / 画面换过 / 缺逐镜语义 / 底档缺引用清单,入参不动", () => {
    const positionEdit = { shotSemantics: { ...layeredShot().shotSemantics!, visibleCharacters: [visible("左后")] } };
    const fresh = layeredShot();
    expect(() => reuseStoryboardPicture(fresh)).toThrow("未过期");
    const { supersededContinuity: _dropped, ...withoutStash } = savedShot(positionEdit);
    expect(() => reuseStoryboardPicture(withoutStash as StoryboardItem)).toThrow("只能重新出图");
    expect(() => reuseStoryboardPicture({ ...savedShot(positionEdit), mediaRef: { kind: "image", path: "/frames/sb-2-new.png" } })).toThrow("画面已经换过");
    const { shotSemantics: _semantics, ...withoutSemantics } = savedShot();
    expect(() => reuseStoryboardPicture(withoutSemantics as StoryboardItem)).toThrow("缺少当前逐镜语义");
    const saved = savedShot(positionEdit);
    const { orderedReferenceManifest: _manifest, ...layerOnly } = saved.supersededContinuity!;
    expect(() => reuseStoryboardPicture({ ...saved, supersededContinuity: layerOnly })).toThrow("底档缺引用清单");
    const snapshot = structuredClone(saved);
    expect(() => reuseStoryboardPicture({ ...saved, mediaRef: { kind: "image", path: "/frames/other.png" } })).toThrow();
    expect(saved).toEqual(snapshot);
  });

  it("拒绝:出镜阵容变了——多了一个人、换了一个人、改成空镜、空镜变成有人", () => {
    const semantics = layeredShot().shotSemantics!;
    const two = { ...semantics, visibleCharacters: [visible("左后"), { ...visible("右下"), name: "王五" }] };
    // 底档只有赵四、当前多了王五:画面里多不出一个人
    expect(() => reuseStoryboardPicture(savedShot({ shotSemantics: two }))).toThrow("出镜阵容变了");
    // 赵四换成了王五
    expect(() => reuseStoryboardPicture(savedShot({ shotSemantics: { ...semantics, visibleCharacters: [{ ...visible("中中"), name: "王五" }] } }))).toThrow("出镜阵容变了");
    // 改成空镜
    expect(() => reuseStoryboardPicture(savedShot({ shotSemantics: { ...semantics, personFree: true, visibleCharacters: [] } }))).toThrow("出镜阵容变了");
    // 底档是空镜、当前有人
    const empty: StoryboardItem = {
      ...layeredShot(),
      shotSemantics: { ...semantics, personFree: true, visibleCharacters: [] },
      continuityState: { ...layeredShot().continuityState!, characters: [] },
    };
    const cleared: StoryboardItem = { ...empty, continuityState: undefined, orderedReferenceManifest: undefined };
    const stashed: StoryboardItem = { ...cleared, supersededContinuity: stashSupersededContinuity(empty, cleared, SAVE_REASON), stale: true };
    const nowHasPeople: StoryboardItem = { ...stashed, shotSemantics: { ...semantics, visibleCharacters: [visible("左后")] } };
    const snapshot = structuredClone(nowHasPeople);
    expect(() => reuseStoryboardPicture(nowHasPeople)).toThrow("出镜阵容变了");
    expect(nowHasPeople).toEqual(snapshot);
    // 名单都是空的,只是「空镜」标记翻了:一样拒
    expect(() => reuseStoryboardPicture({ ...stashed, shotSemantics: { ...semantics, personFree: false, visibleCharacters: [] } })).toThrow("出镜阵容变了");
  });

  it("拒绝:场景或视角变了;道具多了一件或少了一件(名字换算成同一件的不算)", () => {
    const semantics = layeredShot().shotSemantics!;
    const whip = { name: "青盐鞭", position: "右手", state: "持握" };
    expect(() => reuseStoryboardPicture(savedShot({ shotSemantics: { ...semantics, sceneViewpointId: "street:night" } }))).toThrow("场景或视角变了");
    expect(() => reuseStoryboardPicture(savedShot({ shotSemantics: { ...semantics, visibleProps: [whip] } }))).toThrow("道具变了");
    const withProp = layeredShot();
    withProp.shotSemantics = { ...semantics, visibleProps: [whip] };
    const cleared: StoryboardItem = { ...withProp, continuityState: undefined, orderedReferenceManifest: undefined };
    const stashed: StoryboardItem = { ...cleared, supersededContinuity: stashSupersededContinuity(withProp, cleared, SAVE_REASON), stale: true };
    expect(() => reuseStoryboardPicture({ ...stashed, shotSemantics: { ...semantics, visibleProps: [] } })).toThrow("道具变了");
    // 道具还在,只是换了位置和状态:由人看图判断,不拒
    expect(reuseStoryboardPicture({ ...stashed, shotSemantics: { ...semantics, visibleProps: [{ ...whip, position: "左手", state: "收起" }] } }).continuityState).toBeDefined();
  });

  it("视频镜:分镜图取关键帧首图;首图换过了就拒", () => {
    const frame = { frameId: "sb-2-f1", mediaRef: { kind: "image" as const, path: "/frames/sb-2.png" }, inUs: 0 };
    const videoShot: StoryboardItem = { ...savedShot(), mediaRef: { kind: "video", path: "/videos/sb-2.mp4" }, keyframes: [frame] };
    expect(reuseStoryboardPicture(videoShot).continuityState).toBeDefined();
    const replaced: StoryboardItem = { ...videoShot, keyframes: [{ ...frame, mediaRef: { kind: "image", path: "/frames/sb-2-v2.png" } }] };
    expect(() => reuseStoryboardPicture(replaced)).toThrow("画面已经换过");
  });

  it("不过期但连续性层没了(换音频、提升视频这类回写会清掉过期):照样能沿用", () => {
    const cleared = { ...savedShot(), stale: false, staleReason: undefined, staleSince: undefined };
    const next = reuseStoryboardPicture(cleared);
    expect(next.stale).toBe(false);
    expect(storyboardContinuityStateIssues(next)).toEqual([]);
    expect(next.supersededContinuity).toBeUndefined();
  });

  it("底档里按改动前文字记的可选记载(世界位置锚、台词编号、台词全文)不带回;与文字无关的帧参考记载保留", () => {
    const stash = savedShot().supersededContinuity!;
    const withExtras: StoryboardItem = {
      ...savedShot(),
      supersededContinuity: {
        ...stash,
        continuityState: {
          ...stash.continuityState,
          worldAnchor: [{ characterId: "character:zhaosi", landmark: "街口", relation: "立于街口北侧" }],
          dialogueCueId: "S02-D1a",
          dialogueText: "改动前的旧台词",
          frameReferencePresence: { first: "present", last: "missing" },
        },
      },
    };
    const state = reuseStoryboardPicture(withExtras).continuityState!;
    expect(state.worldAnchor).toBeUndefined();
    expect(state.dialogueCueId).toBeUndefined();
    expect(state.dialogueText).toBeUndefined();
    expect(state.frameReferencePresence).toEqual({ first: "present", last: "missing" });
  });

  it("留底不进任何指纹:带不带留底,来源指纹、文本层指纹、连续性指纹、审核输入指纹逐字相同", () => {
    const saved = savedShot();
    const { supersededContinuity: _dropped, ...bare } = saved;
    const fingerprints = (item: StoryboardItem) => [
      storyboardSourceFingerprint(item),
      storyboardTextLayerFingerprint(item),
      visualContinuityFingerprint(item),
      visualReviewInputFingerprint(item),
    ];
    expect(fingerprints(saved)).toEqual(fingerprints(bare as StoryboardItem));
  });

  it("底档里两个角色、当前出镜同名的两个人:一对一各对各的,不都挤到第一条", () => {
    const stash = savedShot().supersededContinuity!;
    const character = (characterId: string) => ({ characterId, versionId: `${characterId}:v1`, position: "左上格", orientation: "正面", actionIn: "入画", actionOut: "出画" });
    const twin: StoryboardItem = {
      ...savedShot(),
      supersededContinuity: {
        ...stash,
        continuityState: { ...stash.continuityState, characters: [character("character:zhaosi"), character("character:zhaosi-twin")] },
        orderedReferenceManifest: [
          ...stash.orderedReferenceManifest!,
          { order: 3, assetId: "character:zhaosi-twin", assetName: "赵四", assetKind: "character", versionId: "character:zhaosi-twin:v1", referenceRole: "canonical" },
        ],
        roster: { ...stash.roster, visibleCharacterNames: ["赵四", "赵四"] },
      },
    };
    const next = reuseStoryboardPicture({
      ...twin,
      shotSemantics: { ...layeredShot().shotSemantics!, visibleCharacters: [visible("左"), visible("右")] },
    });
    expect(next.continuityState?.characters.map((entry) => entry.position)).toEqual(["左", "右"]);
    // 同样是两个人,其中一个换了人:名单一对一配对,配不上就拒(不许两个人都算到「赵四」头上)
    expect(() => reuseStoryboardPicture({
      ...twin,
      shotSemantics: { ...layeredShot().shotSemantics!, visibleCharacters: [visible("左"), { ...visible("右"), name: "晏燎" }] },
    })).toThrow("出镜阵容变了");
  });
});
