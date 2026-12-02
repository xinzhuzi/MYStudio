#!/usr/bin/env python3
"""只读扫描 v3:台词标签记法 × 落库 speakerId 类别(选声侧口径)。
只读 IP/MA/store/studio-workflow/chapters/*/storyboards-*.json,零写入。
用法: python3 -I scan_tts_side.py
"""
import glob, json, os, re
from collections import Counter

ROOT = "/Users/zhengbingjin/Project/IP/MA/store/studio-workflow"
H3_LABEL = re.compile(r"^([^：:]+)[：:](.+)$")
OS_TOKEN = re.compile(r"(?:^|[^A-Za-z])O\.?S\.?(?![A-Za-z])|转\s*OS\b", re.I)
VS_TOKEN = re.compile(r"(?:^|[^A-Za-z])V\.?S\.?(?![A-Za-z])", re.I)


def strip_paren(s):
    return re.sub(r"[（(【\[][^\s()（）【】\[\]]{1,12}[)）\]】]\s*$", "", s).strip()


t = Counter()
ex = {}
has = Counter()
for f in sorted(glob.glob(os.path.join(ROOT, "chapters", "*", "storyboards-*.json"))):
    d = json.load(open(f, encoding="utf-8"))
    for it in next((v for v in d.get("state", {}).values() if isinstance(v, list)), []):
        for k in ("speakerId", "speechUtterances", "shotAudioBindings", "ttsSpokenText", "voiceStyle",
                  "imageReview", "promptOverride", "shotSemantics"):
            if it.get(k) is not None:
                has[k] += 1
        lines = it.get("lines")
        if not isinstance(lines, str):
            continue
        first = next((l.strip() for l in lines.splitlines() if l.strip()), "")
        m = H3_LABEL.match(first)
        if not m:
            continue
        label = m.group(1).strip()
        core = strip_paren(label)
        cls = ("N2_旁白（情绪）" if core == "旁白" and core != label else "N1_旁白" if label == "旁白"
               else "N3_VS前缀" if VS_TOKEN.search(label) and not OS_TOKEN.search(label)
               else "O1_OS" if OS_TOKEN.search(label) else "C_角色")
        sid = it.get("speakerId") or "∅"
        kind = "narrator" if sid == "narrator" else ("character" if sid.startswith("character:") else sid)
        key = (cls, kind, "fallback=narrator" if it.get("speechSpeakerFallback") else "")
        t[key] += 1
        ex.setdefault(key, (os.path.basename(os.path.dirname(f)), it.get("index"), label[:24], sid[:40],
                           (it.get("voiceStyle") or "")[:22], len(it.get("speechUtterances") or [])))
print("字段在场镜数:", dict(has))
print("标签记法 × 落库 speakerId 类别:")
for k, v in sorted(t.items(), key=lambda x: (x[0][0], -x[1])):
    print(f"  {v:6d}  {k}   例={ex[k]}")
