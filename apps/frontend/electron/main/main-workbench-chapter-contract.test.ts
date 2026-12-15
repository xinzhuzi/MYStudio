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
import { beforeEach, describe, expect, it, vi } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(HERE, "main-workbench-chapter.ts"), "utf8");

// ── F-4(1202 晚整改):R8 IPC 白名单/分发的行为例(此前零测试)──────────────────
// 本件其余各段是源码串契约;这一段走真注册面:mock electron 只为拿住 ipcMain.handle 注册的
// 处理器,处理器本体=真 main-workbench-chapter 的 validateActionPayload + handleWorkbenchBridgeAction。
// 唯一被替换的是 ./main-final-video(其行为另有 main-final-video.test.ts 整件):记下分发实参。
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  app: { getPath: vi.fn(() => "/tmp/x"), getName: vi.fn(() => "x"), isReady: vi.fn(() => true), on: vi.fn(), whenReady: vi.fn(async () => undefined) },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}));
vi.mock("./main-final-video", () => ({ handleFinalVideoOpen: vi.fn(), prewarmFinalVideo: vi.fn() }));

import { ipcMain } from "electron";
import { handleFinalVideoOpen, prewarmFinalVideo } from "./main-final-video";
import { registerWorkbenchChapterIpcHandlers } from "./main-workbench-chapter";

type BridgeActionHandler = (event: unknown, payload: unknown) => Promise<unknown>;
const WORKBENCH_CHANNEL = "comfy-workbench:bridge-action";

/** 经真注册面取处理器(ipcMain.handle 的注册实参,不是手写替身) */
function registeredHandler(): BridgeActionHandler {
  registerWorkbenchChapterIpcHandlers();
  const call = vi.mocked(ipcMain.handle).mock.calls.find(([channel]) => channel === WORKBENCH_CHANNEL);
  expect(call, `IPC 通道 ${WORKBENCH_CHANNEL} 须被注册`).toBeDefined();
  return call![1] as BridgeActionHandler;
}

