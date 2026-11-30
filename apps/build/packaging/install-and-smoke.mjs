import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { inspectPackagedRemotionApp } from '../remotion/verify-packaged-remotion.mjs';
import { probeRunningInstances, resolvePrekillMode } from '../smoke/smoke-process-lifecycle.mjs';
import { collectStudioManualsTree, diffStudioManualsTrees, studioManualsTreeHash } from './studio-manuals-tree.mjs';
import { macDevelopmentSignatureArgs, resolveMacDevelopmentSigningHash } from './mac-development-signing.mjs';

// 1003 死守卫:本脚本会关闭既有实例并启动 漫影App 做装机验收(stopInstalledAppIfRunning/
// verifyRealOpen/ smoke:desktop 子链)。无用户亲手解锁,任何人不许跑;本检查必须发生在
// 任何 close/launch/spawn App 动作之前(build-mac.sh 与 npm run smoke:installed 两条
// 调用入口都汇到本件,守在本件顶部即结构性封死全链)。
if (process.env.MANYYING_ALLOW_APP_LAUNCH !== '1') {
  console.error(
    '[死守卫] 拒跑:未设置 MANYYING_ALLOW_APP_LAUNCH=1,禁止关闭/启动 漫影App 做装机验收。解锁用法:用户亲口要打包时前台执行 MANYYING_ALLOW_APP_LAUNCH=1 bash apps/build/packaging/build-mac.sh',
  );
  process.exit(1);
}

const packagedApp = resolve(process.cwd(), 'release', 'build', 'mac-arm64', 'mac-arm64', '漫影工作室.app');
const installedApp = '/Applications/漫影工作室.app';
const signingHash = resolveMacDevelopmentSigningHash();
const developmentSignatureArgs = signingHash ? macDevelopmentSignatureArgs(signingHash) : null;
const packagedAsar = resolve(packagedApp, 'Contents', 'Resources', 'app.asar');
const installedAsar = resolve(installedApp, 'Contents', 'Resources', 'app.asar');
const installedBin = resolve(installedApp, 'Contents', 'MacOS', '漫影工作室');
const userDataDirFromEnv = process.env.MYSTUDIO_SMOKE_USER_DATA_DIR || '';
const userDataDir =
  userDataDirFromEnv || mkdtempSync(resolve(tmpdir(), 'mystudio-installed-smoke-'));
// 08-24 根治「冒烟空壳」:本脚本自建的冒烟隔离 profile 在链尾整体清理
// (MYSTUDIO_SMOKE_KEEP_USER_DATA=1 保留供排查)。
const ownsUserDataDir = !userDataDirFromEnv;
const debugPort = process.env.MYSTUDIO_SMOKE_DEBUG_PORT || '9363';
const smokeCommandLabel = 'npm run smoke:desktop';
const skipPrekill = process.env.MYSTUDIO_SMOKE_SKIP_PREKILL === '1';
// 10-15 R20(audit4-residuals):prekill 三态对齐 f5166c75——默认=探测实例在即
// 中止不盲杀;SKIP=跳过不杀;FORCE=旧盲杀显式口。SKIP 优先于 FORCE。
// 注:build-mac.sh 以 MYSTUDIO_SMOKE_SKIP_PREKILL=0 走默认态——装机链遇实例在跑
// 将中止并给指引(不再盲杀用户在驾实例);自动化清僵尸显式 MYSTUDIO_SMOKE_PREKILL_FORCE=1。
const prekillForce = process.env.MYSTUDIO_SMOKE_PREKILL_FORCE === '1';

