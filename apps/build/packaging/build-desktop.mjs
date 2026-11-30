import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyFixedRemotionBundle } from '../remotion/bundle-preflight.mjs';
import { verifyRemotionVersions } from '../remotion/verify-versions.mjs';
import { prepareBundledSqlite3 } from './fetch-sqlite3.mjs';
import { resolveMacDevelopmentSigningHash } from './mac-development-signing.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDir, '../..');
const releaseDir = resolve(projectRoot, 'release');
const defaultBuildOutputDir = resolve(releaseDir, 'build');
const electronViteOutDir = resolve(releaseDir, '.electron-vite');
const legacyElectronViteOutDirs = [
  resolve(projectRoot, 'out'),
  resolve(projectRoot, 'dist-electron'),
];
const cacheRoot = resolve(releaseDir, '.cache');
const legacyBuildCacheDirs = [
  resolve(projectRoot, '.cache', 'electron'),
  resolve(projectRoot, '.cache', 'electron-builder'),
];
const tempDir = resolve(cacheRoot, 'tmp');
const electronCacheDir = resolve(cacheRoot, 'electron');
const electronBuilderCacheDir = resolve(cacheRoot, 'electron-builder');
const desktopBuilderConfigPath = resolve(projectRoot, 'frontend', 'config', 'electron-builder.yml');
const disableElectronBuilderPublish = process.env.MYSTUDIO_DISABLE_ELECTRON_PUBLISH === '1';
const brandDir = resolve(projectRoot, 'frontend', 'assets', 'brand');
const cliArgs = process.argv.slice(2);
const supportedTargets = ['mac', 'win', 'linux'];
const supportedArchs = ['x64', 'arm64', 'universal', 'ia32', 'armv7l'];
const requestedTarget = cliArgs
  .find((arg) => supportedTargets.includes(arg.replace(/^--/, '')))
  ?.replace(/^--/, '');
const requestedArchs = cliArgs
  .filter((arg) => supportedArchs.includes(arg.replace(/^--/, '')))
  .map((arg) => arg.replace(/^--/, ''));
const platformToTarget = {
  darwin: 'mac',
  win32: 'win',
  linux: 'linux',
};
const buildTarget = requestedTarget || platformToTarget[process.platform];
const buildStamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
const logoPath = resolve(brandDir, 'logo.png');
const iconPngPath = resolve(brandDir, 'manying-studio-icon.png');
const iconIcoPath = resolve(brandDir, 'manying-studio-icon.ico');
const iconIcnsPath = resolve(brandDir, 'manying-studio-icon.icns');

if (!supportedTargets.includes(buildTarget || '')) {
  console.error(
    `Unsupported desktop target "${buildTarget ?? process.platform}". Use one of --mac, --win, or --linux.`,
  );
  process.exit(1);
}

const macDevelopmentSigningHash = buildTarget === 'mac' ? resolveMacDevelopmentSigningHash() : null;

for (const directory of [releaseDir, tempDir, electronCacheDir, electronBuilderCacheDir]) {
  mkdirSync(directory, { recursive: true });
}

const env = {
  ...process.env,
  TEMP: tempDir,
  TMP: tempDir,
  ELECTRON_CACHE: electronCacheDir,
  ELECTRON_BUILDER_CACHE: electronBuilderCacheDir,
};
if (macDevelopmentSigningHash) {
  // Use the pinned identity in the login keychain, without importing CSC_LINK.
  delete env.CSC_LINK;
}

// 稳定大件(vite 构建/electron-builder)日志量大——默认落盘捕获,成功报一行摘要,
// 失败才打尾部+日志路径;MYSTUDIO_BUILD_VERBOSE=1 恢复直通(1014 用户令:稳定模块防日志刷屏)。
const buildVerbose = process.env.MYSTUDIO_BUILD_VERBOSE === '1';
const buildLogDir = resolve(releaseDir, 'build-logs');

function run(command, args, { logLabel } = {}) {
  const quiet = !!logLabel && !buildVerbose;
  let logPath = null;
  let logFd = null;
  const stdio = quiet
    ? (function () {
        mkdirSync(buildLogDir, { recursive: true });
        logPath = resolve(buildLogDir, `${logLabel}-${buildStamp}.log`);
        logFd = openSync(logPath, 'a');
        return ['ignore', logFd, logFd];
      })()
    : 'inherit';
  const result = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : command,
    process.platform === 'win32' ? ['/d', '/s', '/c', [command, ...args].join(' ')] : args,
    {
      cwd: projectRoot,
      env,
      stdio,
    },
  );
  if (logFd !== null) {
    closeSync(logFd);
  }

  if (result.error) {
    throw result.error;
  }

  if ((result.status ?? 1) !== 0) {
    if (logPath) {
      console.error(`[${logLabel}] 失败(exit ${result.status}),日志:${logPath}`);
      console.error(`---- ${logLabel} 日志尾部 ----`);
      console.error(readFileSync(logPath, 'utf8').split('\n').slice(-40).join('\n'));
      console.error(`---- 日志尾部结束(全量:${logPath}) ----`);
    }
    process.exit(result.status ?? 1);
  }
  if (logPath) {
    console.log(`[${logLabel}] 完成(exit 0,日志:${logPath})`);
  }
}

function normalizeArch(arch) {
  return arch === 'arm' ? 'armv7l' : arch;
}

