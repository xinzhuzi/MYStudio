// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
/**
 * 环节节点富内容 DOM 渲染(stage-node,09-13 视觉与正方形重塑):
 * 官方 node.addDOMWidget 渲染面,毛玻璃质感+状态色条+正方形常理尺寸约束(≤760px)。
 * 保留实例级 onDrawBackground 覆写静音 canvas 自绘;删除本文件即回退 canvas 渲染。
 */
import { app } from "/scripts/app.js";
import { bridgeFetch, BRIDGE_URL, postAction } from "./bridge-action.js";
// 1128 二期 R4-反馈:动作提交气泡走官方服务薄包装(原生框清零)
import { myToast, myPrompt } from "./ui-feedback.js";
import { resolveStageSurfaces, runningSignalOf, popoverItemsOf } from "./stage-actions.mjs";
import { openStagePopover, closeStagePopover, syncStagePopover } from "./stage-menu.js";
// 每型节点 UI 独立模块(09-13 用户裁定:不同代码分模块,适应 ComfyUI):
// stage-ui/ 下七型各一文件+common 公共件+vendor(markdown-it MIT);
// 本文件只做壳(头区/动作/组稿器/速查卡/轮询/高度)与按 payload.key 分发。
import { esc, liveBadgesHTML, onMarkdownReady, renderMarkdown } from "./stage-ui/common.js";
import { openDetail, detailOnBridgeSnapshot } from "./stage-ui/detail.js";
// 1201 第三期 T3(R7):script/scriptPlan「全文」与三型「编辑」本地开文档浮层(不再过桥)
import { openDocEditor, openDocView } from "./stage-ui/doc.js";
// 1201 第三期 R8(T4):「打开预看成片」改本地动作,直开画布内预看成片浮层(不再过桥)
import { openFinalVideo } from "./stage-ui/final-video.js";
// 1210 第五期第二段(WP-4):后期制作「章节音频」面板(本地开铺满浮层,不过桥;开着时挂既有 2 秒轮询刷新)
import { openChapterAudioFor, chapterAudioOnSnapshot } from "./stage-ui/chapter-audio.js";
import scriptUI from "./stage-ui/script.js";
import directorPlanUI from "./stage-ui/director-plan.js";
import assetsUI from "./stage-ui/assets.js";
import storyboardTableUI from "./stage-ui/storyboard-table.js";
import storyboardPanelUI from "./stage-ui/storyboard-panel.js";
import shotProductionUI from "./stage-ui/shot-production.js";
import workbenchUI from "./stage-ui/workbench.js";
// 第四期 P2:后期制作节点「打开工作台」(画布内 iframe 承载并入版工作台;本地动作,不过桥)
import { openWorkbench, workbenchAvailability, WORKBENCH_UNAVAILABLE_TEXT } from "./workbench-loader.js";
// 东方影视代币(theme.js 单源):尺寸约束+玻璃质感+状态色——禁在本文件复刻魔法数
import { STAGE_SIZE_CONSTRAINTS as SIZE, CINEMA_TOKENS } from "./theme.js";

const STAGE_UI_REGISTRY = new Map([
  [scriptUI.key, scriptUI],
  [directorPlanUI.key, directorPlanUI],
  [assetsUI.key, assetsUI],
  [storyboardTableUI.key, storyboardTableUI],
  [storyboardPanelUI.key, storyboardPanelUI],
  [shotProductionUI.key, shotProductionUI],
  [workbenchUI.key, workbenchUI],
]);

/** 缩略/封面晚到兜底:保鲜链补传一轮后文件才在(冷启动竞态)——404 后 2.5s
 * 换缓存戳重试至多 3 次,仍败=隐藏(占位文字在 img 之下自然透出)。 */
window.__myImgRetry = (img) => {
  const tries = (Number(img.dataset.tries) || 0) + 1;
  img.dataset.tries = String(tries);
  if (tries > 3) { img.style.display = "none"; return; }
  setTimeout(() => {
    img.src = img.src.split("&_=")[0] + "&_=" + Date.now();
  }, 2500);
};

