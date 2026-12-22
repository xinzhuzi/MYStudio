// 2026-12-22 文件尺寸拆分:小说 slice 的来源守卫装配,从 studio-store.ts 外提,逐字搬移、行为不变。
// studio-store.ts 的创建器仍用这里返回的四件:守卫版 novelMirrors / loadChapterMirror、轻索引身份令牌表
// (slimNonActiveChapters 瘦身时延续身份要用)、按读代来源守卫的 novel slice 工厂。判「是不是当前来源」的
// 函数由 studio-store.ts 注入(它闭包着那里的读来源状态),本模块不读任何全局 store。
import type { StoreApi } from "zustand";
import type { NovelChapter } from "@/types/studio";
import type { StudioWorkflowReadSource } from "@/lib/storage/storage-project-sharded";
import { createNovelSliceActions } from "./novel-slice";
import {
  loadNovelChapterMirrorForActiveProject,
  removeNovelChapterMirrorsForActiveProject,
  syncNovelChapterMirrorsForActiveProject,
  syncSourceBibleMirrorForActiveProject,
} from "./studio-store-runtime";
import type { StudioWorkflowStore } from "./studio-store-types";

function syncNovelChapterMirrors(chapters: NovelChapter[]) {
  syncNovelChapterMirrorsForActiveProject(chapters);
}

function removeNovelChapterMirrors(chapters: NovelChapter[]) {
  removeNovelChapterMirrorsForActiveProject(chapters);
}

export function createSourceGuardedNovelSliceKit(
  set: StoreApi<StudioWorkflowStore>["setState"],
  get: () => StudioWorkflowStore,
  isCurrentStudioSource: (source: StudioWorkflowReadSource) => boolean,
) {
  const novelMirrors = {
    syncNovelChapterMirrors,
    removeNovelChapterMirrors,
    syncSourceBibleMirror: syncSourceBibleMirrorForActiveProject,
  };
  const loadChapterMirror = async (chapter: NovelChapter) => {
    // 1127 正文真源读回注入:读整份正文文件(novel/chapters/<章>.md,唯一真源)并解析,
    // 供 slice 按 design §1.1 与内存条目合并。注意:studio-workflow 章分片是工作区数据
    // (内容可被导演流程覆写为剧本稿),不是小说正文——正文真源恒为正文文件。
    // pid 缺失/读失败=fail-open 返回 null(loadNovelChapterMirror 内处理)。
    return loadNovelChapterMirrorForActiveProject(chapter);
  };
  // 弱身份只表示正文延续，不保留正文；瘦身与同正文轻索引元数据更新可继承。
  const chapterMirrorTokens = new WeakMap<NovelChapter, object>();
  // 每次调用独立捕获来源；同步订阅者可在任意 set 后切项目或开启新读代。
  const createSourceGuardedNovelSlice = (source: StudioWorkflowReadSource) => {
    const guardedSet: Parameters<typeof createNovelSliceActions>[0] = (update) => {
      if (!isCurrentStudioSource(source)) return;
      set((state) => {
        const patch = typeof update === "function" ? update(state) : update;
        // 必须在同步订阅通知前登记，内层重入不能被外层返回后的登记反盖。
        for (const chapter of patch.novelChapters ?? []) {
          if (chapterMirrorTokens.has(chapter)) continue;
          const previous = state.novelChapters.find((item) => item.id === chapter.id && item.index === chapter.index);
          // 仅函数更新可延续已有轻索引正文；重新导入的完整对象始终是新正文身份。
          const continuesSlimBody = typeof update === "function" && previous
            && typeof previous.sourceText !== "string" && typeof chapter.sourceText !== "string"
            && (chapter.sourceId ?? chapter.id) === (previous.sourceId ?? previous.id)
            && (chapter.revision ?? 1) === (previous.revision ?? 1)
            && chapter.title === previous.title && chapter.volume === previous.volume;
          const token = continuesSlimBody ? chapterMirrorTokens.get(previous) : undefined;
          chapterMirrorTokens.set(chapter, token ?? {});
        }
        return patch;
      });
    };
    const guardedGet: Parameters<typeof createNovelSliceActions>[1] = () => ({
      ...get(),
      // windowHook 经 get() 取得全 store action，不能绕过本次调用的来源守卫。
      slimNonActiveChapters: () => {
        if (!isCurrentStudioSource(source)) return false;
        return get().slimNonActiveChapters();
      },
    });
    const guardedMirrors: Parameters<typeof createNovelSliceActions>[2] = {
      syncNovelChapterMirrors: (chapters) => {
        for (const chapter of chapters) {
          if (!isCurrentStudioSource(source)) return;
          const current = get().novelChapters.find((item) => item.index === chapter.index && item.id === chapter.id);
          const token = chapterMirrorTokens.get(chapter);
          if (!current || !token || chapterMirrorTokens.get(current) !== token) continue;
          // 每次 sink 都可能同步重入；不能先过滤整批再交给内部循环。
          // 正文沿已证明的身份保留，事件/来源等元数据必须取当前轻索引（含显式清空）。
          const mirrorChapter = typeof current.sourceText === "string"
            ? current : { ...current, sourceText: chapter.sourceText };
          novelMirrors.syncNovelChapterMirrors([mirrorChapter]);
        }
      },
      removeNovelChapterMirrors: (chapters) => {
        for (const chapter of chapters) {
          if (!isCurrentStudioSource(source)) return;
          // 镜像文件按 index 命名；不同 id 恢复同一物理路径也不得删除。
          if (get().novelChapters.some((item) => item.index === chapter.index)) continue;
          novelMirrors.removeNovelChapterMirrors([chapter]);
        }
      },
      syncSourceBibleMirror: (text) => {
        if (isCurrentStudioSource(source) && get().sourceBible === text) novelMirrors.syncSourceBibleMirror(text);
      },
    };
    return createNovelSliceActions(guardedSet, guardedGet, guardedMirrors, loadChapterMirror);
  };
  return { novelMirrors, loadChapterMirror, chapterMirrorTokens, createSourceGuardedNovelSlice };
}
