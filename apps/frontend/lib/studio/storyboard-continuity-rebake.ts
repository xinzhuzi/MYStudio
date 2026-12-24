/**
 * 「沿用现有画面」(任务 12-24-storyboard-reuse-picture-rebake)。
 *
 * 分镜表增量保存对有产出的镜「改任何一格都标过期」,文本层变了还把连续性状态与
 * 引用清单两层清掉,原先只有重新出图才能重建——改一处站位措辞、修一句提示词里的
 * 禁指代词,代价是整镜重出图、重人审、重出视频。而连续性审计的报错文案原本写着
 * 「②在 App 内重烘该镜连续性指纹」,代码里一直没有对应动作(1224 下午该文案已改成
 * 点名本按钮,见 visual-continuity.ts 的 prompt.anaphora)。
 *
 * 本件两步,都是纯函数:
 *  - `stashSupersededContinuity`:表保存清两层的那一刻,把被清的那一份连同当时分镜
 *    文字说的「谁在场、在哪、带什么道具」留在镜上(底档)。做出现在这张图的图片
 *    工作流多半已不在(1224 只读核对:第一章 19 镜只剩 1 镜),所以不能从工作流
 *    重建,只能在这一刻留底。
 *  - `reuseStoryboardPicture`:人点「沿用现有画面」后,拿底档加当前分镜语义重烘
 *    连续性状态与指纹、清过期、视觉审核回待审。画面换过,或出镜阵容、场景视角、
 *    道具跟底档记的对不上,就拒绝——画面里多不出一个人,审核检查项又是按连续性
 *    层里的角色列的,漏了就没人看得到。
 *
 * 边界:不自动批准、不自动执行;图片人审记录不动(图字节没变);不改任何门。
 */
import type {
  ShotContinuityCharacterState,
  ShotContinuityState,
  StoryboardItem,
  StoryboardShotSemantics,
  StoryboardSupersededContinuity,
  StoryboardSupersededRoster,
  StoryboardVisibleCharacterSemantic,
} from "@/types/studio-storyboard-types";
import { entityNameMatches } from "./image-workflow/continuity-landing";
import { storyboardHasOutput } from "./storyboard-item-diff";
import { storyboardImageSource } from "./storyboard-image-review-gate";
import { storyboardSourceFingerprint } from "@/stores/studio/studio-store-continuity-helpers";
import { storyboardShotSemanticsFingerprint, visualContinuityFingerprint } from "./visual-continuity";

/** 沿用之后视觉审核回待审的原因(落进审核记录,面板「当前审核状态」里看得到)。 */
export const STORYBOARD_REUSE_PICTURE_REVIEW_REASON = "已沿用现有画面并重烘连续性指纹，必须重新审核";

type StashPrevious = Pick<
  StoryboardItem,
  "continuityState" | "orderedReferenceManifest" | "outputVersion" | "mediaRef" | "keyframes" | "shotSemantics" | "supersededContinuity"
>;
type StashNext = Pick<StoryboardItem, "mediaRef" | "audioRef" | "imageWorkflowId" | "imageWorkflowNodeId">;

function rosterOf(semantics: StoryboardShotSemantics): StoryboardSupersededRoster {
  return {
    visibleCharacterNames: (semantics.visibleCharacters ?? []).map((character) => String(character.name ?? "")),
    personFree: semantics.personFree === true,
    sceneViewpointId: String(semantics.sceneViewpointId ?? ""),
    visiblePropNames: (semantics.visibleProps ?? []).map((prop) => String(prop.name ?? "")),
  };
}

/**
 * 表保存清两层时调用:有产出、有分镜图才留底(没产出的镜反正要重新出图;只有配音
 * 或工作流编号的镜底档永远用不上);缺改动前逐镜语义的不留(沿用时没得比对)。
 * 上一层早已清掉的(只剩旧底档)保留最早那份,不拿新底档覆盖。
 */
export function stashSupersededContinuity(previous: StashPrevious, next: StashNext, reason: string): StoryboardSupersededContinuity | undefined {
  const imagePath = storyboardImageSource(previous);
  if (!storyboardHasOutput(next) || !previous.continuityState || !previous.shotSemantics || !imagePath) {
    return previous.supersededContinuity;
  }
  return {
    continuityState: previous.continuityState,
    orderedReferenceManifest: previous.orderedReferenceManifest,
    roster: rosterOf(previous.shotSemantics),
    outputVersion: previous.outputVersion,
    imagePath,
    reason,
    at: Date.now(),
  };
}

/** 两个名单是否指同一批实体:名字经 entityNameMatches 一对一配对,顺序不计。 */
function sameRoster(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const remaining = [...right];
  return left.every((name) => {
    const hit = remaining.findIndex((candidate) => candidate === name || entityNameMatches(name, candidate));
    if (hit < 0) return false;
    remaining.splice(hit, 1);
    return true;
  });
}

/** 当前逐镜语义与底档记的逐项比对:变了就抛错说明是哪一项。 */
function assertRosterUnchanged(storyboard: StoryboardItem, superseded: StoryboardSupersededContinuity): void {
  const roster = superseded.roster;
  const semantics = storyboard.shotSemantics!;
  const characters = (semantics.visibleCharacters ?? []).map((character) => String(character.name ?? ""));
  if (roster.personFree !== (semantics.personFree === true) || !sameRoster(roster.visibleCharacterNames, characters)) {
    throw new Error(`分镜 ${storyboard.id} 的出镜阵容变了（多了人、少了人或改成空镜），与现有画面不符，不能沿用`);
  }
  if (roster.sceneViewpointId !== String(semantics.sceneViewpointId ?? "")) {
    throw new Error(`分镜 ${storyboard.id} 的场景或视角变了，与现有画面不符，不能沿用`);
  }
  if (!sameRoster(roster.visiblePropNames, (semantics.visibleProps ?? []).map((prop) => String(prop.name ?? "")))) {
    throw new Error(`分镜 ${storyboard.id} 的道具变了，与现有画面不符，不能沿用`);
  }
}

