import fs from "node:fs";
import path from "node:path";
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { assertStudioWorkflowPathMutationAllowed, hasProtectedStudioWorkflowProjects, physicalMutationTarget, resolveStudioWorkflowProjectPath, studioWorkflowMutationLayout, studioWorkflowProjectKey, type StudioWorkflowProjectGate } from "../../storage/studio-workflow-project-gate";
import { assertStudioWorkflowJournalSettled } from "../../storage/studio-workflow-save-journal";
import { probeStudioWorkflowReadPath } from "../../storage/studio-workflow-read-window";
import { withFileStorageMutationLocks } from "../../storage/storage-mutation-locks";
import { requireStudioWorkflowMainOwner } from "./studio-workflow-owner";
import {
  applyStoreLayoutScope,
  createProjectFileUrl,
  parseProjectFileUrl,
  redirectProjectScopedKey,
  resolveProjectFileUrl,
  resolveProjectOrAssetFileUrl,
  resolveProjectScopedFilePath,
} from "../../storage/storage-paths";

type ProjectFileWriteBinaryPayload = {
  projectId: string;
  relativePath: string;
  bytes: ArrayBuffer | Uint8Array;
};

type ProjectFileSaveImagePayload = {
  projectId: string;
  relativePath: string;
  source: string;
};

type ProjectFileMovePayload = {
  projectId: string;
  fromRelative: string;
  toRelative: string;
  replaceExisting?: boolean;
};

type ProjectFileDeletePayload = {
  projectId: string;
  relativePath: string;
};

type RegisterProjectFileIpcHandlersContext = {
  getDataDir: () => string;
  getAssetsRoot: () => string;
  readImageSource: (source: string) => Promise<{ buffer: Buffer; mimeType: string }>;
  getMimeType: (filePath: string) => string;
  studioWorkflowProjectGate?: StudioWorkflowProjectGate;
  getWindow?: () => BrowserWindow | null | undefined;
};

/** Hard size cap for project-file-read-text preview: refuse files larger than this. */
const PREVIEW_HARD_LIMIT = 2 * 1024 * 1024; // 2MB
/** Soft truncation limit (in BYTES) for project-file-read-text preview. */
const PREVIEW_SOFT_LIMIT = 256 * 1024; // 256KB
/** raw 读取硬上限(台账专用):16MB,约 2000 条超长中文 prompt 序列化的 7 倍裕量 */
const RAW_HARD_LIMIT = 16 * 1024 * 1024;

function resolveProjectTextFilePath(dataRoot: string, key: string) {
  const normalizedKey = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalizedKey || normalizedKey.includes("../") || normalizedKey.includes("..\\")) {
    throw new Error("Invalid project file key");
  }

  // `_p/{pid}/` 虚拟键与 file-storage 通道同规则重定向（外部位置直达项目目录、
  // legacy userData/_p 回退）+ store 布局 v1（白名单段收进 <项目根>/store/）——
  // 08-18 修复：文本通道此前漏接 store 布局，studio-workflow/README.md 会落旧位置
  const scope = applyStoreLayoutScope(dataRoot, redirectProjectScopedKey(dataRoot, normalizedKey));
  const targetPath = path.resolve(scope.root, scope.rest);
  const normalizedRoot = path.resolve(scope.root);
  if (targetPath !== normalizedRoot && !targetPath.startsWith(normalizedRoot + path.sep)) {
    throw new Error("Project file key escapes storage root");
  }
  return targetPath;
}

function toProjectFileBuffer(bytes: ArrayBuffer | Uint8Array) {
  return Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
}

