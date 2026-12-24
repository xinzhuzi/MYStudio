import type {
  ContinuityAssetApproval,
  ContinuityAssetVersion,
  HumanContinuityAssetApprovalInput,
  HumanVisualReviewInput,
  ShotContinuityState,
  StoryboardItem,
  StoryboardOrderedReference,
  VisualReviewResult,
} from "@/types/studio";
import type { VlmReviewArtifactV1 } from "@/types/contracts/vlm-review-workflow";
import { findPromptAnaphora } from "./prompt-anaphora";

export interface VisualContinuityIssue {
  storyboardId: string;
  code:
    | "references.missing"
    | "references.order"
    | "references.version"
    | "references.approval"
    | "scene.primary"
    | "continuity.missing"
    | "continuity.previous"
    | "continuity.stale"
    | "review.missing"
    | "review.rejected"
    | "review.human"
    | "review.timestamp"
    | "review.evidence"
    | "review.checks"
    | "review.stale"
    | "axis.crossing"
    | "axis.unconfirmed"
    | "continuity.anchor"
    | "continuity.dialogue"
    | "continuity.frame"
    | "prompt.anaphora";
  message: string;
}

export interface VisualContinuityAudit {
  ok: boolean;
  issues: VisualContinuityIssue[];
  approved: number;
  pending: number;
  rejected: number;
  stale: number;
}

export function continuityAssetContentFingerprint(version: ContinuityAssetVersion) {
  return stableSerialize(compactNullishFields({
    assetId: version.assetId,
    versionId: version.versionId,
    assetKind: version.assetKind,
    label: version.label,
    referenceImagePaths: version.referenceImagePaths,
    referenceImageSha256: version.referenceImageSha256,
    referenceViewTypes: version.referenceViewTypes,
    identityAnchors: version.identityAnchors,
    negativePrompt: version.negativePrompt,
    wardrobeVersion: version.wardrobeVersion,
    sceneViewpointId: version.sceneViewpointId,
    spatialLayout: version.spatialLayout,
    lightingDesign: version.lightingDesign,
    colorPalette: version.colorPalette,
    validFromStoryboardIndex: version.validFromStoryboardIndex,
    validToStoryboardIndex: version.validToStoryboardIndex,
    source: version.source,
  }));
}

export function continuityAssetApprovalFingerprint(
  version: ContinuityAssetVersion,
  approval: ContinuityAssetApproval,
) {
  return stableSerialize(compactNullishFields({
    assetId: version.assetId,
    versionId: version.versionId,
    contentFingerprint: approval.contentFingerprint,
    status: approval.status,
    reviewer: approval.reviewer,
    reviewedAt: approval.reviewedAt,
    reason: approval.reason,
    evidencePaths: approval.evidencePaths,
    reviewEvidenceSha256: version.reviewEvidenceSha256,
    reviewEvidenceVerifiedAt: version.reviewEvidenceVerifiedAt,
  }));
}

export function isContinuityAssetStructurallyComplete(version: ContinuityAssetVersion) {
  const imageHashes = version.referenceImageSha256;
  const hasBaseFields = Boolean(
    version.assetId.trim()
    && version.versionId.trim()
    && version.label.trim()
    && version.source?.trim()
    && version.referenceImagePaths.length > 0
    && version.referenceImagePaths.every((path) => path.trim())
    && (!imageHashes || (
      imageHashes.length === version.referenceImagePaths.length
      && imageHashes.every((hash) => /^[a-f0-9]{64}$/i.test(hash))
    )),
  );
  if (!hasBaseFields || (version.missingFields?.length ?? 0) > 0) return false;
  if (version.assetKind === "character") {
    const viewTypes = version.referenceViewTypes ?? [];
    return Boolean(
      version.wardrobeVersion?.trim()
      && version.identityAnchors
      && Array.isArray(version.identityAnchors.uniqueMarks)
      && version.negativePrompt?.avoid?.length
      && viewTypes.length >= 3
      && viewTypes.length === version.referenceImagePaths.length,
    );
  }
  if (version.assetKind === "scene") {
    return Boolean(
      version.sceneViewpointId?.trim()
      && version.spatialLayout?.trim()
      && version.lightingDesign?.trim()
      && version.colorPalette?.trim(),
    );
  }
  return true;
}

export function isContinuityAssetVersionApproved(version: ContinuityAssetVersion) {
  const approval = version.approval;
  if (!approval || !isContinuityAssetStructurallyComplete(version)) return false;
  const currentContentFingerprint = continuityAssetContentFingerprint(version);
  const registeredEvidencePaths = (version.reviewEvidencePaths ?? [])
    .map((path) => path.trim())
    .filter(Boolean);
  const safeEvidencePaths = continuityAssetSafeReviewEvidencePaths(version);
  const approvalEvidencePaths = approval.evidencePaths.map((path) => path.trim()).filter(Boolean);
  const evidenceHashes = version.reviewEvidenceSha256 ?? [];
  return approval.status === "approved"
    && approval.reviewer === "human"
    && Number.isFinite(approval.reviewedAt)
    && (approval.reviewedAt ?? 0) > 0
    && registeredEvidencePaths.length === version.referenceImagePaths.length
    && safeEvidencePaths.length === registeredEvidencePaths.length
    && approvalEvidencePaths.length === safeEvidencePaths.length
    && approvalEvidencePaths.every((path, index) => path === safeEvidencePaths[index])
    && evidenceHashes.length === safeEvidencePaths.length
    && evidenceHashes.every((hash) => /^[a-f0-9]{64}$/i.test(hash))
    && Number.isFinite(version.reviewEvidenceVerifiedAt)
    && (version.reviewEvidenceVerifiedAt ?? 0) > 0
    && approval.contentFingerprint === currentContentFingerprint
    && version.contentFingerprint === currentContentFingerprint
    && version.approvalFingerprint === continuityAssetApprovalFingerprint(version, approval);
}

