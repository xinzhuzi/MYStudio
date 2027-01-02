// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import {
  closeStudioWorkflowSection,
  createStudioWorkflowDirectoryListings,
  invalidateStudioWorkflowSectionDirectory,
  probeStudioWorkflowAttribute,
  probeStudioWorkflowReadPath,
  probeStudioWorkflowSectionPath,
  STUDIO_WORKFLOW_REFERENCE_VOLUME,
  studioWorkflowFileAttribute,
  studioWorkflowReadEveryShard,
} from "./studio-workflow-path-probe";

const fixtures = createStorageTestFixtures();
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

/**
 * `fs.statfsSync(path).type`: APFS 在这台机器上 12-06 报 26、12-19 重启之后报 25(号码每次开机重新分配),exFAT 报 24。
 * 测试自己报,不依赖跑在哪块盘上。产品认的不是号码,是「与参照卷同一个类型」(1220):所以报 26 的段,参照卷也报 26。
 */
const MEASURED_TYPE = 26;
const UNMEASURED_TYPE = 24;
/** 目录安静满 5 秒才记、才用:夹具刚建,把墙钟拨快一小时;真钟上刚建的目录永远不算安静。 */
const pastQuietWindow = () => vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);

/** 一处两层目录:段探的是 `d` 里的片,`p` 是可以被换掉的那一级父目录。 */
function section() {
  const root = fixtures.makeDir("studio-section-probe-");
  const parent = path.join(root, "p");
  const dir = path.join(parent, "d");
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ["a.json", "b.json", "c.json"]) fs.writeFileSync(path.join(dir, name), "{}");
  return { root, parent, dir, file: (name: string) => path.join(dir, name) };
}

/** 透传计数:每一种系统调用依次碰过哪些路径。 */
function watch() {
  const calls: Record<"lstat" | "realpath" | "readdir", string[]> = { lstat: [], realpath: [], readdir: [] };
  const lstat = fs.lstatSync;
  const realpathSync: (target: fs.PathLike) => string = fs.realpathSync;
  const readdir = fs.readdirSync;
  vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
    calls.lstat.push(String(args[0]));
    return lstat(...args);
  });
  vi.spyOn(fs, "realpathSync").mockImplementation(((...args: Parameters<typeof fs.realpathSync>) => {
    calls.realpath.push(String(args[0]));
    return realpathSync(args[0]);
  }) as unknown as typeof fs.realpathSync);
  vi.spyOn(fs, "readdirSync").mockImplementation(((target: fs.PathLike) => {
    calls.readdir.push(String(target));
    return readdir(target);
  }) as unknown as typeof fs.readdirSync);
  return { ...calls, clear: () => { for (const list of Object.values(calls)) list.length = 0; } };
}

/** 让 target 这个目录再应答时,某个字段不是原来那个:盘上什么都不变,如同被换掉或改动过的目录那样。要在 `watch()` 之后调。字段是 `directoryKey` 信的那几样。 */
function restate(target: string, field: "dev" | "ino" | "size" | "mtimeNs" | "ctimeNs") {
  const spy = vi.mocked(fs.lstatSync);
  const previous = spy.getMockImplementation() as unknown as (...args: Parameters<typeof fs.lstatSync>) => fs.BigIntStats;
  spy.mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
    const stat = previous(...args);
    return args[0] === target
      ? Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { [field]: stat[field] + 1n })
      : stat;
  });
}

/** 试一次,交回它的结果作一句话:报了什么错,答了缺席,还是答了一个目录项。 */
function outcome(attempt: () => fs.BigIntStats | null): string {
  try { const stat = attempt(); return stat === null ? "absent" : `stat ${stat.ino} ${stat.isDirectory()}`; }
  catch (error) { return String(error); }
}

/** 报实测类型码的段,顺手记下它问过哪些目录(参照卷那一次不算:它每段只问一次,与目录无关)。
 *  平台一律给成 macOS:本文件测的是类型码那条判据和它上面的快路径;真 Windows 上 NTFS 按文件号认、不看类型码(1226),
 *  让它先答,「问过类型码几次」这类的断言就不成立了。那一支的用例在 studio-workflow-ntfs.test.ts。 */
function measuredListings(asked: string[] = []) {
  return createStudioWorkflowDirectoryListings((directory) => {
    if (directory !== STUDIO_WORKFLOW_REFERENCE_VOLUME) asked.push(directory);
    return MEASURED_TYPE;
  }, "darwin");
}

/** 报没实测过的类型码的段,参照卷照旧报 26。处处都报 24 的话,按「与参照卷同一个类型」就成了「24 才是实测的」。 */
function unmeasuredListings(asked: string[] = []) {
  return createStudioWorkflowDirectoryListings((directory) => {
    if (directory !== STUDIO_WORKFLOW_REFERENCE_VOLUME) asked.push(directory);
    return directory === STUDIO_WORKFLOW_REFERENCE_VOLUME ? MEASURED_TYPE : UNMEASURED_TYPE;
  }, "darwin");
}