function resolveBuilderArgs(arch) {
  const builderArgs = [];

  switch (buildTarget) {
    case 'mac':
      builderArgs.push('--mac');
      break;
    case 'win':
      builderArgs.push('--win');
      break;
    case 'linux':
      builderArgs.push('--linux');
      break;
    default:
      break;
  }

  if (arch) {
    builderArgs.push(`--${arch}`);
  }

  if (macDevelopmentSigningHash) {
    builderArgs.push(
      '-c.mac.type=development',
      '-c.mac.forceCodeSigning=true',
      `-c.mac.identity=${macDevelopmentSigningHash}`,
      '-c.mac.notarize=false',
      '-c.mac.timestamp=none',
    );
  }

  if (disableElectronBuilderPublish || macDevelopmentSigningHash) {
    builderArgs.push('--publish', 'never');
  }

  return builderArgs;
}

function resolveBuildArchs() {
  if (requestedArchs.length > 0) {
    return [...new Set(requestedArchs)];
  }

  return [normalizeArch(process.arch)];
}

function resolveFinalBuildOutputDir(arch) {
  return resolve(defaultBuildOutputDir, `${buildTarget}-${arch}`);
}

function resolveStagingBuildOutputDir(arch) {
  return resolve(releaseDir, `build-staging-${buildTarget}-${arch}-${buildStamp}`);
}

function shouldGenerateIcons() {
  if (!existsSync(logoPath)) {
    return false;
  }

  if (!existsSync(iconPngPath) || !existsSync(iconIcoPath)) {
    return true;
  }

  return buildTarget === 'mac' && !existsSync(iconIcnsPath);
}

function tryRemoveDirectory(directory) {
  if (!existsSync(directory)) {
    return true;
  }

  try {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    return true;
  } catch {
    return false;
  }
}

function finalizeBuildOutput(stagingBuildOutputDir, finalBuildOutputDir) {
  if (!existsSync(stagingBuildOutputDir)) {
    return;
  }

  mkdirSync(defaultBuildOutputDir, { recursive: true });

  if (tryRemoveDirectory(finalBuildOutputDir)) {
    try {
      renameSync(stagingBuildOutputDir, finalBuildOutputDir);
      console.log(`Build artifacts available at ${finalBuildOutputDir}`);
      return;
    } catch {
    }
  }

  console.warn(
    `Build artifacts were created at ${stagingBuildOutputDir} because ${finalBuildOutputDir} is still locked.`,
  );
}

function buildForArch(arch) {
  const stagingBuildOutputDir = resolveStagingBuildOutputDir(arch);
  const finalBuildOutputDir = resolveFinalBuildOutputDir(arch);

  run(
    'npx',
    [
      'electron-builder',
      ...resolveBuilderArgs(arch),
      '--config',
      desktopBuilderConfigPath,
      `-c.directories.output=${stagingBuildOutputDir}`,
    ],
    { logLabel: 'electron-builder' },
  );
  finalizeBuildOutput(stagingBuildOutputDir, finalBuildOutputDir);
}

function cleanDirectory(directory, label) {
  if (!existsSync(directory)) return;

  try {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    console.log(`Cleaned ${label} at ${directory}`);
  } catch (error) {
    console.warn(
      `Could not clean ${label} at ${directory}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function cleanIntermediateOutput() {
  cleanDirectory(electronViteOutDir, 'Electron Vite intermediate build output');

  for (const directory of legacyElectronViteOutDirs) {
    cleanDirectory(directory, 'legacy Electron Vite root output');
  }

  for (const directory of legacyBuildCacheDirs) {
    cleanDirectory(directory, 'legacy Electron build cache root output');
  }
}

function cleanStaleStagingDirs() {
  // build-staging-* 是临时中转,finalizeBuildOutput 在 final 目录被锁时会把它
  // 永久遗留(实测累积 ~11GB 磁盘垃圾)。打包链已串行化(build-mac.sh
  // wait_for_chain_free),本轮启动时仍存在的同目标 staging 必为陈旧遗留;
  // 本轮自己的 staging 目录在 buildForArch 里才创建,不会误伤。
  if (!existsSync(releaseDir)) return;

  const prefix = `build-staging-${buildTarget}-`;
  for (const entry of readdirSync(releaseDir)) {
    if (entry.startsWith(prefix)) {
      cleanDirectory(resolve(releaseDir, entry), `stale build staging ${entry}`);
    }
  }
}

if (shouldGenerateIcons()) {
  run('node', [resolve(scriptDir, 'generate-icon.mjs')]);
}

const buildArchs = resolveBuildArchs();

cleanIntermediateOutput();
cleanStaleStagingDirs();

const versionResult = verifyRemotionVersions({ root: projectRoot });
if (!versionResult.success) {
  console.error(`${versionResult.errors.join('; ')}。请先运行 npm run remotion:versions。`);
  process.exit(1);
}
verifyFixedRemotionBundle({ appRoot: projectRoot });

if (buildTarget === 'win') {
  // 资产库依赖 SQLite CLI;Windows 无系统 sqlite3,须捆绑 sqlite3.exe,
  // 否则装机后资产库初始化抛 ENOENT(旧版 Windows 安装包缺口)。
  try {
    const sqliteResult = await prepareBundledSqlite3();
    if (!sqliteResult.executable || !existsSync(sqliteResult.executable)) {
      throw new Error('缺少捆绑 sqlite3.exe');
    }
    console.log(`[build-desktop] 捆绑 sqlite3 就绪: ${sqliteResult.executable}`);
  } catch (error) {
    console.error(`[build-desktop] ${error instanceof Error ? error.message : String(error)}`);
    console.error('缺少 sqlite3.exe 拒绝打包(否则 Windows 资产库不可用)。');
    process.exit(1);
  }
}
run('npx', ['electron-vite', 'build', '--config', resolve(projectRoot, 'frontend', 'config', 'electron-vite.config.ts')], { logLabel: 'electron-vite-build' });

for (const arch of buildArchs) {
  buildForArch(arch);
}

cleanIntermediateOutput();