export function continuityAssetSafeReviewEvidencePaths(version: ContinuityAssetVersion) {
  return (version.reviewEvidencePaths ?? [])
    .map((path) => path.trim())
    .filter((path) => /_thumb\.png$/i.test(path));
}

export function normalizeContinuityAssetVersion(version: ContinuityAssetVersion): ContinuityAssetVersion {
  const normalized: ContinuityAssetVersion = {
    ...version,
    referenceImagePaths: version.referenceImagePaths.map((path) => path.trim()).filter(Boolean),
    referenceImageSha256: version.referenceImageSha256?.map((hash) => hash.trim().toLowerCase()).filter(Boolean),
    reviewEvidencePaths: version.reviewEvidencePaths?.map((path) => path.trim()).filter(Boolean),
    reviewEvidenceSha256: version.reviewEvidenceSha256?.map((hash) => hash.trim().toLowerCase()).filter(Boolean),
    referenceViewTypes: version.referenceViewTypes ? [...version.referenceViewTypes] : undefined,
    missingFields: version.missingFields ? [...version.missingFields] : undefined,
    approval: version.approval
      ? {
          ...version.approval,
          evidencePaths: version.approval.evidencePaths.map((path) => path.trim()).filter(Boolean),
          reason: version.approval.reason?.trim() || undefined,
        }
      : undefined,
    structurallyComplete: false,
    contentFingerprint: "",
    approved: false,
  };
  normalized.structurallyComplete = isContinuityAssetStructurallyComplete(normalized);
  normalized.contentFingerprint = continuityAssetContentFingerprint(normalized);
  normalized.approved = isContinuityAssetVersionApproved(normalized);
  return normalized;
}

export function createHumanContinuityAssetApproval(
  version: ContinuityAssetVersion,
  input: HumanContinuityAssetApprovalInput,
) {
  if (input.status === "pending") throw new Error("人工资产审核不能提交 pending 状态");
  const current = normalizeContinuityAssetVersion(version);
  const evidencePaths = input.evidencePaths.map((path) => path.trim()).filter(Boolean);
  const safeEvidencePaths = continuityAssetSafeReviewEvidencePaths(current);
  const reviewedAt = input.reviewedAt ?? Date.now();
  if (input.status === "approved" && !current.structurallyComplete) {
    throw new Error(`连续性资产 ${current.assetId}/${current.versionId} 结构不完整，不能批准`);
  }
  if (input.status === "approved" && evidencePaths.length === 0) {
    throw new Error(`连续性资产 ${current.assetId}/${current.versionId} 缺少人工审核证据`);
  }
  if (input.status === "approved" && !current.reviewEvidenceVerifiedAt) {
    throw new Error(`连续性资产 ${current.assetId}/${current.versionId} 必须先通过本地缩略图文件与 SHA-256 安全校验`);
  }
  if (
    input.status === "approved"
    && (
      safeEvidencePaths.length !== current.referenceImagePaths.length
      || evidencePaths.length !== safeEvidencePaths.length
      || evidencePaths.some((path, index) => path !== safeEvidencePaths[index])
    )
  ) {
    throw new Error(`连续性资产 ${current.assetId}/${current.versionId} 必须使用逐图安全缩略证据批准`);
  }
  if (input.status === "rejected" && !input.reason?.trim()) {
    throw new Error(`连续性资产 ${current.assetId}/${current.versionId} 驳回时必须填写原因`);
  }
  if (!Number.isFinite(reviewedAt) || reviewedAt <= 0) {
    throw new Error(`连续性资产 ${current.assetId}/${current.versionId} 缺少有效人工审核时间`);
  }
  const approval: ContinuityAssetApproval = {
    status: input.status,
    reviewer: "human",
    reviewedAt,
    reason: input.reason?.trim() || undefined,
    evidencePaths,
    contentFingerprint: current.contentFingerprint,
  };
  return normalizeContinuityAssetVersion({
    ...current,
    approval,
    approvalFingerprint: continuityAssetApprovalFingerprint(current, approval),
  });
}

export function normalizeOrderedReferences(
  references: StoryboardOrderedReference[] | undefined,
): StoryboardOrderedReference[] {
  return [...(references ?? [])].sort((left, right) => left.order - right.order);
}

export function assertOrderedReferences(
  storyboardId: string,
  references: StoryboardOrderedReference[] | undefined,
) {
  const ordered = normalizeOrderedReferences(references);
  if (ordered.length === 0) {
    throw new Error(`分镜 ${storyboardId} 缺少有序视觉参考清单`);
  }
  const seenAssets = new Set<string>();
  for (const [index, reference] of ordered.entries()) {
    if (reference.order !== index + 1) {
      throw new Error(`分镜 ${storyboardId} 参考图顺序必须从 1 连续递增`);
    }
    if (!reference.assetId || !reference.imagePath || reference.missing) {
      throw new Error(`分镜 ${storyboardId} 第 ${reference.order} 个参考图不可用`);
    }
    if (!reference.versionId) {
      throw new Error(`分镜 ${storyboardId} 参考资产 ${reference.assetId} 缺少视觉版本`);
    }
    const stableKey = `${reference.assetId}:${reference.versionId}`;
    if (seenAssets.has(stableKey)) {
      throw new Error(`分镜 ${storyboardId} 重复引用视觉版本 ${stableKey}`);
    }
    seenAssets.add(stableKey);
  }
  return ordered;
}

