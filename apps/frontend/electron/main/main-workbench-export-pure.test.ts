/**
 * 工作台导出·纯判定单测(第四期 P4;AC-P4 机器可测部分)。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   electron/main/main-workbench-export-pure.test.ts
 *
 * 钉面(任务档 prd.md 附「P4 导出」做法 1-6):
 *  - 前置清单(U3 豁免后的替代闸):任一项未满足 → ok=false 且汇总行逐项可读
 *    (名+信息都在),不静默失败;
 *  - 导出状态映射:队列 job → {state,progress,message,finalPath}(进 P3 上下文
 *    端点供页面轮询;结果环 message 200 字带不了进度);
 *  - 成片登记幂等(AC14「登记可查」):同一路径不重复追加;文案锚与
 *    studio-flow-data.ts parseExistingFinalExportPath 的正则逐字兼容。
 */
import { describe, expect, it } from "vitest";
import {
  buildExportChecklist,
  buildFinalExportRegistrationData,
  isTerminalExportStatus,
  nextExportStatus,
  shouldRegisterFinalExport,
  FINAL_EXPORT_LINE_PREFIX,
  type ExportChecklistItem,
} from "./main-workbench-export-pure";

const ok = (name: string): ExportChecklistItem => ({ name, ok: true, message: "通过" });
const fail = (name: string, message: string): ExportChecklistItem => ({ name, ok: false, message });

describe("buildExportChecklist(U3 豁免后的前置清单)", () => {
  it("四项全过 → ok=true,汇总=前置清单全部通过", () => {
    const result = buildExportChecklist([
      ok("① 本章工程已存盘"),
      ok("①b 工程可编译且全镜 current slot 成功且身份一致"),
      ok("②③④ 渲染运行时前置(Headless Shell/bundle manifest/章 manifest)"),
    ]);
    expect(result.ok).toBe(true);
    expect(result.summary).toBe("前置清单全部通过");
    expect(result.items).toHaveLength(3);
    expect(result.items.every((item) => item.message === "通过")).toBe(true);
  });

  it("任一项未满足 → ok=false,汇总逐项可读(名+信息),不静默", () => {
    const result = buildExportChecklist([
      ok("① 本章工程已存盘"),
      fail("①b 工程可编译且全镜 current slot 成功且身份一致", "镜 3 的 current slot 未成功"),
      ok("②③④ 渲染运行时前置(Headless Shell/bundle manifest/章 manifest)"),
    ]);
    expect(result.ok).toBe(false);
    expect(result.summary).toContain("1/3 项未满足");
    expect(result.summary).toContain("①b 工程可编译且全镜 current slot 成功且身份一致");
    expect(result.summary).toContain("镜 3 的 current slot 未成功");
    // 通过项也带「通过」标记,失败项信息原样
    expect(result.items.find((item) => item.name.startsWith("①b"))?.ok).toBe(false);
    expect(result.items.find((item) => item.name.startsWith("①b"))?.message).toBe("镜 3 的 current slot 未成功");
  });

  it("失败项缺信息时兜底「未满足」(绝不给出空说明)", () => {
    const result = buildExportChecklist([fail("④ 章 manifest 在", "")]);
    expect(result.ok).toBe(false);
    expect(result.summary).toContain("④ 章 manifest 在(未满足)");
  });
});