const STYLES = `
.my-stage-body{pointer-events:none;box-sizing:border-box;width:100%;
  padding:12px 14px 14px;font:400 var(--my-fs-body)/1.65 -apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  color:var(--my-text);background:${CINEMA_TOKENS.glassBg};
  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
  border:1px solid ${CINEMA_TOKENS.glassBorder};border-radius:${CINEMA_TOKENS.glassRadius};
  box-shadow:${CINEMA_TOKENS.glassShadow},${CINEMA_TOKENS.glassHighlight};
  display:flex;flex-direction:column;gap:10px;overflow:hidden;position:relative;}
.my-stage-body *{box-sizing:border-box;margin:0;}
.ms-stage-topbar{position:absolute;top:0;left:0;right:0;height:2.5px;border-radius:12px 12px 0 0;}
.ms-stage-topbar--ready{background:linear-gradient(90deg,#34d399,#059669);box-shadow:0 0 8px rgba(52,211,153,.6);}
.ms-stage-topbar--running,.ms-stage-topbar--pending{background:linear-gradient(90deg,#fbbf24,#d97706);box-shadow:0 0 8px rgba(251,191,36,.6);}
.ms-stage-topbar--warning,.ms-stage-topbar--failed{background:linear-gradient(90deg,#f87171,#dc2626);box-shadow:0 0 8px rgba(248,113,113,.6);}
.ms-stage-topbar--empty,.ms-stage-topbar--idle{background:linear-gradient(90deg,#64748b,#475569);}
.ms-head{display:flex;flex-direction:column;gap:6px;padding:8px 10px 9px;
  background:var(--my-hover);border-radius:8px;border-bottom:1px solid var(--my-hover);}
.ms-statusrow{display:flex;align-items:center;gap:9px;font-size:var(--my-fs-body);font-weight:600;color:rgba(240,244,250,.94);}
@keyframes ms-dot-breathe{0%,100%{transform:scale(1);opacity:.85;filter:drop-shadow(0 0 4px currentColor);}50%{transform:scale(1.15);opacity:1;filter:drop-shadow(0 0 9px currentColor);}}
.ms-dot{width:7px;height:7px;border-radius:50%;flex:none;}
.ms-dot--live{animation:ms-dot-breathe 2.4s infinite ease-in-out;}
.ms-export{margin-left:auto;font-size:var(--my-fs-secondary);font-weight:600;color:#6ea8fe;
  border:1px solid rgba(110,168,254,.45);border-radius:999px;padding:1px 8px;}
.ms-desc{font-size:var(--my-fs-body);color:var(--my-text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ms-action-note{font-size:var(--my-fs-secondary);color:var(--my-text-2);white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis;}
.ms-action-note[data-state="failed"]{color:#e06c75;}
/* 第四期 P2:后期制作节点体的工作台开放态行(C23:未开放明示「本机暂未开放」) */
.ms-wb-state{font-size:var(--my-fs-secondary);color:var(--my-text-2);background:var(--my-hover);
  border-radius:6px;padding:3px 8px;text-align:center;}
.ms-metrics,.ms-skills{display:flex;flex-wrap:wrap;gap:5px;}
.ms-chip{font-size:var(--my-fs-secondary);color:rgba(178,188,204,.75);background:var(--my-hover);
  border-radius:999px;padding:1.5px 8px;white-space:nowrap;}
.ms-progress{display:flex;flex-direction:column;gap:3.5px;}
.ms-prog-row{display:flex;align-items:center;gap:8px;font-size:var(--my-fs-secondary);}
.ms-prog-label{color:var(--my-text-2);flex:none;}
.ms-prog-nums{color:rgba(240,244,250,.96);font-weight:700;flex:none;
  font-family:var(--font-mono,var(--font-mono,ui-monospace,Menlo,monospace));}
.ms-prog-mini{flex:1;height:3.5px;min-width:48px;border-radius:2px;background:var(--my-hover-2);overflow:hidden;}
.ms-prog-mini>i{display:block;height:100%;border-radius:2px;background:linear-gradient(90deg,#4f8fe0,#34d399);}
.ms-skill{pointer-events:auto;cursor:pointer;font-size:var(--my-fs-secondary);color:var(--my-accent-soft);background:rgba(110,168,254,.12);
  border:1px solid rgba(110,168,254,.28);border-radius:999px;padding:2px 9px;white-space:nowrap;
  transition:background 120ms ease;}
.ms-skill:hover{background:rgba(110,168,254,.24);}
.ms-skill.is-open{background:rgba(110,168,254,.32);}
.ms-skill-detail{margin-top:2px;padding:6px 9px;border-radius:6px;background:rgba(110,168,254,.08);
  border:1px solid rgba(110,168,254,.2);font-size:var(--my-fs-body);line-height:1.65;color:var(--my-text-2);
  max-height:96px;overflow-y:auto;}
.ms-skill-detail-head{font-weight:600;color:var(--my-accent-soft);margin-bottom:2px;}
.ms-body{pointer-events:none;display:flex;flex-direction:column;gap:8px;min-height:0;
  max-height:${SIZE.maxBodyH}px;overflow-y:auto;overflow-x:hidden;padding-right:4px;}
.ms-body.ms-scroll{pointer-events:auto;
  mask-image:linear-gradient(180deg,black calc(100% - 24px),transparent 100%);
  -webkit-mask-image:linear-gradient(180deg,black calc(100% - 24px),transparent 100%);}
.ms-body.ms-scroll::-webkit-scrollbar{width:3.5px;}
.ms-body.ms-scroll::-webkit-scrollbar-track{background:transparent;}
.ms-body.ms-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:999px;}
.ms-body.ms-scroll::-webkit-scrollbar-thumb:hover{background:rgba(110,168,254,.45);}
.ms-empty{display:flex;align-items:center;justify-content:center;min-height:56px;
  font-size:var(--my-fs-secondary);color:rgba(160,172,190,.62);background:rgba(255,255,255,.03);
  border:1px dashed var(--my-hover-2);border-radius:8px;padding:8px;text-align:center;}
.ms-lines{display:flex;flex-direction:column;font-size:var(--my-fs-body);line-height:1.78;
  color:rgba(226,232,242,.82);}
.ms-md{font-size:var(--my-fs-body);line-height:1.78;letter-spacing:.01em;color:rgba(224,230,240,.86);}
.ms-md h1{font-size:var(--my-fs-15);font-weight:800;letter-spacing:-0.01em;color:rgba(244,247,252,.97);margin:9px 0 6px;}
.ms-md h2{font-size:var(--my-fs-14);font-weight:700;letter-spacing:-0.005em;color:#a8c8f2;margin:9px 0 5px;}
.ms-md h3{font-size:var(--my-fs-body);font-weight:600;color:rgba(178,190,208,.95);margin:7px 0 3px;}
.ms-md h1:first-child,.ms-md h2:first-child{margin-top:1px;}
.ms-md p{margin:0 0 9px;}
.ms-md p:last-child{margin-bottom:0;}
.ms-md hr{border:none;border-top:1px solid var(--my-hover-2);margin:7px 0;}
.ms-md blockquote{margin:5px 0 9px;padding:4px 12px;border-left:2.5px solid rgba(110,168,254,.5);
  color:rgba(178,188,204,.9);background:rgba(110,168,254,.06);border-radius:0 5px 5px 0;}
.ms-md strong{color:#f5cd6d;font-weight:700;}
.ms-md em{color:var(--my-text-2);}
.ms-md code{font-family:var(--font-mono,ui-monospace,Menlo,monospace);font-size:var(--my-fs-body);
  background:rgba(255,255,255,.07);border-radius:4px;padding:0 4px;}
.ms-md ul,.ms-md ol{margin:2px 0 5px;padding-left:18px;}
.ms-md li{margin:1.5px 0;}
.ms-md table{border-collapse:collapse;margin:4px 0;font-size:var(--my-fs-secondary);}
.ms-md th,.ms-md td{border:1px solid var(--my-hover-2);padding:2px 7px;}
.ms-md th{background:var(--my-hover);font-weight:600;}
.ms-lines>div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 2px;}
.ms-lines>div:nth-child(even){background:var(--my-hover);}
/* 1201 第三期 T2(R6):磁贴按宽度自适应列数的横幅画幅(原固定六列 3/4 竖幅);
   图 contain 整幅显示(原 cover 裁左右)——横幅样本整幅可见不裁左右,竖幅样本
   contain 不裁切不溢出磁贴框 */
.ms-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:5px;}
.ms-tile{position:relative;aspect-ratio:16/9;border-radius:6px;overflow:hidden;
  background:var(--my-hover);border:1px solid var(--my-hover-2);}
.ms-tile img{width:100%;height:100%;object-fit:contain;display:block;}
/* 1201 第三期 T2(U-P6① 载体①):磁贴独立人审角标——左上角恒显(右上三色状态点
   语义不动);待审=琥珀、已审=青绿,整图视图下未审镜一眼可辨 */
.ms-tile .ms-tile-review{position:absolute;left:3px;top:3px;z-index:1;padding:0 5px;border-radius:999px;
  font-size:var(--my-fs-minor);font-weight:600;line-height:16px;pointer-events:none;
  background:rgba(10,16,28,.84);border:1px solid rgba(255,255,255,.14);}
.ms-tile .ms-tile-review[data-approved="false"]{color:#f5cd6d;border-color:rgba(245,205,109,.55);}
.ms-tile .ms-tile-review[data-approved="true"]{color:#4ec9a8;border-color:rgba(78,201,168,.5);}
.ms-tile .ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  font-size:var(--my-fs-minor);color:rgba(178,188,204,.75);}
.ms-tile .sd{position:absolute;right:3px;top:3px;width:6px;height:6px;border-radius:50%;
  box-shadow:0 0 4px rgba(0,0,0,.6);}
.ms-tile .tt{position:absolute;left:0;right:0;bottom:0;padding:2px 4px;font-size:var(--my-fs-minor);
  color:var(--my-text);background:linear-gradient(transparent,rgba(0,0,0,.72));
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ms-rows{display:flex;flex-direction:column;font-size:var(--my-fs-body);}
.ms-row{display:flex;align-items:baseline;gap:8px;padding:3px 6px;border-radius:5px;}
.ms-row:nth-child(even){background:rgba(255,255,255,.028);}
.ms-row .idx{color:var(--my-accent-soft);font-weight:600;flex:none;min-width:30px;font-family:var(--font-mono,var(--font-mono,ui-monospace,Menlo,monospace));}
.ms-row .main{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ms-row .main .scene{color:var(--my-text-2);margin-right:6px;}
/* 1201 第三期 T1(R5):分镜表紧凑行的画面首句字段解除单行省略——镜号/场景/
   首句完整可见、允许多行(U-P3①:节点尺寸上限与 syncSize 零改动,内容长走
   正文滚动);其它型的 .ms-row 行与 sub 行截断语义不变。「还有下文」标记走
   伪元素:首句元素 textContent 保持=源文首句(AC-T1-2 量法) */
.ms-row .main--wrap{white-space:normal;overflow:visible;overflow-wrap:anywhere;}
.ms-row .main--wrap.is-more .first::after{content:"…";color:var(--my-text-2);}
.ms-row .sub{display:block;font-size:var(--my-fs-secondary);color:rgba(160,172,190,.8);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;}
.ms-row .meta{flex:none;color:var(--my-text-2);font-size:var(--my-fs-secondary);font-family:var(--font-mono,var(--font-mono,ui-monospace,Menlo,monospace));}
/* 1115 详情下钻:pointer-events 门放行——.my-stage-body/.ms-body 恒 none,
   带 data-act 的行/贴/卡才可点(与 .ms-btn 同款;无 data-act 的行保持画布
   穿透,不偷节点拖拽/滚轮) */
.ms-row[data-act],.ms-tile[data-act],.ms-card[data-act]{pointer-events:auto;cursor:pointer;transition:background 120ms ease;}
.ms-row[data-act]:hover,.ms-card[data-act]:hover{background:rgba(110,168,254,.12);}
.ms-badges{display:flex;gap:4px;flex:none;align-items:center;}
.ms-badge{font-size:var(--my-fs-minor);border-radius:4px;padding:0 4.5px;line-height:16px;font-weight:600;}
.ms-badge--ok{color:#4ec9a8;background:rgba(78,201,168,.13);}
.ms-badge--wait{color:var(--my-text-2);background:var(--my-hover);}
.ms-badge--rev{color:#c9a6f7;background:rgba(201,166,247,.12);}
.ms-badge--run{color:#6ea8fe;background:rgba(110,168,254,.13);}
.ms-badge--fail{color:#e06c75;background:rgba(224,108,117,.13);}
.ms-prog{flex:none;width:64px;height:4px;border-radius:2px;background:var(--my-hover-2);overflow:hidden;align-self:center;}
.ms-prog>i{display:block;height:100%;border-radius:2px;background:linear-gradient(90deg,#4f8fe0,#6ea8fe);}
.ms-asset-sections{display:flex;flex-direction:column;gap:5px;}
.ms-asset-group b{display:block;font-size:var(--my-fs-secondary);font-weight:700;color:var(--my-accent-soft);margin-bottom:2px;}
.ms-asset-names{display:flex;flex-wrap:wrap;gap:4px;}
.ms-asset-name{font-size:var(--my-fs-secondary);color:rgba(226,232,242,.85);background:rgba(255,255,255,.055);
  border-radius:5px;padding:1.5px 7px;white-space:nowrap;}
.ms-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;}
.ms-card{display:flex;gap:7px;align-items:center;padding:5px 6px;border-radius:8px;
  background:rgba(255,255,255,.04);border:1px solid var(--my-hover-2);box-shadow:0 1px 3px rgba(0,0,0,.25);}
.ms-card img{width:38px;height:38px;border-radius:5px;object-fit:cover;flex:none;
  background:var(--my-hover);}
.ms-card .cv{width:38px;height:38px;border-radius:5px;flex:none;background:var(--my-hover);
  display:flex;align-items:center;justify-content:center;font-size:var(--my-fs-15);}
.ms-card .nm{font-size:var(--my-fs-secondary);line-height:1.35;color:rgba(226,232,242,.88);
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.ms-card .nm small{display:block;font-size:var(--my-fs-minor);color:rgba(160,172,190,.8);font-weight:400;}
.ms-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px;
  border-top:1px solid var(--my-hover);padding-top:8px;position:relative;}
.ms-more-menu{display:flex;flex-direction:column;gap:4px;flex:0 0 auto;
  margin:4px 0 0;padding:6px;border-radius:8px;background:rgba(10,16,28,.97);
  border:1px solid rgba(110,168,254,.4);}
.ms-btn{pointer-events:auto;cursor:pointer;font-weight:600;font-size:var(--my-fs-secondary);font-family:inherit;flex:0 0 auto;
  display:inline-flex;align-items:center;justify-content:center;
  padding:0 12px;height:26px;border-radius:7px;
  color:var(--my-accent-soft);background:rgba(110,168,254,.13);border:1px solid rgba(110,168,254,.4);
  transition:transform 80ms ease,background 120ms ease;}
.ms-btn:hover{background:rgba(110,168,254,.22);}
.ms-btn:active{transform:scale(.96);}
.ms-btn--paid{color:#e6b054;background:rgba(230,176,84,.12);border-color:rgba(230,176,84,.5);}
.ms-btn--paid:hover{background:rgba(230,176,84,.2);}
.ms-btn:disabled{opacity:.32;cursor:default;pointer-events:none;}
.ms-btn--flash{animation:ms-flash 1.2s ease;}
.ms-composer{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:8px;
  grid-column:1 / -1;
  background:rgba(230,176,84,.07);border:1px dashed rgba(230,176,84,.35);}
.ms-composer-title{font-size:var(--my-fs-secondary);font-weight:600;color:rgba(230,176,84,.92);letter-spacing:.03em;}
.ms-composer textarea{pointer-events:auto;width:100%;box-sizing:border-box;resize:none;font-weight:400;font-size:var(--my-fs-body);font-family:inherit;
  color:rgba(235,240,248,.9);background:rgba(0,0,0,.3);border:1px solid rgba(230,176,84,.3);
  border-radius:6px;padding:6px 8px;outline:none;}
.ms-composer textarea:focus{border-color:rgba(230,176,84,.55);}
.ms-composer-row{display:flex;gap:6px;}
.ms-live{display:flex;gap:4px;flex:none;align-items:center;}
/* 1210 挪右下(甲-2):右上叠着页签条、动作条右段与「任务队列」浮板,压住钮与卡;右下只有视图控制钮(1920×1050 下 y960–994),bottom:110px 时钮在 y908–940、离它 20px;卡在钮上方展开(卡底 150 比钮顶 142 高 8px);不提层级 */
#my-canvas-hints{position:fixed;right:14px;bottom:150px;z-index:60;width:275px;pointer-events:auto;
  background:linear-gradient(180deg,var(--my-card-bg) 0%,var(--my-pop-bg) 100%);
  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
  border:1px solid rgba(110,168,254,.35);border-radius:12px;
  padding:12px 14px;box-shadow:0 12px 32px -4px rgba(0,0,0,.65),0 4px 12px rgba(0,0,0,.4);
  font:400 var(--my-fs-secondary)/1.6 -apple-system,"PingFang SC","Hiragino Sans GB",sans-serif;color:rgba(226,232,242,.9);
  animation:ms-slide-up 0.25s cubic-bezier(0.16,1,0.3,1);}
#my-canvas-hints .ms-hints-head{display:flex;align-items:center;justify-content:space-between;
  font-size:var(--my-fs-12);font-weight:700;color:var(--my-accent-soft);margin-bottom:6px;}
#my-canvas-hints .ms-hints-x{pointer-events:auto;cursor:pointer;background:transparent;border:none;
  color:var(--my-text-2);font-size:var(--my-fs-15);line-height:1;padding:2px 4px;border-radius:5px;}
#my-canvas-hints .ms-hints-x:hover{color:#fff;background:rgba(255,255,255,.1);}
#my-canvas-hints .ms-hints-item{display:flex;gap:7px;padding:3.5px 0;}
#my-canvas-hints .ms-hints-item b{flex:none;color:#6ea8fe;min-width:48px;font-weight:600;}
#my-canvas-hints .ms-hints-item span{color:var(--my-text-2);}
#my-canvas-hints .ms-hints-md{max-height:300px;overflow-y:auto;}
#my-canvas-hints .ms-hints-md::-webkit-scrollbar{width:3.5px;}
#my-canvas-hints .ms-hints-md::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:999px;}
#my-canvas-hints .ms-hints-md ul{margin:2px 0 5px;padding-left:16px;}
#my-canvas-hints-fab{position:fixed;right:14px;bottom:110px;z-index:60;width:32px;height:32px;
  pointer-events:auto;cursor:pointer;border-radius:50%;border:1px solid rgba(110,168,254,.45);
  background:linear-gradient(135deg,var(--my-card-bg) 0%,var(--my-pop-bg) 100%);
  backdrop-filter:blur(10px);color:var(--my-accent-soft);font-weight:600;font-size:14px;font-family:inherit;
  box-shadow:0 4px 14px rgba(0,0,0,.5);transition:transform 80ms ease,box-shadow 150ms ease;}
#my-canvas-hints-fab:hover{transform:scale(1.08);box-shadow:0 0 12px rgba(110,168,254,.5);}
@keyframes ms-slide-up{from{opacity:0;transform:translateY(-8px);}to{opacity:1;transform:translateY(0);}}
@keyframes ms-flash{0%{box-shadow:0 0 0 0 rgba(110,168,254,.65);}100%{box-shadow:0 0 0 9px rgba(110,168,254,0);}}
`;