export function storyboardReferenceApprovalIssues(
  storyboard: StoryboardItem,
  assetVersions: ContinuityAssetVersion[],
): VisualContinuityIssue[] {
  const issues: VisualContinuityIssue[] = [];
  const versionsByKey = new Map(
    assetVersions.map((version) => [`${version.assetId}:${version.versionId}`, version]),
  );
  const references = normalizeOrderedReferences(storyboard.orderedReferenceManifest);
  for (const reference of references) {
    if (reference.referenceRole === "previous-approved-frame") continue;
    const key = `${reference.assetId}:${reference.versionId ?? ""}`;
    const version = versionsByKey.get(key);
    if (!version) {
      issues.push({
        storyboardId: storyboard.id,
        code: "references.approval",
        message: `分镜 ${storyboard.id} 参考资产 ${key} 缺少资产级批准记录`,
      });
      continue;
    }
    if (!isContinuityAssetVersionApproved(version)) {
      issues.push({
        storyboardId: storyboard.id,
        code: "references.approval",
        message: `分镜 ${storyboard.id} 参考资产 ${key} 尚未通过有效人工批准`,
      });
      continue;
    }
    if (
      reference.contentFingerprint !== version.contentFingerprint
      || reference.approvalFingerprint !== version.approvalFingerprint
    ) {
      issues.push({
        storyboardId: storyboard.id,
        code: "references.approval",
        message: `分镜 ${storyboard.id} 参考资产 ${key} 的批准指纹已失效`,
      });
    }
  }
  return issues;
}

export function storyboardPrimarySceneIssues(storyboard: StoryboardItem): VisualContinuityIssue[] {
  const continuity = storyboard.continuityState;
  if (!continuity) return [];
  const sceneReferences = normalizeOrderedReferences(storyboard.orderedReferenceManifest)
    .filter((reference) => reference.assetKind === "scene" || reference.referenceRole === "scene-viewpoint" || reference.referenceRole === "secondary-scene");
  const primary = sceneReferences.filter((reference) => reference.referenceRole === "scene-viewpoint");
  const matchingPrimary = primary.filter((reference) => (
    reference.versionId === continuity.sceneVersionId
    && reference.sceneViewpointId === continuity.sceneViewpointId
  ));
  const invalidSecondary = sceneReferences.filter((reference) => (
    reference.referenceRole !== "scene-viewpoint"
    && reference.referenceRole !== "secondary-scene"
  ));
  if (primary.length === 1 && matchingPrimary.length === 1 && invalidSecondary.length === 0) return [];
  return [{
    storyboardId: storyboard.id,
    code: "scene.primary",
    message: `分镜 ${storyboard.id} 主场景必须且只能有一个 scene-viewpoint，且匹配 ${continuity.sceneVersionId}/${continuity.sceneViewpointId}；其他场景只能标记为 secondary-scene`,
  }];
}

/** §四轴线:画面位置 9 站位词表。真源=studio-manuals/production_skills/
 * storyboard_table_techniques.md「空间关系参考表」(左/中/右 × 前/中/后,
 * 2026-09-29 实测逐字一致)。生成分镜表时的站位机检(storyboard-position-vocabulary)共用这一份,不另抄。 */
export const AXIS_POSITION_VOCABULARY = new Set([
  "左前", "中前", "右前",
  "左中", "中中", "右中",
  "左后", "中后", "右后",
]);

/** §四态①换轴动机种子词表(封闭集,集中在此可扩;本判定是词表检索而非语义
 * 理解,漏报新动词属已知边界)。命中任一词=镜内可见的换轴过渡证据。 */
const AXIS_MOTIVATION_KEYWORDS = ["转身", "转头", "绕行", "绕至", "穿轴", "换轴"];

function storyboardAxisHasImageEvidence(storyboard: StoryboardItem) {
  return Boolean(storyboard.mediaRef) || (storyboard.keyframes?.length ?? 0) > 0;
}

function storyboardAxisHasMotivation(current: StoryboardItem) {
  const cameraMove = current.shotSemantics?.cameraMove?.trim();
  // 手册真源:运镜列无运动时填「静止」——静止不构成换轴动机,只有真实运镜才算。
  if (cameraMove && cameraMove !== "静止") return true;
  const continuity = current.continuityState;
  if (!continuity) return false;
  const actionTexts = [
    continuity.actionIn,
    ...continuity.characters.map((character) => character.actionIn),
  ];
  return actionTexts.some((text) => AXIS_MOTIVATION_KEYWORDS.some((keyword) => text.includes(keyword)));
}

/**
 * §四「轴线三判据」机检(P1):在上一镜链有效的前提下,对 current 与 previous
 * 做三态判定,自上而下首个成立即止,至多返回一条 issue——
 *  ① 有动机换轴(运镜非静止,或 actionIn 命中动机词表)→ 放行,不发码;
 *  ② 无过渡硬切越轴(共享角色画面位置 左↔右 互换且无任何动机证据)→
 *     axis.crossing,处置=拦截该镜正式编译交人工裁决,不得静默改机位
 *     (生效路径=assertVisualContinuityApproved→auditVisualContinuity);
 *  ③ 证据不足(任一镜缺图证 mediaRef+keyframes 均缺,或站位不在 9 值词表)→
 *     axis.unconfirmed,标「待确认」:不武断判越轴、不自动改机位,补证后重判。
 * 显式空镜(personFree=中性定场,可重建新轴)与无共享角色(无互动轴)恒不发码;
 * 组首镜与链断(byId 取不到前镜)不进本函数——链有效性由 continuity.previous 专管。
 *
 * 空间依据折衷(P2 前声明):§四③原文「缺世界位置记载」在现有数据模型无对应
 * 字段(worldAnchor 属 §七P2 提案),本判定以 position 3×3 站位网格(画面位置)
 * 作为世界位置记载缺位下的空间依据代理;画面左右变化本身不等于越轴,只有
 * 左↔右互换且动机缺位才落②(§四判据优先级)。
 */
