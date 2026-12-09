// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import { create } from "zustand";
import type { ClipData, ProjectData, TrackData } from "./types";
import { uid } from "./types";
import { CARDS } from "./cards/registry";
import { clipDefaultsFor } from "./cards/types";
import { t } from "./i18n";

export { projectDuration } from "./types";

/** 并入版铁律(契约逐条钉:节点包 web/workbench-build.test.mjs C/D/E 段 + 包内行为例):
 *  - 工程只存在于内存。没有本章上下文时 project 为 null(App 显示空态与说明),不回落任何示例工程;
 *  - 不读、不写浏览器存储——章节数据只经应用存盘;
 *  - 载入本章工程的唯一入口是 setProject;没有工程时一切编辑都是空操作;
 *  - 只有保留卡闭集内的卡能进工程:闭集外的 cardId 建不出 clip,载入件含闭集外片段则整件拒收。 */

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export const findClip = (
  project: ProjectData | null,
  clipId: string,
): { track: TrackData; clip: ClipData } | null => {
  if (!project) return null;
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
};

/** 载入件校验(fail-closed):结构不对、或有任何片段的 cardId 不在保留卡闭集内,整件拒收并说明——
 *  绝不静默丢掉承载不了的片段后半开。 */
export const assertLoadable = (p: ProjectData): void => {
  if (
    !p ||
    typeof p !== "object" ||
    typeof p.name !== "string" ||
    typeof p.fps !== "number" ||
    typeof p.width !== "number" ||
    typeof p.height !== "number" ||
    !Array.isArray(p.tracks)
  ) {
    throw new Error(t("error.badProject"));
  }
  const unknown = new Set<string>();
  for (const track of p.tracks) {
    if (!track || typeof track !== "object" || typeof track.id !== "string" || !Array.isArray(track.clips)) {
      throw new Error(t("error.badProject"));
    }
    for (const clip of track.clips) {
      if (!clip || typeof clip !== "object" || typeof clip.id !== "string") {
        throw new Error(t("error.badProject"));
      }
      if (!CARDS[clip.cardId]) unknown.add(String(clip.cardId));
    }
  }
  if (unknown.size > 0) throw new Error(t("error.unknownCard", { ids: [...unknown].join(", ") }));
};

interface WorkbenchState {
  /** 本章工程;null = 没有本章上下文(空态) */
  project: ProjectData | null;
  selectedClipId: string | null;
  playhead: number;
  playing: boolean;
  pxPerFrame: number;
  past: ProjectData[];
  future: ProjectData[];

  /** 一次编辑手势开始前调用：压入撤销快照 */
  commit: () => void;
  undo: () => void;
  redo: () => void;

  /** 载入本章工程——并入版唯一入口(宿主的上下文管线调用)。可撤销。 */
  setProject: (p: ProjectData) => void;
  select: (id: string | null) => void;
  setPlayhead: (f: number) => void;
  setPlaying: (b: boolean) => void;
  setZoom: (pxPerFrame: number) => void;

  addTrack: () => void;
  removeTrack: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void;
  /** 拖拽排序：把轨道移到插入位 toIndex（按原数组下标：0 = 最上层，tracks.length = 最下层） */
  moveTrack: (trackId: string, toIndex: number) => void;

  addClip: (
    cardId: string,
    trackId?: string,
    at?: number,
    extra?: { props?: Record<string, unknown>; label?: string; duration?: number },
  ) => void;
  updateClip: (clipId: string, patch: Partial<ClipData>) => void;
  updateClipProps: (clipId: string, propPatch: Record<string, unknown>) => void;
  removeClip: (clipId: string) => void;
  splitClip: (clipId: string, atFrame: number) => void;
  duplicateClip: (clipId: string) => void;
  moveClipToTrack: (clipId: string, trackId: string) => void;
}

const mutateProject = (
  project: ProjectData,
  fn: (draft: ProjectData) => void,
): ProjectData => {
  const draft = clone(project);
  fn(draft);
  return draft;
};

