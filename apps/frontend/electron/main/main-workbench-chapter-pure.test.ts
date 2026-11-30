/**
 * 工作台宿主件·纯判定与状态变换的单测(第四期 P3;AC-P3 ④ 宿主半边机器例)。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   electron/main/main-workbench-chapter-pure.test.ts
 * 钉面:
 *  - resolveWorkbenchSaveConflict:基线过期→拒绝(可读信息);一致→null;
 *    无存盘工程(stored undefined)与基线 0 对齐;
 *  - applyWorkbenchSaveProject:create(revision=1 首存)/update(revision 连续+
 *    身份一致+当前章节工程三守卫);冲突分支不产生写入(纯函数——不返回新 state);
 *    同 saveId 幂等在 sidecar 取件即摘除面(test_bridge_actions)。
 */
import { describe, expect, it } from "vitest";
import {
  applyWorkbenchSaveProject,
  resolveWorkbenchSaveConflict,
} from "./main-workbench-chapter-pure";
import { validateEditingProject } from "../../lib/studio/editing/validation";
import { buildLegacy2026ChapterSample } from "../../lib/studio/workbench-chapter/samples";
import type { EditingProjectV1 } from "../../types/editing";

const base = buildLegacy2026ChapterSample({ id: "host-test", now: 1_764_500_000_000 }) as unknown as EditingProjectV1;
const bumped = { ...base, revision: 2 } as EditingProjectV1;

describe("resolveWorkbenchSaveConflict(AC-P3 ④ 前半:基线过期机器例)", () => {
  it("存盘当前 revision(4)≠ 打开基线(3)→ 拒,可读信息含双方值与『未写入』", () => {
    const conflict = resolveWorkbenchSaveConflict(4, 3);
    expect(conflict).not.toBeNull();
    expect(conflict).toContain("4");
    expect(conflict).toContain("3");
    expect(conflict).toContain("未写入");
  });
  it("存盘当前 revision == 基线 → 放行(null)", () => {
    expect(resolveWorkbenchSaveConflict(3, 3)).toBeNull();
  });
  it("无存盘工程(undefined)与基线 0 对齐(首存)", () => {
    expect(resolveWorkbenchSaveConflict(undefined, 0)).toBeNull();
    expect(resolveWorkbenchSaveConflict(undefined, 1)).not.toBeNull();
  });
});

describe("applyWorkbenchSaveProject(create/update 分支)", () => {
  const validate = (value: unknown) => validateEditingProject(value);

  it("create:文件无此工程时 revision 必须=1(非 1 拒)", () => {
    const state = { editingProjects: {}, currentEditingProjectIdByEpisode: {} };
    expect(() => applyWorkbenchSaveProject(state, { ...base, revision: 2 }, validate)).toThrow("revision 必须为 1");
    const next = applyWorkbenchSaveProject(state, base, validate) as {
      editingProjects: Record<string, unknown>;
      currentEditingProjectIdByEpisode: Record<string, string>;
    };
    expect(next.editingProjects[base.id]).toEqual(base);
    expect(next.currentEditingProjectIdByEpisode[base.episodeId]).toBe(base.id);
  });

  it("update:revision 连续(stored+1)才收;跳号拒", () => {
    const state = { editingProjects: { [base.id]: base }, currentEditingProjectIdByEpisode: { [base.episodeId]: base.id } };
    const next = applyWorkbenchSaveProject(state, bumped, validate) as {
      editingProjects: Record<string, unknown>;
    };
    expect(next.editingProjects[base.id]).toEqual(bumped);
    expect(() => applyWorkbenchSaveProject(state, { ...base, revision: 5 }, validate))
      .toThrow("基线 revision 不连续");
  });

  it("update:身份不一致拒(工程体与既有工程的项目/章错位)", () => {
    const state = { editingProjects: { [base.id]: base }, currentEditingProjectIdByEpisode: { [base.episodeId]: base.id } };
    const foreign = { ...bumped, projectId: "proj-other" };
    expect(() => applyWorkbenchSaveProject(state, foreign, validate)).toThrow("项目/章节不一致");
  });

  it("update:目标不是当前章节工程拒(current 指向别的工程 id)", () => {
    const other = { ...base, id: "other-project" };
    const state = {
      editingProjects: { [base.id]: base, [other.id]: other },
      currentEditingProjectIdByEpisode: { [base.episodeId]: other.id },
    };
    expect(() => applyWorkbenchSaveProject(state, bumped, validate)).toThrow("不是当前章节工程");
  });
});