export function storyboardAxisIssues(
  current: StoryboardItem,
  previous: StoryboardItem,
): VisualContinuityIssue[] {
  if (current.shotSemantics?.personFree === true) return [];
  const pairs = (current.continuityState?.characters ?? []).flatMap((character) => {
    const previousCharacter = (previous.continuityState?.characters ?? [])
      .find((candidate) => candidate.characterId === character.characterId);
    return previousCharacter ? [{ current: character, previous: previousCharacter }] : [];
  });
  if (pairs.length === 0) return [];
  const unconfirmed = (message: string): VisualContinuityIssue[] => [
    { storyboardId: current.id, code: "axis.unconfirmed", message },
  ];
  if (!storyboardAxisHasImageEvidence(current)) {
    return unconfirmed(`分镜 ${current.id} 轴线证据不足待确认：缺本镜图证（mediaRef 与 keyframes 均缺），补证后重判，不武断判越轴`);
  }
  if (!storyboardAxisHasImageEvidence(previous)) {
    return unconfirmed(`分镜 ${current.id} 轴线证据不足待确认：缺上一镜 ${previous.id} 图证（mediaRef 与 keyframes 均缺），补证后重判，不武断判越轴`);
  }
  for (const { current: character, previous: previousCharacter } of pairs) {
    if (!AXIS_POSITION_VOCABULARY.has(character.position.trim())) {
      return unconfirmed(`分镜 ${current.id} 轴线证据不足待确认：角色 ${character.characterId} 本镜站位「${character.position}」不在 9 站位词表，缺空间依据，补证后重判`);
    }
    if (!AXIS_POSITION_VOCABULARY.has(previousCharacter.position.trim())) {
      return unconfirmed(`分镜 ${current.id} 轴线证据不足待确认：角色 ${character.characterId} 上一镜 ${previous.id} 站位「${previousCharacter.position}」不在 9 站位词表，缺空间依据，补证后重判`);
    }
  }
  const swapped = pairs.find(({ current: character, previous: previousCharacter }) => {
    const currentSide = character.position.trim().charAt(0);
    const previousSide = previousCharacter.position.trim().charAt(0);
    return (currentSide === "左" && previousSide === "右")
      || (currentSide === "右" && previousSide === "左");
  });
  if (!swapped) return [];
  if (storyboardAxisHasMotivation(current)) return [];
  return [{
    storyboardId: current.id,
    code: "axis.crossing",
    message: `分镜 ${current.id} 疑似无过渡硬切越轴：角色 ${swapped.current.characterId} 画面位置 ${swapped.previous.position}→${swapped.current.position} 左右互换，且无换轴动机（运镜/转身类衔接均缺），拦截正式编译交人工裁决，不得静默改机位`,
  }];
}

export function buildContinuityPrompt(state: ShotContinuityState): string {
  const characters = state.characters.map((character) => [
    `${character.characterId}使用${character.versionId}`,
    `位置${character.position}`,
    `朝向${character.orientation}`,
    `承接动作${character.actionIn}`,
    `镜尾动作${character.actionOut}`,
  ].join("，"));
  return [
    `【连续镜头组】${state.groupId}`,
    // §三/§七P3 禁指代词:模板不得自产「上一镜」类指代(该词命中 §三清单首词,
    // 且经 graph-build 流入正式编译产物)——前序关系改为组号+前序镜编号的事实性
    // 表述,新表述经 findPromptAnaphora 零命中(测试锁)。
    state.previousStoryboardId
      ? `【前序衔接】前序镜 ${state.previousStoryboardId}，本镜入场状态由本提示词完整重述，与该镜镜尾衔接`
      : "【前序衔接】本镜为连续镜头组首镜，无前序镜",
    `【场景锁】${state.sceneVersionId}/${state.sceneViewpointId}，${state.lighting}，${state.palette}`,
    `【动作承接】${state.actionIn}；镜尾：${state.actionOut}`,
    characters.length ? `【人物状态】${characters.join("；")}` : "",
    `【出镜人数锁】本镜出镜角色总数：${characters.length}；每个连续性角色版本各出现 1 次。`
      + `前景、中景、远景和背景合计只能出现上述 ${characters.length} 个角色实例；`
      + "不得出现路人、工人、剪影、倒影或模糊人影。禁止重复、克隆或因多视图参考新增人物。",
  ].filter(Boolean).join(" ");
}

export function visualContinuityFingerprint(storyboard: Pick<
  StoryboardItem,
  "prompt" | "orderedReferenceManifest" | "continuityState"
>) {
  const orderedReferences = normalizeOrderedReferences(storyboard.orderedReferenceManifest);
  const continuity = storyboard.continuityState;
  const styleReferenceSha256 = orderedReferences.find(
    (reference) => reference.referenceRole === "style-reference",
  )?.referenceImageSha256?.[0];
  return stableSerialize({
    prompt: storyboard.prompt,
    references: orderedReferences.map((reference) => compactNullishFields({
      order: reference.order,
      assetId: reference.assetId,
      versionId: reference.versionId,
      imagePath: reference.imagePath,
      referenceImagePaths: reference.referenceImagePaths,
      referenceImageSha256: reference.referenceImageSha256,
      referenceViewTypes: reference.referenceViewTypes,
      referenceRole: reference.referenceRole,
      wardrobeVersion: reference.wardrobeVersion,
      sceneViewpointId: reference.sceneViewpointId,
      contentFingerprint: reference.contentFingerprint,
    })),
    continuity: continuity
      ? compactNullishFields({
          ...continuity,
          inputFingerprint: undefined,
          // §七P2 指纹决策(2026-09-29,跨镜连续性规范-0928):worldAnchor/
          // dialogueCueId/dialogueText/frameReferencePresence 四个新可选字段
          // 显式剔除、不入内容指纹——入指纹即打回既有批准(指纹失效语义=
          // storyboardContinuityStateIssues 落 continuity.stale),而这些字段是
          // 守卫式消费的可选记载,合法值不应触发重审(§七P2 验收要点:是否入
          // 指纹须评估重审面,本决策=不入,重审面为零)。剔除方式照 inputFingerprint
          // 先例置 undefined 后由 compactNullishFields 滤除,旧数据与事后加字段的
          // 指纹均逐字节不变。
          worldAnchor: undefined,
          dialogueCueId: undefined,
          dialogueText: undefined,
          frameReferencePresence: undefined,
        })
      : undefined,
    styleContract: continuity?.styleContractVersion
      ? {
          version: continuity.styleContractVersion,
          fingerprint: continuity.styleContractFingerprint,
          promptAuditVersion: continuity.promptAuditVersion,
          styleReferenceSha256: styleReferenceSha256 ?? null,
        }
      : undefined,
  });
}

