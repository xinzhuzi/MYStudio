#!/usr/bin/env python3
"""白膜九宫格实弹 · 回头验「同类型角色认混」的两种写法(1208)。

R3/R4 的第 3 格近景两种子都把受力后仰的画成了甲(应为乙)。真源 §六 与三份手册写了改法,
这里各实弹一发,看写了之后第 3 格还对不对:
--variant single  双人近景格改成单人镜(第 3 格只画乙);
--variant marks   保留双人近景:逐人点名白模里仍看得见的特征,动作句写「画面左侧的人怎样、画面右侧的人怎样」。
除脚本里列出的替换外,图、采样、模板、四张参考图、其余八格全部同 w_edit_dj.py(提示词由它的
PROMPT 做定点替换而来,每处替换都断言恰好命中一次);种子取 20261207,与 R3 同种子便于对拍。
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
import w_edit_dj  # noqa: E402
import w_gen  # noqa: E402

P03_OLD = "第 3 格 近景:乙被推得上身后仰,束着的长发向后甩开。"
P03_SINGLE = "第 3 格 乙的单人近景:这一格画面里只有乙一个人,不出现甲;乙被推得上身后仰,束着的长发向后甩开。"
P03_MARKS = (
    "第 3 格 近景:画面左侧是甲,甲的右手推在乙的胸口,看得见甲撕成碎条的袍袖口;"
    "画面右侧是乙,乙被推得上身后仰,束着的长发向后甩开,看得见乙整齐的道袍袖口和腰间打结的带绳,乙身上没有行囊背带。"
)
ID_A_OLD = "<image2>只定人物甲的身份:脸、束在头顶的长白发、体型、破旧灰袍与布腰带的款式、背上的油布剑包和行囊、手腕的银环、草鞋。"
ID_A_NEW = ID_A_OLD + (
    "成图只有灰阶、看不出白发,甲每一格靠这三样认出:右肩上挎着行囊的宽背带、撕成碎条的袍袖口和下摆、右手腕的腕环。"
)
ID_B_OLD = "<image3>只定人物乙的身份:脸、束在头顶的长发、体型、青白色道袍与腰带的款式、布靴;必须与甲一眼可区分。"
ID_B_NEW = ID_B_OLD + (
    "成图只有灰阶、看不出黑发,乙每一格靠这三样认出:袖口和下摆都整齐的宽袖道袍、腰间垂着打结的长带绳、布靴;"
    "乙身上没有背带,衣缘没有撕破。"
)


def swap(text: str, old: str, new: str) -> str:
    n = text.count(old)
    if n != 1:
        raise SystemExit(f"替换锚命中 {n} 次(应为 1):{old[:24]}…")
    return text.replace(old, new)


def build_prompt(variant: str) -> str:
    base = w_edit_dj.PROMPT
    if variant == "single":
        return swap(base, P03_OLD, P03_SINGLE)
    if variant == "marks":
        p = swap(base, P03_OLD, P03_MARKS)
        p = swap(p, ID_A_OLD, ID_A_NEW)
        return swap(p, ID_B_OLD, ID_B_NEW)
    raise SystemExit(f"未知 variant: {variant}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--variant", choices=("single", "marks"), required=True)
    ap.add_argument("--seed", type=int, required=True)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--tag", required=True)
    args = ap.parse_args()
    prompt = build_prompt(args.variant)
    here = Path(__file__).resolve().parent
    out = w_gen.OUT
    files = [(here / "refs-dj" / n, n) for n in ("wg1207_grid3x3.png", "dj_A.png", "dj_B.png", "dj_Scene.png")]
    for p, _ in files:
        if not p.exists():
            raise SystemExit(f"缺参考图 {p}")
    names = [w_edit.upload(p, n) for p, n in files]
    print(f"[{time.strftime('%H:%M:%S')}] 已上传 {names}", flush=True)
    graph = w_edit.build(names, args.seed, args.steps)
    graph["8"]["inputs"]["prompt"] = prompt
    (out / f"{args.tag}.prompt.txt").write_text(prompt, encoding="utf-8")
    (out / f"{args.tag}.graph.json").write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[{time.strftime('%H:%M:%S')}] 提交 {args.tag}(variant={args.variant}) 提示词 {len(prompt)} 字", flush=True)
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
    print(f"[{time.strftime('%H:%M:%S')}] 完成 {args.tag}.png {len(blob)}B,引擎文件 {img['filename']},耗时 {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
