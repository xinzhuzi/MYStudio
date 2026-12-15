// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 真项目冒烟克隆契约(1129 bridge/storyboards 403 根修):引擎机器级事实「三件齐拷」。
 *
 * 定谳链(任务档 11-29-bridge-storyboards-403-remote-token 的 prd.md;该任务归档后在
 * .trellis/tasks/archive/<月份>/ 下):
 * 真源 comfy 家三件同住一屋(产品侧 comfy_home():remote-engine.json=引擎路由、
 * manifest.json=recorded_port 闸、remote-image-token.txt=远端 sidecar 令牌),冒烟
 * 克隆原先只拷前两件 → 克隆里本机 sidecar 的远端放行分支(image_gen/server.py
 * _authorized:远端生效时凭据链=文件真源→env)读不到远端令牌 → 引擎侧
 * my_nodes/web 带远端 sidecar 令牌进门即 invalid_local_token 403(取证:克隆实例
 * 60s 窗 GET /comfy/bridge/storyboards 403×60)。真机不踩(真源家有该文件),产品
 * 令牌链零改动——修法落点只在冒烟克隆。
 *
 * 源码契约式:run-visible-workflow-smoke.mjs 是带副作用的主模块(顶层起 App),
 * 不可 import——本件直接从其源码切出 copyEngineRoutingConfig / buildCloneSeed
 * 原文,在只注入 fs/path 四件的沙箱里执行。钉:①三件同源解析(sourceComfyHome)
 * 齐拷进克隆 comfy 家、逐字节同真源;②缺件只警告不抛(不拦冒烟);③MYSTUDIO_
 * COMFYUI_HOME 覆写三件同从覆写家取;④克隆种子报告暴露令牌拷贝旗标;⑤文件名与
 * 产品侧真源常量逐字一致;⑥⑦(1129 复核补)克隆里的令牌件跑中留、进程收摊即抹
 * ——挂出口钩子不限 KEEP_CLONE、只删这一个文件、失败只警告;⑧⑨(1129 复核再补)
 * 钩子先于建克隆挂、克隆目录一建即登记(克隆函数内部出口也抹得到),产品侧常量值
 * 仍钉文件名字面并与拷贝/抹除两处逐字同;行为例真跑抹除函数原文。验红:撤掉任一
 * 件的补拷即红;抹除挪回 KEEP_CLONE 分支/摘掉出口钩子/钩子下移到建克隆之后/
 * 撤目录登记/改常量值即红。
 * ⑩(1129 泄漏收尾)本跑自起的 App 还活着时克隆不抹不删;信号出口先收 App 再转
 * exit;删前把 logs/ 与媒体腿成片拷到报告旁(不看退出码)、报告记 cloneCleanup;启动
 * 时清扫陈旧克隆(年龄 + SingletonLock PID + 按路径查进程三判据,带保留标记的不碰)。
 * 验红:摘掉清扫调用/去掉任一在用判据/留证改回只看失败场/App 活着照删/清扫动保留
 * 克隆即红。
 *
 * 跑法①:node --test apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs
 * 跑法②:cd apps && npx vitest run --config frontend/config/vite.config.ts build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs
 * runner 适配同 smoke-process-lifecycle.test.mjs(vitest 全量 glob 会拾取本件)。
 */

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { copyStudioWorkflowStoreDir } from "../shared/studio-workflow-store.mjs";

const SMOKE_DIR = fileURLToPath(new URL(".", import.meta.url));
const SMOKE_SCRIPT = join(SMOKE_DIR, "run-visible-workflow-smoke.mjs");
const BACKEND_DIR = resolve(SMOKE_DIR, "..", "..", "backend");

// comfy_home() 下三件机器级事实(产品侧真源常量:路径相对 apps/backend)。
const PRODUCT_TRUTH = [
  {
    fileName: "remote-engine.json",
    source: "engines/image_engine/comfyui_bridge.py",
    pattern: /comfy_home\(\)\s*\/\s*["']remote-engine\.json["']/,
  },
  {
    fileName: "manifest.json",
    source: "comfyui/manifest.py",
    pattern: /comfy_home\(\)\s*\/\s*["']manifest\.json["']/,
  },
  {
    fileName: "remote-image-token.txt",
    source: "image_gen/server.py",
    // 1129 复核补钉:原 pattern 只钉常量字面——删远端放行分支或挪读取路径两突变都不红。
    // 改钉「产品侧在 comfy_home() 下读该文件」的读取点原文(server.py _remote_sidecar_token_from_file)。
    pattern: /\(\s*comfy_home\(\)\s*\/\s*REMOTE_TOKEN_FILE_NAME\s*\)\s*\.read_text\(/,
  },
];
const ENGINE_HOME_FACTS = PRODUCT_TRUTH.map((truth) => truth.fileName);
const REMOTE_TOKEN_FILE = "remote-image-token.txt";

const smokeSource = readFileSync(SMOKE_SCRIPT, "utf8");

function extractFunctionSource(name) {
  let start = smokeSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${SMOKE_SCRIPT} 缺顶层函数 ${name}`);
  // async 函数连关键字一起切,否则沙箱里的 await 语法非法
  if (
    smokeSource.slice(Math.max(0, start - 6), start) === "async " &&
    (start - 6 === 0 || smokeSource[start - 7] === "\n")
  ) {
    start -= 6;
  }
  const end = smokeSource.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `${name} 函数体未闭合(缺列首 "}" 收尾)`);
  return smokeSource.slice(start, end + 2);
}

function withoutCommentLines(source) {
  return source
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

// 花括号深度:source[index] 处在第几层块里。用来钉「某句是顶层语句」——纯文本 includes 断言
// 会被不缩进的函数包绕过(独立复核员 22:30 轮提示 2)。跳过注释、字符串、模板字面量
// (含 ${} 嵌套)与正则字面量,否则正则里的 \/\/ 会被当成行注释把后面的括号吞掉。
function braceDepthAt(source, index) {
  let depth = 0;
  let state = "code"; // code | line | block | single | double | template
  let lastSignificant = "";
  const templateStack = [];
  for (let i = 0; i < index; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === "line") {
      if (ch === "\n") state = "code";
      continue;
    }
    if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        i += 1;
      }
      continue;
    }
    if (state === "single" || state === "double") {
      if (ch === "\\") i += 1;
      else if ((state === "single" && ch === "'") || (state === "double" && ch === '"')) state = "code";
      continue;
    }
    if (state === "template") {
      if (ch === "\\") i += 1;
      else if (ch === "`") state = "code";
      else if (ch === "$" && next === "{") {
        templateStack.push(depth);
        state = "code";
        i += 1;
      }
      continue;
    }
    // code
    if (ch === "/" && next === "/") {
      state = "line";
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      state = "block";
      i += 1;
      continue;
    }
    if (ch === "'") {
      state = "single";
      lastSignificant = ch;
      continue;
    }
    if (ch === '"') {
      state = "double";
      lastSignificant = ch;
      continue;
    }
    if (ch === "`") {
      state = "template";
      lastSignificant = ch;
      continue;
    }
    if (ch === "/") {
      // 前一个有效字符是运算符/左括号/起始,或紧跟 return 等关键字 → 正则字面量,整体跳过
      const before = source.slice(0, i).match(/([A-Za-z_]+|.)\s*$/);
      const prev = before ? before[1] : "";
      const regexAllowed =
        prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev) || ["return", "typeof", "case", "in", "of", "new", "delete", "void", "do", "else"].includes(prev);
      if (regexAllowed) {
        let j = i + 1;
        let inClass = false;
        for (; j < index; j += 1) {
          const r = source[j];
          if (r === "\\") {
            j += 1;
            continue;
          }
          if (r === "\n") break;
          if (r === "[") inClass = true;
          else if (r === "]") inClass = false;
          else if (r === "/" && !inClass) {
            j += 1;
            while (j < index && /[a-z]/.test(source[j])) j += 1;
            break;
          }
        }
        i = j - 1;
        lastSignificant = ")";
        continue;
      }
      lastSignificant = "/";
      continue;
    }
    if (/\s/.test(ch)) continue;
    lastSignificant = ch;
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      if (templateStack.length > 0 && templateStack[templateStack.length - 1] === depth) {
        templateStack.pop();
        state = "template";
      } else {
        depth -= 1;
      }
    }
  }
  return depth;
}

// 只注入该函数声明的依赖(process.env / path / fs 三件 / console.warn);
// 日后函数多用任何别的标识符即 ReferenceError 红——契约面显式。
function runCopyEngineRoutingConfig({ sourceUserDataDir, clonedUserDataDir, env = {} }) {
  const warnings = [];
  const sandbox = {
    process: { env },
    resolve,
    existsSync,
    mkdirSync,
    copyFileSync,
    console: {
      warn: (message) => warnings.push(String(message)),
    },
  };
  const copyEngineRoutingConfig = vm.runInNewContext(
    `${extractFunctionSource("copyEngineRoutingConfig")}\ncopyEngineRoutingConfig`,
    sandbox,
    { filename: "copyEngineRoutingConfig (extracted from run-visible-workflow-smoke.mjs)" },
  );
  const result = copyEngineRoutingConfig(sourceUserDataDir, clonedUserDataDir);
  // 跨 realm 对象过 JSON 归一到本 realm,deepEqual 才比结构不比原型。
  return { result: JSON.parse(JSON.stringify(result)), warnings };
}

function createFixture(fileNames, { extraFileNames = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "mystudio-smoke-clone-contract-"));
  const sourceUserDataDir = join(root, "real-home");
  const clonedUserDataDir = join(root, "clone");
  const sourceComfyHome = join(sourceUserDataDir, "comfyui");
  mkdirSync(sourceComfyHome, { recursive: true });
  for (const fileName of fileNames) {
    // 带尾换行:钉逐字节拷贝(令牌真源文件即 36 字符+换行)。
    writeFileSync(join(sourceComfyHome, fileName), `machine-fact:${fileName}\n`);
  }
  for (const fileName of extraFileNames) {
    writeFileSync(join(sourceComfyHome, fileName), `unrelated:${fileName}\n`);
  }
  return { root, sourceUserDataDir, clonedUserDataDir, sourceComfyHome };
}

function cleanup(fixture) {
  rmSync(fixture.root, { recursive: true, force: true });
}

test("源码契约:copyEngineRoutingConfig 体内三件文件名字面量齐在,且零 throw(缺件不拦冒烟)", () => {
  const functionSource = extractFunctionSource("copyEngineRoutingConfig");
  const code = withoutCommentLines(functionSource);
  for (const fileName of ENGINE_HOME_FACTS) {
    assert.ok(
      code.includes(`"${fileName}"`),
      `copyEngineRoutingConfig 缺 "${fileName}" 补拷(三件齐拷:remote-engine.json+manifest.json+remote-image-token.txt)`,
    );
  }
  assert.equal(/\bthrow\b/.test(code), false, "copyEngineRoutingConfig 缺件只许警告,不许 throw 拦冒烟");
});

test("源码契约:三件文件名与产品侧 comfy_home() 真源常量逐字一致", () => {
  const functionSource = withoutCommentLines(extractFunctionSource("copyEngineRoutingConfig"));
  for (const truth of PRODUCT_TRUTH) {
    const productSource = readFileSync(join(BACKEND_DIR, truth.source), "utf8");
    assert.match(
      productSource,
      truth.pattern,
      `产品侧 ${truth.source} 不再从 comfy_home() 读 ${truth.fileName}——克隆契约须随改`,
    );
    assert.ok(functionSource.includes(`"${truth.fileName}"`), `冒烟克隆未拷产品侧在读的 ${truth.fileName}`);
  }
});

test("三件齐拷:真源 comfy 家三件逐字节落进克隆 comfy 家,三旗皆 true,零警告", () => {
  const fixture = createFixture(ENGINE_HOME_FACTS);
  try {
    const { result, warnings } = runCopyEngineRoutingConfig(fixture);
    const clonedComfyHome = join(fixture.clonedUserDataDir, "comfyui");
    for (const fileName of ENGINE_HOME_FACTS) {
      const target = join(clonedComfyHome, fileName);
      assert.equal(existsSync(target), true, `克隆 comfy 家缺 ${fileName}`);
      assert.deepEqual(
        readFileSync(target),
        readFileSync(join(fixture.sourceComfyHome, fileName)),
        `${fileName} 克隆件与真源不逐字节一致`,
      );
    }
    assert.equal(result.copied, true);
    assert.equal(result.routingCopied, true);
    assert.equal(result.manifestCopied, true);
    assert.equal(result.remoteTokenCopied, true);
    assert.equal(result.sourceComfyHome, fixture.sourceComfyHome);
    assert.deepEqual(warnings, []);
  } finally {
    cleanup(fixture);
  }
});

test("只拷三件:真源 comfy 家其余件(如 ssh-remote.json)不随拷进克隆", () => {
  const fixture = createFixture(ENGINE_HOME_FACTS, { extraFileNames: ["ssh-remote.json", "engine.lock.guard"] });
  try {
    runCopyEngineRoutingConfig(fixture);
    const clonedComfyHome = join(fixture.clonedUserDataDir, "comfyui");
    assert.deepEqual(
      readdirSync(clonedComfyHome).sort(),
      [...ENGINE_HOME_FACTS].sort(),
    );
  } finally {
    cleanup(fixture);
  }
});