export function storyboardShotSemanticsFingerprint(semantics: StoryboardItem["shotSemantics"]) {
  return semantics ? stableSerialize(semantics) : "";
}

/** §一⑧在场性三态闭集(§七P2):有图=present/待补=pending/缺失=missing。
 *  值域真源=types/studio-storyboard-types.ts 的 frameReferencePresence 字段联合。 */
const FRAME_REFERENCE_PRESENCE_VALUES = new Set(["present", "pending", "missing"]);

/** §五台词分段编号格式:S{镜号}-D{台词序}{段序},段序=单个小写字母、可省
 *  (例 S07-D1/S07-D2a)。本守卫只判格式合法性;编号与镜号/字幕 cue/TTS 绑定
 *  三处取值一致的对账归 §七P4,不在此判。 */
const DIALOGUE_CUE_ID_PATTERN = /^S\d+-D\d+[a-z]?$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * §七P2 新字段守卫式机检(最小口径=枚举/格式合法性):字段存在且非法才发码,
 * 缺省零影响——旧数据(无新字段)返回恒空,审计结果逐字节不变。三组各封一类:
 *  - worldAnchor(§一①):存在即须为非空的逐人物「地标+相对关系」数组,逐条
 *    characterId/landmark/relation 均非空(写「无」=没写,规范总则 1);
 *  - dialogueCueId/dialogueText(§一⑦):分段编号须合 §五格式;本镜完整文字
 *    存在即须非空;
 *  - frameReferencePresence(§一⑧):须为含 first/last 的对象,两侧取值均在
 *    三态闭集内。
 * 运行时按 unknown 收窄判定——持久化/IPC 边界数据不受编译期类型约束
 * (type-safety 规范:TS 断言不是运行时校验)。
 */
function continuityStateExtendedFieldIssues(
  storyboardId: string,
  continuity: ShotContinuityState,
): VisualContinuityIssue[] {
  const issues: VisualContinuityIssue[] = [];
  const add = (code: VisualContinuityIssue["code"], message: string) => {
    issues.push({ storyboardId, code, message });
  };

  if (continuity.worldAnchor !== undefined) {
    const anchors: unknown = continuity.worldAnchor;
    if (!Array.isArray(anchors) || anchors.length === 0) {
      add(
        "continuity.anchor",
        `分镜 ${storyboardId} 世界位置锚 worldAnchor 非法：存在即须为非空的逐人物「地标+相对关系」数组（写「无」=没写，规范总则 1）`,
      );
    } else {
      for (const [index, anchor] of anchors.entries()) {
        const record = typeof anchor === "object" && anchor !== null
          ? anchor as Record<string, unknown>
          : undefined;
        if (
          !record
          || !isNonEmptyString(record.characterId)
          || !isNonEmptyString(record.landmark)
          || !isNonEmptyString(record.relation)
        ) {
          add(
            "continuity.anchor",
            `分镜 ${storyboardId} 世界位置锚 worldAnchor 第 ${index + 1} 条格式非法：characterId/landmark/relation 均须为非空字符串（§二「地标+相对关系」双写）`,
          );
        }
      }
    }
  }

  if (continuity.dialogueCueId !== undefined) {
    const cueId: unknown = continuity.dialogueCueId;
    if (typeof cueId !== "string" || !DIALOGUE_CUE_ID_PATTERN.test(cueId.trim())) {
      add(
        "continuity.dialogue",
        `分镜 ${storyboardId} 台词分段编号 dialogueCueId 非法：「${typeof cueId === "string" ? cueId : String(cueId)}」不符合 §五格式 S{镜号}-D{台词序}{段序}（如 S07-D2a）`,
      );
    }
  }
  if (continuity.dialogueText !== undefined && !isNonEmptyString(continuity.dialogueText)) {
    add(
      "continuity.dialogue",
      `分镜 ${storyboardId} 本镜台词完整文字 dialogueText 非法：存在即须为非空字符串（§五：写这一镜嘴上将出现的每个字，非剧情梗概）`,
    );
  }

  if (continuity.frameReferencePresence !== undefined) {
    const presence: unknown = continuity.frameReferencePresence;
    const record = typeof presence === "object" && presence !== null && !Array.isArray(presence)
      ? presence as Record<string, unknown>
      : undefined;
    if (!record) {
      add(
        "continuity.frame",
        `分镜 ${storyboardId} 首尾帧在场性 frameReferencePresence 非法：须为含 first/last 的对象`,
      );
    } else {
      const invalidSides = (["first", "last"] as const)
        .filter((side) => !FRAME_REFERENCE_PRESENCE_VALUES.has(String(record[side])));
      if (invalidSides.length > 0) {
        add(
          "continuity.frame",
          `分镜 ${storyboardId} 首尾帧在场性 frameReferencePresence.${invalidSides.join("/")} 不在三态闭集 present/pending/missing（§一⑧：有图/待补/缺失）`,
        );
      }
    }
  }

  return issues;
}

export function storyboardContinuityStateIssues(storyboard: StoryboardItem): VisualContinuityIssue[] {
  const continuity = storyboard.continuityState;
  if (!continuity) {
    return [{
      storyboardId: storyboard.id,
      code: "continuity.missing",
      message: `分镜 ${storyboard.id} 缺少连续镜头状态`,
    }];
  }
  if (!storyboard.shotSemantics) {
    return [{
      storyboardId: storyboard.id,
      code: "continuity.stale",
      message: `分镜 ${storyboard.id} 缺少当前逐镜语义，不能沿用既有连续性状态`,
    }];
  }
  if (continuity.sourceSemanticsFingerprint !== storyboardShotSemanticsFingerprint(storyboard.shotSemantics)) {
    return [{
      storyboardId: storyboard.id,
      code: "continuity.stale",
      message: `分镜 ${storyboard.id} 的逐镜语义已变化，必须重新生成并审核`,
    }];
  }
  if (continuity.inputFingerprint !== visualContinuityFingerprint(storyboard)) {
    return [{
      storyboardId: storyboard.id,
      code: "continuity.stale",
      message: `分镜 ${storyboard.id} 连续性输入指纹已失效`,
    }];
  }
  // §七P2 守卫式消费:三组新字段只在状态链三关全过(存在/语义未变/指纹有效)后
  // 做枚举/格式合法性机检;字段缺省(旧数据)返回恒空——审计结果逐字节不变。
  return continuityStateExtendedFieldIssues(storyboard.id, continuity);
}