export function registerProjectFileIpcHandlers({
  getDataDir,
  getAssetsRoot,
  readImageSource,
  getMimeType,
  studioWorkflowProjectGate: gate,
  getWindow,
}: RegisterProjectFileIpcHandlersContext) {
  const requireOwner = (event: IpcMainInvokeEvent) => {
    if (!getWindow) throw new Error("Main-window owner provider is required");
    return requireStudioWorkflowMainOwner(event, getWindow);
  };
  /**
   * `create`: this operation creates missing ancestors before writing, so an absent default-location project gets its root created (exclusively) by the gate.
   * Non-mutating calls are reads: a read queued behind another access of a not-yet-created project
   * survives the first write that creates it instead of failing admission.
   */
  const withProjectPaths = async <T>(event: IpcMainInvokeEvent, projectId: string, relativePaths: string[], mutation: boolean, action: (paths: string[], assertCurrent: () => void) => Promise<T> | T, create = false): Promise<T> => {
    if (!gate) return action(relativePaths.map((relative) => resolveProjectScopedFilePath(getDataDir(), projectId, relative)), () => undefined);
    const owner = requireOwner(event);
    // Validate logical targets before registration reads, layout probes or media reads.
    for (const relative of relativePaths) {
      studioWorkflowProjectKey(`_p/${projectId}/${relative}`);
      if (mutation) assertStudioWorkflowPathMutationAllowed(gate, projectId, relative);
    }
    return gate.withProject(projectId, (project) => {
      if (!owner.isCurrent()) throw new Error("Main-window owner changed before project file access");
      for (const relative of relativePaths) if (mutation) assertStudioWorkflowPathMutationAllowed(gate, projectId, relative);
      const paths = relativePaths.map((relative) => resolveStudioWorkflowProjectPath(project, relative));
      const layout = studioWorkflowMutationLayout(project);
      const assertCurrent = () => {
        if (!owner.isCurrent()) throw new Error("Main-window owner changed while awaiting project file access");
        const current = gate.admit(projectId);
        if (current.root !== project.root || current.identity !== project.identity) throw new Error("Project registration changed while awaiting project file access");
        assertStudioWorkflowJournalSettled(current.root, projectId);
        if (probeStudioWorkflowReadPath(path.join(current.root, ".artifact-delete-journal.json")) !== null) throw new Error("Artifact deletion journal blocks project file access");
        if (studioWorkflowMutationLayout(current) !== layout) throw new Error("Project store layout changed while awaiting project file access");
        relativePaths.forEach((relative, index) => {
          if (mutation) assertStudioWorkflowPathMutationAllowed(gate, projectId, relative);
          if (resolveStudioWorkflowProjectPath(current, relative) !== paths[index]) throw new Error("Project file path changed while awaiting project file access");
        });
      };
      return mutation ? withFileStorageMutationLocks(paths, () => {
        assertCurrent();
        return action(paths, assertCurrent);
      }) : action(paths, assertCurrent);
    }, () => { if (!owner.isCurrent()) throw new Error("Main-window owner changed while awaiting project access"); }, { create, readOnly: !mutation });
  };
  const withTextPath = async <T>(event: IpcMainInvokeEvent, key: string, action: (paths: string[], assertCurrent: () => void) => Promise<T> | T, create = false): Promise<T> => {
    if (!gate) return action([resolveProjectTextFilePath(getDataDir(), key)], () => undefined);
    const owner = requireOwner(event);
    if (key === "_p" && hasProtectedStudioWorkflowProjects()) throw new Error("Protected project ancestor mutation is forbidden");
    const scope = studioWorkflowProjectKey(key);
    if (scope) return withProjectPaths(event, scope.projectId, [scope.relativePath], true, action, create);
    if (!owner.isCurrent()) throw new Error("Main-window owner changed");
    const dataRoot = getDataDir();
    gate.assertUnscopedMutationAllowed(dataRoot, key);
    const target = resolveProjectTextFilePath(dataRoot, key);
    const physicalTarget = physicalMutationTarget(target);
    const assertCurrent = () => {
      if (!owner.isCurrent()) throw new Error("Main-window owner changed while awaiting text file access");
      if (getDataDir() !== dataRoot) throw new Error("Storage data root changed while awaiting text file access");
      gate.assertUnscopedMutationAllowed(dataRoot, key);
      const current = resolveProjectTextFilePath(dataRoot, key);
      if (current !== target || physicalMutationTarget(current) !== physicalTarget) throw new Error("Unscoped text file path changed while awaiting text file access");
    };
    return withFileStorageMutationLocks([target], () => {
      assertCurrent();
      return action([target], assertCurrent);
    });
  };
  const withUrlPath = async <T>(event: IpcMainInvokeEvent, url: string, assetAllowed: boolean, action: (paths: string[]) => Promise<T> | T): Promise<T> => {
    if (!gate) return action([assetAllowed ? resolveProjectOrAssetFileUrl(getDataDir(), getAssetsRoot(), url) : resolveProjectFileUrl(getDataDir(), url)]);
    const owner = requireOwner(event);
    const parsed = parseProjectFileUrl(url);
    if (parsed) return withProjectPaths(event, parsed.projectId, [parsed.relativePath], false, action);
    if (!assetAllowed || !owner.isCurrent()) throw new Error("Invalid project file URL or changed owner");
    return action([resolveProjectOrAssetFileUrl(getDataDir(), getAssetsRoot(), url)]);
  };
  const writeProjectBinaryFile = async (
    payload: Omit<ProjectFileWriteBinaryPayload, "bytes">,
    buffer: Buffer,
    filePath: string,
  ) => {
    if (buffer.length === 0) {
      return { success: false, error: "项目文件为空" };
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(filePath, buffer);
    return {
      success: true,
      url: createProjectFileUrl(payload.projectId, payload.relativePath),
      filePath,
      size: buffer.length,
    };
  };

  ipcMain.handle("project-file-write-text", async (event, key: string, value: string) => {
    try {
      return await withTextPath(event, key, async ([target], assertCurrent) => {
      const filePath = target!;
      assertCurrent();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(filePath, value, "utf-8");
      return { success: true, filePath };
      }, true);
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("project-file-write-binary", async (event, payload: ProjectFileWriteBinaryPayload) => {
    try {
      return await withProjectPaths(event, payload.projectId, [payload.relativePath], true, async ([target], assertCurrent) => {
      assertCurrent();
      return await writeProjectBinaryFile(payload, toProjectFileBuffer(payload.bytes), target!);
      }, true);
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("project-file-save-image", async (event, payload: ProjectFileSaveImagePayload) => {
    try {
      const owner = gate ? requireOwner(event) : undefined;
      return await withProjectPaths(event, payload.projectId, [payload.relativePath], true, async ([target], assertCurrent) => {
      const { buffer } = await readImageSource(payload.source);
      if (owner && !owner.isCurrent()) throw new Error("Main-window owner changed during image source read");
      assertCurrent();
      return await writeProjectBinaryFile(payload, buffer, target!);
      }, true);
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // 同项目内移动/改名(目录或文件),供产物中心「章节整理」等迁移场景使用。
  // 双路径均经 resolveProjectScopedFilePath 遏制校验;同盘 rename 不复制数据。
  ipcMain.handle("project-file-move", async (event, payload: ProjectFileMovePayload) => {
    try {
      return await withProjectPaths(event, payload.projectId, [payload.fromRelative, payload.toRelative], true, ([from, to], assertCurrent) => {
      assertCurrent();
      const fromPath = from!;
      const toPath = to!;
      if (!fs.existsSync(fromPath)) {
        return { success: false, error: "源路径不存在" };
      }
      if (fs.existsSync(toPath) && payload.replaceExisting !== true) {
        // 缺省或 false 保持拒绝覆盖;仅 replaceExisting:true 显式启用普通文件原子替换。
        return { success: false, error: "目标路径已存在" };
      }
      if (payload.replaceExisting === true) {
        const source = fs.lstatSync(fromPath);
        const target = fs.lstatSync(toPath, { throwIfNoEntry: false });
        if (!source.isFile() || (target && !target.isFile())) {
          return { success: false, error: "仅支持普通文件替换" };
        }
      }
      fs.mkdirSync(path.dirname(toPath), { recursive: true });
      fs.renameSync(fromPath, toPath);
      return { success: true, url: createProjectFileUrl(payload.projectId, payload.toRelative) };
      });
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // 删除项目内单个文件(生成记录「清理完毕」链的物理删除通道)。
  // 仅文件:rm 不带 recursive,目录必然 reject=天然防呆;force=true 对
  // 已不存在的文件幂等成功(手动清理过/重复删除均不报错)。
  ipcMain.handle("project-file-delete", async (event, payload: ProjectFileDeletePayload) => {
    try {
      return await withProjectPaths(event, payload.projectId, [payload.relativePath], true, async ([target], assertCurrent) => {
      assertCurrent();
      const filePath = target!;
      await fs.promises.rm(filePath, { force: true });
      return { success: true };
      });
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("project-file-read-base64", async (event, projectFileUrl: string) => {
    try {
      return await withUrlPath(event, projectFileUrl, true, async ([target]) => {
      // 双 scheme(09-09 阶段2 批3):project-file:// 项目树 + asset-file:// 资产树
      const filePath = target!;
      const data = await fs.promises.readFile(filePath);
      return {
        success: true,
        base64: `data:${getMimeType(filePath)};base64,${data.toString("base64")}`,
        mimeType: getMimeType(filePath),
        size: data.length,
      };
      });
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Read a (small, text) project file as UTF-8 for in-app content preview.
  // Guards: hard size cap (2MB), soft truncation (256KB) with a truncated flag,
  // and a NUL-byte heuristic to refuse binary content. The containment check
  // inside resolveProjectScopedFilePath already prevents path escape.
  // payload.raw=true 走台账专用通道:16MB 上限替代 2MB、免 256KB 截断与 NUL
  // 预检(自家写入的 JSON 可信)——2000 条长中文 prompt 序列化可超 2MB,
  // 预览通道读不到会让台账追加侧误判「无台账」而清光历史(09-04 挂账根修)。
  ipcMain.handle("project-file-read-text", async (
    event,
    payload: { projectId: string; relativePath: string; raw?: boolean },
  ) => {
    try {
      return await withProjectPaths(event, payload.projectId, [payload.relativePath], false, async ([target]) => {
      const filePath = target!;
      const stat = await fs.promises.stat(filePath);
      if (stat.size > (payload.raw ? RAW_HARD_LIMIT : PREVIEW_HARD_LIMIT)) {
        return {
          success: false,
          error: payload.raw ? "文件过大(超过 16MB)" : "文件过大(超过 2MB),请使用外部编辑器打开",
        };
      }
      const data = await fs.promises.readFile(filePath);
      if (payload.raw) {
        return {
          success: true,
          text: data.toString("utf-8"),
          size: stat.size,
          mimeType: getMimeType(filePath),
          truncated: false,
        };
      }
      if (data.length > 0 && data.includes(0x00)) {
        return { success: false, error: "文件包含二进制内容,无法预览" };
      }
      // Truncate by BYTES so the "256KB" cap (and the UI text) matches
      // stat.size semantics. Slicing the Buffer at a UTF-8 boundary then
      // decoding is surrogate-safe: a partial multi-byte sequence decodes to
      // a replacement char at most, never a lone UTF-16 surrogate.
      const truncated = data.length > PREVIEW_SOFT_LIMIT;
      const fullText = (truncated ? data.subarray(0, PREVIEW_SOFT_LIMIT) : data).toString("utf-8");
      return {
        success: true,
        text: fullText,
        size: stat.size,
        mimeType: getMimeType(filePath),
        truncated,
      };
      });
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // 项目技能目录列举:供手册目录合并发现 <项目根>/skills 下的手册文件(项目侧真源)。
  // 只列文件、限 skills/ 前缀、深度与数量封顶,复用 resolveProjectScopedFilePath 的项目根包含校验。
  ipcMain.handle("project-file-list", async (
    event,
    payload: { projectId: string; relativePath: string },
  ) => {
    try {
      return await withProjectPaths(event, payload.projectId, [payload.relativePath], false, async ([target]) => {
      const dirPath = target!;
      const stat = await fs.promises.stat(dirPath).catch(() => null);
      if (!stat?.isDirectory()) {
        return { success: true, files: [] as string[] };
      }
      const files: string[] = [];
      const queue: string[] = [dirPath];
      let visited = 0;
      while (queue.length > 0 && files.length < 2000 && visited < 4000) {
        const current = queue.shift()!;
        visited += 1;
        const entries = await fs.promises.readdir(current, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith(".") || entry.name === "__MACOSX" || entry.name === "node_modules") continue;
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) {
            queue.push(full);
          } else if (entry.isFile()) {
            files.push(path.relative(dirPath, full).replace(/\\/g, "/"));
          }
        }
      }
      return { success: true, files };
      });
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("project-file-get-absolute-path", async (event, projectFileUrl: string) => {
    try {
      return await withUrlPath(event, projectFileUrl, false, ([target]) => {
      const filePath = target!;
      return fs.existsSync(filePath) ? filePath : null;
      });
    } catch {
      return null;
    }
  });

  ipcMain.handle("project-file-remove-text", async (event, key: string) => {
    try {
      return await withTextPath(event, key, async ([target], assertCurrent) => {
      assertCurrent();
      const filePath = target!;
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
      return { success: true };
      });
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}
