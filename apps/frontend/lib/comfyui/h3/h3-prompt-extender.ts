// 提示词扩写段(Gemma4 PE;12-07-h3-gemma4-pe-graft 阶段二):三采 API 图与画布克隆上的开关装配。
// 段的节点、接线、模板文字真源 = h3-single-shot-template{.api,}.json(生成器
// build/scripts/h3_pe_segment_build.py);本件只做「开/关」两态装配,不自造节点。
//
// 关(调用方不传 promptExtend 时;App 两个入口自 1209 起缺省传开,见 H3_PROMPT_EXTEND_DEFAULT):整段摘除,
//   三个条件节点的 prompt 回接节点 21——API 图与扩写段入模板之前逐键相同。
//   模板出厂「扩写开」,而引擎提交时会校验每一个连着的加载器:引擎缺扩写器权重时连「扩写关」
//   都会被拒单,所以关态必须整段摘除,不能只拨开关。
// 开:按臂定模板与图数(App 模板极性:1061 真 = 首帧臂,与仓库画布件相反)——
//   首帧臂:只看主图 = 首帧模板(推导件);带尾帧 = 首尾帧模板(官方原文),图 2 = 尾帧。
//   参考图臂:参考图模板(官方原文),图数 = 主图 + 按序参考;引用块随图数现装
//   (1 张 = 推导件,3 张 = 官方原文,2 张 = 同一算式)。官方引用块只到 3 张,
//   所以扩写器最多看 3 张(主图 + 前两张参考);出片的参考图槽不受此限。
//
// 画幅实参:模板里宽高比取自画幅节点 53 的两个出口;三采组装器删 53(阶梯直填),所以开态由
//   组装器把一采的实际宽高直接写进两个表达式节点。
//
// 时效(1207 Windows RTX PRO 4000 实测):扩写节点热态 71~179 秒(参考图模板长,更慢),
//   冷装权重第一单 195 秒;两段拆链的段间 /free 会卸权重,所以每镜都按冷装留预算。

import { type ApiGraph, type WorkflowNode, setFirstWidget, setNamedWidget } from "./h3-workflow-shared";

/** API 图里的扩写段节点(两个预览与说明只在画布件里,不进 API 面;「扩写状态」6038 是第三个预览,
 *  它挂在「提示词选择」6032 下游、扩写关时不会反过来拉起扩写器,所以进 API 面)。1210 起发车链不再读 6038:
 *  空稿在发车前就停了(见 h3-sancai-prompt-extender.ts),这个节点留在图里只是比对的留痕。 */
export const PE_NODE_IDS = ["6002", "6003", "6004", "6005", "6006", "6007", "6008", "6009", "6010",
  "6011", "6012", "6013", "6014", "6021", "6022", "6025", "6026", "6031", "6032", "6033", "6034",
  "6035", "6036", "6037", "6038"] as const;

export const PE_EMPTY_DRAFT_PAUSED = "扩写稿是空的,已暂停出片(这一镜没有出片)";

/** 扩写稿是空的(1210 用户令「扩写出现空稿时,立即暂停执行」):这一镜停在这里、不出片——此前是换成原提示词接着出片。
 *  发车链在拿到扩写稿的那一步抛它;批量循环认出它就把批量停在这一镜,单镜重生成由按钮把话报给用户。 */
export class PeEmptyDraftPausedError extends Error {
  constructor() {
    super(PE_EMPTY_DRAFT_PAUSED);
    this.name = "PeEmptyDraftPausedError";
  }
}

/** 「出视频前扩写提示词」开关在界面上的叫法(与制作台页重生成按钮的悬停说明同一句;开关在画布节点菜单里)。 */
const PE_SWITCH_HINT = "出视频前扩写提示词";

/** 镜序列表文案(两位镜序,空格分隔;空清单=空串)。 */
export function peShotList(shotIndexes: ReadonlyArray<number> = []): string {
  return shotIndexes.map((index) => String(index).padStart(2, "0")).join(" S");
}

