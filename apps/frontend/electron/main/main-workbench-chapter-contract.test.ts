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

describe("P6 第四轮定谳·素材白名单接线(1201:buildWorkbenchMediaWhitelist 全仓零调用,mediaUrls 恒空)", () => {
  it("handleWorkbenchOpen 在附媒体会话前把白名单填进 context.mediaUrls", () => {
    const fnAt = src.indexOf("export async function handleWorkbenchOpen");
    expect(fnAt).toBeGreaterThan(-1);
    const body = src.slice(fnAt, src.indexOf("\n}\n", fnAt) + 3);
    const fillAt = body.indexOf("context.mediaUrls = buildWorkbenchMediaWhitelist(");
    const attachAt = body.indexOf("await attachWorkbenchMediaSession(context");
    expect(fillAt, "白名单必须被装配进上下文").toBeGreaterThan(-1);
    expect(attachAt, "白名单填充先于附会话(会话按白名单登记 capability URL)").toBeGreaterThan(fillAt);
  });
  it("U-P6-1(a) 素材盘上缺失=可读拒:附会话前逐条核存在,缺失则返回逐条清单且不附会话不暂存", () => {
    const fnAt = src.indexOf("export async function handleWorkbenchOpen");
    expect(fnAt).toBeGreaterThan(-1);
    const body = src.slice(fnAt, src.indexOf("\n}\n", fnAt) + 3);
    const checkAt = body.indexOf("assertWorkbenchMediaPresent(");
    const attachAt = body.indexOf("await attachWorkbenchMediaSession(context");
    const stashAt = body.indexOf('sidecarFetch("/comfy/bridge/workbench/context"');
    expect(checkAt, "附会话前须核素材盘上存在").toBeGreaterThan(-1);
    expect(attachAt).toBeGreaterThan(checkAt);
    expect(stashAt).toBeGreaterThan(attachAt);
    // 核不过即返回可读拒,不抛裸 IPC 串
    expect(body.slice(checkAt, attachAt)).toMatch(/return \{ ok: false, message:/);
    // 核函数本体:逐条 stat,缺失项逐条列出(镜头名+路径),汇总可读
    const fnAt2 = src.indexOf("function assertWorkbenchMediaPresent");
    expect(fnAt2).toBeGreaterThan(-1);
    const fnBody = src.slice(fnAt2, src.indexOf("\n}\n", fnAt2) + 3);
    expect(fnBody).toMatch(/fs\.stat\(/);
    expect(fnBody).toContain("await stat(entry.path)");
    expect(fnBody).toMatch(/素材缺失|盘上不存在/);
    expect(fnBody).toContain("entry.label");
    expect(fnBody).toContain("entry.path");
  });
  it("buildWorkbenchMediaWhitelist 至少有一处非定义调用点", () => {
    const uses = [...src.matchAll(/buildWorkbenchMediaWhitelist\(/g)].map((m) => m.index ?? -1);
    expect(uses.length).toBeGreaterThanOrEqual(2);
  });
});

describe("P6 装机验收·媒体桥装配(源码契约钉;1201 定谳:workbenchMedia 全仓无赋值点)", () => {
  const mainSrc = readFileSync(path.join(HERE, "main.ts"), "utf8");
  it("main.ts 构造工作台专用 MediaBridgeServer 并经 bindWorkbenchChapterRuntime 传入", () => {
    const bindAt = mainSrc.indexOf("bindWorkbenchChapterRuntime({");
    expect(bindAt).toBeGreaterThan(-1);
    const block = mainSrc.slice(bindAt, mainSrc.indexOf("})", bindAt) + 2);
    expect(block).toContain("media:");
    expect(mainSrc).toMatch(/const \w+[Mm]edia = new MediaBridgeServer\(\)/);
  });
  it("bindWorkbenchChapterRuntime 收 media 并赋模块级 workbenchMedia(无参默认保留现值)", () => {
    const bindAt = src.indexOf("export function bindWorkbenchChapterRuntime");
    expect(bindAt).toBeGreaterThan(-1);
    const bindBody = src.slice(bindAt, src.indexOf("\n}", bindAt) + 2);
    expect(bindBody).toContain("media?: MediaBridgeServer");
    expect(bindBody).toContain("workbenchMedia = deps.media ?? workbenchMedia");
  });
  it("handleWorkbenchOpen 的装配断言保持(缺桥仍 fail-closed)", () => {
    expect(src).toContain('if (!workbenchMedia) throw new Error("main-workbench-chapter 媒体桥未装配")');
  });
});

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
