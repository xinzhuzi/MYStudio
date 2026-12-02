// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 画布内图片人审的宿主钩体(1201 第三期 T2/R6;F-8 1202 晚整改:从 components/panels/studio/
 * index.tsx 的 onStoryboardReview 钩里抽成可注入函数——此前钩体只有源码串契约、零行为例)。
 * 同轮抽出的还有画布内文档编辑保存的宿主钩体(第三期 T3/R7,runCanvasStageDocSave:取件→
 * 校验项目章→既有三型保存管线),纪律同下。
 *
 * 链路=用户本人在画布详情浮层点「通过/驳回」→ 页面暂存结构化载荷(/comfy/bridge/stage/review)
 * → 桥动作 storyboard-review(note=saveId)→ 本函数:取件(取件即吊销=暂存件是唯一中间面)→
 * 核暂存件身份===当前项目章(防件与动作错位)→ 镜须在当前章分镜 → 形状校验 → 读分镜图源
 * (storyboardImageSource,与人审门同一判据)存盘字节 → 写入口(指纹=存盘原图字节,不是画布缩略图)。
 *
 * 纪律:
 *  - 「仅用户本人点击生效」(1126 令):本函数只经桥动作消费映射触达(ComfyCanvasStudio
 *    handlerFor → index.tsx 钩),无轮询/定时/订阅/自动调用路径;本件零定时器。
 *  - 图片级人审唯一写入口由 index.tsx 以回调注入(write)——调用方白名单测试钉在
 *    ComfyCanvasStudio.test.tsx;本件不出现该入口名、零直写 store。
 *  - 外部依赖全可注入(sidecar 请求/图源判据/读盘字节/写入口)=纯逻辑,可机器例。
 */
import type { StoryboardItem } from "@/types/studio";
// 1202 晚整改 F-8:T3 文档保存钩体同轮抽出(此前也只有源码串契约、零行为例)
import { isWorkflowNodeDocumentKind } from "@/lib/studio/workflow-node-document-text";
import { resolveProductionEpisodeId } from "@/lib/studio/workflow-helpers";
import { useStudioStore } from "@/stores/studio/studio-store";
import { saveWorkflowNodeDocument } from "./useWorkflowNodeEditor";

/** sidecar 暂存请求面(=comfySidecarRequest 的结构子型;测试注入替身) */
export type StageStashRequest = <T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  options?: { query?: Record<string, string> },
) => Promise<T>;

/** 人审写入口的入参(store 图片级人审唯一写入口的 input 形状) */
export interface CanvasReviewWriteInput {
  status: "approved" | "rejected";
  singleAppearancePassed: boolean;
  reasons: string[];
  imageBase64: string;
  evidencePath?: string;
}

/** 本函数需要的最小分镜形状(图源判据只读 mediaRef/keyframes) */
export type ReviewShot = Pick<StoryboardItem, "id" | "mediaRef" | "keyframes">;

export interface CanvasStoryboardReviewInput {
  /** 动作 note=页面暂存 saveId */
  saveId: string;
  /** sidecar 暂存请求(comfySidecarRequest) */
  request: StageStashRequest;
  /** 当前项目/生产章 */
  projectId: string;
  episodeId: string;
  /** 当前章分镜 */
  storyboards: readonly ReviewShot[];
  /** 分镜图源判据(storyboardImageSource) */
  imageSource: (shot: ReviewShot) => string | undefined;
  /** 读图字节(readStoryboardImageB64) */
  readImage: (source: string) => Promise<string>;
  /** 图片级人审唯一写入口(由 index.tsx 注入) */
  write: (shotId: string, input: CanvasReviewWriteInput) => Promise<void>;
}

interface ReviewStash {
  projectId?: unknown;
  episodeId?: unknown;
  shotId?: unknown;
  status?: unknown;
  singleAppearancePassed?: unknown;
  reasons?: unknown;
}

/**
 * 画布内图片人审的宿主半边(取件→校验→读盘→写入口)。任一校验不过即抛可读 Error
 * (经动作结果环原样回显画布,不静默);抛错时零读盘零写入。
 */