function ensureStyles() {
  if (document.getElementById("my-stage-dom-styles")) return;
  const style = document.createElement("style");
  style.id = "my-stage-dom-styles";
  style.textContent = STYLES;
  document.head.append(style);
}

// ── 载荷 → HTML(六分支:tiles/表行/队列/资产卡/轨道/正文行)────────────────
/** 正文分发:按载荷 key 选型模块(每型独立文件);未知型/模块异常回落纯文本行。 */
function bodyHTML(payload) {
  const mod = STAGE_UI_REGISTRY.get(payload.key);
  if (mod) {
    try {
      return mod.render(payload);
    } catch (error) {
      // 型模块异常=回落纯文本(单型故障不拖全画布)
    }
  }
  const rows = (payload.previewLines || []).map((line) => `<div>${esc(line)}</div>`).join("");
  return `<div class="ms-lines">${rows}</div>`;
}

// ── 设计系统(东方影视代币:层级/字阶/克制;色值单源=CINEMA_TOKENS.status)──
const STATUS_COLOR = Object.fromEntries(
  Object.entries(CINEMA_TOKENS.status).map(([key, tone]) => [key, tone.accent]),
);

// 文档型环节(09-13 用户裁定:每一型都要「查看完全」):七型注入查看按钮;
// 可编辑三型(script/scriptPlan/storyboardTable=编辑器状态机可写集合)加「编辑」。
// 阶段直达型(09-13/14 用户裁定):衍生资产/分镜表/分镜面板/单镜生产/后期制作
// =「详情」标签(1115 起五型本地开详情浮层,不再回 App 阶段页),不开弹窗——
// 分镜表弹窗重且慢,分镜内容本就归分镜面板。
// 真文档型(script/scriptPlan)的「全文」与可编辑三型的「编辑」:1201 第三期 T3 起
// 本地开文档浮层(stage-ui/doc.js,铺满画布),不再过桥回 App 弹窗。
// 按钮经桥动作回宿主,note=环节 key(宿主寻节点/路由)。
const DOC_VIEWER_KEYS = new Set([
  "script", "scriptPlan", "assets", "storyboardTable",
  "storyboard", "remotionProduction", "workbench",
]);
const DOC_EDITOR_KEYS = new Set(["script", "scriptPlan", "storyboardTable"]);
const DOC_VIEW_LABELS = {
  assets: "详情", storyboard: "详情", storyboardTable: "详情",
  remotionProduction: "详情", workbench: "详情",
};
/** 「分镜内容」子图真身(09-14 设计口=旧工作流每镜子图兼容口):现行零实体
 * 模板(0_分镜/分镜工作流.json 恒无 subgraph 节点)返回 undefined——1121
 * 实弹③修复:钮/右键按真身在场才摆,不再恒推死钮(点击静默空转)。
 * DOM 点击与 docButtons/右键菜单三口共用本查找器,目标恒一致。 */
function shotGridSubgraphRef() {
  const nodes = window.app?.canvas?.graph?._nodes || [];
  return nodes.find((n) => n.type !== "MyStage" && n.type !== "ManyingStage" && String(n.title || "").includes("分镜内容"))
    || nodes.find((n) => n.subgraph && String(n.title || "").includes("分镜内容"));
}
const docButtons = (key, payload) => {
  const buttons = [];
  // 分镜面板专属(09-14 用户裁定:按之前设计,分镜内容入口=节点按钮,主图
  // 不再摆独立子图节点)——本地动作,canvas.openSubgraph 原生进入;
  // 仅图内真有带子图的「分镜内容」节点(旧工作流兼容口)才摆钮
  if (key === "storyboard" && shotGridSubgraphRef()?.subgraph) buttons.push({ kind: "open-shot-grid", label: "分镜内容" });
  // 第四期 P2:后期制作节点常驻主操作「打开工作台」(本地动作:统一壳挂同源 iframe
  // 承载并入版工作台,不过桥)。新增入口,不替换在役入口——原「详情」保留。
  // 开放态=C23 平台开关(载荷 workbenchAvailable,或本机调试开关,workbench-loader 同源判):
  // 未开放=按钮不可点,说明与节点体同写「本机暂未开放」
  if (key === "workbench") {
    const availability = workbenchAvailability(payload);
    buttons.push({
      kind: "open-workbench",
      label: "打开工作台",
      disabled: !availability.available,
      title: availability.available ? "在画布内打开本章后期制作工作台" : WORKBENCH_UNAVAILABLE_TEXT,
    });
    // 第四期 P5a:「Remotion Studio」收进「更多」(C8/C19:不作默认不作必经,节点上留按钮)。
    // 点击=桥动作 workbench-open-studio(宿主 ensureSession→跨源 iframe),经既有 postAction
    // 通道;U2 裁定①=装机版按钮保留、可用性不在节点面拦(开发版外由宿主提示,不静默半开)。
    buttons.push({ kind: "workbench-open-studio", label: "Remotion Studio", more: true, title: "备选:用 Remotion Studio 剪辑本章;安装版暂不可用" });
    // 1210 第五期第二段(WP-4):「章节音频」收进「更多」,右键菜单同款入口(本地动作:开画布内铺满
    // 面板,导入、生成、绑定与对白闪避参数都在里面;不过桥、不写任何文件)
    buttons.push({ kind: "open-chapter-audio", label: "章节音频", more: true });
  }
  if (DOC_VIEWER_KEYS.has(key)) {
    buttons.push({ kind: "view-doc", label: DOC_VIEW_LABELS[key] || "全文", noteKey: key });
  }
  if (DOC_EDITOR_KEYS.has(key)) buttons.push({ kind: "edit-doc", label: "编辑", noteKey: key });
  return buttons;
};