test("缺 remote-image-token.txt:打一行含缺失路径的警告、不抛、不拷;其余两件照拷,remoteTokenCopied=false", () => {
  const fixture = createFixture(ENGINE_HOME_FACTS.filter((fileName) => fileName !== REMOTE_TOKEN_FILE));
  try {
    const { result, warnings } = runCopyEngineRoutingConfig(fixture);
    assert.equal(warnings.length, 1, `缺令牌文件应恰好一行警告,实得 ${warnings.length} 行`);
    assert.ok(
      warnings[0].includes(join(fixture.sourceComfyHome, REMOTE_TOKEN_FILE)),
      `警告须点明缺失路径;实得:${warnings[0]}`,
    );
    assert.equal(result.remoteTokenCopied, false);
    assert.equal(result.routingCopied, true);
    assert.equal(result.manifestCopied, true);
    assert.equal(existsSync(join(fixture.clonedUserDataDir, "comfyui", REMOTE_TOKEN_FILE)), false);
    assert.equal(existsSync(join(fixture.clonedUserDataDir, "comfyui", "remote-engine.json")), true);
    assert.equal(existsSync(join(fixture.clonedUserDataDir, "comfyui", "manifest.json")), true);
  } finally {
    cleanup(fixture);
  }
});

test("三件全缺:三行警告、不抛(不拦冒烟),copied=false 三旗皆 false", () => {
  const fixture = createFixture([]);
  try {
    const { result, warnings } = runCopyEngineRoutingConfig(fixture);
    assert.equal(warnings.length, 3);
    assert.equal(result.copied, false);
    assert.equal(result.routingCopied, false);
    assert.equal(result.manifestCopied, false);
    assert.equal(result.remoteTokenCopied, false);
  } finally {
    cleanup(fixture);
  }
});

test("MYSTUDIO_COMFYUI_HOME 覆写:三件同从覆写家取(与 remote-engine.json 同源解析)", () => {
  const fixture = createFixture(ENGINE_HOME_FACTS);
  try {
    const overrideHome = join(fixture.root, "override-home");
    mkdirSync(overrideHome, { recursive: true });
    for (const fileName of ENGINE_HOME_FACTS) {
      writeFileSync(join(overrideHome, fileName), `override-fact:${fileName}\n`);
    }
    const { result, warnings } = runCopyEngineRoutingConfig({
      sourceUserDataDir: fixture.sourceUserDataDir,
      clonedUserDataDir: fixture.clonedUserDataDir,
      env: { MYSTUDIO_COMFYUI_HOME: overrideHome },
    });
    assert.deepEqual(warnings, []);
    assert.equal(result.sourceComfyHome, overrideHome);
    for (const fileName of ENGINE_HOME_FACTS) {
      assert.deepEqual(
        readFileSync(join(fixture.clonedUserDataDir, "comfyui", fileName)),
        Buffer.from(`override-fact:${fileName}\n`),
        `${fileName} 未从覆写家取`,
      );
    }
  } finally {
    cleanup(fixture);
  }
});

test("克隆种子报告:buildCloneSeed 暴露 engineRemoteTokenCopied(随 engineRouting.remoteTokenCopied)", () => {
  const buildCloneSeed = vm.runInNewContext(
    `${extractFunctionSource("buildCloneSeed")}\nbuildCloneSeed`,
    { keepClone: true, resolve },
    { filename: "buildCloneSeed (extracted from run-visible-workflow-smoke.mjs)" },
  );
  const projectRun = {
    userDataDir: "/tmp/clone",
    projectId: "project-1",
    projectName: "道劫",
    chapterId: "chapter-001",
    chapterTitle: "第一章",
    expectedStoryboards: 19,
  };
  const copied = JSON.parse(
    JSON.stringify(buildCloneSeed({ ...projectRun, engineRouting: { copied: true, remoteTokenCopied: true } })),
  );
  const missing = JSON.parse(
    JSON.stringify(buildCloneSeed({ ...projectRun, engineRouting: { copied: true, remoteTokenCopied: false } })),
  );
  assert.equal(copied.engineRemoteTokenCopied, true);
  assert.equal(missing.engineRemoteTokenCopied, false);
});

// 1211（打包后规范门命令二根修）：页内核对数据只读「项目级 + 目标章」的片。真项目库已到
// 一万多片，按 manifest.shards 逐片经进程通信读一遍约三分半，逐阶段流程 245 秒的预算在第一个
// 阶段开始之前就耗尽（12-04 起这道门恒红）。筛选式与应用窗口化读同一张（electron/storage/
// studio-workflow-read-window.ts 的 inWindowScope）；清单没有章索引的旧式全量分片布局照旧全读。
test("页内读存盘只取窗口内的片:带章索引=项目级+目标章;旧式全量布局=全读;坏清单=null", () => {
  const { selectWorkflowReadShards } = loadSmokeFunctions(
    ["selectWorkflowReadShards"],
    {},
    "selectWorkflowReadShards (extracted from run-visible-workflow-smoke.mjs)",
  );
  const manifest = {
    layout: "sharded",
    version: 7,
    shards: [
      "core.json",
      "video-candidates-shared-001-aaaa.json",
      "chapters/chapter-001/storyboards-001-aaaa.json",
      "chapters/chapter-001/media-tasks-001-aaaa.json",
      "chapters/chapter-002/storyboards-001-bbbb.json",
    ],
    chapterIndex: [{ id: "chapter-001", index: 1 }, { id: "chapter-002", index: 2 }],
    activeChapterId: "chapter-002",
  };
  assert.deepEqual(selectWorkflowReadShards(manifest, "chapter-001"), [
    "core.json",
    "video-candidates-shared-001-aaaa.json",
    "chapters/chapter-001/storyboards-001-aaaa.json",
    "chapters/chapter-001/media-tasks-001-aaaa.json",
  ]);
  const { chapterIndex: _chapterIndex, activeChapterId: _activeChapterId, ...legacy } = manifest;
  assert.deepEqual(selectWorkflowReadShards(legacy, "chapter-001"), manifest.shards);
  assert.equal(selectWorkflowReadShards({ shards: "不是数组" }, "chapter-001"), null);
  assert.equal(selectWorkflowReadShards(null, "chapter-001"), null);
});

test("页内读存盘走的是这个筛选函数(不是按 manifest.shards 全量读)", () => {
  assert.ok(
    smokeSource.includes("of ${selectWorkflowReadShards.toString()}(manifest, chapterId)) {"),
    "页内 readWorkflowStore 的分片循环必须用 selectWorkflowReadShards 筛过的清单",
  );
  assert.ok(
    !smokeSource.includes("for (const shardName of manifest.shards) {"),
    "页内不许再按 manifest.shards 全量读",
  );
});

// 1129 复核补(契约 ⑥–⑨):克隆 comfy 家里的 remote-image-token.txt 是远端 sidecar
// 活凭据(与真源家逐字节同)。跑中必须留(克隆实例过远端闸全靠它),进程收摊即抹,
// 且不限 KEEP_CLONE(该开关只管留不留克隆;留它凭据也照抹)。钩子须先于建克隆挂好
// (克隆函数内部令牌拷入之后、返回之前也有出口)。
// 1129 泄漏收尾(契约 ⑩):本跑自起的 App 还活着时(可见模式通过后故意留开、脚本崩溃
// 后成孤儿)克隆不抹不删;信号出口先收 App 再退;删前留证;启动清扫陈旧克隆。
// 函数原文切出来在沙箱里真跑:依赖只注入 fs/path/console、登记的目录;进程探针经沙箱
// 里的 process.kill 注入(被测的 isProcessAlive 原文照跑)。
function loadSmokeFunctions(names, sandbox, filename) {
  const source = names.map((name) => extractFunctionSource(name)).join("\n");
  return vm.runInNewContext(`${source}\n({ ${names.join(", ")} })`, sandbox, { filename });
}

// 沙箱里的 process.kill(pid, 0):alive 时一律「活着」,否则抛 ESRCH(与真 Node 同码)。
function fakeProcessKill(alive) {
  return (pid, signal) => {
    if (alive) return true;
    const error = new Error(`kill ESRCH ${pid} ${signal}`);
    error.code = "ESRCH";
    throw error;
  };
}

function captureConsole() {
  const logs = [];
  const warnings = [];
  return {
    logs,
    warnings,
    console: {
      log: (message) => logs.push(String(message)),
      warn: (message) => warnings.push(String(message)),
    },
  };
}

const SCRUB_FUNCTIONS = ["isProcessAlive", "clonedUserDataDirInUse", "scrubClonedRemoteToken"];
function runScrubClonedRemoteToken({
  userDataDir,
  registered = true,
  registeredDir = undefined,
  unlink = unlinkSync,
  appPid = undefined,
  appAlive = false,
}) {
  const { logs, warnings, console: sandboxConsole } = captureConsole();
  const sandbox = {
    clonedUserDataDirForScrub:
      registeredDir !== undefined ? registeredDir : registered ? userDataDir : null,
    spawnedSmokeApp: appPid === undefined ? null : { pid: appPid },
    process: { kill: fakeProcessKill(appAlive) },
    runMode: "test",
    resolve,
    existsSync,
    rmSync,
    unlinkSync: unlink,
    console: sandboxConsole,
  };
  const { scrubClonedRemoteToken } = loadSmokeFunctions(
    SCRUB_FUNCTIONS,
    sandbox,
    "scrubClonedRemoteToken (extracted from run-visible-workflow-smoke.mjs)",
  );
  return { result: scrubClonedRemoteToken("unit"), logs, warnings };
}

const CLONE_CALL_LINE = "const realProjectRun = runRealProject ? cloneRealProjectUserData() : null;";
const EXIT_HOOK_LINE =
  'process.on("exit", (code) => {\n' +
  '    scrubClonedRemoteToken("process exit");\n' +
  '    removeClonedUserDataDir("process exit", code);\n' +
  "  });";