export function visualReviewInputFingerprint(storyboard: Pick<
  StoryboardItem,
  | "prompt"
  | "orderedReferenceManifest"
  | "continuityState"
  | "mediaRef"
  | "keyframes"
  | "imageWorkflowId"
  | "imageWorkflowNodeId"
  | "outputVersion"
>) {
  return stableSerialize({
    continuity: visualContinuityFingerprint(storyboard),
    mediaRef: storyboard.mediaRef
      ? compactNullishFields({
          kind: storyboard.mediaRef.kind,
          path: storyboard.mediaRef.path,
          contentSha256: storyboard.mediaRef.contentSha256,
          imageWorkflowId: storyboard.mediaRef.imageWorkflowId,
          imageWorkflowNodeId: storyboard.mediaRef.imageWorkflowNodeId,
        })
      : undefined,
    // C1 门禁收口:关键帧全量入指纹(仅 keyframes 存在时序列化——单帧时代数据
    // 指纹保持逐字节不变,不误伤既有批准)。换帧 2~4 同样打回重审。
    ...(storyboard.keyframes?.length
      ? {
          keyframes: storyboard.keyframes.map((frame) =>
            compactNullishFields({
              frameId: frame.frameId,
              inUs: frame.inUs,
              kind: frame.mediaRef?.kind,
              path: frame.mediaRef?.path,
              contentSha256: frame.mediaRef?.contentSha256,
              origin: frame.origin,
            }),
          ),
        }
      : {}),
    imageWorkflowId: storyboard.imageWorkflowId,
    imageWorkflowNodeId: storyboard.imageWorkflowNodeId,
    outputVersion: storyboard.outputVersion,
  });
}

/** 该镜人工审核应交的证据路径(面板提交与本库校验共用这一份):有关键帧路径=各帧
 *  mediaRef.path 按序(空槽跳过);否则=[mediaRef.path](有)或 []。路径原样给出,不去空白。 */
export function expectedVisualReviewEvidencePaths(
  storyboard: Pick<StoryboardItem, "mediaRef" | "keyframes">,
): string[] {
  const framePaths = (storyboard.keyframes ?? [])
    .map((frame) => frame.mediaRef?.path)
    .filter((path): path is string => Boolean(path));
  return framePaths.length > 0
    ? framePaths
    : storyboard.mediaRef?.path ? [storyboard.mediaRef.path] : [];
}

export function approvedVisualReviewIssues(
  storyboard: StoryboardItem,
  review = storyboard.visualReview,
  assetVersions: ContinuityAssetVersion[] = [],
): VisualContinuityIssue[] {
  if (!review || review.status !== "approved") return [];
  const issues: VisualContinuityIssue[] = [];
  const add = (code: VisualContinuityIssue["code"], message: string) => {
    issues.push({ storyboardId: storyboard.id, code, message });
  };
  if (review.reviewer !== "human") {
    add("review.human", `分镜 ${storyboard.id} 必须由人工审核批准`);
  }
  if (!Number.isFinite(review.reviewedAt) || (review.reviewedAt ?? 0) <= 0) {
    add("review.timestamp", `分镜 ${storyboard.id} 缺少有效人工审核时间`);
  }
  const evidencePaths = review.evidencePaths.map((path) => path.trim()).filter(Boolean);
  // C1 门禁收口:有关键帧序列时,证据必须逐帧精确绑定(顺序一致,空槽跳过);
  // 单帧时代数据维持"恰好一条且等于 mediaRef.path"的原判。应交清单与面板提交
  // 共用 expectedVisualReviewEvidencePaths;清单本身分不出「帧路径」与「mediaRef」,
  // 走哪一支仍看关键帧里有没有路径。
  const expectedPaths = expectedVisualReviewEvidencePaths(storyboard);
  const bindsKeyframes = Boolean(storyboard.keyframes?.some((frame) => frame.mediaRef?.path));
  if (evidencePaths.length === 0) {
    add("review.evidence", `分镜 ${storyboard.id} 缺少审核证据路径`);
  } else if (bindsKeyframes) {
    const mismatch =
      evidencePaths.length !== expectedPaths.length
      || evidencePaths.some((path, index) => path !== expectedPaths[index]);
    if (mismatch) {
      add(
        "review.evidence",
        `分镜 ${storyboard.id} 的审核证据必须逐帧绑定当前关键帧序列(${expectedPaths.length} 帧)`,
      );
    }
  } else if (
    evidencePaths.length !== 1
    || (storyboard.mediaRef?.path && evidencePaths[0] !== storyboard.mediaRef.path)
  ) {
    add(
      "review.evidence",
      storyboard.mediaRef?.path
        ? `分镜 ${storyboard.id} 的审核证据必须精确绑定当前画面`
        : `分镜 ${storyboard.id} 在缺少生成画面时只能保留一条审核证据`,
    );
  }
  if (review.inputFingerprint !== visualReviewInputFingerprint(storyboard)) {
    add("review.stale", `分镜 ${storyboard.id} 审核输入已变化，必须重新审核`);
  }
  if (storyboard.stale) {
    add("review.stale", storyboard.staleReason || `分镜 ${storyboard.id} 已过期，不能批准`);
  }
  issues.push(...storyboardContinuityStateIssues(storyboard));
  const failedCheck = [
    ...review.characterChecks,
    ...review.sceneChecks,
    ...(review.propChecks ?? []),
    ...review.transitionChecks,
    review.textWatermarkCheck ?? { passed: false },
  ].find((check) => !check.passed);
  if (failedCheck) {
    add("review.checks", `分镜 ${storyboard.id} 仍有未通过的视觉检查`);
  }
  const continuity = storyboard.continuityState;
  if (continuity) {
    for (const character of continuity.characters) {
      if (!review.characterChecks.some((check) => check.characterId === character.characterId && check.passed)) {
        add("review.checks", `分镜 ${storyboard.id} 缺少角色 ${character.characterId} 的通过检查`);
      }
    }
    if (!review.sceneChecks.some((check) => check.sceneVersionId === continuity.sceneVersionId && check.passed)) {
      add("review.checks", `分镜 ${storyboard.id} 缺少场景 ${continuity.sceneVersionId} 的通过检查`);
    }
    if (
      continuity.previousStoryboardId
      && !review.transitionChecks.some(
        (check) => check.previousStoryboardId === continuity.previousStoryboardId && check.passed,
      )
    ) {
      add("review.checks", `分镜 ${storyboard.id} 缺少与上一镜 ${continuity.previousStoryboardId} 的相邻镜头通过检查`);
    }
  }
  for (const reference of normalizeOrderedReferences(storyboard.orderedReferenceManifest)) {
    if (
      reference.referenceRole === "prop-state"
      && !(review.propChecks ?? []).some((check) => (
        check.assetId === reference.assetId
        && (!check.versionId || check.versionId === reference.versionId)
        && check.passed
      ))
    ) {
      add("review.checks", `分镜 ${storyboard.id} 缺少道具 ${reference.assetId}/${reference.versionId ?? "未设置"} 的通过检查`);
    }
  }
  if (review.textWatermarkCheck?.passed !== true) {
    add("review.checks", `分镜 ${storyboard.id} 缺少文字与水印通过检查`);
  }
  issues.push(...storyboardPrimarySceneIssues(storyboard));
  issues.push(...storyboardReferenceApprovalIssues(storyboard, assetVersions));
  return issues;
}

