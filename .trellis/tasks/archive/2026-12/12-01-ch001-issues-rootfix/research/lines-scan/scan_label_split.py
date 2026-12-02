#!/usr/bin/env python3
"""只读扫描 v4:两层解析器的「标签/正文」切分是否一致 + 落库 speakerId 对照。
H3 层  h3-shot-prompt.ts:122           ^([^：:]+)[：:](.+)$
选声层 chapter-voiceover.ts:219        ^([^:：。！？，“”「」]{1,64})[:：](.*)$   (不中=无标签行)
用法: python3 -I scan_label_split.py
"""
import glob, json, os, re
from collections import Counter

ROOT = "/Users/zhengbingjin/Project/IP/MA/store/studio-workflow"
H3 = re.compile(r"^([^：:]+)[：:](.+)$")
CV = re.compile(r"^([^:：。！？，“”「」]{1,64})[:：](.*)$")
NARRATOR = {"旁白", "vo", "画外音", "解说"}

c = Counter(); ex = []
for f in sorted(glob.glob(os.path.join(ROOT, "chapters", "*", "storyboards-*.json"))):
    ch = os.path.basename(os.path.dirname(f))
    d = json.load(open(f, encoding="utf-8"))
    for it in next((v for v in d.get("state", {}).values() if isinstance(v, list)), []):
        lines = it.get("lines")
        if not isinstance(lines, str) or not lines.strip():
            continue
        sid = it.get("speakerId") or "∅"
        kind = "narrator" if sid == "narrator" else ("character" if sid.startswith("character:") else sid)
        for i, ln in enumerate([x.strip() for x in lines.splitlines() if x.strip()]):
            h = H3.match(ln); v = CV.match(ln)
            if h and not v:
                c["H3有标签_选声层无标签"] += 1
                c[f"  落库speakerId={kind}"] += 1
                c[f"  行序={'首行' if i == 0 else '非首行'}"] += 1
                if len(ex) < 12: ex.append((ch, it.get("index"), h.group(1)[:44], kind, len(it.get("speechUtterances") or [])))
            elif h and v and (h.group(1).strip() != v.group(1).strip() or h.group(2).strip() != v.group(2).strip()):
                c["两层标签或正文不同"] += 1
                if len(ex) < 24 and c["两层标签或正文不同"] <= 12: ex.append(("DIFF", ch, it.get("index"), h.group(1)[:30], v.group(1)[:30]))
            elif h:
                c["两层一致_有标签"] += 1
            else:
                c["两层一致_无标签"] += 1
            c["总行"] += 1
for k, v in c.items(): print(f"{v:7d}  {k}")
print("例:", *ex, sep="\n   ")
