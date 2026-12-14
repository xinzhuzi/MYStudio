// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 详情浮层·纯函数断言(stage-ui/detail,1115 详情入 ComfyUI)。
 * 跑法:node --test apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs
 * (后缀必须是 .mjs:引擎前端会把扩展目录下的 .js 当插件脚本加载,测试件一被加载就报错;同目录惯例见 web/*.test.mjs)
 * (node --test my_nodes/web 目录扫描亦收入)
 *
 * 机器钉面(方案 D1/D3/D4 分档如实):
 * - resolveDetailRequest 四模式分派(chapterShots/shot/asset/workbench)+
 *   真文档型(script)不进浮层;
 * - chapterListHTML/shotHTML/assetHTML/workbenchHTML 关键字段与
 *   data-act/data-shot-id/data-asset-name 属性在案(「点出详情」入口钉);
 * - alignShotId 旧行对齐:数符→id,数不符→null(禁错开镜);
 * - D3 属性钉:storyboard-table/storyboard-panel/assets 三型渲染 HTML 含
 *   点击属性(模块直 import,ESM 纯渲染零 DOM);
 * - D4/D5 源码契约钉:stage-node.js(pointer-events 规则串/HINTS_ITEMS
 *   退役/9999 渲染器在案)——stage-node 顶层 import /scripts/app.js 不可
 *   直跑,故走源码串断言(sidebar_shots_panel 同款口径)。
 * 浮层开合/遮罩关闭/wireActions 双入口实点=手验清单,非机器钉(记档)。
 *
 * 双 runner 适配(同 open-receipt.test.mjs 头注口径):VT 全量默认 glob
 * 拾取 *.test.js,node:test 用例不被 vitest 认领→套套红;按 runner 取
 * 注册 API,断言面零改。
 */
const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const {
  resolveDetailRequest, alignShotId,
  chapterListHTML, shotHTML, assetHTML, assetOverviewHTML, workbenchHTML,
} = await import("./detail.js");
const storyboardTableUI = (await import("./storyboard-table.js")).default;
const storyboardPanelUI = (await import("./storyboard-panel.js")).default;
const assetsUI = (await import("./assets.js")).default;

// ── resolveDetailRequest 四模式分派 ─────────────────────────────────

test("resolveDetailRequest: view-doc 五型分派(详情型进浮层,script 不进)", () => {
  const ctx = { projectId: "p1", chapter: "chapter-001", payload: {} };
  // 1201 第三期 T1(U-P1①/U-P2②):分镜表「详情」进整章表格模式(铺满真表);
  // 分镜面板「详情」仍是整章镜清单(磁贴点选直进单镜,表格非其主路径)
  assert.equal(resolveDetailRequest({ kind: "storyboardTable", ...ctx }).mode,
    "chapterTable");
  assert.equal(resolveDetailRequest({ kind: "storyboard", ...ctx }).mode,
    "chapterShots");
  assert.equal(resolveDetailRequest({ kind: "assets", ...ctx }).mode, "asset");
  assert.equal(resolveDetailRequest({ kind: "workbench", ...ctx }).mode,
    "workbench");
  assert.equal(resolveDetailRequest({ kind: "remotionProduction", ...ctx }).mode,
    "workbench");
  // 真文档型(script/scriptPlan「全文」)=null 不进浮层
  assert.equal(resolveDetailRequest({ kind: "script", ...ctx }), null);
  assert.equal(resolveDetailRequest({ kind: "scriptPlan", ...ctx }), null);
});

test("resolveDetailRequest: 行/贴/卡点击分派(有 id 直达,缺 id 走对齐兜底)", () => {
  const ctx = { projectId: "p1", chapter: "chapter-001", payload: {} };
  const shot = resolveDetailRequest({ act: "shot-detail", shotId: "sb-c1-007", ...ctx });
  assert.equal(shot.mode, "shot");
  assert.equal(shot.shotId, "sb-c1-007");
  const legacy = resolveDetailRequest({ act: "shot-detail", idx: 7, rowCount: 19, ...ctx });
  assert.equal(legacy.mode, "chapterShots");
  assert.equal(legacy.needAlign, true);
  assert.equal(legacy.alignIndex, 7);
  assert.equal(legacy.rowCount, 19);
  const asset = resolveDetailRequest({ act: "asset-detail", assetName: "青盐鞭", ...ctx });
  assert.equal(asset.mode, "asset");
  assert.equal(asset.assetName, "青盐鞭");
});

// ── alignShotId 旧行对齐(跨源一致性:行数不符禁错开镜) ───────────────

test("alignShotId: 数符→id;数不符/无该行→null", () => {
  const list = { shots: [
    { index: 1, id: "sb-c1-001" }, { index: 2, id: "sb-c1-002" },
    { index: 3, id: "sb-c1-003" },
  ] };
  assert.equal(alignShotId(list, 3, 2), "sb-c1-002");
  assert.equal(alignShotId(list, 19, 2), null);  // 行数≠清单数=换代,禁猜
  assert.equal(alignShotId(list, 3, 9), null);   // 无该行号
  assert.equal(alignShotId(null, 3, 1), null);
});

// ── 四模式 HTML 关键字段 ─────────────────────────────────────────────

test("chapterListHTML: 行带 data-act=shot-detail+data-shot-id;换代警示文案", () => {
  const data = { shots: [
    { index: 1, id: "sb-c1-001", title: "巷口夜街", lines: "台词一",
      duration: 6, state: "ready", imageReady: true },
  ] };
  const html = chapterListHTML(data);
  assert.match(html, /data-act="shot-detail"/);
  assert.match(html, /data-shot-id="sb-c1-001"/);
  assert.match(html, /巷口夜街/);
  const warned = chapterListHTML(data, { mismatch: true });
  assert.match(warned, /表\/分片换代不一致，请重开工作流/);
});

test("shotHTML: 16 列标签+台词全量+图/视频 URL 属性", () => {
  const shot = {
    id: "sb-c1-001", state: "ready", imageReady: true, revision: 3,
    imageUrl: "/my_daoyan/chapter_image?project=p1&rel=a%2Fb.png",
    videoUrl: "/my_daoyan/chapter_image?project=p1&rel=c%2Fd.mp4",
    columns: [
      ["镜号", 1], ["场次", "001-01"], ["画面描述", "塾馆巷口夜街"],
      ["视频描述", "人流行进"], ["时长", "6 秒"], ["景别", "全景"],
      ["运镜", "极缓移"], ["动作", "入画 → 出画"], ["朝向", "正面"],
      ["空间关系", "中轴"], ["情绪", "紧绷"], ["台词", "背囊里，归元又是一烫。"],
      ["旁白", "旁白一"], ["音效", "音效:风"], ["关联资产", "独孤剑尘、青盐鞭"],
      ["绑定参考", "①夜街(场景)、②独孤剑尘(角色)、③青盐鞭(道具)"],
    ],
  };
  const html = shotHTML(shot);
  for (const label of ["镜号", "场次", "画面描述", "视频描述", "时长", "景别",
    "运镜", "动作", "朝向", "空间关系", "情绪", "台词", "旁白", "音效",
    "关联资产", "绑定参考"]) {
    assert.match(html, new RegExp(`<dt>${label}</dt>`), label);
  }
  assert.match(html, /背囊里，归元又是一烫。/);
  assert.match(html, /sb-c1-001/);
  assert.match(html, /src="\/my_daoyan\/chapter_image\?project=p1&amp;rel=a%2Fb\.png"/);
  assert.match(html, /data-act="shot-video"/);
  assert.match(html, /data-url="\/my_daoyan\/chapter_image\?project=p1&amp;rel=c%2Fd\.mp4"/);
});

// ── 1120 绑定三件套·件一:绑定参考列渲染(后端单源,前端零拼) ─────────

test("shotHTML 绑定参考列:值随列数据直渲;缺席=空列退化「—」", () => {
  const bound = shotHTML({
    id: "sb-c1-001",
    columns: [
      ["关联资产", "独孤剑尘、青盐鞭"],
      ["绑定参考", "①夜街(场景)、②独孤剑尘(角色)、③青盐鞭(道具)"],
    ],
  });
  // ①=slot 序号+名+(类型) 整串原样渲染(转义不破坏带圈序号/括号)
  assert.match(bound, /<dt>绑定参考<\/dt>/);
  assert.match(bound, /①夜街\(场景\)、②独孤剑尘\(角色\)、③青盐鞭\(道具\)/);
  // assetBindings 缺席=后端空列(null)→「—」退化,前端不猜序不拼名
  const empty = shotHTML({
    id: "sb-c1-002",
    columns: [["关联资产", null], ["绑定参考", null]],
  });
  assert.match(empty, /<dt>绑定参考<\/dt><dd>—<\/dd>/);
});

// ── 1120 分镜面板退役迁引擎:单镜动作面(桥动作钮 HTML 契约) ───────────

test("shotHTML 单镜动作面:三类桥动作钮+对比两钮本地直开+混音下拉,note=镜 id 编码", () => {
  const shot = {
    id: "sb-c1-001", state: "ready", imageReady: true,
    imageUrl: "/x/a.png", videoUrl: "/x/v.mp4",
    audioMix: "mixed",
    columns: [["镜号", 1]],
  };
  const html = shotHTML(shot);
  // 进图工作流(open-shot-image,note=shotId)
  assert.match(html, /data-kind="open-shot-image"/);
  assert.match(html, /data-note="sb-c1-001"/);
  assert.match(html, /进入图工作流/);
  // 1120 单镜重出(generate-shot-image,note=shotId;当前画面入库为历史版本)
  assert.match(html, /data-kind="generate-shot-image"/);
  assert.match(html, /重出本镜/);
  // 截帧回灌两式(仅视频在场时):single 存帧 / uniform 抽帧
  const keyframeBtns = html.match(/data-kind="keyframe-extract"/g) || [];
  assert.equal(keyframeBtns.length, 2);
  assert.match(html, /data-note="sb-c1-001\|single\|0"/);
  assert.match(html, /data-note="sb-c1-001\|uniform\|3"/);
  assert.match(html, /存为关键帧/);
  assert.match(html, /自动抽帧/);
  // 1201 第三期 T2(U-P7①):对比两钮改本地直开对比浮层,不再发 compare-frames/compare-video
  assert.doesNotMatch(html, /data-kind="compare-frames"/);
  assert.doesNotMatch(html, /data-kind="compare-video"/);
  assert.match(html, /data-act="compare-local" data-mode="frames"[^>]*>对比两帧/);
  assert.match(html, /data-act="compare-local" data-mode="video"[^>]*>对比上一版/);
  // 混音下拉三值+当前值选中(note 编码在 change 侧拼 shotId|value)
  assert.match(html, /data-act="audio-mix"/);
  assert.match(html, /data-shot-id="sb-c1-001"/);
  assert.match(html, /value="h3-baked"/);
  assert.match(html, /value="tts-stack"/);
  assert.match(html, /value="mixed" selected/);
  assert.match(html, /用片内声/);
  assert.match(html, /配音主导/);
  assert.match(html, /双层混音/);
  // 统一动作钮通道:桥按钮挂 data-act="bridge-action"
  assert.match(html, /data-act="bridge-action"/);
});

test("shotHTML 本镜 H3 视频:有图可开,无图禁用并提示先生成画面", () => {
  const ready = shotHTML({
    id: "sb-c1-001", imageReady: true, imageUrl: "/x/a.png",
    columns: [["镜号", 1]],
  });
  const readyButton = ready.match(/<button\b[^>]*data-kind="open-shot-video"[^>]*>本镜 H3 视频<\/button>/)?.[0];
  assert.ok(readyButton);
  assert.match(readyButton, /data-act="bridge-action"/);
  assert.match(readyButton, /data-note="sb-c1-001"/);
  assert.doesNotMatch(readyButton, /\bdisabled\b/);
  const pending = shotHTML({
    id: "sb-c1-002", imageReady: false, columns: [["镜号", 2]],
  });
  const pendingButton = pending.match(/<button\b[^>]*data-kind="open-shot-video"[^>]*>本镜 H3 视频<\/button>/)?.[0];
  assert.ok(pendingButton);
  assert.match(pendingButton, /\bdisabled\b/);
  assert.match(pendingButton, /title="先生成画面"/);
});

// ── 1206:「本镜 H3 视频」钮改读专用就绪位 h3EntryReady ──────────────────
// 症状(1205 装机真机):已出 H3 视频、图片人审已通过的镜 imageReady 为真(主素材
// 可定位,不分图片/视频),钮亮;宿主那一关只认图片(mediaRef.kind!=="image" 即拒
// 「该镜还没有关键帧」)=亮着点不通。imageReady 另有消费方(整章镜清单行置灰),
// 语义不动;引擎另给这枚钮一个专用就绪位(主素材是图片才算),钮读它;旧引擎
// 没带这个字段时回落到 imageReady。钮的文案与置灰逻辑不变。
const h3ButtonOf = (shot) => shotHTML(shot)
  .match(/<button\b[^>]*data-kind="open-shot-video"[^>]*>本镜 H3 视频<\/button>/)?.[0];

test("shotHTML 本镜 H3 视频:h3EntryReady 为假时禁用并提示先生成画面(imageReady 为真也不开)", () => {
  // 已出 H3 视频的镜:imageReady 为真、主素材是视频 → 宿主会拒,钮必须禁用
  const videoButton = h3ButtonOf({
    id: "sb-c1-003", state: "ready", imageReady: true, h3EntryReady: false,
    videoUrl: "/x/v.mp4", columns: [["镜号", 3]],
  });
  assert.ok(videoButton);
  assert.match(videoButton, /\bdisabled\b/);
  assert.match(videoButton, /title="先生成画面"/);
});

test("shotHTML 本镜 H3 视频:旧引擎不带 h3EntryReady 时回落到 imageReady", () => {
  const legacyOpen = h3ButtonOf({ id: "sb-c1-001", imageReady: true, columns: [["镜号", 1]] });
  assert.ok(legacyOpen);
  assert.doesNotMatch(legacyOpen, /\bdisabled\b/);
  assert.match(legacyOpen, /title="打开该镜的漫影 H3 视频制作工作流"/);
  const legacyPending = h3ButtonOf({ id: "sb-c1-002", imageReady: false, columns: [["镜号", 2]] });
  assert.ok(legacyPending);
  assert.match(legacyPending, /\bdisabled\b/);
  assert.match(legacyPending, /title="先生成画面"/);
});

test("shotHTML 单镜动作面降级:无视频=截帧/混音隐藏,进图工作流/对比仍在", () => {
  const shot = {
    id: "sb-c1-002", state: "pending", imageReady: false,
    columns: [["镜号", 2]],
  };
  const html = shotHTML(shot);
  assert.match(html, /data-kind="open-shot-image"/);
  // 1201 第三期 T2:对比入口本地直开(无视频镜也可进——有无对比面由浮层如实说明)
  assert.match(html, /data-act="compare-local" data-mode="frames"/);
  assert.match(html, /data-act="compare-local" data-mode="video"/);
  assert.doesNotMatch(html, /data-kind="compare-frames"/);
  assert.doesNotMatch(html, /data-kind="compare-video"/);
  assert.doesNotMatch(html, /data-kind="keyframe-extract"/);
  assert.doesNotMatch(html, /data-act="audio-mix"/);
  // 缺 id(换代兜底):零动作面(桥 note 无从编码)
  assert.doesNotMatch(shotHTML({ columns: [["镜号", 3]] }), /data-act="bridge-action"/);
});

test("detail.js 源码契约:单镜动作面桥提交与 change 委托在案(stage-node postAction 通道不动)", () => {
  const src = readFileSync(path.resolve(HERE, "./detail.js"), "utf8");
  // 桥端点与 sidebar.js 同款(动作直达宿主收件箱)
  assert.match(src, /\/comfy\/bridge\/actions/);
  assert.match(src, /originProjectId: request\.projectId/);
  assert.match(src, /originEpisodeId: request\.chapter/);
  // select 混音走 change 委托(click 不选值)
  assert.match(src, /addEventListener\("change", onRootChange\)/);
  assert.match(src, /submitBridgeAction\("set-audio-mix"/);
});

test("assetHTML: cover/prompt/state/血缘(D0 扩键);缺键优雅退化", () => {
  const html = assetHTML({
    name: "青盐鞭", typeLabel: "道具", state: "ready", cover: "asset-1.jpg",
    prompt: "赤练蛇皮长鞭，一圈圈绕在肩上", sourceName: "赵四",
    derivedNames: ["青盐鞭·夜行"],
  });
  assert.match(html, /青盐鞭/);
  assert.match(html, /赤练蛇皮长鞭/);
  assert.match(html, /源卡/);
  assert.match(html, /赵四/);
  assert.match(html, /青盐鞭·夜行/);
  assert.match(html, /\/view\?filename=asset-1\.jpg/); // cover 走引擎 input 口
  // 旧载荷(无 D0 扩键):退化「—」不炸
  const bare = assetHTML({ name: "赵四", typeLabel: "角色" });
  assert.match(bare, /—/);
  assert.doesNotMatch(bare, /undefined/);
  assert.match(assetHTML(null), /未找到该资产卡/);
});

test("assetOverviewHTML: 总览行带 data-act=asset-detail+data-asset-name", () => {
  const html = assetOverviewHTML({ assets: [
    { name: "青盐鞭", typeLabel: "道具", state: "ready" },
  ] });
  assert.match(html, /data-act="asset-detail"/);
  assert.match(html, /data-asset-name="青盐鞭"/);
});

test("workbenchHTML: 轨道+finalExport 徽章+逐镜队列(载荷直渲)", () => {
  const html = workbenchHTML({
    finalExport: true, rendererLabel: "remotion → h3",
    tracks: [{ name: "轨道一", state: "ready", count: 3, mediaCount: 2, duration: 65 }],
    shots: [{ index: 1, label: "分镜 1", videoReady: true, ttsReady: true }],
  });
  assert.match(html, /已导出成片/);
  assert.match(html, /轨道一/);
  assert.match(html, /remotion → h3/);
  assert.match(html, /分镜 1/);
  assert.equal(workbenchHTML({}), '<div class="dt-empty">本章暂无轨道或分镜任务</div>');
});

// ── D3 属性钉:三型渲染 HTML 含点击属性 ──────────────────────────────

test("storyboard-table 渲染:行带 shot-detail+shot-id+idx 退化位", () => {
  const html = storyboardTableUI.render({
    key: "storyboardTable",
    tableRows: [{ index: 1, id: "sb-c1-001", scene: "夜街", title: "巷口",
      lines: "台词", shotSize: "全景", cameraMove: "缓移", duration: 6 }],
  });
  assert.match(html, /data-act="shot-detail"/);
  assert.match(html, /data-shot-id="sb-c1-001"/);
  assert.match(html, /data-idx="1"/);
  // 旧行(无 id):shot-id 空串=对齐兜底路径,不误带旧 id
  const legacy = storyboardTableUI.render({
    key: "storyboardTable",
    tableRows: [{ index: 2, scene: "夜街", title: "客栈", lines: "" }],
  });
  assert.match(legacy, /data-shot-id=""/);
  assert.match(legacy, /data-idx="2"/);
});

test("storyboard-panel 渲染:磁贴带 shot-detail+shot-id+idx;1201:预览 URL 带版本戳破同名缓存", () => {
  const html = storyboardPanelUI.render({
    key: "storyboard",
    tiles: [{ index: 3, id: "sb-c1-003", title: "S03", preview: "p.jpg" }],
  });
  assert.match(html, /data-act="shot-detail"/);
  assert.match(html, /data-shot-id="sb-c1-003"/);
  assert.match(html, /data-idx="3"/);
  // 1201:磁贴预览=引擎 input 固定名文件(my-shot-<id>.jpg),同名覆写后 <img> 的 URL 不变=
  // 浏览器继续拿缓存旧图;载荷带 previewVersion 时 URL 拼 &v=<戳>,戳变=新 URL=重新取图
  const versioned = storyboardPanelUI.render({
    key: "storyboard",
    tiles: [{ index: 3, id: "sb-c1-003", title: "S03", preview: "my-shot-sb-c1-003.jpg", previewVersion: "1a2b3c4d" }],
  });
  assert.match(versioned, /\/view\?filename=my-shot-sb-c1-003\.jpg&subfolder=&type=input&v=1a2b3c4d"/);
  // 无版本戳(老载荷):URL 原样,不多拼参数
  assert.match(html, /\/view\?filename=p\.jpg&subfolder=&type=input"/);
});

test("assets 渲染:卡带 asset-detail+asset-name", () => {
  const html = assetsUI.render({
    key: "assets",
    assetGroups: { characters: ["独孤剑尘"] },
    assets: [{ name: "青盐鞭", typeLabel: "道具", state: "ready" }],
  });
  assert.match(html, /data-act="asset-detail"/);
  assert.match(html, /data-asset-name="青盐鞭"/);
});

// ── D4/D5 源码契约钉(stage-node.js 不可直 import,走源码串) ─────────

const STAGE_NODE_SRC = readFileSync(
  path.resolve(HERE, "../stage-node.js"), "utf8");

test("D4 pointer-events 门:行/贴/卡点得动规则串在案", () => {
  assert.match(STAGE_NODE_SRC,
    /\.ms-row\[data-act\],\.ms-tile\[data-act\],\.ms-card\[data-act\]\{pointer-events:auto;cursor:pointer/);
});

test("D5 写死文案退役:HINTS_ITEMS 数组退役,9999 渲染器在案", () => {
  assert.doesNotMatch(STAGE_NODE_SRC, /const HINTS_ITEMS/);
  assert.match(STAGE_NODE_SRC, /HINTS_NODE_ID/); // 图内 9999 说明节点单源
  assert.match(STAGE_NODE_SRC, /renderMarkdown/); // md 渲染复用 common.js
});

// ── 1121 修复钉:open-shot-grid 死钮/右键传参/菜单动作族覆盖(源码契约) ──

const MENU_SRC = STAGE_NODE_SRC.slice(
  STAGE_NODE_SRC.indexOf("getExtraMenuOptions"),
  STAGE_NODE_SRC.indexOf("onNodeCreated"),
);

test("1121 分镜内容钮:图内真身(带 subgraph 的「分镜内容」节点)在场才摆,零实体模板不推死钮", () => {
  // 单源查找器:DOM 点击与 docButtons/右键三口共用,目标恒一致
  assert.match(STAGE_NODE_SRC, /function shotGridSubgraphRef\(\)/);
  // 旧实现恒推钮→现行模板(8 节点零 subgraph)点击静默空转=死钮(实弹③)
  assert.match(STAGE_NODE_SRC,
    /key === "storyboard" && shotGridSubgraphRef\(\)\?\.subgraph/);
});

test("1121 右键 open-shot-grid:与 DOM 路径同参 openSubgraph(ref.subgraph, ref),不再传节点本体", () => {
  // 旧实现 openSubgraph?.(this) 与 DOM 路径签名错位,即使有子图也进不去
  assert.doesNotMatch(MENU_SRC, /openSubgraph\?\.\(this\)/);
  assert.match(MENU_SRC, /openSubgraph\(ref\.subgraph, ref\)/);
});

test("1121 右键菜单:载荷动作族全量收编(不止 extract-assets),noteKey 过桥=宿主 note", () => {
  // 旧实现 if (action.kind !== "extract-assets") continue——generate-images
  // (-force/-stop)/H3 全家/章流水线/导演台导入等无菜单第二入口
  assert.doesNotMatch(MENU_SRC, /kind !== "extract-assets"/);
  assert.match(MENU_SRC, /for \(const action of payload\.actions \|\| \[\]\)/);
  assert.match(MENU_SRC, /postAction\(action\.kind, action\.noteKey \|\| null/);
  // disabled 同面板语义:禁用项灰显且回调不触发
  assert.match(MENU_SRC, /disabled: Boolean\(action\.disabled\)/);
  assert.match(MENU_SRC, /if \(!action\.disabled\) postAction/);
});

test("1128 浮层壳样式契约:面板铺满画布区(四周各留 24px),旧的 720 宽/86vh 帽退役(1128 二期迁统一壳:几何断言面改指 overlay.js,断言语义不减)", () => {
  const src = readFileSync(path.resolve(HERE, "./detail.js"), "utf8");
  // 壳几何真源迁 overlay.js;detail 挂接统一壳
  assert.match(src, /from "\.\/overlay\.js"/);
  const overlaySrc = readFileSync(path.resolve(HERE, "./overlay.js"), "utf8");
  assert.match(overlaySrc, /width:calc\(100vw - 48px\)/);
  assert.match(overlaySrc, /height:calc\(100vh - 48px\)/);
  assert.match(src, /max-width:72ch/); // 铺满后字段值行宽上限(PRD「UI 依据」Line Length;内容段不迁)
  assert.doesNotMatch(overlaySrc, /min\(720px,92vw\)/);
  assert.doesNotMatch(overlaySrc, /86vh/);
});

// ── 1128 N1/N2/B4 修复钉(源码契约;阶段 A/r2-r3 读数实锤) ────────────

// 按花括号配对截出函数体(只用于无嵌套字符串花括号的短函数)
/** 按两个锚点截源码区间(签名带缺省花括号时 fnBody 会截停在参数表,用这个) */
function sliceFn(startAnchor, endAnchor) {
  const start = DETAIL_SRC.indexOf(startAnchor);
  assert.ok(start >= 0, `${startAnchor} 在案`);
  const end = DETAIL_SRC.indexOf(endAnchor, start);
  assert.ok(end > start, `${endAnchor} 在 ${startAnchor} 之后`);
  return DETAIL_SRC.slice(start, end);
}

function fnBody(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} 在案`);
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}" && (depth -= 1) === 0) return src.slice(start, i + 1);
  }
  throw new Error(`${name} 函数体未闭合`);
}

const DETAIL_SRC = readFileSync(path.resolve(HERE, "./detail.js"), "utf8");

test("1128 N1:桥提交经 /my_bridge/config 现取 bridgeUrl+令牌,写死 17595 与裸提交退役", () => {
  // 同源 config 路由下发 {"bridgeUrl","bridgeToken"}(bridge_settings_server.py);
  // bridge-action.js 口径:window 注入优先 > 同源 config > fail-closed
  assert.match(DETAIL_SRC, /\/my_bridge\/config/);
  assert.match(DETAIL_SRC, /config\?\.bridgeUrl/);
  assert.match(DETAIL_SRC, /config\?\.bridgeToken/);
  // 带令牌头提交(节点按钮 bridgeFetch 同款;裸发无令牌恒 403=阶段 A 实锤)
  assert.match(DETAIL_SRC, /X-Manying-Image-Token/);
  // 令牌陈旧指纹自愈:401/403 → 作废缓存 → 重取 → 重试一次
  assert.match(DETAIL_SRC, /response\.status === 401 \|\| response\.status === 403/);
  assert.match(DETAIL_SRC, /invalidateBridgeConfig\(\)/);
  // 写死端口退役(旧 BRIDGE_URL 常量回落 127.0.0.1:17595)
  assert.doesNotMatch(DETAIL_SRC, /17595/);
});

test("1128 N1:失败状态行说人话——错误提取助手在案,不吐 [object Object]", () => {
  assert.match(DETAIL_SRC, /function readableBridgeError\(/);
  const helper = fnBody(DETAIL_SRC, "readableBridgeError");
  assert.match(helper, /instanceof TypeError/); // 网络断连 → 可读中文
  assert.match(helper, /\[object Object\]/);    // 对象串兜底不外吐
  // 提交失败状态行走该助手(r3 实拍旧实现吐「提交失败([object Object])」)
  assert.match(DETAIL_SRC, /提交失败\(\$\{readableBridgeError\(error\)\}/);
});

test("1128 N2:清单行点击过 resolveDetailRequest 单源分派置 mode=shot(旧实现漏 mode 停留清单)", () => {
  // onRootClick 的 shot-detail 分支必须过单源分派——旧实现直拼对象进
  // showRequest,mode 停留 chapterShots → 点行重渲清单,单镜详情进不去
  // (ui-walkthrough §8 N2:真机两次实锤,磁贴直点可进=分派路径对照)
  const click = fnBody(DETAIL_SRC, "onRootClick");
  const shotBranch = click.slice(
    click.indexOf('"shot-detail"'), click.indexOf('"asset-detail"'));
  assert.match(shotBranch, /resolveDetailRequest\(/);
  assert.doesNotMatch(shotBranch, /kind: ""/);
  // 分派语义钉:清单态 request 展开 + act/shotId → mode=shot+fromList
  // (fromList=「◀ 返回镜清单」钮的渲染条件)
  const ctx = { projectId: "p1", chapter: "chapter-001", payload: {} };
  const listRequest = resolveDetailRequest({ kind: "storyboardTable", ...ctx });
  const next = resolveDetailRequest(
    { ...listRequest, act: "shot-detail", shotId: "sb-c1-007" });
  assert.equal(next.mode, "shot");
  assert.equal(next.shotId, "sb-c1-007");
  assert.equal(next.fromList, true);
  assert.equal(next.projectId, "p1");
  assert.equal(next.chapter, "chapter-001");
  // 返回链路在案:back-list 重置 mode=chapterShots(可回镜清单)
  assert.match(DETAIL_SRC, /mode: "chapterShots",/);
  assert.match(DETAIL_SRC, /data-act="back-list"/);
});

test("1128 B4 根治:部件宽只读回落——width 属性被加固(getter 恒空、setter 吞写),整类瞬态锁存从根失效", () => {
  // 引擎前端每帧以 (widget.width ?? node.width)−2×margin 计算内层面板宽
  // (DomWidgets.vue updateWidgets)。「刷新后双击/开浮层选中」等偶发路径会把
  // 瞬态窄值(实测 208/348)写进 widget.width 并逐帧复用,面板即钉死在约 1/4 宽;
  // 写入者=引擎前端,不在本包。根治=部件创建时把 width 属性改为只读回落:
  // getter 恒 undefined(引擎 ?? 即回退 node.width 真源),setter 吞掉一切外部
  // 写入——比「事后置空」多盖住双击等一切触发路;零改引擎本体。
  assert.match(STAGE_NODE_SRC, /function installWidgetWidthGuard\(/);
  const guard = fnBody(STAGE_NODE_SRC, "installWidgetWidthGuard");
  assert.match(guard, /defineProperty\(widget,\s*"width"/);
  assert.match(guard, /get\(\)\s*\{\s*return undefined/);
  assert.match(guard, /set\(\)\s*\{/);
  assert.match(guard, /__myWidthGuard/);
  assert.doesNotMatch(STAGE_NODE_SRC, /clearWidgetWidthLatch/);
  assert.match(fnBody(STAGE_NODE_SRC, "mountDomBody"), /installWidgetWidthGuard\(node\)/);
  assert.match(fnBody(STAGE_NODE_SRC, "renderDomBody"), /installWidgetWidthGuard\(node\)/);
});

test("1128 M4/B1:交互展开不写节点外框——refreshBodyScroll 在案且不调 syncSize、不写 naturalH,syncSizeFor 退役", () => {
  // 读数 r2-readings §3:分镜表/分镜面板点技能胶囊 → node.size [760,760]→[760,642]。
  // 根因=本包在交互开合时走 syncSizeFor → 重算 naturalH → syncSize 改写外框。
  // 设计 B1(裁定 C3「算」):节点外框不变,头区/动作区长多少正文滚动区就缩多少。
  assert.match(STAGE_NODE_SRC, /function refreshBodyScroll\(/);
  const body = fnBody(STAGE_NODE_SRC, "refreshBodyScroll");
  assert.doesNotMatch(body, /syncSize\(/);
  assert.doesNotMatch(body, /naturalH\s*=/);
  assert.doesNotMatch(STAGE_NODE_SRC, /syncSizeFor\(/);
  // measureNatural 新增 fitToNode:为真时正文上限取「节点当前内高 − 头区 − 动作区」
  assert.match(fnBody(STAGE_NODE_SRC, "measureNatural"), /fitToNode/);
  // 三处交互调用点都改走 refreshBodyScroll
  assert.match(fnBody(STAGE_NODE_SRC, "openComposer"), /refreshBodyScroll\(el\)/);
  assert.match(fnBody(STAGE_NODE_SRC, "closeComposer"), /refreshBodyScroll\(el\)/);
  // 数据面唯一写入口不变:renderDomBody 仍是 naturalH/syncSize 的唯一写入者
  assert.match(fnBody(STAGE_NODE_SRC, "renderDomBody"), /state\.naturalH = /);
  assert.match(fnBody(STAGE_NODE_SRC, "renderDomBody"), /syncSize\(node\)/);
});

// ── 1128 二期 R10 字阶契约(design §9.4 步骤 1)─────────────────────────
// 字阶真源=--comfy-textarea-font-size(随 ComfyUI 设置缩放);三个语义别名
// (body=13px/secondary=12px/minor=11px @默认基准 10px)追加在数字档之后,
// 数字档定义保留(防未迁移消费漂移);低档 var 消费在节点面四件清零。

const THEME_SRC = readFileSync(path.resolve(HERE, "../theme.js"), "utf8");
const SIDEBAR_SRC = readFileSync(path.resolve(HERE, "../sidebar.js"), "utf8");
const SHOT_PRODUCTION_SRC = readFileSync(path.resolve(HERE, "./shot-production.js"), "utf8");
const PICKER_SRC = readFileSync(path.resolve(HERE, "../daoyan/picker.js"), "utf8");
const VIDEO_SRC = readFileSync(path.resolve(HERE, "../daoyan/video.js"), "utf8");
const IMAGE_FEED_SRC = readFileSync(path.resolve(HERE, "../image-feed-actions.js"), "utf8");

test("R10 ①:theme.js 定义 body/secondary/minor 三语义代币(calc 随基准缩放),数字档保留", () => {
  assert.match(THEME_SRC, /--my-fs-body: calc\(var\(--comfy-textarea-font-size, 10px\) \* 1\.3\)/);
  assert.match(THEME_SRC, /--my-fs-secondary: calc\(var\(--comfy-textarea-font-size, 10px\) \* 1\.2\)/);
  assert.match(THEME_SRC, /--my-fs-minor: calc\(var\(--comfy-textarea-font-size, 10px\) \* 1\.1\)/);
  // 达标数字档定义不删(标题/折叠组等继续消费)
  assert.match(THEME_SRC, /--my-fs-12:/);
  assert.match(THEME_SRC, /--my-fs-13:/);
  assert.match(THEME_SRC, /--my-fs-14:/);
  assert.match(THEME_SRC, /--my-fs-15:/);
});

test("R10 ②:节点面四件低档 var 消费清零(8.5–11.5 档全退役)", () => {
  const LOW_TIER = /var\(--my-fs-(8-5|9|9-5|10|10-5|11|11-5)\)/;
  for (const [name, src] of [
    ["theme.js", THEME_SRC],
    ["stage-node.js", STAGE_NODE_SRC],
    ["sidebar.js", SIDEBAR_SRC],
    ["shot-production.js", SHOT_PRODUCTION_SRC],
  ]) {
    assert.doesNotMatch(src, LOW_TIER, `${name} 残留低档字号消费`);
  }
});

test("R10 ③:stage-node.js 写死字号退役(面板基准/按钮/组稿器输入/速查卡)", () => {
  assert.doesNotMatch(STAGE_NODE_SRC, /font:400 12px\/1\.65/); // .my-stage-body 基准
  assert.doesNotMatch(STAGE_NODE_SRC, /font:600 11px\/1/);     // .ms-btn 按钮
  assert.doesNotMatch(STAGE_NODE_SRC, /11\.5px\/1\.5/);        // .ms-composer textarea
  assert.doesNotMatch(STAGE_NODE_SRC, /font:400 11px\/1\.6/);  // #my-canvas-hints 速查卡
});

test("R10 ④:弹层面四件 <11px 写死字号清零(达标写死系钉在 R4 壳组同轮清)", () => {
  for (const [name, src] of [
    ["detail.js", DETAIL_SRC],
    ["picker.js", PICKER_SRC],
    ["video.js", VIDEO_SRC],
    ["image-feed-actions.js", IMAGE_FEED_SRC],
  ]) {
    assert.doesNotMatch(src, /font-size:10\.5px/, `${name} 残留 10.5px`);
    assert.doesNotMatch(src, /font-size:10px/, `${name} 残留 10px`);
    assert.doesNotMatch(src, /font-size:9\.5px/, `${name} 残留 9.5px`);
    assert.doesNotMatch(src, /font:400 10px/, `${name} 残留 font:400 10px`);
  }
});

// ── 1128 二期 R4 统一壳契约(design §9.4 步骤 4)────────────────────────
// 富内容弹层迁自绘统一壳 overlay.js(方案 B:探针②官方 showDialog 不承载手工
// DOM)。detail 四模式默认铺满(保 AC7 成果);picker/video/image-feed 窗口态。
// 关闭三途径(✕/Esc 只关栈顶/点遮罩空白);缺席回落消费方自持旧壳不空窗。

test("R4-壳 ①:detail.js 壳段退役改调 overlay(不再含 .dt-mask{ 壳段定义)", () => {
  assert.match(DETAIL_SRC, /from "\.\/overlay\.js"/);
  assert.doesNotMatch(DETAIL_SRC, /\.dt-mask\{/);
});

test("R4-壳 ②:overlay.js 统一壳在案(可最大化/铺满几何/Esc 栈顶语义/双轨全局)", () => {
  const OVERLAY_SRC = readFileSync(path.resolve(HERE, "./overlay.js"), "utf8");
  assert.match(OVERLAY_SRC, /maximizable/);
  assert.match(OVERLAY_SRC, /width:calc\(100vw - 48px\)/);
  assert.match(OVERLAY_SRC, /height:calc\(100vh - 48px\)/);
  // Esc 只关栈顶层(多层栈式,每层一个 root;监听挂 opened 层随关注销)
  assert.match(OVERLAY_SRC, /栈顶/);
  // 双轨:文件尾挂 window.MyStageOverlay(IIFE 消费方读全局,缺席回落旧壳)
  assert.match(OVERLAY_SRC, /window\.MyStageOverlay/);
  // 窗口态几何(常态)与层级约定(99998 起步不越 100000)
  assert.match(OVERLAY_SRC, /min\(92vw,860px\)/);
  assert.match(OVERLAY_SRC, /99998/);
  assert.match(OVERLAY_SRC, /100000/);
});

test("R4-壳 ③:picker/video/image-feed 走 MyStageOverlay 回落引用", () => {
  assert.match(PICKER_SRC, /MyStageOverlay/);
  assert.match(VIDEO_SRC, /MyStageOverlay/);
  assert.match(IMAGE_FEED_SRC, /MyStageOverlay/);
});

test("R4-壳 ④:弹层面四件达标写死字号清零(12/12.5/11.5/11px 系代币化)", () => {
  for (const [name, src] of [
    ["detail.js", DETAIL_SRC],
    ["picker.js", PICKER_SRC],
    ["video.js", VIDEO_SRC],
    ["image-feed-actions.js", IMAGE_FEED_SRC],
  ]) {
    assert.doesNotMatch(src, /font-size:12px/, `${name} 残留 12px`);
    assert.doesNotMatch(src, /font:600 12px/, `${name} 残留 font:600 12px`);
    assert.doesNotMatch(src, /font:400 12px/, `${name} 残留 font:400 12px`);
    assert.doesNotMatch(src, /font-size:11\.5px/, `${name} 残留 11.5px`);
    assert.doesNotMatch(src, /font-size:11px/, `${name} 残留 11px`);
    assert.doesNotMatch(src, /font-size:12\.5px/, `${name} 残留 12.5px`);
  }
});

// ── 1128 二期 R4-反馈:原生框清零+已提交反馈(design §9.4 步骤 10)───────
// 文本类走官方服务薄包装 ui-feedback.js(toast/confirm/prompt;缺席回落);
// 动作反馈进节点头区(.ms-action-note 三态),轮询守卫放松使空态画布也读得到
// lastActions 终态。三处自绘提示条退役改 myToast。

const BRIDGE_ACTION_SRC = readFileSync(path.resolve(HERE, "../bridge-action.js"), "utf8");
const OPEN_WORKFLOW_SRC = readFileSync(path.resolve(HERE, "../open-workflow.js"), "utf8");
const SAVE_PROMPT_SRC = readFileSync(path.resolve(HERE, "../save-prompt-panel.js"), "utf8");

test("R4-反馈 ①:web/ 六件原生警告框清零(window.alert/confirm/prompt 全退役)", () => {
  for (const [name, src] of [
    ["theme.js", THEME_SRC],
    ["bridge-action.js", BRIDGE_ACTION_SRC],
    ["open-workflow.js", OPEN_WORKFLOW_SRC],
    ["save-prompt-panel.js", SAVE_PROMPT_SRC],
    ["image-feed-actions.js", IMAGE_FEED_SRC],
    ["stage-node.js", STAGE_NODE_SRC],
  ]) {
    assert.doesNotMatch(src, /window\.alert|window\.confirm|window\.prompt/, `${name} 残留原生框`);
  }
});

test("R4-反馈 ②:三处自绘提示条实现退役(特征样式串清零,改走 ui-feedback)", () => {
  // 右下角自绘 toast(image-feed/save-prompt 同款)与底部居中 myFreshnessToast
  assert.doesNotMatch(IMAGE_FEED_SRC, /right:16px;bottom:16px/);
  assert.doesNotMatch(SAVE_PROMPT_SRC, /right:16px;bottom:16px/);
  assert.doesNotMatch(OPEN_WORKFLOW_SRC, /left:50%;bottom:64px/); // myFreshnessToast 特征
});

test("R4-反馈 ③:bridge-action 反馈腿在案(myToast+__myActionNote+originNode 第 6 参)", () => {
  assert.match(BRIDGE_ACTION_SRC, /myToast/);
  assert.match(BRIDGE_ACTION_SRC, /__myActionNote/);
  assert.match(BRIDGE_ACTION_SRC, /originNode/);
  // 未绑定警示与提交失败均走 toast(原生框退役)
  assert.match(BRIDGE_ACTION_SRC, /kind: "warning"/);
  assert.match(BRIDGE_ACTION_SRC, /kind: "error"/);
});

test("R4-反馈 ④:stage-node 反馈腿在案(头区行+lastActions+轮询守卫双放行)", () => {
  assert.match(STAGE_NODE_SRC, /ms-action-note/);
  assert.match(STAGE_NODE_SRC, /lastActions/);
  // 轮询守卫放松:queue 活位或 submitted 反馈行任一在场即 fetch(空态画布也读终态)
  const poller = fnBody(STAGE_NODE_SRC, "installQueuePoller");
  assert.match(poller, /data-live="queue"/);
  assert.match(poller, /ms-action-note\[data-state="submitted"\]/);
  // 三个发起口全接 originNode:DOM 按钮/右键 act helper/载荷动作族回调
  assert.match(STAGE_NODE_SRC, /postAction\(kind, note, button, node\.properties\?\.myOriginProjectId/);
  assert.match(STAGE_NODE_SRC, /originEpisodeId, this\)/);
  // 重渲重放:renderDomBody 后反馈行仍在
  assert.match(fnBody(STAGE_NODE_SRC, "renderDomBody"), /ensureActionNoteRow/);
});

// ── 1129 清欠:AC16 picker 注入/font 简写拆解 + AC18 对比度/dim 改判 ────
// 读数=research/p3-readings.md §1.2/§4/§5(1129 终验);对比度定值与改后
// 复测表=research/r10-contrast-readings.md(先量后改,design §9.1.4)。

test("AC16-picker ①:统一壳分支补调 ensureStyle(对齐回落分支注入口径)", () => {
  // p3 §5 注 2:OV 分支不注入 → 活文档无 daoyan-picker-style 块 →
  // .dy-pk-item small 落 UA smaller=10.8333px(160 处)、.dy-pk-btn=13px。
  const open = fnBody(PICKER_SRC, "open");
  const ovBranch = open.slice(open.indexOf("if (OV"), open.indexOf("} else {"));
  assert.match(ovBranch, /ensureStyle\(\)/, "统一壳分支必须注入本件样式");
  const fallback = open.slice(open.indexOf("} else {"));
  assert.match(fallback, /ensureStyle\(\)/, "回落分支注入口径不回退");
});

test("AC16-font ①:无效 font 简写(family 位 inherit)六处全拆三句,600 字重落地", () => {
  // p3 §5 注 1:`font:600 var(--my-fs-secondary)/1 inherit` 的 family 位用了
  // CSS 全局关键字 → 浏览器整条判无效丢弃 → 落继承基准 13px/400,字重 600
  // 实际丢失。拆句保 weight/size/family 三要素(值随原简写意图)。
  const INVALID = /font:[0-9]{3}[^;{]*inherit/;
  assert.doesNotMatch(STAGE_NODE_SRC, INVALID, "stage-node.js 残留无效 font 简写");
  assert.doesNotMatch(DETAIL_SRC, INVALID, "detail.js 残留无效 font 简写");
  assert.match(STAGE_NODE_SRC,
    /\.ms-btn\{[^}]*font-weight:600;font-size:var\(--my-fs-secondary\);font-family:inherit/);
  assert.match(STAGE_NODE_SRC,
    /ms-composer textarea\{[^}]*font-weight:400;font-size:var\(--my-fs-body\);font-family:inherit/);
  assert.match(STAGE_NODE_SRC,
    /#my-canvas-hints-fab\{[^}]*font-weight:600;font-size:14px;font-family:inherit/);
  for (const sel of [".dt-btn{", ".dt-select{", ".dt-back{"]) {
    const rule = DETAIL_SRC.slice(DETAIL_SRC.indexOf(sel)).split("}")[0];
    assert.match(rule,
      /font-weight:600;font-size:var\(--my-fs-secondary\);font-family:inherit/, sel);
  }
});

test("AC18 ①:四处写死透明度提档 ≥4.5(WCAG 数值钉;背景=p3 真机合成终值)", () => {
  // 同 p3 §4 读数口径:前景 rgba 按透明度合成进背景,WCAG 相对亮度取比值。
  // 改前实测 4.13/4.25/3.49/4.16 全数 <4.5(p3-readings §4.1)。
  const srgb = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = ([r, g, b]) => 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b);
  const ratio = (fg, bg) => {
    const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const comp = (rgb, a, bg) => rgb.map((c, i) => a * c + (1 - a) * bg[i]).map(Math.round);
  // [规则锚, 前景基色, p3 实测合成背景, 改前实测比值]
  const CASES = [
    [".ms-chip{", [178, 188, 204], [42, 46, 56], 4.13],
    [".ms-row .sub{", [160, 172, 190], [19, 24, 35], 4.25],
    [".ms-tile .ph{", [178, 188, 204], [31, 35, 46], 3.49],
    [".ms-card .nm small{", [160, 172, 190], [29, 33, 44], 4.16],
  ];
  for (const [anchor, base, bg, before] of CASES) {
    const rule = STAGE_NODE_SRC.slice(STAGE_NODE_SRC.indexOf(anchor)).split("}")[0];
    const m = rule.match(new RegExp(`color:rgba\\(${base.join(",")},(\\.\\d+)\\)`));
    assert.ok(m, `${anchor} 前景 rgba(${base.join(",")},α) 在案`);
    const fg = comp(base, Number(m[1]), bg);
    const r = ratio(fg, bg);
    assert.ok(r >= 4.5, `${anchor} α=${m[1]} 对比度 ${r.toFixed(2)} < 4.5(改前实测 ${before})`);
  }
  // 旧透明度串退役(防回退;.7\) 锚不误伤 .75/.8)
  assert.doesNotMatch(STAGE_NODE_SRC, /rgba\(178,188,204,\.68\)/);
  assert.doesNotMatch(STAGE_NODE_SRC, /rgba\(178,188,204,\.55\)/);
  assert.doesNotMatch(STAGE_NODE_SRC, /rgba\(160,172,190,\.68\)/);
  assert.doesNotMatch(STAGE_NODE_SRC, /rgba\(160,172,190,\.7\)/);
});

test("AC18 ②:dim 信息性消费改判 --my-text-2(树计数徽章+「未生图」),定义槽保留", () => {
  // design §9.1.4 第 2 步:dim 达不到 4.5 → 降级非信息装饰专用;信息性文字
  // 换 --my-text-2。现存两处消费均信息性(计数数字/状态文字)→ 换档。
  assert.match(THEME_SRC, /\.my-tree-badge\{[^}]*color:var\(--my-text-2\)!important/);
  assert.match(THEME_SRC, /idle: "var\(--my-text-2/);
  assert.doesNotMatch(THEME_SRC, /var\(--my-text-dim\)/, "theme.js dim 消费清零");
  assert.match(THEME_SRC, /--my-text-dim: color-mix/, "dim 定义槽保留(非信息装饰专用)");
});

// ── 第四期 P2(1130):后期制作节点·画布内打开工作台 + C16 改名 ──────────────
// 承载件、脏数据守卫、平台开关的行为例在 web/workbench-loader.test.mjs;
// 本段只钉跨件契约:模板(共享真源)改名与布局不动点、节点包内旧名清零、
// 统一壳三条关闭路同过守卫、承载地址与 P1 入库产物对得上。

const APPS_ROOT = path.resolve(HERE, "..", "..", "..", "..", ".."); // …/apps
const TEMPLATE_PATH = path.join(APPS_ROOT, "backend", "comfyui", "workflows", "0_分镜", "分镜工作流.json");

test("P2-C16 ①:模板(共享真源)里 workbench 环节节点改名「后期制作」,其余环节标题不动", () => {
  const template = JSON.parse(readFileSync(TEMPLATE_PATH, "utf8"));
  const byStage = new Map(template.nodes
    .filter((node) => node.type === "MyStage")
    .map((node) => [node.widgets_values?.[0], node]));
  const workbench = byStage.get("workbench");
  assert.ok(workbench, "模板含 workbench 环节节点");
  assert.equal(workbench.widgets_values[1], "后期制作", "环节名(widgets_values[1])");
  assert.equal(workbench.title, "📋 环节 · 后期制作", "节点标题");
  // 其余六环节标题原样(改名只动一处,不波及别的环节)
  assert.deepEqual(
    [...byStage.values()].map((node) => node.title),
    ["📋 环节 · 剧本", "📋 环节 · 导演规划", "📋 环节 · 衍生资产", "📋 环节 · 分镜表",
      "📋 环节 · 分镜面板", "📋 环节 · 单镜视频生产", "📋 环节 · 后期制作"],
  );
  assert.equal(template.nodes.length, 8, "模板节点数不变(7 环节 + 9999 速查)");
  assert.doesNotMatch(JSON.stringify(template), /视频工作台/, "模板内旧名清零");
  // 环节 key 与 id 的对应不变(注入块按 id 落位,改名不得动 id)
  assert.equal(workbench.id, 6);
});

test("P2-C16 ②:节点包与引擎节点定义不再叫旧名;「详情」入口文案不再指向 App 旧页", () => {
  const myStageSrc = readFileSync(path.join(APPS_ROOT, "backend", "comfyui", "my_nodes", "nodes", "my_stage.py"), "utf8");
  assert.doesNotMatch(myStageSrc, /视频工作台/);
  assert.match(myStageSrc, /后期制作/);
  assert.doesNotMatch(STAGE_NODE_SRC, /视频工作台/);
  const workbenchSrc = readFileSync(path.resolve(HERE, "./workbench.js"), "utf8");
  assert.doesNotMatch(workbenchSrc, /视频工作台/);
  // 空态文案照旧走 emptyHTML(可读反馈),只是不再让用户去 App 的旧页
  assert.match(workbenchSrc, /emptyHTML\(/);
});

test("P2-壳 ⑤:统一壳三条关闭路同过 closeLayer 守卫(✕/Esc/点遮罩无人绕行),零内边距层在案", () => {
  const OVERLAY_SRC = readFileSync(path.resolve(HERE, "./overlay.js"), "utf8");
  assert.match(OVERLAY_SRC, /function closeLayer\(id, options\)/);
  assert.match(OVERLAY_SRC, /beforeClose/);
  // 三条关闭途径都调 closeLayer(守卫的唯一收口)
  assert.match(OVERLAY_SRC, /xBtn\.addEventListener\("click", \(\) => closeLayer\(/);
  assert.match(OVERLAY_SRC, /if \(event\.target === mask\) closeLayer\(/);
  const esc = fnBody(OVERLAY_SRC, "mountLayer");
  assert.match(esc, /closeLayer\(layer\.id\)/);
  // 直关与关栈顶也走 closeLayer
  assert.match(fnBody(OVERLAY_SRC, "close"), /closeLayer\(String\(id\), options\)/);
  assert.match(fnBody(OVERLAY_SRC, "closeTop"), /closeLayer\(top\.id\)/);
  // 零内边距层(工作台 iframe 用)
  assert.match(OVERLAY_SRC, /\.ov-body--flush\{padding:0;/);
});

test("P2-承载 ①:承载地址与 P1 入库产物对得上(节点包网页目录=URL 根,目录名 web 不进 URL)", async () => {
  const { WORKBENCH_PAGE_PATH, WORKBENCH_LAYER_ID } = await import("../workbench-loader.js");
  // P1 入库产物在 my_nodes/web/workbench/index.html
  const artifactDir = path.resolve(HERE, "..", "workbench");
  assert.ok(readFileSync(path.join(artifactDir, "index.html")), "P1 入库产物在场");
  // 引擎把 my_nodes/web 挂到 /extensions/my-nodes:URL = /extensions/my-nodes/ + 产物相对 web/ 的路径
  const relToWebRoot = path.relative(path.resolve(HERE, ".."), path.join(artifactDir, "index.html")).split(path.sep).join("/");
  assert.equal(WORKBENCH_PAGE_PATH, `/extensions/my-nodes/${relToWebRoot}`);
  assert.equal(WORKBENCH_LAYER_ID, "my-workbench");
});

// ── 1201 第三期 T1(铺满真表格+紧凑列表去截断;R5)────────────────────────
// 裁定值:U-P1①(自绘真表 16 列)/U-P2②(整章聚合端点)/U-P3①(不翻 C7)/
// U-P4①(实渲染量法;超限回落态=真机点验项,不在机器钉)。
// 纯函数面直 import;stage-node.js 不可直 import,走源码串(D4/D5 同款口径)。
// 真机点验项(AC-T1-1 铺满几何/横滚可达/冻结实测/timeOrigin、AC-T1-2 DOM
// scrollWidth==clientWidth 与截图)另由验收员量,本段钉可机器化的那一半。

const detailT1 = await import("./detail.js");
const storyboardTableMod = await import("./storyboard-table.js");

const unescapeHtml = (text) => text.replace(
  /&(amp|lt|gt|quot|#39);/g,
  (whole, key) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[key] || whole),
);

test("T1 firstSentence: 画面首句按 。！？!?；; 与换行切(含句末标点);无分句符=全文;空=空串", () => {
  const { firstSentence } = storyboardTableMod;
  assert.equal(typeof firstSentence, "function");
  assert.equal(firstSentence("巷口夜街，人流行进。塾馆门开，少年入画。"), "巷口夜街，人流行进。");
  assert.equal(firstSentence("雷声炸响！众人回头？无人应；风起"), "雷声炸响！");
  assert.equal(firstSentence("刀光落下!血溅三尺?"), "刀光落下!");
  assert.equal(firstSentence("首行画面\n次行续写"), "首行画面");
  assert.equal(firstSentence("首行画面\r\n次行续写"), "首行画面");
  assert.equal(firstSentence("无分句符的整段画面描述"), "无分句符的整段画面描述");
  assert.equal(firstSentence(""), "");
  assert.equal(firstSentence(null), "");
  assert.equal(firstSentence(undefined), "");
});

test("T1 紧凑行:60 字画面描述×40 镜——画面首句 textContent 与源文首句全等;超长场景名/镜号不截断;sub 行保留", () => {
  const ui = storyboardTableMod.default;
  const { firstSentence } = storyboardTableMod;
  const rows = Array.from({ length: 40 }, (_, i) => {
    const head = `第${i + 1}镜画面塾馆巷口夜街人流行进灯火摇曳`;
    return {
      index: i + 1, id: `sb-c1-${String(i + 1).padStart(3, "0")}`,
      scene: `001-0${(i % 9) + 1} 超长场景名样本${"长".repeat(30)}`,
      title: `${head}。${"尾句续写".repeat(10)}`, // 60 字样本:首句+长尾
      lines: "台词一", action: "入画 → 出画", sound: "风", assets: "独孤剑尘",
      shotSize: "全景", cameraMove: "缓移", duration: 6,
    };
  });
  const html = ui.render({ key: "storyboardTable", tableRows: rows });
  const firsts = [...html.matchAll(/<span class="first">([^<]*)<\/span>/g)]
    .map((m) => unescapeHtml(m[1]));
  assert.equal(firsts.length, 40);
  rows.forEach((row, i) => assert.equal(
    firsts[i], firstSentence(row.title), `镜 ${row.index} 画面首句与源文首句全等`));
  // 首句元素 textContent 纯净:不以文本省略号截断(「还有下文」标记走 CSS 伪元素)
  for (const first of firsts) assert.ok(!first.includes("…"), "首句 textContent 不掺省略号");
  // 场景与镜号:原样整串渲染(超长场景名不被模板截短)
  const scenes = [...html.matchAll(/<span class="scene">([^<]*)<\/span>/g)]
    .map((m) => unescapeHtml(m[1]));
  assert.deepEqual(scenes, rows.map((row) => row.scene));
  assert.match(html, /<span class="idx">#40<\/span>/);
  // sub 行(台词/动作/音效/资产)仍渲染——截断交给 .ms-row .sub 原规则(下一例钉)
  assert.equal((html.match(/<span class="sub">/g) || []).length, 40);
  // 有后续句=「还有下文」类(40/40);单句描述不标
  assert.equal((html.match(/class="main main--wrap is-more"/g) || []).length, 40);
  const single = ui.render({ key: "storyboardTable", tableRows: [
    { index: 1, scene: "001-01", title: "仅一句", lines: "" },
  ] });
  assert.match(single, /class="main main--wrap"/);
  assert.doesNotMatch(single, /is-more/);
  // 行点击属性(下钻入口)不回退
  assert.match(html, /data-act="shot-detail"/);
  assert.match(html, /data-shot-id="sb-c1-040"/);
  assert.match(html, /data-idx="40"/);
});

test("T1 源码契约:stage-node.js 仅 .main--wrap 解除截断——.main/.sub 原规则保留;尺寸上限与 syncSize 零改动(C7/U-P3①)", () => {
  const rule = (src, anchor) => src.slice(src.indexOf(anchor)).split("}")[0];
  assert.ok(STAGE_NODE_SRC.includes(".ms-row .main--wrap{"), "首句字段专用规则在案");
  const wrap = rule(STAGE_NODE_SRC, ".ms-row .main--wrap{");
  assert.match(wrap, /white-space:normal/);
  assert.doesNotMatch(wrap, /text-overflow/);
  assert.doesNotMatch(wrap, /overflow:hidden/);
  // 其它型的 .ms-row 行(单镜队列/轨道名)仍单行省略;sub 行截断语义保留(PRD 只要求三项完整)
  const main = rule(STAGE_NODE_SRC, ".ms-row .main{");
  assert.match(main, /white-space:nowrap/);
  assert.match(main, /text-overflow:ellipsis/);
  const sub = rule(STAGE_NODE_SRC, ".ms-row .sub{");
  assert.match(sub, /white-space:nowrap/);
  assert.match(sub, /overflow:hidden/);
  assert.match(sub, /text-overflow:ellipsis/);
  // C7 不翻:尺寸约束三档与 syncSize 趋方/硬帽逻辑原样
  assert.match(THEME_SRC, /maxSize:\s*720,/);
  assert.match(THEME_SRC, /hardMax:\s*760,/);
  const sync = fnBody(STAGE_NODE_SRC, "syncSize");
  assert.match(sync, /Math\.min\(SIZE\.hardMax/);
  assert.match(sync, /Math\.min\(SIZE\.maxSize, Math\.max\(w, h\)\)/);
  assert.match(sync, /targetW \* 1\.15/);
});

test("T1 sortTableRows/nextSort: 表头点击升/降切换;数值列按数序、空值恒沉底、同值保原序", () => {
  const { sortTableRows, nextSort } = detailT1;
  assert.equal(typeof sortTableRows, "function");
  assert.equal(typeof nextSort, "function");
  const rows = [
    { id: "a", index: 10, values: [10, "场2", "", "6 秒"] },
    { id: "b", index: 2, values: [2, "场10", "乙", "12 秒"] },
    { id: "c", index: 1, values: [1, null, "甲", null] },
  ];
  // 无排序=原序(表格不重排)
  assert.deepEqual(sortTableRows(rows, null).map((r) => r.id), ["a", "b", "c"]);
  // 镜号列(数值):升 1,2,10 / 降 10,2,1
  assert.deepEqual(sortTableRows(rows, { col: 0, dir: "asc" }).map((r) => r.id), ["c", "b", "a"]);
  assert.deepEqual(sortTableRows(rows, { col: 0, dir: "desc" }).map((r) => r.id), ["a", "b", "c"]);
  // 时长列「N 秒」按数值;空值(null)恒沉底,与升降无关
  assert.deepEqual(sortTableRows(rows, { col: 3, dir: "asc" }).map((r) => r.id), ["a", "b", "c"]);
  assert.deepEqual(sortTableRows(rows, { col: 3, dir: "desc" }).map((r) => r.id), ["b", "a", "c"]);
  // 文本列本地化序(numeric:场2<场10)
  assert.deepEqual(sortTableRows(rows, { col: 1, dir: "asc" }).map((r) => r.id), ["a", "b", "c"]);
  // nextSort:首点=升;同列再点=降⇄升;换列=升
  assert.deepEqual(nextSort(null, 2), { col: 2, dir: "asc" });
  assert.deepEqual(nextSort({ col: 2, dir: "asc" }, 2), { col: 2, dir: "desc" });
  assert.deepEqual(nextSort({ col: 2, dir: "desc" }, 2), { col: 2, dir: "asc" });
  assert.deepEqual(nextSort({ col: 2, dir: "desc" }, 5), { col: 5, dir: "asc" });
  // 越界列=不排序(原序)
  assert.deepEqual(sortTableRows(rows, { col: 99, dir: "asc" }).map((r) => r.id), ["a", "b", "c"]);
  // 纯函数:入参不被改写
  assert.deepEqual(rows.map((r) => r.id), ["a", "b", "c"]);
});

test("T1 chapterTableHTML: 16 列表头=labels 单源,首列 sticky 类+表头可排序,行带 shot-detail+shot-id,排序/选中态如实", () => {
  const { chapterTableHTML } = detailT1;
  assert.equal(typeof chapterTableHTML, "function");
  const labels = ["镜号", "场次", "画面描述", "视频描述", "时长", "景别", "运镜", "动作",
    "朝向", "空间关系", "情绪", "台词", "旁白", "音效", "关联资产", "绑定参考"];
  const table = { chapter: "chapter-001", count: 2, labels, rows: [
    { id: "sb-c1-001", index: 1,
      values: [1, "001-01", "巷口夜街。", "人流行进", "6 秒", "全景", "缓移", "入画 → 出画",
        "正面", "中轴", "紧绷", "台词一", "", "风", "独孤剑尘", "①夜街(场景)"] },
    { id: "sb-c1-002", index: 2,
      values: [2, "001-01", "客栈内。", null, "8 秒", null, null, null, null, null, null, null, null, null, null, null] },
  ] };
  const html = chapterTableHTML(table, { sort: { col: 4, dir: "desc" }, selectedId: "sb-c1-002" });
  assert.match(html, /<table/);
  const heads = [...html.matchAll(/<th[^>]*data-sort="(\d+)"[^>]*>([^<]*)/g)];
  assert.equal(heads.length, 16);
  assert.deepEqual(heads.map((m) => m[2]), labels);
  // 首列(镜号)sticky 冻结:表头 1 + 每行单元格(2 行)
  assert.equal((html.match(/class="dt-sticky"/g) || []).length, 1 + 2);
  // 排序态:当前列 aria-sort=descending,其余 none
  assert.match(html, /<th[^>]*data-sort="4"[^>]*aria-sort="descending"/);
  assert.equal((html.match(/aria-sort="none"/g) || []).length, 15);
  // 行=下钻入口(既有 shot-detail 通道);选中行如实标记
  assert.match(html, /<tr[^>]*data-act="shot-detail"[^>]*data-shot-id="sb-c1-001"/);
  assert.match(html, /<tr[^>]*class="is-selected"[^>]*>/);
  // md 列走 markdown;空值退化「—」,不吐 null/undefined
  assert.match(html, /入画 → 出画/);
  assert.doesNotMatch(html, />null<|undefined/);
  assert.match(html, /<td>/);
  // 渲染序如实按排序(时长降:8 秒在前)
  assert.ok(html.indexOf("sb-c1-002") < html.indexOf("sb-c1-001"));
});

test("T1 chapterSplitHTML: 左表右详情双栏(右栏 data-live=shot-pane);无右栏=单栏态", () => {
  const { chapterSplitHTML } = detailT1;
  assert.equal(typeof chapterSplitHTML, "function");
  const split = chapterSplitHTML("<table></table>", "<b>pane</b>");
  assert.match(split, /^<div class="dt-split">/);
  assert.match(split, /<div class="dt-split-left" data-live="shot-table-pane"><table><\/table><\/div>/);
  assert.match(split, /<div class="dt-split-right" data-live="shot-pane"><b>pane<\/b><\/div>/);
  const only = chapterSplitHTML("<table></table>", "");
  assert.match(only, /^<div class="dt-split dt-split--only">/);
  assert.doesNotMatch(only, /shot-pane/);
});

test("T1 loadChapterTableView: 整章 16 列一次取(表格态;清单路由零请求);路由回 error 字段=不可用", async () => {
  const { loadChapterTableView } = detailT1;
  assert.equal(typeof loadChapterTableView, "function");
  const calls = [];
  const table = { labels: Array.from({ length: 16 }, (_, i) => `列${i}`),
    rows: [{ id: "a", index: 1, values: [] }] };
  const view = await loadChapterTableView({ projectId: "p1", chapter: "chapter-001", payload: {} }, {
    fetchTable: async (query) => { calls.push(["table", query]); return table; },
    fetchList: async () => { calls.push(["list"]); return {}; },
  });
  assert.equal(view.view, "table");
  assert.equal(view.table, table);
  assert.match(view.html, /<table/);
  assert.deepEqual(calls, [["table", { project: "p1", chapter: "chapter-001" }]]);
  // 路由回 error 字段=不可用(走降级,不当空表)
  const errored = await loadChapterTableView({ projectId: "p1", chapter: "chapter-001", payload: {} }, {
    fetchTable: async () => ({ error: "项目 p1 不在册" }),
    fetchList: async () => ({ count: 0, shots: [] }),
  });
  assert.equal(errored.view, "list");
  assert.match(errored.html, /项目 p1 不在册/);
});

test("T1 loadChapterTableView 降级:表格路由失败→可读提示+清单模式(现数据面),不静默空表", async () => {
  const { loadChapterTableView } = detailT1;
  const listCalls = [];
  const view = await loadChapterTableView({ projectId: "p1", chapter: "chapter-001", payload: {} }, {
    fetchTable: async () => { throw new Error("HTTP 500"); },
    fetchList: async (query) => {
      listCalls.push(query);
      return { count: 1, shots: [{ index: 1, id: "sb-c1-001", title: "巷口夜街", lines: "台词一", duration: 6, state: "ready" }] };
    },
  });
  assert.equal(view.view, "list");
  assert.deepEqual(listCalls, [{ project: "p1", chapter: "chapter-001" }]);
  // 可读降级提示(带原因)+清单行仍在(点行下钻照旧)
  assert.match(view.html, /data-live="table-degrade"/);
  assert.equal(typeof view.notice, "string");
  assert.match(view.notice, /整章 16 列表格暂不可读/);
  assert.match(view.notice, /HTTP 500/);
  assert.match(view.html, /已降级为镜清单/);
  assert.match(view.html, /data-act="shot-detail"/);
  assert.match(view.html, /data-shot-id="sb-c1-001"/);
  assert.doesNotMatch(view.html, /<table/); // 不摆空表
});

test("T1 loadChapterTableView 降级:引擎停(两路皆拒)→可读提示+载荷清单可用;无载荷=可读错误,零空表", async () => {
  const { loadChapterTableView } = detailT1;
  const down = async () => { throw new TypeError("Failed to fetch"); };
  const request = { projectId: "p1", chapter: "chapter-001", payload: { tableRows: [
    { index: 1, id: "sb-c1-001", scene: "001-01", title: "巷口夜街", lines: "台词一",
      duration: 6, shotSize: "全景", cameraMove: "缓移" },
  ] } };
  const view = await loadChapterTableView(request, { fetchTable: down, fetchList: down });
  assert.equal(view.view, "payloadList");
  assert.match(view.html, /data-live="table-degrade"/);
  assert.match(view.html, /引擎不可达/); // 网络错误说人话,不吐 Failed to fetch
  assert.match(view.html, /data-act="shot-detail"/);
  assert.match(view.html, /data-shot-id="sb-c1-001"/);
  assert.match(view.html, /巷口夜街/);
  assert.doesNotMatch(view.html, /<table/);
  // 无载荷清单:可读错误面,仍不摆空表
  const bare = await loadChapterTableView(
    { projectId: "p1", chapter: "chapter-001", payload: {} },
    { fetchTable: down, fetchList: down });
  assert.equal(bare.view, "error");
  assert.match(bare.html, /dt-warn/);
  assert.match(bare.html, /整章分镜表暂不可读/);
  assert.match(bare.html, /引擎不可达/);
  assert.doesNotMatch(bare.html, /<table/);
});

test("T1 源码契约:整章取数走 /my_daoyan/shot_table 引擎直读;点行下钻过单源分派进左表右详情;返回回表;零浏览器持久化", () => {
  assert.match(DETAIL_SRC, /\/my_daoyan\/shot_table\?/);
  assert.match(DETAIL_SRC, /maximized: true/); // 恒铺满(AC-T1-1)
  // 点行下钻:表格态也过 resolveDetailRequest 单源(N2 同款纪律)
  const click = fnBody(DETAIL_SRC, "onRootClick");
  const shotBranch = click.slice(
    click.indexOf('"shot-detail"'), click.indexOf('"asset-detail"'));
  assert.match(shotBranch, /resolveDetailRequest\(/);
  assert.match(shotBranch, /showTableSelection\(/);
  // 返回回表(表格态)与返回清单(清单态)两口都在
  assert.match(DETAIL_SRC, /data-act="back-table"/);
  assert.match(click, /"back-table"/);
  assert.match(fnBody(DETAIL_SRC, "closeTableSelection"), /dt-split--only/);
  // 表头排序点击口;表头序号=列下标
  assert.match(click, /th\[data-sort\]/);
  // 排序态/选中态零浏览器持久化(P0:表格/排序态不落盘,刷新即失)
  assert.doesNotMatch(DETAIL_SRC, /localStorage|sessionStorage|indexedDB/);
  // 标题表收表格模式
  assert.match(DETAIL_SRC, /chapterTable: "整章分镜表"/);
});

test("T1 样式契约:横向滚动容器+首列 sticky 冻结+表头吸顶;表格态走零内边距层自持两栏", () => {
  const rule = (anchor) => DETAIL_SRC.slice(DETAIL_SRC.indexOf(anchor)).split("}")[0];
  assert.match(DETAIL_SRC,
    /\.dt-table th:first-child,\.dt-table td:first-child\{position:sticky;left:0;/);
  assert.match(rule(".dt-table th:first-child,.dt-table td:first-child{"), /white-space:nowrap/);
  assert.match(rule(".dt-table th{"), /position:sticky;top:0/);
  assert.match(rule(".dt-split-left{"), /overflow:auto/);
  assert.match(rule(".dt-split-right{"), /display:flex;flex-direction:column/);
  assert.match(rule(".dt-table{"), /width:max-content/);
  // 表格态用壳的零内边距层:内滚动归本件两栏,两栏撑满铺满浮层
  assert.match(DETAIL_SRC, /flush: true/);
  assert.match(rule(".dt-flush{"), /min-height:0/);
});

// ── 1201 第三期 T2(R6):分镜图整幅+人审态渲染+左图右信息+对比本地化 ──────────
// 裁定值:U-P5①(审核 kind 豁免去重)/U-P6 全①(复用 reviewStoryboardImage;磁贴吃
// humanApproved;独立角标层)/U-P7①(浮层内嵌读 mediaRef,零引擎写入)。
// AC-T2-1 的 DOM 读数/截图、AC-T2-2 的图占满高度、AC-T2-3/5 的真机链路=真机点验项;
// 本段钉纯函数面与源码契约。

test("T2 磁贴:有图磁贴无 .ph 占位、无图磁贴有;人审角标独立元素按 humanApproved 挂态(不 hover 恒显)", () => {
  const ui = storyboardPanelUI;
  const html = ui.render({ key: "storyboard", tiles: [
    { index: 1, id: "sb-1", title: "S01", preview: "my-shot-sb-1.jpg", hasImage: true, hasVideo: false, humanApproved: true },
    { index: 2, id: "sb-2", title: "S02", preview: "my-shot-sb-2.jpg", hasImage: true, hasVideo: false, humanApproved: false },
    { index: 3, id: "sb-3", title: "S03", hasImage: false, hasVideo: false },
  ] });
  const tiles = html.split('<div class="ms-tile"').slice(1);
  assert.equal(tiles.length, 3);
  // 占位字只在无图磁贴渲染(模板条件;1201 前恒渲染)
  assert.doesNotMatch(tiles[0], /class="ph"/);
  assert.doesNotMatch(tiles[1], /class="ph"/);
  assert.match(tiles[2], /<span class="ph">S03<\/span>/);
  // 人审角标:独立元素、data 属性挂态(U-P6① 载体①:不动现三色状态点语义)
  assert.match(tiles[0], /<span class="ms-tile-review" data-approved="true"[^>]*>/);
  assert.match(tiles[1], /<span class="ms-tile-review" data-approved="false"[^>]*>/);
  assert.match(tiles[1], />待审</); // 未审一眼可辨
  // 无分镜图的镜不属本门=无角标;现状态点 .sd 照旧(三色语义不动)
  assert.doesNotMatch(tiles[2], /ms-tile-review/);
  for (const tile of tiles) assert.match(tile, /<i class="sd" style="background:#(6ea8fe|4ec9a8|7d8ba1)"><\/i>/);
  // 老载荷(无 humanApproved 字段):有图磁贴按未审显示(fail-closed,与硬门同向)
  const legacy = ui.render({ key: "storyboard", tiles: [
    { index: 1, id: "sb-1", title: "S01", preview: "x.jpg", hasImage: true, hasVideo: false },
  ] });
  assert.match(legacy, /ms-tile-review" data-approved="false"/);
  // 视频镜(分镜图=关键帧首图)同样挂角标
  const video = ui.render({ key: "storyboard", tiles: [
    { index: 1, id: "sb-1", title: "S01", preview: "x.jpg", hasImage: false, hasVideo: true, humanApproved: true },
  ] });
  assert.match(video, /ms-tile-review" data-approved="true"/);
});

test("T2 磁贴样式契约:按宽度自适应列数的横幅画幅+图 contain 整幅;3/4 竖幅与 cover 退役;角标恒显", () => {
  const rule = (anchor) => STAGE_NODE_SRC.slice(STAGE_NODE_SRC.indexOf(anchor)).split("}")[0];
  assert.match(rule(".ms-tiles{"), /grid-template-columns:repeat\(auto-fill,minmax\(\d+px,1fr\)\)/);
  assert.doesNotMatch(STAGE_NODE_SRC, /repeat\(6,1fr\)/);
  assert.match(rule(".ms-tile{"), /aspect-ratio:16\/9/);
  assert.doesNotMatch(STAGE_NODE_SRC, /aspect-ratio:3\/4/);
  assert.match(rule(".ms-tile img{"), /object-fit:contain/);
  // 角标:左上角独立层,不依赖 hover,不挡右上状态点
  const badge = rule(".ms-tile .ms-tile-review{");
  assert.match(badge, /left:3px/);
  assert.match(badge, /top:3px/);
  assert.doesNotMatch(badge, /opacity:0/);
  assert.match(rule('.ms-tile .ms-tile-review[data-approved="true"]{'), /#4ec9a8/);
  assert.match(rule('.ms-tile .ms-tile-review[data-approved="false"]{'), /#f5cd6d/);
  // 尺寸上限与 syncSize 零改动(C7/U-P3①,承 T1 钉)
  assert.match(fnBody(STAGE_NODE_SRC, "syncSize"), /targetW \* 1\.15/);
});

test("T2 单镜详情=左图右信息:图列+信息列两栏;图 contain 占满可用高度,320px 上限退役;无图镜单栏", () => {
  const shot = { id: "sb-c1-001", state: "ready", imageUrl: "/x/a.png",
    columns: [["镜号", 1], ["画面描述", "塾馆巷口"], ["台词", "背囊里，归元又是一烫。"]] };
  const html = shotHTML(shot);
  assert.match(html, /class="dt-shot dt-shot--media"/);
  assert.match(html, /<div class="dt-shot-media"><img class="dt-shot-img"/);
  assert.match(html, /<div class="dt-shot-info">/);
  assert.ok(html.indexOf("dt-shot-media") < html.indexOf("dt-shot-info"), "图在左、信息在右");
  // 16 列/台词/徽章/动作面都落在信息列里
  const info = html.slice(html.indexOf('class="dt-shot-info"'));
  assert.match(info, /<dt>画面描述<\/dt>/);
  assert.match(info, /<dt>台词<\/dt>/);
  assert.match(info, /dt-badges/);
  assert.match(info, /dt-act-row/);
  const noImage = shotHTML({ id: "sb-c1-002", columns: [["镜号", 2]] });
  assert.match(noImage, /class="dt-shot"/);
  assert.doesNotMatch(noImage, /dt-shot-media/);
  const rule = (anchor) => DETAIL_SRC.slice(DETAIL_SRC.indexOf(anchor)).split("}")[0];
  // 单栏也要限制信息列高度，否则长正文把吸底操作推出浮层。
  assert.match(rule(".dt-shot{"), /display:grid/);
  assert.match(rule(".dt-shot{"), /grid-template-rows:minmax\(0,1fr\)/);
  assert.match(rule(".dt-shot--media{"), /grid-template-columns:minmax\(0,1\.1fr\) minmax\(0,1fr\)/);
  assert.match(rule(".dt-shot-media{"), /min-height:0/);
  // 图盒撑满图列(宽高 100%)+contain:放大到列允许的最大尺寸且保持原画幅
  // (自检实测:max-width/max-height 只缩不放,小图不放大=「占满可用高度」不成立)
  assert.match(rule(".dt-shot-media img{"), /object-fit:contain/);
  assert.match(rule(".dt-shot-media img{"), /width:100%;height:100%/);
  assert.doesNotMatch(DETAIL_SRC, /max-height:320px/);
  // 信息列自己滚(图列不随长文被推走)
  assert.match(rule(".dt-shot-info{"), /overflow:auto/);
});

test("分镜表窄栏: 音效描述独占一行，不被种子和秒数挤掉", () => {
  const styles = DETAIL_SRC.slice(DETAIL_SRC.indexOf(".dt-sfx{"), DETAIL_SRC.indexOf(".dt-sfx-input{"));
  assert.match(styles, /\.dt-sfx\{[^}]*container-type:inline-size/);
  const narrow = styles.split("@container (max-width:320px)")[1] ?? "";
  assert.match(narrow, /\.dt-sfx-fields\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(narrow, /\.dt-sfx-field:first-child\{[^}]*grid-column:1\/-1/);
});

test("T2 人审条:有图镜出条(状态+勾选+原因+两钮,初始禁用);通过须勾选、驳回须原因;无图镜不出条", () => {
  const pending = shotHTML({ id: "sb-c1-001", state: "ready", imageUrl: "/x/a.png", columns: [["镜号", 1]] },
    { humanApproved: false });
  assert.match(pending, /<div class="dt-review" data-live="review-bar" data-state="pending"/);
  assert.match(pending, /待审/);
  assert.match(pending, /<input type="checkbox" data-live="review-single"/);
  assert.match(pending, /具名角色各只出现一次/);
  assert.match(pending, /<input class="dt-review-reason" type="text" data-live="review-reason"/);
  assert.match(pending, /data-act="storyboard-review" data-status="approved"[^>]*\sdisabled/);
  assert.match(pending, /data-act="storyboard-review" data-status="rejected"[^>]*\sdisabled/);
  assert.match(pending, /data-live="review-status"/);
  const approved = shotHTML({ id: "sb-c1-001", imageUrl: "/x/a.png", columns: [["镜号", 1]] },
    { humanApproved: true });
  assert.match(approved, /data-live="review-bar" data-state="approved"/);
  assert.match(approved, />已通过</);
  // 状态未知(快照未取到/宿主章不一致)=如实「未知」,不冒充待审
  const unknown = shotHTML({ id: "sb-c1-001", imageUrl: "/x/a.png", columns: [["镜号", 1]] },
    { humanApproved: null });
  assert.match(unknown, /data-state="unknown"/);
  assert.match(unknown, /未知/);
  assert.doesNotMatch(shotHTML({ id: "sb-c1-002", columns: [["镜号", 2]] }), /dt-review/);
  // 人审条/勾选/原因不落任何浏览器存储(源码契约)
  assert.doesNotMatch(DETAIL_SRC, /localStorage|sessionStorage|indexedDB/);
});

test("T2 人审条钮可用性(纯函数):通过=勾选才可用;驳回=原因非空才可用;提交中两钮皆禁", () => {
  const { reviewButtonsState } = detailT1;
  assert.equal(typeof reviewButtonsState, "function");
  assert.deepEqual(reviewButtonsState({ single: false, reason: "", busy: false }),
    { approve: false, reject: false });
  assert.deepEqual(reviewButtonsState({ single: true, reason: "", busy: false }),
    { approve: true, reject: false });
  assert.deepEqual(reviewButtonsState({ single: false, reason: "  眼神不对 ", busy: false }),
    { approve: false, reject: true });
  assert.deepEqual(reviewButtonsState({ single: true, reason: "x", busy: true }),
    { approve: false, reject: false });
});

test("T2 人审写路源码契约:暂存 POST+快照读取统一走 bridgeFetch;动作唯一发起点=点击 handler;可等待提交", () => {
  assert.match(DETAIL_SRC,
    /import \{[^}]*\bbridgeFetch\b[^}]*\bpostActionAwaitable\b[^}]*\} from "\.\.\/bridge-action\.js"/);
  assert.match(DETAIL_SRC, /\/comfy\/bridge\/stage\/review/);
  // 快照读取(人审态数据源,F10:浮层自拉,不依赖页面 2s 轮询)
  assert.match(DETAIL_SRC, /bridgeFetch\(`\$\{BRIDGE_URL\}\/comfy\/bridge\/storyboards`\)/);
  // 写路:postActionAwaitable("storyboard-review") 代码面恰一处(剥注释后数),且在
  // submitStoryboardReview 内
  const DETAIL_CODE = DETAIL_SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.equal((DETAIL_CODE.match(/postActionAwaitable\("storyboard-review"/g) || []).length, 1);
  const submit = fnBody(DETAIL_SRC, "submitStoryboardReview");
  assert.match(submit, /postActionAwaitable\("storyboard-review", saveId/);
  // 载荷结构化暂存(status/singleAppearancePassed/reasons),不走 note 编码
  assert.match(submit, /singleAppearancePassed/);
  assert.match(submit, /reasons/);
  // 唯一触发面=用户点击 handler(onRootClick 的 data-act 分支);提交函数全文件恰一处调用
  assert.equal((DETAIL_SRC.match(/submitStoryboardReview\(/g) || []).length, 2); // 定义 1 + 调用 1
  const click = fnBody(DETAIL_SRC, "onRootClick");
  assert.match(click, /act === "storyboard-review"/);
  assert.match(click, /submitStoryboardReview\(/);
  // 回执后重拉快照翻人审条(F10〔评修〕)
  const refresh = fnBody(DETAIL_SRC, "refreshReviewBar");
  assert.match(fnBody(DETAIL_SRC, "submitStoryboardReview"), /refreshReviewBar\(/);
  assert.equal(typeof refresh, "string");
});

test("T2 对比入口本地化:compare-local 点击直开对比浮层;不再发 compare-frames/compare-video(AC-T2-6)", () => {
  const click = fnBody(DETAIL_SRC, "onRootClick");
  assert.match(click, /act === "compare-local"/);
  assert.match(click, /openCompare\(/);
  // detail.js 全文件零 compare-frames/compare-video 桥 kind 发出
  assert.doesNotMatch(DETAIL_SRC, /submitBridgeAction\("compare-(frames|video)"/);
  assert.doesNotMatch(DETAIL_SRC, /data-kind="compare-(frames|video)"/);
  // 对比件不 import 节点件本体(U-P7①:不造 A-B 引用落 temp,零引擎写入)
  const compareSrc = readFileSync(path.resolve(HERE, "./compare.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // 代码面(剥注释)
  assert.doesNotMatch(compareSrc, /my-image-ab-compare|my-video-ab-compare|addDOMWidget|abCompare/i);
});

// ── 1202 晚整改 F-2:回执对号(连审两镜不串台;失败不显示成成功)────────────────
// 根因:动作结果环项此前不带对号键(宿主环项只带 kind/ok/message/at/origin),画布侧
// waitForActionReceipt 只按「同 kind 且 at≥提交时刻−1s 取最早」认领——连审两镜时后一镜
// 会把前一次回执当自己的(前一笔成功、后一笔失败=后一笔显示成成功)。
// 修法(主会话代裁 D-7):宿主环项带 note(=暂存 saveId)→ 画布按 note 精确对号;同 kind 可
// 并发在途,不拒任何一次点击(U-P5① 逐次点击都必须送达);at≥提交时刻(严格)与「结局未知
// 两次只读」保留。

test("F-2 waitForActionReceipt: 环项带对号键 note 时按 note 精确对号——后一镜领自己的失败回执,不被前一镜的成功顶替", async () => {
  const { waitForActionReceipt } = detailT1;
  // 前一镜(save-aaa)通过在前;后一镜(save-bbb)失败在后。旧实现按 at≥since 取最早=领到 save-aaa 的成功
  const snapshot = { lastActions: [
    { kind: "storyboard-review", ok: true, message: "", at: 5000, note: "save-aaa" },
    { kind: "storyboard-review", ok: false, message: "镜 sb-2 不在当前章分镜", at: 5010, note: "save-bbb" },
    { kind: "stage-doc-save", ok: true, message: "", at: 5020, note: "save-bbb" }, // 别 kind 同 note 不认
  ] };
  const options = { fetchSnapshot: async () => snapshot, sleep: async () => {} };
  const mine = await waitForActionReceipt("storyboard-review", 4000, { ...options, note: "save-bbb" });
  assert.equal(mine.ok, false);
  assert.equal(mine.message, "镜 sb-2 不在当前章分镜");
  const earlier = await waitForActionReceipt("storyboard-review", 4000, { ...options, note: "save-aaa" });
  assert.equal(earlier.ok, true);
});

test("F-2 waitForActionReceipt: 提交带 note 而环项不带 note=无从对号,不拿时刻冒认(如实超时);调用方没给 note → 严格 at≥提交时刻(−1s 余量退役)", async () => {
  const { waitForActionReceipt } = detailT1;
  let clock = 10000;
  // 假时钟:sleep 推进时钟(真实节奏仍由注入的 sleep 掌握,零真定时器)
  const unkeyed = { lastActions: [{ kind: "storyboard-review", ok: true, message: "", at: 10001 }] };
  const keyed = await waitForActionReceipt("storyboard-review", 10000, {
    fetchSnapshot: async () => unkeyed, sleep: async (ms) => { clock += ms; }, now: () => clock,
    timeoutMs: 3000, intervalMs: 1000, note: "save-aaa",
  });
  assert.equal(keyed, null, "环项没有对号键=不认领(宁可如实「结果未知」,不拿时刻冒认别笔的成功)");
  clock = 10000;
  const stale = { lastActions: [{ kind: "storyboard-review", ok: true, message: "", at: 9999 }] };
  const noNoteStale = await waitForActionReceipt("storyboard-review", 10000, {
    fetchSnapshot: async () => stale, sleep: async (ms) => { clock += ms; }, now: () => clock,
    timeoutMs: 3000, intervalMs: 1000,
  });
  assert.equal(noNoteStale, null, "at=9999<提交时刻 10000 的回执不得被认领(旧 −1s 余量会领走)");
  const noNoteFresh = await waitForActionReceipt("storyboard-review", 10000, {
    fetchSnapshot: async () => unkeyed, sleep: async () => {},
  });
  assert.equal(noNoteFresh.ok, true, "没带 note 的提交按严格时刻认领 at≥提交时刻 的回执");
  // 旧调用形态「提交时刻−1000」在源码里退役(两处调用点都改为严格提交时刻+带 note)
  const DETAIL_CODE = DETAIL_SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(DETAIL_CODE, /submittedAt - 1000/);
  assert.doesNotMatch(readFileSync(path.resolve(HERE, "./doc.js"), "utf8"), /submittedAt - 1000/);
});

test("F-2 连审两镜(机器例;D-7): 前一镜在途时后一镜照常提交——两笔点击各得各的回执;前笔成功+后笔失败=后笔显示失败(不被顶替);零拒点", async () => {
  const { submitWithReceipt, resetReceiptStateForTests } = detailT1;
  assert.equal(typeof submitWithReceipt, "function");
  resetReceiptStateForTests();
  let clock = 10000;
  const polls = [];   // 每次快照拉取的应答(函数=可挂起的应答)
  const log = [];
  const refused = [];
  const tokens = { claimed: [], settled: [] };
  const fetchSnapshot = async () => {
    const next = polls.shift();
    return typeof next === "function" ? next() : (next ?? { lastActions: [] });
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const base = {
    kind: "storyboard-review", label: "人审", fetchSnapshot,
    sleep: async (ms) => { clock += ms; }, // 假时钟:sleep 推进时钟
    now: () => clock, timeoutMs: 60000, intervalMs: 1,
    onRefused: (message) => refused.push(message),
    onClaimed: (token) => { tokens.claimed.push(token); },
    onSettled: (token) => { tokens.settled.push(token); },
  };
  // 镜 A:提交后停在快照拉取上(宿主尚未回执)
  let releaseA;
  const parkedA = new Promise((resolve) => { releaseA = resolve; });
  polls.push(() => parkedA);
  const pendingA = submitWithReceipt({ ...base,
    stash: async () => { log.push("stash:A"); return "save-aaa"; },
    post: async (note) => { log.push(`post:${note}`); } });
  await settle(); await settle(); await settle();
  assert.deepEqual(log, ["stash:A", "post:save-aaa"], "镜 A 已提交并停在等回执");
  // 镜 B(连审:A 在途时点):照常提交,不等 A、不被拒
  let releaseB;
  const parkedB = new Promise((resolve) => { releaseB = resolve; });
  polls.push(() => parkedB);
  const pendingB = submitWithReceipt({ ...base,
    stash: async () => { log.push("stash:B"); return "save-bbb"; },
    post: async (note) => { log.push(`post:${note}`); } });
  await settle(); await settle(); await settle();
  assert.deepEqual(log, ["stash:A", "post:save-aaa", "stash:B", "post:save-bbb"], "两笔点击都已送达(逐次点击都必须送达)");
  assert.deepEqual(refused, [], "带对号键的动作不被单飞闸拒");
  // A 的成功回执先到(带 note):只被 A 认领;B 仍在等
  releaseA({ lastActions: [{ kind: "storyboard-review", ok: true, message: "", at: clock, note: "save-aaa" }] });
  const resultA = await pendingA;
  assert.equal(resultA.submitted, true);
  assert.equal(resultA.receipt.ok, true);
  // B 的失败回执到:A 的成功仍在环里,B 只认自己的
  releaseB({ lastActions: [
    { kind: "storyboard-review", ok: true, message: "", at: clock, note: "save-aaa" },
    { kind: "storyboard-review", ok: false, message: "镜 sb-2 不在当前章分镜", at: clock + 5, note: "save-bbb" }] });
  const resultB = await pendingB;
  assert.equal(resultB.submitted, true);
  assert.equal(resultB.receipt.ok, false, "后一镜的失败回执不得被前一镜的成功顶替");
  assert.equal(resultB.receipt.message, "镜 sb-2 不在当前章分镜");
  // 忙态各归各:两笔各有自己的令牌,收尾各自结清(调用方据令牌分清谁的忙)
  assert.equal(tokens.claimed.length, 2);
  assert.equal(new Set(tokens.claimed).size, 2);
  assert.deepEqual([...tokens.settled].sort(), [...tokens.claimed].sort());
  resetReceiptStateForTests();
});

test("F-2 超时未回执=结局未知: 再点只读两次(快照一次、动作队列一次)定它的结局——仍在队列=拒并提示;见到那笔回执(按 note)才放开", async () => {
  const { submitWithReceipt, resetReceiptStateForTests } = detailT1;
  resetReceiptStateForTests();
  let clock = 10000;
  let fetches = 0;
  const fetchSnapshot = async () => { fetches += 1; return { lastActions: [] }; };
  let queueReads = 0;
  // 那笔(note=save-aaa)仍在宿主动作队列里=宿主还没消费
  const pendingNotes = async () => { queueReads += 1; return new Set(["save-aaa"]); };
  const refused = [];
  const stash = async () => "save-aaa";
  const post = async () => {};
  const first = await submitWithReceipt({
    kind: "stage-doc-save", label: "文档保存", fetchSnapshot,
    sleep: async (ms) => { clock += ms; }, // 假时钟:sleep 推进时钟
    now: () => clock, timeoutMs: 2000, intervalMs: 1000, stash, post,
    onRefused: (message) => refused.push(message),
  });
  assert.deepEqual(first, { submitted: true, receipt: null }, "超时=无回执(如实,不冒充成功)");
  // 结局未知期间再点:只读两次(零定时器),仍无回执=拒
  const before = fetches;
  const second = await submitWithReceipt({
    kind: "stage-doc-save", label: "文档保存", fetchSnapshot, pendingNotes,
    sleep: async (ms) => { clock += ms; },
    now: () => clock, stash, post, onRefused: (message) => refused.push(message),
  });
  assert.deepEqual(second, { submitted: false });
  assert.equal(fetches - before, 1, "再点只查一次快照,零定时器");
  assert.equal(queueReads, 1, "快照无回执才读一次动作队列(仍在本 kind 的这次点击里,零定时器)");
  assert.match(refused[0], /文档保存/);
  assert.match(refused[0], /结果未知/);
  // 那笔回执到(带 note)→ 放开
  const snapshotWithReceipt = async () => ({ lastActions: [{ kind: "stage-doc-save", ok: true, message: "", at: clock - 999, note: "save-aaa" }] });
  clock += 1000;
  const third = await submitWithReceipt({
    kind: "stage-doc-save", label: "文档保存", fetchSnapshot: snapshotWithReceipt,
    sleep: async (ms) => { clock += ms; },
    now: () => clock, stash, post,
  });
  assert.equal(third.submitted, true);
  assert.equal(third.receipt.ok, true);
  resetReceiptStateForTests();
});

test("F-2 结局未知后那笔已被宿主消费(不在动作队列)→ 放旧占新;新提交只认自己的 note(环里的旧成功回执不认领);队列读不到=保守不放", async () => {
  const { submitWithReceipt, resetReceiptStateForTests } = detailT1;
  resetReceiptStateForTests();
  let clock = 10000;
  const polls = [];   // 每次快照拉取的应答(函数=届时求值的应答)
  const fetchSnapshot = async () => {
    const next = polls.shift();
    return typeof next === "function" ? next() : (next ?? { lastActions: [] });
  };
  const base = { kind: "storyboard-review", label: "人审", fetchSnapshot,
    sleep: async (ms) => { clock += ms; }, now: () => clock, timeoutMs: 1000, intervalMs: 1000 };
  const first = await submitWithReceipt({ ...base, stash: async () => "save-aaa", post: async () => {},
    pendingNotes: async () => new Set(["save-aaa"]) });
  assert.deepEqual(first, { submitted: true, receipt: null }, "第一笔超时=结局未知");
  // 队列读不到=保守不放(不拿「读不到」当「已消费」)
  const refused = [];
  polls.push({ lastActions: [] });
  const blind = await submitWithReceipt({ ...base, stash: async () => "save-bbb", post: async () => {},
    pendingNotes: async () => null, onRefused: (message) => refused.push(message) });
  assert.deepEqual(blind, { submitted: false });
  assert.match(refused[0], /结果未知/);
  // 那笔已被宿主消费(不在队列;回执被挤出 20 环)→ 放旧占新,第二笔照常提交
  clock += 5000;
  const posted = [];
  const stale = { kind: "storyboard-review", ok: true, message: "", at: clock + 1 }; // 旧回执(无键;晚于第二笔提交时刻)
  polls.push({ lastActions: [] },                 // 清场时的一次快照
    { lastActions: [stale] },                     // 第二笔等回执:先只看到旧回执=不认领
    () => ({ lastActions: [stale,                                 // 下一轮:旧回执仍在,第二笔自己的失败回执到了
      { kind: "storyboard-review", ok: false, message: "镜 sb-2 不在当前章分镜", at: clock + 5, note: "save-bbb" }] }));
  const second = await submitWithReceipt({ ...base, stash: async () => "save-bbb",
    post: async (note) => { posted.push(note); }, pendingNotes: async () => new Set() });
  assert.deepEqual(posted, ["save-bbb"]);
  assert.equal(second.submitted, true);
  assert.equal(second.receipt.ok, false, "只认自己的回执(环里别笔的成功回执不认领,哪怕它晚于提交时刻)");
  assert.equal(second.receipt.message, "镜 sb-2 不在当前章分镜");
  resetReceiptStateForTests();
});

test("F-2 写路源码契约: 人审提交与文档保存都经 submitWithReceipt 对号骨架;按 note 对号、零单飞闸、提交时刻不再减 1s;人审提交期间换镜=不往别镜的人审条上写状态", () => {
  const DOC_SRC = readFileSync(path.resolve(HERE, "./doc.js"), "utf8");
  const submit = fnBody(DETAIL_SRC, "submitStoryboardReview");
  assert.match(submit, /await submitWithReceipt\(\{\s*kind: "storyboard-review", label: "人审"/);
  assert.match(submit, /post: \(saveId\) => postActionAwaitable\("storyboard-review", saveId, projectId, chapter\)/);
  assert.match(submit, /const gone = \(\) => currentShotId\(\) !== shotId;/);
  // 首个 await 之后的状态/busy 写入都过 gone() 守卫(不往别镜的人审条上写「已记录/失败」、
  // 不改别镜的 busy):无守卫的调用只许是提交前(尚无 await)的身份缺失提示这一处
  const unguarded = submit.split("\n").filter((line) =>
    /setReviewStatus\(|setReviewBusy\(/.test(line) && !/if \(!gone\(\)\)/.test(line));
  assert.equal(unguarded.length, 1);
  assert.match(unguarded[0], /无法提交人审/);
  // (saveDoc 的参数表带 `= {}` 缺省花括号,花括号配对截体会截停在参数表——按源码区间截)
  const saveAt = DOC_SRC.indexOf("async function saveDoc(");
  const save = DOC_SRC.slice(saveAt, DOC_SRC.indexOf("function onRootClick", saveAt));
  assert.match(save, /await submitWithReceipt\(\{\s*kind: "stage-doc-save", label: "文档保存"/);
  assert.match(save, /post: \(saveId\) => postActionAwaitable\("stage-doc-save", saveId, projectId, episodeId\)/);
  // 对号骨架:严格提交时刻、带 note、零常驻定时器(重试节奏只来自注入的 sleep)
  const skeleton = fnBody(DETAIL_SRC, "submitWithReceipt");
  assert.match(skeleton, /submittedAt = \(input\.now \|\| Date\.now\)\(\);/);
  assert.match(skeleton, /waitForActionReceipt\(kind, submittedAt, \{ \.\.\.receiptOptions, note \}\)/);
  assert.doesNotMatch(skeleton, /setInterval\(|setTimeout\(/);
  // 单飞闸退役(D-7:带对号键的动作不拒;结局未知清场保留=只读两次,零定时器)
  assert.doesNotMatch(DETAIL_SRC, /正在等待宿主回执|claimActionSlot|actionSlots/);
  // (clearUncertainSubmissions 的参数表带 `= {}` 缺省花括号,花括号配对截体会截停在参数表——按源码区间截)
  const clearAt = DETAIL_SRC.indexOf("export async function clearUncertainSubmissions(");
  assert.ok(clearAt >= 0);
  const clear = DETAIL_SRC.slice(clearAt, DETAIL_SRC.indexOf("/**", clearAt));
  assert.doesNotMatch(clear, /setInterval\(|setTimeout\(/);
  assert.match(clear, /Number\(item\.at\) >= submission\.since/);
  // 零浏览器持久化(对号态只住内存)
  assert.doesNotMatch(DETAIL_SRC, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(DOC_SRC, /localStorage|sessionStorage|indexedDB/);
});

// ── 1202 晚整改 F-3:T1 降级死胡同(引擎停时降级清单点行必败且无返回)──────────────
// 根因:降级清单(镜清单路由/节点载荷清单)在场时点行→showRequest(shot)先把浮层换成「读取中」
// →引擎停→catch 只渲 errorHTML(error.message):裸串(Failed to fetch)且没有返回钮——
// 降级清单已不在屏上,只能关浮层重开。
test("F-3 shotLoadFailureHTML(纯函数): 降级清单在场=带「返回镜清单」钮(back-list 回放已渲染清单,不复取);原因一律说人话", () => {
  const { shotLoadFailureHTML } = detailT1;
  assert.equal(typeof shotLoadFailureHTML, "function");
  const degraded = shotLoadFailureHTML({ back: "list", error: new TypeError("Failed to fetch") });
  assert.match(degraded, /data-act="back-list"/);
  assert.match(degraded, /◀ 返回镜清单/);
  assert.match(degraded, /引擎不可达\(未启动或网络不通\)/);
  assert.doesNotMatch(degraded, /Failed to fetch/); // 裸串不进用户面
  // 非降级来路(整页单镜/清单态正常下钻)不出返回钮;非网络错保留原 message
  const plain = shotLoadFailureHTML({ back: "", error: new TypeError("Failed to fetch") });
  assert.doesNotMatch(plain, /back-list/);
  assert.match(plain, /引擎不可达/);
  const http = shotLoadFailureHTML({ back: "list", error: new Error("HTTP 500") });
  assert.match(http, /HTTP 500/);
  // 消息转义(不把错误串当 HTML 执行)
  assert.match(shotLoadFailureHTML({ back: "", error: new Error("<b>x</b>") }), /&lt;b&gt;x&lt;\/b&gt;/);
});

test("评审意见(b,1203) showTableSelection catch 源码契约: 表格态右栏单镜读取失败=说人话的 readableLoadError,不渲裸 error.message;全件零裸串", () => {
  const sel = fnBody(DETAIL_SRC, "showTableSelection");
  const catchAt = sel.lastIndexOf("} catch (error) {");
  assert.ok(catchAt > -1, "showTableSelection 有 catch 分支");
  const catchBody = sel.slice(catchAt);
  assert.match(catchBody, /pane\.innerHTML = errorHTML\(readableLoadError\(error\)\);/);
  assert.doesNotMatch(catchBody, /errorHTML\(error\?\.message\)/); // 裸 Failed to fetch 不进右栏
  // 整件:用户面的读取失败原因一律过 readableLoadError(showRequest 的 catch 早已如此)
  assert.doesNotMatch(DETAIL_SRC, /errorHTML\(error\?\.message\)/);
});

test("F-3/F-3b showRequest catch 分支源码契约: 下钻读取失败且「有清单可回」(shot 与 chapterShots 对齐兜底两种下钻)=渲返回钮+可读原因;不再渲裸 error.message;返回=只回放不复取", () => {
  // (showRequest 的参数表带 `= {}` 缺省花括号,花括号配对截体会截停在参数表——按源码区间截)
  const show = sliceFn("export async function showRequest(", "function applyTableSort(");
  const catchAt = show.lastIndexOf("} catch (error) {");
  assert.ok(catchAt > -1, "showRequest 有 catch 分支");
  const catchBody = show.slice(catchAt);
  // F-3b:两种下钻都认;「有清单可回」由 listReturnHTML 判(降级 HTML 或现清单数据)
  assert.match(catchBody, /const back = \(request\.mode === "shot" \|\| request\.needAlign === true\) && listReturnHTML\(current\) \? "list" : "";/);
  assert.match(catchBody, /render\(TITLES\[request\.mode\] \|\| "详情", sub, shotLoadFailureHTML\(\{ back, error \}\)\)/);
  assert.doesNotMatch(catchBody, /errorHTML\(error\?\.message\)/);
  assert.doesNotMatch(catchBody, /request\.mode === "shot" && current\?\.degradeHTML/); // 旧判据(对 chapterShots 恒空)退役
  // 下钻时把「回得去的清单」接过来(存成 degradeHTML);对齐兜底对上镜后进单镜也标 fromList
  assert.match(show, /const carry = request\.mode === "shot" \|\| request\.needAlign === true;\s*const returnHTML = carry \? listReturnHTML\(current\) : "";\s*current = \{[\s\S]*?degradeHTML: returnHTML \|\| null,/);
  assert.match(show, /if \(id\) return showRequest\(\{ \.\.\.request, mode: "shot", shotId: id, needAlign: false, fromList: true \}\);/);
  // 返回钮的处理:只回放(两路都不复取——函数体内零 showRequest 调用),点钮分支只调 returnToList
  const ret = sliceFn("export function returnToList(", "function onRootClick(event) {");
  assert.match(ret, /const html = listReturnHTML\(current\);/);
  assert.match(ret, /if \(!current \|\| !html\) return false;/);
  assert.match(ret, /render\(TITLES\.chapterShots, current\.request\.chapter \|\| "", html\);/);
  assert.doesNotMatch(ret, /showRequest\(|fetchShotDetail\(|fetch\(/);
  const click = fnBody(DETAIL_SRC, "onRootClick");
  assert.match(click, /if \(act === "back-list"\) \{\s*returnToList\(\);\s*return;\s*\}/);
  // 回得去的清单=纯函数,两路都只用内存里已有的
  const listReturn = fnBody(DETAIL_SRC, "listReturnHTML");
  assert.match(listReturn, /state\.degradeHTML/);
  assert.match(listReturn, /chapterListHTML\(state\.listData\)/);
  assert.doesNotMatch(listReturn, /fetch|showRequest\(/);
});

// ── 1203 真机复验整改 F-3b:「有清单可回」就给「◀ 返回镜清单」(行为例,复现真机形态)────────
// 根因(research/real-machine-acceptance-1202-r2.md D.3/D.4):生产载荷 tableRows 十字段不带 id
// (stage-payload-map.ts:162-172)→ payloadListHTML 的 data-shot-id 为空 → 点行经
// resolveDetailRequest 走「旧行缺 id」对齐兜底 mode:"chapterShots"+needAlign(不是 mode:"shot")
// → catch 只认 mode==="shot" 且 degradeHTML 在场,对它恒给空;残留②同根:引擎在时开整章镜清单
// (current.listData 在、degradeHTML 空)→ 杀引擎 → 点行,单镜失败面无钮、清单被顶掉。
// 下列例=真 showRequest(渲染/取数注入)+真 resolveDetailRequest+真 returnToList,不是源码串契约。

/** 引擎停(真机=fetch 抛 TypeError Failed to fetch) */
const engineDown = async () => { throw new TypeError("Failed to fetch"); };

/** 真机载荷行形状(evidence-r2-1203/storyboardTable-payload-rows.json row0 十一字段,无 id) */
function payloadRow(index) {
  return {
    index, scene: "金水河码头", title: `铅灰雾浮在金水河面上 ${index}`,
    description: "铅灰雾浮在金水河面上,雾底压着几十盏风灯", shotSize: "大远景",
    cameraMove: "极缓推(自河面雾带推向高台)", duration: 10, lines: "赵四(凶横):手脚麻利些。",
    action: "赵四一脚踩断锚立于高台", sound: "音效:江风声", assets: "赵四、青盐鞭、灵矿",
  };
}

/** 渲染替身:记每次 renderShell 的(标题,正文);不碰 DOM */
function renderSpy() {
  const calls = [];
  const renderShell = (title, sub, body) => { calls.push({ title, sub, body }); return body; };
  return { calls, renderShell };
}

const rowCount = (html) => (html.match(/data-act="shot-detail"/g) || []).length;

test("F-3b 真机形态(行为例): 引擎停→整章表降级为载荷清单(行无 id)→点首行走对齐兜底 chapterShots→失败面带「◀ 返回镜清单」;返回=清单在场、零复取", async () => {
  const { showRequest, resolveDetailRequest, returnToList, closeDetail } = detailT1;
  assert.equal(typeof showRequest, "function");
  closeDetail(); // 清上一例的内存态(与关浮层同口:current/tableState 置空)
  const rows = Array.from({ length: 19 }, (_item, i) => payloadRow(i + 1));
  const { calls, renderShell } = renderSpy();
  let fetches = 0;
  const down = async () => { fetches += 1; throw new TypeError("Failed to fetch"); };
  const opened = { mode: "chapterTable", projectId: "p1", chapter: "chapter-001", payload: { tableRows: rows } };
  // ① 开整章表:表格路由/清单路由皆拒 → 节点载荷清单在场(19 行)
  assert.equal(await showRequest(opened,
    { fetchTable: down, fetchList: down, fetchShotDetail: down, renderShell }), true);
  assert.equal(calls.at(-1).title, "整章镜清单");
  assert.match(calls.at(-1).body, /data-live="table-degrade"/);
  assert.equal(rowCount(calls.at(-1).body), 19);
  assert.match(calls.at(-1).body, /data-shot-id="" data-idx="1"/); // 载荷行无 id:不编造
  // ② 点首行=onRootClick 的 shot-detail 分支:清单态 request(降级后 current.request 的形状)
  //    + 行上的 data-shot-id(空)过单源分派 → 真机形态:mode:"chapterShots"+needAlign
  const listRequest = { ...opened, mode: "chapterShots", needAlign: false, fromList: false };
  const next = resolveDetailRequest({ ...listRequest, act: "shot-detail", shotId: "" });
  assert.equal(next.mode, "chapterShots");
  assert.equal(next.needAlign, true);
  assert.equal(await showRequest(next, { fetchShotDetail: down, renderShell }), false);
  const face = calls.at(-1);
  assert.match(face.body, /data-act="back-list"/); // ← 修前红:此形态失败面恒无返回钮
  assert.match(face.body, /◀ 返回镜清单/);
  assert.match(face.body, /引擎不可达\(未启动或网络不通\)/);
  assert.doesNotMatch(face.body, /Failed to fetch/);
  // ③ 点「返回镜清单」:清单在场(回放内存里的,不复取——引擎仍停,复取必败)
  const before = fetches;
  assert.equal(returnToList({ renderShell, fetchShotDetail: down }), true);
  const back = calls.at(-1);
  assert.equal(back.title, "整章镜清单");
  assert.equal(rowCount(back.body), 19, "返回后 19 行载荷清单在场");
  assert.match(back.body, /data-live="table-degrade"/);
  assert.equal(fetches, before, "返回=回放,零复取");
  assert.doesNotMatch(back.body, /data-act="back-list"/); // 回到清单本身,不套返回钮
  // ④ 回到清单后再点另一行:失败面仍有返回钮(清单态没被上一次下钻吃掉)
  const again = resolveDetailRequest({ ...listRequest, act: "shot-detail", shotId: "" });
  assert.equal(await showRequest(again, { fetchShotDetail: down, renderShell }), false);
  assert.match(calls.at(-1).body, /data-act="back-list"/);
  closeDetail();
});

test("F-3b 残留②(行为例): 引擎在时开整章镜清单(行带 id)→引擎停→点行:单镜失败面带返回钮;返回=清单回放、零复取", async () => {
  const { showRequest, resolveDetailRequest, returnToList, closeDetail } = detailT1;
  closeDetail();
  const shots = Array.from({ length: 19 }, (_item, i) => ({
    id: `sb-chapter-001-${String(i + 1).padStart(3, "0")}`, index: i + 1, title: `分镜 ${i + 1}`,
    lines: "台词", duration: 10, state: "ready",
  }));
  let engineUp = true;
  let fetches = 0;
  const fetchShotDetail = async (params) => {
    fetches += 1;
    if (!engineUp) throw new TypeError("Failed to fetch");
    return params.shot_id ? { shot: { id: params.shot_id, columns: [] } } : { shots, count: 19 };
  };
  const { calls, renderShell } = renderSpy();
  const listRequest = { mode: "chapterShots", projectId: "p1", chapter: "chapter-001", payload: null };
  assert.equal(await showRequest(listRequest, { fetchShotDetail, renderShell }), true);
  assert.equal(rowCount(calls.at(-1).body), 19); // 引擎在:整章镜清单在场,行带 shot id
  assert.match(calls.at(-1).body, /data-shot-id="sb-chapter-001-001"/);
  engineUp = false; // 杀引擎
  const next = resolveDetailRequest({ ...listRequest, act: "shot-detail", shotId: "sb-chapter-001-001" });
  assert.equal(next.mode, "shot");
  assert.equal(next.fromList, true);
  assert.equal(await showRequest(next, { fetchShotDetail, renderShell }), false);
  assert.match(calls.at(-1).body, /data-act="back-list"/); // ← 修前红:degradeHTML 空=无钮
  assert.match(calls.at(-1).body, /◀ 返回镜清单/);
  assert.match(calls.at(-1).body, /引擎不可达\(未启动或网络不通\)/);
  // 返回:回放已取到的清单(零复取——引擎仍停)
  const before = fetches;
  assert.equal(returnToList({ renderShell, fetchShotDetail }), true);
  assert.equal(calls.at(-1).title, "整章镜清单");
  assert.equal(rowCount(calls.at(-1).body), 19, "返回后 19 行清单在场");
  assert.match(calls.at(-1).body, /data-shot-id="sb-chapter-001-001"/);
  assert.equal(fetches, before, "返回=回放,零复取");
  closeDetail();
});

test("F-3b 边界(行为例): 没有清单可回(新开清单即失败)=失败面不给返回钮、返回键不渲;载荷行本就带 id 时 data-shot-id 带上它(没有的行留空,不编造)", async () => {
  const { showRequest, returnToList, closeDetail } = detailT1;
  closeDetail();
  const { calls, renderShell } = renderSpy();
  assert.equal(await showRequest({ mode: "chapterShots", projectId: "p1", chapter: "chapter-001", payload: null },
    { fetchShotDetail: engineDown, renderShell }), false);
  assert.doesNotMatch(calls.at(-1).body, /back-list/); // 没有清单可回:不给
  assert.match(calls.at(-1).body, /引擎不可达\(未启动或网络不通\)/);
  const rendered = calls.length;
  returnToList({ renderShell });
  assert.equal(calls.length, rendered, "没有可回的清单:不渲任何东西");
  closeDetail();
  // 载荷行自带原生行键(row.id):data-shot-id 带上它;没有的行留空(不拿 index/title 编造)
  const rows = [{ ...payloadRow(1), id: "sb-native-1" }, payloadRow(2)];
  await showRequest({ mode: "chapterTable", projectId: "p1", chapter: "chapter-001", payload: { tableRows: rows } },
    { fetchTable: engineDown, fetchList: engineDown, fetchShotDetail: engineDown, renderShell });
  assert.match(calls.at(-1).body, /data-shot-id="sb-native-1" data-idx="1"/);
  assert.match(calls.at(-1).body, /data-shot-id="" data-idx="2"/);
  closeDetail();
});

// ── 1203 评审(补修轮)①:返回钮边界残留——对齐兜底渲染出的清单也是「用户刚才看到的那份」(行为例)──
// 根因:showRequest 入口把 listReturnHTML(current)(上一份清单 A)存进 current.degradeHTML;本次请求若走
// 对齐兜底且对不上镜(引擎在浮层开着时恢复→引擎清单 B 行数≠载荷行数),屏上渲染的是 B,而
// degradeHTML 仍是 A → 从 B 下钻再点「◀ 返回镜清单」,回到的是屏上从没显示过的 A。

/** 共用前置:引擎停开整章表→节点载荷清单 A(19 行,无 id)在场 → 引擎恢复 → 点首行走对齐兜底 →
 *  屏上渲染引擎清单 B(21 行,≠载荷 19:对齐不放行,带换代警示)。 */
async function reachAlignedFallbackListB() {
  const { showRequest, resolveDetailRequest, closeDetail } = detailT1;
  closeDetail();
  const rows = Array.from({ length: 19 }, (_item, i) => payloadRow(i + 1));
  const shotsB = Array.from({ length: 21 }, (_item, i) => ({
    id: `sb-c1-${String(i + 1).padStart(3, "0")}`, index: i + 1, title: `新分镜 ${i + 1}`,
    lines: "台词", duration: 10, state: "ready",
  }));
  const engine = { up: false };
  let fetches = 0;
  const fetchShotDetail = async (params) => {
    fetches += 1;
    if (!engine.up) throw new TypeError("Failed to fetch");
    return params.shot_id ? { shot: { id: params.shot_id, columns: [] } } : { shots: shotsB, count: 21 };
  };
  const { calls, renderShell } = renderSpy();
  const opened = { mode: "chapterTable", projectId: "p1", chapter: "chapter-001", payload: { tableRows: rows } };
  assert.equal(await showRequest(opened,
    { fetchTable: engineDown, fetchList: engineDown, fetchShotDetail, renderShell }), true);
  const listA = calls.at(-1).body;
  assert.equal(rowCount(listA), 19); // 清单 A:节点载荷 19 行(无 id)
  engine.up = true; // 引擎恢复(浮层开着)
  const listRequest = { ...opened, mode: "chapterShots", needAlign: false, fromList: false };
  const fallback = resolveDetailRequest({ ...listRequest, act: "shot-detail", shotId: "" });
  assert.equal(fallback.needAlign, true);
  assert.equal(await showRequest(fallback, { fetchShotDetail, renderShell }), true);
  const listB = calls.at(-1).body;
  assert.equal(calls.at(-1).title, "整章镜清单");
  assert.equal(rowCount(listB), 21, "屏上=引擎清单 B(21 行)");
  assert.match(listB, /表\/分片换代不一致/);
  assert.notEqual(listB, listA);
  return { calls, renderShell, fetchShotDetail, listA, listB, fallback, engine, fetchCount: () => fetches };
}

test("评审①(行为例): 对齐兜底渲染出行数不同的清单 B→从 B 下钻进单镜→点「返回镜清单」回到 B(屏上刚才那份),不是入口那份 A;零复取", async () => {
  const { showRequest, resolveDetailRequest, returnToList, closeDetail } = detailT1;
  const state = await reachAlignedFallbackListB();
  // ③ 从 B 点第 3 行(引擎清单行带 id)进单镜
  const drill = resolveDetailRequest({ ...state.fallback, act: "shot-detail", shotId: "sb-c1-003" });
  assert.equal(drill.mode, "shot");
  assert.equal(await showRequest(drill,
    { fetchShotDetail: state.fetchShotDetail, renderShell: state.renderShell }), true);
  assert.match(state.calls.at(-1).body, /data-act="back-list"/);
  // ④ 点「返回镜清单」:回到 B——屏上刚才那份(含换代警示),不是 A;回放零复取
  const before = state.fetchCount();
  assert.equal(returnToList({ renderShell: state.renderShell, fetchShotDetail: state.fetchShotDetail }), true);
  assert.equal(state.calls.at(-1).title, "整章镜清单");
  assert.equal(state.calls.at(-1).body, state.listB, "返回=屏上刚才那份 B"); // ← 修前红:回到的是 A
  assert.notEqual(state.calls.at(-1).body, state.listA);
  assert.equal(state.fetchCount(), before, "返回=回放,零复取");
  closeDetail();
});

test("评审①·失败面(行为例): 对齐兜底渲染出清单 B 后引擎再停→从 B 点行:失败面带返回钮→返回到 B(不是 A);零复取", async () => {
  const { showRequest, resolveDetailRequest, returnToList, closeDetail } = detailT1;
  const state = await reachAlignedFallbackListB();
  state.engine.up = false; // 引擎再停
  const drill = resolveDetailRequest({ ...state.fallback, act: "shot-detail", shotId: "sb-c1-003" });
  assert.equal(await showRequest(drill,
    { fetchShotDetail: state.fetchShotDetail, renderShell: state.renderShell }), false);
  assert.match(state.calls.at(-1).body, /data-act="back-list"/);
  assert.match(state.calls.at(-1).body, /引擎不可达/);
  const before = state.fetchCount();
  assert.equal(returnToList({ renderShell: state.renderShell, fetchShotDetail: state.fetchShotDetail }), true);
  assert.equal(state.calls.at(-1).body, state.listB, "返回=屏上刚才那份 B"); // ← 修前红:回到的是 A
  assert.equal(state.fetchCount(), before, "返回=回放,零复取");
  closeDetail();
});

// ── 1203 评审(补修轮)②:点行没传行下标(onRootClick 的 shot-detail 分支;行为例=真点击链)──────
// 根因:onRootClick 拼 shot-detail 请求只带行上的 data-shot-id、不带 data-idx,而 resolveDetailRequest
// 用 Number(input.idx)||0 当 alignIndex——载荷行无 id 走对齐兜底时恒对齐到第 0 行(镜号从 1 起,
// 永远对不上):行数相符也只渲染清单,进不去点的这一镜。
// 真点击链=真 onRootClick(测试面直调)→真 resolveDetailRequest→真 showRequest 对齐兜底→真取数
// (全局 fetch 替身收参数);只有事件目标是替身(属性取自已渲染清单里那一行,缺的属性如实 null)。

/** 已渲染 HTML 的第 n 行 → 替身行元素(getAttribute 只认行上真有的属性) */
function rowElement(html, n, rowPattern) {
  const tags = html.match(rowPattern) || [];
  assert.ok(tags[n - 1], `第 ${n} 行在已渲染 HTML 里`);
  const attrs = Object.fromEntries(
    [...tags[n - 1].matchAll(/data-([\w-]+)="([^"]*)"/g)].map((m) => [`data-${m[1]}`, m[2]]));
  return { getAttribute: (name) => (Object.hasOwn(attrs, name) ? attrs[name] : null) };
}

/** 点击替身:事件目标只认 [data-act] 委托(与 onRootClick 的 closest 用法一致) */
const clickOn = (el) => ({ target: { closest: (selector) => (selector === "[data-act]" ? el : null) } });

/** 全局 fetch 替身:真点击链里 showRequest 的取数不可注入。记每次 shot_detail 的参数;
 *  清单=shots,单镜=按 shot_id 回;拿到单镜取数即兑现 shotAsked(没进单镜=测试侧超时判红)。 */
function stubShotDetailFetch(shots) {
  const asked = [];
  let announceShot;
  const shotAsked = new Promise((resolve) => { announceShot = resolve; });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const params = Object.fromEntries(new URL(String(url), "http://stub").searchParams);
    asked.push(params);
    if (params.shot_id) announceShot(params.shot_id);
    return { ok: true, status: 200, json: async () => (params.shot_id
      ? { shot: { id: params.shot_id, columns: [] } } : { shots, count: shots.length }) };
  };
  return { asked, shotAsked, restore: () => { globalThis.fetch = realFetch; } };
}

/** 点第 3 行后的取数序列:对齐兜底先取清单,对上的镜=第 3 镜 */
const ROW3_ASKED = [
  { project: "p1", chapter: "chapter-001" },
  { project: "p1", chapter: "chapter-001", shot_id: "sb-c1-003" },
];

test("评审②(行为例·真点击链): 整页载荷清单(行无 id)点第 3 行→对齐下标取行上 data-idx=3→进的是第 3 镜(不是只渲清单)", async () => {
  const { showRequest, handleRootClickForTests, closeDetail } = detailT1;
  assert.equal(typeof handleRootClickForTests, "function");
  closeDetail();
  const rows = Array.from({ length: 19 }, (_item, i) => payloadRow(i + 1));
  const shots = Array.from({ length: 19 }, (_item, i) => ({
    id: `sb-c1-${String(i + 1).padStart(3, "0")}`, index: i + 1,
  }));
  const { calls, renderShell } = renderSpy();
  await showRequest({ mode: "chapterTable", projectId: "p1", chapter: "chapter-001", payload: { tableRows: rows } },
    { fetchTable: engineDown, fetchList: engineDown, fetchShotDetail: engineDown, renderShell });
  assert.equal(rowCount(calls.at(-1).body), 19); // 节点载荷清单在场(行无 id,data-idx=镜号)
  const stub = stubShotDetailFetch(shots);
  try {
    handleRootClickForTests(clickOn(rowElement(calls.at(-1).body, 3,
      /<div class="dt-row" data-act="shot-detail"[^>]*>/g)));
    const shotId = await Promise.race([stub.shotAsked, new Promise((_resolve, reject) => {
      setTimeout(() => reject(new Error("没进单镜(对齐兜底没对上镜,只渲染了清单)")), 2000);
    })]);
    await new Promise((resolve) => setTimeout(resolve, 0)); // 未 await 的下钻链收尾
    assert.equal(shotId, "sb-c1-003", "点第 3 行进的是第 3 镜");
    assert.deepEqual(stub.asked, ROW3_ASKED);
  } finally {
    stub.restore();
    closeDetail();
  }
});

test("评审②(行为例·真点击链): 表格态行无 id 点第 3 行=同一条对齐链(data-idx=3)——与整页清单态入口一致", async () => {
  const { showRequest, handleRootClickForTests, closeDetail } = detailT1;
  assert.equal(typeof handleRootClickForTests, "function");
  closeDetail();
  const rows = Array.from({ length: 19 }, (_item, i) => payloadRow(i + 1));
  const shots = Array.from({ length: 19 }, (_item, i) => ({
    id: `sb-c1-${String(i + 1).padStart(3, "0")}`, index: i + 1,
  }));
  // 整章真表:19 行、行无 id(表行带 data-idx=镜号);载荷 tableRows 同 19 行=对齐的行数基准
  const table = { labels: ["镜号", "场景"], rows: rows.map((row) => ({ index: row.index, id: "", values: [row.index, row.scene] })) };
  const { calls, renderShell } = renderSpy();
  assert.equal(await showRequest({ mode: "chapterTable", projectId: "p1", chapter: "chapter-001", payload: { tableRows: rows } },
    { fetchTable: async () => table, fetchShotDetail: engineDown, renderShell }), true);
  assert.match(calls.at(-1).body, /data-live="shot-table"/);
  const stub = stubShotDetailFetch(shots);
  try {
    handleRootClickForTests(clickOn(rowElement(calls.at(-1).body, 3, /<tr data-act="shot-detail"[^>]*>/g)));
    const shotId = await Promise.race([stub.shotAsked, new Promise((_resolve, reject) => {
      setTimeout(() => reject(new Error("没进单镜(对齐兜底没对上镜,只渲染了清单)")), 2000);
    })]);
    await new Promise((resolve) => setTimeout(resolve, 0)); // 未 await 的下钻链收尾
    assert.equal(shotId, "sb-c1-003", "表格态点第 3 行进的是第 3 镜");
    assert.deepEqual(stub.asked, ROW3_ASKED);
  } finally {
    stub.restore();
    closeDetail();
  }
});

test("评审② 源码契约: onRootClick 的 shot-detail 分支把行上的 data-idx 一并带进单源分派", () => {
  const click = fnBody(DETAIL_SRC, "onRootClick");
  const shotBranch = click.slice(click.indexOf('"shot-detail"'), click.indexOf('"asset-detail"'));
  assert.match(shotBranch, /idx: actEl\.getAttribute\("data-idx"\) \|\| ""/);
});

// ── 1210 P3(甲-4、甲-6):动作行吸底 + 宿主回执回到动作行状态字 ──────────────────
// 甲-6 根因:状态字只有三个写点(提交中/已提交/提交失败),宿主执行完或拒绝之后没有接回执。
// 行为例走真链:真 DOM(jsdom)+真 openDetail+真点击委托+真 submitBridgeAction+真回执监听;
// 只有取数(fetch 替身)与「页面轮询器派发回执」的时刻是测试给的。零真盘、零真网络。
// 让出事件循环几轮只为等未 await 的渲染链收尾(同 F-3b、评审② 各例的写法)。

/** 夹具镜:有图、无视频(动作行出「进入图工作流/本镜 H3 视频/重出本镜/对比两帧/对比上一版」) */
const RECEIPT_SHOT = { id: "sb-c1-001", columns: [["镜号", 1]], imageUrl: "/x/a.png" };
/** 第二面夹具镜(换镜守卫各例用:点完镜 1 的钮换到它上面) */
const RECEIPT_SHOT_2 = { id: "sb-c1-002", columns: [["镜号", 2]], imageUrl: "/x/b.png" };

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

let receiptMountSeq = 0;

/** 装真 DOM 并重装一份 detail.js(每次换查询串=新模块实例,模块级在途态不串例):回执监听是
 *  模块装载时向 window 登记的,装载时 window 得在场(node 直跑与 vitest 的 node 环境装本件时都
 *  没有 window)。开镜 1 的单镜详情;postReject=true 时桥提交一律网络失败(提交失败分支)。
 *  返回:状态字读取器、屏上镜 id 读取器、换镜/重开(openShot)、点钮、派发回执、桥收到的请求体、
 *  收摊函数(关浮层+还原全局)。 */
async function mountReceiptCase({ postReject = false } = {}) {
  const jsdom = await import("jsdom");
  const JSDOM = jsdom.JSDOM ?? jsdom.default?.JSDOM;
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://canvas.test/" });
  const win = dom.window;
  win.MY_BRIDGE_URL = "http://bridge.test";
  win.MY_BRIDGE_TOKEN = "test-token";
  const prev = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  globalThis.document = win.document;
  globalThis.window = win;
  const posted = [];
  globalThis.fetch = async (url, init = {}) => {
    const target = new URL(String(url), "http://canvas.test");
    const { pathname } = target;
    if (pathname === "/my_daoyan/shot_detail") {
      const shot = target.searchParams.get("shot_id") === RECEIPT_SHOT_2.id ? RECEIPT_SHOT_2 : RECEIPT_SHOT;
      return { ok: true, status: 200, json: async () => ({ shot }) };
    }
    if (pathname === "/comfy/bridge/actions") {
      if (postReject) throw new TypeError("Failed to fetch");
      posted.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ id: 7, kind: "", duplicate: false }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  receiptMountSeq += 1;
  // 下面这一句带 @vite-ignore:vitest 的构建管线不认「带变量的查询串」(会改写成 glob 表后报
  // Unknown variable dynamic import),交给运行时原生解析;node 直跑不受该注释影响
  const detail = await import(/* @vite-ignore */ `./detail.js?receipt-listener=${receiptMountSeq}`);
  const restore = () => {
    detail.closeDetail();
    globalThis.fetch = prev.fetch;
    if (prev.document === undefined) delete globalThis.document; else globalThis.document = prev.document;
    if (prev.window === undefined) delete globalThis.window; else globalThis.window = prev.window;
  };
  const status = () => win.document.querySelector("[data-live='act-status']");
  const shownShot = () => win.document.querySelector('[data-live="shot-view"]')?.getAttribute("data-shot-id") || "";
  /** 开单镜详情(浮层开着时同 id 原位更新=换镜;关着时新开),等正文与状态字渲出来 */
  const openShot = async (shotId) => {
    detail.openDetail({ act: "shot-detail", shotId, projectId: "p1", chapter: "chapter-001" });
    for (let turn = 0; turn < 10 && (shownShot() !== shotId || !status()); turn += 1) {
      await nextTurn();
    }
  };
  try {
    await openShot(RECEIPT_SHOT.id);
  } catch (error) {
    restore();
    throw error;
  }
  return {
    detail, win, posted, restore, status, shownShot, openShot,
    click: (kind) => {
      win.document.querySelector(`[data-act="bridge-action"][data-kind="${kind}"]`).click();
      return nextTurn();
    },
    dispatch: (acts) => win.dispatchEvent(new win.CustomEvent("my:bridge-last-actions", { detail: acts })),
  };
}

test("P3 ①回执到状态字: 桥收下后状态字「已提交,宿主执行中」;对得上(kind、note 相同,at 不早于提交)的回执到了 → 「宿主已执行」", async () => {
  const fx = await mountReceiptCase();
  try {
    assert.ok(fx.status(), "单镜详情已渲染,状态字在场");
    await fx.click("open-shot-image");
    assert.equal(fx.status().textContent, "已提交,宿主执行中");
    // 请求体照旧:种类、note 编码、来源项目与章四项一字未动
    assert.deepEqual(fx.posted, [{ kind: "open-shot-image", note: "sb-c1-001",
      originProjectId: "p1", originEpisodeId: "chapter-001" }]);
    fx.dispatch([{ kind: "open-shot-image", note: "sb-c1-001", ok: true, message: "", at: Date.now() }]);
    assert.equal(fx.status().textContent, "宿主已执行"); // ← 修前红:没有接回执,停在「已提交,宿主执行中」
    assert.equal(fx.status().style.color, "");
  } finally { fx.restore(); }
});

test("P3 ②回执到状态字: 宿主拒绝(ok:false 带 message)→ 状态字含「宿主已拒绝」与该 message,并置红字", async () => {
  const fx = await mountReceiptCase();
  try {
    await fx.click("generate-shot-image");
    const message = "上一笔付费生成还没跑完,这次点击没有执行";
    fx.dispatch([{ kind: "generate-shot-image", note: "sb-c1-001", ok: false, message, at: Date.now() }]);
    const status = fx.status();
    assert.match(status.textContent, /宿主已拒绝/); // ← 修前红
    assert.match(status.textContent, /上一笔付费生成还没跑完,这次点击没有执行/);
    // 红字=本件出错色 #e06c75(jsdom 读回时序列化成 rgb)
    assert.match(status.style.color, /^#e06c75$|^rgb\(224, 108, 117\)$/);
  } finally { fx.restore(); }
});

test("P3 ③对号: note 对不上、或 at 早于这次提交的旧回执不改状态字;对得上的那条到了才改(几条都合时取最新一条)", async () => {
  const fx = await mountReceiptCase();
  try {
    const before = Date.now();
    await fx.click("open-shot-image");
    const submitted = fx.status().textContent;
    const now = Date.now();
    fx.dispatch([
      { kind: "open-shot-image", note: "sb-c1-002", ok: true, message: "", at: now },          // 别的镜
      { kind: "generate-shot-image", note: "sb-c1-001", ok: false, message: "别的种类", at: now }, // 别的种类
      { kind: "open-shot-image", note: "sb-c1-001", ok: false, message: "上一笔的旧回执", at: before - 1 }, // 早于这次提交
    ]);
    assert.equal(fx.status().textContent, submitted, "对不上的回执不改状态字");
    assert.equal(fx.status().style.color, "");
    // 对照:对得上的两条都到了 → 取最新一条(证明上一步的「没改」是监听在对号,不是没接回执)
    const latest = Date.now();
    fx.dispatch([
      { kind: "open-shot-image", note: "sb-c1-001", ok: false, message: "较早的一条", at: latest },
      { kind: "open-shot-image", note: "sb-c1-001", ok: true, message: "", at: latest + 1 },
    ]);
    assert.equal(fx.status().textContent, "宿主已执行"); // ← 修前红
  } finally { fx.restore(); }
});

test("P3 ④动作行吸底源钉: .dt-act-row 规则含 position:sticky 与 bottom:0;全件吸底恰三条规则(表头、首列、动作行)", () => {
  const at = DETAIL_SRC.indexOf(".dt-act-row{");
  assert.ok(at >= 0, ".dt-act-row 规则在案");
  const rule = DETAIL_SRC.slice(at).split("}")[0];
  assert.match(rule, /position:sticky/); // ← 修前红
  assert.match(rule, /bottom:0/);
  assert.equal((DETAIL_SRC.match(/position:sticky/g) || []).length, 3,
    "吸底只加在动作行这一条规则上(表格表头与首列原有的两条不算)");
});

test("P3 ⑤动作行输出逐字钉(今天就绿,只钉不回退): shotHTML 的动作行与混音下拉那一段输出逐字不变", () => {
  const html = shotHTML({ id: "sb-c1-001", state: "ready", imageReady: true, imageUrl: "/x/a.png",
    videoUrl: "/x/v.mp4", audioMix: "mixed", columns: [["镜号", 1]] });
  const start = html.indexOf('<div class="dt-act-row">');
  assert.ok(start >= 0, "动作行在输出里");
  const segment = html.slice(start, html.indexOf("</div>", start) + "</div>".length);
  assert.equal(segment, `<div class="dt-act-row">
      
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="open-shot-image" data-note="sb-c1-001" title="打开本镜图片工作流(编辑/生成)">进入图工作流</button>
      
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="open-shot-video" data-note="sb-c1-001" title="打开该镜的漫影 H3 视频制作工作流">本镜 H3 视频</button>
      
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="generate-shot-image" data-note="sb-c1-001" title="重出本镜画面(当前画面入库为历史版本)">重出本镜</button>
      
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="keyframe-extract" data-note="sb-c1-001|single|0" title="当前画面存为本镜关键帧">存为关键帧</button>
      
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="keyframe-extract" data-note="sb-c1-001|uniform|3" title="均匀抽 3 帧回灌关键帧">自动抽帧</button>
      
      <button type="button" class="dt-btn dt-btn--act" data-act="compare-local" data-mode="frames"
        title="在画布内滑帘对比本镜第 1、2 帧关键帧">对比两帧</button>
      
      <button type="button" class="dt-btn dt-btn--act" data-act="compare-local" data-mode="video"
        title="在画布内并排对比当前版与上一版">对比上一版</button>
      
      <label class="dt-mix"><span>混音</span>
        <select class="dt-select" data-act="audio-mix" data-shot-id="sb-c1-001">
          <option value="h3-baked">用片内声</option>
          <option value="tts-stack">配音主导</option>
          <option value="mixed" selected>双层混音</option>
        </select></label>
    </div>`);
  // 结构前提:动作行是自己滚的信息列的最后一个直接子元素(吸底贴的就是这个容器的底边)
  assert.match(html.slice(start + segment.length), /^\s*<\/div>\s*<\/div>$/, "动作行之后只剩信息列与正文的收尾");
});

test("P3 ⑥在途查询口 window.__myDetailPending: 桥收下后有在途且未超时回真;认领后、超过 10 分钟、提交失败都回假", async () => {
  const fx = await mountReceiptCase();
  const realNow = Date.now;
  try {
    await fx.click("open-shot-image");
    assert.equal(typeof fx.win.__myDetailPending, "function"); // ← 修前红:没有可查询口
    assert.equal(fx.win.__myDetailPending(), true, "桥已收下、回执未到=在途");
    fx.dispatch([{ kind: "open-shot-image", note: "sb-c1-001", ok: true, message: "", at: Date.now() }]);
    assert.equal(fx.win.__myDetailPending(), false, "认领后回假");
    // 回执永不来:超过 10 分钟窗回假(页面轮询器不再为它取数)
    await fx.click("generate-shot-image");
    assert.equal(fx.win.__myDetailPending(), true);
    Date.now = () => realNow() + 10 * 60 * 1000 + 1000;
    assert.equal(fx.win.__myDetailPending(), false, "超过 10 分钟窗回假");
    Date.now = realNow;
  } finally {
    Date.now = realNow;
    fx.restore();
  }
  const failed = await mountReceiptCase({ postReject: true });
  try {
    await failed.click("open-shot-image");
    assert.match(failed.status().textContent, /^提交失败\(/);
    assert.equal(typeof failed.win.__myDetailPending, "undefined", "提交失败那条分支不登记在途");
    assert.deepEqual(failed.posted, []);
  } finally { failed.restore(); }
});

// ── 1210 P3 评审必改(第 1 轮):回执只写回点钮的那一镜自己的状态字 ──────────────
// 同件人审写路早有守卫与钉例(gone();上面「F-2 写路源码契约」那例):提交期间换镜=不往别镜的
// 人审条上写状态。本包的回执写路违反同一条不变量——在途态在模块级,命中后写的却是「当下那个」
// 状态字元素:点了镜 1 的钮、回执到之前换到镜 2(或关浮层后重开别镜),镜 1 的回执会写到镜 2 的
// 状态字上;超过 10 分钟窗后迟到的回执也照认。下面三例分别钉这三种形态。

test("P3 ⑦换镜守卫: 镜 1 点钮→回执没到就换到镜 2→镜 1 的回执到了:镜 2 的状态字仍为空(不红),可查询口回假", async () => {
  const fx = await mountReceiptCase();
  try {
    await fx.click("open-shot-image");
    assert.equal(fx.status().textContent, "已提交,宿主执行中");
    assert.equal(fx.win.__myDetailPending(), true);
    await fx.openShot(RECEIPT_SHOT_2.id);
    assert.equal(fx.shownShot(), RECEIPT_SHOT_2.id, "屏上已是镜 2");
    assert.equal(fx.status().textContent, "", "镜 2 是它自己的空状态字");
    fx.dispatch([{ kind: "open-shot-image", note: RECEIPT_SHOT.id, ok: false, message: "该镜没有可用的画面", at: Date.now() }]);
    assert.equal(fx.shownShot(), RECEIPT_SHOT_2.id);
    assert.equal(fx.status().textContent, ""); // ← 修前红:镜 1 的回执写到了镜 2 的状态字上
    assert.equal(fx.status().style.color, "");
    assert.equal(fx.win.__myDetailPending(), false, "镜 1 那笔在途随回执结清(只清不写)");
  } finally { fx.restore(); }
});

test("P3 ⑧换镜守卫: 镜 1 点钮→关浮层→重开镜 2(没点任何钮)→镜 1 的回执到了:镜 2 的状态字仍为空;关了再开的是同一镜则照写(守卫按镜对号)", async () => {
  const fx = await mountReceiptCase();
  try {
    await fx.click("generate-shot-image");
    fx.detail.closeDetail();
    await fx.openShot(RECEIPT_SHOT_2.id);
    assert.equal(fx.shownShot(), RECEIPT_SHOT_2.id);
    assert.equal(fx.status().textContent, "");
    fx.dispatch([{ kind: "generate-shot-image", note: RECEIPT_SHOT.id, ok: true, message: "", at: Date.now() }]);
    assert.equal(fx.status().textContent, ""); // ← 修前红:镜 1 的回执写到了新开的镜 2 上
    assert.equal(fx.win.__myDetailPending(), false);
    // 对照:在镜 2 上点钮→关浮层→重开的还是镜 2→回执照写回(守卫比的是镜 id,不是「关过浮层就不写」)
    await fx.click("open-shot-image");
    fx.detail.closeDetail();
    await fx.openShot(RECEIPT_SHOT_2.id);
    fx.dispatch([{ kind: "open-shot-image", note: RECEIPT_SHOT_2.id, ok: true, message: "", at: Date.now() }]);
    assert.equal(fx.status().textContent, "宿主已执行");
  } finally { fx.restore(); }
});

test("P3 ⑨超时不认领: 超过 10 分钟窗才到的回执不认领、不写状态字(监听与可查询口同一个窗)", async () => {
  const fx = await mountReceiptCase();
  const realNow = Date.now;
  try {
    await fx.click("open-shot-image");
    assert.equal(fx.status().textContent, "已提交,宿主执行中");
    Date.now = () => realNow() + 10 * 60 * 1000 + 1000;
    assert.equal(fx.win.__myDetailPending(), false, "已超窗:可查询口回假");
    fx.dispatch([{ kind: "open-shot-image", note: RECEIPT_SHOT.id, ok: true, message: "", at: Date.now() }]);
    assert.equal(fx.status().textContent, "已提交,宿主执行中"); // ← 修前红:迟到的回执照样被认领,写成「宿主已执行」
  } finally {
    Date.now = realNow;
    fx.restore();
  }
});

// ── 1210 第五期第二段(WP-5):单镜详情音频区(对照表 B01–B07;AC-22.1 / 22.2)──────────
// 施工案 WP-5 RED ①–⑩。纯函数面(①–⑤、⑨)直 import 与源码串;浮层自拉与发出的动作(⑥–⑧、⑩)走真链:
// 真 DOM(jsdom)+真 openDetail+真点击委托+真对号骨架,只有取数(fetch 替身)是测试给的;零真盘、零真网络。
// 让出事件循环几轮只为等未 await 的链(渲染 → 自拉快照 → 回画)收尾(P3 各例同款写法)。
// 音频区在人审条之后、信息列之前(1214 首屏可达;次序由文末「首屏可达 ①」两例钉);动作行吸底、须是
// 信息列最后一个直接子元素——P3 ⑤ 钉着;1210 主会话裁定不变。本段各例不钉音频区与别处的先后。

const wp5Count = (html, pattern) => (html.match(pattern) || []).length;
const wp5KeyCount = (html) => wp5Count(html, /data-audio-act=/g);
/** 带某个动作键的整个开标签(标签内属性值不含尖括号) */
const wp5KeyTag = (html, act) => html.match(new RegExp(`<button\\b[^>]*data-audio-act="${act}"[^>]*>`))?.[0] || "";
const WP5_SHOT = { id: "sb-c1-001", columns: [["镜号", 1]], imageUrl: "/x/a.png" };
const WP5_AUDIO = { manifestReady: true, busy: false, voiceBound: true, sfxBound: false, queueAction: "retry" };
/** 宿主 5s 快照的样子(行上三个字段 + audio 块)。patch = { shot: 覆盖本镜那一行, audio: 覆盖 audio 块,
 *  其余键覆盖顶层 }(三处各改各的,不互相顶) */
const WP5_SNAPSHOT = ({ shot = {}, audio = {}, ...top } = {}) => ({
  currentEpisodeId: "chapter-001",
  shots: [{ id: "sb-c1-001", voiceBound: true, sfxBound: false, queueAction: "retry", ...shot }],
  queue: [], audio: { manifestReady: true, busy: false, ...audio }, ...top,
});

test("WP-5 ① 已知态(两参调用): shotHTML(镜, { audio })出带 data-live=\"shot-audio\" 的音频区——配音、音效两个状态字各一次,「导入音效」「生成音效」在场,「重试分镜」随 queueAction 出;小面没开=三个输入零次", () => {
  const html = shotHTML(WP5_SHOT, { audio: WP5_AUDIO });
  assert.equal(wp5Count(html, /data-live="shot-audio"/g), 1, "音频区根恰一个");
  assert.match(html, /<div class="dt-audio" data-live="shot-audio" data-state="known">/);
  assert.match(html, /旁白配音 <[^>]*data-audio-ui="voice-state"[^>]*>已绑定<[^>]+> · 音效 <[^>]*data-audio-ui="sfx-state"[^>]*>未添加</);
  assert.equal(wp5Count(html, /data-audio-ui="voice-state"/g), 1);
  assert.equal(wp5Count(html, /data-audio-ui="sfx-state"/g), 1);
  for (const [act, label] of [["sfx-import", "导入音效"], ["sfx-generate", "生成音效"], ["queue-retry", "重试分镜"]]) {
    assert.equal(wp5Count(html, new RegExp(`data-audio-act="${act}"`, "g")), 1, act);
    assert.equal(wp5Count(html, new RegExp(label, "g")), 1, label);
  }
  assert.equal(wp5Count(html, /取消分镜/g), 0);
  assert.equal(wp5Count(html, /data-audio-act="queue-cancel"/g), 0);
  assert.equal(wp5KeyCount(html), 3);
  assert.equal(wp5Count(html, /data-audio-field=/g), 0, "小面没开");
  assert.equal(wp5Count(html, /data-audio-act="sfx-run"|data-audio-act="sfx-cancel"/g), 0, "小面的两枚键不出");
});

test("WP-5 ② 显隐由 queueAction 决定(宿主算好随快照下发): cancel→「取消分镜」出、「重试分镜」不出;空串与闭集外的值→两枚都不出;导入、生成两枚不受它影响", () => {
  const cancel = shotHTML(WP5_SHOT, { audio: { ...WP5_AUDIO, queueAction: "cancel" } });
  assert.equal(wp5Count(cancel, /data-audio-act="queue-cancel"/g), 1);
  assert.equal(wp5Count(cancel, /取消分镜/g), 1);
  assert.equal(wp5Count(cancel, /data-audio-act="queue-retry"/g), 0);
  assert.equal(wp5Count(cancel, /重试分镜/g), 0);
  assert.equal(wp5KeyCount(cancel), 3);
  for (const queueAction of ["", undefined, "boom"]) {
    const html = shotHTML(WP5_SHOT, { audio: { ...WP5_AUDIO, queueAction } });
    assert.equal(wp5KeyCount(html), 2, `queueAction=${String(queueAction)}:只剩导入、生成两枚`);
    assert.doesNotMatch(html, /重试分镜|取消分镜/);
    assert.equal(wp5Count(html, /导入音效/g), 1);
    assert.equal(wp5Count(html, /生成音效/g), 1);
  }
});

test("WP-5 ③ 未知态(不给 options.audio,或给 null): 状态字含「未知」、四枚动作键零次——宁可不显示动作,不显示错的状态;缺 id 的镜零动作面(与动作行同一条不变量)", () => {
  for (const options of [undefined, {}, { audio: null }]) {
    const html = shotHTML(WP5_SHOT, options);
    assert.equal(wp5Count(html, /data-live="shot-audio"/g), 1);
    assert.match(html, /<div class="dt-audio" data-live="shot-audio" data-state="unknown">/);
    assert.match(html, /旁白配音 <[^>]*data-audio-ui="voice-state"[^>]*>未知</);
    assert.match(html, /音效 <[^>]*data-audio-ui="sfx-state"[^>]*>未知</);
    assert.equal(wp5KeyCount(html), 0, "未知态不显示任何动作键");
    assert.equal(wp5Count(html, /data-audio-field=/g), 0);
  }
  // 缺 id(换代兜底):桥 note 无从编码=零动作面;状态字照出
  const noId = shotHTML({ columns: [["镜号", 3]] }, { audio: WP5_AUDIO });
  assert.match(noId, /<div class="dt-audio" data-live="shot-audio" data-state="known">/);
  assert.equal(wp5KeyCount(noId), 0);
  assert.match(noId, /data-audio-ui="voice-state">已绑定</);
});

test("WP-5 ④ 可用条件(照旧页): manifestReady 为假→「导入音效」「生成音效」禁用;busy 为真→在场的四枚都禁用;「重试分镜」「取消分镜」只看 busy", () => {
  const noManifest = shotHTML(WP5_SHOT, { audio: { ...WP5_AUDIO, manifestReady: false } });
  assert.match(wp5KeyTag(noManifest, "sfx-import"), /\sdisabled/);
  assert.match(wp5KeyTag(noManifest, "sfx-generate"), /\sdisabled/);
  assert.doesNotMatch(wp5KeyTag(noManifest, "queue-retry"), /\sdisabled/, "重试、取消不看 manifestReady");
  const noManifestCancel = shotHTML(WP5_SHOT, { audio: { ...WP5_AUDIO, manifestReady: false, queueAction: "cancel" } });
  assert.doesNotMatch(wp5KeyTag(noManifestCancel, "queue-cancel"), /\sdisabled/);
  // 就绪、不忙:一枚都不禁用
  assert.doesNotMatch(shotHTML(WP5_SHOT, { audio: WP5_AUDIO }), /<button\b[^>]*data-audio-act="[^"]*"[^>]*\sdisabled/);
  // busy 为真:四枚都带(重试、取消各占一个夹具)
  const busyRetry = shotHTML(WP5_SHOT, { audio: { ...WP5_AUDIO, busy: true } });
  const busyCancel = shotHTML(WP5_SHOT, { audio: { ...WP5_AUDIO, busy: true, queueAction: "cancel" } });
  for (const [html, act] of [[busyRetry, "sfx-import"], [busyRetry, "sfx-generate"], [busyRetry, "queue-retry"],
    [busyCancel, "sfx-import"], [busyCancel, "sfx-generate"], [busyCancel, "queue-cancel"]]) {
    const tag = wp5KeyTag(html, act);
    assert.ok(tag, `${act} 在场`);
    assert.match(tag, /\sdisabled/, `${act} 在忙时禁用`);
  }
  // 快照里没带 manifestReady 键(旧宿主):导入、生成按未就绪禁用
  const legacy = shotHTML(WP5_SHOT, { audio: { busy: false, voiceBound: false, sfxBound: false, queueAction: "" } });
  assert.match(wp5KeyTag(legacy, "sfx-import"), /\sdisabled/);
  assert.match(wp5KeyTag(legacy, "sfx-generate"), /\sdisabled/);
});

test("WP-5 ⑤ 动作行输出逐字钉(今天就绿,只钉不回退;夹具取 P3 提交后的输出): 动作行与混音下拉那一段与本包改动前逐字相同,音频区不混进动作行", () => {
  const html = shotHTML({ id: "sb-c1-007", state: "pending", imageReady: false, imageUrl: "/x/a.png",
    videoUrl: "/x/v.mp4", audioMix: "tts-stack", columns: [["镜号", 7]] },
  { audio: { ...WP5_AUDIO, queueAction: "cancel" } });
  const start = html.indexOf('<div class="dt-act-row">');
  assert.ok(start >= 0, "动作行在输出里");
  const segment = html.slice(start, html.indexOf("</div>", start) + "</div>".length);
  // 夹具里只写一个「·」的行=动作行里那些只含 6 个空格的行(照实还原,免得编辑器把尾随空格吃掉)
  assert.equal(segment, `<div class="dt-act-row">
·
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="open-shot-image" data-note="sb-c1-007" title="打开本镜图片工作流(编辑/生成)">进入图工作流</button>
·
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="open-shot-video" data-note="sb-c1-007" title="先生成画面" disabled>本镜 H3 视频</button>
·
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="generate-shot-image" data-note="sb-c1-007" title="重出本镜画面(当前画面入库为历史版本)">重出本镜</button>
·
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="keyframe-extract" data-note="sb-c1-007|single|0" title="当前画面存为本镜关键帧">存为关键帧</button>
·
      <button type="button" class="dt-btn dt-btn--act" data-act="bridge-action"
        data-kind="keyframe-extract" data-note="sb-c1-007|uniform|3" title="均匀抽 3 帧回灌关键帧">自动抽帧</button>
·
      <button type="button" class="dt-btn dt-btn--act" data-act="compare-local" data-mode="frames"
        title="在画布内滑帘对比本镜第 1、2 帧关键帧">对比两帧</button>
·
      <button type="button" class="dt-btn dt-btn--act" data-act="compare-local" data-mode="video"
        title="在画布内并排对比当前版与上一版">对比上一版</button>
·
      <label class="dt-mix"><span>混音</span>
        <select class="dt-select" data-act="audio-mix" data-shot-id="sb-c1-007">
          <option value="h3-baked">用片内声</option>
          <option value="tts-stack" selected>配音主导</option>
          <option value="mixed">双层混音</option>
        </select></label>
    </div>`.replace(/^·$/gm, "      ")); // ← 突变见红①:动作行里改一个字,这一句红
  assert.doesNotMatch(segment, /data-audio-(act|field|ui)=|data-live="shot-audio"/);
});

// ── 行为例的夹具与替身(真 DOM + fetch 替身;P3 的 mountReceiptCase 同款写法)────────

/** 让出事件循环几轮,等未 await 的链(取数 → 渲染 → 自拉快照 → 回画 / 动作 → 回执 → 重拉)收尾 */
async function wp5Settle(turns = 10) {
  for (let turn = 0; turn < turns; turn += 1) await nextTurn();
}

let wp5MountSeq = 0;

/** 装真 DOM(jsdom)并重装一份 detail.js(每次换查询串=新模块实例,模块级状态不串例),不动浮层。
 *  fetch 替身记下:动作路由收到的请求体(calls.actions)、暂存路由收到的入参与请求行(calls.stashes /
 *  calls.stashRequests)、两者的先后(calls.order)、读了几次快照(calls.snapshots)。回执环由替身代发:
 *  暂存一回就记一条生成的成功回执(note=它回的 saveId),动作一到即视作宿主处理完那条(onAction 可改
 *  回执的 ok / message;decoy 在动作自己的回执之前先放一条别的 note 的回执;noReceipt=动作不发回执;
 *  holdAction=动作请求悬着,由例手动放行)。ring=环里恒在的几条。 */
async function mountAudioCase({
  snapshot, ring = [], noReceipt = false, holdAction = false, onAction, decoy,
} = {}) {
  const jsdom = await import("jsdom");
  const JSDOM = jsdom.JSDOM ?? jsdom.default?.JSDOM;
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://canvas.test/" });
  const win = dom.window;
  win.MY_BRIDGE_URL = "http://bridge.test";
  win.MY_BRIDGE_TOKEN = "test-token";
  const prev = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  globalThis.document = win.document;
  globalThis.window = win;
  const calls = { actions: [], stashes: [], stashRequests: [], order: [], snapshots: 0 };
  const receipts = [];
  let saveSeq = 0;
  let releaseAction = null;
  const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const snapshotOf = () => (typeof snapshot === "function" ? snapshot(calls) : snapshot) ?? WP5_SNAPSHOT();
  globalThis.fetch = async (url, init = {}) => {
    const target = new URL(String(url), "http://canvas.test");
    const { pathname } = target;
    if (pathname === "/my_daoyan/shot_detail") {
      const id = target.searchParams.get("shot_id") || "";
      return { ok: true, status: 200, json: async () => ({ shot: { id, columns: [["镜号", Number(id.slice(-3)) || 1]], imageUrl: `/x/${id}.png` } }) };
    }
    if (pathname === "/my_daoyan/shot_table") {
      return reply({ labels: ["镜号", "场景"], rows: [{ id: "sb-c1-001", index: 1, values: [1, "夜街"] }] });
    }
    if (pathname === "/comfy/bridge/storyboards") {
      calls.snapshots += 1;
      return reply({ ...snapshotOf(), lastActions: [...ring, ...receipts.map((item) => ({ ...item }))] });
    }
    if (pathname === "/comfy/bridge/stage/shot-sfx") {
      calls.order.push("stash");
      calls.stashRequests.push(`${init.method} ${pathname}`);
      const body = JSON.parse(init.body);
      calls.stashes.push(body);
      const saveId = `save-${++saveSeq}`;
      if (!noReceipt) receipts.push({ kind: "shot-sfx-generate", note: saveId, ok: true, message: "", at: Date.now() + 1 });
      return reply({ saveId, bytes: 1 });
    }
    if (pathname === "/comfy/bridge/actions") {
      calls.order.push("action");
      const body = JSON.parse(init.body);
      calls.actions.push(body);
      if (holdAction) await new Promise((resolve) => { releaseAction = resolve; });
      if (decoy) receipts.push(...decoy(body));
      if (!noReceipt) {
        const note = body.note || "";
        const verdict = { ok: true, message: "", ...(onAction ? onAction(body) : {}) };
        const open = receipts.find((item) => item.kind === body.kind && item.note === note);
        if (open) Object.assign(open, verdict, { at: Date.now() + 1 });
        else receipts.push({ kind: body.kind, note, ...verdict, at: Date.now() + 1 });
      }
      return reply({ id: receipts.length, kind: body.kind, duplicate: false });
    }
    return reply({ error: "not found" }, 404);
  };
  const detail = await import(/* @vite-ignore */ `./detail.js?audio-row=${++wp5MountSeq}`);
  const doc = win.document;
  const restore = () => {
    detail.closeDetail();
    globalThis.fetch = prev.fetch;
    if (prev.document === undefined) delete globalThis.document; else globalThis.document = prev.document;
    if (prev.window === undefined) delete globalThis.window; else globalThis.window = prev.window;
  };
  const el = (attribute, value) => doc.querySelector(`[${attribute}="${value}"]`);
  return {
    detail, win, doc, calls, restore, settle: wp5Settle,
    row: () => doc.querySelector('[data-live="shot-audio"]'),
    panel: () => doc.querySelector(".dt-sfx"),
    notice: () => doc.querySelector('[data-live="audio-notice"]')?.textContent ?? "",
    el,
    /** 开一镜的单镜详情(浮层铺满),等正文与音频区自拉的那一次收尾 */
    open: async (shotId = "sb-c1-001", chapter = "chapter-001") => {
      detail.openDetail({ act: "shot-detail", shotId, projectId: "p1", chapter });
      await wp5Settle();
    },
    click: async (act) => {
      const button = el("data-audio-act", act);
      assert.ok(button, `音频动作键 ${act} 在场`);
      button.click();
      await wp5Settle();
      return button;
    },
    type: async (field, value) => {
      const input = el("data-audio-field", field);
      assert.ok(input, `小面输入 ${field} 在场`);
      input.value = value;
      return input;
    },
    /** 页面 2 秒轮询那一拍:整份快照交到 detailOnBridgeSnapshot(不取数) */
    push: async (data) => { detail.detailOnBridgeSnapshot(data); await wp5Settle(2); },
    release: () => { releaseAction?.(); releaseAction = null; },
  };
}

/** 假时钟:sleep 推进时钟(零真定时器),3 秒超时——等回执的 20 秒有界在例里一眼走完 */
function wp5FakeClock() {
  let clock = Date.now();
  return { sleep: async (ms) => { clock += ms; }, now: () => clock, timeoutMs: 3000, intervalMs: 1000 };
}

test("WP-5 ⑥ detailOnBridgeSnapshot 没开浮层=直接返回: 回 false、零 DOM 查询、零取数;没有 document 的环境不抛", async () => {
  const { detailOnBridgeSnapshot } = detailT1;
  assert.equal(typeof detailOnBridgeSnapshot, "function"); // ← 修前红:没有这个导出
  assert.equal(detailOnBridgeSnapshot(WP5_SNAPSHOT()), false, "没有 document 的环境不抛、回 false");
  const fx = await mountAudioCase();
  try {
    let queries = 0;
    for (const name of ["querySelector", "querySelectorAll"]) {
      const real = fx.doc[name].bind(fx.doc);
      fx.doc[name] = (...args) => { queries += 1; return real(...args); };
    }
    const fetches = fx.calls.snapshots;
    assert.equal(fx.detail.detailOnBridgeSnapshot(WP5_SNAPSHOT()), false);
    assert.equal(queries, 0, "没开浮层:一次 DOM 查询都不做");
    assert.equal(fx.calls.snapshots, fetches, "不取数");
  } finally { fx.restore(); }
});

test("WP-5 ⑦ 三个调用点(源文本,照人审条的钉法): 单镜分支与表格态右栏渲染后各紧跟一次 refreshAudioRow();音频动作等到回执(或超时)之后再拉一次", () => {
  assert.equal(typeof detailT1.audioRowHTML, "function"); // ← 修前红:没有这个导出
  const show = sliceFn("export async function showRequest(", "function applyTableSort(");
  assert.match(show, /void refreshReviewBar\(\);[^\n]*\n\s*void refreshAudioRow\(/);
  const selection = fnBody(DETAIL_SRC, "showTableSelection");
  assert.match(selection, /void refreshReviewBar\(\);[^\n]*\n\s*void refreshAudioRow\(\);/);
  const run = fnBody(DETAIL_SRC, "runAudioAction");
  assert.match(run, /await refreshAudioRow\(\);/);
  // 浮层自拉与页面轮询交来的快照走同一个读法(章、镜、三字段);取数口可注入
  const read = fnBody(DETAIL_SRC, "applyAudioSnapshot");
  assert.match(read, /audioOfSnapshot\(/);
  assert.match(fnBody(DETAIL_SRC, "refreshAudioRow"), /applyAudioSnapshot\(/);
  assert.match(fnBody(DETAIL_SRC, "detailOnBridgeSnapshot"), /applyAudioSnapshot\(/);
  assert.match(fnBody(DETAIL_SRC, "refreshAudioRow"), /fetchSnapshot = fetchReviewSnapshot/);
  // 两个现调用点都不经渲染传初值(shotPaneHTML 不传 audio):开浮层、浮层内换镜一律先出未知态
  assert.doesNotMatch(fnBody(DETAIL_SRC, "shotPaneHTML"), /audio/);
});

test("WP-5 ⑦ 浮层开时自拉(单镜分支,注入 fetchSnapshot 替身): 首帧未知态→取到本章本镜的三字段就画出;音频区取数恰一次", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    let calls = 0;
    let release;
    const parked = new Promise((resolve) => { release = resolve; });
    const request = { mode: "shot", shotId: "sb-c1-001", projectId: "p1", chapter: "chapter-001" };
    assert.equal(await fx.detail.showRequest(request, { fetchSnapshot: () => { calls += 1; return parked; } }), true);
    await fx.settle(2);
    assert.equal(calls, 1, "渲染后音频区自己取数一次");
    assert.equal(fx.row().dataset.state, "unknown", "首帧:未知态(初值不经渲染传)");
    assert.match(fx.row().textContent, /旁白配音 未知 · 音效 未知/);
    assert.equal(wp5KeyCount(fx.row().innerHTML), 0);
    release(WP5_SNAPSHOT({ shot: { queueAction: "cancel", sfxBound: true } }));
    await fx.settle();
    assert.equal(calls, 1);
    assert.equal(fx.row().dataset.state, "known");
    assert.match(fx.row().textContent, /旁白配音 已绑定 · 音效 已绑定/);
    assert.equal(wp5KeyCount(fx.row().innerHTML), 3, "导入、生成、取消三枚");
    assert.ok(fx.el("data-audio-act", "queue-cancel"));
    assert.equal(fx.el("data-audio-act", "queue-retry"), null);
  } finally { fx.restore(); }
});

test("WP-5 ⑦ 画成未知态的三种情形: 宿主当前章≠浮层的章、镜不在快照、读失败——此前画着的状态字与动作键都被撤掉(不冒充);行里没有三个字段同样算未知", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    assert.equal(fx.row().dataset.state, "known", "前置:已画出");
    const box = fx.row();
    const fetches = fx.calls.snapshots;
    // ① 宿主当前章≠浮层的章(快照顶层 currentEpisodeId 对不上)
    await fx.push(WP5_SNAPSHOT({ currentEpisodeId: "chapter-002" }));
    assert.equal(fx.row(), box, "根节点不换");
    assert.equal(fx.row().dataset.state, "unknown");
    assert.match(fx.row().textContent, /旁白配音 未知 · 音效 未知/);
    assert.equal(wp5KeyCount(fx.row().innerHTML), 0);
    // ② 镜不在快照
    await fx.push(WP5_SNAPSHOT({ shots: [{ id: "sb-c1-999", voiceBound: true, sfxBound: true, queueAction: "retry" }] }));
    assert.equal(fx.row().dataset.state, "unknown");
    assert.equal(wp5KeyCount(fx.row().innerHTML), 0);
    assert.equal(fx.calls.snapshots, fetches, "轮询交来的快照直接画,不再取数");
    // 对得上时照常
    await fx.push(WP5_SNAPSHOT());
    assert.equal(fx.row().dataset.state, "known");
    assert.equal(wp5KeyCount(fx.row().innerHTML), 3);
    // 行在快照里、但没有三个字段(旧宿主):同未知态
    await fx.push({ currentEpisodeId: "chapter-001", shots: [{ id: "sb-c1-001" }], queue: [], audio: { manifestReady: true, busy: false } });
    assert.equal(fx.row().dataset.state, "unknown");
    assert.equal(wp5KeyCount(fx.row().innerHTML), 0);
    // ③ 读失败(浮层自己拉快照):网络抛错、非 2xx,都画成未知态
    const request = { mode: "shot", shotId: "sb-c1-001", projectId: "p1", chapter: "chapter-001" };
    await fx.detail.showRequest(request, { fetchSnapshot: async () => { throw new TypeError("Failed to fetch"); } });
    await fx.settle();
    assert.equal(fx.row().dataset.state, "unknown");
    assert.equal(wp5KeyCount(fx.row().innerHTML), 0);
    await fx.detail.showRequest(request, { fetchSnapshot: async () => ({ ok: false, status: 503 }) });
    await fx.settle();
    assert.equal(fx.row().dataset.state, "unknown");
    assert.equal(wp5KeyCount(fx.row().innerHTML), 0);
  } finally { fx.restore(); }
});

test("WP-5 ⑦ 表格态右栏: 点行填右栏后音频区自拉一次(与人审条各一次),画出三字段", async () => {
  const fx = await mountAudioCase();
  try {
    fx.detail.openDetail({ kind: "storyboardTable", projectId: "p1", chapter: "chapter-001" });
    await fx.settle();
    const tr = fx.doc.querySelector('tr[data-shot-id="sb-c1-001"]');
    assert.ok(tr, "整章真表在场");
    assert.equal(fx.calls.snapshots, 0, "开整章表不取快照");
    tr.click();
    await fx.settle();
    assert.equal(fx.row().dataset.state, "known");
    assert.match(fx.row().textContent, /旁白配音 已绑定 · 音效 未添加/);
    assert.equal(fx.calls.snapshots, 2, "人审条一次 + 音频区一次");
    // 换一行=换镜:右栏重渲后照旧先未知、再自拉
    tr.click();
    await fx.settle();
    assert.equal(fx.calls.snapshots, 4);
  } finally { fx.restore(); }
});

test("WP-5 ⑦ 开着期间随快照重画: 重试、取消两枚随任务态变,状态字随绑定变;快照没变不重建(根上的键还是同一个元素)", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    const retry = fx.el("data-audio-act", "queue-retry");
    assert.ok(retry, "任务失败态出「重试分镜」");
    await fx.push(WP5_SNAPSHOT());
    assert.equal(fx.el("data-audio-act", "queue-retry"), retry, "快照没变:不重建");
    await fx.push(WP5_SNAPSHOT({ shot: { queueAction: "cancel", sfxBound: true }, audio: { busy: true } }));
    assert.equal(fx.el("data-audio-act", "queue-retry"), null);
    assert.equal(fx.el("data-audio-act", "queue-cancel").disabled, true, "忙时禁用");
    assert.match(fx.row().textContent, /音效 已绑定/);
    // 小面的三个输入不在音频区根里(根重画不碰它)
    assert.equal(wp5Count(fx.row().outerHTML, /data-audio-field=/g), 0);
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 导入音效: 点「导入音效」→ POST /comfy/bridge/actions 请求体 {kind:\"shot-sfx-import\", note:<镜 id>, originProjectId, originEpisodeId};不发暂存;回执后重拉一次快照", async () => {
  // note 是镜 id(详设 §3.5 的载荷表写 shotId;宿主处理器 runCanvasShotSfxImport(input, shotId) 按 note 取镜)
  const fx = await mountAudioCase();
  try {
    await fx.open();
    const before = fx.calls.snapshots;
    await fx.click("sfx-import");
    assert.deepEqual(fx.calls.actions, [{ kind: "shot-sfx-import", note: "sb-c1-001",
      originProjectId: "p1", originEpisodeId: "chapter-001" }]);
    assert.deepEqual(fx.calls.stashes, []);
    assert.deepEqual(fx.calls.stashRequests, []);
    assert.equal(fx.calls.snapshots, before + 2, "等回执取一次 + 回执后重拉一次");
    assert.equal(fx.notice(), "", "宿主已执行:不留提示");
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 生成音效(画布本地开小面): 点「生成音效」不过桥、不发暂存、不取数;小面三个输入的默认值同旧页对话框;开着期间快照来了不冲掉输入;点「取消」关小面", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    const before = fx.calls.snapshots;
    assert.equal(fx.panel(), null, "小面缺省收着");
    assert.equal(fx.doc.querySelectorAll("[data-audio-field]").length, 0);
    await fx.click("sfx-generate");
    assert.ok(fx.panel(), "小面开了");
    const field = (key) => fx.el("data-audio-field", key);
    for (const key of ["prompt", "seed", "seconds"]) assert.ok(field(key), key);
    assert.equal(field("prompt").value, "短促的呼啸声,快速掠过"); // 旧页 S/SfxGenerateDialog.tsx 的初值
    assert.equal(field("seed").value, "42");
    assert.equal(field("seconds").value, "2");
    assert.equal(fx.el("data-audio-act", "sfx-run").textContent, "生成并绑定");
    assert.equal(fx.el("data-audio-act", "sfx-cancel").textContent, "取消");
    assert.deepEqual(fx.calls.actions, []);
    assert.deepEqual(fx.calls.stashes, []);
    assert.equal(fx.calls.snapshots, before, "开小面不取数");
    // 开着期间快照来了(重试→取消,音频区根重画):小面与里面的输入不被冲掉
    const prompt = field("prompt");
    prompt.value = "自己改的提示词";
    await fx.push(WP5_SNAPSHOT({ shot: { queueAction: "cancel" } }));
    assert.equal(fx.el("data-audio-act", "queue-cancel") !== null, true, "音频区根确实重画了");
    assert.equal(field("prompt"), prompt, "还是原来那个输入框");
    assert.equal(prompt.value, "自己改的提示词");
    await fx.click("sfx-cancel");
    assert.equal(fx.panel(), null, "小面关了");
    assert.equal(fx.doc.querySelectorAll("[data-audio-field]").length, 0);
    assert.deepEqual(fx.calls.actions, []);
    assert.deepEqual(fx.calls.stashes, []);
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 生成并绑定: 先把 {projectId, episodeId, shotId, prompt, seed, seconds} 暂存到 /comfy/bridge/stage/shot-sfx,再发 shot-sfx-generate、note 是暂存回的 saveId;prompt 取输入框原串,seed、seconds 取输入框的数(不换算)", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    await fx.click("sfx-generate");
    await fx.type("prompt", "  低沉的雷声,由远及近  ");
    await fx.type("seed", "7");
    await fx.type("seconds", "2.5");
    await fx.click("sfx-run");
    assert.deepEqual(fx.calls.stashRequests, ["POST /comfy/bridge/stage/shot-sfx"]);
    assert.deepEqual(fx.calls.stashes, [{ projectId: "p1", episodeId: "chapter-001", shotId: "sb-c1-001",
      prompt: "  低沉的雷声,由远及近  ", seed: 7, seconds: 2.5 }]);
    assert.deepEqual(fx.calls.actions, [{ kind: "shot-sfx-generate", note: "save-1",
      originProjectId: "p1", originEpisodeId: "chapter-001" }]);
    assert.deepEqual(fx.calls.order, ["stash", "action"], "先暂存、后发动作");
    // 画布只发意图:暂存件与动作里都不带文件路径
    assert.doesNotMatch(JSON.stringify([...fx.calls.stashes, ...fx.calls.actions]), /\/Users\/|\/Volumes\/|[A-Za-z]:\\\\/);
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 重试分镜、取消分镜: 各发一个桥动作,note 是镜 id,带来源项目与章;不发暂存", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    await fx.click("queue-retry");
    await fx.push(WP5_SNAPSHOT({ shot: { queueAction: "cancel" } }));
    await fx.click("queue-cancel");
    assert.deepEqual(fx.calls.actions, [
      { kind: "shot-queue-retry", note: "sb-c1-001", originProjectId: "p1", originEpisodeId: "chapter-001" },
      { kind: "shot-queue-cancel", note: "sb-c1-001", originProjectId: "p1", originEpisodeId: "chapter-001" },
    ]);
    assert.deepEqual(fx.calls.stashRequests, []);
    // 键是灰的点不动(任务态变了以后,旧键随快照撤下;忙时两枚都禁用)
    await fx.push(WP5_SNAPSHOT({ shot: { queueAction: "" }, audio: { busy: true } }));
    assert.equal(fx.el("data-audio-act", "queue-retry"), null);
    assert.equal(fx.el("data-audio-act", "queue-cancel"), null);
    assert.equal(fx.calls.actions.length, 2);
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 小面输入不合法(照旧页对话框三句): 提示词空白、种子非整数、秒数非正数——本地拦下,不发暂存也不发动作;改对后照发", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    await fx.click("sfx-generate");
    await fx.type("prompt", "   ");
    await fx.click("sfx-run");
    assert.equal(fx.notice(), "请输入音效描述");
    await fx.type("prompt", "短促的呼啸声,快速掠过");
    await fx.type("seed", "abc");
    await fx.click("sfx-run");
    assert.equal(fx.notice(), "种子必须是整数");
    await fx.type("seed", "42");
    await fx.type("seconds", "0");
    await fx.click("sfx-run");
    assert.equal(fx.notice(), "时长必须是正数");
    await fx.type("seconds", "-1");
    await fx.click("sfx-run");
    assert.equal(fx.notice(), "时长必须是正数");
    await fx.type("seconds", "abc");
    await fx.click("sfx-run");
    assert.equal(fx.notice(), "时长必须是正数");
    assert.deepEqual(fx.calls.stashes, []);
    assert.deepEqual(fx.calls.actions, []);
    await fx.type("seconds", "30"); // 画布不封顶(宿主封顶 SFX_MAX_DURATION_S)
    await fx.click("sfx-run");
    assert.deepEqual(fx.calls.stashes.map((item) => [item.prompt, item.seed, item.seconds]),
      [["短促的呼啸声,快速掠过", 42, 30]]);
    assert.deepEqual(fx.calls.actions.map((item) => item.kind), ["shot-sfx-generate"]);
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 小面忙时(照旧页对话框): 等回执期间「生成并绑定」置「处理中…」,小面两枚键都禁用、点「取消」关不掉;回执到了恢复", async () => {
  const fx = await mountAudioCase({ holdAction: true });
  try {
    await fx.open();
    await fx.click("sfx-generate");
    await fx.click("sfx-run");
    assert.equal(fx.el("data-audio-act", "sfx-run").disabled, true);
    assert.equal(fx.el("data-audio-act", "sfx-run").textContent, "处理中…");
    assert.equal(fx.el("data-audio-act", "sfx-cancel").disabled, true);
    fx.el("data-audio-act", "sfx-cancel").click();
    await fx.settle(2);
    assert.ok(fx.panel(), "忙时关不掉");
    assert.equal(fx.calls.actions.length, 1, "忙时不重复提交");
    // 期间快照来了:小面的忙态不被冲掉
    await fx.push(WP5_SNAPSHOT({ shot: { queueAction: "cancel" } }));
    assert.equal(fx.el("data-audio-act", "sfx-run").textContent, "处理中…");
    fx.release();
    await fx.settle();
    assert.equal(fx.el("data-audio-act", "sfx-run").disabled, false);
    assert.equal(fx.el("data-audio-act", "sfx-run").textContent, "生成并绑定");
    assert.equal(fx.el("data-audio-act", "sfx-cancel").disabled, false);
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 等回执时那一枚键置「处理中…」并禁用(重画不丢);宿主拒绝的回执句进提示行(红字);没回执给可读句", async () => {
  const held = await mountAudioCase({ holdAction: true });
  try {
    await held.open();
    await held.click("sfx-import");
    assert.equal(held.el("data-audio-act", "sfx-import").disabled, true);
    assert.equal(held.el("data-audio-act", "sfx-import").textContent, "处理中…");
    // 期间快照来了(音频区根重画):仍是在途的那一枚
    await held.push(WP5_SNAPSHOT({ queueAction: "cancel" }));
    assert.equal(held.el("data-audio-act", "sfx-import").textContent, "处理中…");
    held.release();
    await held.settle();
    assert.equal(held.el("data-audio-act", "sfx-import").textContent, "导入音效");
    assert.equal(held.el("data-audio-act", "sfx-import").disabled, false);
  } finally { held.restore(); }
  const rejected = await mountAudioCase({ onAction: () => ({ ok: false, message: "上一笔分镜音效还在处理，等它结束再试" }) });
  try {
    await rejected.open();
    await rejected.click("sfx-import");
    assert.equal(rejected.notice(), "宿主已拒绝:上一笔分镜音效还在处理，等它结束再试");
    assert.match(rejected.doc.querySelector('[data-live="audio-notice"]').className, /dt-audio-notice--error/);
    // 下一份快照来了,提示句还在(本地态,不随重画丢)
    await rejected.push(WP5_SNAPSHOT());
    assert.match(rejected.notice(), /宿主已拒绝/);
  } finally { rejected.restore(); }
  const blind = await mountAudioCase({ noReceipt: true });
  try {
    blind.detail.setAudioReceiptOptionsForTests(wp5FakeClock());
    await blind.open();
    await blind.click("queue-retry");
    assert.match(blind.notice(), /宿主还没有回执/);
    assert.equal(blind.el("data-audio-act", "queue-retry").disabled, false, "超时后键恢复");
  } finally { blind.restore(); }
});

test("WP-5 ⑧ 按提交时刻对号(note 会重复的三种): 环里同 kind 同 note、但早于这次提交的旧回执不认领——如实「没有回执」,不冒充成功;提交之后到的那条才认", async () => {
  for (const [act, kind] of [["queue-retry", "shot-queue-retry"], ["queue-cancel", "shot-queue-cancel"], ["sfx-import", "shot-sfx-import"]]) {
    const stale = [{ kind, note: "sb-c1-001", ok: true, message: "", at: Date.now() - 60_000 }];
    const fx = await mountAudioCase({ ring: stale, noReceipt: true });
    try {
      fx.detail.setAudioReceiptOptionsForTests(wp5FakeClock());
      await fx.open();
      await fx.push(WP5_SNAPSHOT({ shot: { queueAction: act === "queue-cancel" ? "cancel" : "retry" } }));
      await fx.click(act);
      assert.match(fx.notice(), /宿主还没有回执/, `${kind}:旧回执不认领`);
    } finally { fx.restore(); }
  }
  // 对照:提交之后到的回执照认
  const fresh = await mountAudioCase();
  try {
    fresh.detail.setAudioReceiptOptionsForTests(wp5FakeClock());
    await fresh.open();
    await fresh.click("queue-retry");
    assert.equal(fresh.notice(), "");
  } finally { fresh.restore(); }
});

test("WP-5 ⑧ 生成按 saveId 认回执: 环里别的 saveId 的回执(哪怕时刻更新)不认;暂存回的那个 saveId 的回执才认", async () => {
  const other = [{ kind: "shot-sfx-generate", note: "save-0", ok: false, message: "上一笔的回执", at: Date.now() + 5000 }];
  const foreign = await mountAudioCase({ ring: other, noReceipt: true });
  try {
    foreign.detail.setAudioReceiptOptionsForTests(wp5FakeClock());
    await foreign.open();
    await foreign.click("sfx-generate");
    await foreign.click("sfx-run");
    assert.equal(foreign.calls.stashes.length, 1);
    assert.match(foreign.notice(), /宿主还没有回执/, "别的 saveId 的回执不认");
  } finally { foreign.restore(); }
  // 动作自己的回执之前先放一条别的 note、时刻更新(提交之后)的拒绝回执:按时刻认会领错它,按 note 认不受影响
  const mine = await mountAudioCase({ decoy: (body) => [{ kind: body.kind, note: "save-0", ok: false, message: "上一笔的回执", at: Date.now() }] });
  try {
    await mine.open();
    await mine.click("sfx-generate");
    await mine.click("sfx-run");
    assert.deepEqual(mine.calls.actions.map((item) => [item.kind, item.note]), [["shot-sfx-generate", "save-1"]]);
    assert.equal(mine.notice(), "", "暂存回的那个 saveId 的回执照认");
  } finally { mine.restore(); }
});

test("WP-5 ⑧ 缺模型照旧(画布小面只收到回执句): 宿主回的 audio.error 句在音频区提示行看得见(小面开着时);本地提示优先;小面关了就不显示", async () => {
  const fx = await mountAudioCase();
  try {
    await fx.open();
    assert.equal(fx.notice(), "", "小面没开:不显示宿主的错");
    await fx.push(WP5_SNAPSHOT({ audio: { manifestReady: true, busy: false, error: "音效模型未就绪，请到设置里下载" } }));
    assert.equal(fx.notice(), "");
    await fx.click("sfx-generate");
    assert.equal(fx.notice(), "音效模型未就绪，请到设置里下载");
    await fx.type("prompt", "  ");
    await fx.click("sfx-run");
    assert.equal(fx.notice(), "请输入音效描述", "本地提示优先");
    await fx.click("sfx-cancel");
    assert.equal(fx.notice(), "", "小面关了就不显示宿主的错");
  } finally { fx.restore(); }
});

test("WP-5 ⑧ 换镜守卫(同人审写路): 点了镜 1 的键、回执没到就换到镜 2——镜 1 那笔的提示不写到镜 2 的音频区上;镜 2 的小面不带镜 1 的输入", async () => {
  const twoShots = () => ({ ...WP5_SNAPSHOT(),
    shots: [...WP5_SNAPSHOT().shots, { id: "sb-c1-002", voiceBound: false, sfxBound: false, queueAction: "retry" }] });
  const fx = await mountAudioCase({ snapshot: twoShots, holdAction: true });
  try {
    await fx.open();
    await fx.click("sfx-generate");
    await fx.type("prompt", "镜 1 的提示词");
    await fx.click("sfx-run");
    assert.equal(fx.el("data-audio-act", "sfx-run").disabled, true, "镜 1 那笔在途");
    await fx.open("sb-c1-002");
    assert.equal(fx.doc.querySelector('[data-live="shot-view"]').getAttribute("data-shot-id"), "sb-c1-002", "屏上已是镜 2");
    assert.equal(fx.panel(), null, "换了镜:镜 1 的小面不在了");
    assert.equal(fx.el("data-audio-act", "sfx-import").textContent, "导入音效", "镜 2 的键不带镜 1 的在途态");
    fx.release();
    await fx.settle();
    assert.equal(fx.notice(), "", "镜 1 那笔的结局不写到镜 2 上");
    assert.equal(fx.el("data-audio-act", "sfx-import").textContent, "导入音效");
    await fx.click("sfx-generate");
    assert.equal(fx.el("data-audio-field", "prompt").value, "短促的呼啸声,快速掠过", "镜 2 的小面从默认值起");
    assert.deepEqual(fx.calls.stashes.map((item) => [item.shotId, item.prompt]), [["sb-c1-001", "镜 1 的提示词"]]);
  } finally { fx.restore(); }
});

test("WP-5 ⑨ 源文本: detail.js 零浏览器存储、零 setInterval((改前就绿,只钉不回退)", () => {
  assert.doesNotMatch(DETAIL_SRC, /localStorage|sessionStorage|indexedDB/);
  assert.equal(wp5Count(DETAIL_SRC, /setInterval\(/g), 0);
});

test("WP-5 标记闭集(详设 §3.11 的 B 部分;给 WP-6 的对照表例打底): detail.js 源文本里三族标记恰是 B01–B07 的十一个值、各恰一次;配音没有动作;六个章节音频种类不在这一件里", () => {
  const markers = [...DETAIL_SRC.matchAll(/\sdata-audio-(act|field|ui)="([^"]*)"/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(markers.sort(), [
    "act:queue-cancel", "act:queue-retry", "act:sfx-cancel", "act:sfx-generate", "act:sfx-import", "act:sfx-run",
    "field:prompt", "field:seconds", "field:seed", "ui:sfx-state", "ui:voice-state",
  ].sort());
  assert.equal(new Set(markers).size, 11, "十一个值不重复");
  const code = DETAIL_SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /"chapter-audio-(import|generate|bind-batch|update|discard-batch|refresh-assets)"/);
});

// ── ⑩ stage-node.js:轮询守卫探针与派发 ─────────────────────────────────────

test("WP-5 ⑩ installQueuePoller(源文本): 认 [data-live=\"shot-audio\"] 探针并进放行判定;回调末尾把整份快照交给 detailOnBridgeSnapshot(data) 且带缺席守卫;import 单行;detailContext 没动", () => {
  const poller = fnBody(STAGE_NODE_SRC, "installQueuePoller");
  assert.match(poller, /document\.querySelector\('\[data-live="shot-audio"\]'\)/); // ← 修前红:没有这个探针
  const probe = poller.match(/const (\w+) = document\.querySelector\('\[data-live="shot-audio"\]'\)/)?.[1];
  assert.ok(probe, "探针存进一个变量");
  assert.match(poller, new RegExp(`if \\([^\\n]*!${probe}\\) return;`), "探针进放行判定");
  assert.match(poller, /if \(typeof detailOnBridgeSnapshot === "function"\) detailOnBridgeSnapshot\(data\);/);
  assert.ok(poller.indexOf("detailOnBridgeSnapshot(data)") > poller.indexOf("applyLastActions(data)"), "派发在回执归因之后");
  assert.match(STAGE_NODE_SRC, /^import \{ openDetail, detailOnBridgeSnapshot \} from "\.\/stage-ui\/detail\.js";$/m);
  assert.doesNotMatch(STAGE_NODE_SRC, /^import \{[^}\n]*$/m, "没有开了花括号不在同一行收尾的 import");
  assert.doesNotMatch(fnBody(STAGE_NODE_SRC, "detailContext"), /shot-audio|detailOnBridgeSnapshot|voiceBound|queueAction|sfxBound/);
});

/** 装一份 stage-node.js 进 vm 上下文(三件既有装载件同款:剥掉 import 行后整件跑);上下文里默认没有
 *  detailOnBridgeSnapshot——要挂由 hooks 给。 */
async function wp5LoadStageNode(snapshot, hooks = {}) {
  const jsdom = await import("jsdom");
  const JSDOM = jsdom.JSDOM ?? jsdom.default?.JSDOM;
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://canvas.test/" });
  const win = dom.window;
  win.app = { canvas: { graph: { _nodes: [] } } };
  const { popoverItemsOf, resolveStageSurfaces, runningSignalOf } = await import("../stage-actions.mjs");
  const extensions = [];
  const ticks = [];
  const fetched = [];
  const ui = { key: "test", render: () => "" };
  const context = (await import("node:vm")).createContext({
    window: win, document: win.document, Element: win.Element,
    postAction() {}, openDetail() {}, myPrompt: async () => null, myToast() {},
    localStorage: { getItem: () => null, setItem() {} },
    onMarkdownReady() {}, renderMarkdown: (markdown) => markdown,
    openStagePopover() {}, closeStagePopover() {}, syncStagePopover() {},
    popoverItemsOf, resolveStageSurfaces, runningSignalOf,
    app: { registerExtension: (extension) => extensions.push(extension), canvas: {} },
    THEME: {}, CINEMA_TOKENS: { status: {} }, SIZE: { hardMax: 760, defaultSize: 520 },
    esc: (value) => String(value ?? ""),
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    workbenchAvailability: () => ({ available: true }), WORKBENCH_UNAVAILABLE_TEXT: "", openWorkbench() {},
    openDocEditor() {}, openDocView() {}, openFinalVideo() {},
    scriptUI: ui, directorPlanUI: ui, assetsUI: ui, storyboardTableUI: ui,
    storyboardPanelUI: ui, shotProductionUI: ui, workbenchUI: ui,
    BRIDGE_URL: "http://bridge.test",
    bridgeFetch: async (url) => { fetched.push(String(url)); return { ok: true, json: async () => snapshot() }; },
    CustomEvent: win.CustomEvent,
    setInterval: (callback) => { ticks.push(callback); return 1; },
    ...hooks,
  });
  (await import("node:vm")).runInContext(STAGE_NODE_SRC.replace(/^import .*;$/gm, ""), context);
  return { win, doc: win.document, extensions, ticks, fetched };
}

test("WP-5 ⑩ 轮询守卫与派发(行为): 单镜详情的音频区在场时轮询那一拍才取数,并把整份快照原样交给 detailOnBridgeSnapshot;上下文里没有这个名字时那一拍照过(不抛)", async () => {
  const snapshot = () => ({ currentEpisodeId: "chapter-001", shots: [], queue: [],
    lastActions: [], audio: { manifestReady: true } });
  // 上下文里没有派发出口(三件 vm 装载件同款):探针在场、那一拍走完不抛
  const bare = await wp5LoadStageNode(snapshot);
  await bare.extensions[0].setup();
  bare.doc.body.innerHTML = '<div data-live="shot-audio"></div>';
  bare.ticks[0]();
  await wp5Settle();
  assert.equal(bare.fetched.length, 1, "探针在场=那一拍取数");
  // 挂了出口:整份快照原样交到
  const received = [];
  const hooked = await wp5LoadStageNode(snapshot, { detailOnBridgeSnapshot: (data) => received.push(data) });
  await hooked.extensions[0].setup();
  hooked.doc.body.innerHTML = '<div data-live="shot-audio"></div>';
  hooked.ticks[0]();
  await wp5Settle();
  assert.equal(received.length, 1, "派发到了");
  assert.deepEqual(received[0], snapshot());
  assert.equal(hooked.fetched.length, 1);
  // 浮层关了、也没有在途动作与队列活位:照旧空转不取数
  hooked.doc.body.innerHTML = "";
  hooked.ticks[0]();
  await wp5Settle();
  assert.equal(hooked.fetched.length, 1, "探针不在场=空转");
  assert.equal(received.length, 1);
});

// ── 1214 首屏可达:单镜详情音频区上移到人审条之后、信息列之前;「生成音效」小面开了就滚进视野 ──────
// 验收:单镜详情一打开,不用滚动就能看到音频区(配音、音效两个状态字与「生成音效」入口);点「生成音效」后
// 小面自动进入视野。原先音频区排在 16 列的信息列后面=被压到下面;openSfxPanel 插入小面后也没滚。
// 测试环境量不了「可见」,这里量 DOM 次序与「调用过滚入视野」。1210 的裁定不变:动作行吸底、是信息列
// 最后一个直接子元素(P3 ⑤ 钉着)。整页单镜与表格右栏同一个模板(shotPaneHTML → shotHTML)。

test("首屏可达 ① 音频区次序(shotHTML 输出): 音频区在人审条之后、信息列之前;单镜视频钮留在信息列之后;动作行排在最后", () => {
  const at = (html, needle, what) => {
    const index = html.indexOf(needle);
    assert.ok(index >= 0, `${what}在输出里`);
    return index;
  };
  // 有图镜(出人审条)+ 有视频(出单镜视频钮):由上到下=头 → 人审条 → 音频区 → 信息列 → 单镜视频钮 → 动作行
  const html = shotHTML({ id: "sb-c1-001", imageUrl: "/x/a.png", videoUrl: "/x/v.mp4", columns: [["镜号", 1]] },
    { humanApproved: true, audio: WP5_AUDIO });
  const head = at(html, 'class="dt-shot-head"', "头部");
  const review = at(html, 'data-live="review-bar"', "人审条");
  const audio = at(html, 'data-live="shot-audio"', "音频区");
  const cols = at(html, '<dl class="dt-cols">', "信息列");
  const video = at(html, 'data-act="shot-video"', "单镜视频钮");
  const actions = at(html, '<div class="dt-act-row">', "动作行");
  assert.ok(head < review, "头在人审条之前");
  assert.ok(review < audio, "音频区在人审条之后");
  assert.ok(audio < cols, "音频区在信息列之前"); // ← 修前红:音频区排在信息列后面
  assert.ok(cols < video, "单镜视频钮留在信息列之后");
  assert.ok(video < actions, "动作行排在最后");
  // 无图镜(不出人审条、没有视频):音频区紧跟头部,仍在信息列之前
  const plain = shotHTML({ id: "sb-c1-002", columns: [["镜号", 2]] }, { audio: WP5_AUDIO });
  assert.doesNotMatch(plain, /dt-review|data-act="shot-video"/);
  const plainHead = at(plain, 'class="dt-shot-head"', "头部");
  const plainAudio = at(plain, 'data-live="shot-audio"', "音频区");
  assert.ok(plainHead < plainAudio && plainAudio < at(plain, '<dl class="dt-cols">', "信息列"),
    "没有人审条的镜:音频区紧跟头部、在信息列之前");
});

test("首屏可达 ① 真 DOM 次序(整页单镜与表格右栏): 音频区根的前一个兄弟是人审条、后一个兄弟是信息列;动作行是信息列最后一个直接子元素", async () => {
  const fx = await mountAudioCase();
  const check = (scope, note) => {
    const info = scope.querySelector(".dt-shot-info");
    assert.ok(info, `${note}:信息列容器在`);
    const row = info.querySelector('[data-live="shot-audio"]');
    assert.ok(row, `${note}:音频区在信息列里`);
    assert.equal(row.previousElementSibling, info.querySelector('[data-live="review-bar"]'), `${note}:音频区紧跟人审条`); // ← 修前红:前面是信息列
    assert.match(row.nextElementSibling?.className ?? "", /(^|\s)dt-cols(\s|$)/, `${note}:音频区的下一个兄弟就是信息列`); // 修前同样红(后面是动作行)
    assert.match(info.lastElementChild?.className ?? "", /(^|\s)dt-act-row(\s|$)/, `${note}:动作行是信息列最后一个直接子元素`);
  };
  try {
    await fx.open();
    check(fx.doc, "整页单镜");
    fx.detail.openDetail({ kind: "storyboardTable", projectId: "p1", chapter: "chapter-001" });
    await fx.settle();
    const tr = fx.doc.querySelector('tr[data-shot-id="sb-c1-001"]');
    assert.ok(tr, "整章真表在场");
    tr.click();
    await fx.settle();
    assert.equal(fx.row().dataset.state, "known", "右栏的音频区已画出(填的是右栏,不是上一屏的残留)");
    check(fx.doc.querySelector('[data-live="shot-pane"]'), "表格右栏");
  } finally { fx.restore(); }
});

test("首屏可达 ② 点「生成音效」开小面: 小面插进音频区根之后后滚入视野(调用点=小面自己的 scrollIntoView,例里在元素原型上换替身);开浮层、根重画不滚;关了再开再滚一次", async () => {
  const fx = await mountAudioCase();
  const scrolled = [];
  // 替身记下调用那一刻的三样:元素、参数、元素当时是否已在文档里。「先插后滚」这个先后本身就是契约:
  // 对没入文档的元素调 scrollIntoView,浏览器里是空操作(没有布局盒;独立评审在 Chromium 实测 scrollTop 不动),
  // 事后查兄弟节点钉不住它——所以调用当时就把 isConnected 记下来
  fx.win.Element.prototype.scrollIntoView = function (options) {
    scrolled.push({ element: this, options, connected: this.isConnected });
  };
  try {
    await fx.open();
    assert.deepEqual(scrolled, [], "开浮层、音频区自拉重画:不滚");
    await fx.click("sfx-generate");
    assert.equal(scrolled.length, 1, "小面插入后滚入视野恰一次"); // ← 修前红:0 !== 1(插了没滚)
    assert.equal(scrolled[0].element, fx.panel(), "滚的是小面本体");
    assert.equal(scrolled[0].connected, true, "滚的那一刻小面已在文档里(先插后滚)"); // ← 突变见红:把调用挪到 insertBefore 之前=false !== true
    assert.equal(scrolled[0].element.previousElementSibling, fx.row(), "小面紧跟音频区根");
    const panel = fx.panel();
    await fx.push(WP5_SNAPSHOT({ shot: { queueAction: "cancel" } }));
    assert.equal(fx.el("data-audio-act", "queue-cancel") !== null, true, "音频区根确实重画了");
    assert.equal(fx.panel(), panel, "小面还是原来那个");
    assert.equal(scrolled.length, 1, "开着期间根重画:不重复滚");
    await fx.click("sfx-cancel");
    assert.equal(fx.panel(), null, "小面关了");
    await fx.click("sfx-generate");
    assert.equal(scrolled.length, 2, "关了再开:再滚一次");
    assert.equal(scrolled[1].element, fx.panel(), "滚的还是小面本体");
    assert.equal(scrolled[1].connected, true, "再开的那一次同样是先插后滚");
  } finally {
    delete fx.win.Element.prototype.scrollIntoView;
    fx.restore();
  }
});

test("首屏可达 ② 环境里没有 scrollIntoView(jsdom 就是这样): 开小面照常走完、点击处理器里不抛", async () => {
  const fx = await mountAudioCase();
  const errors = [];
  fx.win.addEventListener("error", (event) => { errors.push(event.error ?? event.message); });
  try {
    await fx.open();
    assert.equal(typeof fx.win.Element.prototype.scrollIntoView, "undefined", "前置:环境里没有这个方法");
    await fx.click("sfx-generate");
    assert.ok(fx.panel(), "小面开了");
    assert.deepEqual(errors, [], "点击处理器里没有抛"); // ← 突变见红:把调用点的缺席守卫去掉=TypeError
  } finally { fx.restore(); }
});