function stageHTML(payload) {
  const statusKey = payload.status || "empty";
  const color = STATUS_COLOR[statusKey] || STATUS_COLOR.empty;
  const metrics = (payload.metrics || []).map((m) => `<span class="ms-chip">${esc(m)}</span>`).join("");
  const progressRows = (payload.progress || []).map((item) => {
    const total = typeof item.total === "number" && item.total > 0 ? item.total : null;
    const pct = total ? Math.round(Math.min(1, (item.done || 0) / total) * 100) : 0;
    return `<div class="ms-prog-row"><span class="ms-prog-label">${esc(item.label)}</span>
      <span class="ms-prog-nums">${Number(item.done) || 0}${total ? "/" + total : ""}</span>
      ${total != null ? `<span class="ms-prog-mini"><i style="width:${pct}%"></i></span>` : ""}</div>`;
  }).join("");
  const skillPills = (payload.skills || []).map((name, i) =>
    `<button class="ms-skill" data-skill="${i}" title="点击查看技能详情">${esc(name)}</button>`).join("");
  const skillDetails = (payload.skillDetails || []).map((detail, i) => `
    <div class="ms-skill-detail" data-skill="${i}" hidden>
      <div class="ms-skill-detail-head">${esc(detail.name)}${detail.source ? " · " + esc(detail.source) : ""}</div>
      ${(detail.summary || []).map((line) => `<div>${esc(line)}</div>`).join("")}
    </div>`).join("");
  const surfaces = resolveStageSurfaces({ ...payload, own: docButtons(payload.key, payload) });
  const actions = surfaces.resident.map((action) => action.items ? `
    <button class="ms-btn" data-tier-group="${esc(action.group)}" data-label="${esc(action.label)}"
      ${action.disabled ? "disabled" : ""} title="${esc(action.title || action.label)}">${esc(action.label)} ▾</button>` : `
    <button class="ms-btn${action.paid ? " ms-btn--paid" : ""}" data-kind="${esc(action.kind)}"
      data-note="${esc(action.noteKey || "")}" data-label="${esc(action.label)}"
      ${action.disabled ? "disabled" : ""} title="${esc(action.title || action.label)}">${esc(action.label)}${action.paid ? " ⭐" : ""}</button>`).join("");
  const more = surfaces.more.length ? '<button class="ms-btn ms-more" data-more="1" title="更多">更多 ▾</button>' : "";
  return `
    <div class="ms-stage-topbar ms-stage-topbar--${esc(statusKey)}"></div>
    <div class="ms-head">
      <div class="ms-statusrow" style="color:${color}">
        <span class="ms-dot${statusKey === "pending" ? " ms-dot--live" : ""}" style="background:${color};color:${color}"></span>${esc(payload.statusText || "")}
        ${payload.finalExport ? '<span class="ms-export">已导出成片</span>' : ""}
      </div>
      ${payload.description ? `<div class="ms-desc" title="${esc(payload.description)}">${esc(payload.description)}</div>` : ""}
      ${progressRows ? `<div class="ms-progress">${progressRows}</div>` : ""}
      ${metrics ? `<div class="ms-metrics">${metrics}</div>` : ""}
      ${skillPills ? `<div class="ms-skills">${skillPills}</div>${skillDetails ? `<div class="ms-skill-details">${skillDetails}</div>` : ""}` : ""}
    </div>
    <div class="ms-body">
      ${bodyHTML(payload)}
    </div>
    ${actions || more ? `<div class="ms-actions">${actions}${more}</div>` : ""}`;
}

// ── 1128 二期 R4-反馈:动作反馈行(头区三态;design §9.2.4 第 3 条) ──────
// submitted(「已提交 HH:MM:SS」)→ done/failed(宿主 lastActions 终态回写)。
// 「进行中」不在本行——由既有 5 秒保鲜状态行的 running statusText 承担
// (§9.0 口径交代第 2 条,两行状态不打架)。终态不自动清除,由下一次同 kind
// 提交覆盖(与状态行保鲜语义互补)。

function actionNoteText(note) {
  if (!note || !note.state) return "";
  if (note.state === "submitted") {
    const at = new Date(Number(note.at) || Date.now());
    const hh = String(at.getHours()).padStart(2, "0");
    const mm = String(at.getMinutes()).padStart(2, "0");
    const ss = String(at.getSeconds()).padStart(2, "0");
    return `已提交 ${hh}:${mm}:${ss}`;
  }
  if (note.state === "done") return "宿主已执行";
  if (note.state === "failed") return `失败:${note.message || "未知原因"}`;
  return "";
}

/** 头区反馈行写入/清除(bridge-action 经 window.__myActionNoteRender 调) */
function ensureActionNoteRow(node) {
  const el = node?.__myDomBody?.el;
  const head = el?.querySelector?.(".ms-head");
  if (!head) return;
  let row = head.querySelector(".ms-action-note");
  const text = actionNoteText(node.__myActionNote);
  if (!text) {
    if (row) row.remove();
    return;
  }
  if (!row) {
    row = document.createElement("div");
    row.className = "ms-action-note";
    head.append(row);
  }
  row.dataset.state = String(node.__myActionNote.state || "");
  row.textContent = text;
}

// bridge-action(无 DOM 结构知识)→ 本件(头区行渲染)解耦钩;幂等挂 window
if (typeof window !== "undefined" && !window.__myActionNoteRender) {
  window.__myActionNoteRender = (node) => { try { ensureActionNoteRow(node); } catch (error) { /* 重渲失败无碍 */ } };
}

/** lastActions 终态归因:按 originEpisodeId===本图章 与 kind 匹配 submitted 节点
 * (at<=终条 at 才认——老终态不覆盖新提交);失败额外 toast。侧栏同 kind 直发
 * 的覆盖语义见 design §9.2.4(收件箱同 kind 去重=最新意图胜出,归因正确)。 */
function applyLastActions(data) {
  const acts = Array.isArray(data?.lastActions) ? data.lastActions : [];
  if (!acts.length) return;
  for (const node of (window.app?.canvas?.graph?._nodes || [])) {
    const note = node?.__myActionNote;
    if (!note || note.state !== "submitted") continue;
    const episode = node.properties?.myOriginEpisodeId || node.properties?.manyingOriginEpisodeId || "";
    let hit = null;
    for (const act of acts) {
      if (!act || act.kind !== note.kind || act.originEpisodeId !== episode) continue;
      if (!hit || (Number(act.at) || 0) > (Number(hit.at) || 0)) hit = act;
    }
    if (!hit || (Number(hit.at) || 0) < Number(note.at) || 0) continue;
    node.__myActionNote = {
      state: hit.ok ? "done" : "failed",
      kind: note.kind,
      at: Number(hit.at) || Date.now(),
      message: String(hit.message || ""),
    };
    ensureActionNoteRow(node);
    if (!hit.ok) myToast(`制作动作执行失败:${hit.message || note.kind}`, { kind: "error" });
  }
  // 1210 P3(甲-6):这一批回执派发给单镜详情层(动作行状态字接回执,见 stage-ui/detail.js)。
  // 用浏览器自定义事件,不与别处要加的快照派发共用接口名
  window.dispatchEvent(new CustomEvent("my:bridge-last-actions", { detail: acts }));
}

// ── 挂载/渲染/尺寸同步 ────────────────────────────────────────────────
/**
 * 自然高度离屏测量:框架按视口裁切隐藏视口外节点的 DOM widget(wrapper
 * display:none→offsetHeight 恒 0),在 widget 上量高=鸡生蛋。
 * 探针用「新容器+innerHTML」而非 cloneNode——clone 会继承 wrapper 拉伸态,
 * 读数两态漂移(实测 0/1080),fresh 容器读数=内容真高(实测定谳)。
 * 正文上限动态化:bodyCap=hardMax-固定开销-头区/动作实测——常理最大 760
 * 内恒装得下全部内容(动作行不被裁),头区再高也不破天花板。
 */
const STAGE_NODE_CHROME_FALLBACK = 168; // 节点高-widget 高(标题栏+边距),实测回落值
/** 1130 冒烟根修 A-c:量高输入阈值(字符)——正文超限不再建探针。探针量高
 * 的成本随正文规模超线性:assets 节点全量胶囊正文(34,230 个,innerHTML 约
 * 2MB)的一次强制同步布局实测 31-35s、占窗主线程 97.5%(run-3 §7.5.2/:433);
 * 正常环节正文远低于此,量法零变化。 */
const STAGE_MEASURE_HTML_LIMIT = 100000;