export function markContinuityDependentsStale(
  storyboards: StoryboardItem[],
  changedStoryboardId: string,
  staleSince = Date.now(),
) {
  const changed = storyboards.find((item) => item.id === changedStoryboardId);
  if (!changed?.continuityState) return storyboards;
  const downstreamIds = new Set(
    storyboards
      .filter((storyboard) => (
        storyboard.index > changed.index
        && storyboard.continuityState?.groupId === changed.continuityState?.groupId
      ))
      .map((storyboard) => storyboard.id),
  );
  return storyboards.map((storyboard) => {
    // 级联的语义=作废下游「已批准」审核的效力:只对带 visualReview 的行标
    // stale。未审核行本就 pending,标 stale 会把它卡死——面板 canApprove 拒
    // stale 行,而清 stale 只能靠该镜重生成,未审核行无既有效力可作废。
    if (!downstreamIds.has(storyboard.id) || !storyboard.visualReview) return storyboard;
    return {
      ...storyboard,
      stale: true,
      staleReason: `上游连续镜头 ${changedStoryboardId} 已变化`,
      staleSince,
      visualReview: {
        ...storyboard.visualReview,
        status: "pending" as const,
        reasons: ["上游连续镜头已变化，必须重新审核"],
      },
    };
  });
}

export function auditVisualContinuity(
  storyboards: StoryboardItem[],
  assetVersions: ContinuityAssetVersion[] = [],
): VisualContinuityAudit {
  const issues: VisualContinuityIssue[] = [];
  const byId = new Map(storyboards.map((storyboard) => [storyboard.id, storyboard]));
  let approved = 0;
  let pending = 0;
  let rejected = 0;
  let stale = 0;
  for (const storyboard of [...storyboards].sort((left, right) => left.index - right.index)) {
    try {
      assertOrderedReferences(storyboard.id, storyboard.orderedReferenceManifest);
    } catch (error) {
      issues.push({
        storyboardId: storyboard.id,
        code: String(error).includes("顺序") ? "references.order" : String(error).includes("版本") ? "references.version" : "references.missing",
        message: error instanceof Error ? error.message : String(error),
      });
    }
    // §三/§七P3 禁指代词机检:只检编译产物层 storyboard.prompt(分层豁免——计划层
    // 文本如 actionIn/actionOut/分镜表内部缩写合法,§三双层规则);命中逐词发码,
    // message 按裁定带修复三步指引(展开正向描述→App 内重烘指纹→重新视觉审核)。
    // 1224:三步按 App 里走得通的路写——第②步的入口是人工审核面板的「沿用现有画面」,
    // 它只在这一镜过期且有留底(= 分镜表改完保存)时出现;三个界面名与屏上文字的
    // 对拍在 VisualContinuityReviewPanel.test.tsx。
    const promptText = typeof storyboard.prompt === "string" ? storyboard.prompt : "";
    for (const violation of findPromptAnaphora(promptText)) {
      issues.push({
        storyboardId: storyboard.id,
        code: "prompt.anaphora",
        message: `分镜 ${storyboard.id} 编译产物含禁指代词「${violation.term}」（摘录：…${violation.excerpt}…）。修复三步：①在分镜表「画面描述」里把该指代表述展开为完整正向描述并保存；②画面不变时，在「分镜视觉连续性人工审核」面板点「沿用现有画面」重烘该镜连续性指纹（没有可沿用记录或画面要换时重新出图）；③重新进行视觉审核`,
      });
    }
    const continuity = storyboard.continuityState;
    issues.push(...storyboardContinuityStateIssues(storyboard));
    if (continuity) {
      issues.push(...storyboardPrimarySceneIssues(storyboard));
      if (continuity.previousStoryboardId) {
        const previous = byId.get(continuity.previousStoryboardId);
        if (!previous || previous.continuityState?.groupId !== continuity.groupId || previous.index >= storyboard.index) {
          issues.push({ storyboardId: storyboard.id, code: "continuity.previous", message: `分镜 ${storyboard.id} 上一镜连续关系无效` });
        } else {
          // 轴线三态机检(§四):只比链有效的前后镜——链断/乱序已由上面的
          // continuity.previous 专管,不在无效链上报待确认。
          issues.push(...storyboardAxisIssues(storyboard, previous));
        }
      }
    }
    if (storyboard.stale) {
      stale += 1;
      issues.push({ storyboardId: storyboard.id, code: "continuity.stale", message: storyboard.staleReason || `分镜 ${storyboard.id} 已过期` });
    }
    const review = storyboard.visualReview;
    if (!review) {
      pending += 1;
      issues.push({ storyboardId: storyboard.id, code: "review.missing", message: `分镜 ${storyboard.id} 尚未完成视觉审核` });
    } else if (review.status === "approved") {
      const approvalIssues = approvedVisualReviewIssues(storyboard, review, assetVersions);
      if (approvalIssues.length === 0) approved += 1;
      else {
        pending += 1;
        issues.push(...approvalIssues.filter((approvalIssue) => !issues.some((existingIssue) => (
          existingIssue.storyboardId === approvalIssue.storyboardId
          && existingIssue.code === approvalIssue.code
          && existingIssue.message === approvalIssue.message
        ))));
      }
    } else if (review.status === "rejected") {
      rejected += 1;
      issues.push({ storyboardId: storyboard.id, code: "review.rejected", message: review.reasons.join("；") || `分镜 ${storyboard.id} 视觉审核未通过` });
    } else {
      pending += 1;
      issues.push({ storyboardId: storyboard.id, code: "review.missing", message: `分镜 ${storyboard.id} 等待视觉审核` });
    }
  }
  return { ok: issues.length === 0, issues, approved, pending, rejected, stale };
}

