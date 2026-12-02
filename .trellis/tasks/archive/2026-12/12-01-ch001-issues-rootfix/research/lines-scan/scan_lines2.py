#!/usr/bin/env python3
"""只读扫描 v2:台词标签按「通道记法」精确分类(全库)+首章逐行现状。
现行应用口径(h3-shot-prompt.ts:116-129):无冒号=旁白;有冒号且标签(精确,trim+小写)∈{旁白,vo,画外音,解说}=旁白;其余=角色行(张嘴)。
"""
import glob, json, os, re, sys
from collections import Counter

ROOT = sys.argv[1]
NARRATOR = {"旁白", "vo", "画外音", "解说"}
H3_LABEL = re.compile(r"^([^：:]+)[：:](.+)$")
OS_TOKEN = re.compile(r"(?:^|[^A-Za-z])O\.?S\.?(?![A-Za-z])|转\s*OS\b", re.I)
VS_TOKEN = re.compile(r"(?:^|[^A-Za-z])V\.?S\.?(?![A-Za-z])", re.I)
VO_TOKEN = re.compile(r"(?:^|[^A-Za-z])V\.?O\.?(?![A-Za-z])|(?:^|[^A-Za-z])VO(?![A-Za-z])", re.I)
HUAWAI = re.compile(r"画外")
NEIXIN = re.compile(r"内心|独白")
BODY_MARK = re.compile(r"^\s*[（(【\[]\s*(?:内心|独白|画外|OS|O\.S\.|V\.S\.|画外音|旁白|低语|心声)[^)）\]】]*[)）\]】]")
EMPTY = {"", "—", "-", "无", "无台词", "无对白"}

def strip_paren(label):
    return re.sub(r"[（(【\[][^\s()（）【】\[\]]{1,12}[)）\]】]\s*$", "", label).strip()

def classify(label):
    """返回 (现行口径是否张嘴, 建议口径通道, 记法类)"""
    bare = label.strip()
    core = strip_paren(bare)
    cur_lips = not (bare.lower() in NARRATOR)
    if bare.lower() in NARRATOR:
        return cur_lips, "narrator", "N1_bare_narrator"
    if core.lower() in NARRATOR:                      # 旁白（情绪）
        return cur_lips, "narrator", "N2_narrator_mood"
    if VS_TOKEN.search(bare) and not OS_TOKEN.search(bare):   # V.S.（角色、情绪）
        return cur_lips, "off_narrator", "N3_vs_prefix"
    if OS_TOKEN.search(bare):                          # 角色名（OS、情绪）/（…转OS）/ OS（角色、情绪）
        return cur_lips, "off_character", "O1_os"
    if VO_TOKEN.search(bare) or HUAWAI.search(bare) or NEIXIN.search(bare):   # 角色名（画外…）/ V.O. / 画外音后缀 / 内心
        return cur_lips, "off_character", "O2_vo_huawai"
    return cur_lips, "on", "C_on_camera"

c = Counter(); per_class = Counter(); per_class_ch001 = Counter(); combo = Counter()
ch_rows = []; mixed_examples = []; body_mark_examples = []; on_shots = 0
files = sorted(glob.glob(os.path.join(ROOT, "chapters", "*", "storyboards-*.json")))
for f in files:
    chapter = os.path.basename(os.path.dirname(f))
    d = json.load(open(f, encoding="utf-8"))
    items = next((v for v in d.get("state", {}).values() if isinstance(v, list)), [])
    for it in items:
        lines = it.get("lines")
        if not isinstance(lines, str) or not lines.strip() or lines.strip() in EMPTY:
            c["shots_no_speech"] += 1; continue
        c["shots"] += 1
        chans = set(); cur_lips_any = False
        for ln in lines.splitlines():
            ln = ln.strip()
            if not ln: continue
            m = H3_LABEL.match(ln)
            if not m:
                c["L_nocolon"] += 1; per_class["X_nocolon"] += 1; chans.add("narrator"); continue
            c["L_total"] += 1
            cur_lips, ch, cls = classify(m.group(1))
            cur_lips_any = cur_lips_any or cur_lips
            chans.add(ch); per_class[cls] += 1
            if chapter == "chapter-001":
                per_class_ch001[cls] += 1
                ch_rows.append((it.get("index"), cls, m.group(1).strip()[:40], m.group(2).strip()[:34]))
            if BODY_MARK.match(m.group(2)) and len(body_mark_examples) < 6:
                body_mark_examples.append((chapter, it.get("index"), m.group(2)[:30]))
        key = "+".join(sorted(chans)); combo[key] += 1
        if cur_lips_any: c["shots_cur_lips"] += 1
        if "on" in chans: c["shots_new_lips"] += 1
        if "on" in chans and len(chans) > 1 and len(mixed_examples) < 10:
            mixed_examples.append((chapter, it.get("index"), key))

print("分片:", len(files))
for k in ["shots","shots_no_speech","L_total","L_nocolon","shots_cur_lips","shots_new_lips"]:
    print(f"{k:20s} {c[k]}")
print("--- 记法分类(全库) | 首章")
for k in sorted(per_class):
    print(f"  {k:20s} {per_class[k]:6d} | {per_class_ch001[k]}")
print("--- 每镜通道组合 top:")
for k, v in combo.most_common(12): print(f"  {v:6d}  {k}")
print("--- 同镜含张嘴+画外/旁白 例:", mixed_examples)
print("--- 正文开头带舞台指示括注例:", body_mark_examples)
print("--- 首章逐行:")
for r in sorted(ch_rows): print("   S%02d %-16s %-40s %s" % (r[0], r[1], r[2], r[3]))