function measureNatural(node, el, { fitToNode = false } = {}) {
  // 1130 冒烟根修 A-c:超限正文早退——探针(整份 innerHTML 拷贝+首次强制布局)
  // 建都不建,直接按帽回退:滚动态照开(超限恒溢出)、正文按帽截断,节点高按
  // hardMax 帽估(与真量出超高后的 syncSize 结果同档);交互路径(refreshBodyScroll,
  // fitToNode)同经此早退,点技能胶囊/组稿器的 35s 同步卡死一并治。
  if ((el.innerHTML || "").length > STAGE_MEASURE_HTML_LIMIT) {
    const cap = fitToNode
      ? Math.max(80, (node.size?.[1] || SIZE.defaultSize) - STAGE_NODE_CHROME_FALLBACK - 26 - 20)
      : Math.max(160, SIZE.hardMax - STAGE_NODE_CHROME_FALLBACK - 26 - 20);
    const liveBody = el.querySelector(".ms-body");
    if (liveBody) {
      liveBody.style.maxHeight = `${cap}px`;
      liveBody.classList.add("ms-scroll");
    }
    return Math.max(80, cap + STAGE_NODE_CHROME_FALLBACK);
  }
  const probe = document.createElement("div");
  probe.className = "my-stage-body";
  probe.style.cssText = `position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none;width:${Math.min(SIZE.hardMax, Math.max(SIZE.minSize, node.size?.[0] || SIZE.defaultSize)) - 28}px;`;
  probe.innerHTML = el.innerHTML;
  const probeBody = probe.querySelector(".ms-body");
  document.body.append(probe);
  // 头区/动作高度从探针读(已布局):live el 在视口外时 wrapper display:none,
  // offsetHeight 恒 0,bodyCap 会算错——探针在 body 下恒有布局
  const probeHead = probe.querySelector(".ms-head");
  const probeActions = probe.querySelector(".ms-actions");
  const fixedChrome = STAGE_NODE_CHROME_FALLBACK
    + (probeHead ? probeHead.offsetHeight : 0)
    + (probeActions ? probeActions.offsetHeight : 0);
  // 1128 B1(M4):交互开合(技能胶囊/组稿器)走 fitToNode——正文上限改为
  // 「节点当前内高 − 头区 − 动作区 − 内边距」,使面板总高恒等于节点内高,
  // 外框不被改写(裁定 C3「算」:节点外框不变,展开内容进正文滚动区)。
  // 数据面(renderDomBody)仍走 hardMax 口径:内容多时允许节点长到上限。
  const cap = fitToNode
    ? Math.max(80, (node.size?.[1] || SIZE.defaultSize) - fixedChrome - 26 - 20)
    : Math.max(160, SIZE.hardMax - fixedChrome - 26 - 20);
  if (probeBody) probeBody.style.maxHeight = `${cap}px`;
  const height = probe.offsetHeight || 0;
  // 溢出开关:仅正文真溢出才开滚动交互(.ms-scroll=指针+渐隐 mask+滚动条),
  // 其余节点保持画布穿透(节点拖拽/滚轮缩放不被 DOM 吃掉)
  const overflow = Boolean(probeBody && probeBody.scrollHeight > cap + 1);
  probe.remove();
  const liveBody = el.querySelector(".ms-body");
  if (liveBody) {
    liveBody.style.maxHeight = `${cap}px`;
    liveBody.classList.toggle("ms-scroll", overflow);
  }
  return height;
}

/** 1128 B4 根治:引擎前端每帧以 (widget.width ?? node.width)−2×margin 计算内层
 * 面板宽(DomWidgets.vue updateWidgets)。「刷新后双击/开浮层选中」等偶发路径会把
 * 瞬态窄值(实测 208/348)写进 widget.width 并逐帧复用,面板即钉死在约 1/4 宽;
 * 置空即恢复的实锤见 r2-readings §4;写入者=引擎前端,不在本包。本包从不写部件宽,
 * 在部件创建时把 width 属性改为「只读回落」:getter 恒 undefined(引擎 ?? 即回退
 * node.width 真源),setter 吞掉一切外部写入——比「事后置空」多盖住双击等一切
 * 触发路,整类锁存从根失效;零改引擎本体。幂等(标记防重定义)。 */
function installWidgetWidthGuard(node) {
  const widget = node.__myDomBody?.widget;
  if (!widget || widget.__myWidthGuard) return;
  try {
    Object.defineProperty(widget, "width", {
      configurable: true,
      get() { return undefined; }, // 引擎 ?? 恒回退 node.width 真源
      set() { /* 吞掉引擎瞬态写入(双击/选中路径),宽度不再被锁死 */ },
    });
    widget.__myWidthGuard = true;
  } catch (error) { /* 引擎侧属性加固失败不挡渲染 */ }
}

function mountDomBody(node) {
  if (node.__myDomBody) return;
  ensureStyles();
  const el = document.createElement("div");
  el.className = "my-stage-body";
  el.setAttribute("data-my-ui", "1"); // 禁动画桥作用域根
  const state = { el, naturalH: 80 };
  const widget = node.addDOMWidget("my-stage-body", "my-stage", el, {
    hideOnZoom: false,
    getHeight: () => state.naturalH,
    // 布局地板只做防塌底限——恒小于 minSize 节点可容空间,尺寸单源归 syncSize
    // (naturalH 当地板会与 760 天花板互顶,前端布局把节点顶到 1228 实测在案)
    getMinHeight: () => 80,
  });
  Object.assign(state, { widget });
  node.__myDomBody = state;
  installWidgetWidthGuard(node); // 1128 B4 根治:部件宽只读回落,创建即加固
  // 实例级静音 monolith canvas 自绘(原型 my.stage.render 保留为兜底)
  node.onDrawBackground = function () {};
  wireActions(node, el);
  // 滚轮救回(09-13 用户裁定:正文可滚动):前端 GraphView 容器 onwheel 恒
  // preventDefault+缩放画布,正文滚轮冒泡到它=默认滚动被取消。滚动正文上
  // 拦断冒泡(不 preventDefault),默认滚动即恢复;非滚动区照常冒泡缩放画布
  el.addEventListener("wheel", (event) => {
    if (event.target.closest(".ms-body.ms-scroll")) event.stopPropagation();
  }, { passive: true });
}

/** 详情浮层上下文(1115 详情入 ComfyUI):来源章戳与面板载荷同一源
 * (postAction 的 origin 双参同口径);rowCount=旧行对齐兜底的行数基数。 */
function detailContext(node) {
  const payload = node?.properties?.myStage ?? node?.properties?.manyingStage ?? null;
  return {
    projectId: node?.properties?.myOriginProjectId || "",
    chapter: node?.properties?.myOriginEpisodeId || "",
    payload,
    rowCount: (payload?.tableRows || payload?.tiles || []).length,
  };
}

/** 打开并入版工作台(本地承载):点击时再核一次开放态——渲染之后开关被收回也不进。
 *  只载页面:不建会话、不写任何文件(AC13)。 */
function openWorkbenchFor(node) {
  const payload = node?.properties?.myStage ?? node?.properties?.manyingStage ?? null;
  if (!workbenchAvailability(payload).available) {
    myToast(`后期制作工作台${WORKBENCH_UNAVAILABLE_TEXT}`, { kind: "warning" });
    return false;
  }
  return openWorkbench({
    projectId: node?.properties?.myOriginProjectId,
    episodeId: node?.properties?.myOriginEpisodeId,
  });
}

/** 1201 第三期 T3(R7):文档型入口本地开浮层——mode=view(script/scriptPlan「全文」铺满
 *  文档视图)/edit(三型「编辑」铺满文本域,保存走桥动作回 App 存储,见 doc.js)。
 *  读回校验取数口=节点现载荷的 docText(宿主 5s 保鲜链回注新载荷后即翻新)。 */
function openDocFor(node, kind, mode) {
  const payloadOf = () => node?.properties?.myStage ?? node?.properties?.manyingStage ?? null;
  const input = {
    kind,
    payload: payloadOf(),
    projectId: node?.properties?.myOriginProjectId || "",
    episodeId: node?.properties?.myOriginEpisodeId || "",
    readBack: () => payloadOf()?.docText,
  };
  return mode === "edit" ? openDocEditor(input) : openDocView(input);
}

/** 1201 第三期 R8(T4):「打开预看成片」本地动作——直开画布内预看成片浮层(统一壳铺满+
 *  原生 video,当前版/上一版切换)。旧路(postAction open-final-video → 宿主 toast/外部
 *  播放器,数据源 finalPath 从未赋值)不再从新载荷走;载荷 action kind open-final-video
 *  零改,DOM 钮与右键菜单同款(双入口一致)。 */
function openFinalVideoFor(node) {
  return openFinalVideo({
    projectId: node?.properties?.myOriginProjectId || "",
    episodeId: node?.properties?.myOriginEpisodeId || "",
  });
}

