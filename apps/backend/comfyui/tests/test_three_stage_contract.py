"""道劫三段链工作流契约测试(11-05-daojie-h3-three-stage)。

被测对象 = 仓库真源 `2_视频/H3视频/1_漫影自研/单镜.json`
(1111 用户裁定换防主线:三采主力 RelayVSR→ReCaVSR;1112 用户裁定复名:自研件不用外来技术名,
挑战臂役暂名 三采-recavsr-单镜.json 复名回 三采-单镜;1119 用户裁定主线件改名
(旧名三采-单镜→现名单镜,全仓引用面同步);旧 RelayVSR 版主线退役件
三采-单镜-RelayVSR-1110.json(1112 吸收归档撤域后与主线同住 0_单镜视频);克隆血统=1110 主线终名(更早 pika-单镜视频-三段链),
fork pika-单镜视频-ref2v.json 出生)(GUI 格式)。

三段契约:
  ① 一阶段采样 = 现役 ref2v 主力线原样(ref2va int8 pruned + Pika turbo 8step HD @1.0
     + lcm + BasicScheduler(simple,8) + kitchen attention),出厂档 0.52MP 960×544(1110 A/B 实测 1280 无增益,用户定 960;二采 1440×832(32 网格吸附)渐进升格,三采 RelayVSR 1920×1080)
     (1105 用户裁定;家族其余件仍 0.2MP)。
  ② 二采放大·默认终档 = UP 主黎黎原上咩配方(BV1AsxD6JEJJ 参数深挖定谳,
     对拍档 .trellis/tasks/11-05-11-05-daojie-h3-three-stage/research/UP二采参数对拍.md):
     LTXVSeparate→MinimaxH3LatentUpscaler3D(3d_bf16,target 1472×832,cuda)
     →LTXVConcat(音轨 latent 直通)→FL2VA int8 pruned+taomate@0.7+SigmaShift[12,3]
     +kitchen+lcm+BasicScheduler simple/3步/dn0.2(TaoMate 二采必须 LCM,Euler→
     片尾字幕乱码红线);[3071] SaveVideo 锚移挂二采产物=默认终档(五段前缀+MyShot
     回写契约不变,组装器 buildShotRefWorkflowFromTemplate 兼容)。
  ③ 三采超分 = ReCaVSR 主线(scale2.667:1440×832→3840×2220=4K UHD 宽,1117 用户令三采默认 4K)。
     1113 手术重放(trellis 11-13-sancai-workflow-surgery-replay,自 875124ad 原版重放):
     TESSERA 38 节点整组出主线(零跨界,参数契约随独立件 7_测试/TESSERA-超分-1080p.json
     由 test_tessera_upscale_contract 把守);RelayVSR 旁路 [268][269]+监控死端 [264][265]
     删除(用户令「ReCaVSR 已稳不需要兜底」;RelayVSR 回退档=7_测试/三采-单镜-RelayVSR-1110.json
     留档);三 Note 合一为 [9999] README;布局五组横排(加载模型→输入→一阶段采样→
     二采放大→三采超分),深度阶梯严格右向。

锚点契约(与 ref2v 族同构,组装器 assertH3TemplateIntegrity 对齐):
    [3071] SaveVideo / [1] LoadImage(出厂 mode=4) / [21] PrimitiveStringMultiline
    / [20] PrimitiveFloat / [3061] MyShot / [9999] MarkdownNote 在位;
    [2001] MiniMaxH3ReferenceToVideo(r2v 族锚)。

零引擎依赖纯静态。布局口径:结构判据(零负区/est 零重叠/零左向/组框两两不交)
由 layout_check 把门(交叉/遮挡现值入任务档,不入 WORKFLOW_TARGETS 棘轮——
与单镜家族全部未入闸一致)。
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

WF_DIR = Path(__file__).resolve().parents[1] / "workflows" / "2_视频" / "H3视频" / "1_漫影自研"
WF = WF_DIR / "单镜.json"  # 1119 git mv 改名(旧名 三采-单镜 随役退役)

PIKA_SIGMAS = "1.0, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0.0"


def _load():
    assert WF.exists(), f"工作流真源缺失: {WF}"
    d = json.loads(WF.read_text(encoding="utf-8"))
    return d, {n["id"]: n for n in d["nodes"]}, {l[0]: l for l in d["links"]}


def test_anchors_assembler_contract():
    """组装器锚点齐全(assertH3TemplateIntegrity 对齐)+ [2001] r2v 族锚;
    1113 火力扩展锚:15-18 参考图(ref_image_5..8)/31 尾帧/41 参考视频,全 MUTED 出厂(1114 用户令统一称参考图)。"""
    _, nodes, _ = _load()
    for nid, ntype in ((3071, "SaveVideo"), (1, "LoadImage"), (21, "PrimitiveStringMultiline"),
                       (51, "PrimitiveFloat"), (3061, "MyShot"), (9999, "MarkdownNote")):
        assert nodes[nid]["type"] == ntype, f"[{nid}] 应为 {ntype}"
    assert nodes[1]["mode"] == 0, "[1] 必填主图出厂激活(1114 用户令:手动选图即跑零额外点击;忘选图=fail-fast报错优于静默空跑)"
    for nid in (11, 12, 13, 14, 15, 16, 17, 18, 31):
        assert nodes[nid]["type"] == "LoadImage" and nodes[nid]["mode"] == 4, f"[{nid}] 参考锚应 MUTED LoadImage"
    assert nodes[41]["type"] == "LoadVideo" and nodes[41]["mode"] == 4, "[41] 参考视频锚"
    assert nodes[42]["type"] == "GetVideoComponents" and nodes[42]["mode"] == 4, \
        "[42] 拆帧桥出厂旁路(346旁路时桥悬空必填=手动直跑校验红,1114 根修)"
    assert nodes[2001]["type"] == "MiniMaxH3ReferenceToVideo", "[2001] r2v 族锚"


def test_input_firepower_1113():
    """1113 火力满配(ref_image_0..8 九槽+尾帧+参考视频):
    引擎 AUTOGROW max=9 实证;三步同步连线;组装器 SANCAI_REF_IDS 八卡同构。"""
    d, nodes, links = _load()
    for dst in (2001, 3031):
        slots = {e["name"]: e for e in nodes[dst]["inputs"] if e["name"].startswith("ref_images.ref_image_")}
        assert len(slots) == 9, f"[{dst}] 图槽应 9(ref_image_0..8),现 {len(slots)}"
        assert all(e["link"] is not None for e in slots.values()), f"[{dst}] 有空槽"
        # 槽-源对位:0←9,1..4←11-14,5..8←15-18
        for n, src in [(0, 1), (1, 11), (2, 12), (3, 13), (4, 14), (5, 15), (6, 16), (7, 17), (8, 18)]:
            lid = slots[f"ref_images.ref_image_{n}"]["link"]
            assert links[lid][1] == src, f"[{dst}] 槽{n} 应←[{src}],实←[{links[lid][1]}]"
    lf = next(e for e in nodes[2002]["inputs"] if e["name"] == "last_frame")
    assert lf["link"] is not None and links[lf["link"]][1] == 31, "[2002].last_frame 应←[31] 尾帧锚"
    rv = next(e for e in nodes[2001]["inputs"] if e["name"] == "ref_videos.ref_video_0")
    assert rv["link"] is not None and links[rv["link"]][1] == 42, "[16].ref_video_0 应←[42]桥(GetVideoComponents)"
    assert nodes[42]["type"] == "GetVideoComponents" and links[nodes[42]["inputs"][0]["link"]][1] == 41, \
        "[42]桥应←[41]LoadVideo(VIDEO→IMAGE 帧桥)"


def test_stage1_mainline_recipe_unchanged():
    """一阶段配方逐值:LoRA/lcm/BasicScheduler(simple,8) 自动 σ/统一底模/注意力。
    1105 用户裁定:H3 底模统一 Cobijada(hybrid 一件双能,B 发 471.5s 快过官方 fl2va 491.0s)。"""
    _, nodes, _ = _load()
    assert nodes[1001]["widgets_values"][0] == "Cobijada_H3_Hybrid_Uncensored_pruned_hybrid_int8_convrot_pruned.safetensors"
    assert nodes[1011]["widgets_values"] == ["pika_h3_flex_ref2va_comfy_bf16.safetensors", 1]
    assert nodes[2022]["widgets_values"] == ["lcm"]
    # [2021] BasicScheduler(simple, 8, 1.0) 替代了旧 [147] ManualSigmas(1107 Turbo 8步)
    w250 = nodes[2021]["widgets_values"]
    assert w250[0] == "simple" and w250[1] == 8 and w250[2] == 1.0, "一采 σ 源=BasicScheduler(simple,8,dn1.0)"
    assert nodes[1042]["widgets_values"] == ["comfy kitchen attention"]
    assert nodes[54]["widgets_values"] == [42, "fixed"]


def test_stage1_factory_tier_052mp():
    """一采出厂档 0.52MP 960×544(1110 A/B 裁定,1280 无增益回退);帧数 124=17k+5 网格。"""
    _, nodes, _ = _load()
    assert nodes[53]["widgets_values"][1] == 0.5
    assert nodes[2001]["widgets_values"][1:3] == [960, 544]
    assert nodes[2002]["widgets_values"][1:3] == [960, 544], "I2V 一采分辨率同步"
    assert nodes[2001]["widgets_values"][4] == "max", "参考图恒 max(1110 用户令)"
    md9999 = nodes[9999]["widgets_values"][0]
    assert "4096" in md9999 and "图质越高视频越好" in md9999, "参考图定律入 Note101(1110:超分+磨皮 4096 再入链)"
    assert nodes[2001]["widgets_values"][3] == 124


def test_stage2_up_recipe():
    """二采=UP 配方逐值:upscaler 3d_bf16→1280×704 cuda / taomate@0.7 /
    fl2va int8 pruned / lcm 复用 / BasicScheduler simple/3/0.2 / SigmaShift[12,3]。"""
    _, nodes, _ = _load()
    assert nodes[3002]["type"] == "MinimaxH3LatentUpscaler3D"
    w = nodes[3002]["widgets_values"]
    assert w[0] == "minimax_h3_latent_upscaler_3d_bf16.safetensors"
    assert w[1:5] == ["target dimensions", 1440, 832, 32]
    assert w[5] is True and w[6] is True, "chunking/force_unload 开(Win 先例 fasth3-二采超分-2x)"
    assert w[7] == "cuda", "Win 产线引擎,device 必须 cuda(社区件出厂 mps 已勘正)"
    assert nodes[1021]["widgets_values"] == ["taomate_h3_3step.safetensors", 0.7]
    assert nodes[1033]["type"] == "BlockSparseAttention" and nodes[1033]["mode"] == 0, "1108 二采挂 sol-attn"
    # 1105 统一改造:单 UNETLoader(Cobijada)扇出双 LoRA 臂,换装段消失(taomate@Cobijada 候实弹)
    assert nodes[3041]["widgets_values"] == ["simple", 3, 0.2], "UP 定谳:simple/3步/denoise 0.2"
    assert nodes[3021]["widgets_values"] == [12, 3]
    assert nodes[3031]["type"] == "MiniMaxH3ReferenceToVideo"
    assert nodes[3031]["widgets_values"][1:3] == [1440, 832]
    assert nodes[3031]["widgets_values"][4] == "max", "二采参考图恒 max(1113 用户令「用Max」;与 [16] 同律)"
    assert nodes[3043]["type"] == "SamplerCustomAdvanced"


def test_stage2_length_wired_to_frame_formula_1123():
    """1123 #4/D2=A:3031.length 接 [52] ComfyMathExpression.INT(slot1)——二采帧数随时长,
    与 2001/2002/5012 同源(消恒 124 病:#3);widget 第 3 位保留 124 不删(转输入槽序纪律)。
    同批:API 模板 h3-single-shot-template.api.json 3031.length=["52",1](K4=无重放生成器,
    手改+vitest 段A 契约护+同步门 sancai 指纹对护);3002/3031 标题勘正 1440×832。"""
    d, nodes, links = _load()
    le = next(s for s in nodes[3031]["inputs"] if s["name"] == "length")
    assert le.get("link") is not None and "widget" in le, "3031.length 应为 widget 转输入态(带 widget 子名)"
    l = links[le["link"]]
    assert (l[1], l[2], l[3], l[4]) == (52, 1, 3031, 16), \
        f"3031.length 应←[52].INT(slot1),实 link {l}(2001/2002/5012 同源)"
    assert nodes[52]["type"] == "ComfyMathExpression"
    assert nodes[3031]["widgets_values"][3] == 124, "widgets_values length 位保留值不删(槽序纪律)"
    assert nodes[3002]["title"] == "Latent 放大→1440×832(App 按 ladder 覆写)"
    assert nodes[3031]["title"] == "二采条件(1440×832·App 按 ladder 覆写)"


def test_stage2_model_mainline_passes_through_chunkffn():
    """1106 E2 吸收件在位:[3011] MiniMaxChunkFeedForward 恒在 MODEL 主线
    [1021]taomate LoRA → [3011] → [3021]SigmaShift 上,出厂 chunks=1 = 源码恒等旁路
    (comfyui-kjnodes/nodes/minimax_nodes.py:69-71 原对象返回,零 clone 零 patch)。
    本例防的是"日后布局手术把 1021→3021 直接重焊"——test_links_bidirectional_consistency
    只验拓扑合法,不验此件存在,缺它则 E2 静默蒸发。"""
    d, nodes, links = _load()
    assert nodes[3011]["type"] == "MiniMaxChunkFeedForward"
    assert nodes[3011]["mode"] == 0, "旁路靠 chunks=1(恒等),不靠 mode 静默"
    assert nodes[3011]["widgets_values"][0] == 2, "chunks=2(1118 lowvram 役激活削峰)"
    assert nodes[3011]["widgets_values"][1] == 4096, "seq_threshold 留节点默认"
    assert [i["name"] for i in nodes[3011]["inputs"]] == ["model"], "只留 model 口,widget 走面板"
    up = links[nodes[3011]["inputs"][0]["link"]]
    down_ids = nodes[3011]["outputs"][0]["links"]
    assert len(down_ids) == 1, "[3011] 输出恒单挂"
    down = links[down_ids[0]]
    assert (up[1], up[3], up[5]) == (1033, 3011, "MODEL"), "上游=[1021]→[1033]sol-attn→[3011](1108 二采挂 sol-attn)"
    assert (down[1], down[3], down[5]) == (3011, 3021, "MODEL"), "下游=[3021] 且走 MODEL"
    fed = {l[3] for l in d["links"] if l[1] == 1021 and l[5] == "MODEL"}
    assert fed == {1033}, "[1021] 的 MODEL 唯一去向=[1033]sol-attn→[3011](1108 二采主线)"


def test_stage2_single_source_fanout_no_duplicate():
    """零真重复:[2022] lcm 与 [54] 噪声单源扇出供两段采样器;VAE/TE 同源扇出;
    底模单源:[1001] Cobijada 扇出 pika/taomate 双 LoRA 臂(1105 统一改造;
    1118 四采修脸臂 5006 复用同源——全图恒单 UNETLoader,禁双载显存爆)。"""
    d, nodes, links = _load()
    unets = [n for n in nodes.values() if n["type"] == "UNETLoader" and n["id"] < 9000]
    assert len(unets) == 1 and unets[0]["id"] == 1001, "默认路径底模恒单源(Cobijada 统一;i2v 臂为 LoRA 分支非独立底模;四采臂 5006 亦复用,禁第二个 UNETLoader)"
    fed = {l[3] for l in d["links"] if l[1] == 1001 and l[5] == "MODEL"}
    assert fed == {1011, 1021, 1012, 5006}, "Cobijada 扇出三 LoRA 臂+四采修脸臂 5006(1118);调度器[2021/3041]改吃 σshift 后模型(1110 σ接线定谳,见 test_sigma_feed_scheduler_gets_shifted_model)"
    samplers = []
    for l in d["links"]:
        if l[1] == 2022 and l[5] == "SAMPLER":
            samplers.append(l[3])
    assert sorted(samplers) == [2032, 3043], "KSamplerSelect(lcm) 应单源扇出至一采/二采"
    ksel = sorted(n["id"] for n in nodes.values() if n["type"] == "KSamplerSelect" and n["id"] < 9000)
    assert ksel == [2022, 5017], "主链(一采+二采)共享 [2022](零真重复);四采修脸臂独立 [5017] lcm(1118,5000 段分区)"
    # 默认路径(①+②,id<300)视频 VAE 单源;1113 手术后 ≥300 仅剩 ReCaVSR 三件,
    # ③组自足 VAELoader 已随 TESSERA 整组出主线(零残留)
    vae_video = [n for n in nodes.values() if n["id"] < 9000 and n["type"] == "VAELoader"
                 and "video_vae_int8" in json.dumps(n.get("widgets_values"))]
    assert len(vae_video) == 1
    vae_g3 = [n for n in nodes.values() if not (1000 <= n["id"] < 1100) and n["type"] == "VAELoader"]
    assert not vae_g3, "≥300 段不得再有 VAELoader(TESSERA 出主线后仅 ReCaVSR 4001/4002/4003)"


def test_anchor4_final_mounted_on_stage2():
    """[4] 锚移挂二采产物=默认终档;一采预览落 [2061];[4]→[3061] 回写线在。"""
    d, nodes, links = _load()
    in4 = nodes[3071]["inputs"][0]["link"]
    src = links[in4]
    assert src[1] == 3053 and src[2] == 0, "[4] 应吃二采 CreateVideo[3053] 输出"
    assert nodes[3053]["type"] == "CreateVideo"
    assert nodes[2061]["type"] == "SaveVideo"
    in204 = nodes[2061]["inputs"][0]["link"]
    assert links[in204][1] == 2051, "[2061] 一采预览应吃一采 CreateVideo[2051]"
    wb = [l for l in d["links"] if l[1] == 3071 and l[3] == 3061]
    assert wb, "[4]→[3061] MyShot 回写线应在"
    assert "p2-final" in nodes[3071]["widgets_values"][0]
    assert "p1-preview" in nodes[2061]["widgets_values"][0]


def test_stage2_latent_pipeline_wiring():
    """放大链接线:2032.denoised→3001 分离→3002 放大→3003 合并(音轨直通)→[3045] 二采重锁→3043
    (1130 音频参考:3003 出口 latent 无 noise_mask,二采对音频流重新加噪,段A 锁定音频到 p2 即失,
    故 3043 的 latent_image 改穿二采重锁 [3045] av_latent 口;[3045]←[3003] 入线由
    test_audio_ref_lock_arm_1130 承载)。"""
    d, nodes, links = _load()
    def src_of(nid, slot):
        lid = nodes[nid]["inputs"][slot]["link"]
        assert lid is not None, f"[{nid}] 输入槽 {slot} 未连线"
        l = links[lid]
        return l[1], l[2]
    assert src_of(3001, 0) == (2032, 1), "分离件应吃一采 denoised_output"
    assert src_of(3002, 0) == (3001, 0)
    assert src_of(3003, 0) == (3002, 0)
    assert src_of(3003, 1) == (3001, 1), "音轨 latent 必须直通不经放大"
    assert src_of(3043, 4) == (3045, 1), "[3043] 二采 latent_image 必须改穿 [3045] av_latent 口(1130 二采重锁)"
    assert nodes[3001]["type"] == "LTXVSeparateAVLatent"
    assert nodes[3003]["type"] == "LTXVConcatAVLatent"


def test_stage3_tessera_params_v4():
    """1113 手术:TESSERA 整组(38 节点)出主线零残留;参数契约随独立件
    7_测试/TESSERA-超分-1080p.json 由 test_tessera_upscale_contract 把守。"""
    _, nodes, _ = _load()
    tessera_nodes = [nid for nid, n in nodes.items() if "Tessera" in n["type"]]
    assert not tessera_nodes, f"主线不得残留 TESSERA 件(1113 用户令移 7_测试): {tessera_nodes}"
    assert not [nid for nid in nodes if 300 <= nid <= 337], "300-337 号段(旧 TESSERA 组)应整段清空"


def test_links_bidirectional_consistency():
    """连线双向一致:inputs[].link ↔ links[] ↔ outputs[].links。
    1113 反向门:outputs[].links/inputs[].link 里的 id 必须落在 links 表内——
    删节点清了链表却留登记(上午手术实留 8 处悬空)即红。"""
    d, nodes, _ = _load()
    for l in d["links"]:
        lid, s, ss, t, ts, _t = l
        assert s in nodes and t in nodes, f"link {lid} 端点悬空"
        assert nodes[t]["inputs"][ts]["link"] == lid, f"link {lid} 目标端未登记"
        assert lid in (nodes[s]["outputs"][ss].get("links") or []), f"link {lid} 源端未登记"
    link_ids = {l[0] for l in d["links"]}
    for nid, n in nodes.items():
        for o in n.get("outputs", []):
            for lid in (o.get("links") or []):
                assert lid in link_ids, f"[{nid}] 输出槽 {o.get('name')} 悬空登记 {lid}(删节点未清登记)"
        for i in n.get("inputs", []):
            assert i.get("link") is None or i["link"] in link_ids, \
                f"[{nid}] 输入槽 {i['name']} 悬空登记 {i.get('link')}"


def test_groups_three_bands_non_overlap():
    """1113 手术后=五组横排:加载模型→输入→一阶段采样→二阶段放大→三采超分;
    1118 增两只:四采修脸组(5000 段)+终档组(5100/4100 p-final),共七组;
    1119 双档:扩四采组框罩全 6 新件(V2.2 砍 SAM3 后;组数恒 7 不新增第 8 组,组标题更新双档口径;
    PRD 3.6 用户裁决=两档同组);两两不交,标题口径正确(TESSERA/RelayVSR 已出主线,标题不得再含);
    罩全门(1113 刻碑:负高度组框实弹事故——深度阶梯改版丢 g_max_y 更新行,五组高度全 -20,
    画布上组框退化成标题条、节点全部框外;检查器不查组覆盖须自算,此处入契约)。"""
    d, nodes, _ = _load()
    gs = d["groups"]
    assert len(gs) == 8, "八组=加载模型/输入/一阶段采样/二阶段放大/三采超分+四采修脸+终档+提示词扩写(1207)"
    assert any("三采超分" in g["title"] for g in gs), "三采超分组必须在册"
    assert any("ReCaVSR" in g["title"] for g in gs), "ReCaVSR 主线组必须在册"
    for g in gs:
        x, y, w, h = g["bounding"]
        assert w > 0 and h > 0, f"组[{g['title']}] 尺寸非正 bounding={g['bounding']}(负高度=标题条退化)"
    for nid, n in nodes.items():
        if n["type"] == "MarkdownNote":
            continue  # 1114:Note101=README 恒居组外(用户令),罩全门豁免
        nx, ny = n["pos"]
        covered = any(g["bounding"][0] <= nx and g["bounding"][1] <= ny
                      and nx < g["bounding"][0] + g["bounding"][2]
                      and ny < g["bounding"][1] + g["bounding"][3] for g in gs)
        assert covered, f"[{nid}] {n['type']} 不在任何组框内(组框罩全红线)"
    for i in range(len(gs)):
        for j in range(i + 1, len(gs)):
            a, b = gs[i]["bounding"], gs[j]["bounding"]
            ox = a[0] < b[0] + b[2] and b[0] < a[0] + a[2]
            oy = a[1] < b[1] + b[3] and b[1] < a[1] + a[3]
            assert not (ox and oy), f"组框重叠: {gs[i]['title']} × {gs[j]['title']}"
    titles = "".join(g["title"] for g in gs)
    for kw in ("加载模型", "输入", "一阶段采样", "二阶段放大", "三采超分", "四采修脸", "终档", "提示词扩写"):
        assert kw in titles, f"七组标题缺: {kw}"
    for gone in ("TESSERA", "RelayVSR"):
        assert gone not in titles, f"{gone} 已出主线,组标题不得残留"


def test_no_negative_zone_and_no_leftward():
    """结构判据:零负区(pos≥80)+ 恒向右(target.x > origin.x)。
    冻结豁免(1130 单镜参考音频役;宪法三防线:数量+端点双锁+论证在档):
    双锁出厂旁路承载的 6 条跨组音频线恒左向——[1063]/[3045] 按裁定落输入/加载
    模型组空位(手动直跑路可见可调),上游分属一采/二采采样列,旁路接线自右向左。
    放行替代方案(双锁右移进采样列)经评审轮 2 实测 spacing_far +2 顶棘轮
    (67→69;全员 80px 行距节拍无 160px 净档,枚举存 research/t3-canvas-surgery-1130.md
    评审轮 2 节),宿主裁定 B:回退+冻结豁免承载。多任何一条左向线即红。"""
    d, nodes, _ = _load()
    for nid, n in nodes.items():
        assert n["pos"][0] >= 80 and n["pos"][1] >= 80, f"[{nid}] 负区 pos={n['pos']}"
    # 端点双锁:link id → (源节点, 源槽, 目标节点, 目标槽)
    AUDIO_BYPASS_LEFTWARD = {
        774: (1071, 0, 1063, 0),   # [1071].MODEL → [1063].model(段A 锁模口)
        767: (2012, 0, 1063, 1),   # [2012] 臂选择 → [1063].av_latent(段A 锁潜口)
        608: (3044, 0, 3045, 0),   # [3044].MODEL → [3045].model(二采重锁模口)
        604: (3003, 0, 3045, 1),   # [3003].latent → [3045].av_latent(二采重锁潜口)
        889: (1004, 0, 1063, 2),   # [1004].VAE → [1063].audio_vae(音频 VAE)
        893: (1004, 0, 3045, 2),   # [1004].VAE → [3045].audio_vae(音频 VAE)
    }
    for l in d["links"]:
        sx = nodes[l[1]]["pos"][0]
        tx = nodes[l[3]]["pos"][0]
        if l[0] in AUDIO_BYPASS_LEFTWARD:
            src, ss, dst, ds = AUDIO_BYPASS_LEFTWARD[l[0]]
            assert (l[1], l[2], l[3], l[4]) == (src, ss, dst, ds), \
                f"冻结豁免线 {l[0]} 端点漂移:[{l[1]}].{l[2]}→[{l[3]}].{l[4]}(应 [{src}].{ss}→[{dst}].{ds})"
            continue
        assert tx > sx, f"link {l[0]} 左向线 [{l[1]}]→[{l[3]}]"
    # 数量锁:全图左向线恰=豁免集,多一条即红
    leftward = {l[0] for l in d["links"] if nodes[l[3]]["pos"][0] <= nodes[l[1]]["pos"][0]}
    assert leftward == set(AUDIO_BYPASS_LEFTWARD), \
        f"左向线冻结集漂移:现 {sorted(leftward)} 应恰 {sorted(AUDIO_BYPASS_LEFTWARD)}"


def test_absorbed_fl2v_firstframe_mode():
    """1105 吸收裁定:fl2v 首帧模式并入 G1——双臂+三 Seam 懒选择(ComfySwitchNode),
    单一布尔源 [1061] 扇出(默认 True=r2v 多参考;i2v 臂含 pika_fl2va LoRA)。"""
    d, nodes, links = _load()
    assert nodes[1061]["type"] == "PrimitiveBoolean" and nodes[1061]["widgets_values"] == [True]
    assert nodes[2002]["type"] == "MiniMaxH3ImageToVideo", "i2v 条件(吸收自 fl2v)"
    # 1112 回归闸:引擎 0.45.2 已无 audio_vae 入参(object_info 实证),陈旧线必炸 i2v 实弹
    assert all(i["name"] != "audio_vae" for i in nodes[2002]["inputs"]), \
        "[2002] 不得声明 audio_vae 槽(0.45.2 TypeError)"
    # 1112 回归闸③:MyShot shot_id 必须等于 [4] p2 前缀 parts[3](my_shot.py:71;S00 克隆残留实踩)
    _p2_prefix = next(n["widgets_values"][0] for n in d["nodes"] if n["id"] == 3071)
    assert nodes[3061]["widgets_values"][0] == _p2_prefix.split("/")[3], \
        "[3061] MyShot shot_id 与 p2 前缀失配,画布默认态二采必炸"
    assert nodes[1012]["widgets_values"] == ["pika_turbo_8step_fl2va.safetensors", 1]
    fans = sorted(l[3] for l in d["links"] if l[1] == 1061)
    assert fans == [1062, 2011, 2012, 6011, 6014, 6033], \
        "模式开关单源扇出六选择点(三处采样选择 + 1207 提示词扩写段的模板族/图2来源/图3闸)"
    for sid in (1062, 2011, 2012):
        ins = {i["name"]: i for i in nodes[sid]["inputs"]}
        assert nodes[sid]["type"] == "ComfySwitchNode"
        # 1112 F1 修正后真实槽语义:on_true=√(1061=true)→r2v 臂,on_false→i2v 臂
        # (母本原接线倒挂=on_true 接 i2v,1112 sancai_mother_fix_1112.py 已换;
        #  旧断言把 ins[1](实为 on_false 槽)读作 t_slot 系与倒挂共谋,随修复改写)
        assert links[ins["on_true"]["link"]][1] in (2001, 1042), "on_true=r2v 臂(√=r2v 真语义)"
        assert links[ins["on_false"]["link"]][1] in (1041, 2002, 1051), "on_false=i2v 臂"
        assert "audio_vae" not in ins or sid != 2002, "可达性哨(2002 无开关槽)"
    # 三 Seam 出口:底模→[1071]taeh3 预览器→[1063]段A 音频锁 model 口 / 条件→[2031].conditioning
    # / 潜空间→[2012]→[1063]av_latent 口→[2032].latent_image(1130 音频参考注入态改穿:
    # 原直连 2031.model←1071 / 2032.latent_image←2012 的上游语义由 [1063] 入线断言承载,
    # 见 test_audio_ref_lock_arm_1130;1108 用户令装 taeh3)
    assert nodes[1071]["type"] == "ModelPreviewOverrideKJ" and nodes[1071]["widgets_values"][5] == "taeh3.safetensors"
    assert links[nodes[1071]["inputs"][0]["link"]][1] == 1072, \
        "预览器应吃三 Seam 底模出口(81f8909f lowvram 插桩后经 1072 头分块收束点,随迁漏笔 1118 补)"
    assert links[nodes[2031]["inputs"][0]["link"]][1] == 1063, "[2031].model 改穿 [1063] model 口(1130 段A 锁)"
    assert links[nodes[2031]["inputs"][1]["link"]][1] == 2011
    assert links[nodes[2032]["inputs"][4]["link"]][1] == 1063, "[2032].latent_image 改穿 [1063] av_latent 口(1130 段A 锁)"
    # 首帧槽:[9]→[2002].first_frame(i2v 臂)+[9]→[16].ref_image_0(r2v 臂)双吃
    f9 = sorted(l[3] for l in d["links"] if l[1] == 1)
    assert f9 == [2001, 2002, 3031, 5012, 6022], \
        "[1] 应喂 r2v[2001]/i2v首帧[2002]/二采条件[3031]/四采条件[5012] 四处(1118)+ 提示词扩写主图[6022](1207)"


def test_prompt_extender_segment_1207():
    """提示词扩写段(12-07-h3-gemma4-pe-graft 阶段二,用户令「扩写提示词这个必须要加,单镜这个工作流,
    以及 api 等,都要加上」):6000 段 28 节点自成一组(1207 的 24 件 + 1209 空稿回退 4 件),把节点 21 的文字
    先交 Gemma4 PE 扩写成 H3 官方格式再送去出片;出片段零改动(原链仍由上面各测试把守)。
    三件真源由 h3_pe_segment_build.py 生成。
    出厂:扩写开(6031 True)、只看主图(形态开关 6008 False)、思考过程预览 Never。
    极性:本件 1061 真 = 参考图臂,所以模板族/图2来源/图3闸三个开关的真支都对着参考图侧
    (App 两件极性相反,由模板同步门 test_single_shot_prompt_extender_synced 把守)。
    空稿回退(1209):扩写器偶发写崩成空稿、引擎照报成功——6036 判扩写稿是否为空串,为真时 6035 改用
    节点 21 原文送进 6032 真支;6037 + 预览 6038 留痕(6038 显示 True = 用的是原提示词)。"""
    import hashlib
    import re

    d, nodes, links = _load()

    def src_of(nid, slot_name):
        s = next(e for e in nodes[nid]["inputs"] if e["name"] == slot_name)
        assert s.get("link") is not None, f"[{nid}].{slot_name} 未连线"
        return (links[s["link"]][1], links[s["link"]][2])

    def no_link(nid, slot_name):
        s = next(e for e in nodes[nid]["inputs"] if e["name"] == slot_name)
        assert s.get("link") is None, f"[{nid}].{slot_name} 应不接线(引擎按空图处理)"

    pe = {6002: "StringTrim", 6003: "ComfyMathExpression", 6004: "ComfyMathExpression",
          6005: "ComfyMathExpression", 6006: "StringFormat", 6007: "StringFormat", 6010: "StringFormat",
          6025: "StringFormat", 6026: "StringFormat", 6008: "PrimitiveBoolean", 6031: "PrimitiveBoolean",
          6009: "ComfySwitchNode", 6011: "ComfySwitchNode", 6012: "ComfySwitchNode", 6013: "ComfySwitchNode",
          6033: "ComfySwitchNode", 6014: "ComfySwitchNode", 6034: "ComfySwitchNode", 6032: "ComfySwitchNode",
          6035: "ComfySwitchNode", 6036: "StringCompare", 6037: "StringCompare", 6038: "PreviewAny",
          6021: "CLIPLoader", 6022: "TextGenerateV2", 6023: "PreviewAny", 6024: "PreviewAny",
          6041: "MarkdownNote"}
    assert {nid: n["type"] for nid, n in nodes.items() if 6000 <= nid <= 6099} == pe, "扩写段节点册漂移"
    assert not [nid for nid in nodes if 6042 <= nid <= 6999], "6000 段扩写段之后不得有别的新件占号"
    # 出厂开关与执行态
    assert nodes[6031]["widgets_values"] == [True] and nodes[6008]["widgets_values"] == [False]
    assert nodes[6024]["mode"] == 4 and all(nodes[nid]["mode"] == 0 for nid in pe if nid != 6024)
    # 提示词入口:三个条件节点都改吃「提示词选择」;假支=节点 21 原文字,真支=空稿回退(1209 起不再直连扩写节点)
    for target in (2002, 2001, 3031):
        assert src_of(target, "prompt") == (6032, 0), f"[{target}].prompt 应接提示词选择"
    assert src_of(6032, "switch")[0] == 6031 and src_of(6032, "on_false") == (21, 0)
    assert src_of(6032, "on_true") == (6035, 0), "[6032].on_true 应接空稿回退 6035"
    assert src_of(6023, "source") == (6032, 0) and src_of(6024, "source") == (6022, 1)
    # 空稿回退(1209):6036 拿扩写稿与空串比(区分大小写);6035 真=节点 21 原文(不经过 6002)、假=扩写稿;
    # 6037 拿最终提示词与原文比,结果经 6038「扩写状态(True=原提示词)」预览。StringCompare 只列已转插口的控件。
    # 版面尺寸不得小于真实前端的最小尺寸(1209 实测:小了,载入后节点被标题撑开压住右邻)——生成器的终态断言把门。
    # 标题过长会被截成「…」:六条缩短后的标题(6009、6012 与两件各自的 6011、6033)由生成器的
    # TITLES/POLAR_TITLES 定稿、--check 逐字节对账把门;这里只钉「扩写状态」6038 的标题。
    assert nodes[6036]["widgets_values"] == ["", "", "Equal", True] and nodes[6037]["widgets_values"] == ["", "", "Equal", True]
    assert [e["name"] for e in nodes[6036]["inputs"]] == ["string_a"], "[6036] 只把 string_a 转成插口(string_b 留作控件,空串)"
    assert [e["name"] for e in nodes[6037]["inputs"]] == ["string_a", "string_b"]
    assert all(nodes[nid]["outputs"][0]["name"] == "BOOLEAN" and nodes[nid]["outputs"][0]["type"] == "BOOLEAN"
               for nid in (6036, 6037)), "StringCompare 单出口 BOOLEAN"
    assert nodes[6036]["properties"] == {"Node name for S&R": "StringCompare", "cnr_id": "comfy-core"}
    assert nodes[6037]["properties"] == {"Node name for S&R": "StringCompare", "cnr_id": "comfy-core"}
    assert src_of(6036, "string_a") == (6022, 0), "[6036].string_a 应接扩写稿(6022 生成文本出口)"
    assert (src_of(6035, "switch"), src_of(6035, "on_true"), src_of(6035, "on_false")) == ((6036, 0), (21, 0), (6022, 0))
    assert (src_of(6037, "string_a"), src_of(6037, "string_b")) == ((6032, 0), (21, 0))
    assert src_of(6038, "source") == (6037, 0) and nodes[6038]["mode"] == 0, "[6038] 扩写状态预览开着(给 App 读痕迹)"
    assert "扩写状态" in nodes[6038]["title"]
    # 扩写节点:加载器 + 模板族 + 三张图;采样参数=官方工作流原值
    assert nodes[6021]["widgets_values"] == ["gemma4_12b_h3_pe_fp8_scaled.safetensors", "stable_diffusion", "default"]
    assert src_of(6022, "clip") == (6021, 0)
    assert (src_of(6022, "images.image1"), src_of(6022, "images.image2"), src_of(6022, "images.image3")) \
        == ((1, 0), (6013, 0), (6014, 0))
    wv = nodes[6022]["widgets_values"]
    assert wv[1:10] == [16384, "on", 1.0, 64, 0.95, 0.0, 1.0, 0.0, 42] and wv[10:13] == [True, False, "auto"], \
        "扩写节点采样参数=官方工作流原值"
    # 模板实参:宽高比/有效时长自节点 53/52 推,原文字去首尾空白
    for template in (6006, 6007, 6010):
        assert [src_of(template, f"values.{k}") for k in "abcd"] == [(6003, 1), (6004, 1), (6005, 0), (6002, 0)]
    assert src_of(6002, "string") == (21, 0)
    assert (src_of(6003, "values.a"), src_of(6003, "values.b")) == ((53, 0), (53, 1))
    assert (src_of(6004, "values.a"), src_of(6004, "values.b")) == ((53, 0), (53, 1))
    assert src_of(6005, "values.a") == (52, 1)
    # 模板族与图数两级闸:真假支对着本件的参考图侧(1061 真=参考图臂,与 2011 同向)
    assert src_of(2011, "on_true")[0] == 2001, "前提:本件 1061 真=参考图臂"
    assert (src_of(6011, "switch")[0], src_of(6011, "on_false")[0], src_of(6011, "on_true")[0]) == (1061, 6009, 6010)
    assert (src_of(6009, "switch")[0], src_of(6009, "on_false")[0], src_of(6009, "on_true")[0]) == (6008, 6006, 6007)
    assert (src_of(6012, "switch")[0], src_of(6012, "on_false")[0], src_of(6012, "on_true")[0]) == (6008, 6025, 6026)
    assert src_of(6010, "values.e") == (6012, 0)
    no_link(6006, "values.e")
    no_link(6007, "values.e")
    assert (src_of(6013, "switch")[0], src_of(6013, "on_true")) == (6008, (6033, 0))
    no_link(6013, "on_false")
    assert (src_of(6033, "switch")[0], src_of(6033, "on_false"), src_of(6033, "on_true")) == (1061, (31, 0), (11, 0))
    assert (src_of(6014, "switch")[0], src_of(6014, "on_true")) == (1061, (6034, 0))
    no_link(6014, "on_false")
    assert (src_of(6034, "switch")[0], src_of(6034, "on_true")) == (6008, (12, 0))
    no_link(6034, "on_false")
    # 模板文字按 SHA256 钉死:官方三段(首尾帧/参考图/三张引用块)+ 推导两段(首帧/单张引用块)
    pins = {6006: "38b2e17b5633ac0fe40e5fa9ef436060b88ec9452696ef5da259b1b55f781391",
            6007: "1f2cde55a12011f46cf12c890791f5db4d368f726e8201f2bd3fc2178ee32372",
            6010: "238709ab19a7c1ca4d4ef1ebd7bf16d04a5836b3e8c8ce08f1dd8d9a0577f8a7",
            6025: "5b254af8ba199b42284d4ef62ed5d0066e76232558922e42a5abf2ba31af04e8",
            6026: "abc4d71ce223d88480fb882e09f9a66e0f0a749f31e9f667d500dcf95fcc89b0"}
    for nid, pin in pins.items():
        text = nodes[nid]["widgets_values"][0]
        assert hashlib.sha256(text.encode("utf-8")).hexdigest() == pin, f"模板 {nid} 文字漂移"
    # 只多引用一个模型文件:全图不得出现别的 gemma 系权重(官方工作流的 bf16 底模、加速 LoRA 不引用)
    gemma = sorted({m.group(0) for n in nodes.values() for v in (n.get("widgets_values") or [])
                    if isinstance(v, str) for m in [re.search(r"gemma[\w.\-]*\.safetensors", v)] if m})
    assert gemma == ["gemma4_12b_h3_pe_fp8_scaled.safetensors"], f"扩写段引用的模型文件漂移: {gemma}"
    # 说明节点写明要知道的事:怎么开关、旁白会被写进提示词、尾帧/参考图出厂 Never、缺权重时的绕法、空稿自动回退
    note = nodes[6041]["widgets_values"][0]
    for kw in ("扩写开关", "旁白", "Never", "Mode → Always", "没有这份权重", "写崩成空稿", "「扩写状态」显示 True"):
        assert kw in note, f"说明节点缺要点: {kw}"


def test_single_shot_dir_inventory():
    """1_漫影自研 件册(1112 扁平化+历史档外迁裁定:零子夹):主线 单镜.json
    (1111 换防退役件 三采-单镜-RelayVSR-1110.json 已移 7_测试/ 留档;1118 df4162c8 又迁出
    三采-单镜-小脸修复.json=克隆模板件归 7_测试/;1119a 三采-单镜-修脸.json=融合修脸件役毕双臂对拍+4K 验活后归 7_测试/;
    1119b 主线 git mv 改名(三采-单镜→单镜)+修脸双档内置(远景=默认/高清,四采修脸组同组双档)。
    现册=一镜到底-分段+单镜+导演台 三件)。
    1112 用户令:1_漫影自研 下不设子文件夹;归档语义由文件名后缀承载。"""
    expected = [
        "一镜到底-分段.json",
        "单镜.json",
        "导演台.json",
    ]
    jsons = sorted(p.name for p in WF_DIR.glob("*.json"))
    assert jsons == expected, f"1_漫影自研 件册漂移,现有 {jsons}"
    subs = [d.name for d in WF_DIR.iterdir() if d.is_dir()]
    assert not subs, f"1_漫影自研 应零子夹(1112 扁平化裁定),现有 {subs}"

def test_sigma_feed_scheduler_gets_shifted_model():
    """1110 σ接线定谳:BasicScheduler.execute 源码=σ表从自身 MODEL 的
    model_sampling 推导(comfy_extras/nodes_custom_sampler.py);σshift 节点
    docstring 明言 video shift 驱动采样器 σ 表——故调度器必须吃 σshift 后的模型,
    吃裸底模=网格用默认 shift 与 DiT 预期脱钩(一采曾裸喂,Pika FL2VA 官方[6,3]
    档从未真正落到 σ 网格上)。"""
    _, _, links = _load()
    def model_src(to_node):
        srcs = [l[1] for l in links.values() if l[5] == "MODEL" and l[3] == to_node]
        assert len(srcs) == 1, f"[{to_node}] MODEL 应恰一条入线,现有 {srcs}"
        return srcs[0]
    assert model_src(2021) == 1051, "一采调度器[2021]必须吃[1051]σshift[6,3]后的模型"
    assert model_src(3041) == 3021, "二采调度器[3041]必须吃[3021]σshift[12,3]后的模型"


def test_facerefine_inline_arm_1118():
    """1118 四采修脸臂内置(11-17-facerefine-inline-bypass):19 节点默认旁路;1119 双档扩
    (11-19-dualmode-facerefine-rename)再 +6(远景/高清双档,V2.2 砍 SAM3 后)=画布 96(93+3 音频参考件
    1005/1063/3045,1130 物理预置)、API 91(66+19 臂+lowvram役#1072+clip_vision#800+6 双档;
    音频注入态=组装器动态面,API 母本零改动)。[1065] False 时
    50xx 臂被引擎惰性剪除,终档 4100=p3 直通;True 时走进修脸→终档一条线。结构契约:
    节点数 93/开关默认 False/恒单 UNETLoader(5006←1001 复用,PRD 单向门#2 显存修订)/
    5002 拆帧源=4002(三采 p3 4K 出片口,1119 回正=用户裁定「三采 4K 后修脸」;4002 仍喂
    5100.on_false=p3 直通)/
    5012 画布宽高=5011 追踪器出口联线(禁手填)/5100 极性 on_true←5113 出口(1119 等效改接,
    远景态经 5113 直通臂)·on_false=4002 p3 直通。双档结构契约见 test_facerefine_dual_mode_1119。
    prune 执行面不在静态测试面,由探针跑架双态实弹把门——1118 双态探针已落定(引擎 history
    pid 8afe0df4/146293f2+产物复测:旁路 p-final≡p3 MD5 逐字节一致、修脸远端 t=1s 帧 >12
    差分 24,467px),极性与接线一致,防 wf2api 反转坑。"""
    d, nodes, links = _load()
    arm = {25, 1065, 4100, 5002, 5006, 5011, 5012, 5013, 5014, 5015,
           5016, 5017, 5018, 5019, 5020, 5021, 5022, 5023, 5100}
    assert arm <= set(nodes), f"四采臂缺件: {arm - set(nodes)}"
    assert len(nodes) == 124, \
        "画布节点数=124(66+19 四采臂+lowvram役#1072+clip_vision#800+6 双档+3 音频参考件 1130+24 提示词扩写段 1207+4 空稿回退 1209)"
    assert nodes[1065]["type"] == "PrimitiveBoolean" and nodes[1065]["widgets_values"] == [False], \
        "[1065] 四采开关出厂必须 False(默认旁路,PRD 单向门#1)"
    assert nodes[25]["type"] == "PrimitiveStringMultiline" and \
        isinstance(nodes[25]["widgets_values"][0], str) and nodes[25]["widgets_values"][0].strip(), \
        "[25] 修脸身份提示词默认通用句非空"

    def src_of(nid, slot_name):
        s = next(e for e in nodes[nid]["inputs"] if e["name"] == slot_name)
        assert s.get("link") is not None, f"[{nid}].{slot_name} 未连线"
        return links[s["link"]]

    assert src_of(5002, "video")[1] == 4002, \
        "[5002] 拆帧必须内存态直吃 [4002](三采 p3 4K;1119 回正=用户裁定「三采 4K 后修脸」+融合役红旗(3053=开修脸丢三采超分);multiseg 3053 是 auto-context 墙专属,三采无此墙禁泛化)"
    assert src_of(5006, "model")[1] == 1001, "[5006] LoRA 必须复用 [1001] 单 loader"
    wl, hl = src_of(5012, "width"), src_of(5012, "height")
    assert (wl[1], nodes[5011]["outputs"][wl[2]]["name"]) == (5011, "canvas_w"), \
        "[5012].width 必须吃 [5011] canvas_w 出口联线(禁手填)"
    assert (hl[1], nodes[5011]["outputs"][hl[2]]["name"]) == (5011, "canvas_h"), \
        "[5012].height 必须吃 [5011] canvas_h 出口联线"
    assert src_of(5012, "length")[1] == 52 and src_of(5012, "ref_images.ref_image_0")[1] == 1 \
        and src_of(5012, "prompt")[1] == 25, "[5012] length←[52]/主图←[1]/提示词←[25]"
    assert src_of(5014, "audio")[1] == 5002, "[5014] 音轨锁吃 [5002]②音轨"
    assert nodes[5015]["widgets_values"][3:5] == [60.0, 200.0], "[5015] 逐帧 denoise 60/200(4K 源口径)"
    assert nodes[5018]["widgets_values"] == ["simple", 8, 0.45], "[5018] 修脸采样 simple/8步/0.45"
    assert nodes[5022]["widgets_values"][1:3] == [16, 24], "[5022] 贴回 mask_dilation=16/feather=24"
    sw = {i["name"]: links[i["link"]] for i in nodes[5100]["inputs"]}
    assert nodes[5100]["type"] == "ComfySwitchNode"
    assert sw["switch"][1] == 1065 and sw["on_true"][1] == 5113 and sw["on_false"][1] == 4002, \
        "[5100] 极性:switch←[1065]/on_true←[5113]出口(1119 等效改接,远景态经 5113 直通臂)·" \
        "on_false←[4002]p3 直通(1118 双态实测定谳:False=p-final≡p3 MD5 逐字节直通/True=修脸片;勿改防 wf2api 反转坑)"
    assert src_of(4100, "video")[1] == 5100, "[4100] 终档吃 [5100] 出口"
    assert nodes[4100]["widgets_values"][0] == "video/漫影/chapter-001/sb-chapter-001-001/p-final", \
        "[4100] 终档 prefix=p-final(纯增量口;3061/3071 锚零改动,PRD 单向门#3)"
    md9999_fr = nodes[9999]["widgets_values"][0]
    assert "## 四采修脸(内置·默认旁路·1118)" in md9999_fr, "README 9999「四采修脸」调用段必须在册"
    assert "bypass(1065=false)=直通" in md9999_fr and "repair(1065=true)=修脸" in md9999_fr, \
        "README 9999 极性口径=1118 双态实测定谳(bypass=直通/repair=修脸),外部参数 1065+25"


def test_facerefine_dual_mode_1119():
    """1119 修脸双技术档(11-19-dualmode-facerefine-rename,远景=默认/高清,出口复制案;
    **V2.1 简化定案**=PRD 零·五,探针 probe-1119 六发取证;**V2.2 末轮修正**=PRD 零·五·二,
    高清贴回空贴根因+SAM3 砍除):
    1065(四采总开关,出厂 False)× 5111(高清子开关,出厂 False=远景档)四态矩阵;
    投切全官方件(ComfySwitchNode+PrimitiveBoolean)零自定义投切,防缓存静默串档
    (PRD §1.7)。生成器=apps/build/scripts/sancai_inline_facerefine_build_1118.py(唯一真源,
    V2 的 5112 中链隔离块 midchain_latent_switch_wiring 已砍空留锚)。V2.1 砍除:中链 SLNM
    潜空间遮罩路被 AudioLock 源码级冲掉(ComfyUI-H3-NativeAudioLock/__init__.py:50-54
    lock_audio 无条件覆写 noise_mask,上游 SetLatentNoiseMask 带入的 mask 在 5014 恒被冲掉,
    恒无效)——砍 5105/5106/5107(MVEx+SLNM)与 5112(中链 LATENT Switch),MVEx 插件
    (GPL-3.0)退出依赖面;5013→5014 直连复原正典原链。V2.2 砍除:SAM3 支路(5101-5104)
    全砍——文检"face"在 5011 的 768 crop 画布零命中(comfy/ldm/sam3/tracker.py:1790-1791
    packed_masks=None)→SAM3_TrackToMask 静默全零 torch.zeros(comfy_extras/nodes_sam3.py:
    498-500)→H3FaceStitch masks 分支 mm_≡0 直通空贴(nodes.py:2342-2344);"person"=98.5%
    全画布人形非脸,提示词修法不可行;两轮素材零正增益(陶艺增益实归 VOSR2+face_only
    贴回)——**高清档=face_only 贴回+VOSR2**(hd2.mp4 锐度 f60 1.597×/f156 1.822×源反超
    远景档),sam3.1 权重与 CheckpointLoader 依赖退出,复活路径=initial_mask/bbox 引导
    SAM3_Detect 另役(PRD 记档)。静态面断言:节点 87→93/5111 默认 False/远景态数据流
    等效(5013→5014 直连+5021→5022 直连+5022 与 5024 masks 双悬空 face_only 保真+
    5024/5025 复制对 widgets 逐位同 5022/5023)/5113 极性/高清段 widgets 逐位承融合件
    1119b(5110 control=fixed)。实弹面(AC1/AC2)不在本测试。"""
    d, nodes, links = _load()
    hd = {5109, 5110, 5111, 5113, 5024, 5025}
    assert hd <= set(nodes), f"双档段缺件: {hd - set(nodes)}"
    assert len(nodes) == 124, "画布节点数=124(87+6 双档+3 音频参考件 1130+24 提示词扩写段 1207+4 空稿回退 1209,V2.2 砍 SAM3 后)"

    def src_of(nid, slot_name):
        s = next(e for e in nodes[nid]["inputs"] if e["name"] == slot_name)
        assert s.get("link") is not None, f"[{nid}].{slot_name} 未连线"
        return links[s["link"]]

    assert nodes[5111]["type"] == "PrimitiveBoolean" and nodes[5111]["widgets_values"] == [False], \
        "[5111] 高清子开关出厂必须 False(远景=默认修脸档,PRD 裁决 2)"
    # V2.1/V2.2 砍除面:SLNM 路(恒无效)+中链 Switch 随砍;SAM3 支路空贴全砍
    for cut in (5101, 5102, 5103, 5104, 5105, 5106, 5107, 5108, 5112):
        assert cut not in nodes, \
            f"[{cut}] V2.1/V2.2 砍除件不得回加(5105/5106/5107/5112=SLNM 路 AudioLock 冲掉;" \
            "5101-5104=SAM3 支路 768 crop 画布零命中空贴;5108=差分扩散 dn0.45 反噬;" \
            "探针定案 PRD 零·五/零·五·二)"
    assert not any(n["type"].startswith("MVEx") or n["type"] == "SetLatentNoiseMask"
                   for n in d["nodes"]), "MVEx/SLNM 类面必须全退(GPL-3.0 插件随役退出依赖面)"
    assert not any(n["type"].startswith("SAM3") for n in d["nodes"]), \
        "SAM3 类面必须全退(V2.2:文检 face 零命中→TrackToMask 全零→masks 分支空贴)"
    assert not any(n["type"] == "CheckpointLoaderSimple" for n in d["nodes"]), \
        "CheckpointLoader 依赖必须退出(V2.2;sam3.1 权重随 SAM3 支路退役)"
    assert src_of(5014, "av_latent")[1] == 5013, \
        "[5014].av_latent 必须直连 [5013](正典原链复原,V2.1 起 5014 输入零改写)"
    # 5113 出口 VIDEO Switch(唯一投切件)
    sw13 = {i["name"]: links[i["link"]] for i in nodes[5113]["inputs"]}
    assert nodes[5113]["type"] == "ComfySwitchNode"
    assert (sw13["switch"][1], sw13["on_false"][1], sw13["on_true"][1]) == (5111, 5023, 5025), \
        "[5113] 出口极性:switch←[5111]/on_false←[5023]远景/on_true←[5025]高清"
    assert src_of(5100, "on_true")[1] == 5113, \
        "[5100].on_true 必须吃 [5113] 出口(原 5023 直连线等效改接)"
    # 远景臂零语义改写(AC3:远景态=正典现状数据流等效)
    assert src_of(5022, "refined_crops")[1] == 5021, "[5022].refined_crops 直连 [5021](871 线零改写)"
    m22 = next(e for e in nodes[5022]["inputs"] if e["name"] == "masks")
    assert m22.get("link") is None and m22.get("shape") == 7, \
        "[5022].masks 恒悬空 shape7(face_only 脸框贴回=正典现状;验尸 V1:全 1 SolidMask≠悬空,禁 mask 投切)"
    # 高清复制对 widgets 逐位同 5022/5023
    assert nodes[5024]["widgets_values"] == nodes[5022]["widgets_values"], \
        "[5024] 高清贴回 widgets 必须逐位同 [5022](出口复制案)"
    assert nodes[5025]["widgets_values"] == nodes[5023]["widgets_values"], \
        "[5025] 高清合成 widgets 必须逐位同 [5023]"
    # 5024 三进口+masks 悬空(V2.2:SAM3 遮罩源砍除,复制对原样 face_only 贴回)
    assert (src_of(5024, "refined_crops")[1], src_of(5024, "base_images")[1],
            src_of(5024, "transform")[1]) == (5110, 5002, 5011), \
        "[5024] refined_crops←[5110](VOSR2)/base←[5002]/transform←[5011]"
    m24 = next(e for e in nodes[5024]["inputs"] if e["name"] == "masks")
    assert m24.get("link") is None and m24.get("shape") == 7, \
        "[5024].masks 恒悬空 shape7(V2.2 SAM3 砍除:高清贴回=face_only,复制对原样同 [5022])"
    assert (src_of(5025, "images")[1], src_of(5025, "audio")[1]) == (5024, 5002), \
        "[5025] images←[5024]/audio←[5002]②"
    # 高清段链与参数(逐位承融合件 1119b;差分扩散 5108/SLNM 路 5105-5107/SAM3 支路均禁回加)
    assert (src_of(5110, "model")[1], src_of(5110, "image")[1]) == (5109, 5021), \
        "VOSR2 尾档:5109→5110(image←[5021])"
    assert nodes[5109]["widgets_values"] == ["VOSR2", "default"], "[5109] VOSR2 加载 widgets"
    assert nodes[5110]["widgets_values"] == [1, 300831622214023, "fixed", "wavelet", 512, 32, 1024, 32], \
        "[5110] VOSR2 widgets:seed 锁 300831622214023/control=**fixed**(禁 randomize 回抖,任务约束 B③)"
    # README 1119 调用段(四态矩阵+非法态+极性延伸+V2.1/V2.2 砍除记)
    md = nodes[9999]["widgets_values"][0]
    assert "### 1119 双档调用(远景=默认 / 高清)" in md and "非法态" in md, \
        "README 9999 必须载 1119 双档调用段(四态矩阵+非法态对策,PRD 修订#15)"
    assert all(x not in md for x in ("5101", "5102", "5103", "5104", "5112", "sam3.1")) \
        and "V2.1 砍除记" in md and "V2.2 砍除记" in md, \
        "README 9999 无 SAM3 节点号/5112/权重残留+载 V2.1/V2.2 砍除记(复活路径记档)"


def test_audio_ref_lock_arm_1130():
    """1130 单镜音频参考物料(design §节点与接线契约;评审轮 1 裁定:契约测试随新接线扩展):
    [1005]LoadAudio + [1063]/[3045]MiniMaxH3NativeAudioLock 双锁物理预置、出厂 mode=4
    (bypass passthrough 同型口直通=出厂态现行为零变);[1063] 段A 锁(model←[1071]/
    av_latent←[2012]),[3045] 二采重锁(model←[3044]/av_latent←[3003];3003 出口 latent
    无 noise_mask,二采对音频流重新加噪,段A 锁定音频到 p2 即失——源码级定谳见 design);
    audio_vae 恒←[1004](音频 VAE 模板现成),audio 恒←[1005]。四连线改穿:[2031].model←
    [1063] model 口 / [2032].latent_image←[1063] av_latent 口 / [3042].model←[3045] model 口 /
    [3043].latent_image←[3045] av_latent 口(原直连 1071→2031/2012→2032/3044→3042/3003→3043
    语义由双锁入线断言承载)。组装器 API 面=动态注入(母本零改动),本测试只锚画布物理预置态;
    修脸臂 [5014] 零改动(5014.audio←[5002]②透传语义不变)由既有断言把守。"""
    d, nodes, links = _load()
    assert nodes[1005]["type"] == "LoadAudio" and nodes[1005]["mode"] == 4, \
        "[1005] LoadAudio 物理预置+出厂旁路(mode=4)"
    for nid in (1063, 3045):
        assert nodes[nid]["type"] == "MiniMaxH3NativeAudioLock" and nodes[nid]["mode"] == 4, \
            f"[{nid}] AudioLock 物理预置+出厂旁路(mode=4 bypass 同型口直通=现行为零变)"

    def src_of(nid, slot_name):
        s = next(e for e in nodes[nid]["inputs"] if e["name"] == slot_name)
        assert s.get("link") is not None, f"[{nid}].{slot_name} 未连线"
        l = links[s["link"]]
        return l[1], l[2]

    # 双锁入线(原直连上游语义迁移处;出口口型 AudioLock=model 0/av_latent 1/exact_audio 2)
    assert src_of(1063, "model") == (1071, 0), "[1063] 段A 锁 model←[1071] 预览器出口(原 2031 直连源)"
    assert src_of(1063, "av_latent") == (2012, 0), "[1063] 段A 锁 av_latent←[2012] 臂选择出口(原 2032 直连源)"
    assert src_of(1063, "audio_vae") == (1004, 0), "[1063] audio_vae←[1004] 音频 VAE(模板现成)"
    assert src_of(1063, "audio") == (1005, 0), "[1063] audio←[1005] LoadAudio(参考音频入口)"
    assert src_of(3045, "model") == (3044, 0), "[3045] 二采重锁 model←[3044] 链尾(原 3042 直连源)"
    assert src_of(3045, "av_latent") == (3003, 0), "[3045] 二采重锁 av_latent←[3003] 合并出口(原 3043 直连源)"
    assert src_of(3045, "audio_vae") == (1004, 0), "[3045] audio_vae←[1004] 音频 VAE"
    assert src_of(3045, "audio") == (1005, 0), "[3045] audio←[1005] LoadAudio(同一段A 音频)"
    # 四连线改穿(注入态采样链)
    assert src_of(2031, "model") == (1063, 0), "[2031].model←[1063] model 口(1130 改穿)"
    assert src_of(2032, "latent_image") == (1063, 1), "[2032].latent_image←[1063] av_latent 口(1130 改穿)"
    assert src_of(3042, "model") == (3045, 0), "[3042].model←[3045] model 口(1130 改穿)"
    assert src_of(3043, "latent_image") == (3045, 1), "[3043].latent_image←[3045] av_latent 口(1130 改穿)"


def test_stage3_relayvsr_inline_group():
    """1113 用户令「ReCaVSR 已稳不需要兜底,删 RelayVSR 相关节点」:[268][269]
    删除零残留;回退能力由 7_测试/三采-单镜-RelayVSR-1110.json 存档承载
    (1119 历史锚:该件名=1110 主线终名,随 3.3 留档不改名,改名役豁免)。"""
    _, nodes, links = _load()
    relay = [nid for nid, n in nodes.items() if "RelayVSR" in n["type"]]
    assert not relay, f"主线不得残留 RelayVSR 件(1113 用户令删): {relay}"
    assert 268 not in nodes and 269 not in nodes, "[268][269] 应已删"
    archive = WF_DIR.parent / "7_测试" / "三采-单镜-RelayVSR-1110.json"
    assert archive.exists(), "RelayVSR 回退存档件应在 7_测试 在册"


def test_stage3_recavsr_mainline_arm():
    """1111 换防主线臂:[4001]ReCaVSRLoader(int8 ConvRot)→[4002]ReCaVSRUpscale
    (scale2.667/fast/flashdecoder)→[4003]SaveVideo(p3-recavsr);二采[3053]直喂;
    1440×832→2880×1664,交付层归一 1080(对称旧口径);实弹=同档对拍 59.1s vs
    RelayVSR 185.6s(3.14×),PSNR 对源保真 35.7(生成系加细节)。"""
    d, nodes, links = _load()
    assert nodes[4001]["type"] == "ReCaVSRLoader"
    assert nodes[4001]["mode"] == 0 and nodes[4001]["widgets_values"] == ["transformer_int8_convrot.safetensors"]
    assert nodes[4002]["type"] == "ReCaVSRUpscale"
    assert nodes[4002]["mode"] == 0
    w = nodes[4002]["widgets_values"]
    assert abs(w[0] - 2.667) < 1e-6, "scale=2.667:1440×832→3840×2220(4K UHD 宽)"
    assert w[5] == "fast" and w[4] == "flashdecoder", "kernels=fast / decoder=flashdecoder"
    assert nodes[4003]["type"] == "SaveVideo" and nodes[4003]["mode"] == 0
    assert nodes[4003]["widgets_values"][0] == "video/漫影/chapter-001/sb-chapter-001-001/p3-recavsr"
    # 接线:780=[3053]→[4002].video / 781=[4001]→[4002].model / 782=[4002]→[4003]
    l780 = links[780]; l781 = links[781]; l782 = links[782]
    assert (l780[1], l780[3], l780[5]) == (3053, 4002, "VIDEO"), "三采主臂直吃二采 CreateVideo[3053]"
    assert (l781[1], l781[3], l781[5]) == (4001, 4002, "RECAVSR"), "模型链型=RECAVSR(作者件槽型原样)"
    assert (l782[1], l782[3], l782[5]) == (4002, 4003, "VIDEO")
    assert d["last_node_id"] >= 4003 and d["last_link_id"] >= 782, "计数器不落后(1033/776 落后雷刻碑)"