const ino = (target: string) => fs.lstatSync(target, { bigint: true }).ino;

describe("a synchronous section probes each directory whole once, then only the entry itself", { timeout: 15_000 }, () => {
  it("resolves the path and asks the filesystem type of every level once, however many entries are probed through the directory", () => {
    const f = section(); pastQuietWindow();
    const asked: string[] = [];
    const listings = measuredListings(asked);
    const calls = watch();
    const levels = f.file("a.json").split(path.sep).filter(Boolean).length;
    for (const name of ["a.json", "b.json", "c.json", "a.json", "b.json", "c.json"]) {
      expect(probeStudioWorkflowSectionPath(f.file(name), listings)?.isFile()).toBe(true);
    }
    // 整条路径只在头一探解析一次;每一级目录的类型只问一次,与不带段的全探一样。
    expect(calls.realpath).toEqual([f.file("a.json")]);
    expect(asked).toHaveLength(levels);
    expect(new Set(asked).size).toBe(levels);
  });

  it("lstats the directory and the entry only on a later probe: no resolution, no listing, no type asked", () => {
    const f = section(); pastQuietWindow();
    const asked: string[] = [];
    const listings = measuredListings(asked);
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const expected = ino(f.file("b.json"));
    const askedSoFar = asked.length;
    const calls = watch();
    const stat = probeStudioWorkflowSectionPath(f.file("b.json"), listings);
    expect(stat?.isFile()).toBe(true);
    expect(stat?.ino).toBe(expected);
    expect(calls.lstat).toEqual([f.dir, f.file("b.json")]);
    expect(calls.realpath).toEqual([]);
    expect(calls.readdir).toEqual([]);
    expect(asked).toHaveLength(askedSoFar);
  });

  it("answers absent for an entry that is not there, lstatting the directory and that entry only", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const calls = watch();
    expect(probeStudioWorkflowSectionPath(f.file("missing.json"), listings)).toBeNull();
    const quick = [...calls.lstat];
    expect(quick).toEqual([f.dir, f.file("missing.json")]);
    expect(calls.realpath).toEqual([]);
    // 与不带段的整条路径全探同一个答复。
    expect(probeStudioWorkflowReadPath(f.file("missing.json"))).toBeNull();
  });

  it("answers a later entry that appeared after the directory was remembered, listing the directory afresh to do so", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings)?.isFile()).toBe(true);
    // 真钟上这一步会让目录不再安静、退回全探;墙钟拨快之后靠的是「样子变了」:大小与两个时刻都动了。
    fs.writeFileSync(f.file("new.json"), "{}");
    const calls = watch();
    expect(probeStudioWorkflowSectionPath(f.file("new.json"), listings)?.isFile()).toBe(true);
    expect(calls.realpath).toEqual([f.file("new.json")]);
  });

  it.each(["dev", "ino", "size", "mtimeNs", "ctimeNs"] as const)("resolves the whole path again when the directory's %s is not what it was remembered", (field) => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const calls = watch();
    restate(f.dir, field);
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(calls.realpath).toEqual([f.file("b.json")]);
  });

  it("does not use a directory inside its quiet window: every probe through it resolves the whole path", () => {
    const f = section();
    // 真钟:目录刚建。
    const listings = measuredListings();
    const calls = watch();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    probeStudioWorkflowSectionPath(f.file("b.json"), listings);
    expect(calls.realpath).toEqual([f.file("a.json"), f.file("b.json")]);
  });

  it("does not remember a directory on a filesystem that was not measured, and resolves every probe through it", () => {
    const f = section(); pastQuietWindow();
    const listings = unmeasuredListings();
    const calls = watch();
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings)?.isFile()).toBe(true);
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(calls.realpath).toEqual([f.file("a.json"), f.file("b.json")]);
    expect(() => closeStudioWorkflowSection(listings)).not.toThrow();
    expect(calls.realpath).toEqual([f.file("a.json"), f.file("b.json")]);
  });

  it("remembers nothing of another section", () => {
    const f = section(); pastQuietWindow();
    probeStudioWorkflowSectionPath(f.file("a.json"), measuredListings());
    const calls = watch();
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), measuredListings())?.isFile()).toBe(true);
    expect(calls.realpath).toEqual([f.file("a.json")]);
  });

  it("resolves by the caller's own standard when the quick probe does not apply, and not again for the entries after the first", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    const lstat = fs.lstatSync;
    const resolve = vi.fn((target: string) => lstat(target, { bigint: true }));
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings, resolve)?.isFile()).toBe(true);
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings, resolve)?.isFile()).toBe(true);
    expect(resolve.mock.calls).toEqual([[f.file("a.json")]]);
  });

  it("remembers a directory whose first entry was answered absent, and answers absent again without resolving", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    expect(probeStudioWorkflowSectionPath(f.file("missing.json"), listings)).toBeNull();
    const resolve = vi.fn(() => { throw new Error("the whole path must not be resolved again"); });
    expect(probeStudioWorkflowSectionPath(f.file("also-missing.json"), listings, resolve)).toBeNull();
    expect(resolve).not.toHaveBeenCalled();
  });

  it("does not remember a directory that was swapped while its first path was being resolved whole", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    const elsewhere = path.join(f.root, "elsewhere");
    fs.mkdirSync(path.join(elsewhere, "d"), { recursive: true });
    for (const name of ["a.json", "b.json", "c.json"]) fs.writeFileSync(path.join(elsewhere, "d", name), "{}");
    const lstat = fs.lstatSync;
    // 全探的当口(验完这一串祖先、还没记下目录之间),上一级被换成指向别处的链接:链接那头的目录里也有同名文件。
    const resolve = vi.fn((target: string) => {
      if (resolve.mock.calls.length === 1) {
        fs.renameSync(f.parent, path.join(f.root, "moved-p"));
        fs.symlinkSync(elsewhere, f.parent, "dir");
      }
      return lstat(target, { bigint: true });
    });
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings, resolve)?.isFile()).toBe(true);
    // 记下来的不能是链接那头的目录:下一探照旧交给调用方的验法,由它(整条路径的全探)去发现别名。
    probeStudioWorkflowSectionPath(f.file("b.json"), listings, resolve);
    expect(resolve.mock.calls).toEqual([[f.file("a.json")], [f.file("b.json")]]);
  });

  it("rejects a non-canonical path before touching the disk, with the whole-path probe's own words", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    const calls = watch();
    for (const spelling of [`${f.dir}${path.sep}.${path.sep}b.json`, `.${path.sep}${f.file("b.json")}`]) {
      expect(outcome(() => probeStudioWorkflowSectionPath(spelling, listings))).toBe(outcome(() => probeStudioWorkflowReadPath(spelling)));
      expect(outcome(() => probeStudioWorkflowSectionPath(spelling, listings))).toBe("Error: Read requires a canonical absolute path");
    }
    expect(calls.lstat).toEqual([]);
  });
});