describe("nextExportStatus(队列 job → 导出状态)", () => {
  it("job 未取到(刚入队)→ queued + 入队信息", () => {
    expect(nextExportStatus({ job: null, jobId: "job-1", enqueuedMessage: "已入持久队列: job-1" })).toEqual({
      state: "queued", progress: 0, message: "已入持久队列: job-1",
    });
    expect(nextExportStatus({ job: null, jobId: "job-1" })).toMatchObject({ state: "queued", message: /job-1/ });
  });

  it("succeeded → progress=1 + finalPath(成片登记的输入)", () => {
    expect(nextExportStatus({ job: { status: "succeeded", progress: 1, outputPath: "/data/out.mp4" }, jobId: "j" })).toEqual({
      state: "succeeded", progress: 1, message: "成片渲染完成(已登记)", finalPath: "/data/out.mp4",
    });
  });

  it("failed → 终态 + 可读错误信息", () => {
    const status = nextExportStatus({
      job: { status: "failed", progress: 0.2, error: { message: "渲染进程崩溃" } },
      jobId: "j",
    });
    expect(status.state).toBe("failed");
    expect(status.message).toContain("渲染进程崩溃");
  });

  it("在途状态原样映射 running/queued + 进度", () => {
    expect(nextExportStatus({ job: { status: "running", progress: 0.4 }, jobId: "j" }))
      .toMatchObject({ state: "running", progress: 0.4 });
    expect(nextExportStatus({ job: { status: "queued", progress: 0 }, jobId: "j" }))
      .toMatchObject({ state: "queued", progress: 0 });
  });
});

describe("isTerminalExportStatus(轮询停止条件)", () => {
  it("succeeded/failed/rejected 终态;queued/running 在途", () => {
    for (const state of ["succeeded", "failed", "rejected"] as const) {
      expect(isTerminalExportStatus({ state, progress: 0, message: "" })).toBe(true);
    }
    for (const state of ["queued", "running"] as const) {
      expect(isTerminalExportStatus({ state, progress: 0, message: "" })).toBe(false);
    }
  });

  it("precheck-failed 不在宿主跟随轮询的终态里(该状态只出现在入队前,跟随轮询起点是已入队)", () => {
    // 页面侧轮询(工作台 loader EXPORT_TERMINAL_STATES)把 precheck-failed 当终态停止;
    // 宿主 followChapterJob 只在入队后启动,不会见到它——两处口径各按语境钉。
    expect(isTerminalExportStatus({ state: "precheck-failed", progress: 0, message: "" })).toBe(false);
  });
});

describe("成片登记(AC14 登记可查;幂等)", () => {
  const entry = (data: string, episodeId?: string, key = "productionPlan") => ({ key, episodeId, data });

  it("空记录 → 登记;同章同路径已有 → 不重复追加", () => {
    expect(shouldRegisterFinalExport([], "ch-1", "/data/out.mp4")).toBe(true);
    const same = [entry(buildFinalExportRegistrationData("/data/out.mp4"), "ch-1")];
    expect(shouldRegisterFinalExport(same, "ch-1", "/data/out.mp4")).toBe(false);
  });

  it("不同路径/不同章 → 各自登记;productionPlan 之外的 key 不算重复锚", () => {
    const existing = [entry(buildFinalExportRegistrationData("/data/old.mp4"), "ch-1")];
    expect(shouldRegisterFinalExport(existing, "ch-1", "/data/new.mp4")).toBe(true);
    expect(shouldRegisterFinalExport([entry(buildFinalExportRegistrationData("/data/out.mp4"), "ch-2")], "ch-1", "/data/out.mp4")).toBe(true);
    expect(shouldRegisterFinalExport([entry("其他内容", "ch-1", "directorPlan")], "ch-1", "/data/out.mp4")).toBe(true);
  });

  it("既有条目缺 episodeId(旧数据形态)按可归属处理,同路径不重复", () => {
    const legacy = [entry(buildFinalExportRegistrationData("/data/out.mp4"))];
    expect(shouldRegisterFinalExport(legacy, "ch-1", "/data/out.mp4")).toBe(false);
  });

  it("登记文案锚与 studio-flow-data parseExistingFinalExportPath 正则逐字兼容(读回闭环)", () => {
    expect(FINAL_EXPORT_LINE_PREFIX).toBe("本地成片输出: ");
    const data = buildFinalExportRegistrationData("/data/out.mp4");
    const parsed = data.match(/本地成片输出\s*:\s*(.+)/)?.[1]?.trim();
    expect(parsed).toBe("/data/out.mp4");
  });
});