export const useStore = create<WorkbenchState>((set, get) => {
  /** 没有本章上下文时一切编辑都是空操作:不建占位工程,不落示例数据 */
  const edit = (fn: (draft: ProjectData) => void) =>
    set((s) => (s.project ? { project: mutateProject(s.project, fn) } : s));

  return {
    project: null,
    selectedClipId: null,
    playhead: 0,
    playing: false,
    pxPerFrame: 2,
    past: [],
    future: [],

    commit: () =>
      set((s) =>
        s.project ? { past: [...s.past.slice(-49), clone(s.project)], future: [] } : s,
      ),

    undo: () =>
      set((s) => {
        if (!s.project || !s.past.length) return s;
        const prev = s.past[s.past.length - 1];
        return {
          project: prev,
          past: s.past.slice(0, -1),
          future: [clone(s.project), ...s.future.slice(0, 49)],
          selectedClipId: null,
        };
      }),

    redo: () =>
      set((s) => {
        if (!s.project || !s.future.length) return s;
        const next = s.future[0];
        return {
          project: next,
          past: [...s.past.slice(-49), clone(s.project)],
          future: s.future.slice(1),
          selectedClipId: null,
        };
      }),

    setProject: (p) => {
      assertLoadable(p);
      get().commit();
      set({ project: p, selectedClipId: null });
    },

    select: (id) => set({ selectedClipId: id }),
    setPlayhead: (f) => set({ playhead: Math.max(0, Math.round(f)) }),
    setPlaying: (b) => set({ playing: b }),
    setZoom: (pxPerFrame) =>
      set({ pxPerFrame: Math.min(10, Math.max(0.3, pxPerFrame)) }),

    addTrack: () => {
      get().commit();
      edit((d) => {
        d.tracks.unshift({ id: uid("track"), name: t("track.new", { n: d.tracks.length + 1 }), clips: [] });
      });
    },

    removeTrack: (trackId) => {
      get().commit();
      edit((d) => {
        d.tracks = d.tracks.filter((track) => track.id !== trackId);
      });
      set({ selectedClipId: null });
    },

    toggleTrackHidden: (trackId) => {
      get().commit();
      edit((d) => {
        const track = d.tracks.find((item) => item.id === trackId);
        if (track) track.hidden = !track.hidden;
      });
    },

    moveTrack: (trackId, toIndex) => {
      const tracks = get().project?.tracks;
      if (!tracks) return;
      const from = tracks.findIndex((track) => track.id === trackId);
      const to = Math.max(0, Math.min(tracks.length, Math.round(toIndex)));
      // 插到自己前面或紧跟自己后面 = 原位,不记撤销
      if (from < 0 || to === from || to === from + 1) return;
      get().commit();
      edit((d) => {
        const [track] = d.tracks.splice(from, 1);
        d.tracks.splice(to > from ? to - 1 : to, 0, track);
      });
    },

    addClip: (cardId, trackId, at, extra) => {
      const card = CARDS[cardId];
      if (!card) return;
      const project = get().project;
      if (!project) return;
      const trackIndex = trackId === undefined
        ? project.tracks.length - 1
        : project.tracks.findIndex((track) => track.id === trackId);
      if (trackIndex < 0) return;
      get().commit();
      const newId = uid("clip");
      const start = Math.max(0, Math.round(at ?? get().playhead));
      // 卡片按自己的 sourceFps 编排;工程 fps 不同时换算时长 + 反向变速,播放速度不变;
      // 媒体卡(realtime)只换算时长、不变速。extra.duration(素材给视频/音频的默认长度)与
      // durationInFrames 同口径,一并换算
      const { duration, speed } = clipDefaultsFor(card, project.fps, extra?.duration);
      edit((d) => {
        d.tracks[trackIndex].clips.push({
          id: newId,
          cardId,
          start,
          duration,
          inOffset: 0,
          speed,
          opacity: 1,
          scale: 1,
          x: 0,
          y: 0,
          props: extra?.props ?? {},
          label: extra?.label,
        });
      });
      set({ selectedClipId: newId });
    },

    updateClip: (clipId, patch) =>
      edit((d) => {
        const hit = findClip(d, clipId);
        if (hit) Object.assign(hit.clip, patch);
      }),

    updateClipProps: (clipId, propPatch) =>
      edit((d) => {
        const hit = findClip(d, clipId);
        if (hit) hit.clip.props = { ...hit.clip.props, ...propPatch };
      }),

    removeClip: (clipId) => {
      get().commit();
      edit((d) => {
        for (const track of d.tracks) track.clips = track.clips.filter((c) => c.id !== clipId);
      });
      set((s) => ({ selectedClipId: s.selectedClipId === clipId ? null : s.selectedClipId }));
    },

    splitClip: (clipId, atFrame) => {
      const hit = findClip(get().project, clipId);
      if (!hit) return;
      const { clip } = hit;
      const local = Math.round(atFrame - clip.start);
      if (local <= 0 || local >= clip.duration) return;
      get().commit();
      const rightId = uid("clip");
      edit((d) => {
        const h = findClip(d, clipId);
        if (!h) return;
        const left = h.clip;
        const right: ClipData = {
          ...clone(left),
          id: rightId,
          start: left.start + local,
          duration: left.duration - local,
          inOffset: left.inOffset + local * left.speed,
        };
        left.duration = local;
        h.track.clips.push(right);
      });
      set({ selectedClipId: rightId });
    },

    duplicateClip: (clipId) => {
      const hit = findClip(get().project, clipId);
      if (!hit) return;
      get().commit();
      const newId = uid("clip");
      edit((d) => {
        const h = findClip(d, clipId);
        if (!h) return;
        const copy: ClipData = {
          ...clone(h.clip),
          id: newId,
          start: h.clip.start + h.clip.duration,
        };
        h.track.clips.push(copy);
      });
      set({ selectedClipId: newId });
    },

    moveClipToTrack: (clipId, trackId) =>
      edit((d) => {
        const hit = findClip(d, clipId);
        const target = d.tracks.find((track) => track.id === trackId);
        if (!hit || !target || hit.track.id === trackId) return;
        hit.track.clips = hit.track.clips.filter((c) => c.id !== clipId);
        target.clips.push(hit.clip);
      }),
  };
});

/** 面板侧订阅本章工程。上下文缺席即抛错:面板只应在空态之外挂载,把关在 App。 */
export const useChapterProject = (): ProjectData => {
  const project = useStore((s) => s.project);
  if (!project) throw new Error("workbench: chapter project not loaded");
  return project;
};