describe("within a section the quick probe answers as the whole-path probe does, entry by entry", { timeout: 15_000 }, () => {
  it("rejects an entry that is a symbolic link", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    // 链接在记目录之前就在:目录的样子没变,这一探走的是快路,判定由快路自己给出。
    fs.symlinkSync(f.file("a.json"), f.file("link.json"));
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const whole = outcome(() => probeStudioWorkflowReadPath(f.file("link.json")));
    expect(whole).toBe(`Error: Read requires canonical path segments, without alias: ${f.file("link.json")} → ${f.file("a.json")}`);
    const calls = watch();
    expect(outcome(() => probeStudioWorkflowSectionPath(f.file("link.json"), listings))).toBe(whole);
    // 目录的样子没变,这一探没有退回全探:判定是快路自己给的。
    expect(calls.realpath).toEqual([]);
  });

  it("answers a directory in place of a file with its own stat", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    fs.mkdirSync(f.file("folder.json"));
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const whole = outcome(() => probeStudioWorkflowReadPath(f.file("folder.json")));
    const calls = watch();
    expect(outcome(() => probeStudioWorkflowSectionPath(f.file("folder.json"), listings))).toBe(whole);
    expect(calls.realpath).toEqual([]);
    expect(whole).toBe(`stat ${ino(f.file("folder.json"))} true`);
  });

  it("falls back to the whole path, which reports the alias, when a parent is swapped for a link to somewhere else", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings)?.isFile()).toBe(true);
    const elsewhere = path.join(f.root, "elsewhere");
    fs.mkdirSync(path.join(elsewhere, "d"), { recursive: true });
    for (const name of ["a.json", "b.json", "c.json"]) fs.writeFileSync(path.join(elsewhere, "d", name), "{}");
    fs.renameSync(f.parent, path.join(f.root, "moved-p"));
    fs.symlinkSync(elsewhere, f.parent, "dir");
    const whole = outcome(() => probeStudioWorkflowReadPath(f.file("b.json")));
    expect(whole).toBe(`Error: Read requires canonical path segments, without alias: ${f.parent} → ${path.join(f.root, "elsewhere")}`);
    const calls = watch();
    expect(outcome(() => probeStudioWorkflowSectionPath(f.file("b.json"), listings))).toBe(whole);
    // 换过去的是别处的目录:片所在目录的身份对不上,这一探退回了全探,逐级 lstat 到被换掉的那一级,由它报出别名
    // (还没走到解析整条路径那一步)。
    expect(calls.lstat).toContain(f.parent);
    expect(calls.realpath).toEqual([]);
  });

  it("still reads the same physical entries while a parent is a link back to its own place, and says so when the section closes", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings)?.isFile()).toBe(true);
    // 纯别名:`p` 现在是指向原来那个目录的链接。读到的仍是同一批物理文件;差别只在「这一串不是别名」要到段尾才查出来。
    const moved = path.join(f.root, "moved-p");
    fs.renameSync(f.parent, moved);
    fs.symlinkSync(moved, f.parent, "dir");
    const calls = watch();
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.ino).toBe(ino(path.join(moved, "d", "b.json")));
    expect(calls.realpath).toEqual([]);
    expect(outcome(() => probeStudioWorkflowReadPath(f.file("b.json")))).toBe(`Error: Read requires canonical path segments, without alias: ${f.parent} → ${moved}`);
    expect(outcome(() => { closeStudioWorkflowSection(listings); return null; })).toBe(`Error: Read requires canonical path segments, without alias: ${f.parent} → ${moved}`);
  });

  it("says so when the section closes, with the whole-path probe's words, if a parent was renamed under another spelling", (ctx) => {
    const f = section();
    // 只有不分大小写的卷上,改了拼写的那一级才还找得到。
    const spelling = fixtures.makeDir("studio-section-spelling-");
    fs.writeFileSync(path.join(spelling, "Spelling.json"), "{}");
    const insensitive = fs.existsSync(path.join(spelling, "SPELLING.JSON"));
    fs.rmSync(spelling, { recursive: true, force: true });
    if (!insensitive) { ctx.skip(); return; }
    pastQuietWindow();
    const listings = measuredListings();
    expect(probeStudioWorkflowSectionPath(f.file("a.json"), listings)?.isFile()).toBe(true);
    fs.renameSync(f.parent, path.join(f.root, "P"));
    // 这一项自己还读得到:目录还是原来那个;到段尾,整条路径的全探才发现拼写对不上。
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    // 1231:报错点名——给的路径,与它在盘上实际的拼写。
    expect(() => closeStudioWorkflowSection(listings)).toThrow(`Read requires canonical path segments, without alias: ${f.parent} → ${path.join(f.root, "P")}`);
  });
});

