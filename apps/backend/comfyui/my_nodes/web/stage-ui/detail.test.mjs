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
  assert.equal(resolveDetailRequest({ kind: "storyboardTable", ...ctx }).mode,
    "chapterShots");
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

test("shotHTML 单镜动作面:五类桥动作钮+混音下拉,note=镜 id 编码", () => {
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
  // 版本对双钮(note=shotId)
  assert.match(html, /data-kind="compare-frames"/);
  assert.match(html, /data-kind="compare-video"/);
  assert.match(html, /对比两帧/);
  assert.match(html, /对比上一版/);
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

test("shotHTML 单镜动作面降级:无视频=截帧/混音隐藏,进图工作流/对比仍在", () => {
  const shot = {
    id: "sb-c1-002", state: "pending", imageReady: false,
    columns: [["镜号", 2]],
  };
  const html = shotHTML(shot);
  assert.match(html, /data-kind="open-shot-image"/);
  assert.match(html, /data-kind="compare-frames"/);
  assert.match(html, /data-kind="compare-video"/);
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
  assert.match(workbenchHTML({}), /暂无轨道\/队列数据/);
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