test("1129 源码契约:克隆令牌抹除挂进程出口钩子(顶层语句、先于建克隆挂、不以 KEEP_CLONE 为条件)、克隆目录一建即登记且全文只登记一处、抹除只动令牌件与 Chromium/ 且 App 活着不抹、自起 App 在 spawn 后登记、信号出口先收 App 再转入 exit", () => {
  const functionSource = withoutCommentLines(extractFunctionSource("scrubClonedRemoteToken"));
  assert.ok(functionSource.includes('"remote-image-token.txt"'), "抹除对象须是克隆 comfy 家的 remote-image-token.txt");
  assert.ok(
    functionSource.includes("const dir = clonedUserDataDirForScrub;"),
    "令牌路径须从克隆函数登记的目录推(与 copyEngineRoutingConfig 同口径),不得读 realProjectRun——克隆函数还没返回时它不存在",
  );
  assert.match(functionSource, /\bunlinkSync\(/, "抹除须 unlink 令牌文件");
  assert.equal((functionSource.match(/\brmSync\(/g) || []).length, 1, "抹除函数里只许一处 rmSync");
  assert.ok(
    functionSource.includes("rmSync(clonedChromiumDir, { recursive: true, force: true })"),
    "那处 rmSync 只许作用于克隆的 Chromium/ 目录(guest 的 HTTP 缓存里存着带令牌的 /my_bridge/config 应答,1129 复核员按内容扫出);不得整删克隆",
  );
  assert.ok(functionSource.includes('resolve(dir, "Chromium")'), "Chromium/ 须从登记的克隆目录推");
  assert.equal(/\bthrow\b/.test(functionSource), false, "抹除失败只警告不抛(不盖掉本场冒烟结果)");
  // ⑩ 本跑自起的 App 还活着时不抹:留开的 App 正用这份令牌过远端闸、用着 Chromium 配置目录
  assert.ok(
    functionSource.includes("if (clonedUserDataDirInUse(dir)) return false;"),
    "本跑自起的 App 还活着时不得抹它的克隆",
  );
  const inUseSource = withoutCommentLines(extractFunctionSource("clonedUserDataDirInUse"));
  assert.ok(
    inUseSource.includes("dir === clonedUserDataDirForScrub"),
    "占用判据只认本跑登记的克隆",
  );
  assert.ok(inUseSource.includes("isProcessAlive(spawnedSmokeApp.pid)"), "占用判据=本跑自起 App 的进程还活着");

  // 克隆函数:建目录的下一句就登记,且登记先于令牌拷入
  const cloneFunctionSource = withoutCommentLines(extractFunctionSource("cloneRealProjectUserData"));
  const mkdtempAt = cloneFunctionSource.indexOf('mkdtempSync(resolve(tmpdir(), "mystudio-project-workflow-run-"))');
  const registerAt = cloneFunctionSource.indexOf("clonedUserDataDirForScrub = clonedUserDataDir;");
  const tokenCopyAt = cloneFunctionSource.indexOf("copyEngineRoutingConfig(");
  assert.notEqual(mkdtempAt, -1, "cloneRealProjectUserData 缺克隆目录建立语句");
  assert.notEqual(registerAt, -1, "cloneRealProjectUserData 须在建克隆目录后立刻登记为抹除目标(函数内部出口也要抹得到)");
  assert.ok(mkdtempAt < registerAt && registerAt < tokenCopyAt, "登记须在「建目录之后、令牌拷入之前」");
  // ⑩ KEEP_CLONE 的保留标记随目录建立即落(同样先于令牌拷入):启动清扫靠它区分「保留」与「漏删」
  const markerAt = cloneFunctionSource.indexOf("writeFileSync(resolve(clonedUserDataDir, KEEP_CLONE_MARKER_FILE)");
  assert.ok(markerAt !== -1, "KEEP_CLONE 场须在克隆目录里落保留标记");
  assert.ok(
    cloneFunctionSource.slice(markerAt - 40, markerAt).includes("if (keepClone) {"),
    "保留标记只许在 KEEP_CLONE 场落(普通跑落了标记=启动清扫不删它,泄漏回归)",
  );
  assert.ok(registerAt < markerAt && markerAt < tokenCopyAt, "保留标记须在登记之后、令牌拷入之前");

  // 钩子位置:先于建克隆那一句(=第一条顶层 await 之前);克隆函数内部抛错时钩子已在
  const src = withoutCommentLines(smokeSource);
  const cloneCallAt = src.indexOf(CLONE_CALL_LINE);
  assert.notEqual(cloneCallAt, -1, `${SMOKE_SCRIPT} 缺真项目克隆建立语句`);
  const hookAt = src.indexOf(EXIT_HOOK_LINE);
  assert.notEqual(hookAt, -1, "须挂 process exit 钩子调抹除与自删(finally 到不了的出口:克隆函数内抛错/process.exit(1)/主 try 前未捕获异常)");
  assert.ok(hookAt < cloneCallAt, "exit 钩子必须挂在建克隆之前(下移到克隆之后=克隆函数内部出口抹不到)");
  // 〔复核员硬化〕钩子注册必须是顶层语句:把这段包进函数、文字在前而实际调用在建克隆之后,同样危险。
  assert.ok(
    src.includes("\nif (runRealProject) {\n  " + EXIT_HOOK_LINE),
    "钩子注册段须是顶层语句(if (runRealProject) { 顶格,下一句即 process.on(\"exit\"…)),不得包进函数里延后调用",
  );
  // 〔复核员 22:30 轮提示 2〕上面那条是纯文本断言,包进不缩进的函数里照样过——按花括号深度钉死
  const rawHookAt = smokeSource.indexOf(EXIT_HOOK_LINE);
  assert.ok(rawHookAt > 0, "缺钩子注册段");
  const hookIfAt = smokeSource.lastIndexOf("\nif (runRealProject) {", rawHookAt) + 1;
  assert.ok(hookIfAt > 0 && hookIfAt < rawHookAt, "钩子须在 if (runRealProject) { 块里");
  assert.equal(withoutCommentLines(smokeSource.slice(hookIfAt, rawHookAt)).replace("if (runRealProject) {", "").trim(), "", "if 与 process.on(\"exit\") 之间只许有注释(首句即挂钩子)");
  assert.equal(braceDepthAt(smokeSource, hookIfAt), 0, "钩子注册的 if 须是顶层语句(花括号深度 0)");
  assert.equal(braceDepthAt(smokeSource, rawHookAt), 1, "process.on(\"exit\") 须在该 if 块内(深度 1)");
  assert.ok(
    /\nif \(runRealProject\) \{\n(?:\s*\/\/[^\n]*\n)*\s*process\.on\("exit", \(code\) => \{/.test(smokeSource),
    "钩子块的 if 条件须恰为 runRealProject,且块内首句即挂钩子(多加条件=钩子可能永不注册)",
  );
  assert.equal(braceDepthAt(smokeSource, smokeSource.indexOf("spawnedSmokeApp = child;")), 0, "自起 App 的登记须是顶层语句");
  assert.equal(braceDepthAt(smokeSource, smokeSource.length), 0, "识别器自检:全文件花括号配平(注释/字符串/模板串/正则都跳过)");
  // 〔复核员硬化〕登记变量须在钩子之前以 let 声明(删掉声明=运行时 ReferenceError,冒烟坏)。
  const declareAt = src.indexOf("let clonedUserDataDirForScrub = null;");
  assert.ok(declareAt !== -1 && declareAt < hookAt, "须在建克隆之前有 let clonedUserDataDirForScrub = null; 声明");
  // 〔复核员硬化〕登记全文只许一处、右值只许是克隆函数里的 clonedUserDataDir——多写一句把它指向
  // 真源目录,出口钩子就会去抹/删真源。(自删另有路径白名单兜底,这里把源头也钉死。)
  const assignments = src.match(/\n\s*clonedUserDataDirForScrub\s*=[^=][^\n]*/g) || [];
  assert.deepEqual(assignments, ["\n  clonedUserDataDirForScrub = clonedUserDataDir;"], "clonedUserDataDirForScrub 全文只许被赋值一次,右值只许是 clonedUserDataDir");
  const registrationStart = src.lastIndexOf("if (runRealProject) {", hookAt);
  assert.ok(registrationStart !== -1 && registrationStart < hookAt, "钩子注册段须以 runRealProject 为条件");
  assert.equal(
    src.slice(registrationStart, hookAt + EXIT_HOOK_LINE.length).includes("keepClone"),
    false,
    "钩子不得以 KEEP_CLONE 为条件(留不留克隆由抹除/自删函数各自判,钩子本身恒挂)",
  );
  const keptAt = src.indexOf("if (keepClone && realProjectRun) {");
  assert.notEqual(keptAt, -1, `${SMOKE_SCRIPT} 缺 KEEP_CLONE 去向播报分支`);
  assert.equal(
    src.slice(keptAt, src.indexOf("\n  }\n", keptAt)).includes("unlinkSync"),
    false,
    "抹除不得缩回 KEEP_CLONE 播报分支",
  );

  // ⑩ 自起 App 的登记:spawn 之后立刻登记(出口钩子的占用判据与信号拆除都靠它)
  const spawnAt = src.indexOf("const child = spawn(");
  const registerAppAt = src.indexOf("spawnedSmokeApp = child;");
  assert.ok(
    spawnAt !== -1 && registerAppAt > spawnAt && registerAppAt < src.indexOf("await waitForPageTarget()"),
    "须在 spawn 之后、进主 try 之前登记本跑自起的 App",
  );
  assert.deepEqual(
    src.match(/\n\s*spawnedSmokeApp\s*=[^=][^\n]*/g) || [],
    ["\nspawnedSmokeApp = child;"],
    "spawnedSmokeApp 全文只许被赋值一次,右值只许是 spawn 出来的 child",
  );

  // ⑩ 信号出口:先收本跑自起的 App 再转入 exit(直接 exit 会把 App 留成孤儿活在克隆上)
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    assert.ok(src.includes(`["${signal}", `), `缺 ${signal} 处理器(信号出口 Node 默认不发 exit 事件,不转入则令牌留盘)`);
  }
  assert.ok(
    src.includes("process.on(signal, () => handleExitSignal(signal, exitCode))"),
    "信号处理器须走 handleExitSignal(先收 App 再转入 exit),不得直接 process.exit",
  );
  const handlerSource = withoutCommentLines(extractFunctionSource("handleExitSignal"));
  assert.ok(handlerSource.includes("teardownSmokeAppThenExit(signal, exitCode)"), "首个信号须启动拆除");
  assert.ok(handlerSource.includes("process.exit(exitCode);"), "拆除进行中再来信号=立即退出(出口钩子见 App 还活着就不删克隆)");
  const teardownSource = withoutCommentLines(extractFunctionSource("teardownSmokeAppThenExit"));
  assert.ok(teardownSource.includes("await terminateSpawnedApp(spawnedSmokeApp"), "信号出口须先收本跑自起的 App");
  assert.ok(
    teardownSource.includes("await reclaimOrphanImageGenSidecarPort("),
    "收完 App 须精收它留下的 sidecar(与主流程 finally 同款;否则孤儿占死 17595,下一跑桥 403)",
  );
  assert.ok(teardownSource.includes("process.exit(exitCode);"), "收完须转入 process.exit 让 exit 钩子抹除并自删(退出码 128+信号)");
  // 收 App 只经共用模块 terminateSpawnedApp(1129 根修:它保证返回时进程已真退;本脚本不再自带一层等待)
  assert.equal(
    teardownSource.match(/terminateSpawnedApp\(/g)?.length,
    1,
    "信号拆除收 App 只许走 terminateSpawnedApp",
  );
  const spawnedGuardAt = teardownSource.indexOf("if (spawnedSmokeApp) {");
  assert.ok(
    spawnedGuardAt !== -1 && spawnedGuardAt < teardownSource.indexOf("reclaimOrphanImageGenSidecarPort("),
    "还没起过 App 时不得动 17595:那时口上可能是用户自己实例的 sidecar",
  );
});

test("1129 复核再补:产品侧常量值仍钉文件名字面,且与冒烟的拷贝/抹除三处逐字同(只改常量值 → 克隆拷错件、403 复现,契约须红)", () => {
  const productSource = readFileSync(join(BACKEND_DIR, "image_gen/server.py"), "utf8");
  // 改钉读取点时把原来钉常量字面的那条换掉了——这里补回,两条都钉。
  const constantMatch = /REMOTE_TOKEN_FILE_NAME\s*=\s*["']([^"']+)["']/.exec(productSource);
  assert.ok(constantMatch, "产品侧 server.py 须有 REMOTE_TOKEN_FILE_NAME = \"…\" 常量定义");
  assert.equal(constantMatch[1], "remote-image-token.txt", "产品侧远端令牌文件名变了——冒烟克隆拷的件与抹的件都要随改,契约须红");
  const copyFunctionSource = withoutCommentLines(extractFunctionSource("copyEngineRoutingConfig"));
  const scrubFunctionSource = withoutCommentLines(extractFunctionSource("scrubClonedRemoteToken"));
  assert.ok(copyFunctionSource.includes(`"${constantMatch[1]}"`), "冒烟补拷的文件名须与产品侧常量值逐字同");
  assert.ok(scrubFunctionSource.includes(`"${constantMatch[1]}"`), "冒烟抹除的文件名须与产品侧常量值逐字同");
});

test("1129 行为:克隆有令牌 → 抹掉并打一行日志,邻件(引擎路由/清单)照留", () => {
  const fixture = createFixture(ENGINE_HOME_FACTS);
  try {
    const { result, logs, warnings } = runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir });
    assert.equal(result, true);
    assert.equal(existsSync(join(fixture.sourceComfyHome, "remote-image-token.txt")), false, "令牌件应被抹除");
    assert.equal(existsSync(join(fixture.sourceComfyHome, "remote-engine.json")), true, "邻件 remote-engine.json 应保留");
    assert.equal(existsSync(join(fixture.sourceComfyHome, "manifest.json")), true, "邻件 manifest.json 应保留");
    assert.deepEqual(warnings, []);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /remote-image-token\.txt scrubbed/);
  } finally {
    cleanup(fixture);
  }
});

test("1129 行为:克隆无令牌 / 目录未登记(非真项目跑、或克隆目录还没建) → 返回 false,零日志零抛(幂等,可重复调)", () => {
  const fixture = createFixture([]);
  try {
    const missing = runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir });
    assert.deepEqual(missing, { result: false, logs: [], warnings: [] });
    const notRegistered = runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir, registered: false });
    assert.deepEqual(notRegistered, { result: false, logs: [], warnings: [] });
    // 幂等:抹过一次再抹 = no-op
    const withToken = createFixture(["remote-image-token.txt"]);
    try {
      assert.equal(runScrubClonedRemoteToken({ userDataDir: withToken.sourceUserDataDir }).result, true);
      assert.deepEqual(runScrubClonedRemoteToken({ userDataDir: withToken.sourceUserDataDir }), { result: false, logs: [], warnings: [] });
    } finally {
      cleanup(withToken);
    }
  } finally {
    cleanup(fixture);
  }
});

test("1129 行为:抹除失败(unlink 抛错) → 返回 false、只警告、不抛", () => {
  const fixture = createFixture(["remote-image-token.txt"]);
  try {
    const { result, logs, warnings } = runScrubClonedRemoteToken({
      userDataDir: fixture.sourceUserDataDir,
      unlink: () => {
        throw new Error("EACCES: unit-injected");
      },
    });
    assert.equal(result, false);
    assert.deepEqual(logs, []);
    assert.equal(warnings.length, 1);
    // 跨 realm:注入的错误造于本 realm,沙箱里 instanceof Error 判否 → 走 String()
    // 多出 "Error: " 前缀;真实脚本同 realm 取 .message 无前缀。两种都认。
    assert.match(warnings[0], /failed to scrub remote-image-token\.txt \(unit\): (Error: )?EACCES: unit-injected/);
    assert.equal(existsSync(join(fixture.sourceComfyHome, "remote-image-token.txt")), true, "注入失败场令牌仍在(未假报已抹)");
  } finally {
    cleanup(fixture);
  }
});