export async function runCanvasStoryboardReview(input: CanvasStoryboardReviewInput): Promise<void> {
  const stash = await input.request<ReviewStash>("GET", "/comfy/bridge/stage/review", { query: { saveId: input.saveId } });
  const projectId = input.projectId ?? "";
  const episodeId = input.episodeId;
  // 消费腿已按 origin 拦过异项目/异章动作;此处再核暂存件身份===当前项目章(防件与动作错位)
  if (stash.projectId !== projectId || stash.episodeId !== episodeId) {
    throw new Error(`人审暂存件的项目/章节与当前不一致(件:${String(stash.projectId)}/${String(stash.episodeId)};`
      + `当前:${projectId}/${episodeId}),已拒绝`);
  }
  const shot = input.storyboards.find((item) => item.id === stash.shotId);
  if (!shot) throw new Error(`镜 ${String(stash.shotId)} 不在当前章分镜(章/分片换代?请重开工作流)`);
  if (stash.status !== "approved" && stash.status !== "rejected") throw new Error("人审暂存件 status 无效");
  if (typeof stash.singleAppearancePassed !== "boolean"
    || !Array.isArray(stash.reasons) || !stash.reasons.every((reason) => typeof reason === "string")) {
    throw new Error("人审暂存件形状无效(勾选/原因)");
  }
  const source = input.imageSource(shot);
  if (!source) throw new Error(`镜 ${shot.id} 没有可人审的分镜图`);
  const imageBase64 = await input.readImage(source);
  await input.write(shot.id, {
    status: stash.status,
    singleAppearancePassed: stash.singleAppearancePassed,
    reasons: stash.reasons,
    imageBase64,
    evidencePath: source,
  });
}

/** 文档保存所需的最小宿主依赖面(=index.tsx 钩里现成的几样;测试注入替身) */
export interface CanvasStageDocSaveInput {
  /** 动作 note=页面暂存 saveId */
  saveId: string;
  /** sidecar 暂存请求(comfySidecarRequest) */
  request: StageStashRequest;
  /** 当前项目 / 生产章 */
  projectId: string;
  productionEpisodeId: string;
  /** 既有三型保存管线的落库依赖(App 编辑浮层同款) */
  saveAgentWorkData: Parameters<typeof saveWorkflowNodeDocument>[0]["saveAgentWorkData"];
  saveScriptPlan: Parameters<typeof saveWorkflowNodeDocument>[0]["saveScriptPlan"];
  /** 章定位用的 store 快照(缺省=当前 store;测试注入替身) */
  store?: Parameters<typeof resolveProductionEpisodeId>[0];
}

interface DocStash {
  projectId?: unknown;
  episodeId?: unknown;
  stageKey?: unknown;
  text?: unknown;
}

/**
 * 画布内文档编辑保存的宿主半边(1201 第三期 T3/R7;U-P8①):取件(取件即吊销=暂存件是唯一
 * 中间面)→ 校验项目/章与当前一致 → 既有三型保存管线 saveWorkflowNodeDocument(与 App 编辑
 * 浮层同一函数:scriptPlan 结构审计不过即拦、分镜表校验不过禁存;画布来源的 JSON 输入可读拒绝)。
 * 任一校验不过即抛可读 Error(经动作结果环原样回显画布,不静默);抛错时零落库。
 */
export async function runCanvasStageDocSave(input: CanvasStageDocSaveInput): Promise<void> {
  const stash = await input.request<DocStash>("GET", "/comfy/bridge/stage/doc", { query: { saveId: input.saveId } });
  const projectId = input.projectId ?? "";
  if (!projectId) throw new Error("请先选择项目，再保存章节 JSON");
  // 章身份与 App 编辑器同口径(D6:定位不了=抛错现形,不猜章)
  const episodeId = resolveProductionEpisodeId(input.store ?? useStudioStore.getState(), input.productionEpisodeId);
  if (stash.projectId !== projectId || stash.episodeId !== episodeId) {
    throw new Error(`文档暂存件的项目/章节与当前不一致(件:${String(stash.projectId)}/${String(stash.episodeId)};`
      + `当前:${projectId}/${episodeId}),已拒绝`);
  }
  if (!isWorkflowNodeDocumentKind(stash.stageKey)) throw new Error("文档暂存件 stageKey 无效(非可写文档型)");
  if (typeof stash.text !== "string") throw new Error("文档暂存件 text 无效");
  await saveWorkflowNodeDocument({
    kind: stash.stageKey,
    text: stash.text,
    episodeId,
    projectId,
    saveAgentWorkData: input.saveAgentWorkData,
    saveScriptPlan: input.saveScriptPlan,
    source: "canvas",
  });
}
