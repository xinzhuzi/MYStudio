// 三采参考槽的去重与装配(1208 用户裁定「同一张参考图只能占一个参考位,不能占多个」,按 bug 改;
// 自 h3-shot-video-workflow.ts 的 buildShotH3SancaiApiWorkflow 拆出——组装器行数封顶棘轮)。
//
// 改前做法(已废):参考槽 11–18 八个全填满——首帧臂全填分镜帧(与节点 1 九个图片入口是同一张图),
//   参考图臂余槽拿分镜帧补位;依据是 1113 的 Win 实弹同图多槽先例。
// 现行规则:参考图先按图名去重(与主图或前一张参考同名即弃),留下的按序装进参考槽;
//   没用到的槽整槽摘除——LoadImage 节点删除,全图指向它的连线输入口一并删除(不留悬空输入)。
//   首帧臂不吃参考,等价于零张参考,于是只剩节点 1。
// 模板不动(参考槽照旧全在模板里),摘槽只在组装期做;引擎 MiniMaxH3ReferenceToVideo.ref_images
//   是可选自增组(min=0),画布直开链与发车器探针只带一张参考出片是既有先例。
//
// 叶子模块——只依赖 h3-workflow-shared;槽号表由组装器传入,避免 import 环。

import { type ApiGraph, getApiNode } from "./h3-workflow-shared";

/** 参考图去重:与主图或前一张参考同名的参考弃用;先截到槽数,再按异图预算(主图+参考 ≤ distinctLimit)
 *  截尾。返回的都互不同名,也不与主图同名。 */
export function dedupeSancaiRefs<T extends { imageName: string }>(
  refs: readonly T[] | undefined,
  frameName: string,
  slotCount: number,
  distinctLimit = 8,
): T[] {
  const seen = new Set<string>([frameName]);
  const kept: T[] = [];
  for (const ref of (refs ?? []).slice(0, slotCount)) {
    if (seen.has(ref.imageName)) continue; // 同一张图只占一个参考位(改前:重复的照留,只是不占预算)
    if (seen.size >= distinctLimit) continue; // 异图预算已满,截参考尾(与改前同)
    seen.add(ref.imageName);
    kept.push(ref);
  }
  return kept;
}

/** 把参考按序装进参考槽(slotIds[0] 是 1 号槽);没用到的槽整槽摘除:LoadImage 节点删除,
 *  全图指向它的连线输入口一并删除(只认连线数组——首元素是节点号的数组;标量与字符串值不动)。
 *  refs 传空数组＝参考槽全摘。要写名与要摘的槽都先过 getApiNode:槽号在图里不是 LoadImage 即抛模板漂移错。 */
export function applySancaiRefSlots(
  apiGraph: ApiGraph,
  slotIds: readonly number[],
  refs: readonly { imageName: string }[],
): void {
  const removed = new Set<string>();
  slotIds.forEach((nodeId, position) => {
    const id = String(nodeId);
    const node = getApiNode(apiGraph, id, "LoadImage");
    const ref = refs[position];
    if (ref) {
      node.inputs.image = ref.imageName;
      return;
    }
    delete apiGraph[id];
    removed.add(id);
  });
  if (removed.size === 0) return;
  for (const node of Object.values(apiGraph)) {
    for (const [slot, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value) && typeof value[0] === "string" && removed.has(value[0])) delete node.inputs[slot];
    }
  }
}