describe("closing a section", { timeout: 15_000 }, () => {
  /** `p` 下 count 个并列的子目录,各放两片;`through(listings, howMany)` 把前 howMany 个目录的两片都探过这一段。 */
  function siblings(count: number) {
    const f = section(); pastQuietWindow();
    const dirs: string[] = [];
    for (let index = 1; index <= count; index += 1) {
      const dir = path.join(f.parent, `d${index}`);
      fs.mkdirSync(dir);
      for (const name of ["a.json", "b.json"]) fs.writeFileSync(path.join(dir, name), "{}");
      dirs.push(dir);
    }
    const through = (listings: ReturnType<typeof measuredListings>, howMany: number) => {
      for (const dir of dirs.slice(0, howMany)) for (const name of ["a.json", "b.json"]) probeStudioWorkflowSectionPath(path.join(dir, name), listings);
    };
    return { ...f, dirs, through };
  }
  const times = (targets: string[], target: string) => targets.filter((entry) => entry === target).length;

  it("resolves every directory the section probed through, once each", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    for (const name of ["a.json", "b.json", "c.json"]) probeStudioWorkflowSectionPath(f.file(name), listings);
    const calls = watch();
    closeStudioWorkflowSection(listings);
    expect(calls.realpath).toEqual([f.dir]);
  });

  it("checks the ancestors shared by the recorded directories a fixed number of times, however many directories the section recorded", () => {
    // 同一处、同一批公共祖先:一段只记一个目录,另一段记六个。
    const f = siblings(6);
    const one = measuredListings(); f.through(one, 1);
    const six = measuredListings(); f.through(six, 6);
    const calls = watch();
    closeStudioWorkflowSection(one);
    const single = calls.lstat.length;
    closeStudioWorkflowSection(six);
    // 两段在同一处、同一批祖先:记六个目录的那一段收尾,只比记一个目录的那一段多十次 lstat——
    // 每个目录 lstat 自己一次、查拼写时 lstat 它的上一级一次。公共祖先的次数不随目录数长。
    expect(calls.lstat.length).toBe(single * 2 + 5 * 2);
    const sixths = calls.lstat.slice(single);
    for (let ancestor = path.dirname(f.dirs[0]); ; ancestor = path.dirname(ancestor)) {
      // 公共祖先开头一遍、结尾一遍,每遍 lstat 自己一次、查拼写时 lstat 它的上一级一次:至多 4 次。
      // 记下目录的直接上级另算:每个子目录查拼写时照规矩现 lstat 它一次(与逐目录全探同一时刻取),所以是 2 + 子目录数。
      expect(times(sixths, ancestor)).toBe(ancestor === f.parent ? 2 + f.dirs.length : 4);
      if (path.dirname(ancestor) === ancestor) break;
    }
    for (const dir of f.dirs) {
      expect(times(sixths, dir)).toBe(1);
      expect(times(calls.realpath.slice(1), dir)).toBe(1);
    }
  });

  /** 段尾的答复;别名那两行点名给的路径与它实际指向的路径(1231),所以要等夹具建好才算得出。 */
  const ALIAS = "Error: Read requires canonical path segments, without alias";
  it.each([
    ["a link to somewhere else", (f: ReturnType<typeof section>) => {
      const elsewhere = path.join(f.root, "elsewhere");
      fs.mkdirSync(path.join(elsewhere, "d"), { recursive: true });
      for (const name of ["a.json", "b.json", "c.json"]) fs.writeFileSync(path.join(elsewhere, "d", name), "{}");
      fs.renameSync(f.parent, path.join(f.root, "moved-p"));
      fs.symlinkSync(elsewhere, f.parent, "dir");
    }, (f: ReturnType<typeof section>) => `${ALIAS}: ${f.parent} → ${path.join(f.root, "elsewhere")}`],
    ["a link back to its own place", (f: ReturnType<typeof section>) => {
      const moved = path.join(f.root, "moved-p");
      fs.renameSync(f.parent, moved);
      fs.symlinkSync(moved, f.parent, "dir");
    }, (f: ReturnType<typeof section>) => `${ALIAS}: ${f.parent} → ${path.join(f.root, "moved-p")}`],
    ["a regular file in its place", (f: ReturnType<typeof section>) => {
      fs.renameSync(f.parent, path.join(f.root, "moved-p"));
      fs.writeFileSync(f.parent, "not a directory");
    }, () => "Error: Read path requires regular directory parents"],
    ["gone", (f: ReturnType<typeof section>) => {
      fs.renameSync(f.parent, path.join(f.root, "moved-p"));
    }, () => "Error: Read section directory changed before it closed"],
  ])("reports a parent that became %s with the whole-path probe's own words, as each directory's whole probe did", (_label, damage, words) => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    damage(f);
    // 逐目录各做一次全探时的答复,就是段尾的答复。
    const expected = words(f);
    const perDirectory = outcome(() => probeStudioWorkflowReadPath(f.dir)).replace(/^absent$/, "Error: Read section directory changed before it closed");
    expect(perDirectory).toBe(expected);
    expect(outcome(() => { closeStudioWorkflowSection(listings); return null; })).toBe(expected);
  });

  it("reports a recorded directory that became a regular file as having changed", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    fs.renameSync(f.dir, path.join(f.parent, "old-d"));
    fs.writeFileSync(f.dir, "not a directory");
    expect(outcome(() => { closeStudioWorkflowSection(listings); return null; })).toBe("Error: Read section directory changed before it closed");
  });

  /** 更深的一处:`<夹>/x/y/d/`,片在 d 里,x 里也放两片。`alsoX` 为真时 x 里的片也探过(于是 x 自己也是记下的目录)。 */
  function deep(alsoX = false) {
    const root = fixtures.makeDir("studio-section-deep-");
    const x = path.join(root, "x");
    const y = path.join(x, "y");
    const dir = path.join(y, "d");
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ["a.json", "b.json"]) {
      fs.writeFileSync(path.join(dir, name), "{}");
      fs.writeFileSync(path.join(x, name), "{}");
    }
    pastQuietWindow();
    const listings = measuredListings();
    for (const name of ["a.json", "b.json"]) {
      probeStudioWorkflowSectionPath(path.join(dir, name), listings);
      if (alsoX) probeStudioWorkflowSectionPath(path.join(x, name), listings);
    }
    return { root, x, y, dir, listings };
  }

  // 1214 独立评审第二轮必改项:段尾核公共祖先要自根向下走,与逐目录全探的行走次序相同,否则更上一级出问题时报错的话术不一样。
  it.each([
    ["gone, two levels above", (f: ReturnType<typeof deep>) => { fs.renameSync(f.x, `${f.x}-moved`); }, false,
      "Error: Read section directory changed before it closed"],
    ["a regular file, two levels above", (f: ReturnType<typeof deep>) => { fs.renameSync(f.x, `${f.x}-moved`); fs.writeFileSync(f.x, "not a directory"); }, false,
      "Error: Read path requires regular directory parents"],
    ["gone, between two recorded directories", (f: ReturnType<typeof deep>) => { fs.renameSync(f.y, `${f.y}-moved`); }, true,
      "Error: Read section directory changed before it closed"],
  ])("reports an ancestor %s with the whole-path probe's own words", (_label, damage, alsoX, expected) => {
    const f = deep(alsoX);
    damage(f);
    // 最深那个记下的目录,逐目录各做一次全探时的答复就是段尾的答复。
    const perDirectory = outcome(() => probeStudioWorkflowReadPath(f.dir)).replace(/^absent$/, "Error: Read section directory changed before it closed");
    expect(perDirectory).toBe(expected);
    expect(outcome(() => { closeStudioWorkflowSection(f.listings); return null; })).toBe(expected);
  });

  it("reports a recorded directory whose parent went away between the ancestors' first pass and its own check as having changed", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const lstat = fs.lstatSync;
    let done = false;
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      if (!done && args[0] === f.dir) { done = true; fs.renameSync(f.parent, path.join(f.root, "moved-p")); }
      return lstat(...args);
    });
    expect(outcome(() => { closeStudioWorkflowSection(listings); return null; })).toBe("Error: Read section directory changed before it closed");
  });

  /** 段尾头一回 lstat target 的那一刻(公共祖先已经核过一遍、正要核各目录自己)做一次 action;只做一次。 */
  function betweenAncestorPasses(target: string, action: () => void) {
    const lstat = fs.lstatSync;
    let done = false;
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      if (!done && args[0] === target) { done = true; action(); }
      return lstat(...args);
    });
  }

  it("resolves each recorded directory's whole path at the close: a parent that is a link back to its own place while the directories are checked is reported", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const moved = path.join(f.root, "moved-p");
    // 祖先核过第一遍之后,上一级变成指回原处的纯别名。能查出它的只有每个目录自己那次解析:查目录自己的拼写时会 lstat 上一级一次
    // (那一次它还是链接),解析紧跟着就抛了。下面那个「第二次 lstat 上一级时还原链接」的钩子因此永远轮不到——它是金丝雀:
    // 查出点要是挪到了别处(比如挪到结尾那遍祖先),链接就会在那一刻被还原,那一遍什么也看不见,这条测试就红了。
    const lstat = fs.lstatSync;
    let swapped = false;
    let seen = 0;
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      if (!swapped && args[0] === f.dir) {
        swapped = true;
        fs.renameSync(f.parent, moved);
        fs.symlinkSync(moved, f.parent, "dir");
      } else if (swapped && args[0] === f.parent && ++seen === 2) {
        fs.rmSync(f.parent);
        fs.renameSync(moved, f.parent);
      }
      return lstat(...args);
    });
    expect(outcome(() => { closeStudioWorkflowSection(listings); return null; })).toBe(`Error: Read requires canonical path segments, without alias: ${f.dir} → ${path.join(moved, "d")}`);
    // 链接是查目录自己那一步查出来的:结尾那遍祖先还没轮到,链接还原封不动。
    expect(lstat(f.parent).isSymbolicLink()).toBe(true);
  });

  it("checks the ancestors once more after the directories: a parent renamed under another spelling in between is reported", (ctx) => {
    const f = section();
    const spelling = fixtures.makeDir("studio-section-spelling-");
    fs.writeFileSync(path.join(spelling, "Spelling.json"), "{}");
    const insensitive = fs.existsSync(path.join(spelling, "SPELLING.JSON"));
    fs.rmSync(spelling, { recursive: true, force: true });
    if (!insensitive) { ctx.skip(); return; }
    pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    // 祖先核过第一遍之后,上一级改成另一个拼写。查目录自己的名字时它在(大小写不分的卷上照样找得到),
    // 整条路径也解析得回自己;能查出拼写的只有结尾那一遍祖先。
    betweenAncestorPasses(f.dir, () => { fs.renameSync(f.parent, path.join(f.root, "P")); });
    expect(outcome(() => { closeStudioWorkflowSection(listings); return null; })).toBe(`Error: Read requires canonical path segments, without alias: ${f.parent} → ${path.join(f.root, "P")}`);
  });

  it("names a recorded directory that became an alias while the section was closing, with the whole-path probe's own words", () => {
    // 0102 R9:目录自己那一步的点名(此前没有用例走到)。公共祖先核过一遍之后、正要核各目录自己时,目录被换成指回原处的链接:
    // 祖先那两遍都看不见它,查出来的是目录自己那一步。
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    const moved = path.join(f.parent, "moved-d");
    betweenAncestorPasses(f.dir, () => { fs.renameSync(f.dir, moved); fs.symlinkSync(moved, f.dir, "dir"); });
    expect(outcome(() => { closeStudioWorkflowSection(listings); return null; })).toBe(`${ALIAS}: ${f.dir} → ${moved}`);
  });

  it("accepts a directory that only gained an entry after its last probe", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    fs.writeFileSync(f.file("new.json"), "{}");
    // 目录里多了一项不是别名:别的程序放进来一个文件,不该让这一段失败。
    expect(() => closeStudioWorkflowSection(listings)).not.toThrow();
  });

  it("rejects a directory that was replaced by another of the same name", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    fs.renameSync(f.dir, path.join(f.parent, "old-d"));
    fs.mkdirSync(f.dir);
    fs.writeFileSync(f.file("a.json"), "{}");
    expect(() => closeStudioWorkflowSection(listings)).toThrow("Read section directory changed before it closed");
  });

  it("rejects a directory that is gone", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    fs.renameSync(f.dir, path.join(f.parent, "old-d"));
    expect(() => closeStudioWorkflowSection(listings)).toThrow("Read section directory changed before it closed");
  });

  it("does nothing for a directory whose record was invalidated, and resolves the whole path on the next probe through it", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    probeStudioWorkflowSectionPath(f.file("a.json"), listings);
    invalidateStudioWorkflowSectionDirectory(listings, f.dir);
    const calls = watch();
    closeStudioWorkflowSection(listings);
    expect(calls.realpath).toEqual([]);
    expect(probeStudioWorkflowSectionPath(f.file("b.json"), listings)?.isFile()).toBe(true);
    expect(calls.realpath).toEqual([f.file("b.json")]);
  });
});