function wireActions(node, el) {
  const getItems = (kind, anchor) => {
    const payload = node.properties?.myStage ?? node.properties?.manyingStage ?? {};
    const surfaces = resolveStageSurfaces({ ...payload, own: docButtons(payload.key, payload) });
    if (kind === "tier") surfaces.resident = surfaces.resident.filter((action) => action.group === anchor.dataset.tierGroup);
    return popoverItemsOf(surfaces, kind);
  };
  const activate = (button) => {
    if (!button || button.disabled) return;
    button.__myOriginNode = node;
    if (button.dataset.more === "1" || button.dataset.tierGroup) {
      const kind = button.dataset.more === "1" ? "more" : "tier";
      openStagePopover({ anchor: button, kind, items: getItems(kind, button), onActivate: activate });
      return;
    }
    // 分镜内容(09-14):本地进入子图,不经桥——官方 canvas.openSubgraph
    const kind0 = button.dataset.kind || "";
    if (kind0 === "open-shot-grid") {
      const ref = shotGridSubgraphRef();
      if (ref && window.app.canvas?.openSubgraph) window.app.canvas.openSubgraph(ref.subgraph, ref);
      return;
    }
    // 第四期 P2:后期制作节点「打开工作台」=本地动作(统一壳挂同源 iframe;不过桥、不另开画布)
    if (kind0 === "open-workbench") {
      openWorkbenchFor(node);
      return;
    }
    // 1210 第五期第二段(WP-4):「章节音频」=本地动作(统一壳铺满面板;面板里的键各自过桥),不过桥
    if (kind0 === "open-chapter-audio") {
      openChapterAudioFor(node);
      return;
    }
    // 1115 详情入 ComfyUI:五型 view-doc(标签=「详情」)本地开浮层,
    // 不再 postAction 回 App 阶段页。
    if (kind0 === "view-doc") {
      const note = button.dataset.note || "";
      if (DOC_VIEW_LABELS[note]) {
        openDetail({ kind: button.dataset.note, ...detailContext(node) });
        return;
      }
      // 1201 第三期 T3:真文档型 script/scriptPlan「全文」也本地开铺满文档视图
      // (宿主 NodeDocViewer 弹窗不再是画布入口;其钩子保留作存量画布兜底)
      if (note === "script" || note === "scriptPlan") {
        openDocFor(node, note, "view");
        return;
      }
    }
    // 1201 第三期 T3:三型「编辑」本地开铺满文本域浮层(保存=暂存→桥动作→宿主保存管线)
    if (kind0 === "edit-doc") {
      const note = button.dataset.note || "";
      if (DOC_EDITOR_KEYS.has(note)) {
        openDocFor(node, note, "edit");
        return;
      }
    }
    // 1201 第三期 R8(T4):「打开预看成片」=本地动作(统一壳铺满原生 video;版本清单经
    // 桥动作 final-video-open 由宿主只读解析后推进暂存槽,页面有界等待取件),不过桥
    if (kind0 === "open-final-video") {
      void openFinalVideoFor(node);
      return;
    }
    const kind = button.dataset.kind || "";
    // B1 补充要求(09-12 功能差异补齐):付费动作先出组稿器(补充要求可空),
    // 执行才过桥——note 随动作入队,宿主经 userInstruction 语义喂付费生成。
    // 非付费动作照旧直发。
    if (button.classList.contains("ms-btn--paid") && !button.classList.contains("ms-btn--go")) {
      closeStagePopover();
      openComposer(el, kind, button.dataset.label || button.textContent.replace(" ⭐", "").trim());
      return;
    }
    if (button.classList.contains("ms-btn--cancel")) {
      closeComposer(el);
      return;
    }
    const note = button.dataset.note
      || (button.classList.contains("ms-btn--go")
        ? (el.querySelector(".ms-composer textarea")?.value || "")
        : "");
    if (button.classList.contains("ms-btn--go")) closeComposer(el);
    // originNode 缺省:postAction 内按 button→el→node 兜底查找(§9.2.4 DOM 面板按钮路径)
    postAction(kind, note, button, node.properties?.myOriginProjectId, node.properties?.myOriginEpisodeId);
  };
  el.__myStageMenu = { node, getItems, activate };
  el.addEventListener("click", (event) => {
    // 技能胶囊:点开/收起详情(09-13 用户裁定),1128 B1:只重排正文滚动区,外框不变
    const skill = event.target.closest(".ms-skill");
    if (skill) {
      const detail = el.querySelector(`.ms-skill-detail[data-skill="${skill.dataset.skill}"]`);
      if (detail) {
        detail.hidden = !detail.hidden;
        skill.classList.toggle("is-open", !detail.hidden);
        refreshBodyScroll(el);
      }
      return;
    }
    // 1115 详情下钻:分镜表行/分镜磁贴/资产卡点击开本地详情浮层
    const actEl = event.target.closest('[data-act="shot-detail"],[data-act="asset-detail"]');
    if (actEl) {
      openDetail({
        act: actEl.dataset.act,
        shotId: actEl.dataset.shotId || "",
        idx: actEl.dataset.idx || "",
        assetName: actEl.dataset.assetName || null,
        ...detailContext(node),
      });
      return;
    }
    activate(event.target.closest(".ms-btn"));
  });
}

// ── 第四期 P5a:「更多」与档位菜单使用 document.body 外挂层 ─────────────

function openComposer(el, kind, label) {
  closeComposer(el);
  const composer = document.createElement("div");
  composer.className = "ms-composer";
  composer.innerHTML = `
    <div class="ms-composer-title">「${esc(label)}」补充要求(可空,Enter 执行)</div>
    <textarea rows="2" placeholder="如:节奏更快、多加一个反派伏笔、台词更口语化…"></textarea>
    <div class="ms-composer-row">
      <button class="ms-btn ms-btn--paid ms-btn--go" data-kind="${esc(kind)}">⭐ 执行(付费云端)</button>
      <button class="ms-btn ms-btn--cancel">取消</button>
    </div>`;
  const actions = el.querySelector(".ms-actions");
  (actions || el).append(composer);
  const textarea = composer.querySelector("textarea");
  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      composer.querySelector(".ms-btn--go").click();
    }
    if (event.key === "Escape") closeComposer(el);
  });
  refreshBodyScroll(el);
  textarea.focus();
}

function closeComposer(el) {
  const composer = el.querySelector(".ms-composer");
  if (composer) {
    composer.remove();
    refreshBodyScroll(el);
  }
}

/**
 * 1128 B1(M4):由元素反查宿主节点,只重排正文滚动区——不写 naturalH、不调
 * syncSize,节点外框不被交互开合改写(读数 r2-readings §3:点技能胶囊曾使
 * node.size [760,760]→[760,642])。头区/动作区长多少,正文滚动区就缩多少。
 * 外框尺寸的唯一写入点仍是数据面 renderDomBody → syncSize。
 */
function refreshBodyScroll(el) {
  if (!document.body.contains(el)) return;
  for (const node of (window.app?.canvas?.graph?._nodes || [])) {
    if (node.__myDomBody && node.__myDomBody.el === el) {
      measureNatural(node, el, { fitToNode: true });
      return;
    }
  }
}

// ── B2.5 stage 属性热补丁(1013 Draft.v2 幽灵根修):宿主 5s 保鲜链 force 重注入
// 会被 open-workflow Q1a「已开+未保存修改→kept-modified 不重载」短路(用户裁定
// 保画布修改),画布开着时剧本/规划/分镜表落库→节点预览永停开屏快照,自动保存
// 再把陈旧图固化成 Draft 真源。宿主脚本在 opener 返回 kept-modified 时改调本
// 助手:按 stage key 属性级 patch+原位重渲染,不整图重载不碰用户布局;载荷
// JSON 等价即跳写(5s 轮询幂等)。──
window.__myStagePatch = (graph) => {
  const app = window.app;
  const nodes = app?.graph?._nodes;
  if (!Array.isArray(nodes) || !graph || !Array.isArray(graph.nodes)) return { ok: false, patched: 0 };
  const byKey = new Map();
  for (const live of nodes) {
    const key = live?.properties?.myStage?.key ?? live?.properties?.manyingStage?.key;
    if (key && !byKey.has(key)) byKey.set(key, live);
  }
  let patched = 0;
  for (const src of graph.nodes) {
    const payload = src?.properties?.myStage;
    const key = payload?.key;
    if (!key) continue;
    const live = byKey.get(key);
    if (!live) continue;
    // 1013 livefire9/10 根因修复:kept-modified 短路下原逻辑只刷 myStage 载荷
    // 不刷 myOrigin* 盖戳——节点卡显示新章内容而点击 postAction 仍带旧章戳,
    // 宿主消费腿按章匹配静默跳过(ch002 规划两试零 toast 零 run)。盖戳随最新
    // 注入图原位刷新(载荷未变也刷,零渲染成本),点击时读到的即当前章。
    const nextProjectId = src?.properties?.myOriginProjectId ?? payload.originProjectId;
    const nextEpisodeId = src?.properties?.myOriginEpisodeId ?? payload.originEpisodeId;
    if (typeof nextProjectId === "string" && nextProjectId.trim()
      && live.properties.myOriginProjectId !== nextProjectId) {
      live.properties.myOriginProjectId = nextProjectId;
    }
    if (typeof nextEpisodeId === "string" && nextEpisodeId.trim()
      && live.properties.myOriginEpisodeId !== nextEpisodeId) {
      live.properties.myOriginEpisodeId = nextEpisodeId;
    }
    const current = live.properties.myStage ?? live.properties.manyingStage;
    if (current && JSON.stringify(current) === JSON.stringify(payload)) continue;
    live.properties.myStage = payload;
    try { renderDomBody(live); patched += 1; } catch (error) { /* 单节点失败不阻断 */ }
  }
  return { ok: true, patched };
};