test("1129 行为:克隆带 Chromium/ 缓存目录 → 一并抹除(带不带令牌件都抹),其余顶层目录照留", () => {
  const fixture = createFixture(ENGINE_HOME_FACTS);
  try {
    const cacheDataDir = join(fixture.sourceUserDataDir, "Chromium", "Cache", "Cache_Data");
    mkdirSync(cacheDataDir, { recursive: true });
    writeFileSync(join(cacheDataDir, "f89483c05c94f515_0"), "cached-bridge-config-with-token");
    mkdirSync(join(fixture.sourceUserDataDir, "projects"), { recursive: true });
    const withToken = runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir });
    assert.equal(withToken.result, true);
    assert.equal(existsSync(join(fixture.sourceUserDataDir, "Chromium")), false, "Chromium/ 须被抹除(guest 的 HTTP 缓存里存着带令牌的 /my_bridge/config 应答)");
    assert.equal(existsSync(join(fixture.sourceUserDataDir, "projects")), true, "其余顶层目录照留");
    assert.deepEqual(withToken.warnings, []);
    assert.equal(withToken.logs.length, 2);
    assert.match(withToken.logs[1], /Chromium cache\/storage scrubbed/);
    // 令牌件已不在、只剩 Chromium/:仍要抹(第二轮复核指出的盲区——原实现在令牌件不存在时直接返回)
    mkdirSync(cacheDataDir, { recursive: true });
    writeFileSync(join(cacheDataDir, "f89483c05c94f515_0"), "cached-bridge-config-with-token");
    const onlyCache = runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir });
    assert.equal(onlyCache.result, true, "只剩 Chromium/ 也要抹");
    assert.equal(existsSync(join(fixture.sourceUserDataDir, "Chromium")), false);
    assert.deepEqual(runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir }), { result: false, logs: [], warnings: [] });
  } finally {
    cleanup(fixture);
  }
});

test("1129 行为(泄漏收尾):本跑自起的 App 还活着 → 登记的克隆不抹;没起过 App / App 退了照抹", () => {
  const fixture = createFixture(ENGINE_HOME_FACTS);
  try {
    mkdirSync(join(fixture.sourceUserDataDir, "Chromium", "Cache"), { recursive: true });
    const alive = runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir, appPid: 4242, appAlive: true });
    assert.deepEqual(alive, { result: false, logs: [], warnings: [] });
    assert.equal(existsSync(join(fixture.sourceComfyHome, "remote-image-token.txt")), true, "App 还活着:令牌件不得抹(留开的 App 正用它过远端闸)");
    assert.equal(existsSync(join(fixture.sourceUserDataDir, "Chromium")), true, "App 还活着:Chromium 配置目录不得抹");
    // 没起过 App → 照抹
    assert.equal(runScrubClonedRemoteToken({ userDataDir: fixture.sourceUserDataDir }).result, true);
    assert.equal(existsSync(join(fixture.sourceComfyHome, "remote-image-token.txt")), false);
    assert.equal(existsSync(join(fixture.sourceUserDataDir, "Chromium")), false);
  } finally {
    cleanup(fixture);
  }
});

// ── 1129 用户令:非 KEEP_CLONE 场,进程出口自删克隆(此前收摊从不删,盘上积到 30 个 76GB)。
// KEEP_CLONE=1 才留(只抹凭据)。删除前过路径校验(任一不过就拒删只警告),先把 logs/
// 与媒体腿成片拷到报告旁留证(成功失败都留),再删,并在报告里记一笔克隆去向。
// 本跑自起的 App 还活着时不删。函数原文切出来在沙箱里真跑。
const CLONE_CLEANUP_FUNCTIONS = [
  "isProcessAlive",
  "pathIsInside",
  "clonedUserDataDirInUse",
  "smokeCloneDirRemovalRefusal",
  "clonedMediaEvidenceRoots",
  "replaceDirWithCopy",
  "preserveClonedUserDataDirEvidence",
  "recordCloneCleanupInReport",
  "deleteClonedUserDataDir",
  "removeClonedUserDataDir",
];
// 沙箱里注入的常量=脚本里的同一字面(源码契约例逐条钉字面)。
const SANDBOX_CONSTANTS = {
  KEEP_CLONE_MARKER_FILE: ".mystudio-smoke-keep-clone",
  STALE_CLONE_MIN_AGE_HOURS: 6,
  STALE_CLONE_MIN_AGE_MS: 6 * 3_600_000,
  CLONED_USER_DATA_DIR_PATTERN: /^mystudio-project-workflow-run-[A-Za-z0-9]{6}$/,
};

function cloneCleanupSandbox({ registeredDir, keepClone, reportPath, tempRoot, appPid, appAlive }, sandboxConsole) {
  return {
    ...SANDBOX_CONSTANTS,
    clonedUserDataDirForScrub: registeredDir,
    spawnedSmokeApp: appPid === undefined ? null : { pid: appPid },
    keepClone,
    visibleRunReportPath: reportPath,
    runMode: "test",
    process: { kill: fakeProcessKill(appAlive) },
    tmpdir: () => tempRoot,
    realpathSync,
    lstatSync,
    existsSync,
    rmSync,
    cpSync,
    renameSync,
    readdirSync,
    readFileSync,
    unlinkSync,
    writeFileSync,
    isAbsolute,
    dirname,
    basename,
    relative,
    resolve,
    console: sandboxConsole,
  };
}

function runRemoveClonedUserDataDir({
  registeredDir,
  keepClone = false,
  exitCode = 0,
  reportPath = undefined,
  tempRoot,
  appPid = undefined,
  appAlive = false,
}) {
  const { logs, warnings, console: sandboxConsole } = captureConsole();
  const sandbox = cloneCleanupSandbox(
    { registeredDir, keepClone, reportPath: reportPath ?? join(tempRoot, "report.json"), tempRoot, appPid, appAlive },
    sandboxConsole,
  );
  const { removeClonedUserDataDir } = loadSmokeFunctions(
    CLONE_CLEANUP_FUNCTIONS,
    sandbox,
    "clone cleanup (extracted from run-visible-workflow-smoke.mjs)",
  );
  return { result: removeClonedUserDataDir("unit", exitCode), logs, warnings };
}

function createCloneLikeFixture(root, name) {
  const dir = join(root, name);
  mkdirSync(join(dir, "comfyui"), { recursive: true });
  writeFileSync(join(dir, "comfyui", "remote-image-token.txt"), "machine-fact:remote-image-token.txt\n");
  mkdirSync(join(dir, "logs", "sidecars"), { recursive: true });
  writeFileSync(join(dir, "logs", "sidecars", "image-gen-1.log"), "line\n");
  mkdirSync(join(dir, "projects"), { recursive: true });
  return dir;
}