describe("a file's attribute signature (1214 D): its directory's filesystem type is asked once per section, however many files are asked", { timeout: 15_000 }, () => {
  /** 设备号、文件号、长度、两个纳秒时刻(16 位以上:截断出来的毫秒整数只有 13 位)、连接数。 */
  const SIGNATURE = /^\d+:\d+:\d+:\d{16,}:\d{16,}:1$/;

  it("asks the type of the directory once for three files in it", () => {
    const f = section();
    const asked: string[] = [];
    const listings = measuredListings(asked);
    const signatures = ["a.json", "b.json", "c.json"].map((name) => studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file(name), { bigint: true })));
    for (const signature of signatures) expect(signature).toMatch(SIGNATURE);
    // 问的是目录自己,按目录的身份记:一个同步段里每个目录只问一次。拿文件的读数当键的话,每个文件都要问一次。
    expect(asked).toEqual([f.dir]);
  });

  it("asks again once the directory is another directory under the same name", () => {
    const f = section();
    const asked: string[] = [];
    const listings = measuredListings(asked);
    studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }));
    fs.renameSync(f.dir, `${f.dir}-old`);
    fs.mkdirSync(f.dir);
    fs.writeFileSync(f.file("b.json"), "{}");
    studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("b.json"), { bigint: true }));
    expect(asked).toEqual([f.dir, f.dir]);
  });

  it("answers null on a filesystem that was not measured, asking that one again every time", () => {
    const f = section();
    const asked: string[] = [];
    const listings = unmeasuredListings(asked);
    expect(studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }))).toBeNull();
    expect(studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("b.json"), { bigint: true }))).toBeNull();
    expect(asked).toEqual([f.dir, f.dir]);
  });

  it("answers null and asks nothing while MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD=1 is set, and a signature again once it is gone", () => {
    vi.stubEnv("MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD", "1");
    const f = section();
    const asked: string[] = [];
    const listings = measuredListings(asked);
    expect(studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }))).toBeNull();
    // 这一步不问文件系统类型(探路径自己问的那几次不算在这里)。
    expect(asked).toEqual([]);
    expect(probeStudioWorkflowAttribute(f.file("a.json"), listings)).toBeNull();
    vi.stubEnv("MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD", "");
    expect(studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }))).toMatch(SIGNATURE);
  });

  it("answers null when the directory is not there", () => {
    const f = section();
    const stat = fs.lstatSync(f.file("a.json"), { bigint: true });
    for (const name of ["a.json", "b.json", "c.json"]) fs.rmSync(f.file(name));
    fs.rmdirSync(f.dir);
    expect(studioWorkflowFileAttribute(measuredListings(), f.dir, stat)).toBeNull();
  });

  describe("the measured filesystem is the one the reference volume is on, whatever number this boot gave it (1220)", () => {
    /** 参照卷报 reference,别的目录回答 code;顺手记下问过哪些目录。平台给成 macOS:这一组说的是类型码那条判据,
     *  Windows 上按文件号认 NTFS 的那一支不参与(它的用例在 studio-workflow-ntfs.test.ts)。 */
    const answering = (code: number, reference: number, asked: string[] = []) =>
      createStudioWorkflowDirectoryListings((directory) => {
        asked.push(directory);
        return directory === STUDIO_WORKFLOW_REFERENCE_VOLUME ? reference : code;
      }, "darwin");
    const signature = (listings: Parameters<typeof studioWorkflowFileAttribute>[0], f = section()) =>
      studioWorkflowFileAttribute(listings, f.dir, fs.lstatSync(f.file("a.json"), { bigint: true }));

    it.each([25, 26, 31])("a directory answering the reference volume's own code (%i) is on it", (code) => {
      // 26 是这台机器 12-06、12-14 两次开机的 APFS,25 是 12-19 重启之后的:号码每次开机重新分配,写死哪个都会在另一次开机后落空。
      expect(signature(answering(code, code))).toMatch(SIGNATURE);
    });

    it.each([[26, 25], [24, 25], [25, 26]])("a directory answering %i while the reference volume answers %i is not, the once hard-coded 26 included", (code, reference) => {
      expect(signature(answering(code, reference))).toBeNull();
    });

    it.each([["0, what libuv reports on Windows", 0], ["undefined", undefined], ["NaN", Number.NaN]] as const)(
      "no code to go by (%s): nothing is measured, though directory and reference volume answer alike", (_label, code) => {
        expect(signature(createStudioWorkflowDirectoryListings(() => code as number, "darwin"))).toBeNull();
      });

    it("a reference volume that cannot be read leaves nothing measured", () => {
      const listings = createStudioWorkflowDirectoryListings((directory) => {
        if (directory === STUDIO_WORKFLOW_REFERENCE_VOLUME) throw Object.assign(new Error("no such volume"), { code: "ENOENT" });
        return MEASURED_TYPE;
      }, "darwin");
      expect(signature(listings)).toBeNull();
    });

    it("asks the reference volume once per section, not once per directory", () => {
      const asked: string[] = [];
      const listings = answering(25, 25, asked);
      expect(signature(listings)).toMatch(SIGNATURE);
      expect(signature(listings)).toMatch(SIGNATURE);
      // 参照卷一次,两个目录各一次。
      expect(asked.filter((directory) => directory === STUDIO_WORKFLOW_REFERENCE_VOLUME)).toHaveLength(1);
      expect(new Set(asked).size).toBe(3);
    });
  });

  it("studioWorkflowReadEveryShard reads the variable every time it is asked", () => {
    expect(studioWorkflowReadEveryShard()).toBe(false);
    vi.stubEnv("MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD", "1");
    expect(studioWorkflowReadEveryShard()).toBe(true);
    vi.stubEnv("MYSTUDIO_WORKFLOW_SAVE_READ_EVERY_SHARD", "0");
    expect(studioWorkflowReadEveryShard()).toBe(false);
  });

  it("probeStudioWorkflowAttribute: a regular file's signature on the path's own terms; absent or a directory answer null, a link is rejected", () => {
    const f = section(); pastQuietWindow();
    const listings = measuredListings();
    expect(probeStudioWorkflowAttribute(f.file("a.json"), listings)).toMatch(SIGNATURE);
    expect(probeStudioWorkflowAttribute(f.file("none.json"), listings)).toBeNull();
    expect(probeStudioWorkflowAttribute(f.dir, listings)).toBeNull();
    fs.symlinkSync(f.file("a.json"), f.file("link.json"));
    expect(() => probeStudioWorkflowAttribute(f.file("link.json"), listings)).toThrow(/without alias/);
  });
});