/** 批量出片停在某一镜时的提示(done = 停之前这一批已出片的镜数):说清停在哪一镜、为什么停、批量怎么了、怎么接着出、
 *  这一镜怎么办。扩写器固定种子,同一输入必复现——这一镜带着扩写再发一次还是空稿。 */
export function pePausedBatchToastMessage(shotIndex: number, done = 0): string {
  const produced = done > 0 ? `,已出片 ${done} 镜待审` : "";
  return `S${peShotList([shotIndex])} 扩写稿是空的,批量已停在这一镜(这一镜没有出片)${produced};再点一次出片会跳过这一镜、从后面的镜头接着出;这一镜可在关掉「${PE_SWITCH_HINT}」后单独重生成`;
}

/** 单镜重生成遇到空稿时的提示:单镜没有批量可停,只说这一镜没出片、怎么办。 */
export function pePausedSingleToastMessage(shotIndex: number): string {
  return `S${peShotList([shotIndex])} 扩写稿是空的,这一镜没有出片;可在关掉「${PE_SWITCH_HINT}」后重试`;
}

/** 本件里要人多看一眼的几句提示停留多久(毫秒;停住两句、退回原文、缺权重)。应用里的提示缺省只停 4 秒,这几句短则
 *  三十来个字、长则九十多个字,4 秒读不完就没了;停住更是要人来处理的事(这一镜得关掉扩写再单独重生成),所以多留
 *  一会儿(鼠标悬在提示上时计时暂停,提示组件自带)。事后要查各有日志(操作号 h3-prompt-paused- /
 *  h3-prompt-fallback- / h3-prompt-extender-weight-missing-)。 */
export const PE_NOTICE_TOAST_DURATION_MS = 20_000;

/** 退回原提示词的提示文案(1210 起只剩「扩写稿与分段计划对不上」;空稿改成立即暂停,见 PeEmptyDraftPausedError):
 *  单镜重生成不带镜序;批量出片批末提示一次,列出回退的镜序。 */
export function peFallbackToastMessage(shotIndexes: ReadonlyArray<number> = []): string {
  const listed = peShotList(shotIndexes);
  return `扩写稿与分段计划对不上,已自动改用原提示词出片${listed ? `:S${listed}` : ""}`;
}

/** 发车前查到引擎上没有扩写器权重、已按扩写关出片的提示文案(镜序口径同上)。 */
export function peWeightMissingToastMessage(shotIndexes: ReadonlyArray<number>, weight: string): string {
  const listed = peShotList(shotIndexes);
  return `引擎里没有扩写器权重 ${weight},已按扩写关出片${listed ? `:S${listed}` : ""}`;
}

/** 扩写器最多看的图数(官方引用块上限)。 */
export const PE_MAX_PICTURES = 3;

/** 段A 扩写预算秒(冷装权重 195 秒 + 参考图模板 179 秒,留余量)。 */
export const PE_STAGE_A_BUDGET_S = 600;

/** App 侧「出视频前扩写提示词」的缺省(1209 用户令「默认打开扩写」;此前缺省关):舞台节点出片与
 *  Studio 批量出片共用的那个开关的初值、分镜直开单镜画布(三采配方)的扩写开关,都取它;
 *  制作台页单镜重生成读的是同一个开关(1209 起开关值住 stores/studio/storyboard-h3-video-host-store,
 *  仓初值也取它)。
 *  在役画布件 单镜.json 的扩写开关出厂就是开。引擎缺扩写器权重时开态会被拒单,那时在画布
 *  「更多」菜单里拨关(关态整段摘除)。 */
export const H3_PROMPT_EXTEND_DEFAULT = true;

const PE_PROMPT_TARGETS = ["2002", "2001", "3031"] as const;

/** 引用块文字:n 张图。1 张与 3 张分别等于模板里的推导件(6025)与官方原文(6026)。 */
export function buildPeReferencesBlock(pictures: number): string {
  if (!Number.isInteger(pictures) || pictures < 1 || pictures > PE_MAX_PICTURES) {
    throw new Error(`提示词扩写:引用图数须为 1~${PE_MAX_PICTURES} 的整数,实得 ${pictures}`);
  }
  const lines = Array.from({ length: pictures }, (_, index) => `<Picture ${index + 1}>: supplied as image ${index + 1} above.\n`);
  return "<|image><|image|><image|>".repeat(pictures) + "Ordered MiniMax-H3 references:\n" + lines.join("")
    + "\nRewrite request:\ntask: REF2AV\n";
}

