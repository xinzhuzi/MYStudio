// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 真项目冒烟克隆契约(1129 bridge/storyboards 403 根修):引擎机器级事实「三件齐拷」。
 *
 * 定谳链(任务档 .trellis/tasks/11-29-bridge-storyboards-403-remote-token/prd.md):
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
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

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
  const start = smokeSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${SMOKE_SCRIPT} 缺顶层函数 ${name}`);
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

// 1129 复核补(契约 ⑥–⑨):克隆 comfy 家里的 remote-image-token.txt 是远端 sidecar
// 活凭据(与真源家逐字节同)。跑中必须留(克隆实例过远端闸全靠它),但收摊从不
// 删克隆 → 进程一收摊即抹,且不限 KEEP_CLONE(该开关只管报不报去向,不留它克隆
// 照样留盘)。钩子须先于建克隆挂好(克隆函数内部令牌拷入之后、返回之前也有出口)。
// 抹除函数原文切出来在沙箱里真跑(依赖只注入 fs/path/console 与登记的目录)。
function runScrubClonedRemoteToken({ userDataDir, registered = true, unlink = unlinkSync }) {
  const logs = [];
  const warnings = [];
  const sandbox = {
    clonedUserDataDirForScrub: registered ? userDataDir : null,
    runMode: "test",
    resolve,
    existsSync,
    rmSync,
    unlinkSync: unlink,
    console: {
      log: (message) => logs.push(String(message)),
      warn: (message) => warnings.push(String(message)),
    },
  };
  const scrubClonedRemoteToken = vm.runInNewContext(
    `${extractFunctionSource("scrubClonedRemoteToken")}\nscrubClonedRemoteToken`,
    sandbox,
    { filename: "scrubClonedRemoteToken (extracted from run-visible-workflow-smoke.mjs)" },
  );
  return { result: scrubClonedRemoteToken("unit"), logs, warnings };
}

const CLONE_CALL_LINE = "const realProjectRun = runRealProject ? cloneRealProjectUserData() : null;";
const EXIT_HOOK_LINE =
  'process.on("exit", (code) => {\n' +
  '    scrubClonedRemoteToken("process exit");\n' +
  '    removeClonedUserDataDir("process exit", code);\n' +
  "  });";

test("1129 源码契约:克隆令牌抹除挂进程出口钩子(顶层语句、先于建克隆挂、不以 KEEP_CLONE 为条件)、克隆目录一建即登记且全文只登记一处、信号出口转入 exit、抹除只动令牌件与 Chromium/", () => {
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

  // 克隆函数:建目录的下一句就登记,且登记先于令牌拷入
  const cloneFunctionSource = withoutCommentLines(extractFunctionSource("cloneRealProjectUserData"));
  const mkdtempAt = cloneFunctionSource.indexOf('mkdtempSync(resolve(tmpdir(), "mystudio-project-workflow-run-"))');
  const registerAt = cloneFunctionSource.indexOf("clonedUserDataDirForScrub = clonedUserDataDir;");
  const tokenCopyAt = cloneFunctionSource.indexOf("copyEngineRoutingConfig(");
  assert.notEqual(mkdtempAt, -1, "cloneRealProjectUserData 缺克隆目录建立语句");
  assert.notEqual(registerAt, -1, "cloneRealProjectUserData 须在建克隆目录后立刻登记为抹除目标(函数内部出口也要抹得到)");
  assert.ok(mkdtempAt < registerAt && registerAt < tokenCopyAt, "登记须在「建目录之后、令牌拷入之前」");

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
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    assert.ok(src.includes(`["${signal}", `), `缺 ${signal} 处理器(信号出口 Node 默认不发 exit 事件,不转入则令牌留盘)`);
  }
  assert.ok(
    src.includes("process.once(signal, () => process.exit(exitCode))"),
    "信号处理器须转入 process.exit 让 exit 钩子抹除",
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

// ── 1129 用户令:非 KEEP_CLONE 场,进程出口自删克隆(此前收摊从不删,盘上积到 30 个 76GB)。
// KEEP_CLONE=1 才留(只抹凭据)。删除前三道路径校验,任一不过就拒删只警告;失败场
// (退出码非 0)先把克隆的 logs/ 拷到报告旁留证再删。函数原文切出来在沙箱里真跑。
function runRemoveClonedUserDataDir({ registeredDir, keepClone = false, exitCode = 0, reportPath = null, tempRoot }) {
  const logs = [];
  const warnings = [];
  const sandbox = {
    clonedUserDataDirForScrub: registeredDir,
    keepClone,
    visibleRunReportPath: reportPath,
    runMode: "test",
    CLONED_USER_DATA_DIR_PATTERN: /^mystudio-project-workflow-run-[A-Za-z0-9]{6}$/,
    tmpdir: () => tempRoot,
    realpathSync,
    lstatSync,
    existsSync,
    rmSync,
    cpSync,
    dirname,
    basename,
    resolve,
    console: {
      log: (message) => logs.push(String(message)),
      warn: (message) => warnings.push(String(message)),
    },
  };
  const removeClonedUserDataDir = vm.runInNewContext(
    `${extractFunctionSource("removeClonedUserDataDir")}\nremoveClonedUserDataDir`,
    sandbox,
    { filename: "removeClonedUserDataDir (extracted from run-visible-workflow-smoke.mjs)" },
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

test("1129 源码契约:非 KEEP_CLONE 场出口自删克隆——以 keepClone 为条件、三道路径校验、失败场先留 logs 再删、全文只此一处递归删克隆目录", () => {
  const functionSource = withoutCommentLines(extractFunctionSource("removeClonedUserDataDir"));
  assert.ok(functionSource.includes("if (!clonedUserDataDirForScrub || keepClone) return false;"), "自删须以非 KEEP_CLONE 为条件(KEEP_CLONE=有意保留,只抹凭据)");
  assert.ok(
    smokeSource.includes("const CLONED_USER_DATA_DIR_PATTERN = /^mystudio-project-workflow-run-[A-Za-z0-9]{6}$/;"),
    "须有克隆名格式白名单常量(沙箱行为例注入的是同一字面)",
  );
  assert.ok(functionSource.includes("!CLONED_USER_DATA_DIR_PATTERN.test(basename(dir))"), "校验①:目录名须是本脚本的克隆名格式");
  assert.ok(functionSource.includes("realpathSync(dirname(dir)) !== realpathSync(tmpdir())"), "校验②:须是系统临时目录的直接子目录(按真实路径比,macOS 的 /var 是符号链接)");
  assert.ok(functionSource.includes("lstatSync(dir).isSymbolicLink()"), "校验③:不能是符号链接");
  assert.ok(functionSource.includes("rmSync(dir, { recursive: true, force: true });"), "自删须 rmSync 整个克隆目录");
  assert.equal(
    (smokeSource.match(/rmSync\(dir, \{ recursive: true, force: true \}\)/g) || []).length,
    1,
    "全文只许这一处对克隆目录整体递归删",
  );
  assert.ok(functionSource.includes("exitCode !== 0 && visibleRunReportPath"), "失败场(退出码非 0)才把 logs/ 拷到报告旁");
  assert.ok(functionSource.includes("cpSync(logsDir, evidenceDir, { recursive: true })"), "logs/ 须先拷贝留证再删");
  assert.equal((functionSource.match(/rmSync\(/g) || []).length, 2, "自删函数里只许两处 rmSync:报告旁旧留证目录 + 克隆目录本身");
  assert.equal(/\bthrow\b/.test(functionSource), false, "自删失败只警告不抛");
});

test("1129 行为:自删——非 KEEP_CLONE 整删克隆;KEEP_CLONE 不删;未登记(非真项目跑)不删", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const dir = createCloneLikeFixture(root, "mystudio-project-workflow-run-AbC123");
    const removed = runRemoveClonedUserDataDir({ registeredDir: dir, tempRoot: root, exitCode: 0 });
    assert.equal(removed.result, true);
    assert.equal(existsSync(dir), false, "克隆目录须被删除");
    assert.deepEqual(removed.warnings, []);
    assert.equal(removed.logs.length, 1);
    assert.match(removed.logs[0], /clone removed at exit/);

    const keptDir = createCloneLikeFixture(root, "mystudio-project-workflow-run-KeEp00");
    const kept = runRemoveClonedUserDataDir({ registeredDir: keptDir, keepClone: true, tempRoot: root });
    assert.deepEqual(kept, { result: false, logs: [], warnings: [] });
    assert.equal(existsSync(keptDir), true, "KEEP_CLONE 场不得删");

    const unregistered = runRemoveClonedUserDataDir({ registeredDir: null, tempRoot: root });
    assert.deepEqual(unregistered, { result: false, logs: [], warnings: [] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:自删的三道路径校验——名字不符 / 不在临时目录直接下层 / 是符号链接 → 一律拒删、只警告、目标原样", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const otherName = createCloneLikeFixture(root, "ac403-remote");
    const nested = createCloneLikeFixture(root, join("nested", "mystudio-project-workflow-run-NeSt01"));
    const precious = createCloneLikeFixture(root, "precious");
    const link = join(root, "mystudio-project-workflow-run-SyMlnk");
    symlinkSync(precious, link);
    for (const [label, dir] of [["名字不符", otherName], ["不在临时目录直接下层", nested], ["符号链接", link]]) {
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
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("1129 行为:自删的留证——失败场(退出码非 0)先把 logs/ 拷到报告旁再删;成功场不留", () => {
  const root = mkdtempSync(join(tmpdir(), "mystudio-clone-remove-contract-"));
  try {
    const failedDir = createCloneLikeFixture(root, "mystudio-project-workflow-run-FaIL01");
    const failedReport = join(root, "background-workflow-smoke-report.json");
    writeFileSync(failedReport, "{}");
    const failed = runRemoveClonedUserDataDir({ registeredDir: failedDir, tempRoot: root, exitCode: 1, reportPath: failedReport });
    assert.equal(failed.result, true);
    assert.equal(existsSync(join(`${failedReport}.logs`, "sidecars", "image-gen-1.log")), true, "失败场 logs/ 须留在报告旁");
    assert.equal(existsSync(failedDir), false, "留证之后克隆照删");
    assert.equal(failed.logs.length, 2);
    assert.match(failed.logs[0], /clone logs preserved \(failed run\)/);

    const passedDir = createCloneLikeFixture(root, "mystudio-project-workflow-run-PaSS01");
    const passedReport = join(root, "report-passed.json");
    const passed = runRemoveClonedUserDataDir({ registeredDir: passedDir, tempRoot: root, exitCode: 0, reportPath: passedReport });
    assert.equal(passed.result, true);
    assert.equal(existsSync(`${passedReport}.logs`), false, "成功场不留 logs");
    assert.equal(passed.logs.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