describe("F-4 R8 IPC 白名单/分发(行为例;1202 晚整改:此前零测试)", () => {
  const origin = { originProjectId: "project-a", originEpisodeId: "chapter-001" };

  beforeEach(() => {
    vi.mocked(ipcMain.handle).mockClear();
    vi.mocked(handleFinalVideoOpen).mockReset();
    vi.mocked(handleFinalVideoOpen).mockResolvedValue({ ok: true, message: "" });
    vi.mocked(prewarmFinalVideo).mockReset();
    vi.mocked(prewarmFinalVideo).mockReturnValue({ ok: true, message: "" });
  });

  it("注册面:单通道 comfy-workbench:bridge-action 经 ipcMain.handle 注册(不另起 R8 专用通道)", () => {
    const handler = registeredHandler();
    expect(typeof handler).toBe("function");
    const channels = vi.mocked(ipcMain.handle).mock.calls.map(([channel]) => channel);
    expect(channels.filter((channel) => channel.includes("final-video"))).toEqual([]);
  });

  it("final-video-open 收:分发到 handleFinalVideoOpen,来源项目/章与 note=requestId 原样透传,回执原样回 IPC 调用方", async () => {
    const handler = registeredHandler();
    const reply = await handler({}, { kind: "final-video-open", note: "req-7f3a", ...origin });
    expect(vi.mocked(handleFinalVideoOpen).mock.calls).toEqual([["project-a", "chapter-001", "req-7f3a"]]);
    expect(reply).toEqual({ ok: true, message: "" });
  });

  // 1215 预看成片首开提速:宿主在画布装好后发一次预读(同一通道,不另起)
  it("final-video-prewarm 收:分发到 prewarmFinalVideo,只带来源项目/章(note 不参与),回执原样回;不碰打开那条链", async () => {
    const handler = registeredHandler();
    const reply = await handler({}, { kind: "final-video-prewarm", note: "", ...origin });
    expect(vi.mocked(prewarmFinalVideo).mock.calls).toEqual([["project-a", "chapter-001"]]);
    expect(reply).toEqual({ ok: true, message: "" });
    expect(vi.mocked(handleFinalVideoOpen)).not.toHaveBeenCalled();
    // 宿主件抛错(参数非法/运行时未装配)=原样拒绝到 IPC 调用方,不吞成成功
    vi.mocked(prewarmFinalVideo).mockImplementationOnce(() => { throw new Error("章 id 非法"); });
    await expect(handler({}, { kind: "final-video-prewarm", note: "", ...origin })).rejects.toThrow(/章 id 非法/);
  });

  it("final-video-open 缺 note=空串透传(不传 undefined);宿主件抛错=原样拒绝到 IPC 调用方(不吞成成功)", async () => {
    const handler = registeredHandler();
    await handler({}, { kind: "final-video-open", ...origin });
    expect(vi.mocked(handleFinalVideoOpen).mock.calls).toEqual([["project-a", "chapter-001", ""]]);
    vi.mocked(handleFinalVideoOpen).mockRejectedValueOnce(new Error("预看成片桥动作缺来源项目/requestId"));
    await expect(handler({}, { kind: "final-video-open", ...origin })).rejects.toThrow(/缺来源项目\/requestId/);
  });

  it("未知 kind 仍拒:IPC 白名单外的 kind(含合法桥 kind 与形近名)一律「工作台桥动作未知」,不分发", async () => {
    const handler = registeredHandler();
    for (const kind of ["final-video-close", "final-video", "finalvideo-prewarm", "storyboard-review", "workbench-open-studio", "open-final-video", "", "__proto__"]) {
      await expect(handler({}, { kind, note: "x", ...origin }), `kind=${JSON.stringify(kind)}`).rejects.toThrow(/工作台桥动作未知/);
    }
    expect(vi.mocked(handleFinalVideoOpen)).not.toHaveBeenCalled();
    expect(vi.mocked(prewarmFinalVideo)).not.toHaveBeenCalled();
  });

  it("缺来源项目/章节=拒;非对象载荷=拒;均不分发", async () => {
    const handler = registeredHandler();
    await expect(handler({}, { kind: "final-video-open", note: "x", originProjectId: "  ", originEpisodeId: "chapter-001" }))
      .rejects.toThrow(/缺来源项目\/章节/);
    await expect(handler({}, { kind: "final-video-open", note: "x", originProjectId: "project-a" }))
      .rejects.toThrow(/缺来源项目\/章节/);
    for (const bad of [null, undefined, "final-video-open", 7]) {
      await expect(handler({}, bad), `payload=${String(bad)}`).rejects.toThrow(/载荷必须是对象/);
    }
    expect(vi.mocked(handleFinalVideoOpen)).not.toHaveBeenCalled();
  });

  it("白名单闭合(源码钉):IPC 只收 workbench-open/workbench-save/workbench-export/final-video-open/final-video-prewarm 五 kind;分发实参=打开(来源项目,章,note)、预读(来源项目,章)", () => {
    expect(src).toMatch(/kind !== "workbench-open" && kind !== "workbench-save" && kind !== "workbench-export"\s*&& kind !== "final-video-open" && kind !== "final-video-prewarm"\) throw new Error\(`工作台桥动作未知: \$\{kind\}`\)/);
    expect(src).toContain("return handleFinalVideoOpen(input.originProjectId, input.originEpisodeId, input.note);");
    expect(src).toContain("return prewarmFinalVideo(input.originProjectId, input.originEpisodeId);");
  });
});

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
  it("U-P6-1(a) 片段素材盘上缺失=可读拒:附会话前逐条核片段素材,缺失则把拒答清单发布到上下文暂存后返回,不附会话不暂存上下文", () => {
    const fnAt = src.indexOf("export async function handleWorkbenchOpen");
    expect(fnAt).toBeGreaterThan(-1);
    const body = src.slice(fnAt, src.indexOf("\n}\n", fnAt) + 3);
    const checkAt = body.indexOf("assertWorkbenchMediaPresent(");
    const attachAt = body.indexOf("await attachWorkbenchMediaSession(context");
    const stashAt = body.indexOf('sidecarFetch("/comfy/bridge/workbench/context"');
    expect(checkAt, "附会话前须核素材盘上存在").toBeGreaterThan(-1);
    // 硬拒口径只对片段素材(章共享音频缺件=逐条降级,见 缺口 A)
    expect(body).toContain("assertWorkbenchMediaPresent(buildWorkbenchMediaWhitelist(context.chapterProject, []))");
    expect(attachAt).toBeGreaterThan(checkAt);
    expect(stashAt, "成功上下文的暂存在附会话之后").toBeGreaterThan(attachAt);
    // 核不过即返回可读拒,不抛裸 IPC 串;且拒答清单先发布到暂存(loader 轮询取→页面空态)
    const reject = body.slice(checkAt, attachAt);
    expect(reject).toContain("await publish(missingMedia, context.chapterProject);");
    expect(reject).toMatch(/return \{ ok: false, message: missingMedia \};/);
    // 核函数本体:逐条 stat,缺失项逐条列出(镜头名+路径),汇总可读
    const fnAt2 = src.indexOf("function assertWorkbenchMediaPresent");
    expect(fnAt2).toBeGreaterThan(-1);
    const fnBody = src.slice(fnAt2, src.indexOf("\n}\n", fnAt2) + 3);
    expect(fnBody).toMatch(/fs\.stat\(/);
    expect(fnBody).toContain("await stat(entry.path)");
    expect(fnBody).toMatch(/文件不存在/);
    expect(fnBody).toContain("entry.label");
    expect(fnBody).toContain("entry.path");
  });
  it("buildWorkbenchMediaWhitelist 至少有一处非定义调用点", () => {
    const uses = [...src.matchAll(/buildWorkbenchMediaWhitelist\(/g)].map((m) => m.index ?? -1);
    expect(uses.length).toBeGreaterThanOrEqual(2);
  });
});