function peNode(graph: ApiGraph, id: string, classType: string) {
  const node = graph[id];
  if (!node || node.class_type !== classType) {
    throw new Error(`h3-single-shot-template.api.json drift: 提示词扩写节点 ${id} 应为 ${classType}`);
  }
  return node;
}

/** 关:整段摘除,三个条件节点的 prompt 回接节点 21。 */
export function stripPromptExtender(graph: ApiGraph): void {
  for (const id of PE_NODE_IDS) delete graph[id];
  for (const target of PE_PROMPT_TARGETS) {
    const node = graph[target];
    if (!node) throw new Error(`h3-single-shot-template.api.json drift: 节点 ${target} 缺失`);
    node.inputs.prompt = ["21", 0];
  }
}

/** 扩写段里连到已不在图内的节点的输入口整口删掉(引擎前端同款清理:不执行的节点不进
 *  提示词,连到它的口由前端删除)。只清扩写段,别处的悬空仍由组装器的防悬空门报错。 */
function pruneExtenderInputs(graph: ApiGraph): void {
  for (const id of PE_NODE_IDS) {
    const node = graph[id];
    if (!node) continue;
    for (const [slot, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && !(value[0] in graph)) {
        delete node.inputs[slot];
      }
    }
  }
}

export interface PeOptions {
  /** true = 参考图臂;false = 首帧臂 */
  r2v: boolean;
  /** 扩写器看的图数:首帧臂 = 1 + 有尾帧;参考图臂 = 1 + 实际供给的参考数 */
  pictures: number;
  /** 一采实际宽高(画幅节点 53 已被组装器删除,宽高比由这两个数给) */
  width: number;
  height: number;
}

/** 开:按臂与图数置位。调用前组装器已做完节点删减(尾帧/参考视频)。 */
export function applyPromptExtender(graph: ApiGraph, opts: PeOptions): void {
  if (!Number.isFinite(opts.pictures) || opts.pictures < 1) {
    throw new Error(`提示词扩写:图数须 ≥ 1,实得 ${opts.pictures}`);
  }
  const pictures = Math.min(PE_MAX_PICTURES, Math.trunc(opts.pictures));
  peNode(graph, "6031", "PrimitiveBoolean").inputs.value = true;
  peNode(graph, "6008", "PrimitiveBoolean").inputs.value = pictures >= 2;
  peNode(graph, "6003", "ComfyMathExpression").inputs["values.a"] = opts.width;
  peNode(graph, "6003", "ComfyMathExpression").inputs["values.b"] = opts.height;
  peNode(graph, "6004", "ComfyMathExpression").inputs["values.a"] = opts.width;
  peNode(graph, "6004", "ComfyMathExpression").inputs["values.b"] = opts.height;
  const extender = peNode(graph, "6022", "TextGenerateV2");
  if (opts.r2v) {
    if (pictures === 2) {
      peNode(graph, "6026", "StringFormat").inputs.f_string = buildPeReferencesBlock(2); // 官方没有两行版
      delete extender.inputs["images.image3"];
    }
  } else if (pictures < 2) {
    delete extender.inputs["images.image2"]; // 无尾帧:组装器已摘节点 31
  }
  pruneExtenderInputs(graph);
}

/** 画布克隆同态(1207;1208 晚补关态):记账界面图里的两个开关随本次派发置位,模式开关 1061 按臂置位、
 *  有尾帧时激活节点 31——开态与关态一样做(执行图在两种状态下都按臂置 1061、有尾帧就带节点 31)。
 *  这张模板真=首帧臂,与 API 组装器同一口径;不置的话参考图臂的记账界面图里模板族、图 2 来源都走首帧族,
 *  回收后在画布里打开看到的不是实际跑的那条臂。
 *  state.r2v 为真且图数为 2 时,界面图跟执行图走:引用块换成两行版、扩写节点的图 3 口拆线——只属开态,
 *  关态的执行图整段摘除了扩写段。 */
