// run-python-tests.mjs — Python 测试六域统一入口(R1.1/R1.5)
// 出处:.trellis/tasks/09-28-process-formalization(S2,design §2 契约)
// 域表=唯一权威命令集(S0 2026-09-28 实测定谳,含 chapter_video 口径修正:
//   cwd=仓库根 + PYTHONPATH=.;trellis 域显式 -o cache_dir 兜底,见 S1 已知边界)。
// 行为:逐域串行 fail-fast;--domain <name> 单跑;--platform darwin|linux(默认
//   process.platform 自动探测)按域平台表过滤,平台不在任何选中域平台表时
//   fail loudly 非零退出(评审发现③:拒绝全 skip 假绿);--json 报告落
//   apps/output/automation/python-tests-report.json(durable-json-report 原语);
//   逐域时长超 S0 基线 ×2 打 WARN 行不拦门(防测试腐化膨胀)。
// build_scripts 域用显式文件清单,件缺失即 RED(S6 扩 test_commit_gate.py、
//   S6.5 扩 test_preflight_gate.py,已落;后续扩清单只改 BUILD_SCRIPT_TEST_FILES 一处)。

import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { writeDurableJsonReport } from "../shared/durable-json-report.mjs";

const appsRoot = fileURLToPath(new URL("../..", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const REPORT_PATH = resolve(appsRoot, "output/automation/python-tests-report.json");

// build_scripts 域显式清单(件缺失即 RED)。test_commit_gate.py=S6 提交纪律门自测;
// test_preflight_gate.py=S6.5 共享真源预检门自测(均 mktemp 临时 repo,双平台安全)。
const BUILD_SCRIPT_TEST_FILES = [
  "build/scripts/test_build_voice_clone_library.py",
  "build/scripts/test_daojie_ma_sync_check.py",
  "build/scripts/test_ma_git_sync.py",
  "build/scripts/test_mix_voice_audio.py",
  "build/scripts/test_commit_gate.py",
  "build/scripts/test_preflight_gate.py",
  "build/scripts/test_novel_text_audit.py",
  "build/scripts/test_novel_store_align.py",
  "build/scripts/test_novel_events_import.py",
  "build/scripts/test_novel_events_restore.py",
];

// S0 基线(2026-09-28 darwin/arm64,Python 3.14.4 / pytest 9.0.3;implement.md 执行记录)。
// 逐域时长超 ×2 出 WARN 行,不拦门。
// build_scripts:S6.5 清单 3→5 件结构性扩容,基线随实测定更新(1.01s→2.25s,
//   同日当轮实测;扩容属合法变化,非测试腐化,不更新会让 WARN 沦为噪音)。
// build_scripts:1128 任务 11-28-ip-ma-cnb-git-repo 扩 test_ma_git_sync.py(9→10 件),
//   当轮实测 25.65s,基线 2.25s→25.65s(新套件跑真 git+LFS+sqlite 全流程,结构性变慢,非腐化)。
// build_scripts:同日该任务补体积闸门 3 条用例(20→23 条),当轮实测 37.72s,基线 25.65s→37.72s
//   (新用例各跑几次真推送,同属结构性变慢,非腐化)。
const BASELINE_SECONDS = {
  engines: 19.33,
  my_nodes: 1.52,
  chapter_video: 2.53,
  build_scripts: 37.72,
  backend_unittest: 6.961,
  trellis: 0.77,
};

// chapter_video 域旧债出域(S0 裁定「记旧债暂出域」,理由随域表入库):
// 两用例死于 STORE=build_chapter001_workflow.py:53 模块级 resolve_project_dir()
// 解析到仓库外用户机器数据(/Users/.../IP/MA/studio-workflow-store.json,现已不存在);
// 修复须钉 MYSTUDIO_PROJECT_DIR+构造最小项目 fixture,超出本任务边界。
// 旧债名:chapter_video pilot ledger 机器数据绑定。双平台一致 deselect(CI 行为可预测)。
const CHAPTER_VIDEO_DESELECT = {
  reason:
    "旧债「chapter_video pilot ledger 机器数据绑定」暂出域(S0 裁定):STORE 解析到仓库外用户机器数据",
  // nodeid 相对 rootdir(=apps/,pytest.ini 所在;实测 --collect-only 口径)。
  nodeids: [
    "build/chapter_video/tests/test_continuity_pilot_attempt_ledger.py::ContinuityPilotAttemptLedgerTest::test_full_chapter_dry_run_reports_all_43_blocked_without_network",
    "build/chapter_video/tests/test_continuity_pilot_attempt_ledger.py::ContinuityPilotAttemptLedgerTest::test_paid_attempt_metadata_reaches_the_gpt_request_config",
  ],
};

export function buildDomains() {
  const chapterVideoArgs = ["-m", "pytest", "apps/build/chapter_video/tests", "-q"];
  for (const nodeid of CHAPTER_VIDEO_DESELECT.nodeids) {
    chapterVideoArgs.push("--deselect", nodeid);
  }
  return [
    {
      name: "engines",
      cwd: appsRoot,
      env: { PYTHONPATH: "backend" },
      executable: "python3",
      args: ["-m", "pytest", "backend/comfyui/tests", "-q"],
      platforms: ["darwin", "linux"],
    },
    {
      name: "my_nodes",
      cwd: appsRoot,
      env: { PYTHONPATH: "backend" },
      executable: "python3",
      args: ["-m", "pytest", "backend/comfyui/my_nodes/tests", "-q"],
      platforms: ["darwin", "linux"],
    },
    {
      name: "chapter_video",
      cwd: repoRoot,
      env: { PYTHONPATH: "." },
      executable: "python3",
      args: chapterVideoArgs,
      platforms: ["darwin", "linux"],
      deselected: CHAPTER_VIDEO_DESELECT,
    },
    {
      name: "build_scripts",
      cwd: appsRoot,
      executable: "python3",
      args: ["-m", "pytest", ...BUILD_SCRIPT_TEST_FILES, "-q"],
      platforms: ["darwin", "linux"],
      requiredFiles: BUILD_SCRIPT_TEST_FILES,
    },
    {
      name: "backend_unittest",
      cwd: appsRoot,
      env: { PYTHONPATH: "backend" },
      executable: "python3",
      args: ["-m", "unittest", "discover", "-s", "backend/tests"],
      platforms: ["darwin", "linux"],
    },
    {
      // trellis 域 args 向上寻不到 apps/pytest.ini(S1 已知边界),rootdir 不为 apps;
      // 显式 -o cache_dir(绝对路径)兜底,cache 收敛 apps/output/.pytest_cache。
      // 这套测试随本机 Trellis 工具走(.trellis 不入库,1203 用户裁定):干净克隆里目录不在,
      // 整域按 skipped 入报告、不拦门。
      name: "trellis",
      cwd: repoRoot,
      executable: "python3",
      args: [
        "-m",
        "pytest",
        ".trellis/scripts/tests",
        "-q",
        "-o",
        `cache_dir=${resolve(appsRoot, "output/.pytest_cache")}`,
      ],
      platforms: ["darwin", "linux"],
      optionalDir: ".trellis/scripts/tests",
    },
  ];
}

// 可选目录域:目录不在就整域 skipped(不拦门)。返回跳过原因;目录在或域未声明 → null。
export function missingOptionalDir(domainConfig) {
  if (!domainConfig.optionalDir) return null;
  if (existsSync(resolve(domainConfig.cwd, domainConfig.optionalDir))) return null;
  return `${domainConfig.optionalDir} 不存在(本机 Trellis 工具未随仓,任务档不入库)`;
}

// 可选目录跳过与平台跳过同理:选中的域一个都没真跑 → 返回拒绝理由(调用方抛错,exit 2),
// 杜绝「--domain trellis 在干净克隆里零用例执行却 exit 0」的假绿;有域真跑过 → null。
export function rejectAllSkipped(results) {
  if (results.length === 0) return null;
  if (results.some((item) => item.status !== "skipped")) return null;
  return `选中域(${results.map((item) => item.name).join("|")})全部 skipped,零用例执行——拒绝判绿,请核对 --domain 或域目录`;
}

export function parseArgs(argv = []) {
  const options = { domain: null, jsonReport: false, platform: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--domain") {
      const value = argv[i + 1];
      if (!value) throw new Error("--domain 需要域名参数(engines|my_nodes|chapter_video|build_scripts|backend_unittest|trellis)");
      options.domain = value;
      i += 1;
    } else if (arg === "--json") {
      options.jsonReport = true;
    } else if (arg === "--platform") {
      const value = argv[i + 1];
      if (value !== "darwin" && value !== "linux") {
        throw new Error("--platform 需要 darwin 或 linux");
      }
      options.platform = value;
      i += 1;
    } else if (arg === "--help") {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

export function formatDomainCommand(domain) {
  const envPrefix = Object.entries(domain.env || {})
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  return [envPrefix, domain.executable, ...domain.args].filter(Boolean).join(" ");
}

function cwdLabel(domain) {
  return domain.cwd === repoRoot ? "仓库根" : "apps/";
}

function createReport(platform, results) {
  return {
    generatedAt: new Date().toISOString(),
    ok: results.every((item) => item.status === "passed" || item.status === "skipped"),
    mode: "python-tests",
    platform,
    totalDurationMs: results.reduce((sum, item) => sum + item.durationMs, 0),
    domains: results,
  };
}

/** 12-17:本次 pytest 六域一次性私有临时根(规范路径;跑完连根删,pytest 的
 * pytest-of-<user> 根与各域夹具都落在里面,不再堆系统 $TMPDIR)。 */
export function createPytestTempRoot() {
  const base = realpathSync(tmpdir());
  return { root: mkdtempSync(join(base, "mystudio-pytest-")), base };
}

export function cleanupPytestTempRoot(root) {
  if (!root) return;
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    // 自清失败不阻断门禁;下一次 run 的 mkdtemp 仍可用。
  }
}

export function runPythonTests(options = {}) {
  // parseArgs 显式给 null(未指定),解构默认值只认 undefined,故用 ?? 收敛。
  const { domain = null, jsonReport = false } = options;
  const platform = options.platform ?? process.platform;
  let selected = buildDomains();
  if (domain) {
    const found = selected.find((item) => item.name === domain);
    if (!found) {
      throw new Error(
        `未知域: ${domain}(可选:${selected.map((item) => item.name).join("|")})`,
      );
    }
    selected = [found];
  }
  // 平台收紧(2026-09-29 评审发现③):平台不在任何选中域的平台表时 fail loudly,
  // 杜绝「六域全 skip → ok=true → exit 0」假绿(如假想 win32 宿主全 skip 判绿)。
  // darwin/linux 恒命中全部域平台表,行为零变化。
  const supportedPlatforms = [...new Set(buildDomains().flatMap((item) => item.platforms))];
  if (!selected.some((item) => item.platforms.includes(platform))) {
    throw new Error(
      `平台 ${platform} 不在选中域(${selected.map((item) => item.name).join("|")})任何平台表;` +
        `支持的平台:${supportedPlatforms.join("|")}——拒绝以全 skip 判绿,请核对 --platform 或域平台表`,
    );
  }
  const pytestTemp = createPytestTempRoot();
  console.log(`[python-tests] TMPDIR=${pytestTemp.root} TMPDIR_ENTRIES=0`);
  process.once("exit", () => {
    if (process.env.MYSTUDIO_KEEP_PYTEST_TMP === "1") {
      console.log(`[python-tests] kept TMPDIR ${pytestTemp.root}`);
      return;
    }
    cleanupPytestTempRoot(pytestTemp.root);
  });
  const results = [];
  let failFastReason = null;
  for (const domainConfig of selected) {
    const command = formatDomainCommand(domainConfig);
    const common = {
      name: domainConfig.name,
      command,
      cwd: cwdLabel(domainConfig),
      baselineSeconds: BASELINE_SECONDS[domainConfig.name] ?? null,
    };
    if (failFastReason) {
      // fail-fast 挡下的域记 blocked 入报告(结构恒定六域在,如实拦门不静默)。
      results.push({ ...common, status: "blocked", durationMs: 0, exitCode: null, reason: failFastReason });
      console.log(`[python-tests] blocked ${domainConfig.name}: ${failFastReason}`);
      continue;
    }
    if (!domainConfig.platforms.includes(platform)) {
      const reason = `${domainConfig.name} 不在 ${platform} 平台表(允许:${domainConfig.platforms.join("/")})`;
      results.push({ ...common, status: "skipped", durationMs: 0, exitCode: null, reason });
      console.log(`[python-tests] skipped ${domainConfig.name}: ${reason}`);
      continue;
    }
    const optionalReason = missingOptionalDir(domainConfig);
    if (optionalReason) {
      results.push({ ...common, status: "skipped", durationMs: 0, exitCode: null, reason: optionalReason });
      console.log(`[python-tests] skipped ${domainConfig.name}: ${optionalReason}`);
      continue;
    }
    if (domainConfig.requiredFiles) {
      const missing = domainConfig.requiredFiles.filter(
        (file) => !existsSync(resolve(domainConfig.cwd, file)),
      );
      if (missing.length > 0) {
        const error = `build_scripts 域显式清单件缺失即 RED:${missing.join(", ")}`;
        results.push({ ...common, status: "failed", durationMs: 0, exitCode: 1, error });
        console.error(`[python-tests] FAILED ${domainConfig.name}: ${error}`);
        failFastReason = `fail-fast:${domainConfig.name} 失败(件缺失),后续域未跑`;
        continue;
      }
    }
    console.log(`[python-tests] running ${domainConfig.name}: ${command} (cwd: ${cwdLabel(domainConfig)})`);
    const started = Date.now();
    const result = spawnSync(domainConfig.executable, domainConfig.args, {
      cwd: domainConfig.cwd,
      stdio: "inherit",
      env: { ...process.env, ...domainConfig.env, TMPDIR: pytestTemp.root },
    });
    const durationMs = Date.now() - started;
    const status = result.status === 0 ? "passed" : "failed";
    const entry = {
      ...common,
      status,
      durationMs,
      exitCode: result.status ?? 1,
    };
    if (domainConfig.deselected) {
      entry.deselected = domainConfig.deselected;
    }
    const baselineMs = (BASELINE_SECONDS[domainConfig.name] ?? 0) * 1000;
    if (baselineMs > 0 && durationMs > baselineMs * 2) {
      entry.warn = `用时 ${(durationMs / 1000).toFixed(2)}s 超 S0 基线×2(${BASELINE_SECONDS[domainConfig.name]}s→${(baselineMs * 2 / 1000).toFixed(2)}s)——不拦门,防测试腐化膨胀`;
      console.log(`[python-tests] WARN ${domainConfig.name} ${entry.warn}`);
    }
    if (status === "failed") {
      entry.error = result.error?.message || `exit code ${result.status}`;
      console.error(`[python-tests] FAILED ${domainConfig.name} (exit ${entry.exitCode}),fail-fast 停跑后续域`);
      results.push(entry);
      failFastReason = `fail-fast:${domainConfig.name} 失败(exit ${entry.exitCode}),后续域未跑`;
      continue;
    }
    console.log(`[python-tests] passed ${domainConfig.name} in ${(durationMs / 1000).toFixed(2)}s`);
    results.push(entry);
  }
  const allSkippedReason = rejectAllSkipped(results);
  if (allSkippedReason) throw new Error(allSkippedReason);
  const report = createReport(platform, results);
  if (jsonReport) {
    const { filePath, archivePath } = writeDurableJsonReport(REPORT_PATH, report);
    console.log(`[python-tests] 报告已写 ${filePath}${archivePath ? `(旧报告归档 ${archivePath})` : ""}`);
  }
  return report;
}

function printUsage() {
  console.log("Usage: node run-python-tests.mjs [--domain <name>] [--platform darwin|linux] [--json]");
  console.log("域:engines | my_nodes | chapter_video | build_scripts | backend_unittest | trellis");
  console.log("默认:六域串行 fail-fast,--platform 缺省自动探测(process.platform),--json 落 apps/output/automation/python-tests-report.json");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      printUsage();
      process.exit(0);
    }
    const report = runPythonTests(args);
    if (!report.ok) process.exit(1);
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
