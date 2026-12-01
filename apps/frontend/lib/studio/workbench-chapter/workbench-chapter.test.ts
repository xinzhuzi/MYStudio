/**
 * 工作台↔章节翻译器·AC-P3 机器门(第四期 P3)。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   lib/studio/workbench-chapter/workbench-chapter.test.ts
 * (全量 vitest 默认 glob 亦收入本件。)
 *
 * 钉面(prd.md 附「AC-P3」五条):
 *  ① 全字段往返零差异:两份样本(2026-07 契约回归+现行契约)深比对,只豁免
 *    updatedAt/revision;未动片段 us 不因帧取整漂移(基线为底);
 *  ② 编辑用例:可译闭集内每种操作各一例;回译后 validateEditingProject 与
 *    compileTimelineRenderPlan 均通过;存活 clip 的 id 与 evidence 不变;转场引用一致;
 *  ③ fail-closed:闭集外的操作被拒并给出可读提示(机器例);
 *  ④ 存盘竞争机器例归宿主件(electron main),见 main-workbench-chapter 的测试;
 *    本件钉回译的追加修订语义(revision=基线+1)。
 *  ⑤ 铁律(节点包/sidecar 零存盘写、>2000 字工程体完整到达)分属节点包与 sidecar 测试。
 */
import { describe, expect, it } from "vitest";
import type { ChapterProject, WorkbenchProject } from "./chapter-shapes";
import { forwardProject } from "./forward";
import { backwardProject } from "./backward";
import { buildCurrentContractSample, buildLegacy2026ChapterSample } from "./samples";
import { validateEditingProject } from "@/lib/studio/editing/validation";
import { compileTimelineRenderPlan } from "@/lib/studio/editing/timeline-render-compiler";

const NOW = 1_764_500_000_000;

const MEDIA = [
  { path: "/assets/chapter-001/shot-01.mp4", url: "http://127.0.0.1:19527/m/a1", kind: "video" as const, label: "镜头 01" },
  { path: "/assets/chapter-001/shot-02.mp4", url: "http://127.0.0.1:19527/m/a2", kind: "video" as const, label: "镜头 02" },
  { path: "/assets/chapter-001/shot-03.mp4", url: "http://127.0.0.1:19527/m/a3", kind: "video" as const, label: "镜头 03" },
  { path: "/assets/chapter-001/shot-04.mp4", url: "http://127.0.0.1:19527/m/a4", kind: "video" as const, label: "镜头 04" },
  { path: "/assets/chapter-001/voice-01.wav", url: "http://127.0.0.1:19527/m/v1", kind: "audio" as const, label: "配音 01" },
  { path: "/assets/chapter-001/voice-02.wav", url: "http://127.0.0.1:19527/m/v2", kind: "audio" as const, label: "配音 02" },
  { path: "/assets/chapter-001/voice-03.wav", url: "http://127.0.0.1:19527/m/v3", kind: "audio" as const, label: "配音 03" },
  { path: "/assets/chapter-001/voice-04.wav", url: "http://127.0.0.1:19527/m/v4", kind: "audio" as const, label: "配音 04" },
  { path: "/renders/chapter-002/shot-01.mp4", url: "http://127.0.0.1:19527/m/c1", kind: "video" as const, label: "镜头 01" },
  { path: "/renders/chapter-002/shot-02.mp4", url: "http://127.0.0.1:19527/m/c2", kind: "video" as const, label: "镜头 02" },
  { path: "/renders/chapter-002/shot-03.mp4", url: "http://127.0.0.1:19527/m/c3", kind: "video" as const, label: "镜头 03" },
  { path: "/renders/chapter-002/shot-04.mp4", url: "http://127.0.0.1:19527/m/c4", kind: "video" as const, label: "镜头 04" },
  { path: "/audio/chapter-002/voice-01.wav", url: "http://127.0.0.1:19527/m/w1", kind: "audio" as const, label: "配音 01" },
  { path: "/audio/chapter-002/voice-02.wav", url: "http://127.0.0.1:19527/m/w2", kind: "audio" as const, label: "配音 02" },
  { path: "/audio/chapter-002/voice-03.wav", url: "http://127.0.0.1:19527/m/w3", kind: "audio" as const, label: "配音 03" },
  { path: "/audio/chapter-002/voice-04.wav", url: "http://127.0.0.1:19527/m/w4", kind: "audio" as const, label: "配音 04" },
];