// ── B2 队列实时轮询(单例):桥 /comfy/bridge/storyboards 的 queue 快照 →
// 逐镜 [data-shot-idx] 行原位重填 .ms-live 徽章;画布不在场=空转(仅查询)。──
function installQueuePoller() {
  if (window.__myQueuePoller) return;
  window.__myQueuePoller = true;
  setInterval(() => {
    // 1128 二期 R4-反馈:守卫放松——queue 活位或 submitted 反馈行任一在场即
    // fetch(data-live="queue" 仅单镜生产节点有 shots 时渲染,空态/缺席时旧守卫
    // 恒不发 fetch,lastActions 终态永远读不到;两者皆无维持空转省流量)
    const queueLive = document.querySelector('.my-stage-body [data-live="queue"]');
    const notePending = document.querySelector('.ms-action-note[data-state="submitted"]');
    // 1210 P3(甲-6):第三项=单镜详情层有在途且未超时的桥动作(stage-ui/detail.js 在桥收下后挂的
    // 可查询口;详情模块没装或旧包=缺席,按假算——与前两项皆无时照旧空转)
    const detailPending = typeof window.__myDetailPending === "function" && window.__myDetailPending();
    // 1210 第五期第二段(WP-4):第四项=「章节音频」面板开着(stage-ui/chapter-audio.js 的面板根带
    // 在场标记;面板关了=缺席)
    const audioPanelLive = document.querySelector('[data-live="chapter-audio"]');
    // 1210 第五期第二段(WP-5):第五项=单镜详情开着且有音频区(stage-ui/detail.js 的音频区根带在场标记;
    // 详情模块没装或旧包=没有这个标记,按假算——与前四项皆无时照旧空转)
    const audioRowLive = document.querySelector('[data-live="shot-audio"]');
    if (!queueLive && !notePending && !detailPending && !audioPanelLive && !audioRowLive) return;
    // 1105 根治:走 bridgeFetch(令牌陈旧自愈);旧 bridgeToken 引用随之退役
    bridgeFetch(`${BRIDGE_URL}/comfy/bridge/storyboards`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return;
        applyLastActions(data); // 动作终态归因(不依赖 queue 字段在场)
        if (!Array.isArray(data.queue)) return;
        for (const item of data.queue) {
          const row = document.querySelector(`.my-stage-body [data-shot-idx="${Number(item.index) || 0}"]`);
          if (!row) continue;
          const live = row.querySelector(".ms-live");
          if (live) live.innerHTML = liveBadgesHTML(item.status, item.progress);
        }
        // 1210 第五期第二段(WP-4):整份快照交给「章节音频」面板(没开着它自己直接返回;面板模块
        // 没装或旧包=这个名字缺席,按假算——派发带缺席守卫,不拖累上面的回执与队列徽章)
        if (typeof chapterAudioOnSnapshot === "function") chapterAudioOnSnapshot(data);
        // 1210 第五期第二段(WP-5):整份快照交给单镜详情的音频区(没开着它自己直接返回;带缺席守卫,
        // 详情模块没装或旧包=这个名字缺席,按假算——不拖累上面的回执与队列徽章)
        if (typeof detailOnBridgeSnapshot === "function") detailOnBridgeSnapshot(data);
      })
      .catch(() => undefined);
  }, 2000);
}

// ── B3 画布速查卡(1115 写死文案退役):内容真源=分镜工作流模板内 9999 号
// MarkdownNote 的 md(模板即真源,App 克隆注入照旧);本文件只做渲染器——
// renderMarkdown 成型,图内缺 9999=优雅退化不浮卡。外挂 DOM,零改本体。
// 保留:可关闭+localStorage 记忆+右下角「?」唤回。──
const HINTS_NODE_ID = 9999;
const HINTS_KEY = "my.canvasHints.dismissed";
let hintsDismissed = false;

/** 图内 9999 MarkdownNote 的 md 直读(widgets_values 原值,widget 未
 * materialize 也可读);缺/坏=null。禁在 setup() 读节点——setup 时
 * graph._nodes 恒空(1115 评审16问),内容装载走图装载事件(onConfigure)。 */
function hintsMarkdown() {
  for (const node of (window.app?.canvas?.graph?._nodes || [])) {
    if (Number(node?.id) !== HINTS_NODE_ID) continue;
    if (String(node?.type || "") !== "MarkdownNote") return null;
    const values = node.widgets_values;
    const md = Array.isArray(values)
      ? (values.find((v) => typeof v === "string" && v.trim()) || "")
      : (typeof values === "string" ? values : "");
    return String(md).trim() ? String(md) : null;
  }
  return null;
}

/** 建卡(md=图内真源;explicit=FAB 唤回,缺 9999 时给退化反馈非死按钮) */
function buildHintsCard(md, explicit = false) {
  if (document.getElementById("my-canvas-hints")) return true;
  const body = md
    ? `<div class="ms-hints-md ms-md">${renderMarkdown(md)}</div>`
    : (explicit
      ? `<div class="ms-hints-item"><span>这个画布没有带速查说明</span></div>`
      : "");
  if (!body) return false; // 非唤回且缺 9999=优雅退化不浮卡
  const card = document.createElement("div");
  card.id = "my-canvas-hints";
  card.innerHTML = `
      <div class="ms-hints-head"><span>分镜画布速查</span><button class="ms-hints-x" title="关闭(? 钮可唤回)">×</button></div>
      ${body}`;
  document.body.append(card);
  card.querySelector(".ms-hints-x").onclick = () => {
    card.remove();
    hintsDismissed = true;
    try { localStorage.setItem(HINTS_KEY, "1"); } catch (error) { /* 无碍 */ }
  };
  return true;
}

/** 图装载/9999 就位后只刷新已经打开的速查卡。 */
function refreshCanvasHints() {
  const open = document.getElementById("my-canvas-hints");
  if (open) {
    open.remove();
    buildHintsCard(hintsMarkdown());
    return;
  }
}

function installCanvasHints() {
  if (document.getElementById("my-canvas-hints-fab")) return;
  try { hintsDismissed = localStorage.getItem(HINTS_KEY) === "1"; } catch (error) { /* 无碍 */ }
  const fab = document.createElement("button");
  fab.id = "my-canvas-hints-fab";
  fab.title = "画布速查卡";
  fab.textContent = "?";
  fab.onclick = () => {
    const existing = document.getElementById("my-canvas-hints");
    if (existing) existing.remove();
    else buildHintsCard(hintsMarkdown(), true);
  };
  document.body.append(fab);
  // 安装时只放置 FAB;速查卡由用户点击打开。
}

function renderDomBody(node) {
  const state = node.__myDomBody;
  if (!state) return;
  installWidgetWidthGuard(node); // 1128 B4 根治:幂等加固(部件如被引擎重建则补挂)
  // 旧键 manyingStage=存量工作流兼容双读
  const payload = node.properties?.myStage ?? node.properties?.manyingStage;
  if (!payload) {
    state.el.innerHTML = "";
    state.naturalH = 80;
    syncStagePopover(node);
    return;
  }
  state.el.innerHTML = stageHTML(payload);
  // 1130 冒烟根修 A-a:量高挪出 configure/装载同步栈——run-3 实测
  // onConfigure←LGraph.configure 同步链上 measureNatural 的强制布局卡主线程
  // 31s(§7.5.2),挪进 rAF 后图装载与其余节点不再被一次慢布局挡住。次序保住:
  // 量(naturalH 写)与 syncSize 读同一回调,天然量在前;syncSize 自身双 rAF
  // 照旧。必办点一:getHeight 逐帧同步消费 naturalH,首挂载(初值 80)到量完
  // 之间面板会塌到 80 地板闪 1-3 帧——调度前先按序列化尺寸垫高,热补丁重渲
  // naturalH 保留旧值不闪。必办点二:装载期节点创建钩子+图装载钩子+markdown
  // 重渲多次进此函数,待跑帧先取消再调度,不叠加后台量高。
  if (state.naturalH <= 80) {
    state.naturalH = Math.max(80, Math.min(SIZE.hardMax, node.size?.[1] || SIZE.defaultSize) - STAGE_NODE_CHROME_FALLBACK);
  }
  if (state.measureFrame) cancelAnimationFrame(state.measureFrame);
  state.measureFrame = requestAnimationFrame(() => {
    state.measureFrame = 0;
    state.naturalH = Math.max(80, measureNatural(node, state.el));
    syncSize(node);
  });
  ensureActionNoteRow(node); // 5 秒保鲜重渲后反馈行仍在(design §9.2.4)
  syncStagePopover(node);
}

function domPanelVisible(node) {
  const el = node.__myDomBody?.el;
  if (!el || !el.isConnected || node.flags?.collapsed) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** 尺寸单源:DOM 实测回投布局，强制近正方形比例(1:1~1:1.15)，严格限制常理最大尺寸(≤760px) */
function syncSize(node) {
  const state = node.__myDomBody;
  if (!state) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    try {
      const sz = node.computeSize();
      if (!sz) return;
      let w = Math.max(SIZE.minSize, Math.max(node.size[0] || SIZE.defaultSize, sz[0]));
      // 外部 chrome(标题栏+widget 边距)实测优先,量不到回落常量——
      // wrapper 高 = 节点高-chrome,naturalH+chrome 即内容恰好的节点高
      const wrapperH = state.el.parentElement?.offsetHeight || 0;
      const chrome = wrapperH > 0 && wrapperH < node.size[1] ? node.size[1] - wrapperH : STAGE_NODE_CHROME_FALLBACK;
      let h = Math.max(sz[1], state.naturalH ? state.naturalH + chrome : 240);

      // 正方形=宽基准+高帽(09-13 用户裁定:禁按钮下留白):宽恒 [540,760]
      // 方卡观感;高随内容收缩贴底(下限 180 仅防塌),高内容时拓宽趋方并
      // 封顶 ≤宽×1.15 与 hardMax——短内容不再被拉高填空白
      if (h > w && w < SIZE.maxSize) {
        w = Math.min(SIZE.maxSize, Math.max(w, h));
      }
      const targetW = Math.min(SIZE.hardMax, Math.max(SIZE.minSize, w));
      const targetH = Math.max(180, Math.min(SIZE.hardMax, Math.min(h, targetW * 1.15)));

      if (Math.abs(targetW - node.size[0]) > 1 || Math.abs(targetH - node.size[1]) > 1) {
        node.size[0] = targetW;
        node.size[1] = targetH;
      }
      if (node.setDirtyCanvas) node.setDirtyCanvas(true, true);
      if (node.graph?.change) node.graph.change();
    } catch (error) { /* 布局面失败不致命:下一轮 onConfigure 重来 */ }
  }));
}

