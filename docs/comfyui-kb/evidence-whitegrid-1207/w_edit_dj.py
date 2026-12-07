#!/usr/bin/env python3
"""白膜九宫格实弹 · 参考图路第三步:拿真实道劫资产当参考图(1208)。

前两步的参考图是写实照片;本步换成项目库里真实的道劫资产(国风手绘/水墨淡彩):
甲=独孤剑尘 人物海报、乙=太一宗弟子 设定图正面(裁出单人以符合「一图一职」)、
场景=道口镇街巷。资产只读复制到 refs-dj/ 并缩到长边 1024/1280,不写回项目库。
图与采样同 w_edit.py(照仓内 qwen21-multiref-edit.json),只换提示词与四张图。
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import w_edit  # noqa: E402
import w_gen  # noqa: E402

PROMPT = (
    "一幅 3×3 的九宫格电影分镜预演图,九格的内容全部重新绘制。\n\n"
    "【参考素材职责】(各管各,不混用)\n"
    "<image1>是空白九宫格模板:只定 3×3 网格结构与分隔线,九格的位置、大小和分隔线完全照它,格内原有内容全部覆盖重画。\n"
    "<image2>只定人物甲的身份:脸、束在头顶的长白发、体型、破旧灰袍与布腰带的款式、背上的油布剑包和行囊、手腕的银环、草鞋。\n"
    "<image3>只定人物乙的身份:脸、束在头顶的长发、体型、青白色道袍与腰带的款式、布靴;必须与甲一眼可区分。\n"
    "<image4>只定场景:道口镇的街面,远处的石牌坊、左侧的石桥与河、右侧的店铺与布棚、石板路。\n"
    "三张参考图只提供形状、服装款式、发型和空间结构,成图一律按下面的白模画风重画。\n\n"
    "【画风·白膜预演】\n"
    "整张图是纯灰阶的单色白模渲染(未上色的石膏素模):人物、服装、道具和场景都是哑光灰白的石膏材质,"
    "只靠形体、轮廓、衣褶起伏和明暗关系塑形,从纯白到深黑之间过渡;整张图只有黑、白、灰三种明暗,"
    "成图全部按三维石膏形体的明暗来画。"
    "单一柔和主光从画面左上方照下,九格的投影方向一致。每格用 35 到 50mm 电影镜头拍摄,九格镜头语言统一,"
    "画面呈现干净的石膏雕塑摄影质感。\n\n"
    "【全局一致性】\n"
    "九格是同两个人、同一场景、同一时段:脸、发型、服装款式、甲背上的行囊、场景陈设完全一致,画面里只有甲乙两个人。"
    "甲始终站在画面左侧,乙始终站在画面右侧,镜头始终在两人连线的同一侧,九格屏幕方向保持一致。\n\n"
    "【9 格剧情】(从左到右、从上到下)\n"
    "第 1 格 大全景:街面纵深,远处是石牌坊,甲在左、乙在右,相距约五步对峙。\n"
    "第 2 格 中景:甲向前迈出一步,甲自己的右手推向乙的胸口。\n"
    "第 3 格 近景:乙被推得上身后仰,束着的长发向后甩开。\n"
    "第 4 格 手部特写:乙的右手紧紧抓住甲伸来的手腕。\n"
    "第 5 格 中景:乙顺势转身别住甲的手臂,甲被带得身体前倾。\n"
    "第 6 格 脚部特写:甲的草鞋在石板地面上打滑。\n"
    "第 7 格 中景:甲挥出一记右摆拳,打向乙的脸。\n"
    "第 8 格 低机位中景:乙被击中后仰,倒向右侧的店铺墙根。\n"
    "第 9 格 大全景:乙靠着右侧店墙坐在地上,甲背对镜头朝石牌坊走远。\n\n"
    "【排版】\n"
    "九格画面填满 <image1> 的每个格子,格与格之间保留模板的细线分隔,每格画面完整待在格内,不跨格、不缺格;"
    "格子内部只有画面本身,招牌和幌子上只画形状。"
)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, required=True)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--tag", required=True)
    args = ap.parse_args()
    here = Path(__file__).resolve().parent
    out = w_gen.OUT
    files = [(here / "refs-dj" / n, n) for n in ("wg1207_grid3x3.png", "dj_A.png", "dj_B.png", "dj_Scene.png")]
    for p, _ in files:
        if not p.exists():
            raise SystemExit(f"缺参考图 {p}")
    names = [w_edit.upload(p, n) for p, n in files]
    print(f"[{time.strftime('%H:%M:%S')}] 已上传 {names}", flush=True)
    graph = w_edit.build(names, args.seed, args.steps)
    graph["8"]["inputs"]["prompt"] = PROMPT
    (out / f"{args.tag}.prompt.txt").write_text(PROMPT, encoding="utf-8")
    (out / f"{args.tag}.graph.json").write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[{time.strftime('%H:%M:%S')}] 提交 {args.tag} 提示词 {len(PROMPT)} 字", flush=True)
    t0 = time.time()
    code, resp = w_gen.http("POST", "/prompt", {"prompt": graph, "client_id": "whitegrid-1207"}, timeout=60)
    if code != 200 or not isinstance(resp.get("prompt_id"), str):
        print(f"提交失败 HTTP {code}: {json.dumps(resp, ensure_ascii=False)[:1500]}", flush=True)
        raise SystemExit(2)
    pid = resp["prompt_id"]
    print(f"任务号 {pid}", flush=True)
    last = 0.0
    while True:
        time.sleep(5)
        _, hist = w_gen.http("GET", f"/history/{pid}", timeout=20)
        entry = (hist or {}).get(pid) if isinstance(hist, dict) else None
        if entry:
            if (entry.get("status") or {}).get("status_str") == "error":
                print(f"引擎报错: {json.dumps(entry.get('status'), ensure_ascii=False)[:2000]}", flush=True)
                raise SystemExit(3)
            images = (((entry.get("outputs") or {}).get("15") or {}).get("images")) or []
            if images:
                break
        if time.time() - last >= 60:
            print(f"[{time.strftime('%H:%M:%S')}] {args.tag} 已等 {time.time() - t0:.0f}s", flush=True)
            last = time.time()
        if time.time() - t0 > 1700:
            print("1700s 未出图,停", flush=True)
            raise SystemExit(4)
    img = images[0]
    qs = urllib.parse.urlencode({"filename": img["filename"], "subfolder": img.get("subfolder", ""),
                                 "type": img.get("type", "output")})
    with urllib.request.urlopen(f"{w_gen.ENGINE}/view?{qs}", timeout=120) as r:
        blob = r.read()
    (out / f"{args.tag}.png").write_bytes(blob)
    print(f"[{time.strftime('%H:%M:%S')}] 完成 {args.tag}.png {len(blob)}B,耗时 {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