const deepDiff = (a: unknown, b: unknown, path = "$", exempt = new Set<string>(["updatedAt", "revision"])): string[] => {
  if (a === b || JSON.stringify(a) === JSON.stringify(b)) return [];
  if (
    a !== null && b !== null && typeof a === "object" && typeof b === "object"
    && !Array.isArray(a) && !Array.isArray(b)
  ) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    const out: string[] = [];
    for (const key of keys) {
      if (exempt.has(key) && (a as Record<string, unknown>)[key] !== undefined && (b as Record<string, unknown>)[key] !== undefined) continue;
      out.push(...deepDiff((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`, exempt));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return [`${path}: 长度 ${a.length} ≠ ${b.length}`];
    return a.flatMap((item, index) => deepDiff(item, b[index], `${path}[${index}]`, exempt));
  }
  return [`${path}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`];
};

describe("AC-P3 ① 全字段往返零差异(两份样本)", () => {
  const cases: Array<[string, ChapterProject]> = [
    ["2026-07 契约回归样本(videoCandidate 三源,零转场)", buildLegacy2026ChapterSample({ id: "legacy-sample", now: NOW })],
    ["现行契约样本(storyboardVideo+evidence+转场+特效+提案)", buildCurrentContractSample({ id: "current-sample", now: NOW })],
  ];
  for (const [name, base] of cases) {
    it(`${name}:forward→backward 零编辑往返只差 updatedAt/revision`, () => {
      const forward = forwardProject(base, MEDIA);
      expect(forward.success).toBe(true);
      if (!forward.success) return;
      const backward = backwardProject({ base, wb: forward.project, mediaUrls: MEDIA, now: NOW });
      expect(backward.success).toBe(true);
      if (!backward.success) return;
      // 追加修订语义:revision=基线+1(豁免面只此两项+updatedAt 同值)
      expect(backward.project.revision).toBe(base.revision + 1);
      const diffs = deepDiff(base, backward.project);
      expect(diffs).toEqual([]);
      // 回译产物过 T1 validator(零编辑也应过)
      expect(validateEditingProject(backward.project).success).toBe(true);
    });
  }

  it("非帧对齐 us 的基线:零编辑往返逐 us 相等(不因帧取整漂移)", () => {
    const base = buildLegacy2026ChapterSample({ id: "unaligned", now: NOW });
    // 现行构建器可能产出非帧对齐值(voiceTailPaddingUs 等):66666us→帧 2→回 66667,
    // 未动片段必须取基线原值 66666,不是换算值
    base.clips = base.clips.map((clip) => ({ ...clip, durationUs: clip.durationUs === 4_000_000 ? 3_966_666 : clip.durationUs }));
    const forward = forwardProject(base, MEDIA);
    expect(forward.success).toBe(true);
    if (!forward.success) return;
    const backward = backwardProject({ base, wb: forward.project, mediaUrls: MEDIA, now: NOW });
    expect(backward.success).toBe(true);
    if (!backward.success) return;
    for (const clip of backward.project.clips) {
      const original = base.clips.find((candidate) => candidate.id === clip.id);
      expect(clip.durationUs).toBe(original?.durationUs);
      expect(clip.startUs).toBe(original?.startUs);
    }
  });
});

/** 闭集内编辑的机器例构造器:在 forward 出的工作台工程上施加编辑 */
function editWb(wb: WorkbenchProject, edit: (wb: WorkbenchProject) => void): WorkbenchProject {
  const draft: WorkbenchProject = JSON.parse(JSON.stringify(wb));
  edit(draft);
  return draft;
}

describe("AC-P3 ② 编辑用例(可译闭集逐操作一例;validator+compiler 双过)", () => {
  const base = buildCurrentContractSample({ id: "edit-sample", now: NOW });
  // 每例独立一份工作台工程(前向纯函数,禁止跨用例共享可变对象)
  const freshWb = (): WorkbenchProject => {
    const forward = forwardProject(base, MEDIA);
    if (!forward.success) throw new Error(forward.message);
    return forward.project;
  };
  const wbClip = (project: WorkbenchProject, id: string) =>
    project.tracks.flatMap((track) => track.clips).find((clip) => clip.id === `wbc_${id}`)!;
  const backWith = (edited: WorkbenchProject, now = NOW) =>
    backwardProject({ base: JSON.parse(JSON.stringify(base)), wb: edited, mediaUrls: MEDIA, now });

  const compileOk = (project: ChapterProject) =>
    compileTimelineRenderPlan(project, { jobId: "acp3-compile", createdAt: NOW }).success;

  it("移动(镜头 04 右移 0.5s,末位无后邻不产生重叠):回译 us=帧换算,validator+compiler 过,id/evidence 不变", () => {
    const wb = freshWb();
    wbClip(wb, "cur-clip-04").start += 15;
    const result = backWith(wb);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.receipt.moved).toBe(1);
    const clip = result.project.clips.find((candidate) => candidate.id === "cur-clip-04")!;
    // 基线起点 9000000(帧 270)+15 帧 → 285 帧 → usOf(285,30)=9500000
    expect(clip.startUs).toBe(9_500_000);
    expect(clip.source.evidence).toEqual(base.clips.find((c) => c.id === "cur-clip-04")!.source.evidence);
    expect(validateEditingProject(result.project).success).toBe(true);
    expect(compileOk(result.project)).toBe(true);
  });

  it("裁剪(镜头 03 尾缩 1s;其裁入点保留基线原值 500000us):双过+转场引用一致", () => {
    const wb = freshWb();
    wbClip(wb, "cur-clip-03").duration -= 30;
    const result = backWith(wb);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const clip = result.project.clips.find((candidate) => candidate.id === "cur-clip-03")!;
    expect(clip.durationUs).toBe(2_000_000);
    expect(clip.trimStartUs).toBe(500_000);
    // 裁剪不删片段:两条转场都存活
    expect(result.project.transitions.map((transition) => transition.fromClipId)).toEqual(["cur-clip-01", "cur-clip-03"]);
    expect(validateEditingProject(result.project).success).toBe(true);
    expect(compileOk(result.project)).toBe(true);
  });

  it("删除(镜头 02):引用它的转场随之剔除且回执计数;其余存活 id/evidence 不变;双过", () => {
    const wb = freshWb();
    const track = wb.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === "wbc_cur-clip-02"))!;
    track.clips = track.clips.filter((clip) => clip.id !== "wbc_cur-clip-02");
    const result = backWith(wb);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.receipt.deleted).toBe(1);
    expect(result.receipt.prunedTransitions).toBe(1);
    expect(result.project.transitions.map((transition) => transition.id)).toEqual(["cur-transition-2"]);
    expect(result.project.clips.some((candidate) => candidate.id === "cur-clip-02")).toBe(false);
    for (const clip of result.project.clips) {
      if (base.clips.some((origin) => origin.id === clip.id)) {
        expect(clip.source.evidence).toEqual(base.clips.find((origin) => origin.id === clip.id)!.source.evidence);
      }
    }
    expect(validateEditingProject(result.project).success).toBe(true);
    expect(compileOk(result.project)).toBe(true);
  });

  it("音量+静音(镜头 02 提音量出声;配音 02 静音):回译落字段,双过", () => {
    const wb = freshWb();
    wbClip(wb, "cur-clip-02").props.volume = 0.8;
    wbClip(wb, "cur-clip-02").props.muted = false;
    wbClip(wb, "cur-voice-02").props.volume = 0.5;
    const result = backWith(wb);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.receipt.audioAdjusted).toBeGreaterThanOrEqual(2);
    expect(result.project.clips.find((candidate) => candidate.id === "cur-clip-02")).toMatchObject({ volume: 0.8, muted: false });
    expect(result.project.clips.find((candidate) => candidate.id === "cur-voice-02")).toMatchObject({ volume: 0.5 });
    expect(validateEditingProject(result.project).success).toBe(true);
    expect(compileOk(result.project)).toBe(true);
  });

  it("新增(从白名单加视频+音频):回译成 asset 源新片段(新 id),双过", () => {
    const wb = freshWb();
    const videoTrack = wb.tracks.find((track) => track.clips.some((clip) => clip.id === "wbc_cur-clip-01"))!;
    videoTrack.clips.push({
      id: "wb-new-video", cardId: "video-clip", start: 480, duration: 90, inOffset: 0,
      speed: 1, opacity: 1, scale: 1, x: 0, y: 0,
      props: { file: MEDIA[4].url, muted: false, volume: 0.7, fit: "cover" },
      label: "新增镜头",
    });
    const voiceTrack = wb.tracks.find((track) => track.clips.some((clip) => clip.id === "wbc_cur-voice-01"))!;
    voiceTrack.clips.push({
      id: "wb-new-audio", cardId: "audio-clip", start: 120, duration: 60, inOffset: 0,
      speed: 1, opacity: 1, scale: 1, x: 0, y: 0,
      props: { file: MEDIA[3].url, volume: 0.9 },
      label: "新增配音",
    });
    const result = backWith(wb);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.receipt.added).toBe(2);
    const added = result.project.clips.filter((candidate) => candidate.source.kind === "asset");
    expect(added.map((clip) => clip.source.path).sort()).toEqual([MEDIA[3].path, MEDIA[4].path].sort());
    for (const clip of added) expect(clip.id).not.toMatch(/cur-/);
    expect(validateEditingProject(result.project).success).toBe(true);
    expect(compileOk(result.project)).toBe(true);
  });

  it("追加修订:有编辑时 manuallyEdited 翻真、revision=基线+1、updatedAt=宿主 now", () => {
    const wb = freshWb();
    wbClip(wb, "cur-clip-04").start += 15;
    const result = backWith(wb, NOW + 5000);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.project.manuallyEdited).toBe(true);
    expect(result.project.revision).toBe(base.revision + 1);
    expect(result.project.updatedAt).toBe(NOW + 5000);
    expect(result.receipt.summary).toContain("移动/裁剪 1");
    // clip-04 被移动 → 其 panZoom 提案窗口失效,随之剔除并计数(失效提案无法过 validator)
    expect(result.receipt.prunedProposals).toBe(1);
    expect(result.receipt.summary).toContain("剔除失效提案 1");
    expect(result.project.proposals).toEqual([]);
  });
});

describe("AC-P3 ③ fail-closed(闭集外操作拒,可读提示)", () => {
  const base = buildCurrentContractSample({ id: "fail-sample", now: NOW });
  const wb = (() => {
    const forward = forwardProject(base, MEDIA);
    if (!forward.success) throw new Error(forward.message);
    return forward.project;
  })();
  const wbClip = (project: WorkbenchProject, id: string) =>
    project.tracks.flatMap((track) => track.clips).find((clip) => clip.id === `wbc_${id}`)!;
  const pristine = (): WorkbenchProject => JSON.parse(JSON.stringify(wb));
  const backWith = (edited: WorkbenchProject) =>
    backwardProject({ base, wb: edited, mediaUrls: MEDIA, now: NOW });

  const expectReject = (edited: WorkbenchProject, message: string) => {
    const result = backWith(edited);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.message).toContain(message);
  };

  it("变速被拒", () => {
    const edited = editWb(pristine(), (draft) => { wbClip(draft, "cur-clip-01").speed = 1.5; });
    expectReject(edited, "speed 被改");
  });
  it("变换(不透明度)被拒", () => {
    const edited = editWb(pristine(), (draft) => { wbClip(draft, "cur-clip-01").opacity = 0.5; });
    expectReject(edited, "opacity 被改");
  });
  it("位移被拒", () => {
    const edited = editWb(pristine(), (draft) => { wbClip(draft, "cur-clip-01").x = 40; });
    expectReject(edited, "x 被改");
  });
  it("字幕文本被拒(字幕 clip 只许移动/裁剪/音量静音)", () => {
    const edited = editWb(wb, (draft) => {
      const caption = draft.tracks.flatMap((track) => track.clips).find((clip) => clip.id === "wbc_cur-sub-01")!;
      caption.props.text = "改过的字幕";
    });
    expectReject(edited, "text 被改");
  });
  it("适配方式(fit)被拒", () => {
    const edited = editWb(pristine(), (draft) => { wbClip(draft, "cur-clip-01").props.fit = "contain"; });
    expectReject(edited, "fit 被改");
  });
  it("跨轨移动被拒", () => {
    const edited = editWb(pristine(), (draft) => {
      const from = draft.tracks.find((track) => track.clips.some((clip) => clip.id === "wbc_cur-clip-01"))!;
      const to = draft.tracks.find((track) => track.clips.some((clip) => clip.id === "wbc_cur-voice-01"))!;
      const clip = from.clips.find((candidate) => candidate.id === "wbc_cur-clip-01")!;
      from.clips = from.clips.filter((candidate) => candidate.id !== clip.id);
      to.clips.push(clip);
    });
    expectReject(edited, "跨轨移动");
  });
  it("新增轨被拒", () => {
    const edited = editWb(wb, (draft) => { draft.tracks.unshift({ id: "wbt_new", name: "新轨", clips: [] }); });
    expectReject(edited, "增删轨");
  });
  it("外来片段被拒", () => {
    const edited = editWb(pristine(), (draft) => {
      draft.tracks[1].clips.push({ ...wbClip(draft, "cur-clip-01"), id: "wbc_not-in-base", label: "外来" });
    });
    expectReject(edited, "不是本章基线片段");
  });
  it("白名单外素材的新增被拒", () => {
    const edited = editWb(pristine(), (draft) => {
      draft.tracks[0].clips.push({
        id: "wb-new-out", cardId: "video-clip", start: 0, duration: 30, inOffset: 0,
        speed: 1, opacity: 1, scale: 1, x: 0, y: 0,
        props: { file: "http://127.0.0.1:19527/m/not-in-whitelist", muted: false, volume: 1, fit: "cover" },
        label: "白名单外",
      });
    });
    expectReject(edited, "不在本章白名单内");
  });
  it("新增字幕卡被拒(白名单只含镜头与音频)", () => {
    const edited = editWb(pristine(), (draft) => {
      draft.tracks[0].clips.push({
        id: "wb-new-cap", cardId: "inkpress-caption", start: 0, duration: 30, inOffset: 0,
        speed: 1, opacity: 1, scale: 1, x: 0, y: 0,
        props: { text: "新字幕", volume: 0, muted: true },
        label: "新字幕",
      });
    });
    expectReject(edited, "白名单只含镜头与音频素材");
  });
  it("forward:storyboardImage/未登记素材 fail-closed 且逐件点名(不半开)", () => {
    const imageBase = buildLegacy2026ChapterSample({ id: "image-sample", now: NOW });
    imageBase.clips[0] = {
      ...imageBase.clips[0],
      source: { kind: "storyboardImage", path: "/assets/chapter-001/shot-01.png", evidence: { storyboardId: "sb-1" } },
    };
    const result = forwardProject(imageBase, MEDIA.filter((entry) => entry.url !== MEDIA[0].url));
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.message).toContain("storyboardImage");
    expect(result.message).toContain("不可译");
    // 未登记素材同样点名
    const result2 = forwardProject(buildLegacy2026ChapterSample({ id: "unmapped", now: NOW }), []);
    expect(result2.success).toBe(false);
    if (result2.success) return;
    expect(result2.message).toContain("不在本章白名单内");
  });
});

// ── 1201 P6 第四轮定谳:生产接线形态回归 ──────────────────────────────────────
// 此前本件 MEDIA 是手拼假白名单,与样本 clip 路径靠人对齐——测试世界里白名单永远是对的,
// 从未暴露「生产里 buildWorkbenchMediaWhitelist 零调用、mediaUrls 恒 []」(装机 19 处全拒)。
// 本组把生产接线形态钉进测试世界:白名单由基线工程导出(逐字内联主进程纯函数逻辑;
// 主进程件顶层依赖 Electron,此处不可 import),不再手拼。
function whitelistFrom(chapterProject: ChapterProject, chapterAudio: Array<Record<string, unknown>> = []) {
  const entries: Array<{ path: string; url: string; kind: "video" | "audio"; label: string }> = [];
  const seen = new Set<string>();
  for (const clip of chapterProject.clips) {
    const src = clip.source as { path?: string; kind?: string };
    if (!src.path || seen.has(src.path)) continue;
    const kind = src.kind === "audio" ? "audio" : "video";
    seen.add(src.path);
    entries.push({ path: src.path, url: "", kind, label: clip.name });
  }
  for (const binding of chapterAudio) {
    const src = String(binding.src ?? "");
    if (!src || seen.has(src)) continue;
    seen.add(src);
    entries.push({ path: src, url: "", kind: "audio", label: String(binding.label ?? "") });
  }
  return entries;
}

describe("P6 生产接线回归(1201):白名单由基线工程导出,空白名单=整程拒", () => {
  it("手拼 MEDIA 与导出白名单的 path 集合一致(假白名单不再靠人对齐)", () => {
    for (const base of [buildCurrentContractSample({ id: "pw-current", now: NOW }), buildLegacy2026ChapterSample({ id: "pw-legacy", now: NOW })]) {
      const derived = new Set(whitelistFrom(base).map((e) => e.path));
      const hand = new Set(MEDIA.map((e) => e.path).filter((p) => base.clips.some((c) => (c.source as { path?: string }).path === p)));
      expect([...derived].sort()).toEqual([...hand].sort());
    }
  });

  it("空白名单:前向整程拒、可读报出不可译处数(=装机第四轮实读形态)", () => {
    const base = buildCurrentContractSample({ id: "pw-current", now: NOW });
    const result = forwardProject(base, []);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.message).toMatch(/不可译/);
  });

  it("导出白名单(capability URL 回填后):前向成功,且每个视频/音频片段的 file 都是白名单 url", () => {
    const base = buildCurrentContractSample({ id: "pw-current", now: NOW });
    const mediaUrls = whitelistFrom(base).map((e, i) => ({ ...e, url: `http://127.0.0.1:19527/derived/${i}` }));
    const result = forwardProject(base, mediaUrls);
    expect(result.success).toBe(true);
    if (result.success) {
      const urls = new Set(mediaUrls.map((e) => e.url));
      let mediaClips = 0;
      for (const track of result.project.tracks) {
        for (const clip of track.clips ?? []) {
          if (clip.cardId === "video-clip" || clip.cardId === "audio-clip") {
            mediaClips += 1;
            expect(urls.has((clip.props as { file: string }).file)).toBe(true);
          }
        }
      }
      expect(mediaClips).toBeGreaterThan(0);
    }
  });
});
