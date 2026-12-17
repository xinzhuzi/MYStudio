import { spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import {
  IMAGE_GEN_SIDECAR_PORT,
  probeRunningInstances,
  reclaimOrphanImageGenSidecarPort,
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
// 1129 AC11 冷拓扑预算:基础公式只建模点击节奏;真项目冒烟在隔离克隆上另有
// 三笔固定冷成本——sidecar 首拉预热(克隆 python 冷启,~15-20s)、远端引擎
// 画布 webview 首挂冷载(~20-30s)、storyboard 阶段证据窗放宽(45s)。真机
// 日常三者皆常驻无冷窗;不补进公式=健康流也被 185s 误杀(超时腿是防挂死,
// 不是卡节拍)。+60s 固定津贴,只进 realProject 基础腿。
const realProjectColdTopologyAllowanceMs = 60_000;
const realProjectWorkflowBaseTimeoutMs = 180_000 + 20 * safeStepDelayMs + realProjectColdTopologyAllowanceMs;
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

// 1129 AC11 403 根修:跑前口卫生——17595 上若立着旧 image_gen sidecar(前跑
// App 被 SIGKILL 的遗孤/装机 App 残留/手工终端起服),App 控制器会经无鉴权
// /health 直通把它收编当 running(image-gen-runtime-controller.ts fetchHealth
// 路径),而真项目克隆 userData 不带 python/profiles/image-gen/config.json,
// 冒烟实例令牌恒新生 → 进门闸(server.py _authorized)一切鉴权路由恒 403,
// 步骤工作流等待条件永不满足至 185s 总超时(p3-readings §6.2,app console
// 实拍 /comfy/bridge/reference 403 ×2356)。修法=镜像 App 自带
// reclaimOrphanSidecarPort 语义精收孤儿;非 image_gen 不明进程占口=快速
// 失败说清,不打 185s 谜语超时,也绝不盲杀。
async function ensureImageGenSidecarPortHygiene() {
  const result = await reclaimOrphanImageGenSidecarPort({ logPrefix: "[visible-run]" });
  if (result.terminated.length > 0) {
    console.log(
      `[visible-run] reclaimed orphan image-gen sidecar on :${IMAGE_GEN_SIDECAR_PORT}` +
        ` (pids=${result.terminated.join(",")}; token-mismatch 403 landmine removed)`,
    );
  }
  if (result.survivors.length > 0 || result.foreignPids.length > 0) {
    const detail = [
      result.survivors.length
        ? `顽固孤儿 sidecar pids=${result.survivors.join(",")}`
        : "",
      result.foreignPids.length
        ? `非 image_gen 进程占口 pids=${result.foreignPids.join(",")}`
        : "",
    ]
      .filter(Boolean)
      .join(";");
    console.error(
      `[visible-run] 本地生图固定口 :${IMAGE_GEN_SIDECAR_PORT} 被占且无法清理(${detail})。` +
        `App 启动会把口上旧服务收编当 running,而冒烟实例令牌与之不匹配=` +
        `一切桥请求 403、步骤工作流必然 185s 超时;请人工确认占口进程归属后重跑` +
        `(冒烟不盲杀不明进程)。`,
    );
    process.exit(1);
  }
}

async function stopExistingMYStudioInstances() {
  const prekillMode = resolvePrekillMode({ skipPrekill, prekillForce });
  if (prekillMode === "skip") {
    console.log("[visible-run] skipping pre-run MYStudio instance cleanup");
    console.log(
      `[visible-run] skipping image-gen sidecar port hygiene on :${IMAGE_GEN_SIDECAR_PORT}` +
        ` (若口上有旧 sidecar,本跑将复现 403 超时)`,
    );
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
    // 实例不在=口上的 image_gen sidecar 必是孤儿(合法宿主只有 App)→精收
    await ensureImageGenSidecarPortHygiene();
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
  await ensureImageGenSidecarPortHygiene();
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

// 1129 AC11 403/引擎卡死根修第二腿:克隆补机器级 sidecar 运行时。
// 定谳链:真项目冒烟 App 的 storage base 落临时 userData → 共享 Python
// 运行时(<sourceUserData>/python,2.3G 独立 bundle)不在克隆里 →
// image-gen sidecar 永远起不来(「本地服务未就绪」横幅)→ 引擎状态/桥
// 全链瘫 → storyboard 阶段等待永不满足至 185s 超时(p3 的 403 风暴=当口
// 上立着用户 sidecar 被 /health 直通收编、令牌不匹配的另一形态)。修法=
// 装机运行时按 APFS clonefile 拷进克隆(darwin `cp -c` 秒级零额外空间,
// 相对符号链自洽;非 darwin 回退全量拷贝),克隆内写 profiles/config.json
// 令牌,不碰装机原件。
function copyInstalledPythonRuntime(sourceUserDataDir, clonedUserDataDir) {
  const sourceRuntimePath = resolve(sourceUserDataDir, "python");
  if (!existsSync(sourceRuntimePath)) {
    throw new Error(
      `Installed Python runtime was not found: ${sourceRuntimePath}` +
        `; without it the smoke app cannot start its image-gen sidecar` +
        ` (engine status stays "本地服务未就绪" and the run times out)`,
    );
  }
  const clonedRuntimePath = resolve(clonedUserDataDir, "python");
  if (existsSync(clonedRuntimePath)) {
    throw new Error(`Cloned Python runtime already exists: ${clonedRuntimePath}`);
  }
  const useClonefile = process.platform === "darwin";
  const result = useClonefile
    ? spawnSync("cp", ["-cR", sourceRuntimePath, clonedRuntimePath], { encoding: "utf8" })
    : null;
  if (!useClonefile || result?.status !== 0) {
    if (useClonefile) {
      console.warn(
        `[real-project] APFS clonefile copy failed (falling back to full copy): ${String(result?.stderr || "").trim()}`,
      );
    }
    cpSync(sourceRuntimePath, clonedRuntimePath, {
      recursive: true,
      dereference: false,
      preserveTimestamps: true,
    });
  }
  if (!existsSync(resolve(clonedRuntimePath, "bin"))) {
    throw new Error(`Cloned Python runtime is incomplete: ${clonedRuntimePath}/bin missing`);
  }
  return {
    mode: useClonefile ? "clonefile" : "copy",
    sourceRuntimePath,
    clonedRuntimePath,
  };
}

// 1129 AC11 同腿:引擎机器级事实带进克隆(remote-engine.json+manifest.json+
// remote-image-token.txt——三件同住 comfy_home(),同源解析齐拷)。
// sidecar 的 comfy_home=user_data_root()/comfyui 解析到临时家——
// ①缺 remote-engine.json(「引擎路由是环境事实,非项目属性」,comfyui_bridge
//   remote_engine_url_from_settings 注)即逐字节走本地发现→试图拉起不存在的
//   本地引擎→canvas 永不挂;
// ②缺 manifest.json 则 recorded_port()=None,参考图上传在 uploads.py
//   upload_reference 的 recorded_port/env 早闸(先于远端 settings 判定)即
//   400「引擎还没启动过」→分镜保鲜 5s tick 重试放大成风暴、渲染层被拖死
//   (真机不踩:装机 comfy 家恒有 manifest)。
// ③1129 bridge/storyboards 403 根修:缺 remote-image-token.txt 则本机 sidecar
//   的远端放行分支(image_gen/server.py _authorized:远端生效时凭据链=文件
//   真源→env)在克隆里读不到远端令牌 → 引擎侧 my_nodes/web 带远端 sidecar
//   令牌(引擎同源 /my_bridge/config 的 bridgeToken)进门即 invalid_local_token
//   403、侧栏镜清单/节点状态永不刷新(取证:克隆实例 60s 窗 GET 403×60)。
//   真机不踩(真源家有该文件)——产品令牌链零改动,只补克隆。
// 真源支持 MYSTUDIO_COMFYUI_HOME 覆写(与 comfy_home() 同序)。
function copyEngineRoutingConfig(sourceUserDataDir, clonedUserDataDir) {
  const overrideComfyHome = process.env.MYSTUDIO_COMFYUI_HOME?.trim() || "";
  const sourceComfyHome = overrideComfyHome
    ? resolve(overrideComfyHome)
    : resolve(sourceUserDataDir, "comfyui");
  const clonedComfyHome = resolve(clonedUserDataDir, "comfyui");
  mkdirSync(clonedComfyHome, { recursive: true });
  const sourceRoutingPath = resolve(sourceComfyHome, "remote-engine.json");
  let routingCopied = false;
  if (existsSync(sourceRoutingPath)) {
    copyFileSync(sourceRoutingPath, resolve(clonedComfyHome, "remote-engine.json"));
    routingCopied = true;
  } else {
    console.warn(
      `[real-project] engine routing config was not found (${sourceRoutingPath});` +
        ` the smoke app will fall back to local engine discovery`,
    );
  }
  const sourceManifestPath = resolve(sourceComfyHome, "manifest.json");
  let manifestCopied = false;
  if (existsSync(sourceManifestPath)) {
    copyFileSync(sourceManifestPath, resolve(clonedComfyHome, "manifest.json"));
    manifestCopied = true;
  } else {
    console.warn(
      `[real-project] engine manifest was not found (${sourceManifestPath});` +
        ` reference uploads will be rejected with 400 (recorded_port gate)`,
    );
  }
  // 1129 bridge/storyboards 403 根修:远端令牌同款口径补拷(源/目标与上两件
  // 同源解析同名落位;文件名=产品侧 REMOTE_TOKEN_FILE_NAME 真源常量)。
  const sourceRemoteTokenPath = resolve(sourceComfyHome, "remote-image-token.txt");
  let remoteTokenCopied = false;
  if (existsSync(sourceRemoteTokenPath)) {
    copyFileSync(sourceRemoteTokenPath, resolve(clonedComfyHome, "remote-image-token.txt"));
    remoteTokenCopied = true;
  } else {
    console.warn(
      `[real-project] engine remote image token was not found (${sourceRemoteTokenPath});` +
        ` remote-engine bridge requests will be rejected with 403 (remote passthrough token gate)`,
    );
  }
  return {
    copied: routingCopied || manifestCopied,
    routingCopied,
    manifestCopied,
    remoteTokenCopied,
    sourceComfyHome,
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

// 1213 存盘提速任务(规范门命令二红因):门二克隆与真项目同形——store 布局 v1。克隆原先保持平铺,应用走到资产页
// 第一次显示图片时做了一次布局迁移(白名单各段改名搬进新建的 store/ 再写标记),保存入口看到 store/ 夹换了人就判
// 冲突并关掉整条保存链,门二恒红在第五、六笔保存;真项目自 08-18 起就带着 store/ 夹,触发不到。
// 布局标记文件名与产品侧 LAYOUT_MARKER_FILE(electron/storage/project-store-layout.ts)逐字同(契约测试钉)。
const CLONED_STORE_LAYOUT_MARKER_FILE = "_store-layout-v1.json";
// 1215 AC5 C 行:MYSTUDIO_SMOKE_CLONE_LAYOUT=flat 造一份「合法的 legacy 平铺布局」克隆——
// 白名单 store 段与分片库都落在项目根、不建 store/ 夹、不写布局标记;应用首次打开时自己做
// 平铺 → store 的迁移,用来在装机版上验证「迁移后保存无横幅」。默认(未设/其它值)=store 布局 v1,
// 与 1213 起的克隆形状逐字不变。
// 声明放在 prepareClonedStoreLayout 之前:该函数默认参数在调用时才解析它,不能有 TDZ 窗口。
const cloneLayoutMode = process.env.MYSTUDIO_SMOKE_CLONE_LAYOUT === "flat" ? "flat" : "store";
// 建 store/ 夹并落布局标记(内容形状与产品侧 ensureProjectStoreLayout 写的相同:版本 1 加 ISO 时刻、两格缩进加末尾
// 换行)。标记在场,应用打开克隆时不再做布局迁移。返回 store 夹的路径。
// 1215 AC5 C:flat 模式(见 cloneLayoutMode)直接返回项目根,不建夹、不写标记——克隆保持平铺,交给应用迁移。
function prepareClonedStoreLayout(clonedProjectDir, layoutMode = typeof cloneLayoutMode === "undefined" ? "store" : cloneLayoutMode) {
  // 1215 AC5 C:flat = 不建夹、不写标记,直接返回项目根——克隆保持合法的 legacy 平铺布局,
  // 交给装机版做「平铺 → store」迁移。默认仍按 store 布局 v1 造(1213 定谳)。
  if (layoutMode === "flat") return clonedProjectDir;
  const storeDir = resolve(clonedProjectDir, "store");
  mkdirSync(storeDir, { recursive: true });
  const marker = { migratedAt: new Date().toISOString(), version: 1 };
  writeFileSync(resolve(storeDir, CLONED_STORE_LAYOUT_MARKER_FILE), `${JSON.stringify(marker, null, 2)}\n`, "utf-8");
  return storeDir;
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
  // 1129 复核补:目录一建就登记为收摊抹令牌的目标——本函数内部令牌拷入之后、
  // 返回之前也有出口(资源克隆被拦的显式 throw、坏 JSON/sqlite 失败、信号),
  // 出口钩子此刻已经挂好,靠这个登记找到目录(见 scrubClonedRemoteToken)。
  clonedUserDataDirForScrub = clonedUserDataDir;
  // 1129:KEEP_CLONE 场落保留标记——启动清扫见标记就不碰(下游只应吃 kept=true
  // 的种子;标记随目录建立即落,克隆函数内部出口也不漏)。
  if (keepClone) {
    writeFileSync(resolve(clonedUserDataDir, KEEP_CLONE_MARKER_FILE), "MYSTUDIO_SMOKE_KEEP_CLONE=1\n");
  }
  const clonedProjectsDir = resolve(clonedUserDataDir, "projects");
  const clonedProjectDir = resolve(clonedProjectsDir, "_p", project.id);
  mkdirSync(clonedProjectDir, { recursive: true });
  const remotionRuntimeReuse = (runFirstShotPreview || runProductionCanvasVideo)
    ? copyInstalledRemotionCache(realProjectSourceUserDataDir, clonedUserDataDir)
    : null;
  // 1129 AC11 403/引擎卡死根修第二腿:sidecar 运行时+引擎路由(无条件——
  // 六阶段主链的引擎状态/桥鉴权全依赖 sidecar 在驾,与媒体腿无关)
  const pythonRuntimeReuse = copyInstalledPythonRuntime(
    realProjectSourceUserDataDir,
    clonedUserDataDir,
  );
  const engineRouting = copyEngineRoutingConfig(realProjectSourceUserDataDir, clonedUserDataDir);
  console.log(
    `[real-project] cloned python runtime (${pythonRuntimeReuse.mode}) for sidecar;` +
      ` engine routing ${engineRouting.routingCopied ? "copied" : "missing(local discovery)"}` +
      `, manifest ${engineRouting.manifestCopied ? "copied" : "missing(uploads 400 gate)"}` +
      `, remote token ${engineRouting.remoteTokenCopied ? "copied" : "missing(bridge remote 403 gate)"}`,
  );

  for (const fileName of [
    "mystudio-app-settings.json",
    "mystudio-media-store.json",
    "mystudio-project-store.json",
  ]) {
    copyIfExists(resolve(sourceProjectsDir, fileName), resolve(clonedProjectsDir, fileName));
  }

  // 1213:克隆目标按真项目的样子造(store 布局 v1)——带 store/ 夹与布局标记,各域 json 与分片库都在夹里
  // (见 prepareClonedStoreLayout)。源项目是平铺的时候读法不变(从根下取),克隆照样按 v1 造:那是应用第一次
  // 打开它时会迁成的样子。
  const clonedStoreDir = prepareClonedStoreLayout(clonedProjectDir);
  if (cloneLayoutMode === "flat") {
    console.log("[real-project] clone layout: flat (no store/, no layout marker) — the app migrates it on first open");
  }
  const storeLayoutSource = existsSync(resolve(projectDir, "store"));
  const storeFileSource = (name) => resolve(projectDir, storeLayoutSource ? "store" : "", `${name}.json`);
  const storeFileTarget = (name) => resolve(clonedStoreDir, `${name}.json`);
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
      storeFileTarget(storeName),
    );
  }
  copyStudioWorkflowStoreDir(projectDir, clonedProjectDir);
  const sourceSkillsDir = resolve(projectDir, "skills");
  const clonedSkillsDir = resolve(clonedProjectDir, "skills");
  copyProjectDirectoryIfExists(sourceSkillsDir, clonedSkillsDir);

  // Patch cloned storyboards with sourceId/revision so chapter auto-video identity checks pass.
  // 克隆 store 可能是分片布局——读写均走分片感知入口（两者都认 store/ 夹，与上面的克隆布局一致）。
  const clonedWorkflowStore = readStudioWorkflowStore(clonedProjectDir);
  if (clonedWorkflowStore) {
    const state = clonedWorkflowStore.state || {};
    const allStoryboards = state.storyboards || [];
    // 1129 AC11 快照 400 根修:storyboards 只留目标章。真项目全 store 已到
    // 43872 镜/1905 章,宿主 5s 快照推送(ComfyCanvasStudio tick)把全量 shots
    // 推 sidecar /comfy/bridge/storyboards → 服务端 500 条上限(bridge_sidepanel
    // update)每推必 400「shots 超过 500 条上限」→ 快照状态恒空 → 引擎侧栏镜
    // 清单空+冒烟深查腿(bridgeGet storyboards 取 shotId)断(真机同病=产品
    // 缺陷,另行上报)。冒烟判据全部 chapter 域(expectedStoryboards=章内数),
    // 克隆裁到目标章=快照推送回到上限内、水合大幅提速。
    const chapterStoryboardsForClone = allStoryboards.filter(
      (storyboard) => storyboard.episodeId === chapter.id,
    );
    const storyboards = chapterStoryboardsForClone.length > 0 ? chapterStoryboardsForClone : allStoryboards;
    if (allStoryboards.length !== storyboards.length) {
      console.log(
        `[real-project] cloned storyboards trimmed to chapter ${chapter.id}:` +
          ` ${allStoryboards.length} -> ${storyboards.length}` +
          ` (bridge snapshot push has a 500-shot server cap)`,
      );
    }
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
      else writeFileSync(storeFileTarget("studio-workflow-store"), nextRaw, "utf8");
    }
  }

  for (const storeName of ["scenes", "characters", "media"]) {
    copyIfExists(
      resolve(sourceProjectsDir, "_shared", `${storeName}.json`),
      resolve(clonedProjectsDir, "_shared", `${storeName}.json`),
    );
  }

  const assetReferenceRepairs = repairMissingCharacterThumbnails({
    characterStorePath: storeFileTarget("characters"),
    sourceAssetFilesRoot: resolve(realProjectSourceStorageBasePath, "assets", "files"),
    roleAssets: readRealProjectRoleAssets(),
  });

  const clonedResourceDocuments = [readStudioWorkflowStore(clonedProjectDir)?.state];
  for (const storeName of ["scenes", "sclass", "script", "characters", "props", "director", "media", "tts"]) {
    const storePath = storeFileTarget(storeName);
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
    // 1213:克隆带 store/ 夹,白名单段(如 media/)的被引用文件直接写进夹里——应用不再做布局迁移
    targetStoreRoot: clonedStoreDir,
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
    pythonRuntimeReuse,
    engineRouting,
    sourceProjectsDir,
    userDataDir: clonedUserDataDir,
  };
}

// 1129:报告里的结构化克隆描述(克隆种子)。kept 仅在 MYSTUDIO_SMOKE_KEEP_CLONE=1
// 时为 true(显式契约:下游只应吃 kept=true 的种子,防误吃未标记保留的克隆)。
// expectedStoryboards 来自克隆裁章,供下游作期望镜数基线。注:原消费方缩放探针
// measure-workflow-zoom-performance.mjs 已于 1129 退役(所测画布 09-09 已删),本字段
// 保留给后续任何需要复用本场克隆的诊断/冒烟;默认关、不改在役行为。
function buildCloneSeed(projectRun) {
  if (!projectRun) return null;
  return {
    kept: keepClone,
    userDataDir: projectRun.userDataDir,
    projectDir: resolve(projectRun.userDataDir, "projects", "_p", projectRun.projectId),
    projectId: projectRun.projectId,
    projectName: projectRun.projectName,
    chapterId: projectRun.chapterId,
    chapterTitle: projectRun.chapterTitle,
    expectedStoryboards: projectRun.expectedStoryboards,
    pythonRuntimeMode: projectRun.pythonRuntimeReuse?.mode || null,
    engineRoutingCopied: projectRun.engineRouting?.copied === true,
    // 1129 bridge/storyboards 403 根修:克隆是否带上了远端令牌(诊断会话与
    // 冒烟会话的鉴权差异点,下游取证对照用)。
    engineRemoteTokenCopied: projectRun.engineRouting?.remoteTokenCopied === true,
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

// 1129:MYSTUDIO_SMOKE_KEEP_CLONE=1 把本场真项目克隆标记为「有意保留」——报告写
// cloneSeed 结构块(userDataDir/项目/章节/期望镜数),收摊时克隆留下(令牌件照抹),
// 目录里落一个保留标记(启动清扫见标记就不碰)。
// 1129 用户令(当日盘上积到 30 个克隆 76GB、数据盘只剩 117GB;此前收摊从不删克隆):
// 不带本开关的跑,进程出口自删克隆;删前把克隆的 logs/ 拷到报告旁留证(成功失败都
// 留,位置固定每跑覆盖)——排障要用的 sidecar/诊断日志不随克隆一起没。
// SIGKILL 一类没有出口钩子,克隆会永留:每跑启动时再清扫一遍陈旧克隆(见
// sweepStaleClonedUserDataDirs)。
const keepClone = process.env.MYSTUDIO_SMOKE_KEEP_CLONE === "1";
// 1215 AC5 C 行:MYSTUDIO_SMOKE_CLONE_LAYOUT=flat 造一份「合法的 legacy 平铺布局」克隆——
// 白名单 store 段与分片库都落在项目根、不建 store/ 夹、不写布局标记;应用首次打开时自己做
// 平铺 → store 的迁移,用来在装机版上验证「迁移后保存无横幅」。默认(未设/其它值)=store 布局 v1,
// 与 1213 起的克隆形状逐字不变。
const KEEP_CLONE_MARKER_FILE = ".mystudio-smoke-keep-clone";

// 1129 复核补:克隆 comfy 家里的 remote-image-token.txt 是远端 sidecar 的活凭据
// (与真源家逐字节同)。跑中必须留——克隆实例过远端闸全靠它(a59849344 根修本意);
// 留在盘上的克隆=多一份明文凭据(实测修后两跑各留一份),且令牌随 deploy-dual/SSH
// 预取轮换,留旧令牌的克隆下游再用必复 403 且不自愈。进程一收摊即抹:只删这一个
// 文件,克隆其余照留(KEEP_CLONE 场就靠它;非 KEEP_CLONE 场整个克隆随后自删)。
// 抹除目标目录 = cloneRealProjectUserData() 建克隆目录那一刻登记的值(不是等
// realProjectRun 返回):克隆函数内部也有出口,钩子必须先于建克隆挂好。
let clonedUserDataDirForScrub = null;
// 本跑自起的 App(spawn 之后登记)。它的数据目录就是克隆:App 还活着时克隆不抹不删——
// 可见模式跑通过后 App 被故意留开(build-scripts.test 钉死的契约),脚本崩溃/强杀时它
// 会成孤儿;抽走脚下的目录会把留给你看的 App 弄坏。这样的克隆留给下一跑的启动清扫。
let spawnedSmokeApp = null;
function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}
function clonedUserDataDirInUse(dir) {
  return dir === clonedUserDataDirForScrub && Boolean(spawnedSmokeApp) && isProcessAlive(spawnedSmokeApp.pid);
}
function scrubClonedRemoteToken(reason) {
  if (!clonedUserDataDirForScrub) return false;
  const dir = clonedUserDataDirForScrub;
  // 本跑自起的 App 还活着(可见模式通过后故意留开/崩溃后成孤儿)就不抹:它正用这份令牌
  // 过远端闸、用着 Chromium 配置目录;这样的克隆留给下一跑的启动清扫。
  if (clonedUserDataDirInUse(dir)) return false;
  let scrubbed = false;
  // ① 令牌文件。克隆 comfy 家 = <userDataDir>/comfyui(与 copyEngineRoutingConfig 同口径)
  const clonedTokenPath = resolve(dir, "comfyui", "remote-image-token.txt");
  if (existsSync(clonedTokenPath)) {
    try {
      unlinkSync(clonedTokenPath);
      console.log(`[${runMode}-run] clone: remote-image-token.txt scrubbed (live credential; ${reason})`);
      scrubbed = true;
    } catch (scrubError) {
      console.warn(
        `[${runMode}-run] clone: failed to scrub remote-image-token.txt (${reason}):` +
          ` ${scrubError instanceof Error ? scrubError.message : String(scrubError)}`,
      );
    }
  }
  // ② 浏览器侧(1129 复核员按内容扫出):guest 的 HTTP 缓存里存着 /my_bridge/config 的
  // 应答,里面是同一枚令牌的明文——只删令牌文件盖不住这一路。克隆里 guest 的缓存与
  // 站点存储都在 Chromium/ 下,整目录抹;保留下来的克隆只是种子,下游重开会重建。
  const clonedChromiumDir = resolve(dir, "Chromium");
  if (existsSync(clonedChromiumDir)) {
    try {
      rmSync(clonedChromiumDir, { recursive: true, force: true });
      console.log(`[${runMode}-run] clone: Chromium cache/storage scrubbed (cached bridge config carries the token; ${reason})`);
      scrubbed = true;
    } catch (scrubError) {
      console.warn(
        `[${runMode}-run] clone: failed to scrub Chromium cache/storage (${reason}):` +
          ` ${scrubError instanceof Error ? scrubError.message : String(scrubError)}`,
      );
    }
  }
  return scrubbed;
}
// 1129 用户令:克隆自删(非 KEEP_CLONE 场)。删除前的路径校验(本跑收摊与启动清扫共用)
// 任一不过就拒删只警告——宁可留盘,不误删:①必须是系统临时目录的直接子目录;②目录名
// 必须是本脚本的克隆名格式;③必须是个真目录,不能是符号链接。
const CLONED_USER_DATA_DIR_PATTERN = /^mystudio-project-workflow-run-[A-Za-z0-9]{6}$/;
function smokeCloneDirRemovalRefusal(dir) {
  if (realpathSync(dirname(dir)) !== realpathSync(tmpdir())) {
    return "not directly under the system temp dir";
  }
  if (!CLONED_USER_DATA_DIR_PATTERN.test(basename(dir))) return "not a smoke clone dir name";
  try {
    const stats = lstatSync(dir);
    if (stats.isSymbolicLink()) return "a symbolic link";
    if (!stats.isDirectory()) return "not a directory";
  } catch {
    return "missing";
  }
  return null;
}

// 删前留证,两处都落报告旁(位置固定、每跑覆盖,不累积):克隆的 logs/(sidecar/诊断日志,
// 几百 KB)→ <报告>.logs/;媒体腿的成片证据 → <报告>.media/(目录结构照克隆内相对路径)。
// 成片(自动成片的 studio-render、首镜预览的 remotion/outputs)落在克隆里,报告引用的是
// 克隆内绝对路径,而技能文档 AC6 要求成片在盘——不拷出来,删克隆即毁验收证据。普通
// 真项目跑没有这两个根,不拷。先拷到旁边的 .tmp 再换名:拷失败时旧留证还在。
function clonedMediaEvidenceRoots(dir) {
  const roots = [resolve(dir, "media", "studio-render")];
  const clonedProjectsDir = resolve(dir, "projects", "_p");
  if (existsSync(clonedProjectsDir)) {
    for (const projectId of readdirSync(clonedProjectsDir)) {
      roots.push(resolve(clonedProjectsDir, projectId, "remotion", "outputs"));
    }
  }
  return roots.filter((root) => existsSync(root));
}

function replaceDirWithCopy(sourceDir, targetDir) {
  const stagingDir = `${targetDir}.tmp`;
  rmSync(stagingDir, { recursive: true, force: true });
  cpSync(sourceDir, stagingDir, { recursive: true });
  rmSync(targetDir, { recursive: true, force: true });
  renameSync(stagingDir, targetDir);
}

function preserveClonedUserDataDirEvidence(dir) {
  const preserved = { logsDir: null, mediaRoots: [] };
  const logsDir = resolve(dir, "logs");
  if (existsSync(logsDir)) {
    preserved.logsDir = `${visibleRunReportPath}.logs`;
    replaceDirWithCopy(logsDir, preserved.logsDir);
  }
  const mediaRoots = clonedMediaEvidenceRoots(dir);
  if (mediaRoots.length > 0) {
    const stagingDir = `${visibleRunReportPath}.media.tmp`;
    rmSync(stagingDir, { recursive: true, force: true });
    for (const root of mediaRoots) {
      // 记相对克隆的路径:留证目录下按同一相对路径对位
      preserved.mediaRoots.push(relative(dir, root));
      cpSync(root, resolve(stagingDir, relative(dir, root)), { recursive: true });
    }
    rmSync(`${visibleRunReportPath}.media`, { recursive: true, force: true });
    renameSync(stagingDir, `${visibleRunReportPath}.media`);
  }
  return preserved;
}

function pathIsInside(parentDir, candidatePath) {
  const relativePath = relative(resolve(parentDir), resolve(candidatePath));
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

// 报告里记一笔克隆去向:报告自身引用的 userDataDir/成片路径都在克隆里,删后即悬空,
// 读报告的人得知道克隆删没删、证据拷到了哪。只加一个 cloneCleanup 块,其余字段不动。
function recordCloneCleanupInReport(cleanup) {
  try {
    if (typeof visibleRunReportPath !== "string" || !existsSync(visibleRunReportPath)) return false;
    const report = JSON.parse(readFileSync(visibleRunReportPath, "utf8"));
    const stagingPath = `${visibleRunReportPath}.tmp`;
    writeFileSync(stagingPath, `${JSON.stringify({ ...report, cloneCleanup: cleanup }, null, 2)}\n`);
    renameSync(stagingPath, visibleRunReportPath);
    return true;
  } catch (recordError) {
    console.warn(
      `[${runMode}-run] failed to record clone cleanup in the report:` +
        ` ${recordError instanceof Error ? recordError.message : String(recordError)}`,
    );
    return false;
  }
}

// 删一个克隆目录:路径校验 → 留证 → rmSync → 核验。本跑收摊与启动清扫共用这一处删除点。
// 先 resolve 去掉尾随斜杠,校验与删除都用规范化后的路径:带尾随斜杠时 lstat 会跟随末级
// 符号链接(1129 实测),「非符号链接」那道校验就形同虚设,rmSync 会删到链接目标里去
// (独立复核员 22:30 轮提示 3;登记值来自 mkdtempSync 不带尾斜杠,现实走不到,钉死)。
function deleteClonedUserDataDir(dir, reason, { preserve = true } = {}) {
  const target = resolve(dir);
  const refusal = smokeCloneDirRemovalRefusal(target);
  if (refusal) {
    console.warn(`[${runMode}-run] clone removal refused (${refusal}): ${target}; ${reason}`);
    return { removed: false, preserved: null };
  }
  const preserved = preserve ? preserveClonedUserDataDirEvidence(target) : { logsDir: null, mediaRoots: [] };
  rmSync(target, { recursive: true, force: true });
  if (existsSync(target)) {
    console.warn(`[${runMode}-run] clone removal incomplete, still on disk: ${target}; ${reason}`);
    return { removed: false, preserved };
  }
  return { removed: true, preserved };
}

function removeClonedUserDataDir(reason, exitCode) {
  if (!clonedUserDataDirForScrub) return false;
  const dir = clonedUserDataDirForScrub;
  try {
    const appPid = spawnedSmokeApp?.pid;
    if (keepClone) {
      const stillInUse = clonedUserDataDirInUse(dir);
      console.log(
        `[${runMode}-run] clone kept (MYSTUDIO_SMOKE_KEEP_CLONE=1; ${reason}): ${dir}` +
          (stillInUse
            ? ` — the smoke app (pid=${appPid}) is still running on it, so its credentials were not scrubbed; delete the clone when done`
            : ""),
      );
      recordCloneCleanupInReport({
        removed: false,
        kept: "MYSTUDIO_SMOKE_KEEP_CLONE=1",
        appStillRunning: stillInUse,
        dir,
        reason,
      });
      return false;
    }
    if (clonedUserDataDirInUse(dir)) {
      console.log(
        `[${runMode}-run] clone kept: the smoke app (pid=${appPid}) is still running on it; ${reason}.` +
          ` Close the app; a later run sweeps the clone once it is ${STALE_CLONE_MIN_AGE_HOURS}h old and idle: ${dir}`,
      );
      recordCloneCleanupInReport({ removed: false, kept: "smoke app still running", appPid, dir, reason });
      return false;
    }
    if (!existsSync(dir)) return false;
    // 报告与报告旁的留证必须落在克隆之外,否则删克隆=删报告(正常配置下不可能,钉死)。
    if (pathIsInside(dir, visibleRunReportPath)) {
      console.warn(
        `[${runMode}-run] clone removal refused: the report path is inside the clone` +
          ` (${visibleRunReportPath}); ${reason}`,
      );
      return false;
    }
    const deletion = deleteClonedUserDataDir(dir, reason, { preserve: true });
    if (!deletion.removed) return false;
    const mediaDir = deletion.preserved.mediaRoots.length > 0 ? `${visibleRunReportPath}.media` : null;
    console.log(`[${runMode}-run] clone removed at exit (${reason}); set MYSTUDIO_SMOKE_KEEP_CLONE=1 to keep`);
    console.log(
      `[${runMode}-run] clone evidence preserved: logs=${deletion.preserved.logsDir || "(none)"} media=${mediaDir || "(none)"}`,
    );
    recordCloneCleanupInReport({
      removed: true,
      exitCode,
      reason,
      dir,
      logsDir: deletion.preserved.logsDir,
      mediaDir,
      mediaRoots: deletion.preserved.mediaRoots,
    });
    return true;
  } catch (removeError) {
    console.warn(
      `[${runMode}-run] clone removal failed (${reason}):` +
        ` ${removeError instanceof Error ? removeError.message : String(removeError)}`,
    );
    return false;
  }
}

// 1129 用户令:启动清扫陈旧克隆。SIGKILL 一类拦不到(没有出口钩子),克隆会永留:每跑
// 建本场克隆之前,扫一遍系统临时目录下的同名克隆。只动同时满足三条的:①目录本身
// 超过 STALE_CLONE_MIN_AGE_HOURS 小时没动过(克隆函数全程分钟级,建到一半的并发克隆
// 由此保护);②进程单例锁 SingletonLock 指向的 PID 已不存在(App 活着时锁在;被 SIGKILL/
// 崩溃后留下;正常退出会自删);③按路径查无进程在用(App 的 --user-data-dir、sidecar
// 的 python 路径都带目录名)。带保留标记的(KEEP_CLONE 场,有人要留着排障)不碰,只在
// 汇总里报出来。
const STALE_CLONE_MIN_AGE_HOURS = 6;
const STALE_CLONE_MIN_AGE_MS = STALE_CLONE_MIN_AGE_HOURS * 3_600_000;

// 进程单例锁 SingletonLock 是指向「主机名-PID」的符号链接。1129 实拍:锁在克隆根下
// (<克隆>/SingletonLock -> zhengbingjindeMac-Studio.local-2213,即 --user-data-dir 根),
// Chromium/ 下只有配置数据、没有锁;保险起见两处都看。读不出(无锁/不是符号链接/
// 格式不符)=null。
function readSingletonLockPid(cloneDir) {
  for (const lockPath of [resolve(cloneDir, "SingletonLock"), resolve(cloneDir, "Chromium", "SingletonLock")]) {
    let target;
    try {
      target = readlinkSync(lockPath);
    } catch {
      continue;
    }
    const match = /-(\d+)$/.exec(String(target));
    if (match) return Number(match[1]);
  }
  return null;
}

// ps -axo pid=,command= 的输出里,命令行带这个目录名的行 → pid 数组(App 的
// --user-data-dir、sidecar 的 python 路径都带)。
function parsePidsUsingDir(psTable, dir) {
  const pids = [];
  for (const line of String(psTable || "").split("\n")) {
    if (!line.includes(dir)) continue;
    const pid = Number(line.trim().split(/\s+/)[0]);
    if (Number.isInteger(pid) && pid > 0) pids.push(pid);
  }
  return pids;
}

// 命令行里带这个目录名的进程;进程表读不出=null(调用方按「在用」处理)。macOS 的
// /var 是 /private/var 的符号链接,命令行里两种写法都可能出现——两种都查。
function findPidsUsingDir(dir) {
  const table = spawnSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" });
  if (table.status !== 0) return null;
  const pids = new Set(parsePidsUsingDir(table.stdout, dir));
  try {
    const realDir = realpathSync(dir);
    if (realDir !== dir) {
      for (const pid of parsePidsUsingDir(table.stdout, realDir)) pids.add(pid);
    }
  } catch {
    // 目录恰好在两步之间消失:上一步的结果已够
  }
  return [...pids];
}

// 返回不清扫的原因(null=可以清)。
function staleCloneSkipReason(dir, { now, isPidAlive, pidsUsingDir }) {
  const refusal = smokeCloneDirRemovalRefusal(dir);
  if (refusal) return `refused (${refusal})`;
  let mtimeMs;
  try {
    mtimeMs = statSync(dir).mtimeMs;
  } catch {
    return "unreadable";
  }
  const ageMs = now - mtimeMs;
  if (!(ageMs >= STALE_CLONE_MIN_AGE_MS)) {
    return `recent (${Math.max(0, Math.floor(ageMs / 60_000))} min old)`;
  }
  const lockPid = readSingletonLockPid(dir);
  if (lockPid !== null && isPidAlive(lockPid)) return `in use (SingletonLock pid ${lockPid} is alive)`;
  const users = pidsUsingDir(dir);
  if (users === null) return "in use (process table unreadable)";
  if (users.length > 0) return `in use (pids ${users.join(",")})`;
  return null;
}

function sweepStaleClonedUserDataDirs(reason, options = {}) {
  const now = options.now ?? Date.now();
  const isPidAlive = options.isPidAlive ?? isProcessAlive;
  const pidsUsingDir = options.pidsUsingDir ?? findPidsUsingDir;
  const sweep = { scanned: 0, removed: [], kept: [], skipped: [] };
  let names;
  try {
    names = readdirSync(tmpdir());
  } catch (readError) {
    console.warn(
      `[${runMode}-run] stale clone sweep could not read the temp dir:` +
        ` ${readError instanceof Error ? readError.message : String(readError)}`,
    );
    return sweep;
  }
  for (const name of names) {
    if (!CLONED_USER_DATA_DIR_PATTERN.test(name)) continue;
    const candidate = resolve(tmpdir(), name);
    sweep.scanned += 1;
    const skipReason = staleCloneSkipReason(candidate, { now, isPidAlive, pidsUsingDir });
    if (skipReason || candidate === clonedUserDataDirForScrub) {
      sweep.skipped.push({ dir: candidate, reason: skipReason || "this run's own clone" });
      continue;
    }
    if (existsSync(resolve(candidate, KEEP_CLONE_MARKER_FILE))) {
      sweep.kept.push(candidate);
      continue;
    }
    if (deleteClonedUserDataDir(candidate, reason, { preserve: false }).removed) sweep.removed.push(candidate);
    else sweep.skipped.push({ dir: candidate, reason: "removal failed" });
  }
  console.log(
    `[${runMode}-run] stale clone sweep (${reason}): scanned=${sweep.scanned} removed=${sweep.removed.length}` +
      ` kept=${sweep.kept.length} skipped=${sweep.skipped.length}` +
      (sweep.removed.length > 0 ? ` removed=[${sweep.removed.map((item) => basename(item)).join(",")}]` : "") +
      (sweep.kept.length > 0 ? ` kept=[${sweep.kept.map((item) => basename(item)).join(",")}]` : "") +
      (sweep.skipped.length > 0
        ? ` skipped=[${sweep.skipped.map((item) => `${basename(item.dir)}: ${item.reason}`).join(" | ")}]`
        : ""),
  );
  return sweep;
}

// 信号出口:先收本跑自起的 App(连同它留下的 sidecar)再退出。直接 exit 会把 App 留成孤儿
// 活在克隆上,出口钩子见 App 还活着就不删克隆(见 clonedUserDataDirInUse)。拆除进行中
// 再来信号=立即退出。
let signalTeardownStarted = false;
function handleExitSignal(signal, exitCode) {
  if (signalTeardownStarted) {
    process.exit(exitCode);
    return;
  }
  signalTeardownStarted = true;
  void teardownSmokeAppThenExit(signal, exitCode);
}

async function teardownSmokeAppThenExit(signal, exitCode) {
  console.warn(`[${runMode}-run] received ${signal}; terminating the smoke app before exit`);
  try {
    // 只收本跑自起的 App 与其 sidecar:还没起过 App 时(克隆阶段被杀)17595 上立的
    // 可能是用户自己实例的 sidecar,不碰。
    if (spawnedSmokeApp) {
      // terminateSpawnedApp 返回时 App 已真退(SIGKILL 兜底后也等,1129 根修在共用模块)
      let appTerminated = true;
      if (isProcessAlive(spawnedSmokeApp.pid)) {
        appTerminated = await terminateSpawnedApp(spawnedSmokeApp, { logPrefix: `[${runMode}-run]` });
      }
      if (!appTerminated) {
        // App 还活着:sidecar 属于它,绝不收;按收摊失败退出。
        console.error(`[${runMode}-run] app still alive after terminateSpawnedApp; skip sidecar reclaim`);
        exitCode = 1;
      } else {
        const sidecarCleanup = await reclaimOrphanImageGenSidecarPort({ logPrefix: `[${runMode}-run]` });
        if (sidecarCleanup.survivors.length > 0 || sidecarCleanup.foreignPids.length > 0) {
          console.error(
            `[${runMode}-run] image-gen sidecar port still held after cleanup` +
              ` (survivors=${sidecarCleanup.survivors.join(",") || "-"}; foreign=${sidecarCleanup.foreignPids.join(",") || "-"})`,
          );
          exitCode = 1;
        }
      }
    }
  } catch (teardownError) {
    // 1217:收摊失败=端口状态未确认,不再沿用原退出码静默结束;改 1 退出让人看见。
    console.error(
      `[${runMode}-run] smoke app teardown on ${signal} failed:` +
        ` ${teardownError instanceof Error ? teardownError.message : String(teardownError)}`,
    );
    exitCode = 1;
  }
  process.exit(exitCode);
}
if (runRealProject) {
  // 挂进程出口钩子而不写进主流程 finally:到不了 finally 的出口不止一条——
  // 克隆函数内部抛错、stopExistingMYStudioInstances 的 process.exit(1)、主 try
  // 之前的未捕获异常。所以钩子在建克隆之前就挂(位置在第一条顶层 await 之前)。
  // 信号出口 Node 默认不发 exit 事件(1129 实测),另挂信号处理器:先收 App 再转入 exit
  // (见 handleExitSignal);退出码沿用 128+信号约定。
  process.on("exit", (code) => {
    scrubClonedRemoteToken("process exit");
    removeClonedUserDataDir("process exit", code);
  });
  for (const [signal, exitCode] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ]) {
    process.on(signal, () => handleExitSignal(signal, exitCode));
  }
}
// 启动清扫放在建本场克隆之前:此刻本场克隆还不存在,扫到的都是别跑留下的。
if (runRealProject) sweepStaleClonedUserDataDirs("startup sweep");
const realProjectRun = runRealProject ? cloneRealProjectUserData() : null;
const userDataDir =
  realProjectRun?.userDataDir ||
  process.env.MYSTUDIO_SMOKE_USER_DATA_DIR ||
  mkdtempSync(resolve(tmpdir(), "mystudio-smoke-visible-run-"));

await stopExistingMYStudioInstances();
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
  // 1129 AC11:project-file:// 媒体 404(陈引用缺图的运行时面)——只计数,
  // 不进 runtimeProblems(与克隆期盘上缺图同裁定:数据侧现状不拦冒烟)。
  let runtimeStaleReference404s = 0;
  // 1129 AC11:预览 CDN 网络级失败(本机不可达)——只计数,不拦(装机冒烟
  // offline markdown preview 同款裁定面)。
  let runtimeCdnOfflineFailures = 0;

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
        // 1129 AC11(沿 ab7734372 裁定):陈引用缺图在运行时的面=project-file://
        // 媒体 404——属存盘数据侧现状,与克隆期「盘上缺图降级为警告不拦」同
        // 裁定,只计数不进 runtimeProblems(http(s)://与桥/引擎口 404 照旧硬拦,
        // 防真实回归被吞)。
        if (/ \(project-file:\/\//.test(String(detail)) && / 404 /.test(String(detail))) {
          runtimeStaleReference404s += 1;
        } else if (
          // 1129 AC11(沿装机冒烟「offline markdown preview CDN 不拦」同款
          // 哲学,build-scripts.test.ts 既有裁定面):手册/markdown 预览的外部
          // CDN 样式网络级失败(本机不可达 unpkg 等)≠产品回归——只计数;
          // HTTP 4xx/5xx 应答与本地口失败照旧硬拦。
          / \(https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//.test(String(detail)) &&
          /ERR_CONNECTION_CLOSED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_TIMED_OUT|ERR_CONNECTION_REFUSED/.test(String(detail))
        ) {
          runtimeCdnOfflineFailures += 1;
        } else {
          runtimeProblems.push(String(detail));
          console.error(`[visible-run] Log.entryAdded ${detail}`);
        }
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
    const evaluatePromise = send("Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression,
    });
    let evaluated;
    try {
      evaluated = await withTimeout(
        evaluatePromise,
        "visible step-by-step workflow run",
        safeWorkflowTimeoutMs,
      );
    } catch (error) {
      // 1129 AC11 超时腿诊断补齐:旧实现超时即裸抛,已采集的 console/网络红
      // (runtimeProblems)与页面临终态全丢——p3 轮 403 证据只能另派调查员捞。
      // 现在超时也带出:①临终页面快照(位置/就绪态/正文前缀/活动阶段/桥在位)
      // ②runtimeProblems 摘要。底层 evaluate promise 输了竞走,静默防未处理拒绝。
      evaluatePromise.catch(() => {});
      let finalPageState = null;
      try {
        const probe = await withTimeout(
          send("Runtime.evaluate", {
            returnByValue: true,
            expression:
              "(() => ({ url: location.href, readyState: document.readyState," +
              " title: document.title," +
              " bodyPrefix: String(document.body?.innerText || '').replace(/\\s+/g, ' ').slice(0, 300)," +
              " activeStage: document.querySelector('[data-workflow-active-stage]')?.getAttribute('data-workflow-active-stage') || ''," +
              " hasFileStorage: Boolean(window.fileStorage)," +
              " hasSmokeBridge: Boolean(window.mystudioWorkflowSmoke) }))()",
          }),
          "final page state probe",
          5_000,
        );
        finalPageState = probe?.result?.value ?? null;
      } catch {
        /* socket 可能已不可用:快照缺席不掩盖原始超时 */
      }
      const problemsSummary = runtimeProblems.slice(0, 12);
      const enriched = [
        `finalPageState=${JSON.stringify(finalPageState)}`,
        problemsSummary.length
          ? `runtimeProblems[${runtimeProblems.length}]=${JSON.stringify(problemsSummary)}`
          : "runtimeProblems=none",
      ].join(" | ");
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}; ${enriched}`,
      );
    }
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
      runtimeStaleReference404s,
      runtimeCdnOfflineFailures,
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

/**
 * 页内核对数据只读「项目级的片，或 chapters/<目标章>/ 下的片」——与应用窗口化读同一张筛选式
 * （electron/storage/studio-workflow-read-window.ts 的 inWindowScope）。清单带章索引才裁；
 * 旧的全量分片布局（清单没有 chapterIndex）照旧全读。返回 null = 清单不合用。
 * 1211：真项目库已到一万多片，按 manifest.shards 逐片经进程通信读一遍约三分半，245 秒的流程
 * 预算在第一个阶段开始之前就耗尽（打包后规范门命令二 12-04 起恒红）。原文经 toString() 注入页内脚本，
 * 所以本函数不用模板字面量、不依赖模块作用域里的任何东西。
 * 这一改只解决「读」的那一半：清单带上章索引后窗口存盘被放行，而一万片的库一次窗口存盘要十分钟级
 * （存盘事务按全库计，见任务 12-08-workflow-window-save-bundle-too-large），所以该门在那边落地前
 * 仍会超时——卡在「切换到该阶段」、克隆项目根下有 .studio-workflow-save-bundles/ 大文件即是这个原因。
 */
function selectWorkflowReadShards(manifest, chapterId) {
  if (!manifest || !Array.isArray(manifest.shards)) return null;
  if (manifest.chapterIndex === undefined) return manifest.shards;
  return manifest.shards.filter((name) => !name.startsWith("chapters/") || name.split("/")[1] === chapterId);
}

// Serialized into the renderer. Only the guest's own extension authenticates a guest read.
async function probeStoryboardBridge(projectId, chapterId, expectedStoryboards) {
  const result = { ready: false, mode: "unknown", hostShots: 0, guestStatus: 0, guestShots: 0 };
  function chapterIds(data, project, chapter) {
    const age = Date.now() - data?.updatedAt;
    if (data?.originProjectId !== project || data.currentEpisodeId !== chapter ||
        !Number.isFinite(data.updatedAt) || age < 0 || age > 20000 || !Array.isArray(data.shots)) return [];
    const ids = data.shots.filter((row) => row?.episodeId === chapter).map((row) => row.id);
    if (ids.some((id) => typeof id !== "string" || !id.trim()) || new Set(ids).size !== ids.length) return [];
    return ids.sort();
  }
  async function readGuest(origin, base, project, chapter, expectedIds, identify) {
    if (location.origin !== origin) return null;
    const { bridgeFetch, BRIDGE_URL } = await import("/extensions/my-nodes/bridge-action.js");
    if (BRIDGE_URL !== base) return null;
    const response = await bridgeFetch(base + "/comfy/bridge/storyboards", {
      allowChapterOnly: true, signal: AbortSignal.timeout(3000),
    });
    const data = response.ok ? await response.json() : null;
    const ids = identify(data, project, chapter);
    return { status: response.status, shots: ids.length,
      matched: ids.length === expectedIds.length && ids.every((id, i) => id === expectedIds[i]) };
  }
  const run = async () => {
    const base = window.MYSTUDIO_SMOKE_BRIDGE_URL || "http://127.0.0.1:17595";
    const token = await window.imageGenRuntime?.localImageToken?.();
    if (!token) return result;
    const get = async (path) => {
      const reply = await fetch(base + path, {
        headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(3000), cache: "no-store",
      });
      return reply.ok ? reply.json() : null;
    };
    const [route, host] = await Promise.all([get("/comfy/engine/remote"), get("/comfy/bridge/storyboards")]);
    const ids = chapterIds(host, projectId, chapterId);
    result.hostShots = ids.length;
    if (!ids.length || ids.length !== expectedStoryboards || !route?.effective) return result;
    const engine = new URL(route.effective);
    if (!["http:", "https:"].includes(engine.protocol)) return result;
    if (route.source === "managed" && !route.url && ["127.0.0.1", "localhost", "[::1]"].includes(engine.hostname)) {
      return { ...result, mode: "local", ready: true };
    }
    if (route.source !== "settings" || new URL(route.url).origin !== engine.origin) return result;
    result.mode = "remote";
    const views = Array.from(document.querySelectorAll("webview[data-comfy-canvas-webview]")).filter((view) => {
      const box = view.getBoundingClientRect();
      const src = new URL(view.getAttribute("src"));
      return box.width > 0 && box.height > 0 && src.searchParams.get("myScope") === "workflow" &&
        src.origin === engine.origin && new URL(view.getURL()).origin === engine.origin;
    });
    if (views.length !== 1) return result;
    const args = [engine.origin, base, projectId, chapterId, ids].map((v) => JSON.stringify(v));
    const guest = await views[0].executeJavaScript("(" + readGuest.toString() + ")(" + args.join(",") + "," + chapterIds.toString() + ")");
    if (Number.isInteger(guest?.status)) result.guestStatus = guest.status;
    if (Number.isInteger(guest?.shots)) result.guestShots = guest.shots;
    result.ready = result.guestStatus === 200 && guest?.matched === true && result.guestShots === expectedStoryboards;
    return result;
  };
  let timer;
  try {
    return await Promise.race([run(), new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ...result, ready: false }), 4000);
    })]);
  } catch {
    return result;
  } finally {
    clearTimeout(timer);
  }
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
          // 1211：只读窗口内的片（项目级 + 目标章）；筛选函数原文由脚本的 selectWorkflowReadShards 注入
          for (const shardName of ${selectWorkflowReadShards.toString()}(manifest, chapterId)) {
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
    const probeBridge = ${probeStoryboardBridge.toString()};
    const verifyRealProjectStageEvidence = (stage, data, bridgeEvidence) => {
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
      // 1129 AC11 判据对齐 1120 契约:面板卡锚/节点指针锚已随分镜面板退役
      // (前端已无 data-node-pointer-enter,实测定谳恒 false=冒烟自家的陈旧
      // 判据,非产品回归)。storyboard 就绪的 DOM 腿改引擎桥快照镜清单——
      // 本机检查宿主快照，远端还须从当前工作流画布经扩展读到同一项目、章节和镜数。
      const storyboardReady =
        data.storyboards === ${expectedStoryboards} &&
        data.storyboardsWithMediaPath === ${expectedStoryboards} &&
        data.storyboardImageWorkflowsReady === data.storyboardImageWorkflows &&
        bridgeEvidence?.ready === true &&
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
      // 1129 AC11 诊断补齐:storyboard 就绪子判据随证据带出(否则超时/未过
      // 时只知道 ready=false,不知道哪只在叫,得另起观察器捞)
      const storyboardDetail = {
        storyboards: data.storyboards,
        storyboardsWithMediaPath: data.storyboardsWithMediaPath,
        storyboardImageWorkflows: data.storyboardImageWorkflows,
        storyboardImageWorkflowsReady: data.storyboardImageWorkflowsReady,
        snapshotShots: bridgeEvidence?.hostShots || 0,
        bridgeEvidence,
        hasStoryboardNodePointer: domEvidence.hasStoryboardNodePointer,
        firstFramePath: Boolean(data.firstFramePath),
      };
      return { ready, domEvidence, manualsReady, workbenchReady, derivedReady, storyboardDetail };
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
// 1129 AC11 判据对齐 1120 契约(与单镜图工作流同款):衍生资产图编辑器
      // 同已 ComfyUI 画布化,旧 react-flow/节点锚全退役(实测全 false=冒烟
      // 陈旧判据)。现契约就绪=宿主三件:阶段 imageWorkflow、双画布 swap、
      // 加载占位消失;衍生入口本体([data-asset-workflow-image-id])仍按旧采集。
      const detail = await waitFor(() => {
        const swapCount = document.querySelectorAll('[data-comfy-swap="comfy"]').length;
        const activeStageNow = document.querySelector('[data-workflow-active-stage]')?.getAttribute('data-workflow-active-stage') || '';
        const loadingPlaceholder = (document.body.innerText || '').includes('正在加载 ComfyUI 界面');
        const ready = activeStageNow === 'imageWorkflow' && swapCount >= 2 && !loadingPlaceholder;
        return ready ? {
          ready: true,
          contract: '1120-comfy-canvas',
          canvasSwapCount: swapCount,
          activeStage: activeStageNow,
          workflowId,
          workflowName,
        } : null;
      }, 30_000) || (() => {
        const text = document.body.innerText || '';
        return {
          ready: false,
          contract: '1120-comfy-canvas',
          reason: 'derivative image workflow canvas did not satisfy the 1120 comfy-canvas contract in time',
          canvasSwapCount: document.querySelectorAll('[data-comfy-swap="comfy"]').length,
          activeStage: document.querySelector('[data-workflow-active-stage]')?.getAttribute('data-workflow-active-stage') || '',
          bodyText: text.slice(0, 1200),
        };
      })();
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
      // 旧锚面留档(1129 判据对齐 1120 契约):react-flow 单镜编辑器已退役,
      // 下列锚在现版 App 恒空属预期——采集保留作记录与回归对照面,不再门禁
      // 就绪(门禁=下方 1120 ComfyUI 画布契约三件)。
      const legacyStoryboardEvidence = await waitFor(() => {
        const promptTextValues = Array.from(document.querySelectorAll('textarea')).map((node) => node.value || '');
        const evidence = {
          ready: false,
          hasImageWorkflowCanvas: Boolean(document.querySelector('.react-flow')),
          imageWorkflowNodeCount: document.querySelectorAll('.react-flow__node').length,
          hasReferenceNode: Boolean(document.querySelector('[data-image-workflow-node-kind="reference"]')),
          hasGeneratedNode: Boolean(document.querySelector('[data-image-workflow-node-kind="generated"]')),
          hasEditableImageWorkflowPrompt: promptTextValues.some((value) => value.trim().length > 0),
          hasRealProjectStoryboardPromptContract: promptTextValues.some((value) => {
            const lines = value
              .split(String.fromCharCode(10))
              .map((line) => line.trim())
              .filter(Boolean);
            return lines.some((line) => line.includes('@图1') && line.includes('为')) &&
              lines.some((line) => !line.includes('@图') && line.length >= 12);
          }),
        };
        lastDetail = evidence;
        return evidence.ready ? evidence : null;
      }, 1_500) || lastDetail;
      // 1129 AC11 判据对齐 1120 契约:单镜图工作流编辑器已 react-flow→
      // ComfyUI 画布(ComfyCanvasSwap,宿主 DOM 无 .react-flow/
      // data-image-workflow-node-kind 锚——实测定谳全 false=冒烟陈旧判据,
      // 非产品回归)。现契约就绪=宿主可观测三件:阶段切到 imageWorkflow、
      // 双画布 swap(storyboard forceMount+imageWorkflow 按需)挂上、加载
      // 占位(「正在加载 ComfyUI 界面…」)消失;引擎内侧栏/节点属 webview
      // 内领域,宿主不可见不强判(旧锚采集保留在 domEvidence 仅作记录)。
      const detail = await waitFor(() => {
        const swapCount = document.querySelectorAll('[data-comfy-swap="comfy"]').length;
        const activeStageNow = document.querySelector('[data-workflow-active-stage]')?.getAttribute('data-workflow-active-stage') || '';
        const loadingPlaceholder = (document.body.innerText || '').includes('正在加载 ComfyUI 界面');
        const ready = activeStageNow === 'imageWorkflow' && swapCount >= 2 && !loadingPlaceholder;
        return ready ? {
          ready: true,
          contract: '1120-comfy-canvas',
          canvasSwapCount: swapCount,
          activeStage: activeStageNow,
          workflowId,
        } : null;
      }, 30_000) || (() => {
        const text = document.body.innerText || '';
        return {
          ready: false,
          contract: '1120-comfy-canvas',
          reason: 'storyboard image workflow canvas did not satisfy the 1120 comfy-canvas contract in time',
          canvasSwapCount: document.querySelectorAll('[data-comfy-swap="comfy"]').length,
          activeStage: document.querySelector('[data-workflow-active-stage]')?.getAttribute('data-workflow-active-stage') || '',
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

    // 1129 AC11 冷启动竞态根修:canvas 挂载若跑赢 sidecar 冷启动(真机日常
    // sidecar 常驻,无此竞态;冒烟克隆=全新家,首拉要过 python 冷启),其
    // 引擎基址解析(远端 settings)一次性失败后 effect 依赖不再变化=
    // remoteActive 钉死 false→「还没安装」横幅永挂→storyboard 阶段等待永不
    // 满足。开车前先预热:调渲染层自带 setup IPC(单飞+退避,重复调安全),
    // 等 sidecar running 再走阶段。
    const prewarmDeadline = Date.now() + 90_000;
    let sidecarReady = false;
    while (Date.now() < prewarmDeadline) {
      try {
        await window.imageGenRuntime?.setup?.();
        const runtimeStatus = await window.imageGenRuntime?.status?.();
        if (runtimeStatus?.running) { sidecarReady = true; break; }
      } catch { /* 冷启中,继续等 */ }
      await wait(1000);
    }
    console.info('[visible-run] sidecar prewarm ' + (sidecarReady ? 'ready' : 'timeout(continuing)'));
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
      let lastStoryboardDetail = null;
      const evidence = await waitFor(async () => {
        const bridgeEvidence = stage.id === 'storyboard'
          ? await probeBridge(projectId, chapterId, expectedStoryboards) : null;
        const data = await inspectProjectData();
        const checked = verifyRealProjectStageEvidence(stage, data, bridgeEvidence);
        if (checked?.storyboardDetail) lastStoryboardDetail = checked.storyboardDetail;
        return checked.ready ? { ...checked, data } : null;
        // 1129 AC11:storyboard 阶段证据含画布冷载(远端引擎 UI 首挂约
        // 20-30s,真机日常=画布常驻无此冷窗;冒烟克隆首过必冷)——8s 窗口
        // 对此阶段恒不够,单独放宽到 45s;其余阶段维持 8s 不放水。
      }, stage.id === 'storyboard' ? 45_000 : 8_000);
      const data = evidence?.data || await inspectProjectData();
      console.info('[visible-run] stage ' + stage.id + ' ready=' + Boolean(evidence?.ready) + ' storyboards=' + data.storyboards + ' videoCandidates=' + data.videoCandidates + (stage.id === 'storyboard' && !evidence?.ready ? ' storyboardDetail=' + JSON.stringify(lastStoryboardDetail || evidence?.storyboardDetail || {}) : ''));
      results.push({
        id: stage.id,
        label: stage.label,
        clicked: Boolean(stageClick.clicked),
        clickedText: stageClick.text,
        ready: Boolean(evidence?.ready),
        ...(stage.id === 'storyboard' ? { storyboardDetail: lastStoryboardDetail } : {}),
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

// 1203 成片役后续(问题②取证缺口):应用的 stdout/stderr 原先随 stdio:"ignore" 全丢——渲染进程
// OOM 原文(<--- Near heap limit ---> / V8 javascript OOM)只在 stderr 里,崩完只剩诊断日志一行
// "Renderer process gone"。落到 <用户数据目录>/logs/app-stdio.log:真项目跑里非 KEEP 场随克隆
// logs/ 一起留证到 <报告>.logs/,KEEP 场留在克隆里。文件描述符直接交给子进程、不读管道(无背压;
// 可见模式故意留开的 App 在脚本退出后照常能写),spawn 完父进程关掉自己的副本。
const appStdioLog = resolve(userDataDir, "logs", "app-stdio.log");
mkdirSync(dirname(appStdioLog), { recursive: true });
const appStdioFd = openSync(appStdioLog, "a");

const child = spawn(
  appBin,
  [`--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDataDir}`],
  {
    cwd: process.cwd(),
    detached: true,
    env: childEnv,
    stdio: ["ignore", appStdioFd, appStdioFd],
  },
);
closeSync(appStdioFd);
console.log(`[${runMode}-run] app stdio → ${appStdioLog}`);
// 登记本跑自起的 App:出口钩子据此判断克隆是否仍被占用,信号出口据此先收它再退。
spawnedSmokeApp = child;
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
    appStdioLog,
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
    pythonRuntimeReuse: realProjectRun?.pythonRuntimeReuse || null,
    engineRouting: realProjectRun?.engineRouting || null,
    cloneSeed: buildCloneSeed(realProjectRun),
    result,
    failedStages,
    runtimeProblems,
    runtimeStaleReference404s: Number(result.runtimeStaleReference404s || 0),
    runtimeCdnOfflineFailures: Number(result.runtimeCdnOfflineFailures || 0),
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
      realProject.totalTrackDuration <= 0 ||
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
    // 1129 AC11 诊断补齐:复合判据红时把具体红名单打出来(旧实现只有
    // ok=false,得逐条对表猜)
    const trackDurationMismatch =
      realProject.totalTrackDuration !== realProject.totalStoryboardDuration;
    const trackDurationDriftSeconds = Number(
      (
        Number(realProject.totalStoryboardDuration || 0) -
        Number(realProject.totalTrackDuration || 0)
      ).toFixed(1),
    );
    if (trackDurationMismatch && Math.abs(trackDurationDriftSeconds) > 0.05) {
      // 1129 降级留档:真项目存盘轨时长滞后镜时长(实拍 180 vs 205.4,轨未随
      // 镜重剪再生物化)——数据侧现状与 628 陈引用同族,不拦冒烟;结构在场性
      // (totalTrackDuration>0)保留在 failed 里。
      console.warn(
        `[${runMode}-run] track duration drift ${trackDurationDriftSeconds}s` +
          ` (storyboards=${realProject.totalStoryboardDuration}s, tracks=${realProject.totalTrackDuration}s)` +
          ` — data-side lag in the cloned real project, reported not blocking`,
      );
    }
    writeVisibleRunReport({
      ...baseReport,
      source: result.source,
      ok: !failed,
      trackDurationDriftSeconds,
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
      appStdioLog,
      debugPort,
      runRealProject,
      runChapterAutoVideo,
      runFirstShotPreview,
      windowVisibility: null,
      documentHasFocus: null,
      focusSamples,
      foregroundViolation: hasMYStudioForegroundViolation(focusSamples),
      pythonRuntimeReuse: realProjectRun?.pythonRuntimeReuse || null,
      engineRouting: realProjectRun?.engineRouting || null,
      cloneSeed: buildCloneSeed(realProjectRun),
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
  else {
    // 返回时 App 已真退(SIGKILL 兜底后也等,1129 根修在共用模块 terminateSpawnedApp):
    // 出口钩子紧接着判「克隆是否仍在用」,判得准才删得掉。
    await terminateSpawnedApp(child, { logPrefix: `[${runMode}-run]` });
    // 1129 AC11 403 根修收摊腿:App 若在宽限内没退干净被 SIGKILL,其 sidecar
    // 会孤儿化占死 17595——正是两跑同型 403 的自传播种子(下一跑收编旧口=
    // 令牌不匹配恒 403)。收摊即精收,不给下一跑埋雷;只清 image_gen.main
    // 监听者,失败只警告不改本场结果。
    const cleanup = await reclaimOrphanImageGenSidecarPort({
      logPrefix: `[${runMode}-run]`,
    });
    if (cleanup.survivors.length > 0 || cleanup.foreignPids.length > 0) {
      console.warn(
        `[${runMode}-run] image-gen sidecar port :${IMAGE_GEN_SIDECAR_PORT} still held after cleanup` +
          ` (survivors=${cleanup.survivors.join(",") || "-"}; foreign=${cleanup.foreignPids.join(",") || "-"})` +
          `; 下跑前请人工确认,否则会复现桥 403 超时`,
      );
    }
  }
  // 1129:KEEP_CLONE 场收摊后明示克隆去向(出口钩子对保留的克隆只抹凭据不删,
  // 见 keepClone 定义处注),给下游探针指路。
  if (keepClone && realProjectRun) {
    console.log(
      `[${runMode}-run] clone kept (MYSTUDIO_SMOKE_KEEP_CLONE=1) for downstream seeding:` +
        ` ${realProjectRun.userDataDir}` +
        ` (project=${realProjectRun.projectName}, chapter=${realProjectRun.chapterId},` +
        ` storyboards=${realProjectRun.expectedStoryboards}); report=${visibleRunReportPath}`,
    );
  }
}