describe("an alias is rejected by name: the path as given, and the path it resolves to (1231)", { timeout: 15_000 }, () => {
  const ALIAS = "Error: Read requires canonical path segments, without alias";

  it("names a real alias of this machine, /tmp, and where it resolves to", (ctx) => {
    // 1231 事故:自动化夹具把项目位置写成了 /tmp/…,守卫拒读,却不说是哪条路径、指向哪里。
    let real: string;
    try { real = fs.realpathSync.native("/tmp"); } catch { ctx.skip(); return; }
    if (!fs.lstatSync("/tmp").isSymbolicLink() || real === "/tmp") { ctx.skip(); return; }
    expect(outcome(() => probeStudioWorkflowReadPath("/tmp"))).toBe(`${ALIAS}: /tmp → ${real}`);
  });

  it("names a link made for the test and what it points to; a dangling link, by where it points", () => {
    const root = fixtures.makeDir("studio-alias-named-");
    const real = path.join(root, "real");
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, "a.json"), "{}");
    const link = path.join(root, "link");
    fs.symlinkSync(real, link, "dir");
    // 走到链接那一级就拒:点名的是那一级给的路径,与它实际指向的目录。
    expect(outcome(() => probeStudioWorkflowReadPath(path.join(link, "a.json")))).toBe(`${ALIAS}: ${link} → ${real}`);
    // 断掉的链接:整条路径解析不出来,退一步写链接指向的地方。
    const dangling = path.join(root, "dangling");
    fs.symlinkSync(path.join(root, "gone"), dangling, "dir");
    expect(outcome(() => probeStudioWorkflowReadPath(dangling))).toBe(`${ALIAS}: ${dangling} → ${path.join(root, "gone")}`);
  });

  it("names the spelling on disk when the path is given under another one", (ctx) => {
    // 只有不分大小写的卷上,另一个拼写才找得到。
    const root = fixtures.makeDir("studio-alias-spelled-");
    fs.writeFileSync(path.join(root, "Spelling.json"), "{}");
    const given = path.join(root, "SPELLING.JSON");
    if (!fs.existsSync(given)) { ctx.skip(); return; }
    expect(outcome(() => probeStudioWorkflowReadPath(given))).toBe(`${ALIAS}: ${given} → ${path.join(root, "Spelling.json")}`);
  });

  it("names the directory that became an alias while a missing entry was being looked up, with the whole-path probe's own words", () => {
    // 0102 R9:整条路径全探结尾那次解析的点名(此前没有用例走到)。逐级 lstat 过了之后、探不在的那一项时,上一级恰好被换成
    // 指回原处的链接(竞态):逐级 lstat 查不出来,查出来的是「答缺席之前先把存在的那一段解析一遍」那一步。
    const f = section();
    const moved = path.join(f.root, "moved-p");
    const lstat = fs.lstatSync;
    let swapped = false;
    vi.spyOn(fs, "lstatSync").mockImplementation((...args: Parameters<typeof fs.lstatSync>) => {
      if (!swapped && args[0] === f.file("missing.json")) {
        swapped = true;
        fs.renameSync(f.parent, moved);
        fs.symlinkSync(moved, f.parent, "dir");
      }
      return lstat(...args);
    });
    expect(outcome(() => probeStudioWorkflowReadPath(f.file("missing.json")))).toBe(`${ALIAS}: ${f.dir} → ${path.join(moved, "d")}`);
  });
});
