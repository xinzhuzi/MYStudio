import fs from "node:fs";
import path from "node:path";
import { drainStudioWorkflowSteps } from "./studio-workflow-cooperative";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

type Realpath = (target: fs.PathLike) => string;
/**
 * `fs.realpathSync.native`,取在模块装载那一刻:测试替身换掉的是 `fs.realpathSync` 本身,这里要的是真解析。
 * 整个 fs 被替身换成没有 realpathSync 的测试里取不到,记 null,到报错那一刻再退回去现取。
 */
const realpathNative: Realpath | null = (fs.realpathSync as { native?: Realpath } | undefined)?.native ?? null;

/**
 * 别名的报错(1231):只改报错的话,不改判定——逐段 lstat、「别名先报」的次序、哪一步抛,都照旧。
 * 话里写出被查的路径,以及它实际解析到的路径。解析用的是应用认规范路径的同一个办法(`fs.realpathSync.native`,
 * 与 main-paths.ts 的 `canonicalDataDir` 同一个):JS 那一份 realpath 不改大小写拼写,另一种拼写的路径解析回来与给的
 * 一模一样,写出来等于没说。解析结果只进这句话,守卫不拿它去用;整条路径解析不出来(断掉的链接等)就退一步写链接
 * 指向的地方,再不行只写给的路径。
 */
function aliasError(given: string): Error {
  let resolved: string | null = null;
  const realpath = realpathNative ?? fs.realpathSync;
  try { resolved = realpath(given); } catch {
    try { resolved = fs.readlinkSync(given); } catch { resolved = null; }
  }
  return new Error(`Read requires canonical path segments, without alias: ${given}${resolved !== null && resolved !== given ? ` → ${resolved}` : ""}`);
}

/**
 * 这一层读 stat 一律按 64 位精确读(`{ bigint: true }`)。设备号与文件号是文件的身份:普通数字读法在 2^53 以上分不清相邻的文件号,
 * 而 NTFS 的文件号带着文件记录的序号,一条记录用到第 32 次整个数值就过了线——1225 Windows 真库上两个登记片因此被当成同一件的别名,
 * 项目读不了也存不了。精确读法的毫秒时刻是截断出来的整数,所以比时刻一律比纳秒(`mtimeNs` / `ctimeNs`),比原先按毫秒小数比只严不松。
 */
const identity = (stat: fs.BigIntStats): string => `${stat.dev}:${stat.ino}`;
const NS_PER_MS = 1_000_000n;

/**
 * The type code `fs.statfsSync` reports for a path. Asked of directories and of the reference volume alike:
 * the two are compared, so a reader standing in for the real one answers for both.
 */
export type StudioWorkflowFilesystemType = (directory: string) => number;

/** 段内全探过的一个目录:探它那一刻的身份,与那一刻它的样子(`directoryKey` 的那几样)。 */
export interface StudioWorkflowSectionDirectory { readonly identity: string; readonly key: string }

/**
 * Directory listings, and the directories probed whole, remembered across the path probes of one synchronous
 * section. Its owner creates it for that section alone, passes it to each probe and drops it; nothing here
 * outlives it. A whole probe (`probeStudioWorkflowReadPath`) given this object still lstats every ancestor, and
 * resolves the whole path once, at its end. Only the parent listing is reused, and only on the measured
 * filesystem, for a parent that has been quiet, and only while it answers with the identity it had when its
 * listing was remembered. A probe given none lists its parents afresh every time.
 * A probe within the section (`probeStudioWorkflowSectionPath`) goes further once a directory has been probed
 * whole: while that directory is as it was remembered and quiet, it lstats the directory and the entry only.
 * The measured filesystem is the one the reference volume is on (`STUDIO_WORKFLOW_REFERENCE_VOLUME`, macOS), or —
 * on Windows — NTFS, told by its file numbers (`studioWorkflowNtfsFilesystem`, 1226).
 */