app.registerExtension({
  name: "my.stage.dom",
  async setup() {
    // markdown-it 就位→重渲染全部环节正文(首帧纯文本回落→成型替换)
    onMarkdownReady(() => {
      for (const node of (window.app?.canvas?.graph?._nodes || [])) {
        if (node.__myDomBody) {
          try { renderDomBody(node); } catch (error) { /* 各自兜底 */ }
        }
      }
    });
    // B2 队列轮询 + B3 速查卡:页面级单例,扩展 setup 一次即装
    try { installQueuePoller(); } catch (error) { /* 无碍 */ }
    try { installCanvasHints(); } catch (error) { /* 无碍 */ }
  },
  async beforeRegisterNodeDef(nodeType, nodeData) {
    // 1115 速查真源装载钩子:9999 MarkdownNote 的图装载事件(onConfigure
    // 类,禁 setup——setup 时 graph._nodes 空)。theme.js onConfigure 包
    // 装同款:原型链保留,9999 就位/换图重载即按新 md 浮卡
    if (nodeData?.name === "MarkdownNote") {
      const onNoteConfigure = nodeType.prototype.onConfigure;
      nodeType.prototype.onConfigure = function (...args) {
        const result = onNoteConfigure?.apply(this, args);
        try { if (Number(this.id) === HINTS_NODE_ID) refreshCanvasHints(); } catch (error) { /* 无碍 */ }
        return result;
      };
      return;
    }
    // 旧名 ManyingStage=存量工作流兼容
    if (nodeData?.name !== "MyStage" && nodeData?.name !== "ManyingStage") return;
    // 09-15 右键继承:环节动作族挂进 litegraph 原生节点菜单(与 DOM 面板
    // 按钮同一 postAction 通道,宿主消费端零改动);原生项(Pin/Collapse/
    // Bypass/Colors…)原样保留——只追加,不替换。
    const getExtraMenuOptions = nodeType.prototype.getExtraMenuOptions;
    nodeType.prototype.getExtraMenuOptions = function (canvas, options) {
      const stageProps = this.properties || {};
      const originProjectId = stageProps.myOriginProjectId;
      const originEpisodeId = stageProps.myOriginEpisodeId;
      const payload = stageProps.myStage ?? stageProps.manyingStage;
      if (payload && typeof payload.key === "string") {
        const act = (content, kind, note) => options.push({
          content: `漫影 · ${content}`,
          callback: () => { postAction(kind, note || payload.key, null, originProjectId, originEpisodeId, this); },
        });
        // 与 DOM 面板按钮同源(docButtons 单源):桥类动作走 postAction;
        // 本地动作(open-shot-grid=进分镜子图/1115 五型 view-doc=详情浮层)
        // 在菜单内本地执行同款——双入口一致
        for (const action of docButtons(payload.key, payload)) {
          if (runningSignalOf(payload) === false && (action.stop || action.kind.endsWith("-stop"))) continue;
          if (action.kind === "open-shot-grid") {
            options.push({
              content: `漫影 · ${action.label}`,
              callback: () => {
                try {
                  // 1121 修复:与 DOM 路径同参 openSubgraph(子图, 节点)——
                  // 旧实现传节点本体,即使图内真有分镜子图也进不去
                  const ref = shotGridSubgraphRef();
                  if (ref && window.app.canvas?.openSubgraph) window.app.canvas.openSubgraph(ref.subgraph, ref);
                } catch (error) { /* 子图缺席静默 */ }
              },
            });
            continue;
          }
          if (action.kind === "view-doc" && (DOC_VIEW_LABELS[action.noteKey]
            || action.noteKey === "script" || action.noteKey === "scriptPlan")) {
            options.push({
              content: `漫影 · ${action.label}`,
              callback: () => { try {
                if (DOC_VIEW_LABELS[action.noteKey]) openDetail({ kind: action.noteKey, ...detailContext(this) });
                else openDocFor(this, action.noteKey, "view"); // 1201 第三期 T3:全文本地铺满
              } catch (error) { /* 浮层失败静默 */ } },
            });
            continue;
          }
          // 1201 第三期 T3:三型「编辑」菜单项本地开编辑浮层(与 DOM 面板同款,双入口一致)
          if (action.kind === "edit-doc" && DOC_EDITOR_KEYS.has(action.noteKey)) {
            options.push({
              content: `漫影 · ${action.label}`,
              callback: () => { try { openDocFor(this, action.noteKey, "edit"); } catch (error) { /* 浮层失败静默 */ } },
            });
            continue;
          }
          // 第四期 P2:「打开工作台」与 DOM 面板同款本地动作(双入口一致);未开放=灰显不触发
          if (action.kind === "open-workbench") {
            options.push({
              content: `漫影 · ${action.label}`,
              disabled: Boolean(action.disabled),
              callback: () => { if (!action.disabled) openWorkbenchFor(this); },
            });
            continue;
          }
          // 1210 第五期第二段(WP-4):「章节音频」与 DOM 面板同款本地动作(双入口一致,不过桥)
          if (action.kind === "open-chapter-audio") {
            options.push({
              content: `漫影 · ${action.label}`,
              callback: () => { try { openChapterAudioFor(this); } catch (error) { /* 浮层失败静默 */ } },
            });
            continue;
          }
          // 第四期 P5a:「更多」与「Remotion Studio」双入口(菜单侧直发同款桥动作;
          // 更多本身无桥语义,不进菜单)
          if (action.kind === "workbench-open-studio") {
            options.push({
              content: "漫影 · Remotion Studio",
              disabled: !originProjectId || !originEpisodeId,
              callback: () => { if (originProjectId && originEpisodeId) postAction("workbench-open-studio", null, null, originProjectId, originEpisodeId, this); },
            });
            continue;
          }
          act(action.label, action.kind, action.noteKey);
        }
        // 载荷动作族全量收编(1121 修复:旧实现只收编 extract-assets,
        // generate-images/-force/-stop、H3 全家、章流水线、导演台导入等无
        // 菜单第二入口——与 DOM 面板按钮同一 actions 单源/同一 postAction
        // 通道,双入口一致;disabled 同面板语义;noteKey 过桥=宿主 note,
        // 如 h3-start 的档位。付费类组稿器为 DOM 面板专属,菜单直发同空
        // 补充要求语义)
        for (const action of payload.actions || []) {
          if (runningSignalOf(payload) === false && (action.stop || action.kind.endsWith("-stop"))) continue;
          // 1201 第三期 R8:「打开预看成片」菜单项本地直开(与 DOM 面板同款,双入口一致)
          if (action.kind === "open-final-video") {
            options.push({
              content: `漫影 · ${action.label}`,
              disabled: Boolean(action.disabled),
              callback: () => { if (!action.disabled) void openFinalVideoFor(this); },
            });
            continue;
          }
          if (action.paid) {
            options.push({
              content: `漫影 · ${action.label}`,
              disabled: Boolean(action.disabled),
              callback: async () => {
                if (action.disabled) return;
                if (domPanelVisible(this)) {
                  openComposer(this.__myDomBody.el, action.kind, action.label);
                  return;
                }
                const note = await myPrompt({
                  title: `「${action.label}」补充要求(可空)`,
                  message: "确认后执行，取消则不提交。",
                  defaultValue: "",
                });
                if (note === null || note === undefined) return;
                const kind = action.kind;
                postAction(kind, note || null, null, originProjectId, originEpisodeId, this);
              },
            });
            continue;
          }
          options.push({
            content: `漫影 · ${action.label}`,
            disabled: Boolean(action.disabled),
            callback: () => { if (!action.disabled) postAction(action.kind, action.noteKey || null, null, originProjectId, originEpisodeId, this); },
          });
        }
      }
      return getExtraMenuOptions?.apply(this, arguments);
    };

    const onNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = onNodeCreated?.apply(this, arguments);
      try {
        // 固定值输入框退役(stage_key/title/summary/status 全 host 独写,
        // DOM body 是唯一 UI):官方 hidden 位,绘制+布局双跳过,
        // widgets_values 序列化契约零影响
        for (const widget of this.widgets || []) widget.hidden = true;
      } catch (error) { /* 兜底=原生外观 */ }
      try { mountDomBody(this); renderDomBody(this); } catch (error) { /* 兜底=canvas 自绘 */ }
      return result;
    };
    const onConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const result = onConfigure?.apply(this, arguments);
      try {
        // 槽位代名词(09-13 用户裁定:upstream/MANYING_FLOW 裸英文退役):
        // 入槽=「上游环节」,出槽=「下游环节」;剧本是链头,入槽整个摘除
        // (生成器本就 inputs:[],前端会照节点定义补建,这里在其后移除;
        // 链头永无入线,零断链风险)
        const stageProps = this.properties || {};
        const isHead = (stageProps.myStage ?? stageProps.manyingStage)?.key === "script";
        this.inputs = (this.inputs || []).filter((input) => {
          if (input.name !== "upstream") return true;
          if (isHead) return false;
          input.label = "上游环节";
          return true;
        });
        for (const output of this.outputs || []) {
          if (output.name === "flow") output.label = "下游环节";
        }
      } catch (error) { /* 兜底=原生标签 */ }
      try { renderDomBody(this); } catch (error) { /* 同上 */ }
      return result;
    };
  },
});