test("1129 源码契约:克隆收尾——路径校验与删除点各只一处(收摊与清扫共用)、KEEP_CLONE 与 App 在用两个不删条件、报告须在克隆之外、留证不看退出码、清扫挂在建本场克隆之前且带三道在用判据", () => {
  assert.ok(
    smokeSource.includes("const CLONED_USER_DATA_DIR_PATTERN = /^mystudio-project-workflow-run-[A-Za-z0-9]{6}$/;"),
    "须有克隆名格式白名单常量(沙箱行为例注入的是同一字面)",
  );
  assert.ok(
    smokeSource.includes('const KEEP_CLONE_MARKER_FILE = ".mystudio-smoke-keep-clone";'),
    "须有保留标记文件名常量(沙箱行为例注入的是同一字面)",
  );
  assert.ok(smokeSource.includes("const STALE_CLONE_MIN_AGE_HOURS = 6;"), "陈旧门槛=6 小时(用户令:只删超过若干小时的)");

  // 路径校验:三道(第③道=真目录且非符号链接),收摊与清扫都经它
  const refusalSource = withoutCommentLines(extractFunctionSource("smokeCloneDirRemovalRefusal"));
  assert.ok(refusalSource.includes("realpathSync(dirname(dir)) !== realpathSync(tmpdir())"), "校验①:须是系统临时目录的直接子目录(按真实路径比,macOS 的 /var 是符号链接)");
  assert.ok(refusalSource.includes("!CLONED_USER_DATA_DIR_PATTERN.test(basename(dir))"), "校验②:目录名须是本脚本的克隆名格式");
  assert.ok(refusalSource.includes("stats.isSymbolicLink()"), "校验③:不能是符号链接");
  assert.ok(refusalSource.includes("!stats.isDirectory()"), "校验③:必须是真目录(同名普通文件不许删)");
  assert.equal(/\bthrow\b/.test(refusalSource), false, "校验失败只返回原因,不抛");

  // 删除点:全文只许一处对克隆目录整体递归删,且它必须先过路径校验
  assert.equal(
    (smokeSource.match(/rmSync\((?:dir|target|candidate|clonedUserDataDirForScrub)\b[^)]*\{ recursive: true/g) || []).length,
    1,
    "全文只许一处对「克隆目录变量」递归删(本跑收摊与启动清扫都经 deleteClonedUserDataDir;换变量名再删一遍同样红)",
  );
  const deletionSource = withoutCommentLines(extractFunctionSource("deleteClonedUserDataDir"));
  // 〔复核员 22:30 轮提示 3〕先 resolve 去尾随斜杠再校验、再删:带尾斜杠时 lstat 跟随末级符号链接,
  // 「非符号链接」那道校验形同虚设,rmSync 会删到链接目标里去(1129 实测 lstat(link + "/") 判成目录)。
  const resolveAt = deletionSource.indexOf("const target = resolve(dir);");
  const refusalAt = deletionSource.indexOf("smokeCloneDirRemovalRefusal(target)");
  const rmAt = deletionSource.indexOf("rmSync(target, { recursive: true, force: true });");
  assert.ok(resolveAt !== -1, "删除前须先 resolve 规范化路径(去尾随斜杠)");
  assert.ok(refusalAt !== -1 && resolveAt < refusalAt, "路径校验须用规范化后的路径,且在 resolve 之后");
  assert.ok(rmAt !== -1 && refusalAt < rmAt, "删除须在路径校验之后,删的是规范化后的 target");
  assert.equal(deletionSource.includes("rmSync(dir"), false, "不得对未规范化的 dir 下删除");
  assert.ok(deletionSource.includes("if (existsSync(target)) {"), "删后须核验目录确实不在了");

  // 〔复核员 22:30 轮提示 2〕清报告旁旧留证目录的 rmSync 须钉住目标:只许删报告旁的留证目录及其 .tmp 暂存件
  const rmTargets = (source) => [...source.matchAll(/rmSync\(([^,]+),/g)].map((match) => match[1].trim());
  const replaceSource = withoutCommentLines(extractFunctionSource("replaceDirWithCopy"));
  assert.ok(replaceSource.includes("const stagingDir = `${targetDir}.tmp`;"), "整替的暂存件名=目标名加 .tmp");
  assert.deepEqual(rmTargets(replaceSource), ["stagingDir", "targetDir"], "整替只许删暂存件与目标本身");
  const evidenceSource = withoutCommentLines(extractFunctionSource("preserveClonedUserDataDirEvidence"));
  assert.ok(evidenceSource.includes("preserved.logsDir = `${visibleRunReportPath}.logs`;"), "logs 留证目标=报告旁的 .logs");
  assert.ok(evidenceSource.includes("replaceDirWithCopy(logsDir, preserved.logsDir);"), "logs 整替只许走 replaceDirWithCopy,目标=报告旁的 .logs");
  assert.ok(evidenceSource.includes("const stagingDir = `${visibleRunReportPath}.media.tmp`;"), "成片留证暂存件=报告旁的 .media.tmp");
  assert.deepEqual(rmTargets(evidenceSource), ["stagingDir", "`${visibleRunReportPath}.media`"], "成片留证只许删暂存件与报告旁的 .media");

  // 收摊策略:KEEP_CLONE 不删、App 在用不删、报告须在克隆之外、删时必留证
  const removeSource = withoutCommentLines(extractFunctionSource("removeClonedUserDataDir"));
  assert.ok(removeSource.includes("if (keepClone) {"), "自删须以非 KEEP_CLONE 为条件(KEEP_CLONE=有意保留,只抹凭据)");
  assert.ok(removeSource.includes("if (clonedUserDataDirInUse(dir)) {"), "本跑自起的 App 还活着时不得删它脚下的克隆");
  assert.ok(removeSource.includes("if (pathIsInside(dir, visibleRunReportPath)) {"), "报告路径落在克隆里时须拒删(删克隆=删报告)");
  assert.ok(removeSource.includes("deleteClonedUserDataDir(dir, reason, { preserve: true })"), "本跑克隆删除前必须留证");
  assert.equal(/\bthrow\b/.test(removeSource), false, "自删失败只警告不抛");

  // 留证:不看退出码(用户令:删前把 logs/ 复制到报告位置;通过跑的日志同样有用)
  const preserveSource = withoutCommentLines(extractFunctionSource("preserveClonedUserDataDirEvidence"));
  assert.equal(preserveSource.includes("exitCode"), false, "留证不得以退出码为条件");
  assert.ok(preserveSource.includes("`${visibleRunReportPath}.logs`"), "logs/ 须拷到 <报告>.logs");
  assert.ok(preserveSource.includes("`${visibleRunReportPath}.media`"), "媒体腿成片须拷到 <报告>.media");
  const mediaRootsSource = withoutCommentLines(extractFunctionSource("clonedMediaEvidenceRoots"));
  assert.ok(mediaRootsSource.includes('"media", "studio-render"'), "成片证据根之一:自动成片的 media/studio-render");
  assert.ok(mediaRootsSource.includes('"remotion", "outputs"'), "成片证据根之二:首镜预览的 remotion/outputs");

  // 启动清扫:挂在建本场克隆之前;三道在用判据;保留标记的不碰
  const src = withoutCommentLines(smokeSource);
  // 收 App 只经共用模块 terminateSpawnedApp(1129 根修:它保证返回时进程已真退;本脚本不再自带一层等待)
  assert.ok(
    src.includes("await terminateSpawnedApp(child, { logPrefix: `[${runMode}-run]` });"),
    "主流程 finally 收 App 须走 terminateSpawnedApp",
  );
  assert.equal(src.includes("waitForProcessExit"), false, "等待真退的保证住在共用模块里,本脚本不得再叠一层");
  const sweepCallAt = src.indexOf('if (runRealProject) sweepStaleClonedUserDataDirs("startup sweep");');
  assert.notEqual(sweepCallAt, -1, "须在启动时清扫陈旧克隆(SIGKILL 拦不到,没有出口钩子)");
  assert.ok(sweepCallAt < src.indexOf(CLONE_CALL_LINE), "清扫须在建本场克隆之前(此刻扫到的都是别跑留下的)");
  const skipSource = withoutCommentLines(extractFunctionSource("staleCloneSkipReason"));
  assert.ok(skipSource.includes("ageMs >= STALE_CLONE_MIN_AGE_MS"), "判据①:超过门槛时长才清");
  assert.ok(skipSource.includes("readSingletonLockPid(dir)"), "判据②:读进程单例锁 SingletonLock 指向的 PID");
  // 1129 实拍:锁在克隆根下(<克隆>/SingletonLock -> 主机名-PID),Chromium/ 下没有锁——只认 Chromium/ 那处=判据恒空
  const lockSource = withoutCommentLines(extractFunctionSource("readSingletonLockPid"));
  assert.ok(lockSource.includes('resolve(cloneDir, "SingletonLock")'), "判据②:须读克隆根下的 SingletonLock(实拍位置)");
  assert.ok(lockSource.includes('resolve(cloneDir, "Chromium", "SingletonLock")'), "判据②:Chromium/ 下的 SingletonLock 也认(保险)");
  assert.ok(skipSource.includes("isPidAlive(lockPid)"), "判据②:PID 还活着不清");
  assert.ok(skipSource.includes("pidsUsingDir(dir)"), "判据③:按路径查进程,查不到才清");
  assert.ok(skipSource.includes("users === null"), "进程表读不出=按在用处理(宁可不清)");
  // 实弹演练(1129)抓出:macOS 的 /var 是 /private/var 的符号链接,命令行里两种写法都查才算查全
  const psSource = withoutCommentLines(extractFunctionSource("findPidsUsingDir"));
  assert.ok(psSource.includes("parsePidsUsingDir(table.stdout, dir)"), "按路径查进程:查目录路径本身");
  assert.ok(psSource.includes("realpathSync(dir)"), "按路径查进程:还须取目录的真实路径");
  assert.ok(psSource.includes("parsePidsUsingDir(table.stdout, realDir)"), "按路径查进程:真实路径写法也查(/var 与 /private/var)");
  const sweepSource = withoutCommentLines(extractFunctionSource("sweepStaleClonedUserDataDirs"));
  assert.ok(sweepSource.includes("candidate === clonedUserDataDirForScrub"), "本场自己的克隆不清");
  assert.ok(sweepSource.includes("KEEP_CLONE_MARKER_FILE))) {"), "带保留标记的克隆走另一支");
  assert.equal(
    sweepSource.includes("scrubClonedRemoteToken("),
    false,
    "清扫不得调抹除:带保留标记的克隆是有人要留着排障的,连凭据都不碰(抹凭据是本跑出口的事)",
  );
  assert.ok(sweepSource.includes("sweep.kept.push(candidate);"), "带保留标记的只登记进 kept,不动");
  assert.ok(sweepSource.includes("deleteClonedUserDataDir(candidate, reason, { preserve: false })"), "清扫不留证(陈旧克隆不是本场证据),且仍经共用删除点");
});

test("1129 行为:自删——非 KEEP_CLONE 整删克隆;KEEP_CLONE 不删并打印去向;未登记(非真项目跑)不动;本跑 App 还活着不删并打印去向", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const dir = createCloneLikeFixture(root, "mystudio-project-workflow-run-AbC123");
    const removed = runRemoveClonedUserDataDir({ registeredDir: dir, tempRoot: root, exitCode: 0 });
    assert.equal(removed.result, true);
    assert.equal(existsSync(dir), false, "克隆目录须被删除");
    assert.deepEqual(removed.warnings, []);
    assert.ok(removed.logs.some((line) => /clone removed at exit/.test(line)), `须打「已删」行;实得:${removed.logs.join(" | ")}`);

    const keptDir = createCloneLikeFixture(root, "mystudio-project-workflow-run-KeEp00");
    const kept = runRemoveClonedUserDataDir({ registeredDir: keptDir, keepClone: true, tempRoot: root });
    assert.equal(kept.result, false);
    assert.equal(existsSync(keptDir), true, "KEEP_CLONE 场不得删");
    assert.equal(kept.logs.length, 1);
    assert.ok(kept.logs[0].includes(keptDir), "KEEP_CLONE 保留时须打印克隆目录路径(排障要用)");
    assert.equal(kept.logs[0].includes("not scrubbed"), false, "App 已退的保留克隆:出口照抹凭据,不该说没抹");
    assert.deepEqual(kept.warnings, []);

    const unregistered = runRemoveClonedUserDataDir({ registeredDir: null, tempRoot: root });
    assert.deepEqual(unregistered, { result: false, logs: [], warnings: [] });

    // App 还活着(可见模式通过后故意留开 / 脚本崩溃后成孤儿):不删它脚下的克隆
    const inUseDir = createCloneLikeFixture(root, "mystudio-project-workflow-run-Live01");
    const inUseReport = join(root, "in-use-report.json");
    const inUse = runRemoveClonedUserDataDir({ registeredDir: inUseDir, tempRoot: root, reportPath: inUseReport, appPid: 4242, appAlive: true });
    assert.equal(inUse.result, false);
    assert.equal(existsSync(inUseDir), true, "App 还活着时不得删它脚下的克隆");
    assert.equal(inUse.logs.length, 1);
    assert.ok(inUse.logs[0].includes(inUseDir), "留给启动清扫的克隆须打印目录路径");
    assert.deepEqual(inUse.warnings, []);
    assert.equal(existsSync(join(inUseDir, "comfyui", "remote-image-token.txt")), true, "留证目录等一概不建:克隆原样");
    assert.equal(existsSync(`${inUseReport}.logs`), false, "没删就不留证");
    assert.equal(existsSync(inUseReport), false, "报告不存在时不凭空造报告");
    // 同一个克隆,App 退出之后就删
    const afterExit = runRemoveClonedUserDataDir({ registeredDir: inUseDir, tempRoot: root, appPid: 4242, appAlive: false });
    assert.equal(afterExit.result, true);
    assert.equal(existsSync(inUseDir), false);

    // KEEP_CLONE + App 留开(可见模式通过后):克隆留、凭据也留(App 在用),日志须点明
    const keptLiveDir = createCloneLikeFixture(root, "mystudio-project-workflow-run-KeLv01");
    const keptLiveReport = join(root, "kept-live-report.json");
    writeFileSync(keptLiveReport, "{}\n");
    const keptLive = runRemoveClonedUserDataDir({ registeredDir: keptLiveDir, keepClone: true, tempRoot: root, reportPath: keptLiveReport, appPid: 4242, appAlive: true });
    assert.equal(keptLive.result, false);
    assert.equal(existsSync(keptLiveDir), true);
    assert.equal(keptLive.logs.length, 1);
    assert.ok(keptLive.logs[0].includes(keptLiveDir) && /credentials were not scrubbed/.test(keptLive.logs[0]), `App 还在用的保留克隆须点明凭据没抹;实得:${keptLive.logs[0]}`);
    assert.deepEqual(keptLive.warnings, []);
    assert.deepEqual(JSON.parse(readFileSync(keptLiveReport, "utf8")).cloneCleanup, {
      removed: false,
      kept: "MYSTUDIO_SMOKE_KEEP_CLONE=1",
      appStillRunning: true,
      dir: keptLiveDir,
      reason: "unit",
    }, "报告里记下:保留、App 仍在用");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:自删的三道路径校验——名字不符 / 不在临时目录直接下层 / 是符号链接或普通文件 → 一律拒删、只警告、目标原样", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const otherName = createCloneLikeFixture(root, "ac403-remote");
    const nested = createCloneLikeFixture(root, join("nested", "mystudio-project-workflow-run-NeSt01"));
    const precious = createCloneLikeFixture(root, "precious");
    const link = join(root, "mystudio-project-workflow-run-SyMlnk");
    symlinkSync(precious, link);
    const plainFile = join(root, "mystudio-project-workflow-run-FiLe01");
    writeFileSync(plainFile, "just a file that happens to carry a clone-like name");
    for (const [label, dir] of [["名字不符", otherName], ["不在临时目录直接下层", nested], ["符号链接", link], ["同名普通文件", plainFile]]) {
      const out = runRemoveClonedUserDataDir({ registeredDir: dir, tempRoot: root });
      assert.equal(out.result, false, label);
      assert.equal(out.warnings.length, 1, label);
      assert.match(out.warnings[0], /clone removal refused/, label);
      assert.deepEqual(out.logs, [], label);
    }
    assert.equal(existsSync(otherName), true);
    assert.equal(existsSync(nested), true);
    assert.equal(existsSync(precious), true, "符号链接指向的目标不得被删");
    assert.equal(lstatSync(link).isSymbolicLink(), true, "符号链接本身也不得被动");
    assert.equal(existsSync(plainFile), true, "恰好叫克隆名字的普通文件不得被动");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为(复核员 22:30 轮提示 3):登记路径带尾随斜杠且末级是指向别处的符号链接 → 拒删,链接目标里的文件原样", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const precious = createCloneLikeFixture(root, "precious");
    const link = join(root, "mystudio-project-workflow-run-SlSh01");
    symlinkSync(precious, link);
    // 前提(1129 实测):带尾随斜杠时 lstat 跟随链接,看到的是目标目录而不是链接——三道校验据此会全放行
    assert.equal(lstatSync(`${link}/`).isSymbolicLink(), false, "前提:带尾斜杠时 lstat 看到的是链接目标");
    const out = runRemoveClonedUserDataDir({ registeredDir: `${link}/`, tempRoot: root });
    assert.equal(out.result, false);
    assert.equal(out.warnings.length, 1);
    assert.match(out.warnings[0], /clone removal refused \(a symbolic link\)/);
    assert.equal(existsSync(join(precious, "comfyui", "remote-image-token.txt")), true, "链接目标里的文件不得被删");
    assert.equal(existsSync(join(precious, "logs", "sidecars", "image-gen-1.log")), true, "链接目标里的日志不得被删");
    assert.equal(lstatSync(link).isSymbolicLink(), true, "链接本身也不得被动");
    assert.deepEqual(out.logs, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:报告路径落在克隆里 → 拒删只警告(删克隆=删报告),克隆原样", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const dir = createCloneLikeFixture(root, "mystudio-project-workflow-run-InsId1");
    const reportPath = join(dir, "report.json");
    writeFileSync(reportPath, "{}");
    const out = runRemoveClonedUserDataDir({ registeredDir: dir, tempRoot: root, reportPath });
    assert.equal(out.result, false);
    assert.equal(out.warnings.length, 1);
    assert.match(out.warnings[0], /the report path is inside the clone/);
    assert.equal(existsSync(dir), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// 媒体腿成片:自动成片落 media/studio-render,首镜预览落 projects/_p/<id>/remotion/outputs;
// remotion/audio 是克隆进来的配音输入,不是成片。
function addMediaEvidence(dir) {
  const finalMp4 = join(dir, "media", "studio-render", "job-1", "chapter-001.mp4");
  mkdirSync(dirname(finalMp4), { recursive: true });
  writeFileSync(finalMp4, "final-mp4-bytes");
  const shotMp4 = join(dir, "projects", "_p", "project-1", "remotion", "outputs", "shots", "chapter-001", "sb-chapter-001-001", "current.mp4");
  mkdirSync(dirname(shotMp4), { recursive: true });
  writeFileSync(shotMp4, "shot-mp4-bytes");
  const voice = join(dir, "projects", "_p", "project-1", "remotion", "audio", "chapter-001", "shots", "sb-1", "voice", "a.wav");
  mkdirSync(dirname(voice), { recursive: true });
  writeFileSync(voice, "voice-bytes");
  return { finalMp4, shotMp4 };
}

test("1129 行为:删前留证——logs/ 成功场失败场都拷到 <报告>.logs(整替旧留证,不留 .tmp);媒体腿成片拷到 <报告>.media;报告记 cloneCleanup 且原字段不动", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const report = join(root, "background-workflow-project-report.json");
    // 上一跑的旧留证:须被整替,不得新旧混放
    mkdirSync(join(`${report}.logs`, "sidecars"), { recursive: true });
    writeFileSync(join(`${report}.logs`, "sidecars", "image-gen-0.log"), "stale-log");
    mkdirSync(join(`${report}.media`, "media", "studio-render"), { recursive: true });
    writeFileSync(join(`${report}.media`, "media", "studio-render", "old.mp4"), "stale-mp4");

    for (const [label, name, exitCode] of [["成功场", "mystudio-project-workflow-run-PaSS01", 0], ["失败场", "mystudio-project-workflow-run-FaIL01", 1]]) {
      const dir = createCloneLikeFixture(root, name);
      const { finalMp4, shotMp4 } = addMediaEvidence(dir);
      writeFileSync(report, `${JSON.stringify({ ok: exitCode === 0, chapterAutoVideo: { finalPath: finalMp4 } }, null, 2)}\n`);
      const out = runRemoveClonedUserDataDir({ registeredDir: dir, tempRoot: root, exitCode, reportPath: report });
      assert.equal(out.result, true, label);
      assert.equal(existsSync(dir), false, `${label}:留证之后克隆照删`);
      assert.deepEqual(out.warnings, [], label);
      assert.ok(out.logs.some((line) => /clone evidence preserved/.test(line)), `${label}:须打留证去向行`);
      // logs/:新日志在、旧日志走、.tmp 不留
      assert.equal(readFileSync(join(`${report}.logs`, "sidecars", "image-gen-1.log"), "utf8"), "line\n", `${label}:logs/ 须留在报告旁`);
      assert.equal(existsSync(join(`${report}.logs`, "sidecars", "image-gen-0.log")), false, `${label}:旧留证须被整替`);
      // 成片:两个根都拷到 <报告>.media,目录结构照克隆内相对路径;配音输入不拷;旧成片走
      assert.equal(readFileSync(join(`${report}.media`, "media", "studio-render", "job-1", "chapter-001.mp4"), "utf8"), "final-mp4-bytes", `${label}:自动成片须留在报告旁`);
      assert.equal(
        readFileSync(join(`${report}.media`, "projects", "_p", "project-1", "remotion", "outputs", "shots", "chapter-001", "sb-chapter-001-001", "current.mp4"), "utf8"),
        "shot-mp4-bytes",
        `${label}:首镜预览成片须留在报告旁`,
      );
      assert.equal(existsSync(join(`${report}.media`, "projects", "_p", "project-1", "remotion", "audio")), false, `${label}:配音输入不是成片证据,不拷`);
      assert.equal(existsSync(join(`${report}.media`, "media", "studio-render", "old.mp4")), false, `${label}:旧成片须被整替`);
      assert.equal(existsSync(`${report}.logs.tmp`), false, `${label}:不留 .tmp`);
      assert.equal(existsSync(`${report}.media.tmp`), false, `${label}:不留 .tmp`);
      assert.equal(existsSync(`${report}.tmp`), false, `${label}:报告的换名暂存件不留`);
      // 报告:原字段不动,追加 cloneCleanup
      const reportJson = JSON.parse(readFileSync(report, "utf8"));
      assert.equal(reportJson.ok, exitCode === 0, `${label}:报告原字段不动`);
      assert.equal(reportJson.chapterAutoVideo.finalPath, finalMp4, `${label}:报告原字段不动`);
      assert.deepEqual(
        reportJson.cloneCleanup,
        {
          removed: true,
          exitCode,
          reason: "unit",
          dir,
          logsDir: `${report}.logs`,
          mediaDir: `${report}.media`,
          mediaRoots: ["media/studio-render", "projects/_p/project-1/remotion/outputs"],
        },
        `${label}:报告须记克隆去向与留证位置`,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:普通真项目跑没有成片根 → 只留 logs、不建 <报告>.media;没有 logs/ 就什么都不建;报告不存在时不报错", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const report = join(root, "visible-workflow-project-report.json");
    const plain = createCloneLikeFixture(root, "mystudio-project-workflow-run-PlAi01");
    const out = runRemoveClonedUserDataDir({ registeredDir: plain, tempRoot: root, reportPath: report });
    assert.equal(out.result, true);
    assert.equal(existsSync(join(`${report}.logs`, "sidecars", "image-gen-1.log")), true);
    assert.equal(existsSync(`${report}.media`), false, "普通跑没有成片,不建 media 留证目录");
    assert.deepEqual(out.warnings, [], "报告文件不存在时只跳过记账,不警告");

    const noLogs = createCloneLikeFixture(root, "mystudio-project-workflow-run-NoLg01");
    rmSync(join(noLogs, "logs"), { recursive: true, force: true });
    const outNoLogs = runRemoveClonedUserDataDir({ registeredDir: noLogs, tempRoot: root, reportPath: join(root, "other-report.json") });
    assert.equal(outNoLogs.result, true);
    assert.equal(existsSync(join(root, "other-report.json.logs")), false, "没有 logs/ 不建留证目录");
    assert.deepEqual(outNoLogs.warnings, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:留证拷贝失败 → 不删克隆、只警告(证据优先,克隆留给启动清扫)", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const dir = createCloneLikeFixture(root, "mystudio-project-workflow-run-CpEr01");
    const { logs, warnings, console: sandboxConsole } = captureConsole();
    const sandbox = cloneCleanupSandbox(
      { registeredDir: dir, keepClone: false, reportPath: join(root, "report.json"), tempRoot: root },
      sandboxConsole,
    );
    sandbox.cpSync = () => {
      throw new Error("ENOSPC: unit-injected");
    };
    const { removeClonedUserDataDir } = loadSmokeFunctions(
      CLONE_CLEANUP_FUNCTIONS,
      sandbox,
      "clone cleanup (extracted from run-visible-workflow-smoke.mjs)",
    );
    assert.equal(removeClonedUserDataDir("unit", 1), false);
    assert.equal(existsSync(dir), true, "留证失败不得删克隆");
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /clone removal failed \(unit\): (Error: )?ENOSPC: unit-injected/);
    assert.deepEqual(logs, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ── 1129 用户令:启动清扫陈旧克隆。SIGKILL 一类没有出口钩子,克隆会永留;每跑建本场
// 克隆之前扫一遍临时目录。只清「超过 6 小时没动 + SingletonLock PID 已死 + 按路径查无
// 进程在用」的;带保留标记的不碰。
const SWEEP_FUNCTIONS = [
  ...CLONE_CLEANUP_FUNCTIONS,
  "readSingletonLockPid",
  "parsePidsUsingDir",
  "staleCloneSkipReason",
  "sweepStaleClonedUserDataDirs",
  "scrubClonedRemoteToken",
];

function runSweep({ tempRoot, ownClone = null, alivePids = [], pidsUsingDir = () => [] }) {
  const { logs, warnings, console: sandboxConsole } = captureConsole();
  const sandbox = {
    ...cloneCleanupSandbox({ registeredDir: ownClone, keepClone: false, reportPath: join(tempRoot, "report.json"), tempRoot }, sandboxConsole),
    readlinkSync,
    statSync,
  };
  const isPidAlive = (pid) => alivePids.includes(pid);
  const { sweepStaleClonedUserDataDirs } = loadSmokeFunctions(
    SWEEP_FUNCTIONS,
    sandbox,
    "stale clone sweep (extracted from run-visible-workflow-smoke.mjs)",
  );
  const sweep = sweepStaleClonedUserDataDirs("unit", { now: Date.now(), isPidAlive, pidsUsingDir });
  return { sweep: JSON.parse(JSON.stringify(sweep)), logs, warnings };
}

function markOld(dir, hours = 7) {
  const stamp = new Date(Date.now() - hours * 3_600_000);
  utimesSync(dir, stamp, stamp);
}

test("1129 行为:启动清扫——只清「够老 + 锁 PID 已死 + 无进程在用」的;够新 / 锁 PID 活着 / 按路径有进程 / 本场克隆 / 符号链接 一律不动;带保留标记的不碰", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-sweep-contract-"));
  try {
    const make = (name) => createCloneLikeFixture(root, name);
    // ① 够老、无锁、无进程 → 清
    const stale = make("mystudio-project-workflow-run-Old001");
    markOld(stale);
    // ② 够老、留着死锁(App 被 SIGKILL 后留下的) → 清。实拍布局:锁在克隆根下
    const deadLock = make("mystudio-project-workflow-run-Ded001");
    symlinkSync("zhengbingjindeMac-Studio.local-777", join(deadLock, "SingletonLock"));
    markOld(deadLock);
    // ③ 够新(刚建/在跑) → 不动
    const recent = make("mystudio-project-workflow-run-New001");
    // ④ 够老但锁 PID 活着(并发在跑的 App) → 不动(实拍布局:锁在克隆根下)
    const liveLock = make("mystudio-project-workflow-run-Liv001");
    symlinkSync("zhengbingjindeMac-Studio.local-4242", join(liveLock, "SingletonLock"));
    markOld(liveLock);
    // ④' 同上,但锁在 Chromium/ 下(保险起见也认这一处) → 不动
    const liveLockNested = make("mystudio-project-workflow-run-Bak001");
    mkdirSync(join(liveLockNested, "Chromium"));
    symlinkSync("MacBook-Pro-4343", join(liveLockNested, "Chromium", "SingletonLock"));
    markOld(liveLockNested);
    // ⑤ 够老、无锁,但按路径查到进程在用 → 不动
    const inUse = make("mystudio-project-workflow-run-Use001");
    markOld(inUse);
    // ⑥ 够老、带保留标记 → 不碰(连凭据都不抹)
    const kept = make("mystudio-project-workflow-run-KePt01");
    writeFileSync(join(kept, ".mystudio-smoke-keep-clone"), "MYSTUDIO_SMOKE_KEEP_CLONE=1\n");
    mkdirSync(join(kept, "Chromium", "Cache"), { recursive: true });
    markOld(kept);
    // ⑦ 本场自己的克隆(已登记)→ 不动
    const own = make("mystudio-project-workflow-run-Own001");
    markOld(own);
    // ⑧ 符号链接 → 不动,指向的目标也不动
    const precious = make("precious");
    const link = join(root, "mystudio-project-workflow-run-SyMlnk");
    symlinkSync(precious, link);
    // 不是本脚本克隆名的目录:根本不扫
    const foreign = make("ac403-remote");
    markOld(foreign);

    const out = runSweep({
      tempRoot: root,
      ownClone: own,
      alivePids: [4242, 4343],
      pidsUsingDir: (dir) => (dir === inUse ? [555, 556] : []),
    });
    assert.deepEqual(out.warnings, []);
    assert.equal(out.sweep.scanned, 9, "名字合格的才计数(名字不符的不扫)");
    assert.deepEqual(out.sweep.removed.map((dir) => basename(dir)).sort(), ["mystudio-project-workflow-run-Ded001", "mystudio-project-workflow-run-Old001"]);
    assert.deepEqual(out.sweep.kept.map((dir) => basename(dir)), ["mystudio-project-workflow-run-KePt01"]);

    assert.equal(existsSync(stale), false, "够老且无人在用 → 清");
    assert.equal(existsSync(deadLock), false, "死锁(锁 PID 已不存在)不挡清扫");
    assert.equal(existsSync(recent), true, "够新的不动(建到一半的并发克隆靠这条保护)");
    assert.equal(existsSync(liveLock), true, "锁 PID 还活着的不动(并发在跑;锁在克隆根下=实拍布局)");
    assert.equal(existsSync(liveLockNested), true, "锁在 Chromium/ 下、PID 还活着的不动");
    assert.equal(existsSync(inUse), true, "按路径查到进程在用的不动");
    assert.equal(existsSync(own), true, "本场自己的克隆不动");
    assert.equal(lstatSync(link).isSymbolicLink(), true, "符号链接不动");
    assert.equal(existsSync(precious), true, "符号链接指向的目标不动");
    assert.equal(existsSync(foreign), true, "不是本脚本克隆名的不动");

    // 跳过原因逐条带出(日志里能看到每个为什么没清)
    const skipReasons = Object.fromEntries(out.sweep.skipped.map((item) => [basename(item.dir), item.reason]));
    assert.match(skipReasons["mystudio-project-workflow-run-New001"], /^recent \(\d+ min old\)$/);
    assert.match(skipReasons["mystudio-project-workflow-run-Liv001"], /SingletonLock pid 4242 is alive/);
    assert.match(skipReasons["mystudio-project-workflow-run-Bak001"], /SingletonLock pid 4343 is alive/);
    assert.match(skipReasons["mystudio-project-workflow-run-Use001"], /pids 555,556/);
    assert.equal(skipReasons["mystudio-project-workflow-run-Own001"], "this run's own clone");
    assert.match(skipReasons["mystudio-project-workflow-run-SyMlnk"], /refused \(a symbolic link\)/);

      assert.equal(existsSync(join(kept, "comfyui", "remote-image-token.txt")), true, "带保留标记的克隆连凭据都不碰(有人要留着排障)");
    assert.equal(existsSync(join(kept, "Chromium")), true, "带保留标记的克隆 Chromium/ 不碰");
    assert.equal(existsSync(join(kept, "logs", "sidecars", "image-gen-1.log")), true, "带保留标记的克隆其余照留");

    // 清扫不留证
    assert.equal(existsSync(join(root, "report.json.logs")), false);
    assert.equal(existsSync(join(root, "report.json.media")), false);
    assert.equal(out.logs.filter((line) => /stale clone sweep \(unit\): scanned=9 removed=2 kept=1 skipped=6/.test(line)).length, 1, `须打一行清扫汇总;实得:${out.logs.join(" | ")}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:启动清扫——进程表读不出 → 按在用处理不清;临时目录里没有克隆 → 零动作", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-sweep-contract-"));
  try {
    const empty = runSweep({ tempRoot: root });
    assert.deepEqual(empty.sweep, { scanned: 0, removed: [], kept: [], skipped: [] });
    // 没有克隆也打一行汇总:日志里看得见「清扫确实跑过了」
    assert.deepEqual(empty.logs, ["[test-run] stale clone sweep (unit): scanned=0 removed=0 kept=0 skipped=0"]);

    const dir = createCloneLikeFixture(root, "mystudio-project-workflow-run-Unk001");
    markOld(dir);
    const blind = runSweep({ tempRoot: root, pidsUsingDir: () => null });
    assert.equal(existsSync(dir), true, "进程表读不出=无法证明无人在用,不清");
    assert.deepEqual(blind.sweep.removed, []);
    assert.match(blind.sweep.skipped[0].reason, /process table unreadable/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:SingletonLock 的 PID 解析与进程表解析(真 fs / 纯函数原文)", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-sweep-contract-"));
  try {
    const { readSingletonLockPid, parsePidsUsingDir } = loadSmokeFunctions(
      ["readSingletonLockPid", "parsePidsUsingDir"],
      { readlinkSync, resolve },
      "singleton lock helpers (extracted from run-visible-workflow-smoke.mjs)",
    );
    mkdirSync(join(root, "a"));
    symlinkSync("zhengbingjindeMac-Studio.local-12345", join(root, "a", "SingletonLock"));
    assert.equal(readSingletonLockPid(join(root, "a")), 12345, "实拍布局:克隆根下的「主机名-PID」符号链接取尾号");
    mkdirSync(join(root, "a", "Chromium"));
    symlinkSync("MacBook-Pro-999", join(root, "a", "Chromium", "SingletonLock"));
    assert.equal(readSingletonLockPid(join(root, "a")), 12345, "两处都有锁:以克隆根下的为准");
    mkdirSync(join(root, "d", "Chromium"), { recursive: true });
    symlinkSync("MacBook-Pro-999", join(root, "d", "Chromium", "SingletonLock"));
    assert.equal(readSingletonLockPid(join(root, "d")), 999, "只有 Chromium/ 下有锁:也认");
    assert.equal(readSingletonLockPid(join(root, "missing")), null, "无锁=null");
    mkdirSync(join(root, "b", "Chromium"), { recursive: true });
    writeFileSync(join(root, "b", "Chromium", "SingletonLock"), "not-a-symlink");
    assert.equal(readSingletonLockPid(join(root, "b")), null, "不是符号链接=null");
    mkdirSync(join(root, "c", "Chromium"), { recursive: true });
    symlinkSync("no-trailing-digits", join(root, "c", "Chromium", "SingletonLock"));
    assert.equal(readSingletonLockPid(join(root, "c")), null, "格式不符=null");

    const table = [
      "  100 /bin/launchd",
      "  4242 /Volumes/App/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9401 --user-data-dir=/T/mystudio-project-workflow-run-Liv001",
      "  4243 /T/mystudio-project-workflow-run-Liv001/python/bin/python -m image_gen.main",
      "  4244 /T/mystudio-project-workflow-run-Liv000/python/bin/python -m image_gen.main",
      "  4300 tail -f /T/mystudio-project-workflow-run-Liv001/logs/x.log",
      "garbage line",
      "",
    ].join("\n");
    assert.deepEqual(Array.from(parsePidsUsingDir(table, "/T/mystudio-project-workflow-run-Liv001")), [4242, 4243, 4300], "App、它的 sidecar、碰巧在读它日志的进程都算在用");
    assert.deepEqual(Array.from(parsePidsUsingDir(table, "/T/mystudio-project-workflow-run-Liv000")), [4244], "目录名前缀相同不算(按完整目录路径比)");
    assert.deepEqual(Array.from(parsePidsUsingDir(null, "/T/x")), []);
    assert.deepEqual(Array.from(parsePidsUsingDir(table, "/T/none")), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1203 源码契约:App 的 stdout/stderr 落到 <用户数据目录>/logs/app-stdio.log——描述符交子进程、spawn 后父进程关副本、报告记路径(渲染进程 OOM 原文只在 stderr,此前整串 ignore 全丢)", () => {
  const source = withoutCommentLines(smokeSource);
  const spawnAt = source.indexOf("const child = spawn(");
  assert.notEqual(spawnAt, -1, `${SMOKE_SCRIPT} 缺 App spawn`);
  const spawnBlock = source.slice(spawnAt, source.indexOf("spawnedSmokeApp = child;", spawnAt));
  // 只钉可观察的边界(路径、顺序、谁交给谁),变量改名不该让契约变红
  const pathDecl = source.match(
    /(?:const|let)\s+([\w$]+)\s*=\s*resolve\(\s*userDataDir\s*,\s*"logs"\s*,\s*"app-stdio\.log"\s*\)\s*;/,
  );
  assert.ok(
    pathDecl,
    "日志路径=<用户数据目录>/logs/app-stdio.log(真项目非 KEEP 场随克隆 logs/ 留证到 <报告>.logs/)",
  );
  assert.ok(
    new RegExp(`mkdirSync\\(dirname\\(${pathDecl[1]}\\),\\s*\\{\\s*recursive:\\s*true\\s*\\}\\)\\s*;`).test(source),
    "logs/ 不存在时先建目录",
  );
  const openDecl = source.match(/(?:const|let)\s+([\w$]+)\s*=\s*openSync\(\s*([\w$]+)\s*,\s*"a"\s*\)\s*;/);
  assert.ok(openDecl && openDecl[2] === pathDecl[1], "以追加方式打开的就是那份日志");
  const closeAt = source.indexOf(`closeSync(${openDecl[1]});`);
  assert.notEqual(closeAt, -1, "spawn 后父进程关自己的描述符副本");
  // 顺序 open → spawn → closeSync:先关再 spawn=子进程拿到的是已关闭的描述符
  assert.ok(openDecl.index < spawnAt && spawnAt < closeAt, "顺序须为 open → spawn → closeSync");
  assert.ok(
    new RegExp(`stdio:\\s*\\[\\s*"ignore"\\s*,\\s*${openDecl[1]}\\s*,\\s*${openDecl[1]}\\s*\\]`).test(spawnBlock),
    'stdin 仍 ignore,stdout/stderr 同指一个日志文件描述符;改回整串 "ignore" 即丢崩溃原文',
  );
  // 每份报告都带得上日志路径:摊开的那份基础报告里有,或自己列。抛错路径的报告不带
  // 基础报告——跑挂时正是最需要这份日志的场合
  const reportCalls = [...source.matchAll(/writeVisibleRunReport\(\{/g)];
  assert.ok(reportCalls.length >= 2, "至少有成/败两处报告调用");
  for (const [index, call] of reportCalls.entries()) {
    const head = source.slice(call.index, call.index + 400);
    const spread = head.match(/\.\.\.([\w$]+)/);
    const spreadCarriesPath = spread !== null
      && new RegExp(`const\\s+${spread[1]}\\s*=\\s*\\{[\\s\\S]{0,400}?\\n\\s+appStdioLog\\s*,?\\s*\\n`).test(source);
    assert.ok(
      spreadCarriesPath || /\n\s+appStdioLog\s*,?\s*\n/.test(head),
      `第 ${index + 1} 处报告须带 appStdioLog 路径`,
    );
  }
});

// 行为例:同一机制真跑一遍——描述符交给子进程、父进程立刻关自己的副本后,子进程的
// stdout 与 stderr 仍都落进那个文件(不读管道、父进程不在场也照写)。
test("1203 行为例:stdio [ignore, fd, fd] + 父进程关副本 → 子进程 stdout/stderr 都落到日志文件", async () => {
  const { spawn } = await import("node:child_process");
  const { openSync, closeSync, readFileSync } = await import("node:fs");
  const root = mkdtempSync(join(tmpdir(), "smoke-stdio-contract-"));
  try {
    const logPath = join(root, "logs", "app-stdio.log");
    mkdirSync(dirname(logPath), { recursive: true });
    const fd = openSync(logPath, "a");
    const child = spawn(process.execPath, ["-e", "console.log('to-stdout'); console.error('to-stderr');"], {
      stdio: ["ignore", fd, fd],
    });
    closeSync(fd);
    const exitCode = await new Promise((resolveExit, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolveExit(code));
    });
    assert.equal(exitCode, 0, "子进程正常退出");
    const log = readFileSync(logPath, "utf8");
    assert.ok(log.includes("to-stdout"), "stdout 落进文件");
    assert.ok(log.includes("to-stderr"), "stderr 落进文件");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// 行为例(续):与可见模式冒烟同一种收场——父进程把描述符交出去之后自己先退(不等孙进程),
// 孙进程晚些时候的 stdout/stderr 照常落进那个文件;孙进程的输出通道是从它父进程继承来的。
test("1203 行为例:父进程交出描述符后先退,孙进程晚些时候的 stdout/stderr 仍落到日志文件", async () => {
  const { spawn } = await import("node:child_process");
  const { openSync, closeSync, readFileSync } = await import("node:fs");
  const root = mkdtempSync(join(tmpdir(), "smoke-stdio-contract-"));
  try {
    const logPath = join(root, "logs", "app-stdio.log");
    mkdirSync(dirname(logPath), { recursive: true });
    const fd = openSync(logPath, "a");
    const parentScript = [
      "const { spawn } = require('node:child_process');",
      "const grandchild = spawn(process.execPath, ['-e', \"setTimeout(() => { console.log('late-stdout'); console.error('late-stderr'); }, 300);\"], { stdio: ['ignore', 1, 2] });",
      "grandchild.unref();",
      "process.exit(0);",
    ].join("\n");
    const parent = spawn(process.execPath, ["-e", parentScript], { stdio: ["ignore", fd, fd] });
    closeSync(fd);
    const exitCode = await new Promise((resolveExit, reject) => {
      parent.once("error", reject);
      parent.once("exit", (code) => resolveExit(code));
    });
    assert.equal(exitCode, 0, "父进程先退且正常退出");
    // 父进程已经不在:孙进程 300ms 后才写,轮询等它落盘
    let log = "";
    for (let attempt = 0; attempt < 40 && !(log.includes("late-stdout") && log.includes("late-stderr")); attempt += 1) {
      await new Promise((wait) => setTimeout(wait, 100));
      log = readFileSync(logPath, "utf8");
    }
    assert.ok(log.includes("late-stdout"), "父进程退了,孙进程 stdout 照样落进文件");
    assert.ok(log.includes("late-stderr"), "父进程退了,孙进程 stderr 照样落进文件");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ── 1213 存盘提速任务(规范门命令二红因):门二克隆与真项目同形——store 布局 v1。
// 定谳链(.trellis/tasks/12-12-workflow-window-save-speed-gate-two/research/gate-two-cause-investigation-1213.md 1.2):
// 克隆原先按平铺造(各域 json 在项目根、分片库在项目根的 studio-workflow/、不写布局标记)。应用走到资产页
// 第一次显示图片时做了一次布局迁移(白名单各段改名搬进新建的 store/ 再写标记),保存入口看到 store/ 夹换了人
// 就判冲突并关掉整条保存链,规范门命令二恒红在第五、六笔保存。真项目自 08-18 起就带着 store/ 夹与布局标记,
// 触发不到。修法落点只在冒烟驱动:克隆按真项目的样子造。
const PRODUCT_STORE_LAYOUT = join(SMOKE_DIR, "..", "..", "frontend", "electron", "storage", "project-store-layout.ts");

test("1213 行为:克隆的 store 夹随建即带布局标记(版本 1、ISO 时刻、两格缩进加末尾换行,与产品写的同形)", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-smoke-clone-layout-"));
  try {
    const projectDir = join(root, "projects", "_p", "project-1");
    mkdirSync(projectDir, { recursive: true });
    const { prepareClonedStoreLayout } = loadSmokeFunctions(
      ["prepareClonedStoreLayout"],
      { CLONED_STORE_LAYOUT_MARKER_FILE: "_store-layout-v1.json", resolve, mkdirSync, writeFileSync },
      "prepareClonedStoreLayout (extracted from run-visible-workflow-smoke.mjs)",
    );
    const storeDir = prepareClonedStoreLayout(projectDir);
    assert.equal(storeDir, join(projectDir, "store"), "返回的须是克隆项目下的 store 夹");
    assert.deepEqual(readdirSync(projectDir), ["store"], "项目根下只多出 store 夹,不落别的");
    const markerPath = join(storeDir, "_store-layout-v1.json");
    assert.ok(existsSync(markerPath), "布局标记须随 store 夹一起落");
    const raw = readFileSync(markerPath, "utf8");
    const parsed = JSON.parse(raw);
    // 字节形状与产品侧 prettyJson 相同:两格缩进加末尾换行
    assert.equal(`${JSON.stringify(parsed, null, 2)}\n`, raw);
    assert.deepEqual(Object.keys(parsed).sort(), ["migratedAt", "version"]);
    assert.equal(parsed.version, 1);
    assert.ok(typeof parsed.migratedAt === "string" && !Number.isNaN(Date.parse(parsed.migratedAt)), "migratedAt 须是 ISO 时刻");
    // 再调一次幂等:夹已在、标记仍在
    assert.equal(prepareClonedStoreLayout(projectDir), storeDir);
    assert.equal(readFileSync(markerPath, "utf8").length > 0, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1213 源码契约:克隆函数按 store 布局 v1 造——先建 store 夹写标记,各域 json、分片库、缩略图修复、资源文档、旧单文件写回都落在 store/ 下,项目根不再有平铺的域 json", () => {
  const cloneFunctionSource = withoutCommentLines(extractFunctionSource("cloneRealProjectUserData"));
  const layoutAt = cloneFunctionSource.indexOf("prepareClonedStoreLayout(clonedProjectDir)");
  assert.notEqual(layoutAt, -1, "cloneRealProjectUserData 须调用 prepareClonedStoreLayout 建 store 夹与布局标记");
  const copyLoopAt = cloneFunctionSource.indexOf("copyIfExists(\n      storeFileSource(storeName),\n      storeFileTarget(storeName),\n    )");
  assert.notEqual(copyLoopAt, -1, "各域 json 须拷到 store/ 下(storeFileTarget)");
  const shardDirAt = cloneFunctionSource.indexOf("copyStudioWorkflowStoreDir(projectDir, clonedProjectDir)");
  assert.notEqual(shardDirAt, -1, "分片库照旧整夹拷");
  // 次序:store 夹与标记先于一切落盘——分片库落在 store/studio-workflow/,应用启动时布局已是终局
  assert.ok(layoutAt < copyLoopAt && copyLoopAt < shardDirAt, "须先建 store 夹写标记,再拷各域 json,再拷分片库");
  assert.equal(
    cloneFunctionSource.includes("resolve(clonedProjectDir, `${storeName}.json`)"),
    false,
    "各域 json 不得再平铺到克隆项目根",
  );
  assert.ok(
    cloneFunctionSource.includes("const storeFileTarget = (name) => resolve(clonedStoreDir, `${name}.json`);"),
    "store/ 下的目标路径须从 prepareClonedStoreLayout 返回的夹推",
  );
  assert.ok(
    cloneFunctionSource.includes('characterStorePath: storeFileTarget("characters")'),
    "修人物缩略图读写的 characters.json 须取 store/ 下那一份",
  );
  assert.ok(
    cloneFunctionSource.includes("const storePath = storeFileTarget(storeName);"),
    "收集资源文档须读 store/ 下的各域 json",
  );
  assert.ok(
    cloneFunctionSource.includes('writeFileSync(storeFileTarget("studio-workflow-store"), nextRaw, "utf8")'),
    "旧单文件源项目的写回也须落在 store/ 下",
  );
  assert.equal(
    cloneFunctionSource.includes('resolve(clonedProjectDir, "studio-workflow-store.json")'),
    false,
    "不得再留指向项目根下旧单文件的路径",
  );
  // 被引用的项目文件:白名单段的引用落进克隆的 store/ 夹(应用不再迁移,平铺写就找不到)
  assert.ok(
    cloneFunctionSource.includes("targetStoreRoot: clonedStoreDir,"),
    "copyReferencedWorkflowAssets 须把白名单段的引用写进克隆的 store/ 夹",
  );
});

test("1213 源码契约:布局标记文件名与克隆搬的九个域名,逐字对上产品侧 project-store-layout.ts", () => {
  const productSource = readFileSync(PRODUCT_STORE_LAYOUT, "utf8");
  const marker = /export const LAYOUT_MARKER_FILE = "([^"]+)";/.exec(productSource);
  assert.ok(marker, "产品侧须有 LAYOUT_MARKER_FILE 常量");
  assert.ok(
    smokeSource.includes(`const CLONED_STORE_LAYOUT_MARKER_FILE = "${marker[1]}";`),
    "冒烟克隆写的布局标记文件名须与产品侧常量逐字同(改名即红,克隆契约须随改)",
  );
  const whitelist = /export const MOVABLE_STORE_SEGMENTS: readonly string\[\] = \[([\s\S]*?)\];/.exec(productSource);
  assert.ok(whitelist, "产品侧须有 MOVABLE_STORE_SEGMENTS 白名单");
  const movable = new Set([...whitelist[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]));
  const cloneFunctionSource = withoutCommentLines(extractFunctionSource("cloneRealProjectUserData"));
  const copied = /for \(const storeName of \[([\s\S]*?)\]\) \{\s*copyIfExists\(/.exec(cloneFunctionSource);
  assert.ok(copied, "克隆函数须有逐个拷域 json 的循环");
  const names = [...copied[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(names.length >= 9, `克隆搬的域 json 应有九个,实得 ${names.length}`);
  for (const name of names) assert.ok(movable.has(name), `克隆搬进 store/ 的域 ${name} 须在产品侧布局白名单里(否则应用到根下找,找不到)`);
});

// ── 1215 AC5 C: MYSTUDIO_SMOKE_CLONE_LAYOUT=flat 造「合法的 legacy 平铺布局」克隆
// (无 store/、无布局标记;白名单域与分片库都在项目根),供装机版验证「平铺 → store 自动迁移,
// 保存无横幅」。默认(store 布局 v1)的行为由上面 1213 的用例继续钉住,一字不变。
test("1215 AC5 C 行为:flat 模式不建 store/、不写布局标记,克隆根即 store 根——分片库与白名单域按平铺落根", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-smoke-clone-flat-"));
  try {
    const { prepareClonedStoreLayout } = loadSmokeFunctions(
      ["prepareClonedStoreLayout"],
      { CLONED_STORE_LAYOUT_MARKER_FILE: "_store-layout-v1.json", resolve, mkdirSync, writeFileSync },
      "prepareClonedStoreLayout (flat branch, extracted from run-visible-workflow-smoke.mjs)",
    );
    const sourceProject = join(root, "source", "_p", "project-1");
    const clonedProject = join(root, "clone", "_p", "project-1");
    mkdirSync(join(sourceProject, "store", "studio-workflow", "chapters"), { recursive: true });
    mkdirSync(clonedProject, { recursive: true });
    writeFileSync(join(sourceProject, "store", "media.json"), JSON.stringify({ state: { media: [] }, version: 1 }));
    writeFileSync(join(sourceProject, "store", "studio-workflow", "manifest.json"),
      JSON.stringify({ layout: "studio-workflow-shards-v1", version: 1, shards: ["chapters/a.json"], chapterIndex: [], activeChapterId: null }));
    writeFileSync(join(sourceProject, "store", "studio-workflow", "chapters", "a.json"), JSON.stringify({ state: {}, version: 1 }));

    // flat 分支:返回项目根,项目下只有调用方后续放的东西,没有 store/、没有标记
    const flatBase = prepareClonedStoreLayout(clonedProject, "flat");
    assert.equal(flatBase, clonedProject, "flat 模式须返回项目根(store 根=项目根)");
    assert.equal(prepareClonedStoreLayout(clonedProject, "flat"), clonedProject, "flat 分支幂等");
    assert.equal(existsSync(join(clonedProject, "store")), false, "flat 克隆不得建 store/ 夹");
    assert.equal(existsSync(join(clonedProject, "_store-layout-v1.json")), false, "flat 克隆不得写布局标记");

    // 默认参数必须真的读顶层开关:沙箱里给出 cloneLayoutMode="flat",只传一个参也必须平铺。
    // (把默认值改成 layoutMode = "store" 时这条会红——env 会静默失效。)
    const { prepareClonedStoreLayout: withSwitch } = loadSmokeFunctions(
      ["prepareClonedStoreLayout"],
      { CLONED_STORE_LAYOUT_MARKER_FILE: "_store-layout-v1.json", resolve, mkdirSync, writeFileSync, cloneLayoutMode: "flat" },
      "prepareClonedStoreLayout (default parameter reads cloneLayoutMode)",
    );
    const switchedProject = join(root, "clone-switched", "_p", "project-1");
    mkdirSync(switchedProject, { recursive: true });
    assert.equal(withSwitch(switchedProject), switchedProject, "默认参数须按 cloneLayoutMode=flat 走平铺(单参调用)");
    assert.equal(existsSync(join(switchedProject, "store")), false, "经默认参数走 flat 时同样不得建 store/ 夹");
    assert.equal(existsSync(join(switchedProject, "_store-layout-v1.json")), false, "经默认参数走 flat 时同样不得写标记");

    // 克隆搬法:白名单域按 storeFileTarget(flatBase)、分片库按 copyStudioWorkflowStoreDir(无人为建 store)落根
    copyFileSync(join(sourceProject, "store", "media.json"), resolve(flatBase, "media.json"));
    assert.equal(copyStudioWorkflowStoreDir(sourceProject, clonedProject), true);
    assert.equal(existsSync(join(clonedProject, "store")), false, "搬完仍是平铺,不得冒出 store/ 夹");
    assert.equal(existsSync(join(clonedProject, "_store-layout-v1.json")), false, "搬完仍不得有布局标记");
    assert.equal(existsSync(join(clonedProject, "media.json")), true, "白名单域 json 须落在项目根(平铺)");
    assert.equal(existsSync(join(clonedProject, "studio-workflow", "manifest.json")), true, "分片库须落在项目根 studio-workflow/(平铺)");
    assert.deepEqual(readdirSync(clonedProject).sort(), ["media.json", "studio-workflow"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1215 AC5 C 源码契约:flat 模式由 MYSTUDIO_SMOKE_CLONE_LAYOUT 开关驱动,克隆仍从同一个 clonedStoreDir 推所有落点(默认不变)", () => {
  assert.ok(
    smokeSource.includes('const cloneLayoutMode = process.env.MYSTUDIO_SMOKE_CLONE_LAYOUT === "flat" ? "flat" : "store";'),
    "克隆布局开关须只认 flat,其余一律 store(默认行为不变)",
  );
  const prepareSource = withoutCommentLines(extractFunctionSource("prepareClonedStoreLayout"));
  assert.ok(
    prepareSource.includes('if (layoutMode === "flat") return clonedProjectDir;'),
    "flat 分支须在一切建夹/写标记之前直接返回项目根",
  );
  // 默认参数必须读顶层开关,否则 MYSTUDIO_SMOKE_CLONE_LAYOUT=flat 对真克隆静默无效。
  assert.ok(
    prepareSource.includes('layoutMode = typeof cloneLayoutMode === "undefined" ? "store" : cloneLayoutMode'),
    "prepareClonedStoreLayout 的默认参数须读 cloneLayoutMode(而非写死 store)",
  );
  // 开关声明须在函数之前:默认参数在调用时求值,声明在后就有 TDZ 窗口。
  const switchAt = smokeSource.indexOf('const cloneLayoutMode = process.env.MYSTUDIO_SMOKE_CLONE_LAYOUT === "flat" ? "flat" : "store";');
  const prepareAt = smokeSource.indexOf("function prepareClonedStoreLayout(");
  assert.ok(switchAt !== -1 && prepareAt !== -1 && switchAt < prepareAt, "cloneLayoutMode 须声明在 prepareClonedStoreLayout 之前(无 TDZ)");
  const layoutAt = prepareSource.indexOf('if (layoutMode === "flat") return clonedProjectDir;');
  const mkdirAt = prepareSource.indexOf('resolve(clonedProjectDir, "store")');
  assert.ok(layoutAt !== -1 && mkdirAt !== -1 && layoutAt < mkdirAt, "flat 分支须先于建 store/ 夹的语句");
  const cloneFunctionSource = withoutCommentLines(extractFunctionSource("cloneRealProjectUserData"));
  // flat 时 clonedStoreDir=项目根,故域 json、缩略图修复、旧单文件写回、资源引用目标根全部自动平铺;
  // 只要这些落点继续从 clonedStoreDir 推,就不存在第二套路径。
  for (const target of [
    "const storeFileTarget = (name) => resolve(clonedStoreDir, `${name}.json`);",
    'characterStorePath: storeFileTarget("characters")',
    "const storePath = storeFileTarget(storeName);",
    'writeFileSync(storeFileTarget("studio-workflow-store"), nextRaw, "utf8")',
    "targetStoreRoot: clonedStoreDir,",
  ]) {
    assert.ok(cloneFunctionSource.includes(target), `克隆落点须继续从 clonedStoreDir 推:${target}`);
  }
  assert.ok(
    cloneFunctionSource.includes("const clonedStoreDir = prepareClonedStoreLayout(clonedProjectDir);"),
    "克隆函数须调用 prepareClonedStoreLayout(模式经顶层开关进默认参数),默认 store 分支不变",
  );
});