export interface StudioWorkflowDirectoryListings {
  /**
   * Reads a path's filesystem type code. Production reads the real one; tests substitute others. Each directory
   * is asked once under its identity; once the first of them has answered, the reference volume is asked once
   * per section — a read that fails counts as asked too.
   */
  readonly filesystemType: StudioWorkflowFilesystemType;
  /**
   * 这一段在哪个平台上探路径。产品读真的;测试给别的平台,好在不把整台机器说成 Windows 的情况下试 Windows 那条判据
   * (保存服务按平台挑打开方式,把整台机器说成 Windows 会让目录的落盘同步在别的系统上报错)。
   */
  readonly platform: NodeJS.Platform;
  /** Remembered listings, each under the identity its directory had when it was listed. */
  readonly names: Map<string, ReadonlySet<string>>;
  /** 本段全探过的目录:目录路径 → 探它那一刻的身份与样子。 */
  readonly sections: Map<string, StudioWorkflowSectionDirectory>;
}

export function createStudioWorkflowDirectoryListings(
  filesystemType: StudioWorkflowFilesystemType = statfsFileType,
  platform: NodeJS.Platform = process.platform,
): StudioWorkflowDirectoryListings {
  return { filesystemType, platform, names: new Map(), sections: new Map() };
}

/**
 * The measured filesystem is the one the reference volume is on: a directory whose type code is the reference
 * volume's own is on it. The reference volume is the Mac's data volume. Measured on 2026-12-06 on this Mac's
 * system disk: `/`, `/System/Volumes/Data` and the store's own directory
 * `/Users/zhengbingjin/Project/IP/MA/store/studio-workflow/chapters` each answered 26 to
 * `node -e 'console.log(require("node:fs").statfsSync(process.argv[1]).type)' <path>`, with `mount` showing
 * them on /dev/disk3s1s1 and /dev/disk3s5 (apfs). The exFAT volume mounted beside them answered 24. APFS was
 * the only filesystem on which it had been measured that adding or removing an entry moves a directory's mtime and
 * ctime every time, so it was the only one on which a listing was reused; NTFS was measured the same way on
 * 2026-12-26 and is told by its file numbers (`studioWorkflowNtfsFilesystem`). Anywhere else — volumes on other
 * filesystems, external or network — every probe lists afresh, as before.
 *
 * 1220 更正:那个号码不是常量,所以不写死。内核按文件系统注册的次序在每次开机时分配(XNU `bsd/sys/mount.h` 的 `vfs_typenum`:
 * "most filesystems just get a number assigned based on the order in which they are registered with the system"):
 * 同一台机器 12-06、12-14 两次开机实测是 26,12-19 重启之后是 25。原先写死的 26 对不上之后,三项快路径(目录列表复用、段内快探、
 * 属性签名)全部静默失效——真实库 16536 片上读窗口 80 秒、整库保存 837 秒,号码对得上时是 6.5 秒与 21–67 秒。
 * 参照卷不在(Windows、Linux、10.15 以前的 macOS)、读不到、或号码不是正整数时,谁都不算在实测文件系统上;
 * libuv 在 Windows 上恒报 0,也落在这一条里。Windows 上认 NTFS 另走一条,不看类型码(1226,`studioWorkflowNtfsFilesystem`)。
 */
export const STUDIO_WORKFLOW_REFERENCE_VOLUME = "/System/Volumes/Data";

function statfsFileType(directory: string): number {
  return fs.statfsSync(directory).type;
}

