/**
 * 工作台宿主件·源码契约钉(第四期 P3 修订,AC-P3⑤ 收口)。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   electron/main/main-workbench-chapter-contract.test.ts
 *
 * 钉面(评审 1130:persistWorkbenchEditingRevision 此前只有注释自称唯一写入口,
 * 全前端测试件无一引用该符号——本钉以源码串契约把「唯一写入口」从注释升为机器例):
 *  - persistWorkbenchEditingRevision 的写必须整体落在 withFileStorageMutationLock
 *    (editingPath) 段内(章节数据存盘铁律:写入口唯一=宿主互斥锁段);
 *  - 该文件全件 fs.writeFile 只此一处且在锁段之内(工作台链内无旁路写);
 *  - handleWorkbenchSave 只经 persistWorkbenchEditingRevision 落盘(存盘动作不旁路);
 *  - main-workbench-export(导出完成回调)不得写 editing 路径(它只写 studio-workflow
 *    store 的成片登记,与章节数据两个面)。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(HERE, "main-workbench-chapter.ts"), "utf8");

describe("AC-P3⑤ 唯一写入口(源码契约钉)", () => {
  it("persistWorkbenchEditingRevision 存在,写整体落在 withFileStorageMutationLock(editingPath) 段内", () => {
    const fnAt = src.indexOf("export async function persistWorkbenchEditingRevision");
    expect(fnAt).toBeGreaterThan(-1);
    const nextDecl = src.indexOf("\nexport ", fnAt + 10);
    const body = src.slice(fnAt, nextDecl === -1 ? src.length : nextDecl);
    expect(body).toContain("withFileStorageMutationLock(editingPath");
    expect(body).toContain('resolveDataFilePath(');
    expect(body).toContain("`_p/${project.projectId}/editing`");
    expect(body).toContain("await fs.writeFile(temporaryPath");
    expect(body).toContain("await fs.rename(temporaryPath, editingPath)");
  });

  it("本件 fs.writeFile 只此一处,且落在锁调用之后(工作台链内无旁路写)", () => {
    const writeSites = [...src.matchAll(/await fs\.writeFile\(/g)].map((m) => m.index ?? -1);
    expect(writeSites).toHaveLength(1);
    const lockAt = src.indexOf("withFileStorageMutationLock(editingPath");
    expect(lockAt).toBeGreaterThan(-1);
    expect(writeSites[0]).toBeGreaterThan(lockAt);
    // 锁段之后再无第二个写原语(appendFile/cp/mkdir 递归写面等一概不认)
    expect(src).not.toContain("fs.appendFile(");
    expect(src).not.toContain("fs.cp(");
  });

  it("handleWorkbenchSave 只经 persistWorkbenchEditingRevision 落盘(存盘动作不旁路)", () => {
    expect(src).toContain("await persistWorkbenchEditingRevision(validated.value");
    // 互斥锁模块确实被 import(锁不是摆设)
    expect(src).toContain('import { withFileStorageMutationLock } from "../ipc/files/file-storage-ipc"');
  });

  it("导出完成回调(main-workbench-export)零 editing 写:成片登记只写 studio-workflow store", () => {
    const exportSrc = readFileSync(path.join(HERE, "main-workbench-export.ts"), "utf8");
    expect(exportSrc).not.toContain("/editing`");
    expect(exportSrc).not.toContain("withFileStorageMutationLock");
    expect(exportSrc).toContain("writeStudioWorkflowStore(");
  });
});
