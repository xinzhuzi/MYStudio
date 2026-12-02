#!/usr/bin/env python3
"""只读扫描:存量分镜 lines 写法分布(台词通道解析改动的影响面)。
只读 IP/MA/store/studio-workflow/chapters/*/storyboards-*.json,零写入。
口径镜像应用源码:
  NARRATOR_LABELS / VOICEOVER_SUFFIX_RE / MOOD_ANNOTATION_RE  = chapter-voiceover.ts:5,93-101
  H3 层标签正则 ^([^：:]+)[：:](.+)$                          = h3-shot-prompt.ts:122
"""
import glob, json, os, re, sys
from collections import Counter

ROOT = sys.argv[1]
NARRATOR = {"旁白", "vo", "画外音", "解说"}
H3_LABEL = re.compile(r"^([^：:]+)[：:](.+)$")
VO_SUFFIX = re.compile(r"[\s(（\[【]*(?:O\.?S\.?|V\.?S\.?|V\.?O\.?|OS|VS|VO|画外音)[\s)）\]】.]*$", re.I)
MOOD = re.compile(r"[（(【\[][^\s()（）【】\[\]]{1,12}[)）\]】]\s*$")
PREFIX_VO = re.compile(r"^(?:O\.?S\.?|V\.?S\.?|V\.?O\.?|OS|VS|VO|画外音|旁白|内心独白|独白)[\s(（\[【:：]", re.I)
EMPTY = {"", "—", "-", "无", "无台词", "无对白"}
OFFWORDS = re.compile(r"内心|独白|画外|隔壁|画外声|OS|O\.S\.|V\.S\.|V\.O\.|VO\b|VS\b|旁白")

c = Counter()
mood_vocab = Counter()
label_vocab = Counter()
changed_shots = []
continuation_examples = []
prefix_examples = []
suffix_examples = []
per_chapter = Counter()
video_mix = Counter()

def classify_label(label):
    if label.strip().lower() in {"旁白", "vo", "画外音", "解说"} or label.strip() in NARRATOR:
        return "narrator_label"
    if PREFIX_VO.match(label):
        return "prefix_vo"
    bare = label.strip()
    if bare.endswith(("画外",)) or re.search(r"[（(【\[]\s*画外[^)）\]】]*[)）\]】]\s*$", bare) or re.search(r"(?:^|\s)画外\s*$", bare):
        return "suffix_huawai"
    if VO_SUFFIX.search(bare):
        return "suffix_vo"
    if MOOD.search(bare):
        return "role_mood"
    return "role_plain"

files = sorted(glob.glob(os.path.join(ROOT, "chapters", "*", "storyboards-*.json")))
for f in files:
    try:
        d = json.load(open(f, encoding="utf-8"))
    except Exception as e:
        c["bad_json"] += 1
        continue
    state = d.get("state") if isinstance(d, dict) else None
    items = None
    if isinstance(state, dict):
        for v in state.values():
            if isinstance(v, list):
                items = v
                break
    elif isinstance(state, list):
        items = state
    if not isinstance(items, list):
        continue
    chapter = os.path.basename(os.path.dirname(f))
    for it in items:
        if not isinstance(it, dict):
            continue
        c["shots"] += 1
        lines = it.get("lines")
        if not isinstance(lines, str) or not lines.strip():
            c["shots_no_lines"] += 1
            continue
        c["shots_with_lines"] += 1
        per_chapter[chapter] += 1
        raw = lines.strip()
        if raw in EMPTY:
            c["shots_empty_marker"] += 1
            continue
        cur_full = False
        new_full = False
        has_cont = False
        saw_labeled = False
        classes = []
        for ln in raw.splitlines():
            ln = ln.strip()
            if not ln:
                continue
            c["lines"] += 1
            m = H3_LABEL.match(ln)
            if not m:
                c["line_nocolon"] += 1
                classes.append("nocolon")
                if saw_labeled:
                    has_cont = True
                    if len(continuation_examples) < 8:
                        continuation_examples.append((chapter, it.get("index"), ln[:60]))
                continue
            saw_labeled = True
            label = m.group(1).strip()
            cls = classify_label(label)
            classes.append(cls)
            c["line_" + cls] += 1
            label_vocab[re.sub(r"[（(【\[][^)）\]】]*[)）\]】]", "（…）", label)] += 1
            mm = MOOD.search(label)
            if mm:
                mood_vocab[mm.group(0).strip()] += 1
            if cls == "prefix_vo" and len(prefix_examples) < 8:
                prefix_examples.append((chapter, it.get("index"), label[:40]))
            if cls == "suffix_vo" and len(suffix_examples) < 8:
                suffix_examples.append((chapter, it.get("index"), label[:40]))
            if OFFWORDS.search(label):
                c["label_with_offword"] += 1
            # 现行 H3 口径:非旁白标签=角色行=张嘴
            if cls != "narrator_label":
                cur_full = True
            # 新口径(候裁案):带画外/OS/VS/VO 记法的一律不张嘴
            if cls in ("role_plain", "role_mood"):
                new_full = True
        if cur_full:
            c["shots_cur_full"] += 1
        else:
            c["shots_cur_ambient"] += 1
        if new_full:
            c["shots_new_full"] += 1
        else:
            c["shots_new_ambient"] += 1
        if cur_full != new_full:
            c["shots_policy_changed"] += 1
            if len(changed_shots) < 15:
                changed_shots.append((chapter, it.get("index"), classes))
        if has_cont:
            c["shots_with_continuation"] += 1
        if len(set(classes) - {"nocolon"}) > 1 or ("narrator_label" in classes and cur_full):
            c["shots_mixed_speakers"] += 1
        mr = it.get("mediaRef") or {}
        if mr.get("kind") == "video":
            video_mix[(it.get("audioMix") or "undefined", it.get("h3AudioPolicy") or "undefined")] += 1

print("== 分片文件数:", len(files))
for k in ["bad_json","shots","shots_no_lines","shots_with_lines","shots_empty_marker","lines",
          "line_narrator_label","line_role_plain","line_role_mood","line_prefix_vo","line_suffix_vo","line_suffix_huawai","line_nocolon","label_with_offword",
          "shots_cur_full","shots_cur_ambient","shots_new_full","shots_new_ambient","shots_policy_changed",
          "shots_with_continuation","shots_mixed_speakers"]:
    print(f"{k:28s} {c[k]}")
print("== 有分镜行的章节数:", len(per_chapter))
print("== 视频镜 audioMix × h3AudioPolicy 分布:")
for k, v in sorted(video_mix.items(), key=lambda x: -x[1]):
    print("   ", k, v)
print("== 说话人标签 top40:")
for k, v in label_vocab.most_common(40):
    print(f"    {v:6d}  {k}")
print("== 情绪括注 top30:")
for k, v in mood_vocab.most_common(30):
    print(f"    {v:6d}  {k}")
print("== 前缀式画外记法例:", prefix_examples)
print("== 后缀式画外记法例:", suffix_examples)
print("== 续行例:", continuation_examples)
print("== 口径会变的镜(前15):")
for x in changed_shots:
    print("   ", x)