/** 类型码是内核分配的正整数。0、undefined、NaN 都不是。 */
function isTypeCode(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

/**
 * A listing is remembered only for a directory that has been quiet this long. Adding, removing or
 * renaming an entry moves its directory's mtime and ctime, but on a filesystem with coarse timestamps
 * two changes inside one tick leave them as they were. A directory changed that recently cannot be
 * trusted to move them again, so it is listed afresh until it has been quiet this long. Measured
 * against the wall clock: a clock that disagrees only falls back to listing afresh.
 */
const DIRECTORY_QUIET_MS = 5_000;
const QUIET_NS = BigInt(DIRECTORY_QUIET_MS) * NS_PER_MS;

/** 这个时刻离 now 不足 `DIRECTORY_QUIET_MS`。 */
function changedRecently(timeNs: bigint, now: bigint): boolean {
  return now - timeNs < QUIET_NS;
}

/**
 * 安静:最近 `DIRECTORY_QUIET_MS` 之内目录项没有动过。同一条规矩的另一个用处:段内记目录、用记录都要它成立。
 * 对着墙钟量:墙钟落后于文件时刻,差值是负的,落在「刚动过」;墙钟前拨会让刚动过的目录显得安静,这一头由目录键里的纳秒时刻把关,与改前一样。
 */
function quiet(stat: fs.BigIntStats, now: bigint = BigInt(Date.now()) * NS_PER_MS): boolean {
  return !changedRecently(stat.mtimeNs, now) && !changedRecently(stat.ctimeNs, now);
}

/** The fields `unchanged` trusts for a file, for a directory. */
function directoryKey(stat: fs.BigIntStats): string {
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
}

/**
 * 退路(1226):环境量 `MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH=1` 时,Windows 上一律走原路——不按文件号认 NTFS,三条快路径都不开。
 * 与 `MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD` 是两个开关:那个只关属性签名,这个连目录列表缓存、段内快探一起关。
 * 装机版在 Windows 上出了问题,设上它重启应用就回到 1226 之前的行为,不用重新发版。
 */
export function studioWorkflowNtfsSlowPath(): boolean {
  return process.env.MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH === "1";
}

/** NTFS 文件号里记录序号开始的那一位:低 48 位是 MFT 记录号,高 16 位是记录的序号。 */
const NTFS_SEQUENCE_NUMBER = 1n << 48n;

/**
 * Windows 上按文件号认 NTFS(1226)。三条都成立才算:平台是 Windows;路径不是 UNC(以 `\\` 开头的是网络共享,哪怕是 NTFS 服务器
 * 也不按本地的规矩量过);文件号 ≥ 2^48——NTFS 的文件号是 64 位文件引用号,高 16 位是记录序号,在用的记录不为 0(1226 真库抽样
 * 6,000 件:最小 2、最大 38、为 0 的一件没有);FAT / exFAT 的文件号是目录项在盘上的字节偏移,到不了这里(微软 FILE_INTERNAL_INFORMATION 文档)。
 *
 * 为什么敢把 NTFS 算进实测文件系统、和 APFS 同一套快路径——1226 在 E 盘 NTFS 上量过(Windows 11 25H2,内部版本 26200;任务
 * `12-26-win-save-ntfs-path-probe` 证据夹的 `win-probe-*.jsonl`、`win-ct-probe.jsonl`、`mac-apfs-probe.txt`),系统 Node 24.12 / libuv 1.51 与装机版运行时
 * Electron 44.5.1 / libuv 1.52.1 各量一遍,下面各项两边都量到了;「落进同一拍」那一句只在装机版运行时那次出现,系统 Node 那次
 * 两拍各走一次,不算反例:
 *   - 往目录里新建一项、改名、删除一项、建子目录、删子目录、改名覆盖,目录自己的修改时刻与变更时刻每一次都立刻变,新建的那个文件
 *     句柄还开着时就已经变了;原地改写一个文件不动目录的时刻。→ 目录列表缓存、段内快探的前提。
 *   - 时刻粒度在 0.5 毫秒到 1 毫秒出头之间(同一个文件连写 60 次,时刻 58–59 个各不相同,相邻两次最小相差约 0.5 毫秒):目录连改两次
 *     落进同一拍,第二次的时刻就不变。所以目录的 5 秒安静期在 NTFS 上照样要有,一字没改。
 *   - ctime 是变更时刻,不是创建时刻(libuv `fs__stat_handle`:st_ctim ← ChangeTime,创建时刻在 birthtime)。文件被原地改写成同样长度、
 *     再经 Node 的 utimes 把修改时刻拨回去(底层是 SetFileTime,不碰变更时刻),变更时刻照样变、不跟着回去。→ 属性签名对寻常写工具的前提。
 *   - 但不是绝对的:带着写属性权限的调用把四个时刻一并写回(SetFileInformationByHandle 的 FileBasicInfo,备份还原那一类),变更时刻
 *     也回到原值(1226 实测:同长改写再写回之后,文件号、长度、修改时刻、变更时刻与改写前逐位相同)。这样的写者做的同长、且修改时刻
 *     也一并拨回的改写,属性签名看不出来,只有整读拦得住(别的改写由长度、修改时刻说了出来)。Mac 的 APFS 上写不回变更时刻(1226 量过:
 *     utimes 与 setattrlist 四种写法,变更时刻一次都没回到原值),没有这一种。要每次核对都整读,用 `MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD=1`。
 *   - `fs.statfsSync().type` 在 Windows 上恒为 0(libuv `fs__statfs`),没有类型码可比,所以只认文件号。
 *
 * 认错的情形(别的文件系统的文件号高 16 位恰好也不为 0:指向 NTFS 服务器的网络共享、映射成盘符的网络盘——按盘符写的路径认不出它是
 * 网络盘;ReFS 可能也是,没量过):目录时刻其实不动的,新出现的目录项不在记下的列表里,探路径报「without alias」——是报错,
 * 不是读错字节;ctime 其实不随改写动的话,同长、且修改时刻被拨回的改写,属性签名看不出来、沿用读过的旧字节(别的改写由长度、
 * 修改时刻说了出来;原路整读都拦得住)。两种都能用 `MYSTUDIO_WORKFLOW_NTFS_SLOW_PATH=1` 整条关掉。
 */
export function studioWorkflowNtfsFilesystem(platform: NodeJS.Platform, directory: string, ino: bigint): boolean {
  return platform === "win32" && !directory.startsWith("\\\\") && ino >= NTFS_SEQUENCE_NUMBER;
}

/**
 * Which directories a section has found to be on the measured filesystem, each under the identity it
 * answered with. A directory cannot move to another filesystem while it is the same directory, so a
 * section asks once; the answer lives no longer than the section. Another type, and a type that cannot
 * be had, are not remembered: those are asked again every time, and every such answer lists afresh.
 * The value is the type code the directory answered with, or null for one taken as NTFS by its file number.
 */
const measuredFilesystems = new WeakMap<StudioWorkflowDirectoryListings, Map<string, number | null>>();

/**
 * 本段问到的参照卷类型码:每段问一次,段结束随段作废。参照卷读不到、或号码不是正整数时是 null——那这一段里谁都不算在实测文件系统上。
 */
const referenceTypes = new WeakMap<StudioWorkflowDirectoryListings, number | null>();

function measuredFilesystemType(listings: StudioWorkflowDirectoryListings): number | null {
  if (!referenceTypes.has(listings)) {
    let reference: number | null = null;
    try {
      const asked = listings.filesystemType(STUDIO_WORKFLOW_REFERENCE_VOLUME);
      reference = isTypeCode(asked) ? asked : null;
    } catch {
      reference = null;
    }
    referenceTypes.set(listings, reference);
  }
  return referenceTypes.get(listings) ?? null;
}

/**
 * Whether a directory is on the measured filesystem: it answers a type code, a positive integer, and the one
 * the reference volume answered. Another code, none at all or a read that fails is not. On Windows an NTFS
 * directory is taken by its file number first, without asking for a type code (`studioWorkflowNtfsFilesystem`).
 */
function onMeasuredFilesystem(listings: StudioWorkflowDirectoryListings, directory: string, stated: fs.BigIntStats): boolean {
  const key = identity(stated);
  if (measuredFilesystems.get(listings)?.has(key)) return true;
  // Windows 的 NTFS 只看目录自己的文件号,不问类型码(statfs 在 Windows 上恒报 0,问了也只会答「不是」);退路开着时不认。
  if (!studioWorkflowNtfsSlowPath() && studioWorkflowNtfsFilesystem(listings.platform, directory, stated.ino)) {
    let found = measuredFilesystems.get(listings);
    if (!found) { found = new Map(); measuredFilesystems.set(listings, found); }
    found.set(key, null);
    return true;
  }
  let type: number;
  try {
    type = listings.filesystemType(directory);
  } catch {
    return false;
  }
  const measured = measuredFilesystemType(listings);
  if (measured === null || !isTypeCode(type) || type !== measured) return false;
  let found = measuredFilesystems.get(listings);
  if (!found) { found = new Map(); measuredFilesystems.set(listings, found); }
  found.set(key, type);
  return true;
}

/** `segment` must be an entry of `current` under exactly that spelling. `stated` is `current`'s own stat, taken at the moment of this check, when the caller has it already. */
function listed(current: string, segment: string, listings?: StudioWorkflowDirectoryListings, stated?: fs.BigIntStats): boolean {
  if (!listings) return fs.readdirSync(current).includes(segment);
  // Stated now, at the moment the listing would have been read, and before reading it: a listing taken
  // before its identity would outlive a change made in between.
  const parent = stated ?? fs.lstatSync(current, { bigint: true });
  const now = BigInt(Date.now()) * NS_PER_MS;
  // Every way of not being certain lands on the unchanged check: another filesystem, a type code that
  // cannot be had or read, a directory changed too recently, an identity that moved.
  if (!onMeasuredFilesystem(listings, current, parent) || changedRecently(parent.mtimeNs, now) || changedRecently(parent.ctimeNs, now)) {
    return fs.readdirSync(current).includes(segment);
  }
  const key = directoryKey(parent);
  let names = listings.names.get(key);
  if (!names) {
    names = new Set(fs.readdirSync(current));
    listings.names.set(key, names);
  }
  return names.has(segment);
}

/** Exact segments, regular parents and ENOENT only. Never resolves an alias for use. */
function probe(filePath: string, listings?: StudioWorkflowDirectoryListings): fs.BigIntStats | null {
  if (!path.isAbsolute(filePath) || path.resolve(filePath) !== filePath) {
    throw new Error("Read requires a canonical absolute path");
  }
  const root = path.parse(filePath).root;
  const segments = filePath.slice(root.length).split(path.sep).filter(Boolean);
  // Resolving a path resolves every segment of it, and a path with an alias anywhere — a symbolic link, or
  // another spelling of a name on disk — does not resolve to itself. So one resolution of the whole path
  // judges what resolving it at each level judged, without resolving the ancestors over again per level.
  // It is taken at the end for a path that exists, and for the part that exists before answering absent.
  const withoutAlias = (resolved: string): void => {
    if (fs.realpathSync(resolved) !== resolved) throw aliasError(resolved);
  };
  let current = root;
  let last = fs.lstatSync(root, { bigint: true });
  for (const [index, segment] of segments.entries()) {
    if (!last.isDirectory() || last.isSymbolicLink()) throw new Error("Read path requires regular directory parents");
    const next = path.join(current, segment);
    try {
      last = fs.lstatSync(next, { bigint: true });
    } catch (error) {
      if (record(error) && error.code === "ENOENT") { withoutAlias(current); return null; }
      throw error;
    }
    if (!listed(current, segment, listings) || last.isSymbolicLink()) {
      throw aliasError(next);
    }
    // An alias is reported before a parent that is not a directory, as it was when each level was resolved in turn.
    if (index < segments.length - 1 && !last.isDirectory()) { withoutAlias(next); throw new Error("Read path requires regular directory parents"); }
    current = next;
  }
  withoutAlias(current);
  return last;
}

/** lstat 一次;探不到(不在、无权等)交回 null,由随后的全探照原话回答。 */
function statedOrNull(target: string): fs.BigIntStats | null {
  try { return fs.lstatSync(target, { bigint: true }); } catch { return null; }
}

/**
 * 记下 directory 此刻的样子,三个条件都成立才记:目录在,并且全探之前、之后一个样子(全探的当口被换掉就不记,
 * 下一次照旧全探、由它报错);已经安静满 5 秒;在实测文件系统上——别的文件系统每次探都现列目录,记下来不省,反而慢。
 */
function rememberStudioWorkflowSectionDirectory(
  listings: StudioWorkflowDirectoryListings, directory: string, before: fs.BigIntStats | null,
): void {
  if (!before || !quiet(before) || !onMeasuredFilesystem(listings, directory, before)) return;
  const after = statedOrNull(directory);
  if (after && directoryKey(after) === directoryKey(before)) {
    listings.sections.set(directory, { identity: identity(before), key: directoryKey(before) });
  }
}

/**
 * 一个同步段里探一条路径。段里头一回探到某个目录下的路径,或者这个目录已经不是记下的样子:整条路径全探一遍
 * (默认就是 `probe`;调用方也可以交自己的验法,采样器交的是它原先那一套),探过之后把这个目录记下来。
 * 之后探这个目录下的片,目录还是记下的样子并且安静:只 lstat 目录一次、片自己一次——片在,是它自己(不是链接),
 * 名字在目录列表里是精确拼写;哪一样对不上都退回全探。
 * 「这一串祖先不是别名」由段首的全探与段尾的复查(`closeStudioWorkflowSection`)把关:段进行中某一级祖先换成指回原处的
 * 别名,要到段尾才查出,这期间读到的仍是同一批物理文件(片打开之后比身份)。
 */
export function probeStudioWorkflowSectionPath(
  filePath: string,
  listings: StudioWorkflowDirectoryListings,
  resolve: (target: string) => fs.BigIntStats | null = (target) => probe(target, listings),
): fs.BigIntStats | null {
  // 与 `probe` 开头是同一句:动盘之前先看拼写。
  if (!path.isAbsolute(filePath) || path.resolve(filePath) !== filePath) {
    throw new Error("Read requires a canonical absolute path");
  }
  const directory = path.dirname(filePath);
  const remembered = listings.sections.get(directory);
  if (remembered) {
    const stated = statedOrNull(directory);
    if (stated && directoryKey(stated) === remembered.key && quiet(stated)) {
      let stat: fs.BigIntStats;
      try {
        stat = fs.lstatSync(filePath, { bigint: true });
      } catch (error) {
        if (record(error) && error.code === "ENOENT") return null;
        throw error;
      }
      if (!listed(directory, path.basename(filePath), listings, stated) || stat.isSymbolicLink()) {
        throw aliasError(filePath);
      }
      return stat;
    }
    // 不是记下的样子,或者还在安静期内:这份记录作废,下面全探之后再说。
    listings.sections.delete(directory);
  }
  const before = statedOrNull(directory);
  const stat = resolve(filePath);
  rememberStudioWorkflowSectionDirectory(listings, directory, before);
  return stat;
}

/**
 * 段尾。段里记下的每个目录再核一遍:它还得是同一个目录(设备号加 inode),路径上没有别名、拼写精确、父目录都是
 * 常规目录,否则抛——报错与「每个目录各做一次整条路径全探」逐一相同。目录的时刻变了不在此列:那只是目录里多了或少了一项,不是别名。
 * 按目录批量核,检查项一样不少:公共祖先开头、结尾各核一遍(否则每个目录都要把自己的祖先各探一遍);每个目录核一遍自己。
 * 步骤版在每个目录之后 `yield`(1214 让出);同步导出一次跑完,行为不变。
 */
export function* closeStudioWorkflowSectionSteps(listings: StudioWorkflowDirectoryListings): Generator<void, void, void> {
  // 段里记下的目录的公共祖先,不含各目录自己,一直收到文件系统根。次序自根向下,与 probe 逐级行走的次序相同:
  // 否则更上一级出了问题时,先查到的是它下面那一级,报出来的话就不一样了(1214 独立评审第二轮的必改项)。
  const ancestors = new Set<string>();
  const collect = (directory: string): void => {
    const parent = path.dirname(directory);
    if (parent === directory || ancestors.has(parent)) return;
    collect(parent);
    ancestors.add(parent);
  };
  for (const directory of listings.sections.keys()) collect(directory);
  const withoutAlias = (resolved: string): void => {
    if (fs.realpathSync(resolved) !== resolved) throw aliasError(resolved);
  };
  const changed = () => new Error("Read section directory changed before it closed");
  // 不在了:答复照整条路径全探来——它先把存在的那一段解析一遍(有别名报别名),否则答缺席;这里把缺席说成「变了」。
  function absent(target: string): never {
    probe(target, listings);
    throw changed();
  }
  // 祖先:在,是常规目录、不是链接,名字在上一级的目录列表里是精确拼写(查的时候现 lstat 上一级,不用早先的);文件系统根只查是不是目录。
  const requireDirectory = (target: string): void => {
    const stat = statedOrNull(target);
    const parent = path.dirname(target);
    if (!stat) absent(target);
    if (stat.isSymbolicLink() || (parent !== target && !listed(parent, path.basename(target), listings))) throw aliasError(target);
    if (!stat.isDirectory()) throw new Error("Read path requires regular directory parents");
  };
  for (const ancestor of ancestors) { requireDirectory(ancestor); yield; }
  for (const [directory, remembered] of listings.sections) {
    const parent = path.dirname(directory);
    const stat = statedOrNull(directory);
    if (!stat) absent(directory);
    if (stat.isSymbolicLink() || !listed(parent, path.basename(directory), listings)) throw aliasError(directory);
    withoutAlias(directory);
    if (!stat.isDirectory() || identity(stat) !== remembered.identity) throw changed();
    yield;
  }
  for (const ancestor of ancestors) { requireDirectory(ancestor); yield; }
}

/** 同步导出：一次跑完，所有既有调用方（含恢复与断言）行为不变。 */
export function closeStudioWorkflowSection(listings: StudioWorkflowDirectoryListings): void {
  drainStudioWorkflowSteps(closeStudioWorkflowSectionSteps(listings));
}

/** 本进程改了 directory 的目录项之后调:段内不再拿它的记录快探,下一次探到它重新全探。 */
export function invalidateStudioWorkflowSectionDirectory(listings: StudioWorkflowDirectoryListings, directory: string): void {
  listings.sections.delete(directory);
}

/**
 * 属性签名(1214 D):设备号、inode、长度、修改时刻、变更时刻、连接数。代替「再读一遍比摘要」去判一个登记片还是不是读到的那一份。
 * 1213 实测(APFS,`research/investigation-1213/ctime-forgery-test.out`):文件被原地改写成同样长度、再把修改时刻拨回去之后,
 * 身份、长度、修改时刻与原来完全一样,只有变更时刻变了,而且拨不回去。所以变更时刻一定要在里面。
 */
export function studioWorkflowAttributeKey(stat: fs.BigIntStats): string {
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.nlink}`;
}

/** 退路(1214 D):环境量 `MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD=1` 时,每次核对都整读登记片,不拿属性签名代替读。 */
export function studioWorkflowReadEveryShard(): boolean {
  return process.env.MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD === "1";
}

/**
 * stat 是调用方刚探到的一个普通文件的读数,directory 是它所在的目录。回它的属性签名;只在实测的文件系统上给(与段内快探、
 * 记目录同一个判据),退路开着时也不给,目录已经不在了也不给——这几种情形回 null,调用方照旧整读。
 * 目录在不在实测的文件系统上,按目录自己的身份记(一个同步段里每个目录只问一次),所以这里多的一次是 lstat 目录自己:
 * 文件的读数不能拿来当目录的键,那样每个文件都要问一次类型(1214 试验台上一笔保存从约 2.5 万次问到约 8.7 万次,已改)。
 */
export function studioWorkflowFileAttribute(listings: StudioWorkflowDirectoryListings, directory: string, stat: fs.BigIntStats): string | null {
  if (studioWorkflowReadEveryShard()) return null;
  const parent = statedOrNull(directory);
  return parent && onMeasuredFilesystem(listings, directory, parent) ? studioWorkflowAttributeKey(stat) : null;
}

/** 这一条路径上的普通文件此刻的属性签名。路径的别名、拼写照探路径的规矩报;不在、不是普通文件、用不上(见上)回 null。 */
export function probeStudioWorkflowAttribute(target: string, listings: StudioWorkflowDirectoryListings): string | null {
  const stat = probeStudioWorkflowSectionPath(target, listings);
  return stat?.isFile() ? studioWorkflowFileAttribute(listings, path.dirname(target), stat) : null;
}

export { probe as probeStudioWorkflowReadPath };