describe("缺口 A·章共享音频接线(1201:refreshWorkbenchChapterAudio 零调用,chapterAudio 恒空;chapter-001 manifest 5 条 sharedAudioBindings 从未进工作台)", () => {
  const fnBody = (name: string): string => {
    const fnAt = src.indexOf(`function ${name}(`);
    expect(fnAt, `${name} 在案`).toBeGreaterThan(-1);
    return src.slice(fnAt, src.indexOf("\n}\n", fnAt) + 3);
  };
  const openBody = (): string => {
    const fnAt = src.indexOf("export async function handleWorkbenchOpen");
    expect(fnAt).toBeGreaterThan(-1);
    return src.slice(fnAt, src.indexOf("\n}\n", fnAt) + 3);
  };

  it("handleWorkbenchOpen 把章 manifest 的 sharedAudioBindings 填进 context.chapterAudio,且先于 buildWorkbenchMediaWhitelist(音频才进白名单、同会话登记 capability URL)", () => {
    const body = openBody();
    const audioAt = body.indexOf("context.chapterAudio = await readWorkbenchChapterAudio(");
    const fillAt = body.indexOf("context.mediaUrls = buildWorkbenchMediaWhitelist(");
    expect(audioAt, "须在 open 流程里填 chapterAudio(此前恒 [],manifest 里的章共享音频从未进上下文)").toBeGreaterThan(-1);
    expect(fillAt, "白名单在 chapterAudio 填好之后才建").toBeGreaterThan(audioAt);
    // 白名单的音频实参须是 context.chapterAudio(不是字面空数组)
    expect(body).toContain("buildWorkbenchMediaWhitelist(context.chapterProject, context.chapterAudio)");
  });

  it("读入走仓内既有 manifest 读取/校验链:路径同 RemotionChapterManifestService(remotion/chapters/<章>.json)、结构校验=validateRemotionChapterManifestV2、映射=lib/workbench-chapter/chapter-audio", () => {
    expect(src).toContain(
      'import { validateRemotionChapterManifestV2 } from "../../lib/studio/remotion/remotion-manifest-validation";',
    );
    expect(src).toContain(
      'import { mapChapterAudioBindings } from "../../lib/studio/workbench-chapter/chapter-audio";',
    );
    const reader = fnBody("readWorkbenchChapterAudio");
    expect(reader).toContain("validateRemotionChapterManifestV2(");
    expect(reader).toContain(".sharedAudioBindings");
    expect(reader).toContain("mapChapterAudioBindings(");
    // 项目/章不符的 manifest 当作不存在(不把别章的音频塞进本章)
    expect(reader).toMatch(/projectId !== projectId/);
    expect(reader).toMatch(/chapterId !== episodeId/);
    const file = fnBody("readChapterManifestFile");
    expect(file).toContain('"remotion", "chapters"');
    expect(file).toContain("assertInsideRoot(");
    expect(file).toContain("fs.readFile(");
    // 相对路径 → 绝对路径须经含根校验(realpath 级),逃逸即抛→该条跳过
    expect(reader).toContain("assertInsideRoot(");
    expect(reader).toContain("path.resolve(projectRoot, relativePath)");
  });

  it("fail-soft:缺 manifest / 字段缺失 / JSON 坏 / 校验不过 → 空数组不抛(读函数整体 try/catch,缺失分支 return [];读文件缺件回 undefined)", () => {
    const reader = fnBody("readWorkbenchChapterAudio");
    expect(reader).toMatch(/^function readWorkbenchChapterAudio\([\s\S]*\btry \{/);
    expect(reader).toMatch(/catch \(error\) \{[\s\S]*return \[\];/);
    expect(reader).toContain("if (!raw) return [];");
    expect(reader).toContain("if (!validated.success) return [];");
    expect(reader).toContain("return [];");
    const file = fnBody("readChapterManifestFile");
    expect(file).toMatch(/code === "ENOENT"\) return undefined;/);
  });

  it("缺件口径二分(评审修订):片段素材缺件=硬拒;章共享音频缺件=逐条降级(剔除+可读提示)不拒开;注释与之一致", () => {
    for (const name of ["readWorkbenchChapterAudio", "readChapterManifestFile"]) {
      const body = fnBody(name);
      expect(body, `${name} 不得写盘/建会话/推暂存`).not.toMatch(/writeFile|appendFile|mkdir|\.rename\(|createSession|\.listen\(|sidecarFetch\(/);
    }
    const body = openBody();
    // 片段素材:只核片段白名单(不含章音频),缺件硬拒
    expect(body).toContain("assertWorkbenchMediaPresent(buildWorkbenchMediaWhitelist(context.chapterProject, []))");
    // 章共享音频:缺件逐条剔除,不进白名单,回执 message 里可读提示;全文只剩这一处硬拒 return
    const pruneAt = body.indexOf("await pruneMissingChapterAudio(context.chapterAudio");
    expect(pruneAt, "章音频缺件逐条降级").toBeGreaterThan(-1);
    expect(body).toContain("章共享音频文件缺失,已跳过");
    expect([...body.matchAll(/return \{ ok: false, message:/g)]).toHaveLength(1);
    const prune = fnBody("pruneMissingChapterAudio");
    expect(prune).toContain("fs.stat(");
    expect(prune).toContain("entry.src");
    expect(prune).not.toMatch(/throw /);
    // 注释口径一致:reader 头注说清两层 fail-soft(校验不过=整批空;逐条跳过只针对映射层)
    const readerAt = src.indexOf("function readWorkbenchChapterAudio(");
    const readerDoc = src.slice(src.lastIndexOf("/**", readerAt), readerAt);
    expect(readerDoc).toContain("整批空");
    expect(readerDoc).toContain("逐条跳过只针对");
    expect(readerDoc).toContain("不让整章打不开");
    // 口径二分与行为一致:reader 自己不核盘上存在(缺件由 open 流程 pruneMissingChapterAudio 逐条降级)
    expect(fnBody("readWorkbenchChapterAudio")).not.toContain("fs.stat(");
  });

  it("refreshWorkbenchChapterAudio 已删(零调用;若被接会把无 src/label 的 raw binding 塞进 chapterAudio 并推暂存)", () => {
    expect(src).not.toContain("export async function refreshWorkbenchChapterAudio");
  });
});

describe("评审修订(P0)·open 结果经上下文暂存回:loader 的动作回包是 sidecar 入队回执,不是宿主结果", () => {
  const fnBody = (name: string): string => {
    const fnAt = src.indexOf(`function ${name}(`);
    expect(fnAt, `${name} 在案`).toBeGreaterThan(-1);
    return src.slice(fnAt, src.indexOf("\n}\n", fnAt) + 3);
  };
  const openBody = (): string => {
    const fnAt = src.indexOf("export async function handleWorkbenchOpen");
    expect(fnAt).toBeGreaterThan(-1);
    return src.slice(fnAt, src.indexOf("\n}\n", fnAt) + 3);
  };

  it("动作 note 即本次 openId:workbench-open 分支把 input.note 传给 handleWorkbenchOpen;取值面白名单(字母数字与少量符号)", () => {
    expect(src).toContain('return handleWorkbenchOpen(input.originProjectId, input.originEpisodeId, { openId: input.note });');
    const normalize = fnBody("normalizeOpenId");
    expect(normalize).toContain("OPEN_ID_RE.test(text)");
    expect(src).toMatch(/const OPEN_ID_RE = \/\^\[\\w\.-\]\{1,128\}\$\/;/);
  });

  it("成功上下文暂存带 openId(loader 只认本次 openId 的暂存;旧拒答/旧上下文不被首轮询误读)", () => {
    const body = openBody();
    expect(body).toContain('const reply = await sidecarFetch("/comfy/bridge/workbench/context", { method: "POST", body: { ...context, ...(openId ? { openId } : {}) } });');
  });

  it("宿主侧打开失败一律发布到暂存:拒答 / 上下文构建抛错 / 附会话抛错——载荷过 sidecar 形状校验(六必需键+章工程项目章一致+openFailed)", () => {
    const body = openBody();
    expect([...body.matchAll(/await publish\(/g)]).toHaveLength(3);
    expect(body).toContain("publishWorkbenchOpenFailure({ openId, projectId, episodeId, message, chapterProject });");
    // 构建抛错/附会话抛错:发布后仍上抛(渲染层 toast.error 照旧)
    expect([...body.matchAll(/await publish\([^\n]*\);\n\s*throw error;/g)]).toHaveLength(2);
    const publish = fnBody("publishWorkbenchOpenFailure");
    for (const key of ["originProjectId", "originEpisodeId", "baseRevision", "chapterProject", "mediaUrls", "updatedAt"]) {
      expect(publish, `sidecar stash_workbench_context 必需键 ${key}`).toContain(`${key}:`);
    }
    expect(publish).toContain("mediaUrls: []");
    expect(publish).toContain("openFailed: { message: input.message }");
    expect(publish).toContain("...(input.openId ? { openId: input.openId } : {})");
    expect(publish).toContain('sidecarFetch("/comfy/bridge/workbench/context"');
    // 发布失败不吞原结果:只记日志
    expect(publish).toMatch(/if \(reply\.status !== 200\) console\.error\(/);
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
    expect(exportSrc).toContain("mutateStudioWorkflowStore(");
  });
});
