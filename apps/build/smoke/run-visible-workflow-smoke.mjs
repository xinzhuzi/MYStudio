import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { homedir, tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import {
  probeRunningInstances,
  resolvePrekillMode,
  terminateSpawnedApp,
} from "./smoke-process-lifecycle.mjs";
import {
  auditVisibleAutoVideo,
  auditVisibleFirstShotPreview,
  auditVisibleProductionCanvasVideo,
} from "./visible-workflow-auto-video-audit.mjs";
import {
  hasMYStudioForegroundViolation,
  sampleFrontmostApplication,
} from "./smoke-focus.mjs";
import { repairMissingCharacterThumbnails } from "./repair-cloned-assets.mjs";
import { copyReferencedWorkflowAssets } from "./workflow-project-clone-assets.mjs";
import {
  copyStudioWorkflowStoreDir,
  readStudioWorkflowStore,
  writeStudioWorkflowStore,
} from "../shared/studio-workflow-store.mjs";

const appBinCandidates = [
  process.env.MYSTUDIO_SMOKE_APP_BIN,
  resolve(
    process.cwd(),
    "release",
    "build",
    "mac-arm64",
    "mac-arm64",
    "漫影工作室.app",
    "Contents",
    "MacOS",
    "漫影工作室",
  ),
  resolve(
    process.cwd(),
    "release",
    "build",
    "mac-arm64",
    "漫影工作室.app",
    "Contents",
    "MacOS",
    "漫影工作室",
  ),
].filter(Boolean);
const appBin =
  appBinCandidates.find((candidate) => existsSync(candidate)) ??
  appBinCandidates[0];
const debugPort = Number(
  process.env.MYSTUDIO_SMOKE_DEBUG_PORT ||
    String(9400 + Math.floor(Math.random() * 400)),
);
const skipPrekill = process.env.MYSTUDIO_SMOKE_SKIP_PREKILL === "1";
// 10-15 R20(audit4-residuals):prekill 三态对齐 f5166c75——默认=探测实例在即
// 中止不盲杀;SKIP=跳过不杀(现行语义);FORCE=旧盲杀显式口。SKIP 优先于 FORCE。
const prekillForce = process.env.MYSTUDIO_SMOKE_PREKILL_FORCE === "1";
const runInBackground =
  process.argv.includes("--background") ||
  process.env.MYSTUDIO_SMOKE_BACKGROUND === "1";
const runMode = runInBackground ? "background" : "visible";
const defaultStepDelayMs = runInBackground ? 250 : 2500;
const stepDelayMs = Number(
  process.env.MYSTUDIO_SMOKE_STEP_DELAY_MS || defaultStepDelayMs,
);
const safeStepDelayMs = Number.isFinite(stepDelayMs)
  ? Math.max(0, stepDelayMs)
  : defaultStepDelayMs;
const appProcessName = "漫影工作室";
const runRealProject =
  process.argv.includes("--real-project") ||
  process.env.MYSTUDIO_WORKFLOW_REAL_PROJECT === "1";
const runChapterAutoVideo =
  process.argv.includes("--auto-video") ||
  process.env.MYSTUDIO_WORKFLOW_AUTO_VIDEO === "1";
const runFirstShotPreview = process.argv.includes("--first-shot-preview");
const runProductionCanvasVideo =
  process.argv.includes("--production-canvas-video") ||
  process.env.MYSTUDIO_WORKFLOW_PRODUCTION_CANVAS_VIDEO === "1";
const autoVideoTimeoutMs = Number(
  process.env.MYSTUDIO_AUTO_VIDEO_TIMEOUT_MS || 600_000,
);
const firstShotPreviewTimeoutMs = Number(
  process.env.MYSTUDIO_FIRST_SHOT_PREVIEW_TIMEOUT_MS || 600_000,
);
const productionCanvasVideoTimeoutMs = Number(
  process.env.MYSTUDIO_PRODUCTION_CANVAS_VIDEO_TIMEOUT_MS || 600_000,
);
if (runChapterAutoVideo && !runRealProject) {
  throw new Error("--auto-video requires --real-project or MYSTUDIO_WORKFLOW_REAL_PROJECT=1");
}
if (runFirstShotPreview && !runRealProject) {
  throw new Error("--first-shot-preview requires --real-project or MYSTUDIO_WORKFLOW_REAL_PROJECT=1");
}
if (runProductionCanvasVideo && !runRealProject) {
  throw new Error("--production-canvas-video requires --real-project or MYSTUDIO_WORKFLOW_REAL_PROJECT=1");
}
if (runFirstShotPreview && runChapterAutoVideo) {
  throw new Error("--first-shot-preview cannot be combined with --auto-video");
}
if (runProductionCanvasVideo && runChapterAutoVideo) {
  throw new Error("--production-canvas-video cannot be combined with --auto-video");
}
if (runProductionCanvasVideo && runFirstShotPreview) {
  throw new Error("--production-canvas-video cannot be combined with --first-shot-preview");
}
if (runChapterAutoVideo && (!Number.isFinite(autoVideoTimeoutMs) || autoVideoTimeoutMs <= 0)) {
  throw new Error("MYSTUDIO_AUTO_VIDEO_TIMEOUT_MS must be a positive number");
}
if (runFirstShotPreview && (!Number.isFinite(firstShotPreviewTimeoutMs) || firstShotPreviewTimeoutMs <= 0)) {
  throw new Error("MYSTUDIO_FIRST_SHOT_PREVIEW_TIMEOUT_MS must be a positive number");
}
if (runProductionCanvasVideo && (!Number.isFinite(productionCanvasVideoTimeoutMs) || productionCanvasVideoTimeoutMs <= 0)) {
  throw new Error("MYSTUDIO_PRODUCTION_CANVAS_VIDEO_TIMEOUT_MS must be a positive number");
}
const safeAutoVideoTimeoutMs = Number.isFinite(autoVideoTimeoutMs) && autoVideoTimeoutMs > 0
  ? Math.floor(autoVideoTimeoutMs)
  : 600_000;
const safeFirstShotPreviewTimeoutMs = Number.isFinite(firstShotPreviewTimeoutMs) && firstShotPreviewTimeoutMs > 0
  ? Math.floor(firstShotPreviewTimeoutMs)
  : 600_000;
const safeProductionCanvasVideoTimeoutMs = Number.isFinite(productionCanvasVideoTimeoutMs) && productionCanvasVideoTimeoutMs > 0
  ? Math.floor(productionCanvasVideoTimeoutMs)
  : 600_000;
const realProjectWorkflowBaseTimeoutMs = 180_000 + 20 * safeStepDelayMs;
const minimumWorkflowTimeoutMs = runRealProject
  ? runProductionCanvasVideo
    ? safeProductionCanvasVideoTimeoutMs + 182_000 + 23 * safeStepDelayMs
    : runFirstShotPreview
      ? safeFirstShotPreviewTimeoutMs + 192_000 + 22 * safeStepDelayMs
      : runChapterAutoVideo
        ? safeAutoVideoTimeoutMs + 187_000 + 22 * safeStepDelayMs
        : realProjectWorkflowBaseTimeoutMs
  : 120_000;
const workflowTimeoutOverrideMs = process.env.MYSTUDIO_VISIBLE_WORKFLOW_TIMEOUT_MS
  ? Number(process.env.MYSTUDIO_VISIBLE_WORKFLOW_TIMEOUT_MS)
  : minimumWorkflowTimeoutMs;
if (
  !Number.isFinite(workflowTimeoutOverrideMs) ||
  workflowTimeoutOverrideMs < minimumWorkflowTimeoutMs
) {
  throw new Error(
    `MYSTUDIO_VISIBLE_WORKFLOW_TIMEOUT_MS must be at least ${minimumWorkflowTimeoutMs}`,
  );
}
const safeWorkflowTimeoutMs = Math.floor(workflowTimeoutOverrideMs);
  const realProjectName = process.env.MYSTUDIO_SMOKE_PROJECT_NAME?.trim() || "";
  const realProjectChapterId = "chapter-001";
  const realProjectChapterTitle = process.env.MYSTUDIO_SMOKE_CHAPTER_TITLE?.trim() || null;
  const realProjectFirstShotProjectId = "49dce4c1-64b1-42de-85c2-9f266698aec0";
  const realProjectFirstShotId = "sb-chapter-001-001";
  const realProjectId = process.env.MYSTUDIO_PROJECT_ID?.trim() || null;
const realProjectSourceUserDataDir =
  process.env.MYSTUDIO_USER_DATA_DIR ||
  resolve(homedir(), "Library", "Application Support", appProcessName);
const realProjectSourceStorageBasePath =
  process.env.MYSTUDIO_STORAGE_BASE_PATH ||
  readStorageBasePathFromConfig(realProjectSourceUserDataDir) ||
  realProjectSourceUserDataDir;
const visibleRunReportPath =
  (runInBackground
    ? process.env.MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH
    : process.env.MYSTUDIO_VISIBLE_WORKFLOW_REPORT_PATH) ||
  resolve(
    process.cwd(),
    "output",
    "automation",
    runRealProject
      ? runInBackground
        ? "background-workflow-project-report.json"
        : "visible-workflow-project-report.json"
      : runInBackground
        ? "background-workflow-smoke-report.json"
        : "visible-workflow-smoke-report.json",
  );

if (!existsSync(appBin)) {
  console.error(
    `Packaged app was not found. Checked:\n${appBinCandidates.join("\n")}`,
  );
  process.exit(1);
}

function runOptional(command, args) {
  spawnSync(command, args, {
    cwd: process.cwd(),
    env: process.env,
    encoding: "utf8",
    stdio: "ignore",
  });
}

function stopExistingMYStudioInstances() {
  const prekillMode = resolvePrekillMode({ skipPrekill, prekillForce });
  if (prekillMode === "skip") {
    console.log("[visible-run] skipping pre-run MYStudio instance cleanup");
    return;
  }
  // 10-15 R20 三态守卫(f5166c75 对齐):默认=pgrep 探测实例在即中止,不再盲杀
  // 用户在驾实例(残留冒烟僵尸与用户实例不可区分,保守按实例在)。
  if (prekillMode === "guard") {
    if (probeRunningInstances().length > 0) {
      console.error(
        "[visible-run] 检测到漫影工作室实例正在运行,已中止(prekill 不再默认盲杀)。"
        + "请关闭 App 后重跑;若确认是残留冒烟僵尸,可设 "
        + "MYSTUDIO_SMOKE_SKIP_PREKILL=1 跳过 prekill,或 "
        + "MYSTUDIO_SMOKE_PREKILL_FORCE=1 显式清理。",
      );
      process.exit(1);
    }
    console.log("[visible-run] no running MYStudio instance detected; proceeding without prekill");
    return;
  }
  // FORCE=旧盲杀语义显式口:以下 legacy 清理逐字保留(build-scripts.test.ts 锁)。
  if (process.platform === "darwin") {
    runOptional("osascript", [
      "-e",
      'tell application id "com.my.manying-studio" to quit',
    ]);
  }
  for (const processName of [
    "漫影工作室",
    "漫影工作室 Helper",
    "manying-studio",
  ]) {
    runOptional("pkill", ["-x", processName]);
  }
  runOptional("pkill", ["-f", "漫影工作室.app/Contents"]);
  console.log("[visible-run] closed existing MYStudio instances before workflow run");
}

function prepareSmokeMedia() {
  if (runRealProject) return;
  const smokeMediaDir = resolve(userDataDir, "media");
  const smokeAudioPath = resolve(smokeMediaDir, "mystudio-smoke-voice.wav");
  const smokeVideoPath = resolve(smokeMediaDir, "mystudio-smoke-final.mp4");
  mkdirSync(smokeMediaDir, { recursive: true });
  rmSync(smokeAudioPath, { force: true });
  rmSync(smokeVideoPath, { force: true });

  const audio = spawnSync(
    "ffmpeg",
    [
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=24000:cl=mono",
      "-t",
      "0.2",
      "-acodec",
      "pcm_s16le",
      "-y",
      smokeAudioPath,
    ],
    { stdio: "ignore" },
  );
  if (audio.status !== 0 || !existsSync(smokeAudioPath)) {
    console.warn("[visible-run] failed to create smoke wav fixture");
  }

  const video = spawnSync(
    "ffmpeg",
    [
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=320x180:d=0.2",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-y",
      smokeVideoPath,
    ],
    { stdio: "ignore" },
  );
  if (video.status !== 0 || !existsSync(smokeVideoPath)) {
    console.warn("[visible-run] failed to create smoke mp4 fixture");
  }
}

function readJsonFile(filePath) {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function readStorageBasePathFromConfig(userDataDir) {
  const configPath = resolve(userDataDir, "storage-config.json");
  if (!existsSync(configPath)) return null;
  let config;
  try {
    config = readJsonFile(configPath);
  } catch {
    return null;
  }
  if (typeof config.basePath === "string" && config.basePath.trim()) {
    return resolve(config.basePath);
  }
  if (typeof config.projectPath === "string" && config.projectPath.trim()) {
    return dirname(resolve(config.projectPath));
  }
  return null;
}

function writeVisibleRunReport(report) {
  mkdirSync(dirname(visibleRunReportPath), { recursive: true });
  writeFileSync(
    visibleRunReportPath,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        command: runInBackground
          ? runRealProject
            ? runProductionCanvasVideo
              ? "npm run smoke:workflow:background:project -- --production-canvas-video"
              : runFirstShotPreview
                ? "npm run smoke:workflow:background:project -- --first-shot-preview"
                : runChapterAutoVideo
                  ? "npm run smoke:workflow:background:project -- --auto-video"
                  : "npm run smoke:workflow:background:project"
            : "npm run smoke:workflow:background"
          : runRealProject
            ? runProductionCanvasVideo
              ? "npm run smoke:workflow:run:project -- --production-canvas-video"
              : runFirstShotPreview
                ? "npm run smoke:workflow:run:project -- --first-shot-preview"
                : runChapterAutoVideo
                  ? "npm run smoke:workflow:run:project -- --auto-video"
                  : "npm run smoke:workflow:run:project"
            : "npm run smoke:workflow:run",
        reportPath: visibleRunReportPath,
        mode: runMode,
        ...report,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`[visible-run] report written ${visibleRunReportPath}`);
}

function copyIfExists(sourcePath, targetPath) {
  if (!existsSync(sourcePath)) return;
  mkdirSync(dirname(targetPath), { recursive: true });
  copyFileSync(sourcePath, targetPath);
}

function copyProjectDirectoryIfExists(sourcePath, targetPath) {
  if (!existsSync(sourcePath) || existsSync(targetPath)) return;
  mkdirSync(dirname(targetPath), { recursive: true });
  cpSync(sourcePath, targetPath, {
    recursive: true,
    dereference: true,
    preserveTimestamps: true,
  });
}

function copyInstalledRemotionCache(sourceUserDataDir, clonedUserDataDir) {
  const sourceRuntimePath = resolve(sourceUserDataDir, "remotion-runtime");
  const sourceCachePath = resolve(sourceRuntimePath, "node_modules", ".remotion");
  if (!existsSync(sourceRuntimePath) || !existsSync(sourceCachePath)) {
    throw new Error(`Installed Remotion cache was not found: ${sourceCachePath}`);
  }
  const sourceRuntimeRealPath = realpathSync(sourceRuntimePath);
  const sourceCacheRealPath = realpathSync(sourceCachePath);
  if (!sourceCacheRealPath.startsWith(`${sourceRuntimeRealPath}/`)) {
    throw new Error(`Installed Remotion cache escaped its runtime root: ${sourceCacheRealPath}`);
  }
  if (!statSync(sourceCacheRealPath).isDirectory()) {
    throw new Error(`Installed Remotion cache is not a directory: ${sourceCacheRealPath}`);
  }

  const clonedCachePath = resolve(
    clonedUserDataDir,
    "remotion-runtime",
    "node_modules",
    ".remotion",
  );
  if (existsSync(clonedCachePath)) {
    throw new Error(`Cloned Remotion cache already exists: ${clonedCachePath}`);
  }
  copyProjectDirectoryIfExists(sourceCacheRealPath, clonedCachePath);
  return {
    mode: "copy",
    sourceCachePath: sourceCacheRealPath,
    clonedCachePath,
  };
}

function readRealProjectRoleAssets() {
  const databasePath = resolve(realProjectSourceStorageBasePath, "assets", "assets.db");
  if (!existsSync(databasePath)) return [];
  const result = spawnSync(
    "sqlite3",
    [
      "-readonly",
      "-json",
      databasePath,
      "SELECT id, type, name, filePath FROM assets WHERE type = 'role'",
    ],
    { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(`Unable to read real-project role assets: ${String(result.stderr || "").trim()}`);
  }
  const output = String(result.stdout || "").trim();
  return output ? JSON.parse(output) : [];
}

function cloneRealProjectUserData() {
  const sourceProjectsDir = resolve(realProjectSourceStorageBasePath, "projects");
  const projectStorePath = resolve(sourceProjectsDir, "mystudio-project-store.json");
  if (!existsSync(projectStorePath)) {
    throw new Error(`Real project store was not found: ${projectStorePath}`);
  }

  const projectStore = readJsonFile(projectStorePath);
  const projects = projectStore?.state?.projects || [];
  const project =
    (realProjectId
      ? projects.find((candidate) => candidate.id === realProjectId)
      : null) ||
    (realProjectName
      ? projects.find((candidate) => String(candidate.name || "").includes(realProjectName))
      : null) ||
    (projects.length === 1 ? projects[0] : null);
  if (!project) {
    throw new Error(`目标项目未找到: ${projectStorePath}；请设置 MYSTUDIO_SMOKE_PROJECT_NAME 或 MYSTUDIO_PROJECT_ID`);
  }

  // 外部位置注册表（<userData>/project-locations.json）优先：道劫等注册项目实体在
  // 注册位置（如 IP/MA），userData/_p 下无数据；未注册才回退内部 _p 布局
  let projectDir = resolve(sourceProjectsDir, "_p", project.id);
  const locationsPath = resolve(realProjectSourceUserDataDir, "project-locations.json");
  if (existsSync(locationsPath)) {
    try {
      const locations = readJsonFile(locationsPath)?.locations || {};
      const registered = locations[project.id];
      if (typeof registered === "string" && existsSync(resolve(registered, "store", "studio-workflow", "manifest.json"))) {
        projectDir = registered;
      }
    } catch { /* 注册表损坏 → 回退内部 _p */ }
  }
  const workflowStorePath = resolve(projectDir, "studio-workflow-store.json");
  // 分片感知读取：store/studio-workflow/manifest.json 优先，旧单文件兜底
  const workflowStore = readStudioWorkflowStore(projectDir);
  if (!workflowStore) {
    throw new Error(`Real-project workflow store was not found: ${workflowStorePath}`);
  }

  const workflowState = workflowStore.state || {};
  const chapter = (workflowState.novelChapters || []).find(
    (candidate) => candidate.id === realProjectChapterId,
  );
  if (!chapter || (realProjectChapterTitle && chapter.title !== realProjectChapterTitle)) {
    throw new Error(
      `Chapter ${realProjectChapterId} was not found or had an unexpected title in ${workflowStorePath}`,
    );
  }
  const chapterStoryboards = (workflowState.storyboards || []).filter(
    (candidate) => candidate.episodeId === realProjectChapterId,
  );
  if (!(chapterStoryboards.length > 0)) {
    throw new Error(
      `Chapter ${realProjectChapterId} has no source storyboards in ${workflowStorePath}`,
    );
  }
  const firstStoryboard = chapterStoryboards
    .slice()
    .sort((left, right) => Number(left.index) - Number(right.index))[0];
  const firstShotRevision = Math.max(1, Number(firstStoryboard?.outputVersion) || 1);
  if (runFirstShotPreview && project.id !== realProjectFirstShotProjectId) {
    throw new Error(`First-shot preview requires project ${realProjectFirstShotProjectId}, received ${project.id}`);
  }
  if (runFirstShotPreview && (firstStoryboard?.index !== 1 || firstStoryboard?.id !== realProjectFirstShotId)) {
    throw new Error(`First storyboard identity is invalid: ${firstStoryboard?.id || "missing"}`);
  }
  const sourceDerivedPlans = (workflowState.scriptPlans || []).flatMap(
    (plan) => plan.derivedAssetPlan || [],
  );
  const sourceDerivedWorkflows = (workflowState.imageWorkflows || []).filter((graph) =>
    String(graph.id || "").startsWith("asset-flow-chapter-001"),
  );
  if (sourceDerivedPlans.length < 3 || sourceDerivedWorkflows.length < 3) {
    throw new Error(
      `Derived asset evidence is incomplete in ${workflowStorePath}: plans=${sourceDerivedPlans.length}, workflows=${sourceDerivedWorkflows.length}`,
    );
  }

  const clonedUserDataDir = mkdtempSync(resolve(tmpdir(), "mystudio-project-workflow-run-"));
  const clonedProjectsDir = resolve(clonedUserDataDir, "projects");
  const clonedProjectDir = resolve(clonedProjectsDir, "_p", project.id);
  mkdirSync(clonedProjectDir, { recursive: true });
  const remotionRuntimeReuse = (runFirstShotPreview || runProductionCanvasVideo)
    ? copyInstalledRemotionCache(realProjectSourceUserDataDir, clonedUserDataDir)
    : null;

  for (const fileName of [
    "mystudio-app-settings.json",
    "mystudio-media-store.json",
    "mystudio-project-store.json",
  ]) {
    copyIfExists(resolve(sourceProjectsDir, fileName), resolve(clonedProjectsDir, fileName));
  }

  // store 布局 v1 感知：注册外部项目各域 json 在 <root>/store/ 下；克隆目标保持平铺
  // （应用读侧 resolveStoreBase 会兼容无 store/ 的克隆布局）
  const storeLayoutSource = existsSync(resolve(projectDir, "store"));
  const storeFileSource = (name) => resolve(projectDir, storeLayoutSource ? "store" : "", `${name}.json`);
  for (const storeName of [
    "scenes",
    "sclass",
    "script",
    "characters",
    "props",
    "studio-workflow-store",
    "director",
    "media",
    "tts",
  ]) {
    copyIfExists(
      storeFileSource(storeName),
      resolve(clonedProjectDir, `${storeName}.json`),
    );
  }
  copyStudioWorkflowStoreDir(projectDir, clonedProjectDir);
  const sourceSkillsDir = resolve(projectDir, "skills");
  const clonedSkillsDir = resolve(clonedProjectDir, "skills");
  copyProjectDirectoryIfExists(sourceSkillsDir, clonedSkillsDir);

  // Patch cloned storyboards with sourceId/revision so chapter auto-video identity checks pass.
  // 克隆 store 可能是分片布局——读写均走分片感知入口，原布局按原布局写回。
  const clonedWorkflowStorePath = resolve(clonedProjectDir, "studio-workflow-store.json");
  const clonedWorkflowStore = readStudioWorkflowStore(clonedProjectDir);
  if (clonedWorkflowStore) {
    const state = clonedWorkflowStore.state || {};
    const storyboards = state.storyboards || [];
    if (storyboards.length > 0) {
      const chapterSourceId = chapter.sourceId || chapter.id;
      const chapterRevision = chapter.revision || 1;
      for (const storyboard of storyboards) {
        if (storyboard.sourceId === undefined || storyboard.sourceId === null) {
          storyboard.sourceId = chapterSourceId;
        }
        if (storyboard.revision === undefined || storyboard.revision === null) {
          storyboard.revision = chapterRevision;
        }
      }
      const nextRaw = JSON.stringify({
        state: { ...state, storyboards },
        version: clonedWorkflowStore.version,
      });
      if (clonedWorkflowStore.sharded) writeStudioWorkflowStore(clonedProjectDir, nextRaw);
      else writeFileSync(clonedWorkflowStorePath, nextRaw, "utf8");
    }
  }

  for (const storeName of ["scenes", "characters", "media"]) {
    copyIfExists(
      resolve(sourceProjectsDir, "_shared", `${storeName}.json`),
      resolve(clonedProjectsDir, "_shared", `${storeName}.json`),
    );
  }

  const assetReferenceRepairs = repairMissingCharacterThumbnails({
    characterStorePath: resolve(clonedProjectDir, "characters.json"),
    sourceAssetFilesRoot: resolve(realProjectSourceStorageBasePath, "assets", "files"),
    roleAssets: readRealProjectRoleAssets(),
  });

  const clonedResourceDocuments = [readStudioWorkflowStore(clonedProjectDir)?.state];
  for (const storeName of ["scenes", "sclass", "script", "characters", "props", "director", "media", "tts"]) {
    const storePath = resolve(clonedProjectDir, `${storeName}.json`);
    if (existsSync(storePath)) clonedResourceDocuments.push(readJsonFile(storePath));
  }
  for (const storeName of ["scenes", "characters", "media"]) {
    const sharedStorePath = resolve(clonedProjectsDir, "_shared", `${storeName}.json`);
    if (existsSync(sharedStorePath)) clonedResourceDocuments.push(readJsonFile(sharedStorePath));
  }
  const workflowResourceAssets = copyReferencedWorkflowAssets({
    documents: clonedResourceDocuments,
    cloneRoot: clonedUserDataDir,
    projectId: project.id,
    sourceProjectRoot: projectDir,
    sourceAssetsRoot: resolve(realProjectSourceStorageBasePath, "assets"),
    targetProjectRoot: clonedProjectDir,
    targetAssetsRoot: resolve(clonedUserDataDir, "assets"),
  });
  if (workflowResourceAssets.blocked.length > 0) {
    const reasons = workflowResourceAssets.blocked.map((item) => item.reason).join(", ");
    throw new Error(`Real-project resource clone blocked: ${reasons}`);
  }
  // 1129 AC11:盘上缺图的陈引用只报告不拦(数据侧现状,非克隆安全问题)
  if (workflowResourceAssets.missing.length > 0) {
    console.warn(
      `[real-project] 引用的资源在盘上缺失 ${workflowResourceAssets.missing.length} 条(存盘陈引用,已跳过,不拦冒烟)` +
        `;例:${workflowResourceAssets.missing.slice(0, 3).map((item) => item.reference).join(" | ")}`,
    );
  }

  const sourceExportsDir = resolve(projectDir, "exports");
  const clonedExportsDir = resolve(clonedProjectDir, "exports");
  copyProjectDirectoryIfExists(sourceExportsDir, clonedExportsDir);

  const sourceWorkflowImagesDir = resolve(projectDir, "workflow-images");
  const clonedWorkflowImagesDir = resolve(clonedProjectDir, "workflow-images");
  copyProjectDirectoryIfExists(sourceWorkflowImagesDir, clonedWorkflowImagesDir);

  return {
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    expectedStoryboards: chapterStoryboards.length,
    projectId: project.id,
    projectName: project.name,
    firstStoryboardId: firstStoryboard?.id || "",
    firstShotRevision,
    assetReferenceRepairs,
    workflowResourceAssets: {
      references: workflowResourceAssets.references.length,
      copied: workflowResourceAssets.copied.length,
      ignored: workflowResourceAssets.ignored.length,
    },
    remotionRuntimeReuse,
    sourceProjectsDir,
    userDataDir: clonedUserDataDir,
  };
}

function inspectClonedProjectData(userDataDir, projectId = realProjectId) {
  const projectDir = resolve(userDataDir, "projects", "_p", projectId);
  const storeDir = existsSync(resolve(projectDir, "store"))
    ? resolve(projectDir, "store")
    : projectDir;
  const workflowStore = readStudioWorkflowStore(projectDir);
  const workflowState = workflowStore?.state || {};
  const characters = existsSync(resolve(storeDir, "characters.json"))
    ? readJsonFile(resolve(storeDir, "characters.json")).state?.characters || []
    : [];
  const scenes = existsSync(resolve(storeDir, "scenes.json"))
    ? readJsonFile(resolve(storeDir, "scenes.json")).state?.scenes || []
    : [];
  const props = existsSync(resolve(storeDir, "props.json"))
    ? readJsonFile(resolve(storeDir, "props.json")).state?.items || []
    : [];
  const scriptPlans = (workflowState.scriptPlans || []).filter(
    (candidate) => !candidate.episodeId || candidate.episodeId === realProjectChapterId,
  );
  const derivedAssetPlan = scriptPlans.flatMap((plan) => plan.derivedAssetPlan || []);
  const derivedCharacterVariations = characters.flatMap((character) =>
    (character.variations || []).filter((variation) =>
      Boolean(variation.imageWorkflowId && variation.referenceImage),
    ),
  );
  const derivedScenes = scenes.filter((scene) =>
    Boolean(scene.parentSceneId && scene.imageWorkflowId && scene.referenceImage),
  );
  const derivedProps = props.filter((prop) =>
    Boolean(prop.parentId && prop.imageWorkflowId && prop.imageUrl),
  );
  const derivedImageWorkflows = (workflowState.imageWorkflows || []).filter((graph) =>
    String(graph.id || "").startsWith("asset-flow-chapter-001"),
  );
  const derivedImageWorkflowsReady = derivedImageWorkflows.filter((graph) =>
    (graph.nodes || []).some((node) => node.type === "reference" && node.imageUrl) &&
    (graph.nodes || []).some((node) => node.type === "generated" && node.resultUrl) &&
    (graph.edges || []).length > 0,
  );
  const chapterStoryboards = (workflowState.storyboards || []).filter(
    (candidate) => candidate.episodeId === realProjectChapterId,
  );
  const storyboardImageWorkflowIds = new Set(
    chapterStoryboards
      .flatMap((candidate) => [
        candidate.imageWorkflowId,
        candidate.mediaRef?.imageWorkflowId,
      ])
      .filter((workflowId) => typeof workflowId === "string" && workflowId.length > 0),
  );
  // 新布局允许仅在 graph.target.id 上保留分镜关联；将其纳入校验，避免
  // runner 因 storyboard.imageWorkflowId 历史字段缺失而漏掉合法工作流。
  for (const graph of workflowState.imageWorkflows || []) {
    const target = graph?.target;
    if (target?.kind !== "storyboard" || typeof target.id !== "string") continue;
    if (chapterStoryboards.some((storyboard) => storyboard.id === target.id)) {
      storyboardImageWorkflowIds.add(graph.id);
    }
  }
  const storyboardImageWorkflows = (workflowState.imageWorkflows || []).filter((graph) =>
    storyboardImageWorkflowIds.has(graph.id),
  );
  const storyboardImageWorkflowsReady = storyboardImageWorkflows.filter((graph) => {
    const referenceNodes = (graph.nodes || []).filter((node) => node.type === "reference" && node.imageUrl);
    const generatedNode = (graph.nodes || []).find((node) => node.type === "generated" && node.resultUrl);
    if (!generatedNode || referenceNodes.length === 0) return false;
    const edgeKeys = new Set((graph.edges || []).map((edge) => `${edge.source}->${edge.target}`));
    return referenceNodes.every((node) => edgeKeys.has(`${node.id}->${generatedNode.id}`));
  });
  const storyboardWorkflowIds = new Set(storyboardImageWorkflows.map((graph) => graph.id));
  const storyboardWorkflowStoryboardIds = new Set(
    storyboardImageWorkflows
      .map((graph) => graph?.target?.kind === "storyboard" ? graph.target.id : null)
      .filter((storyboardId) => typeof storyboardId === "string" && storyboardId.length > 0),
  );
  return {
    projectSkillsReady: existsSync(
      resolve(
        projectDir,
        "skills",
        "art_skills",
        "daojie_ink_guofeng",
        "art_prompt",
        "art_storyboard_video.md",
      ),
    ),
    storyboardsWithWorkflow: chapterStoryboards.filter((storyboard) =>
      Boolean(
        storyboard.imageWorkflowId ||
        storyboard.mediaRef?.imageWorkflowId ||
        storyboardWorkflowStoryboardIds.has(storyboard.id) ||
        storyboardWorkflowIds.has(`storyboard-flow-${storyboard.episodeId}-${String(storyboard.id || '').split('-').pop()}`),
      ),
    ).length,
    storyboardImageWorkflows: storyboardImageWorkflows.length,
    storyboardImageWorkflowsReady: storyboardImageWorkflowsReady.length,
    derivedAssetPlan: derivedAssetPlan.length,
    derivedAssets:
      derivedCharacterVariations.length + derivedScenes.length + derivedProps.length,
    derivedCharacterVariations: derivedCharacterVariations.length,
    derivedScenes: derivedScenes.length,
    derivedProps: derivedProps.length,
    derivedImageWorkflows: derivedImageWorkflows.length,
    derivedImageWorkflowsReady: derivedImageWorkflowsReady.length,
  };
}

const realProjectRun = runRealProject ? cloneRealProjectUserData() : null;
const userDataDir =
  realProjectRun?.userDataDir ||
  process.env.MYSTUDIO_SMOKE_USER_DATA_DIR ||
  mkdtempSync(resolve(tmpdir(), "mystudio-smoke-visible-run-"));

stopExistingMYStudioInstances();
prepareSmokeMedia();
const focusSamples = [];
if (runInBackground) {
  focusSamples.push(sampleFrontmostApplication("before app launch"));
}

function readJson(url) {
  return new Promise((resolveJson, reject) => {
    const req = http.get(url, (response) => {
      let data = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        data += chunk;
      });
      response.on("end", () => {
        try {
          resolveJson(JSON.parse(data));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on("error", reject);
  });
}

async function waitForPageTarget() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const targets = await readJson(`http://127.0.0.1:${debugPort}/json/list`);
      const page = Array.isArray(targets)
        ? targets.find((target) => target.type === "page")
        : null;
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      // Electron opens the debugging port after startup.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error("No Electron page target appeared on the debugging port.");
}

function bringAppToForeground(pid) {
  if (process.platform !== "darwin" || !pid) return;
  const script = `tell application "System Events" to set frontmost of first process whose unix id is ${pid} to true`;
  const result = spawnSync("osascript", ["-e", script], { stdio: "ignore" });
  if (result.status !== 0) {
    console.warn(
      "[visible-run] failed to bring app to foreground; macOS may require Automation or Accessibility permission",
    );
  }
}

function getFrontmostApplicationName() {
  if (process.platform !== "darwin") return "";
  const result = spawnSync(
    "osascript",
    [
      "-e",
      'tell application "System Events" to get name of first application process whose frontmost is true',
    ],
    { encoding: "utf8" },
  );
  return result.status === 0 ? result.stdout.trim() : "";
}

async function ensureAppIsForeground(pid, reason) {
  if (process.platform !== "darwin" || !pid) return "";
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    bringAppToForeground(pid);
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    const frontmostApp = getFrontmostApplicationName();
    if (frontmostApp === appProcessName) {
      console.log(`[visible-run] foreground ok: ${reason}`);
      return frontmostApp;
    }
  }
  const frontmostApp = getFrontmostApplicationName();
  console.warn(
    `[visible-run] app is not foreground after ${reason}: frontmostApp=${frontmostApp || "unknown"}`,
  );
  return frontmostApp;
}

function connectWebSocket(url) {
  return new Promise((resolveSocket, reject) => {
    const socket = new WebSocket(url);
    socket.addEventListener("open", () => resolveSocket(socket));
    socket.addEventListener("error", reject);
  });
}

function rejectPending(pending, reason) {
  for (const [, callback] of pending.entries()) {
    callback.reject(reason);
  }
  pending.clear();
}

function withTimeout(promise, label, timeoutMs = 120_000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function runVisibleWorkflow(pageTarget, childPid, focusSamples) {
  const socket = await connectWebSocket(pageTarget.webSocketDebuggerUrl);
  let messageId = 0;
  const pending = new Map();
  const runtimeProblems = [];

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.consoleAPICalled") {
      const text = (message.params?.args || [])
        .map((arg) => arg.value ?? arg.description ?? arg.unserializableValue)
        .filter((value) => typeof value === "string")
        .join(" ");
      if (text.startsWith("[visible-run]")) {
        if (text.includes("stage") && runInBackground) {
          focusSamples.push(sampleFrontmostApplication(text));
        }
        console.log(text);
      }
      if (message.params?.type === "error") {
        runtimeProblems.push(text || "consoleAPICalled error");
        console.error(`[visible-run] console.error ${text || "unknown"}`);
      }
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params?.exceptionDetails;
      const exceptionText =
        details?.exception?.description ||
        details?.exception?.value ||
        details?.text ||
        "Runtime.exceptionThrown";
      runtimeProblems.push(String(exceptionText));
      console.error(`[visible-run] Runtime.exceptionThrown ${exceptionText}`);
      return;
    }
    if (message.method === "Log.entryAdded") {
      const entry = message.params?.entry;
      if (entry?.level === "error") {
        const text = entry.text || "Log.entryAdded error";
        const detail = entry.url ? `${text} (${entry.url})` : text;
        runtimeProblems.push(String(detail));
        console.error(`[visible-run] Log.entryAdded ${detail}`);
      }
      return;
    }
    if (!message.id || !pending.has(message.id)) return;
    const callback = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) {
      callback.reject(new Error(JSON.stringify(message.error)));
    } else {
      callback.resolve(message.result);
    }
  });
  socket.addEventListener("close", () => {
    rejectPending(pending, new Error("CDP socket closed during visible workflow run"));
  });
  socket.addEventListener("error", () => {
    rejectPending(pending, new Error("CDP socket errored during visible workflow run"));
  });

  const send = (method, params = {}) =>
    new Promise((resolveResult, reject) => {
      const id = ++messageId;
      pending.set(id, { resolve: resolveResult, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  const samplePageFocus = async ({ requireVisibleAndFocused }) => {
    const attempts = requireVisibleAndFocused ? 8 : 1;
    let latestFocus = null;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const pageFocus = await send("Runtime.evaluate", {
        returnByValue: true,
        expression: `({
          windowVisibility: document.visibilityState,
          documentHasFocus: document.hasFocus(),
        })`,
      });
      if (pageFocus?.exceptionDetails) {
        const exception = pageFocus.exceptionDetails;
        const description =
          exception.exception?.description ||
          exception.exception?.value ||
          exception.text ||
          "visible workflow focus evaluation failed";
        throw new Error(String(description));
      }
      if (
        !pageFocus?.result ||
        !("value" in pageFocus.result) ||
        !pageFocus.result.value ||
        typeof pageFocus.result.value !== "object" ||
        typeof pageFocus.result.value.windowVisibility !== "string" ||
        typeof pageFocus.result.value.documentHasFocus !== "boolean"
      ) {
        throw new Error(
          `visible workflow focus evaluation returned no serializable value: ${JSON.stringify(pageFocus?.result ?? {})}`,
        );
      }
      latestFocus = pageFocus.result.value;
      if (
        !requireVisibleAndFocused ||
        (latestFocus.windowVisibility === "visible" && latestFocus.documentHasFocus)
      ) {
        return latestFocus;
      }
      if (attempt < attempts) {
        await new Promise((resolveWait) => setTimeout(resolveWait, 250));
      }
    }
    return latestFocus;
  };

  try {
    await send("Runtime.enable");
    await send("Log.enable");
    await send("Page.enable");
    if (!runInBackground) {
      await send("Page.bringToFront");
      await ensureAppIsForeground(childPid, "before workflow clicks");
    }
    const expression = runRealProject
      ? realProjectWorkflowExpression(
          safeStepDelayMs,
          realProjectRun,
          runChapterAutoVideo,
          safeAutoVideoTimeoutMs,
          runFirstShotPreview,
          safeFirstShotPreviewTimeoutMs,
          runProductionCanvasVideo,
          safeProductionCanvasVideoTimeoutMs,
          !runInBackground,
        )
      : visibleWorkflowExpression(safeStepDelayMs, !runInBackground);
    const evaluated = await withTimeout(
      send("Runtime.evaluate", {
        awaitPromise: true,
        returnByValue: true,
        expression,
      }),
      "visible step-by-step workflow run",
      safeWorkflowTimeoutMs,
    );
    if (evaluated?.exceptionDetails) {
      const exception = evaluated.exceptionDetails;
      const description =
        exception.exception?.description ||
        exception.exception?.value ||
        exception.text ||
        "visible workflow page evaluation failed";
      throw new Error(String(description));
    }
    if (!evaluated?.result || !("value" in evaluated.result)) {
      throw new Error(
        `visible workflow page evaluation returned no serializable value: ${JSON.stringify(evaluated?.result ?? {})}`,
      );
    }
    if (!Array.isArray(evaluated.result.value?.results)) {
      throw new Error("visible workflow page evaluation returned no stage results");
    }
    const finalFrontmostApp = runInBackground
      ? ""
      : await ensureAppIsForeground(childPid, "after workflow clicks");
    const pageFocus = await samplePageFocus({
      requireVisibleAndFocused: !runInBackground,
    });
    return {
      ...evaluated.result.value,
      ...pageFocus,
      frontmostApp: finalFrontmostApp,
      runtimeProblems,
    };
  } finally {
    rejectPending(pending, new Error("CDP socket closed during visible workflow cleanup"));
    socket.close();
  }
}

function visibleWorkflowExpression(delayMs, focusWindow) {
  const focusWindowStatement = focusWindow ? "window.focus();" : "";
  return `(async () => {
    const backgroundMode = ${!focusWindow};
    const normalize = (node) => (node?.textContent || '').replace(/\\s+/g, ' ').trim();
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const visibleDelay = () => wait(${delayMs});
    const activate = (node) => {
      if (!node) return false;
      node.scrollIntoView?.({ block: 'center', inline: 'center' });
      if (backgroundMode && typeof node.click === 'function') {
        node.click();
      } else {
        node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, pointerType: 'mouse' }));
        node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, view: window }));
        node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 0, pointerType: 'mouse' }));
        node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, view: window }));
        node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, view: window }));
      }
      return true;
    };
    const clickText = (text, exact = false) => {
      const candidates = Array.from(document.querySelectorAll('button, [role="menuitem"], [cmdk-item], .dashboard-project-card'));
      const node = candidates.find((candidate) => {
        const normalized = normalize(candidate);
        return exact ? normalized === text : normalized.includes(text);
      });
      return { clicked: activate(node), text: node ? normalize(node) : '' };
    };
    const waitFor = async (predicate, timeout = 10_000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const value = await predicate();
        if (value) return value;
        await wait(200);
      }
      return null;
    };
    const clickStage = async (stage) => {
      if (backgroundMode) {
        const changed = await window.mystudioWorkflowSmoke?.setWorkflowStage?.(stage.id);
        await visibleDelay();
        return { clicked: Boolean(changed), text: changed ? 'background-bridge:' + stage.label : '' };
      }
      console.info('[visible-run] stage ' + stage.id + ' opening switcher');
      ${focusWindowStatement}
      const switcherButton = document.querySelector('[data-workflow-orb]');
      const switcherClick = {
        clicked: activate(switcherButton),
        text: switcherButton ? normalize(switcherButton) : '',
      };
      console.info('[visible-run] stage ' + stage.id + ' switcher=' + Boolean(switcherClick.clicked));
      if (!switcherClick.clicked) throw new Error('工作流阶段切换按钮未出现: ' + stage.id);
      await visibleDelay();
      // 09-10 折叠分区:阶段清单默认收起(条件渲染),先展开「切换阶段」再找条目(幂等:只点收起态)
      const stagesSection = document.querySelector('[data-orb-section="stages"]');
      if (stagesSection && stagesSection.getAttribute('data-state') === 'closed') {
        activate(stagesSection.querySelector('button'));
      }
      await visibleDelay();
      let stageMenuItem = await waitFor(() =>
        Array.from(document.querySelectorAll('[data-orb-stage-item]'))
          .find((node) => normalize(node).includes(stage.label)),
      500);
      if (!stageMenuItem) {
        stageMenuItem = await waitFor(() =>
          Array.from(document.querySelectorAll('[data-orb-stage-item]'))
            .find((node) => normalize(node).includes(stage.label)),
        2_000);
      }
      if (!stageMenuItem) {
        const menuItems = Array.from(document.querySelectorAll('[data-orb-stage-item]'))
          .map((node) => normalize(node)).filter(Boolean).join(' | ');
        throw new Error('悬浮球阶段面板未出现: ' + stage.label + '; items=' + menuItems);
      }
      const clicked = { clicked: activate(stageMenuItem), text: normalize(stageMenuItem) };
      await visibleDelay();
      const stageChanged = await waitFor(() =>
        document.querySelector('[data-workflow-active-stage]')
          ?.getAttribute('data-workflow-active-stage') === stage.id,
      8_000);
      if (!stageChanged) throw new Error('工作流阶段切换未生效: ' + stage.id);
      console.info('[visible-run] stage ' + stage.id + ' clicked ' + (clicked.text || 'missing'));
      return clicked;
    };
    const primeVisibleStageForFirstClick = async () => {
      console.info('[visible-run] stage prime workbench before first click');
      await window.mystudioWorkflowSmoke?.setWorkflowStage?.('workbench');
      await visibleDelay();
    };

    const projectCard = await waitFor(() => document.querySelector('.dashboard-project-card'), 15_000);
    if (projectCard) {
      activate(projectCard);
      await visibleDelay();
    }
    await waitFor(() => Array.from(document.querySelectorAll('button, [role="button"]')).some((node) => normalize(node) === 'MY 工作流'), 15_000);
    const workflowClick = clickText('MY 工作流', true);
    await visibleDelay();
    await waitFor(() => Boolean(document.querySelector('[data-workflow-orb]')), 15_000);
    await waitFor(() => window.mystudioWorkflowSmoke?.resetForStepwiseExecution, 15_000);
    const reset = await window.mystudioWorkflowSmoke?.resetForStepwiseExecution?.();
    await visibleDelay();
    await primeVisibleStageForFirstClick();

    const stages = [
      { id: 'manuals', label: '风格与导演' },
      { id: 'novel', label: '小说导入' },
      { id: 'script', label: '剧本生产阶段' },
      { id: 'assets', label: '剧本资产管理' },
      { id: 'storyboard', label: '分镜视频生成' },
      { id: 'workbench', label: '视频工作台' },
    ];
    const results = [];
    for (const stage of stages) {
      console.info('[visible-run] stage ' + stage.id + ' start ' + stage.label);
      const stageClick = await clickStage(stage);
      const before = await window.mystudioWorkflowSmoke?.inspectWorkflowStages?.();
      const run = await window.mystudioWorkflowSmoke?.runStepwiseWorkflowStage?.(stage.id);
      await visibleDelay();
      const ready = await waitFor(async () => {
        const inspected = await window.mystudioWorkflowSmoke?.inspectWorkflowStages?.();
        const item = inspected?.stages?.find((candidate) => candidate.id === stage.id);
        return item?.status === 'ready' ? inspected : null;
      }, 8_000);
      await visibleDelay();
      console.info('[visible-run] stage ' + stage.id + ' ready=' + Boolean(ready) + ' progress=' + (ready?.progress ?? run?.progress ?? 'unknown'));
      results.push({
        id: stage.id,
        label: stage.label,
        clicked: Boolean(stageClick.clicked),
        clickedText: stageClick.text,
        beforeProgress: before?.progress ?? null,
        afterProgress: ready?.progress ?? run?.progress ?? null,
        ready: Boolean(ready?.stages?.find((item) => item.id === stage.id && item.status === 'ready')),
        evidence: run?.evidence?.summary || '',
      });
    }
    const finalInspection = await window.mystudioWorkflowSmoke?.inspectWorkflowStages?.();
    return {
      source: finalInspection?.source || reset?.source || 'missing',
      clickedWorkflow: workflowClick.clicked,
      progress: finalInspection?.progress ?? null,
      completed: finalInspection?.progress === 100,
      results,
    };
  })()`;
}

function realProjectWorkflowExpression(
  delayMs,
  realProjectRunData,
  autoVideoEnabled,
  autoVideoTimeoutMs,
  firstShotPreviewEnabled,
  firstShotPreviewTimeoutMs,
  productionCanvasVideoEnabled,
  productionCanvasVideoTimeoutMs,
  focusWindow,
) {
  const projectId = JSON.stringify(realProjectRunData.projectId);
  const projectName = JSON.stringify(realProjectRunData.projectName);
  const chapterId = JSON.stringify(realProjectRunData.chapterId);
  const chapterTitle = JSON.stringify(realProjectRunData.chapterTitle);
  const expectedStoryboards = Number(realProjectRunData.expectedStoryboards);
  const expectedFirstStoryboardId = JSON.stringify(realProjectRunData.firstStoryboardId);
  const expectedFirstShotRevision = Number(realProjectRunData.firstShotRevision);
  const focusWindowStatement = focusWindow ? "window.focus();" : "";
  return `(async () => {
    // Real-project mode does not use resetForStepwiseExecution or seed smoke data.
    const backgroundMode = ${!focusWindow};
    const projectId = ${projectId};
    const projectName = ${projectName};
    const chapterId = ${chapterId};
    const chapterTitle = ${chapterTitle};
    const expectedStoryboards = ${expectedStoryboards};
    const autoVideoEnabled = ${Boolean(autoVideoEnabled)};
    const autoVideoTimeoutMs = ${Number(autoVideoTimeoutMs)};
    const firstShotPreviewEnabled = ${Boolean(firstShotPreviewEnabled)};
    const firstShotPreviewTimeoutMs = ${Number(firstShotPreviewTimeoutMs)};
    const productionCanvasVideoEnabled = ${Boolean(productionCanvasVideoEnabled)};
    const productionCanvasVideoTimeoutMs = ${Number(productionCanvasVideoTimeoutMs)};
    const expectedFirstStoryboardId = ${expectedFirstStoryboardId};
    const expectedFirstShotRevision = ${expectedFirstShotRevision};
    const normalize = (node) => (node?.textContent || '').replace(/\\s+/g, ' ').trim();
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const visibleDelay = () => wait(${delayMs});
    const activate = (node) => {
      if (!node) return false;
      node.scrollIntoView?.({ block: 'center', inline: 'center' });
      if (backgroundMode && typeof node.click === 'function') {
        node.click();
      } else {
        node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, pointerType: 'mouse' }));
        node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, view: window }));
        node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 0, pointerType: 'mouse' }));
        node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, view: window }));
        node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, view: window }));
      }
      return true;
    };
    const clickText = (text, exact = false) => {
      const candidates = Array.from(document.querySelectorAll('button, [role="menuitem"], [cmdk-item], [role="button"], .dashboard-project-card'));
      const node = candidates.find((candidate) => {
        const normalized = normalize(candidate);
        return exact ? normalized === text : normalized.includes(text);
      });
      return { clicked: activate(node), text: node ? normalize(node) : '' };
    };
    const captureVisibleWorkflowDomEvidence = () => {
      const interactive = Array.from(document.querySelectorAll('button, [role="menuitem"], [cmdk-item], [role="button"], .dashboard-project-card'));
      const buttonTexts = interactive.map(normalize).filter(Boolean).slice(0, 80);
      const bodyText = normalize(document.body).slice(0, 1600);
      // 1120 分镜面板退役:面板卡锚与节点指针锚均已退役——单镜图工作流入口=
      // 引擎桥动作 open-shot-image(宿主消费后切 imageWorkflow 页)。入口计数改
      // 引擎桥快照镜清单(openRealProjectStoryboardImageWorkflowDetail 点火时
      // 写入 window.__smokeBridgeShotIds);imageWorkflow 页挂载=第二画布 swap
      // (storyboard 画布 forceMount 恒 1,imageWorkflow 按需挂载)。
      const storyboardWorkflowEntryIds = Array.from(window.__smokeBridgeShotIds || []);
      const hasStoryboardNodePointer = Boolean(document.querySelector('[data-node-pointer-enter="storyboard"]'));
      const canvasSwapCount = document.querySelectorAll('[data-comfy-swap="comfy"]').length;
      return {
        buttonTexts,
        bodyText,
        storyboardWorkflowEntryCount: storyboardWorkflowEntryIds.length,
        hasLastStoryboardWorkflowEntry: storyboardWorkflowEntryIds.length >= expectedStoryboards,
        hasStoryboardNodePointer,
        hasImageWorkflowPageMounted: canvasSwapCount >= 2,
        hasStageSwitcher: Boolean(document.querySelector('[data-workflow-orb]')),
        hasWorkflowTab: buttonTexts.some((text) => text === 'MY 工作流' || text.includes('MY 工作流')),
        hasProjectCard: Boolean(document.querySelector('.dashboard-project-card')),
        title: document.title,
        url: location.href,
      };
    };
    const captureStoryboardPaletteImageEvidence = () => {
      const section = Array.from(document.querySelectorAll('section')).find((candidate) => {
        const title = candidate.querySelector('h4');
        return title ? normalize(title) === '分镜成图' : false;
      });
      const cards = Array.from(section?.querySelectorAll('button') || []);
      const firstCards = cards.slice(0, 24).map((card, index) => {
        const text = normalize(card);
        const img = card.querySelector('img');
        const naturalWidth = img?.naturalWidth || 0;
        const naturalHeight = img?.naturalHeight || 0;
        const hasFailureText = text.includes('图片加载失败');
        const loaded = Boolean(img && img.complete && naturalWidth > 0 && naturalHeight > 0 && !hasFailureText);
        const failureReason = hasFailureText
          ? '图片加载失败'
          : !img
            ? 'missing image element'
            : img.complete && (naturalWidth <= 0 || naturalHeight <= 0)
              ? 'zero natural size'
              : '';
        return {
          index,
          text,
          src: img?.currentSrc || img?.src || '',
          hasImage: Boolean(img),
          complete: Boolean(img?.complete),
          naturalWidth,
          naturalHeight,
          loaded,
          failureReason,
        };
      });
      const failedCards = firstCards.filter((card) => card.failureReason);
      const loadedCardCount = firstCards.filter((card) => card.loaded).length;
      const hasFailureText = Boolean(section && normalize(section).includes('图片加载失败'));
      const requiredVisibleCards = Math.min(expectedStoryboards, 24);
      return {
        ready: Boolean(section) && cards.length >= requiredVisibleCards && loadedCardCount >= requiredVisibleCards && failedCards.length === 0 && !hasFailureText,
        sectionFound: Boolean(section),
        cardCount: cards.length,
        loadedCardCount,
        requiredVisibleCards,
        failedCards,
        firstCards: firstCards.slice(0, 4),
        hasFailureText,
      };
    };
    const waitFor = async (predicate, timeout = 15_000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const value = await predicate();
        if (value) return value;
        await wait(250);
      }
      return null;
    };
    const readJsonStore = async (key) => {
      const raw = await window.fileStorage?.getItem?.(key);
      return raw ? JSON.parse(raw) : null;
    };
    // studio-workflow store 分片感知读取（页内经 fileStorage IPC：manifest → 分片合并 → legacy 兜底）
    const readWorkflowStore = async () => {
      const shardDirKey = '_p/' + projectId + '/studio-workflow';
      const manifestKey = shardDirKey + '/manifest';
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const manifestRaw = await window.fileStorage?.getItem?.(manifestKey);
        if (!manifestRaw) return readJsonStore('_p/' + projectId + '/studio-workflow-store');
        let manifest = null;
        try { manifest = JSON.parse(manifestRaw); } catch { return null; }
        if (!manifest || !Array.isArray(manifest.shards)) return null;
        const merged = {};
        let version = 0;
        let readError = null;
        try {
          for (const shardName of manifest.shards) {
            const raw = await window.fileStorage?.getItem?.(shardDirKey + '/' + shardName.replace(/\.json$/, ''));
            if (!raw) throw new Error('studio-workflow 分片缺失: ' + shardName);
            const envelope = JSON.parse(raw);
            if (typeof envelope?.version === 'number') version = Math.max(version, envelope.version);
            for (const [stateKey, value] of Object.entries(envelope?.state || {})) {
              const existing = merged[stateKey];
              merged[stateKey] = Array.isArray(existing) && Array.isArray(value)
                ? [...existing, ...value]
                : value;
            }
          }
        } catch (error) {
          readError = error;
        }
        if (!readError) return { state: merged, version };
        const latestManifestRaw = await window.fileStorage?.getItem?.(manifestKey);
        if (latestManifestRaw !== manifestRaw && attempt < 2) continue;
        throw readError;
      }
      return null;
    };
    const inspectProjectData = async () => {
      const projectStore = await readJsonStore('mystudio-project-store');
      const workflowStore = await readWorkflowStore();
      const charactersStore = await readJsonStore('_p/' + projectId + '/characters');
      const scenesStore = await readJsonStore('_p/' + projectId + '/scenes');
      const propsStore = await readJsonStore('_p/' + projectId + '/props');
      const editingStore = await readJsonStore('_p/' + projectId + '/editing');
      const workflowState = workflowStore?.state || {};
      const editingState = editingStore?.state || {};
      const characters = charactersStore?.state?.characters || [];
      const scenes = scenesStore?.state?.scenes || [];
      const props = propsStore?.state?.items || [];
      const workflowConfig = workflowState.workflowConfig || {};
      const project = (projectStore?.state?.projects || []).find((candidate) => candidate.id === projectId);
      const chapter = (workflowState.novelChapters || []).find((candidate) => candidate.id === chapterId);
       const storyboards = (workflowState.storyboards || []).filter((candidate) => candidate.episodeId === chapterId);
       const firstStoryboard = storyboards
         .slice()
         .sort((left, right) => Number(left.index) - Number(right.index))[0] || null;
       const firstShotRevision = Math.max(1, Number(firstStoryboard?.outputVersion) || 1);
       const productionTracks = (workflowState.productionTracks || []).filter((candidate) => candidate.episodeId === chapterId);
      const productionTrackIds = new Set(productionTracks.map((track) => track.id));
      const videoCandidates = (workflowState.videoCandidates || []).filter(
        (candidate) =>
          productionTrackIds.has(candidate.trackId) ||
          String(candidate.id || '').includes(chapterId) ||
          String(candidate.trackId || '').includes(chapterId),
      );
      const scriptPlans = (workflowState.scriptPlans || []).filter((candidate) => !candidate.episodeId || candidate.episodeId === chapterId);
      const entityExtractions = (workflowState.entityExtractions || []).filter((candidate) => !candidate.episodeId || candidate.episodeId === chapterId);
      const agentWorkData = (workflowState.agentWorkData || []).filter((candidate) => !candidate.episodeId || candidate.episodeId === chapterId);
       const storyboardsWithMediaPath = storyboards.filter((candidate) => Boolean(candidate.mediaRef?.path));
       const storyboardImageWorkflowIds = new Set(
         storyboards.flatMap((candidate) => [candidate.imageWorkflowId, candidate.mediaRef?.imageWorkflowId])
           .filter((workflowId) => typeof workflowId === 'string' && workflowId.length > 0),
       );
       for (const graph of workflowState.imageWorkflows || []) {
         const target = graph?.target;
         if (target?.kind !== 'storyboard' || typeof target.id !== 'string') continue;
         if (storyboards.some((storyboard) => storyboard.id === target.id)) storyboardImageWorkflowIds.add(graph.id);
       }
       const storyboardImageWorkflows = (workflowState.imageWorkflows || []).filter((graph) =>
         storyboardImageWorkflowIds.has(graph.id),
       );
       const storyboardWorkflowIds = new Set(storyboardImageWorkflows.map((graph) => graph.id));
       const storyboardWorkflowStoryboardIds = new Set(
         storyboardImageWorkflows
           .map((graph) => graph?.target?.kind === 'storyboard' ? graph.target.id : null)
           .filter((storyboardId) => typeof storyboardId === 'string' && storyboardId.length > 0),
       );
       const storyboardsWithWorkflow = storyboards.filter((candidate) => Boolean(
         candidate.imageWorkflowId || candidate.mediaRef?.imageWorkflowId ||
         storyboardWorkflowStoryboardIds.has(candidate.id) ||
         storyboardWorkflowIds.has('storyboard-flow-' + candidate.episodeId + '-' + String(candidate.id || '').split('-').pop()),
       ));
       const totalStoryboardDuration = storyboards.reduce((sum, storyboard) => sum + Number(storyboard.duration || 0), 0);
      const totalTrackDuration = productionTracks.reduce((sum, track) => sum + Number(track.duration || 0), 0);
      const derivedAssetPlan = scriptPlans.flatMap((plan) => plan.derivedAssetPlan || []);
      const derivedCharacterVariations = characters.flatMap((character) =>
        (character.variations || []).filter((variation) => Boolean(variation.imageWorkflowId && variation.referenceImage)),
      );
      const derivedScenes = scenes.filter((scene) => Boolean(scene.parentSceneId && scene.imageWorkflowId && scene.referenceImage));
      const derivedProps = props.filter((prop) => Boolean(prop.parentId && prop.imageWorkflowId && prop.imageUrl));
      const derivedWorkflows = (workflowState.imageWorkflows || []).filter((graph) =>
        String(graph.id || '').startsWith('asset-flow-chapter-001'),
      );
       const derivedWorkflowsWithReferenceAndResult = derivedWorkflows.filter((graph) =>
         (graph.nodes || []).some((node) => node.type === 'reference' && node.imageUrl) &&
         (graph.nodes || []).some((node) => node.type === 'generated' && node.resultUrl) &&
         (graph.edges || []).length > 0,
       );
       const storyboardImageWorkflowsReady = storyboardImageWorkflows.filter((graph) => {
         const referenceNodes = (graph.nodes || []).filter((node) => node.type === 'reference' && node.imageUrl);
         const generatedNode = (graph.nodes || []).find((node) => node.type === 'generated' && node.resultUrl);
         if (!generatedNode || referenceNodes.length === 0) return false;
         const edgeKeys = new Set((graph.edges || []).map((edge) => edge.source + '->' + edge.target));
         return referenceNodes.every((node) => edgeKeys.has(node.id + '->' + generatedNode.id));
       });
       const editingProjectId = editingState.currentEditingProjectIdByEpisode?.[chapterId] || '';
       const editingProject = editingState.editingProjects?.[editingProjectId] || null;
       const timelineRenderRecord = editingState.timelineRenderRecordsByEditingProjectId?.[editingProjectId] || null;
       const timelineEvidence = timelineRenderRecord?.evidence || null;
       const timelineArtifactPaths = timelineEvidence ? {
         outputPath: timelineEvidence.path || '',
         snapshotPath: timelineEvidence.snapshotPath || '',
         renderPlanPath: timelineEvidence.renderPlanPath || '',
         inputManifestPath: timelineEvidence.inputManifestPath || '',
         filterGraphPath: timelineEvidence.filterGraphPath || '',
         logPath: timelineEvidence.logPath || '',
         ffprobePath: timelineEvidence.ffprobePath || '',
       } : null;
       const hasCompleteTimelineArtifactPaths = Boolean(
         timelineArtifactPaths && Object.values(timelineArtifactPaths).every((filePath) => Boolean(filePath)),
       );
       const hasCurrentTimelineEvidence = Boolean(
         editingProject &&
         timelineRenderRecord &&
         timelineRenderRecord.projectId === projectId &&
         timelineRenderRecord.episodeId === chapterId &&
         timelineRenderRecord.editingProjectId === editingProject.id &&
         timelineRenderRecord.editingRevision === editingProject.revision &&
         timelineRenderRecord.sourceSnapshotHash === editingProject.sourceSnapshotHash &&
         timelineEvidence?.path?.toLowerCase().endsWith('.mp4') &&
         hasCompleteTimelineArtifactPaths,
       );
       return {
        source: 'real-project-clone',
        projectId,
        projectName: project?.name || projectName,
        activeProjectId: projectStore?.state?.activeProjectId || '',
        chapterId: chapter?.id || '',
        chapterTitle: chapter?.title || '',
        sourceLength: chapter?.sourceText?.length || 0,
        manualsReady: Boolean(workflowConfig.visualManualId || workflowConfig.directorManualId),
        scriptPlans: scriptPlans.length,
        entityExtractions: entityExtractions.length,
        agentWorkItems: agentWorkData.length,
         storyboards: storyboards.length,
         expectedStoryboards,
         firstStoryboardId: firstStoryboard?.id || '',
         firstStoryboardIndex: firstStoryboard?.index ?? null,
         firstShotRevision,
         storyboardsWithMediaPath: storyboardsWithMediaPath.length,
         storyboardsWithWorkflow: storyboardsWithWorkflow.length,
         storyboardImageWorkflows: storyboardImageWorkflows.length,
         storyboardImageWorkflowsReady: storyboardImageWorkflowsReady.length,
         totalStoryboardDuration,
        totalTrackDuration,
        productionTracks: productionTracks.length,
        videoCandidates: videoCandidates.length,
        derivedAssetPlan: derivedAssetPlan.length,
        derivedAssets: derivedCharacterVariations.length + derivedScenes.length + derivedProps.length,
        derivedCharacterVariations: derivedCharacterVariations.length,
        derivedScenes: derivedScenes.length,
        derivedProps: derivedProps.length,
        derivedImageWorkflows: derivedWorkflows.length,
        derivedImageWorkflowsReady: derivedWorkflowsWithReferenceAndResult.length,
        editingProjectId,
        editingRevision: editingProject?.revision ?? null,
        editingSourceSnapshotHash: editingProject?.sourceSnapshotHash || '',
        timelineRenderJobId: timelineEvidence?.jobId || '',
        timelineRenderRecord,
        timelineEvidence,
        timelineArtifactPaths,
        hasCompleteTimelineArtifactPaths,
        hasCurrentTimelineEvidence,
        storyboardsApproved: storyboards.filter((s) => s.visualReview?.status === 'approved').length,
        storyboardsPending: storyboards.filter((s) => !s.visualReview || s.visualReview?.status !== 'approved').length,
        storyboardsStale: storyboards.filter((s) => Boolean(s.stale)).length,
        firstFramePath: storyboards[0]?.mediaRef?.path || '',
        finalVideoPath: videoCandidates[0]?.filePath || '',
        hasSmokeTemplate: normalize(document.body).includes('Smoke 第一章') || chapter?.title?.includes('Smoke') || false,
      };
    };
    const verifyRealProjectStageEvidence = (stage, data) => {
      const domEvidence = captureVisibleWorkflowDomEvidence();
      const body = domEvidence.bodyText;
      const manualsReady = data.manualsReady || body.includes('视觉') || body.includes('导演');
      const novelReady = data.chapterId === chapterId && data.chapterTitle === chapterTitle && data.sourceLength >= 8000;
      const scriptReady = data.scriptPlans > 0 || data.agentWorkItems > 0 || body.includes('故事骨架') || body.includes('剧本');
      const derivedReady =
        data.derivedAssetPlan >= 3 &&
        data.derivedAssets >= 3 &&
        data.derivedImageWorkflows >= 3 &&
        data.derivedImageWorkflowsReady >= 3;
      const assetsReady = data.entityExtractions > 0 || body.includes('资产生成') || body.includes('剧本资产');
      const storyboardReady =
        data.storyboards === ${expectedStoryboards} &&
        data.storyboardsWithMediaPath === ${expectedStoryboards} &&
        data.storyboardImageWorkflowsReady === data.storyboardImageWorkflows &&
        domEvidence.hasStoryboardNodePointer &&
        Boolean(data.firstFramePath);
      const workbenchReady = data.productionTracks >= 1 && data.videoCandidates >= 1 && (body.includes('添加 track') || body.includes('导出成片') || Boolean(data.finalVideoPath));
      const ready =
        stage.id === 'manuals' ? manualsReady :
        stage.id === 'novel' ? novelReady :
        stage.id === 'script' ? scriptReady :
        stage.id === 'assets' ? assetsReady :
        stage.id === 'storyboard' ? storyboardReady :
        stage.id === 'workbench' ? workbenchReady :
        false;
      return { ready, domEvidence, manualsReady, workbenchReady, derivedReady };
    };
    const clickStage = async (stage) => {
      if (backgroundMode) {
        const changed = await window.mystudioWorkflowSmoke?.setWorkflowStage?.(stage.id);
        await visibleDelay();
        return { clicked: Boolean(changed), text: changed ? 'background-bridge:' + stage.label : '' };
      }
      console.info('[visible-run] stage ' + stage.id + ' opening switcher');
      ${focusWindowStatement}
      const switcherButton = document.querySelector('[data-workflow-orb]');
      const switcherClick = {
        clicked: activate(switcherButton),
        text: switcherButton ? normalize(switcherButton) : '',
      };
      console.info('[visible-run] stage ' + stage.id + ' switcher=' + Boolean(switcherClick.clicked));
      if (!switcherClick.clicked) throw new Error('工作流阶段切换按钮未出现: ' + stage.id);
      await visibleDelay();
      // 09-10 折叠分区:阶段清单默认收起(条件渲染),先展开「切换阶段」再找条目(幂等:只点收起态)
      const stagesSection = document.querySelector('[data-orb-section="stages"]');
      if (stagesSection && stagesSection.getAttribute('data-state') === 'closed') {
        activate(stagesSection.querySelector('button'));
      }
      await visibleDelay();
      let stageMenuItem = await waitFor(() =>
        Array.from(document.querySelectorAll('[data-orb-stage-item]'))
          .find((node) => normalize(node).includes(stage.label)),
      500);
      if (!stageMenuItem) {
        stageMenuItem = await waitFor(() =>
          Array.from(document.querySelectorAll('[data-orb-stage-item]'))
            .find((node) => normalize(node).includes(stage.label)),
        2_000);
      }
      if (!stageMenuItem) {
        const menuItems = Array.from(document.querySelectorAll('[data-orb-stage-item]'))
          .map((node) => normalize(node)).filter(Boolean).join(' | ');
        throw new Error('悬浮球阶段面板未出现: ' + stage.label + '; items=' + menuItems);
      }
      const clicked = { clicked: activate(stageMenuItem), text: normalize(stageMenuItem) };
      await visibleDelay();
      const stageChanged = await waitFor(() =>
        document.querySelector('[data-workflow-active-stage]')
          ?.getAttribute('data-workflow-active-stage') === stage.id,
      8_000);
      if (!stageChanged) throw new Error('工作流阶段切换未生效: ' + stage.id);
      console.info('[visible-run] stage ' + stage.id + ' clicked ' + (clicked.text || 'missing'));
      return clicked;
    };
    const captureChapterAutoVideoStatus = () => {
      const statusNode = document.querySelector('[data-auto-video-stage]');
      const finalPathButton = Array.from(document.querySelectorAll('button[title]'))
        .find((node) => normalize(node).includes('打开最终 MP4'));
      return {
        stage: statusNode?.getAttribute('data-auto-video-stage') || '',
        statusText: statusNode ? normalize(statusNode) : '',
        finalPath: finalPathButton?.getAttribute('title') || '',
        hasFinalPathButton: Boolean(finalPathButton),
      };
    };
    const runChapterAutoVideoFlow = async () => {
      if (!autoVideoEnabled) return { enabled: false };
      const storyboardClick = await clickStage({ id: 'storyboard', label: '分镜视频生成' });
      const preClickStatus = captureChapterAutoVideoStatus();
      const startedAtMs = Date.now();
      const actionClick = clickText('一键第一章成片', true);
      const stageHistory = [];
      let lastStage = '';
      const terminal = actionClick.clicked
        ? await waitFor(() => {
            const current = captureChapterAutoVideoStatus();
            if (current.stage && current.stage !== lastStage) {
              lastStage = current.stage;
              stageHistory.push({
                stage: current.stage,
                text: current.statusText,
                observedAt: new Date().toISOString(),
              });
              console.info('[visible-run] auto-video stage ' + current.stage + ' ' + current.statusText);
            }
            return current.stage === 'completed' || current.stage === 'failed'
              ? current
              : null;
          }, autoVideoTimeoutMs)
        : null;
      const finalStatus = terminal || captureChapterAutoVideoStatus();
      let finalVideoEvidence = null;
      let finalVideoEvidenceError = '';
      if (finalStatus.stage === 'completed' && finalStatus.finalPath) {
        try {
          if (!window.studioRenderer?.probeMedia) {
            throw new Error('studioRenderer.probeMedia is unavailable');
          }
          finalVideoEvidence = await window.studioRenderer.probeMedia(finalStatus.finalPath);
        } catch (error) {
          finalVideoEvidenceError = error instanceof Error ? error.message : String(error);
        }
      }
      const postAutoVideoData = finalStatus.stage === 'completed'
        ? await waitFor(async () => {
            const data = await inspectProjectData();
            return data.hasCurrentTimelineEvidence ? data : null;
          }, 5_000) || await inspectProjectData()
        : await inspectProjectData();
      return {
        enabled: true,
        stageClicked: Boolean(storyboardClick.clicked),
        clicked: Boolean(actionClick.clicked),
        clickedText: actionClick.text,
        preClickStage: preClickStatus.stage,
        startedAtMs,
        stageHistory,
        hasPostClickStageTransition: stageHistory.some(
          (entry) => entry.stage && entry.stage !== preClickStatus.stage,
        ),
        terminalStage: finalStatus.stage,
        statusText: finalStatus.statusText,
        finalPath: finalStatus.finalPath,
        hasFinalPathButton: finalStatus.hasFinalPathButton,
        finalVideoEvidence,
        finalVideoEvidenceError,
        projectId: postAutoVideoData.projectId,
        chapterId: postAutoVideoData.chapterId,
        editingProjectId: postAutoVideoData.editingProjectId,
        editingRevision: postAutoVideoData.editingRevision,
        editingSourceSnapshotHash: postAutoVideoData.editingSourceSnapshotHash,
        timelineRenderJobId: postAutoVideoData.timelineRenderJobId,
        timelineRenderRecord: postAutoVideoData.timelineRenderRecord,
        timelineEvidence: postAutoVideoData.timelineEvidence,
        timelineArtifactPaths: postAutoVideoData.timelineArtifactPaths,
        hasCompleteTimelineArtifactPaths: postAutoVideoData.hasCompleteTimelineArtifactPaths,
        hasCurrentTimelineEvidence: postAutoVideoData.hasCurrentTimelineEvidence,
        timedOut: Boolean(actionClick.clicked && !terminal),
      };
    };
    const runFirstShotPreviewFlow = async () => {
      if (!firstShotPreviewEnabled) return { enabled: false };
      const workbenchClick = await clickStage({ id: 'workbench', label: '视频工作台' });
      const sourceData = await inspectProjectData();
      const startedAtMs = Date.now();
      const downloadProgressEvents = [];
      const unsubscribeDownload = window.remotionRuntime?.onDownloadProgress?.((progress) => {
        downloadProgressEvents.push(progress);
      });
      let browserStatus = null;
      let workspaceRuntime = null;
      let preflightError = '';
      try {
        if (!window.remotionRuntime?.status || !window.remotionRuntime?.workspaceRuntime) {
          throw new Error('Remotion runtime status/workspace bridge is unavailable');
        }
        browserStatus = await window.remotionRuntime.status();
        workspaceRuntime = await window.remotionRuntime.workspaceRuntime();
        if (browserStatus.state !== 'ready') {
          throw new Error('Remotion Headless Shell is not ready: ' + browserStatus.state);
        }
        if (sourceData.firstStoryboardId !== expectedFirstStoryboardId
          || sourceData.firstStoryboardIndex !== 1
          || sourceData.firstShotRevision !== expectedFirstShotRevision) {
          throw new Error('First storyboard identity changed after clone preflight');
        }
      } catch (error) {
        preflightError = error instanceof Error ? error.message : String(error);
      }

      const matchesFirstShot = (target) => Boolean(
        target
        && target.kind === 'shot'
        && target.chapterId === chapterId
        && target.shotId === expectedFirstStoryboardId
        && target.shotRevision === expectedFirstShotRevision,
      );
      const captureQueueState = async () => {
        if (!window.remotionQueue?.get) {
          return { scope: null, currentSlot: null, currentJob: null, terminalStatus: 'failed', error: 'Remotion queue get bridge is unavailable' };
        }
        const scope = await window.remotionQueue.get({ projectId, chapterId });
        const currentSlot = (scope.currentShotSlots || []).find((slot) => matchesFirstShot(slot.target)) || null;
        const currentJob = (scope.jobs || [])
          .filter((job) => matchesFirstShot(job.target))
          .sort((left, right) => Number(right.createdAt || 0) - Number(left.createdAt || 0))[0] || null;
        const terminalStatus = currentSlot?.job?.status === 'succeeded'
          ? 'succeeded'
          : currentJob?.status === 'failed' || currentJob?.status === 'canceled'
            ? currentJob.status
            : currentJob?.status || '';
        return {
          scope: {
            projectId: scope.projectId,
            chapterId: scope.chapterId,
            jobCount: (scope.jobs || []).length,
            currentShotSlotCount: (scope.currentShotSlots || []).length,
          },
          currentSlot,
          currentJob,
          terminalStatus,
          error: currentJob?.error?.message || '',
        };
      };

      let actionClick = { clicked: false, text: '' };
      let terminal = null;
      try {
        if (!preflightError) {
          const actionNode = document.querySelector('[data-first-shot-preview-action]');
          const actionText = actionNode ? normalize(actionNode) : '';
          actionClick = {
            clicked: actionText === '生成首镜横屏预览' && activate(actionNode),
            text: actionText,
          };
          if (actionClick.clicked) {
            terminal = await waitFor(async () => {
              const queueState = await captureQueueState();
              if (queueState.terminalStatus === 'succeeded'
                || queueState.terminalStatus === 'failed'
                || queueState.terminalStatus === 'canceled') {
                return queueState;
              }
              return null;
            }, firstShotPreviewTimeoutMs);
          }
        }
        const finalQueueState = terminal || await captureQueueState();
        const statusNode = document.querySelector('[data-first-shot-preview-status]');
        const uiOutputPath = finalQueueState.terminalStatus === 'succeeded'
          ? await waitFor(() => {
              const outputNode = document.querySelector('[data-first-shot-preview-output]');
              const outputText = outputNode ? normalize(outputNode) : '';
              return outputText && outputText !== '正在定位输出文件…' ? outputText : null;
            }, 10_000) || ''
          : '';
        return {
          enabled: true,
          stageClicked: Boolean(workbenchClick.clicked),
          clicked: Boolean(actionClick.clicked),
          clickedText: actionClick.text,
          startedAtMs,
          firstStoryboardId: sourceData.firstStoryboardId,
          firstShotRevision: sourceData.firstShotRevision,
          terminalStatus: finalQueueState.terminalStatus,
          statusText: statusNode ? normalize(statusNode) : '',
          timedOut: Boolean(actionClick.clicked && !terminal),
          uiOutputPath,
          browserStatus,
          workspaceRuntime,
          downloadProgressEvents,
          queueScope: finalQueueState.scope,
          currentSlot: finalQueueState.currentSlot,
          error: preflightError || finalQueueState.error || '',
        };
      } finally {
        unsubscribeDownload?.();
      }
    };
    const runProductionCanvasVideoFlow = async () => {
      if (!productionCanvasVideoEnabled) return { enabled: false };
      const storyboardClick = await clickStage({ id: 'storyboard', label: '分镜视频生成' });
      await visibleDelay();
      const preClickData = await inspectProjectData();
      const preClickReviewCounts = {
        approved: preClickData.storyboardsApproved ?? 0,
        pending: preClickData.storyboardsPending ?? 0,
        stale: preClickData.storyboardsStale ?? 0,
        total: preClickData.storyboards ?? 0,
      };
      const preClickQueue = await (async () => {
        if (!window.remotionQueue?.get) return { jobCount: -1, error: 'queue unavailable' };
        try {
          const scope = await window.remotionQueue.get({ projectId, chapterId });
          return { jobCount: (scope.jobs || []).length, currentSlotCount: (scope.currentShotSlots || []).length };
        } catch (err) {
          return { jobCount: -1, error: err instanceof Error ? err.message : String(err) };
        }
      })();
      const downloadProgressEvents = [];
      const unsubscribeDownload = window.remotionRuntime?.onDownloadProgress?.((progress) => {
        downloadProgressEvents.push(progress);
      });
      let browserStatus = null;
      let workspaceRuntime = null;
      let preflightError = '';
      try {
        if (!window.remotionRuntime?.status || !window.remotionRuntime?.workspaceRuntime) {
          throw new Error('Remotion runtime status/workspace bridge is unavailable');
        }
        browserStatus = await window.remotionRuntime.status();
        workspaceRuntime = await window.remotionRuntime.workspaceRuntime();
        if (browserStatus.state !== 'ready') {
          throw new Error('Remotion Headless Shell is not ready: ' + browserStatus.state);
        }
      } catch (error) {
        preflightError = error instanceof Error ? error.message : String(error);
      }
      const startedAtMs = Date.now();
      const stageHistory = [];
      let actionClick = { clicked: false, text: '' };
      let terminal = null;
      try {
        if (!preflightError) {
          const productionNode = document.querySelector('[data-flow-node-id="remotionProduction"]');
          const actionButtons = productionNode
            ? Array.from(productionNode.querySelectorAll('button'))
            : [];
          const targetButton = actionButtons.find((btn) => {
            const text = normalize(btn);
            return text === '一键生成所有视频' || text === '生成当前章分镜视频';
          });
          actionClick = {
            clicked: Boolean(targetButton && activate(targetButton)),
            text: targetButton ? normalize(targetButton) : (actionButtons.map(normalize).join('|') || ''),
          };
          if (actionClick.clicked) {
            terminal = await waitFor(() => {
              const statusNode = document.querySelector('[data-auto-video-stage]');
              const current = {
                stage: statusNode?.getAttribute('data-auto-video-stage') || '',
                statusText: statusNode ? normalize(statusNode) : '',
              };
              if (current.stage && current.stage !== (stageHistory[stageHistory.length - 1]?.stage || '')) {
                stageHistory.push({ ...current, observedAt: new Date().toISOString() });
                console.info('[visible-run] production-canvas stage ' + current.stage + ' ' + current.statusText);
              }
              return current.stage === 'completed' || current.stage === 'failed'
                ? current
                : null;
            }, productionCanvasVideoTimeoutMs);
          }
        }
      } finally {
        unsubscribeDownload?.();
      }
      const finalStatus = terminal || { stage: preflightError ? 'preflight-failed' : '', statusText: preflightError };
      const postClickQueue = await (async () => {
        if (!window.remotionQueue?.get) return { jobCount: -1, error: 'queue unavailable' };
        try {
          const scope = await window.remotionQueue.get({ projectId, chapterId });
          return { jobCount: (scope.jobs || []).length, currentSlotCount: (scope.currentShotSlots || []).length };
        } catch (err) {
          return { jobCount: -1, error: err instanceof Error ? err.message : String(err) };
        }
      })();
      return {
        enabled: true,
        stageClicked: Boolean(storyboardClick.clicked),
        clicked: Boolean(actionClick.clicked),
        clickedText: actionClick.text,
        startedAtMs,
        preClickReviewCounts,
        terminalStage: finalStatus.stage,
        statusText: finalStatus.statusText,
        timedOut: Boolean(actionClick.clicked && !terminal),
        stageHistory,
        browserStatus,
        workspaceRuntime,
        downloadProgressEvents,
        preClickQueue,
        postClickQueue,
        preflightError,
      };
    };
    const openRealProjectDerivativeImageWorkflowDetail = async () => {
      // 衍生资产工作流入口属于「剧本资产管理」独立面板,不再从画布节点内嵌卡片查找。
      const assetsClick = await clickStage({ id: 'assets', label: '剧本资产管理' });
      await visibleDelay();
      const workflowEntry = Array.from(document.querySelectorAll('[data-asset-workflow-image-id]'))
        .find((node) => String(node.getAttribute('data-asset-workflow-image-id') || '').startsWith('asset-flow-chapter-001'));
      const workflowId = workflowEntry?.getAttribute('data-asset-workflow-image-id') || '';
      const workflowName = workflowEntry?.getAttribute('data-asset-workflow-name') || '';
      const clicked = activate(workflowEntry);
      if (!clicked) {
        return {
          ready: false,
          clicked: false,
          workflowId,
          workflowName,
          stageClicked: Boolean(assetsClick.clicked),
          reason: 'real derived asset workflow image entry was not found',
        };
      }
      const captureDetail = () => {
        const text = document.body.innerText || '';
        const visibleRect = (node) => {
          if (!node) return null;
          const rect = node.getBoundingClientRect();
          const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
          const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
          return {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            visible:
              rect.width > 0 &&
              rect.height > 0 &&
              rect.right > 0 &&
              rect.bottom > 0 &&
              rect.left < viewportWidth &&
              rect.top < viewportHeight,
          };
        };
        const buttonTexts = Array.from(document.querySelectorAll('button')).map((node) => normalize(node));
        const inputValues = Array.from(document.querySelectorAll('input')).map((node) => node.value || '');
        const referenceNode = document.querySelector('[data-image-workflow-node-kind="reference"]');
        const generatedNode = document.querySelector('[data-image-workflow-node-kind="generated"]');
        const referenceNodeText = referenceNode ? normalize(referenceNode) : '';
        const generatedNodeText = generatedNode ? normalize(generatedNode) : '';
        const referenceInputValues = referenceNode
          ? Array.from(referenceNode.querySelectorAll('input')).map((node) => node.value || '')
          : [];
        const generatedInputValues = generatedNode
          ? Array.from(generatedNode.querySelectorAll('input')).map((node) => node.value || '')
          : [];
        const hasReferenceNode = Boolean(referenceNode) && (
          referenceNodeText.includes('参考') ||
          referenceInputValues.some((value) => value.trim().length > 0) ||
          Boolean(referenceNode.querySelector('img'))
        );
        const hasGeneratedNode = Boolean(generatedNode) && (
          generatedNodeText.includes('成图') ||
          generatedNodeText.includes('生成结果') ||
          generatedInputValues.some((value) => value.includes('成图') || value.includes('生成结果'))
        );
        const hasAssetWritebackTarget = text.includes('回写目标');
        const hasImageWorkflowCanvas = Boolean(document.querySelector('.react-flow'));
        const imageWorkflowNodeCount = document.querySelectorAll('.react-flow__node').length;
        const hasImageWorkflowNodes = imageWorkflowNodeCount >= 3;
        const hasImageWorkflowPromptNode = Boolean(document.querySelector('[data-image-workflow-node-kind="prompt"]'));
        const generatedPromptPanel = generatedNode?.querySelector('[data-toonflow-generated-prompt-panel]');
        const canvasRect = visibleRect(document.querySelector('.react-flow'));
        const generatedNodeRect = visibleRect(generatedNode);
        const generatedPromptPanelRect = visibleRect(generatedPromptPanel);
        const hasVisibleImageWorkflowCanvas = Boolean(canvasRect?.visible && canvasRect.width >= 480 && canvasRect.height >= 320);
        const hasVisibleGeneratedNode = Boolean(generatedNodeRect?.visible && generatedNodeRect.width >= 180 && generatedNodeRect.height >= 120);
        const hasVisibleDuplicateGeneratedPromptPanel = hasImageWorkflowPromptNode && Boolean(generatedPromptPanelRect?.visible && generatedPromptPanelRect.width >= 180 && generatedPromptPanelRect.height >= 80);
        const generatedPromptTextValues = generatedPromptPanel
          ? Array.from(generatedPromptPanel.querySelectorAll('textarea')).map((node) => node.value || '')
          : [];
        const promptNodeTextValues = Array.from(document.querySelectorAll('[data-image-workflow-node-kind="prompt"] textarea')).map((node) => node.value || '');
        const promptTextValues = hasImageWorkflowPromptNode ? promptNodeTextValues : generatedPromptTextValues;
        const hasNoDuplicateGeneratedPromptPanel = !(hasImageWorkflowPromptNode && Boolean(generatedPromptPanel));
        const hasNoVisibleDuplicateGeneratedPromptPanel = !hasVisibleDuplicateGeneratedPromptPanel;
        const hasEditableImageWorkflowPrompt = promptTextValues.some((value) => value.trim().length > 0);
        const hasRealProjectDerivativePromptStyle = promptTextValues.some((value) =>
          /gongbi-v[23]/.test(value) &&
          value.includes('连续白描和铁线描') &&
          value.includes('@图1') &&
          value.includes('禁止写实摄影') &&
          value.includes('3D/CGI')
        );
        const hasImageWorkflowSource = text.includes('来源') && text.includes('分镜视频生成') && text.includes('衍生资产');
        const imageWorkflowScope = document.querySelector('[data-scoped-image-workflow-summary]')?.closest('section') || document;
        const scopedButtonTexts = Array.from(imageWorkflowScope.querySelectorAll('button')).map((node) => normalize(node));
        const scopedText = imageWorkflowScope.innerText || '';
        const hasScopedImageWorkflowSummary = Boolean(imageWorkflowScope.querySelector('[data-scoped-image-workflow-summary]'));
        const hasNoGlobalImageWorkflowControls =
          !imageWorkflowScope.querySelector('[data-image-workflow-selector]') &&
          !imageWorkflowScope.querySelector('[data-image-workflow-global-action]');
        const hasNoGlobalImageWorkflowPalettes = !scopedText.includes('项目参考图');
        const hasImageWorkflowBackButton = scopedButtonTexts.some((text) => text === '返回');
        const hasImageWorkflowRunAction = scopedButtonTexts.some((text) => text.includes('运行生成'));
        const hasImageWorkflowWritebackAction = scopedButtonTexts.some((text) => text.includes('写回目标'));
        const checks = {
          hasReferenceNode,
          hasGeneratedNode,
          hasAssetWritebackTarget,
          hasImageWorkflowCanvas,
          hasVisibleImageWorkflowCanvas,
          hasImageWorkflowNodes,
          hasImageWorkflowPromptNode,
          hasNoDuplicateGeneratedPromptPanel,
          hasVisibleGeneratedNode,
          hasNoVisibleDuplicateGeneratedPromptPanel,
          hasEditableImageWorkflowPrompt,
          hasRealProjectDerivativePromptStyle,
          hasImageWorkflowSource,
          hasScopedImageWorkflowSummary,
          hasNoGlobalImageWorkflowControls,
          hasNoGlobalImageWorkflowPalettes,
          hasImageWorkflowBackButton,
          hasImageWorkflowRunAction,
          hasImageWorkflowWritebackAction,
        };
        const missingChecks = Object.entries(checks)
          .filter(([, passed]) => !passed)
          .map(([name]) => name);
        return { ready: missingChecks.length === 0, ...checks, missingChecks, imageWorkflowNodeCount, canvasRect, generatedNodeRect, generatedPromptPanelRect, inputValues, promptTextValues, generatedPromptTextValues, referenceNodeText, generatedNodeText };
      };
      const detail = await waitFor(() => {
        const evidence = captureDetail();
        return evidence.ready ? evidence : null;
      }, 20_000) || captureDetail();
      const storyboardPaletteImages = await waitFor(() => {
        const evidence = captureStoryboardPaletteImageEvidence();
        return evidence.ready ? evidence : null;
      }, 8_000) || captureStoryboardPaletteImageEvidence();
      return {
        ready: Boolean(detail?.ready) && !storyboardPaletteImages.sectionFound,
        clicked: true,
        workflowId,
        workflowName,
        stageClicked: Boolean(assetsClick.clicked),
        detail,
        storyboardPaletteImages,
      };
    };
    const openRealProjectStoryboardImageWorkflowDetail = async () => {
      const storyboardClick = await clickStage({ id: 'storyboard', label: '分镜视频生成' });
      await visibleDelay();
      // 1120 分镜面板退役改道:单镜图工作流入口=引擎桥动作 open-shot-image
      // (宿主 ComfyCanvas 轮询消费→openAssetImageWorkflow→切 imageWorkflow 页)。
      // 面板卡锚/节点指针锚均已退役;桥走 sidecar HTTP(鉴权=装机随机令牌,
      // 与 App 渲染层 comfySidecarRequest 同凭据链 window.imageGenRuntime)。
      const bridgeBase = window.MYSTUDIO_SMOKE_BRIDGE_URL || 'http://127.0.0.1:17595';
      const bridgeToken = await (window.imageGenRuntime?.localImageToken?.() || '');
      const bridgeGet = async (path) => {
        const res = await fetch(bridgeBase + path, { headers: { Authorization: 'Bearer ' + bridgeToken } });
        if (!res.ok) throw new Error('bridge GET ' + path + ' HTTP ' + res.status);
        return res.json();
      };
      let workflowId = '';
      let storyboardId = '';
      let fired = { ok: false, reason: 'bridge unreachable' };
      try {
        const snap = await bridgeGet('/comfy/bridge/storyboards');
        window.__smokeBridgeShotIds = (snap.shots || []).map((shot) => shot.id).filter(Boolean);
        const originProjectId = snap.originProjectId || '';
        const originEpisodeId = snap.currentEpisodeId || '';
        const shotId = window.__smokeBridgeShotIds[0] || '';
        if (!originProjectId || !originEpisodeId || !shotId) {
          fired = { ok: false, reason: 'bridge snapshot incomplete(origin=' + (originProjectId || '?') + ',episode=' + (originEpisodeId || '?') + ',shots=' + window.__smokeBridgeShotIds.length + ')' };
        } else {
          const res = await fetch(bridgeBase + '/comfy/bridge/actions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bridgeToken },
            body: JSON.stringify({ kind: 'open-shot-image', note: shotId, originProjectId, originEpisodeId }),
          });
          const reply = await res.json().catch(() => ({}));
          fired = res.ok
            ? { ok: true, duplicate: Boolean(reply.duplicate), shotId }
            : { ok: false, reason: 'bridge submit HTTP ' + res.status + ' ' + (reply.error || '') };
          storyboardId = shotId;
          workflowId = shotId;
        }
      } catch (error) {
        fired = { ok: false, reason: String((error && error.message) || error) };
      }
      if (!fired.ok) {
        return {
          ready: false,
          clicked: false,
          workflowId,
          storyboardId,
          stageClicked: Boolean(storyboardClick.clicked),
          reason: 'bridge open-shot-image failed: ' + fired.reason,
        };
      }
      // 宿主消费=收件箱条目被 ack 消失;消费后 openAssetImageWorkflow 切
      // imageWorkflow 页(第二画布 swap 挂载),再交由详情检查面接管
      await waitFor(async () => {
        try {
          const inbox = await bridgeGet('/comfy/bridge/actions');
          return !(inbox.items || []).some((item) => item.kind === 'open-shot-image') || null;
        } catch {
          return null;
        }
      }, 30_000);
      await waitFor(() => document.querySelectorAll('[data-comfy-swap="comfy"]').length >= 2, 15_000);
      await visibleDelay();
      let lastDetail = null;
      const detail = await waitFor(() => {
        const text = document.body.innerText || '';
        const visibleRect = (node) => {
          if (!node) return null;
          const rect = node.getBoundingClientRect();
          const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
          const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
          return {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            visible:
              rect.width > 0 &&
              rect.height > 0 &&
              rect.right > 0 &&
              rect.bottom > 0 &&
              rect.left < viewportWidth &&
              rect.top < viewportHeight,
          };
        };
        const buttonTexts = Array.from(document.querySelectorAll('button')).map((node) => normalize(node));
        const inputValues = Array.from(document.querySelectorAll('input')).map((node) => node.value || '');
        const referenceNode = document.querySelector('[data-image-workflow-node-kind="reference"]');
        const generatedNode = document.querySelector('[data-image-workflow-node-kind="generated"]');
        const referenceNodeText = referenceNode ? normalize(referenceNode) : '';
        const generatedNodeText = generatedNode ? normalize(generatedNode) : '';
        const referenceInputValues = referenceNode
          ? Array.from(referenceNode.querySelectorAll('input')).map((node) => node.value || '')
          : [];
        const generatedInputValues = generatedNode
          ? Array.from(generatedNode.querySelectorAll('input')).map((node) => node.value || '')
          : [];
        const hasReferenceNode = Boolean(referenceNode) && (
          referenceNodeText.includes('参考') ||
          referenceInputValues.some((value) => value.trim().length > 0) ||
          Boolean(referenceNode.querySelector('img'))
        );
        const hasGeneratedNode = Boolean(generatedNode) && (
          (generatedNodeText.includes('分镜') && generatedNodeText.includes('成图')) ||
          generatedNodeText.includes('生成结果') ||
          generatedInputValues.some((value) => (value.includes('分镜') && value.includes('成图')) || value.includes('生成结果'))
        );
        const hasStoryboardWriteback = text.includes('选择回写分镜') || text.includes('分镜成图');
        const hasImageWorkflowCanvas = Boolean(document.querySelector('.react-flow'));
        const imageWorkflowNodeCount = document.querySelectorAll('.react-flow__node').length;
        const hasImageWorkflowNodes = imageWorkflowNodeCount >= 3;
        const hasImageWorkflowPromptNode = Boolean(document.querySelector('[data-image-workflow-node-kind="prompt"]'));
        const generatedPromptPanel = generatedNode?.querySelector('[data-toonflow-generated-prompt-panel]');
        const canvasRect = visibleRect(document.querySelector('.react-flow'));
        const generatedNodeRect = visibleRect(generatedNode);
        const generatedPromptPanelRect = visibleRect(generatedPromptPanel);
        const hasVisibleImageWorkflowCanvas = Boolean(canvasRect?.visible && canvasRect.width >= 480 && canvasRect.height >= 320);
        const hasVisibleGeneratedNode = Boolean(generatedNodeRect?.visible && generatedNodeRect.width >= 180 && generatedNodeRect.height >= 120);
        const hasVisibleDuplicateGeneratedPromptPanel = hasImageWorkflowPromptNode && Boolean(generatedPromptPanelRect?.visible && generatedPromptPanelRect.width >= 180 && generatedPromptPanelRect.height >= 80);
        const generatedPromptTextValues = generatedPromptPanel
          ? Array.from(generatedPromptPanel.querySelectorAll('textarea')).map((node) => node.value || '')
          : [];
        const promptNodeTextValues = Array.from(document.querySelectorAll('[data-image-workflow-node-kind="prompt"] textarea')).map((node) => node.value || '');
        const promptTextValues = hasImageWorkflowPromptNode ? promptNodeTextValues : generatedPromptTextValues;
        const hasNoDuplicateGeneratedPromptPanel = !(hasImageWorkflowPromptNode && Boolean(generatedPromptPanel));
        const hasNoVisibleDuplicateGeneratedPromptPanel = !hasVisibleDuplicateGeneratedPromptPanel;
        const hasEditableImageWorkflowPrompt = promptTextValues.some((value) => value.trim().length > 0);
        const hasRealProjectStoryboardPromptContract = promptTextValues.some((value) => {
          const lines = value
            .split(String.fromCharCode(10))
            .map((line) => line.trim())
            .filter(Boolean);
          return lines.some((line) => line.includes('@图1') && line.includes('为')) &&
            lines.some((line) => !line.includes('@图') && line.length >= 12);
        });
        const hasImageWorkflowSource = text.includes('来源') && text.includes('分镜视频生成') && text.includes('分镜成图');
        const imageWorkflowScope = document.querySelector('[data-scoped-image-workflow-summary]')?.closest('section') || document;
        const scopedButtonTexts = Array.from(imageWorkflowScope.querySelectorAll('button')).map((node) => normalize(node));
        const scopedText = imageWorkflowScope.innerText || '';
        const hasScopedImageWorkflowSummary = Boolean(imageWorkflowScope.querySelector('[data-scoped-image-workflow-summary]'));
        const hasNoGlobalImageWorkflowControls =
          !imageWorkflowScope.querySelector('[data-image-workflow-selector]') &&
          !imageWorkflowScope.querySelector('[data-image-workflow-global-action]');
        const hasNoGlobalImageWorkflowPalettes = !scopedText.includes('项目参考图');
        const hasImageWorkflowBackButton = scopedButtonTexts.some((text) => text === '返回');
        const hasImageWorkflowRunAction = scopedButtonTexts.some((text) => text.includes('运行生成'));
        const hasImageWorkflowWritebackAction = scopedButtonTexts.some((text) => text.includes('写回目标'));
        const checks = {
          hasReferenceNode,
          hasGeneratedNode,
          hasStoryboardWriteback,
          hasImageWorkflowCanvas,
          hasVisibleImageWorkflowCanvas,
          hasImageWorkflowNodes,
          hasImageWorkflowPromptNode,
          hasNoDuplicateGeneratedPromptPanel,
          hasVisibleGeneratedNode,
          hasNoVisibleDuplicateGeneratedPromptPanel,
          hasEditableImageWorkflowPrompt,
          hasRealProjectStoryboardPromptContract,
          hasImageWorkflowSource,
          hasScopedImageWorkflowSummary,
          hasNoGlobalImageWorkflowControls,
          hasNoGlobalImageWorkflowPalettes,
          hasImageWorkflowBackButton,
          hasImageWorkflowRunAction,
          hasImageWorkflowWritebackAction,
        };
        const missingChecks = Object.entries(checks)
          .filter(([, passed]) => !passed)
          .map(([name]) => name);
        const evidence = {
          ready: missingChecks.length === 0,
          ...checks,
          missingChecks,
          imageWorkflowNodeCount,
          canvasRect,
          generatedNodeRect,
          generatedPromptPanelRect,
          inputValues,
          promptTextValues,
          generatedPromptTextValues,
          referenceNodeText,
          generatedNodeText,
        };
        lastDetail = evidence;
        return evidence.ready ? evidence : null;
      }, 8_000) || lastDetail || (() => {
        const text = document.body.innerText || '';
        return {
          ready: false,
          reason: 'storyboard image workflow detail did not satisfy readiness checks',
          bodyText: text.slice(0, 1200),
        };
      })();
      return {
        ready: Boolean(detail?.ready),
        clicked: true,
        workflowId,
        storyboardId,
        stageClicked: Boolean(storyboardClick.clicked),
        detail,
      };
    };

    await waitFor(() => normalize(document.body).includes(projectName), 20_000);
    const projectClick = clickText(projectName);
    await visibleDelay();
    await waitFor(() => captureVisibleWorkflowDomEvidence().hasWorkflowTab, 20_000);
    const workflowClick = clickText('MY 工作流', true);
    const workflowFallbackClick = workflowClick.clicked
      ? { clicked: false, text: '' }
      : clickText('MY 工作流');
    await visibleDelay();
    const switcherEvidence = await waitFor(() => {
      const evidence = captureVisibleWorkflowDomEvidence();
      return evidence.hasStageSwitcher ? evidence : null;
    }, 20_000);
    await waitFor(async () => {
      const data = await inspectProjectData();
      return data.chapterId === chapterId && data.chapterTitle === chapterTitle ? data : null;
    }, 20_000);
    if (!switcherEvidence) {
      const realProject = await inspectProjectData();
      const domEvidence = captureVisibleWorkflowDomEvidence();
      return {
        source: realProject.source,
        clickedWorkflow: Boolean(workflowClick.clicked || workflowFallbackClick.clicked || normalize(document.body).includes('MY 工作流')),
        clickedProject: Boolean(projectClick.clicked),
        completed: false,
        progress: 0,
        results: [],
        chapterAutoVideo: { enabled: autoVideoEnabled },
        firstShotPreview: { enabled: firstShotPreviewEnabled },
        productionCanvasVideo: { enabled: productionCanvasVideoEnabled },
        realProject,
        error: 'stage switcher was not visible',
        domEvidence,
      };
    }

    const stages = [
      { id: 'manuals', label: '风格与导演' },
      { id: 'novel', label: '小说导入' },
      { id: 'script', label: '剧本生产阶段' },
      { id: 'assets', label: '剧本资产管理' },
      { id: 'storyboard', label: '分镜视频生成' },
      { id: 'workbench', label: '视频工作台' },
    ];
    const results = [];
    for (const stage of stages) {
      console.info('[visible-run] stage ' + stage.id + ' start ' + stage.label);
      const stageClick = await clickStage(stage);
      const evidence = await waitFor(async () => {
        const data = await inspectProjectData();
        const checked = verifyRealProjectStageEvidence(stage, data);
        return checked.ready ? { ...checked, data } : null;
      }, 8_000);
      const data = evidence?.data || await inspectProjectData();
      console.info('[visible-run] stage ' + stage.id + ' ready=' + Boolean(evidence?.ready) + ' storyboards=' + data.storyboards + ' videoCandidates=' + data.videoCandidates);
      results.push({
        id: stage.id,
        label: stage.label,
        clicked: Boolean(stageClick.clicked),
        clickedText: stageClick.text,
        ready: Boolean(evidence?.ready),
        domEvidence: evidence?.domEvidence || captureVisibleWorkflowDomEvidence(),
      });
    }

    const chapterAutoVideo = await runChapterAutoVideoFlow();
    const firstShotPreview = await runFirstShotPreviewFlow();
    const productionCanvasVideo = await runProductionCanvasVideoFlow();
    const stopAfterMediaAction = (autoVideoEnabled && (
      chapterAutoVideo.terminalStage !== 'completed'
      || chapterAutoVideo.timedOut
      || chapterAutoVideo.finalVideoEvidenceError
      || !chapterAutoVideo.finalVideoEvidence
    )) || (firstShotPreviewEnabled && (
      firstShotPreview.terminalStatus !== 'succeeded'
      || firstShotPreview.timedOut
      || !firstShotPreview.currentSlot
    ));
    const storyboardImageWorkflowDetail = stopAfterMediaAction
      ? { ready: false, skippedAfterMediaActionFailure: true }
      : await openRealProjectStoryboardImageWorkflowDetail();
    const derivativeImageWorkflowDetail = stopAfterMediaAction
      ? { ready: false, skippedAfterMediaActionFailure: true }
      : await openRealProjectDerivativeImageWorkflowDetail();
    const realProject = await inspectProjectData();
    return {
      source: realProject.source,
      clickedWorkflow: Boolean(workflowClick.clicked || workflowFallbackClick.clicked || normalize(document.body).includes('MY 工作流')),
      clickedProject: Boolean(projectClick.clicked),
      completed: results.every((item) => item.clicked && item.ready),
      progress: results.filter((item) => item.ready).length / results.length * 100,
      results,
      chapterAutoVideo,
      firstShotPreview,
      productionCanvasVideo,
      storyboardImageWorkflowDetail,
      derivativeImageWorkflowDetail,
      realProject,
      domEvidence: captureVisibleWorkflowDomEvidence(),
    };
  })()`;
}

const childEnv = {
  ...process.env,
  ELECTRON_ENABLE_LOGGING: "1",
  MYSTUDIO_SMOKE_STEP_DELAY_MS: String(safeStepDelayMs),
  MYSTUDIO_SMOKE_BACKGROUND: runInBackground ? "1" : "0",
};
if (runRealProject) {
  childEnv.MYSTUDIO_WORKFLOW_REAL_PROJECT = "1";
  if (runInBackground) childEnv.MYSTUDIO_SMOKE = "1";
} else {
  childEnv.MYSTUDIO_SMOKE = "1";
  childEnv.MYSTUDIO_SMOKE_WORKFLOW_STEPWISE = "1";
  if (!runInBackground) {
    childEnv.MYSTUDIO_SMOKE_FOREGROUND = "1";
    childEnv.MYSTUDIO_SMOKE_KEEP_OPEN = "1";
  }
}

const child = spawn(
  appBin,
  [`--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDataDir}`],
  {
    cwd: process.cwd(),
    detached: true,
    env: childEnv,
    stdio: "ignore",
  },
);
let runPassed = false;

try {
  const page = await waitForPageTarget();
  if (runInBackground) {
    focusSamples.push(sampleFrontmostApplication("after CDP target appeared"));
  } else {
    await ensureAppIsForeground(child.pid, "after app launch");
  }
  const result = await runVisibleWorkflow(page, child.pid, focusSamples);
  if (runInBackground) {
    focusSamples.push(sampleFrontmostApplication("after workflow clicks"));
  }
  const frontmostApp = runInBackground ? "" : result.frontmostApp;
  const foregroundViolation = hasMYStudioForegroundViolation(focusSamples);
  const focusFailure = runInBackground
    ? foregroundViolation
    : (process.platform === "darwin" && frontmostApp !== appProcessName) ||
      result.windowVisibility !== "visible" ||
      result.documentHasFocus !== true;
  const failedStages = result.results.filter((stage) => !stage.clicked || !stage.ready);
  const runtimeProblems = Array.isArray(result.runtimeProblems)
    ? result.runtimeProblems
    : [];
  const baseReport = {
    mode: runMode,
    appBin,
    userDataDir,
    debugPort,
    runRealProject,
    runChapterAutoVideo,
    runFirstShotPreview,
    runProductionCanvasVideo,
    chapterAutoVideo: result.chapterAutoVideo,
    firstShotPreview: result.firstShotPreview,
    productionCanvasVideo: result.productionCanvasVideo,
    frontmostApp,
    windowVisibility: result.windowVisibility,
    documentHasFocus: result.documentHasFocus,
    focusSamples,
    foregroundViolation,
    cloneAssetReferenceRepairs: realProjectRun?.assetReferenceRepairs || [],
    cloneWorkflowResourceAssets: realProjectRun?.workflowResourceAssets || null,
    remotionRuntimeReuse: realProjectRun?.remotionRuntimeReuse || null,
    result,
    failedStages,
    runtimeProblems,
  };
  if (runRealProject) {
    const diskRealProject = inspectClonedProjectData(userDataDir, realProjectRun?.projectId);
    const realProjectEvidence = { ...(result.realProjectEvidence || {}), ...diskRealProject };
    // 页内 inspectProjectData 的快照（此前从未绑定——长期被 runtimeProblems 短路掩护的休眠地雷）
    const realProject = result.realProject || diskRealProject;
    const expectedStoryboards = Number(realProjectRun?.expectedStoryboards ?? diskRealProject.expectedStoryboards);
    const storyboardPaletteImages = result.derivativeImageWorkflowDetail?.storyboardPaletteImages;
    const scopedDerivativePaletteAbsent = storyboardPaletteImages?.sectionFound === false;
    const chapterAutoVideo = result.chapterAutoVideo || { enabled: false };
    const firstShotPreview = result.firstShotPreview || { enabled: false };
    const autoVideoAudit = runChapterAutoVideo
      ? {
          ...auditVisibleAutoVideo({ chapterAutoVideo, userDataDir }),
          mode: "strict",
          required: true,
        }
      : {
          ok: true,
          expectedRoot: "",
          issues: [],
          mode: "observation",
          required: false,
          timelineEvidenceObserved: chapterAutoVideo.hasCurrentTimelineEvidence === true,
          timelineEvidenceStatus:
            chapterAutoVideo.hasCurrentTimelineEvidence === true
              ? "observed"
              : "not-observed",
        };
    const autoVideoFailed = runChapterAutoVideo && !autoVideoAudit.ok;
    const firstShotPreviewAudit = runFirstShotPreview
      ? {
          ...auditVisibleFirstShotPreview({
            firstShotPreview,
            userDataDir,
            expected: {
              projectId: realProjectRun.projectId,
              chapterId: realProjectRun.chapterId,
              shotId: realProjectRun.firstStoryboardId,
              shotRevision: realProjectRun.firstShotRevision,
            },
          }),
          mode: "strict",
          required: true,
        }
      : {
          ok: true,
          expectedRoot: "",
          expectedOutputPath: "",
          actualSha256: "",
          mediaProbe: null,
          issues: [],
          mode: "observation",
          required: false,
        };
    const firstShotPreviewFailed = runFirstShotPreview && !firstShotPreviewAudit.ok;
    const productionCanvasVideo = result.productionCanvasVideo || { enabled: false };
    const productionCanvasVideoAudit = runProductionCanvasVideo
      ? {
          ...auditVisibleProductionCanvasVideo({
            productionCanvasVideo,
            expected: {
              chapterId: realProjectRun.chapterId,
              expectedStoryboards: Number(realProjectRun?.expectedStoryboards),
            },
          }),
          mode: "strict",
          required: true,
        }
      : {
          ok: true,
          issues: [],
          mode: "observation",
          required: false,
        };
    const productionCanvasVideoFailed = runProductionCanvasVideo && !productionCanvasVideoAudit.ok;
    const failed =
      !(expectedStoryboards > 0) ||
      result.source !== "real-project-clone" ||
      !result.clickedWorkflow ||
      !result.completed ||
      failedStages.length > 0 ||
      runtimeProblems.length > 0 ||
      diskRealProject.projectSkillsReady !== true ||
      (realProjectName && realProject.projectName !== realProjectName) ||
      realProject.chapterId !== realProjectChapterId ||
      (realProjectChapterTitle && realProject.chapterTitle !== realProjectChapterTitle) ||
      realProject.sourceLength < 8000 ||
      realProject.storyboards !== expectedStoryboards ||
      realProject.storyboardsWithMediaPath !== expectedStoryboards ||
      realProject.storyboardImageWorkflowsReady !== realProject.storyboardImageWorkflows ||
      realProject.totalStoryboardDuration <= 0 ||
      realProject.totalTrackDuration !== realProject.totalStoryboardDuration ||
      diskRealProject.storyboardsWithWorkflow !== expectedStoryboards ||
      diskRealProject.storyboardImageWorkflows !== expectedStoryboards ||
      diskRealProject.storyboardImageWorkflowsReady !== expectedStoryboards ||
      realProject.derivedAssetPlan < 3 ||
      realProject.derivedAssets < 3 ||
      diskRealProject.derivedAssets < 3 ||
      realProject.derivedImageWorkflows < 3 ||
      realProject.derivedImageWorkflowsReady < 3 ||
      !result.storyboardImageWorkflowDetail?.ready ||
      !result.derivativeImageWorkflowDetail?.ready ||
      !scopedDerivativePaletteAbsent ||
      realProject.productionTracks < 1 ||
      realProject.videoCandidates < 1 ||
      realProject.hasSmokeTemplate ||
      autoVideoFailed ||
      focusFailure ||
      firstShotPreviewFailed ||
      productionCanvasVideoFailed;
    writeVisibleRunReport({
      ...baseReport,
      source: result.source,
      ok: !failed,
      autoVideoFailed,
      autoVideoAudit,
      firstShotPreviewFailed,
      firstShotPreviewAudit,
      productionCanvasVideoFailed,
      productionCanvasVideoAudit,
      realProjectEvidence: { ...realProjectEvidence, expectedStoryboards },
    });
    if (failed) {
      console.error(JSON.stringify({ ...result, frontmostApp }, null, 2));
      process.exitCode = 1;
    } else {
      runPassed = true;
      console.log(
        `[${runMode}-run] ChapterVideo chapter001 clicked through${runInBackground ? " in background" : " and left open"}: pid=${child.pid}, project=${realProject.projectName}, chapter=${realProject.chapterId}, storyboards=${realProject.storyboards}/${expectedStoryboards}, derivedAssets=${realProject.derivedAssets}, derivedImageWorkflows=${realProject.derivedImageWorkflowsReady}/${realProject.derivedImageWorkflows}, videoCandidates=${realProject.videoCandidates}, autoVideoStage=${chapterAutoVideo.terminalStage || "disabled"}, firstShotStatus=${firstShotPreview.terminalStatus || "disabled"}, frontmostApp=${frontmostApp || "unchanged"}, userDataDir=${userDataDir}`,
      );
    }
  } else if (
    result.source !== "isolated-smoke-project" ||
    !result.clickedWorkflow ||
    !result.completed ||
    failedStages.length > 0 ||
    runtimeProblems.length > 0 ||
    focusFailure
  ) {
    writeVisibleRunReport({
      ...baseReport,
      source: result.source,
      ok: false,
    });
    console.error(JSON.stringify({ ...result, frontmostApp }, null, 2));
    process.exitCode = 1;
  } else {
    writeVisibleRunReport({
      ...baseReport,
      source: result.source,
      ok: true,
    });
    runPassed = true;
    console.log(
      `[${runMode}-run] workflow clicked through${runInBackground ? " in background" : " and left open"}: pid=${child.pid}, progress=${result.progress}, frontmostApp=${frontmostApp || "unchanged"}, userDataDir=${userDataDir}`,
    );
  }
} catch (error) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  console.error(errorMessage);
  if (runInBackground) {
    focusSamples.push(sampleFrontmostApplication("after workflow failure"));
  }
  try {
    writeVisibleRunReport({
      ok: false,
      mode: runMode,
      source: runRealProject
        ? "real-project-clone"
        : "isolated-smoke-project",
      appBin,
      userDataDir,
      debugPort,
      runRealProject,
      runChapterAutoVideo,
      runFirstShotPreview,
      windowVisibility: null,
      documentHasFocus: null,
      focusSamples,
      foregroundViolation: hasMYStudioForegroundViolation(focusSamples),
      error: errorMessage,
    });
  } catch (reportError) {
    console.error(
      `[visible-run] failed to write failure report: ${reportError instanceof Error ? reportError.message : String(reportError)}`,
    );
  }
  process.exitCode = 1;
} finally {
  if (runPassed && !runInBackground) child.unref();
  else await terminateSpawnedApp(child, { logPrefix: `[${runMode}-run]` });
}