export function assertVisualContinuityApproved(
  storyboards: StoryboardItem[],
  assetVersions: ContinuityAssetVersion[] = [],
) {
  const audit = auditVisualContinuity(storyboards, assetVersions);
  if (!audit.ok) {
    const preview = audit.issues.slice(0, 5).map((issue) => `${issue.storyboardId}: ${issue.message}`).join("；");
    throw new Error(`分镜视觉连续性未通过（${audit.issues.length} 项）：${preview}`);
  }
  return audit;
}

export function approvedVisualReview(overrides: Partial<VisualReviewResult> = {}): VisualReviewResult {
  return {
    status: "approved",
    reasons: [],
    characterChecks: [],
    sceneChecks: [],
    propChecks: [],
    transitionChecks: [],
    textWatermarkCheck: { passed: false },
    reviewer: "human",
    reviewedAt: Date.now(),
    evidencePaths: [],
    inputFingerprint: "",
    ...overrides,
  };
}

export function createHumanVisualReview(
  storyboard: StoryboardItem,
  input: HumanVisualReviewInput,
  assetVersions: ContinuityAssetVersion[] = [],
): VisualReviewResult {
  if (input.status === "rejected" && !input.reasons.some((reason) => reason.trim().length > 0)) {
    throw new Error(`分镜 ${storyboard.id} 驳回时必须填写原因`);
  }
  const review: VisualReviewResult = {
    ...input,
    reasons: input.reasons.map((reason) => reason.trim()).filter(Boolean),
    evidencePaths: input.evidencePaths.map((path) => path.trim()).filter(Boolean),
    reviewer: "human",
    reviewedAt: input.reviewedAt ?? Date.now(),
    inputFingerprint: visualReviewInputFingerprint(storyboard),
  };
  if (review.status === "approved") {
    const issues = approvedVisualReviewIssues(storyboard, review, assetVersions);
    if (issues.length > 0) throw new Error(issues[0]!.message);
  }
  return review;
}

/** 将本地 VLM 产物落为可持久化的预审记录；blocked 由调用方跳过。 */
export function createVlmVisualReview(
  storyboard: StoryboardItem,
  artifact: VlmReviewArtifactV1,
  evidencePath?: string,
): VisualReviewResult | undefined {
  if (artifact.status === "blocked") return undefined;
  const reasonFor = (key: string) => artifact.reasons.find((reason) => reason.includes(key));
  return {
    status: artifact.status === "accepted" ? "pending" : "rejected",
    reasons: artifact.reasons.map((reason) => reason.trim()).filter(Boolean),
    characterChecks: (storyboard.continuityState?.characters ?? []).map(({ characterId }) => ({
      characterId,
      passed: artifact.checks.character_ok !== false,
      reason: reasonFor(characterId),
    })),
    sceneChecks: storyboard.continuityState?.sceneVersionId
      ? [{ sceneVersionId: storyboard.continuityState.sceneVersionId, passed: artifact.checks.scene_ok !== false }]
      : [],
    propChecks: (storyboard.orderedReferenceManifest ?? [])
      .filter((reference) => reference.referenceRole === "prop-state")
      .map((reference) => ({
        assetId: reference.assetId,
        versionId: reference.versionId,
        passed: artifact.checks.prop_ok !== false,
      })),
    transitionChecks: [],
    textWatermarkCheck: { passed: artifact.checks.text_watermark_ok !== false },
    reviewer: "vlm",
    reviewedAt: artifact.generatedAt,
    evidencePaths: evidencePath?.trim() ? [evidencePath.trim()] : [],
    inputFingerprint: visualReviewInputFingerprint(storyboard),
  };
}

function stableSerialize(value: unknown) {
  return JSON.stringify(value, (_key, nested) => {
    if (!nested || typeof nested !== "object" || Array.isArray(nested)) return nested;
    return Object.fromEntries(Object.entries(nested).sort(([left], [right]) => left.localeCompare(right)));
  });
}

function compactNullishFields<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, nested]) => nested != null));
}