export function setCanvasPromptExtender(
  ui: Record<string, unknown>,
  state: { on: boolean; pictures: number; endFrame?: string; r2v?: boolean },
): void {
  const nodes = (ui.nodes as WorkflowNode[] | undefined) ?? [];
  const byId = (id: number) => nodes.find((node) => node.id === id);
  const extenderSwitch = byId(6031);
  const shapeSwitch = byId(6008);
  if (!extenderSwitch || !shapeSwitch || !byId(6032)) {
    throw new Error("h3-single-shot-template.json drift: 提示词扩写段缺失");
  }
  setFirstWidget(extenderSwitch, state.on);
  setFirstWidget(shapeSwitch, state.on && state.pictures >= 2);
  if (typeof state.r2v !== "boolean") throw new Error("setCanvasPromptExtender: 需要臂别 r2v(开态与关态都要置模式开关,不静默按首帧臂)");
  const modeSwitch = byId(1061);
  if (!modeSwitch) throw new Error("h3-single-shot-template.json drift: 模式开关 1061 缺失");
  setFirstWidget(modeSwitch, !state.r2v);
  const endFrame = byId(31);
  if (state.endFrame && endFrame) {
    setFirstWidget(endFrame, state.endFrame);
    setNamedWidget(endFrame, "image", state.endFrame);
    endFrame.mode = 0;
  }
  if (state.on && state.r2v === true && state.pictures === 2) {
    // 主图 + 一张参考:官方没有两行版引用块,执行图现装;界面图同文,图 3 口拆线(此形态下没有第三张图)
    const block = byId(6026);
    const extender = byId(6022);
    if (!block || !extender) {
      throw new Error("h3-single-shot-template.json drift: 引用块 6026 或扩写节点 6022 缺失");
    }
    setFirstWidget(block, buildPeReferencesBlock(2));
    (block as WorkflowNode & { title?: string }).title = "扩写·引用块·2 张(同算式现装)";
    detachCanvasInput(ui, extender, "images.image3");
  }
}

/** 拆掉界面图里某节点一个输入口的连线:连线表、起点出口登记、终点入口登记三处同步
 *  (引擎前端载入画布以连线表为准,只清入口登记会被连线表接回去)。
 *  入口本来就没连线=无事可做;登记着连线号却在连线表对不上=模板漂移,抛错不静默放过。 */
function detachCanvasInput(ui: Record<string, unknown>, node: WorkflowNode, inputName: string): void {
  const slots = node.inputs ?? [];
  const slotIndex = slots.findIndex((slot) => slot.name === inputName);
  const entry = slots[slotIndex];
  const linkId = entry?.link;
  if (entry) entry.link = null;
  if (typeof linkId !== "number") return;
  const rows = ui.links as unknown[][] | undefined;
  // 连线行 = [连线号, 起点节点, 起点出口序号, 终点节点, 终点入口序号, 类型]
  const row = Array.isArray(rows) ? rows.find((item) => item[0] === linkId) : undefined;
  if (!rows || !row || row[3] !== node.id || row[4] !== slotIndex) {
    throw new Error(`h3-single-shot-template.json drift: 连线 ${linkId} 不是节点 ${node.id} 的 ${inputName} 口`);
  }
  ui.links = rows.filter((item) => item !== row);
  const origin = ((ui.nodes as WorkflowNode[] | undefined) ?? []).find((item) => item.id === row[1]);
  const registered = origin?.outputs?.[Number(row[2])]?.links;
  if (!origin || !Array.isArray(registered) || !registered.includes(linkId)) {
    throw new Error(`h3-single-shot-template.json drift: 连线 ${linkId} 的起点出口没有登记它`);
  }
  origin.outputs![Number(row[2])]!.links = registered.filter((id) => id !== linkId);
}