function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...options.env },
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`);
  }
}

function runOptional(command, args) {
  spawnSync(command, args, {
    cwd: process.cwd(),
    env: process.env,
    encoding: 'utf8',
    stdio: 'ignore',
  });
}

function sleepSync(seconds) {
  spawnSync('sleep', [String(seconds)], { stdio: 'ignore' });
}

function stopInstalledAppIfRunning() {
  const prekillMode = resolvePrekillMode({ skipPrekill, prekillForce });
  if (prekillMode === 'skip') {
    console.log('Skipping pre-run MYStudio instance cleanup');
    return;
  }
  // 10-15 R20 三态守卫(f5166c75 对齐):默认=pgrep 探测实例在即中止,不再盲杀
  // 用户在驾实例(残留冒烟僵尸与用户实例不可区分,保守按实例在)。
  if (prekillMode === 'guard') {
    if (probeRunningInstances().length > 0) {
      console.error(
        '[install-smoke] 检测到漫影工作室实例正在运行,已中止(prekill 不再默认盲杀)。'
        + '请关闭 App 后重跑;若确认是残留冒烟僵尸,可设 '
        + 'MYSTUDIO_SMOKE_SKIP_PREKILL=1 跳过 prekill,或 '
        + 'MYSTUDIO_SMOKE_PREKILL_FORCE=1 显式清理。',
      );
      process.exit(1);
    }
    console.log('No running MYStudio instance detected; proceeding without prekill');
    return;
  }
  // FORCE=旧盲杀语义显式口:以下 legacy 清理逐字保留(build-scripts.test.ts 锁
  // prekillBody 须含 image_gen.main/killSingletonLockHolder)。
  runOptional('osascript', [
    '-e',
    'tell application id "com.my.manying-studio" to quit',
  ]);
  for (const processName of [
    '漫影工作室',
    '漫影工作室 Helper',
    'manying-studio',
  ]) {
    runOptional('pkill', ['-x', processName]);
  }
  runOptional('pkill', ['-f', '漫影工作室.app/Contents']);
  // 09-01 根修:detached 图片 sidecar(image_gen.main)不随 app 退出,覆盖安装后
  // 穿成「health 200 但文件态陈旧」的假健康进程,新装 app 直接复用→生成秒败 500。
  runOptional('pkill', ['-f', 'image_gen.main']);
  killSingletonLockHolder();
  console.log('Closed existing MYStudio instances before install smoke');
}

// 08-25 修复:dev 形态实例(npm run dev / electron .,进程名 Electron、bundle 不同)
// 不会被上面的包名/bundle 清理命中,但它持有真实 userData 的单实例锁——
// open-verify 以用户双击方式对真实 userData 启动,会被它静默弹退成「启动崩溃」。
// 解析真实 userData SingletonLock 符号链接的持锁 pid 并终止,覆盖任何形态的锁持有者;
// MYSTUDIO_SMOKE_SKIP_PREKILL=1 仍可整体跳过。
function killSingletonLockHolder() {
  const lockPath = resolve(
    homedir(),
    'Library/Application Support/漫影工作室/SingletonLock',
  );
  let target;
  try {
    target = readlinkSync(lockPath);
  } catch {
    return; // 无锁(正常空闲)
  }
  const match = /-(\d+)$/.exec(target);
  if (!match) return;
  const pid = Number(match[1]);
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) return;
  runOptional('kill', [String(pid)]);
  sleepSync(1);
  runOptional('kill', ['-9', String(pid)]);
  console.log(`Killed singleton-lock holder pid=${pid} (${target})`);
}

// 09-23 根修:detached ComfyUI 引擎进程不随 app 退出,覆盖安装后旧引擎带着旧自研
// 节点注册表常驻,新装 app 下次打开复用旧进程→新自研节点永不上线。smoke 前逐个
// 检查 pgrep -f ComfyUI/main.py 命中的进程 argv:只杀家在 漫影工作室 路径下的托管
// 引擎;17002 测试实例(argv 含 --port 17002)跳过不碰。杀掉后下次 App 打开即
// 自动拉起新引擎注册新自研节点(装机即解决,不加 UI 提示)。
function killDetachedComfyEngines() {
  const pgrep = spawnSync('pgrep', ['-f', 'ComfyUI/main.py'], { encoding: 'utf8' });
  if (pgrep.status !== 0 || !pgrep.stdout.trim()) {
    return; // 无引擎在跑(正常空闲)
  }
  for (const pidLine of pgrep.stdout.trim().split('\n')) {
    const pid = pidLine.trim();
    if (!pid) continue;
    const argv =
      spawnSync('ps', ['-o', 'command=', '-p', pid], { encoding: 'utf8' }).stdout ?? '';
    if (!argv.includes('漫影工作室')) continue; // 非本 app 托管引擎(家路径),不碰
    if (/--port[= ]17002\b/.test(argv)) continue; // 17002 测试实例,不碰
    runOptional('kill', [pid]);
    sleepSync(1);
    runOptional('kill', ['-9', pid]);
    console.log(`Killed detached ComfyUI engine pid=${pid}`);
  }
}

function assertNoBackupApps() {
  const backups = readdirSync('/Applications')
    .filter((name) => /^漫影工作室\.app\.(?:backup-|backup$)/.test(name));
  if (backups.length > 0) {
    throw new Error(`Found forbidden backup app copies in /Applications: ${backups.join(', ')}`);
  }
}

// ditto merges into an existing bundle instead of replacing it, so stale
// chunks from an older build survive a bare copy. Removing the destination
// immediately before the copy is what turns install into a clean replace —
// and keeps the window in which the app is absent down to seconds.
function installPackagedApp() {
  rmSync(installedApp, { recursive: true, force: true });
  run('ditto', [packagedApp, installedApp]);
}

function verifyInstalledIntegrity() {
  if (!existsSync(installedAsar) || !existsSync(installedBin)) {
    throw new Error(`Installed app is incomplete: ${installedApp}`);
  }
  const packagedHash = sha256(packagedAsar);
  const installedHash = sha256(installedAsar);
  if (packagedHash !== installedHash) {
    throw new Error(`Installed app.asar hash mismatch: packaged=${packagedHash}, installed=${installedHash}`);
  }
  console.log(`Installed app.asar hash verified: ${installedHash}`);
  verifyInstalledStudioManualsTree();
}

// F6 刀2(1115 补完役):studio-manuals 树级 SHA 对账——仓源 vs 装机
// Resources/studio-manuals,按 electron-builder.yml:77-88 同款滤除,不等即 RED。
// 病根=electron-builder 对已存在目录的陈留不刷新;此前「装机=仓源」无机械门。
function verifyInstalledStudioManualsTree() {
  const repoManualsRoot = resolve(process.cwd(), 'frontend', 'assets', 'studio-manuals');
  const installedManualsRoot = resolve(installedApp, 'Contents', 'Resources', 'studio-manuals');
  const diff = diffStudioManualsTrees(repoManualsRoot, installedManualsRoot);
  if (diff) {
    throw new Error(
      'Installed studio-manuals tree mismatch (F6 刀2): '
      + `missing=${diff.missing.length} extra=${diff.extra.length} changed=${diff.changed.length}`
      + `; firstMissing=${diff.missing[0] ?? '-'} firstExtra=${diff.extra[0] ?? '-'} firstChanged=${diff.changed[0] ?? '-'}`
      + `; repo=${repoManualsRoot} installed=${installedManualsRoot}`,
    );
  }
  console.log('Installed studio-manuals tree verified: repo == installed (F6 刀2)');
}

// F6 刀1(1115 补完役):覆盖安装后、smoke 拉起前落 reseed marker(含包内
// studio-manuals 树哈希)。App 启动早期 ensureStudioSkillsAvailableAtStartup
// 消费:把「用户改过→永不覆盖」保护门下吃不到新包种子的 app 域偏基线条目
// 一次性 reseed(先 .bak 备份)。真实 skills 根按 userData/storage-config.json
// 的 basePath 重定向解析(禁写死默认路径)。
function dropStudioSkillsReseedMarker() {
  const packagedManualsRoot = resolve(packagedApp, 'Contents', 'Resources', 'studio-manuals');
  const entries = collectStudioManualsTree(packagedManualsRoot);
  const treeHash = studioManualsTreeHash(entries);
  const realUserData = resolve(homedir(), 'Library', 'Application Support', '漫影工作室');
  let storageBase = realUserData;
  const storageConfigPath = resolve(realUserData, 'storage-config.json');
  if (existsSync(storageConfigPath)) {
    try {
      const parsed = JSON.parse(readFileSync(storageConfigPath, 'utf8'));
      if (typeof parsed?.basePath === 'string' && parsed.basePath.trim()) {
        storageBase = parsed.basePath.trim();
      }
    } catch {
      // 损坏配置=按默认 userData 兜底
    }
  }
  const skillsRoot = resolve(storageBase, 'skills');
  mkdirSync(skillsRoot, { recursive: true });
  const markerPath = resolve(skillsRoot, '.studio-skills-reseed-marker.json');
  writeFileSync(markerPath, JSON.stringify({
    version: 1,
    createdAt: new Date().toISOString(),
    source: 'install-and-smoke.mjs',
    packageStudioManualsTreeHash: treeHash,
    packageStudioManualsFileCount: entries.size,
  }, null, 2) + '\n');
  console.log(`[studio-skills-reseed] marker dropped: ${markerPath} (files=${entries.size}, treeHash=${treeHash.slice(0, 12)}…)`);
}

function findInstalledAppPid() {
  const result = spawnSync('pgrep', ['-f', `${installedApp}/Contents/MacOS`], { encoding: 'utf8' });
  if (result.status !== 0 || !result.stdout.trim()) {
    return null;
  }
  return result.stdout.trim().split('\n')[0];
}

function reportRecentCrashLogs() {
  const reportsDir = resolve(homedir(), 'Library', 'Logs', 'DiagnosticReports');
  if (!existsSync(reportsDir)) {
    return;
  }
  const since = Date.now() - 5 * 60_000;
  for (const name of readdirSync(reportsDir)) {
    if (!/漫影工作室|manying/.test(name)) {
      continue;
    }
    const full = resolve(reportsDir, name);
    if (statSync(full).mtimeMs < since) {
      continue;
    }
    console.log(`[open-verify] recent crash report: ${name}`);
  }
}

// The smoke above launches the binary with a throwaway user-data dir, which
// cannot prove the user-facing double-click path. This gate launches the
// installed bundle through Launch Services against the real user data and
// requires the main process to come up and stay up.
function verifyRealOpen() {
  console.log('[open-verify] launching installed app the way a user double-click would');
  run('open', [installedApp]);
  const spawnDeadline = Date.now() + 20_000;
  let pid = findInstalledAppPid();
  while (!pid && Date.now() < spawnDeadline) {
    sleepSync(0.5);
    pid = findInstalledAppPid();
  }
  if (!pid) {
    reportRecentCrashLogs();
    throw new Error(`Installed app did not come up via 'open' within 20s: ${installedApp}`);
  }
  console.log(`[open-verify] app process is alive (pid=${pid}); confirming it stays up`);
  sleepSync(3);
  if (!findInstalledAppPid()) {
    reportRecentCrashLogs();
    throw new Error('Installed app process exited within 3s of launching — treating as launch crash');
  }
  console.log('[open-verify] quitting the verified instance');
  runOptional('osascript', [
    '-e',
    'tell application id "com.my.manying-studio" to quit',
  ]);
  const quitDeadline = Date.now() + 10_000;
  while (findInstalledAppPid() && Date.now() < quitDeadline) {
    sleepSync(0.5);
  }
  // 10-15 R20(audit4-residuals):优雅退出后的兜底收尾改「自起 PID 精收」——
  // 本实例是本函数经 open 拉起并验活的(pid),TERM→KILL 只对该 pid 下刀,
  // 不再 pkill 名字盲杀(防误伤验活窗口期用户另开的实例)。风格同
  // killSingletonLockHolder(kill → 宽限 → kill -9)。
  if (findInstalledAppPid()) {
    runOptional('kill', ['-TERM', String(pid)]);
    sleepSync(2);
    runOptional('kill', ['-9', String(pid)]);
    console.log(`[open-verify] precisely terminated the verified instance pid=${pid}`);
  }
}

if (!existsSync(packagedAsar)) {
  throw new Error(`Packaged app.asar not found: ${packagedAsar}`);
}

if (developmentSignatureArgs) {
  run('codesign', [...developmentSignatureArgs, packagedApp]);
  console.log('[install-smoke] packaged app matches the selected development signing identity');
}

inspectPackagedRemotionApp(packagedApp);

assertNoBackupApps();
stopInstalledAppIfRunning();
installPackagedApp();
assertNoBackupApps();
dropStudioSkillsReseedMarker();

verifyInstalledIntegrity();

inspectPackagedRemotionApp(installedApp);

killDetachedComfyEngines();

console.log(`Running installed smoke: ${smokeCommandLabel}`);
run('npm', ['run', 'smoke:desktop'], {
  env: {
    MYSTUDIO_SMOKE_APP_BIN: installedBin,
    MYSTUDIO_SMOKE_USER_DATA_DIR: userDataDir,
    MYSTUDIO_SMOKE_DEBUG_PORT: debugPort,
  },
});

// "Must be able to open" is part of the contract. If the app cannot open,
// remediate once by stopping instances and cleanly reinstalling the staged
// artifact (covers a stomped or partial install, e.g. a concurrent session
// replacing the bundle mid-chain). If it still cannot open, fail closed so
// the caller can trigger a full re-package.
try {
  verifyRealOpen();
} catch (error) {
  console.log(`[open-verify] first attempt failed: ${error.message}`);
  console.log('[open-verify] remediation: stop instances and cleanly reinstall the staged artifact');
  stopInstalledAppIfRunning();
  installPackagedApp();
  assertNoBackupApps();
  dropStudioSkillsReseedMarker();
  verifyInstalledIntegrity();
  verifyRealOpen();
  console.log('[open-verify] recovered after clean reinstall');
}

console.log('Installed app verified: smoke passed and app opens via Launch Services');

if (developmentSignatureArgs) {
  run('codesign', [...developmentSignatureArgs, installedApp]);
  console.log('[install-smoke] installed signature matches after smoke and Launch Services startup');
}

// 冒烟空壳根治收尾:open-verify 已退出其拉起的实例,清掉自建隔离 profile。
// (verifyRealOpen 用 Launch Services 起的是真实 userData 的普通实例,与此目录无关)
if (ownsUserDataDir && process.env.MYSTUDIO_SMOKE_KEEP_USER_DATA !== '1') {
  try {
    rmSync(userDataDir, { recursive: true, force: true });
    console.log(`[install-smoke] cleaned isolated userData: ${userDataDir}`);
  } catch (error) {
    console.warn(`[install-smoke] isolated userData 清理失败(可忽略,tmp 自清): ${error}`);
  }
}