/**
 * 底档里入了连续性层的角色对回当前出镜语义:名字经引用清单的资产名桥接,与生图落库
 * 时同一套匹配规则;一条出镜语义只许对上一个角色(一对一)。
 */
function overlayCharacters(
  storyboardId: string,
  superseded: StoryboardSupersededContinuity,
  visible: StoryboardVisibleCharacterSemantic[],
): ShotContinuityCharacterState[] {
  const taken = new Set<StoryboardVisibleCharacterSemantic>();
  return superseded.continuityState.characters.map((character) => {
    const referenceName = superseded.orderedReferenceManifest?.find(
      (reference) => reference.assetId === character.characterId,
    )?.assetName;
    const match = referenceName
      ? visible.find((candidate) => !taken.has(candidate) && entityNameMatches(String(candidate.name ?? ""), referenceName))
      : undefined;
    if (!match) {
      throw new Error(`分镜 ${storyboardId} 的角色 ${character.characterId} 在当前出镜语义里对不上（名称变了），不能沿用画面，请重新出图`);
    }
    taken.add(match);
    return {
      characterId: character.characterId,
      versionId: character.versionId,
      position: String(match.position ?? ""),
      orientation: String(match.orientation ?? ""),
      actionIn: String(match.actionIn ?? ""),
      actionOut: String(match.actionOut ?? ""),
    };
  });
}

/** 面板要不要给这一镜「沿用现有画面」:过期;或不过期但连续性层没了、底档还在。 */
export function storyboardOffersPictureReuse(
  storyboard: Pick<StoryboardItem, "stale" | "continuityState" | "supersededContinuity">,
): boolean {
  return storyboard.stale === true || (Boolean(storyboard.supersededContinuity) && !storyboard.continuityState);
}

/**
 * 人点「沿用现有画面」:底档加当前分镜语义重建连续性状态(角色的站位、朝向、入出镜
 * 动作取当前语义;组号、前序镜、场景版本、引用清单不变),重烘两道指纹,重存来源
 * 指纹,清过期,视觉审核回待审。拒绝时抛错说明原因,调用方据此零写。
 */
export function reuseStoryboardPicture(storyboard: StoryboardItem): StoryboardItem {
  const superseded = storyboard.supersededContinuity;
  if (!storyboard.stale && storyboard.continuityState) throw new Error(`分镜 ${storyboard.id} 未过期，不需要沿用画面`);
  if (!superseded) throw new Error(`分镜 ${storyboard.id} 没有可沿用的底档，只能重新出图`);
  if (!storyboard.shotSemantics) throw new Error(`分镜 ${storyboard.id} 缺少当前逐镜语义，不能沿用画面`);
  if (!superseded.imagePath || storyboardImageSource(storyboard) !== superseded.imagePath) {
    throw new Error(`分镜 ${storyboard.id} 的画面已经换过，不能沿用`);
  }
  if (superseded.continuityState.characters.length > 0 && !superseded.orderedReferenceManifest?.length) {
    throw new Error(`分镜 ${storyboard.id} 的底档缺引用清单，不能沿用画面，请重新出图`);
  }
  assertRosterUnchanged(storyboard, superseded);
  const characters = overlayCharacters(storyboard.id, superseded, storyboard.shotSemantics.visibleCharacters ?? []);
  // worldAnchor / dialogueCueId / dialogueText 是按改动前的文字记的可选记载,现行链路里
  // 没有代码重算它们(只有旧回填数据带):不带回,免得台词改了之后旧台词还挂在连续性
  // 层上被视频质检读走。
  const { worldAnchor: _worldAnchor, dialogueCueId: _dialogueCueId, dialogueText: _dialogueText, ...carried } = superseded.continuityState;
  const continuityState: ShotContinuityState = {
    ...carried,
    actionIn: String(storyboard.shotSemantics.actionIn ?? characters[0]?.actionIn ?? ""),
    actionOut: String(storyboard.shotSemantics.actionOut ?? characters[characters.length - 1]?.actionOut ?? ""),
    characters,
    sourceSemanticsFingerprint: storyboardShotSemanticsFingerprint(storyboard.shotSemantics),
    inputFingerprint: "",
  };
  const orderedReferenceManifest = superseded.orderedReferenceManifest;
  continuityState.inputFingerprint = visualContinuityFingerprint({
    prompt: storyboard.prompt,
    orderedReferenceManifest,
    continuityState,
  });
  const next: StoryboardItem = {
    ...storyboard,
    orderedReferenceManifest,
    continuityState,
    supersededContinuity: undefined,
    stale: false,
    staleReason: undefined,
    staleSince: undefined,
    visualReview: storyboard.visualReview
      ? { ...storyboard.visualReview, status: "pending", reasons: [STORYBOARD_REUSE_PICTURE_REVIEW_REASON] }
      : storyboard.visualReview,
  };
  return { ...next, sourceFingerprint: storyboardSourceFingerprint(next) };
}
