#!/usr/bin/env python3
"""只读:生成子任务 A 的回归语料(首章全部 22 行 + 库内各记法类按章序取前 10 行)。
输出 JSON 到指定路径。用法: python3 -I build_regression_corpus.py <store根> <输出json>
"""
import glob, json, os, re, sys
from collections import defaultdict

ROOT, OUT = sys.argv[1], sys.argv[2]
H3_LABEL = re.compile(r"^([^：:]+)[：:](.+)$")
OS_TOKEN = re.compile(r"(?:^|[^A-Za-z])O\.?S\.?(?![A-Za-z])|转\s*OS\b", re.I)
VS_TOKEN = re.compile(r"(?:^|[^A-Za-z])V\.?S\.?(?![A-Za-z])", re.I)
VO_TOKEN = re.compile(r"(?:^|[^A-Za-z])V\.?O\.?(?![A-Za-z])|(?:^|[^A-Za-z])VO(?![A-Za-z])", re.I)
NARRATOR = {"旁白", "vo", "画外音", "解说"}

def strip_paren(label):
    return re.sub(r"[（(【\[][^\s()（）【】\[\]]{1,12}[)）\]】]\s*$", "", label).strip()

def classify(label):
    bare = label.strip(); core = strip_paren(bare)
    if bare.lower() in NARRATOR: return "narrator_bare"
    if core.lower() in NARRATOR: return "narrator_mood"
    if VS_TOKEN.search(bare) and not OS_TOKEN.search(bare): return "vs_prefix"
    if OS_TOKEN.search(bare): return "os"
    if VO_TOKEN.search(bare) or "画外" in bare or re.search("内心|独白", bare): return "vo_huawai"
    return "on_camera"

buckets = defaultdict(list)
ch001 = []
for f in sorted(glob.glob(os.path.join(ROOT, "chapters", "*", "storyboards-*.json"))):
    ch = os.path.basename(os.path.dirname(f))
    d = json.load(open(f, encoding="utf-8"))
    for it in next((v for v in d.get("state", {}).values() if isinstance(v, list)), []):
        lines = it.get("lines")
        if not isinstance(lines, str): continue
        for ln in lines.splitlines():
            ln = ln.strip()
            if not ln: continue
            m = H3_LABEL.match(ln)
            label, text = (m.group(1).strip(), m.group(2).strip()) if m else (None, ln)
            cls = "narrator_bare" if label is None else classify(label)
            row = {"chapter": ch, "shot": it.get("index"), "shotId": it.get("id"), "label": label, "text": text, "notation": cls}
            if ch == "chapter-001":
                ch001.append(row)
            elif len(buckets[cls]) < 10:
                buckets[cls].append(row)
out = {"note": "1201 只读生成;expectChannel 由子任务 A 的 R1 规则给出:on_camera=on,其余=off",
       "chapter001_all_lines": ch001, "library_samples_by_notation": dict(buckets),
       "totals": {"chapter001_lines": len(ch001), **{k: len(v) for k, v in buckets.items()}}}
json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("chapter001:", len(ch001), "| samples:", {k: len(v) for k, v in buckets.items()}, "| total rows:", len(ch001) + sum(len(v) for v in buckets.values()))
