// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";
import { planStudioWorkflowShards } from "../../lib/storage/studio-workflow-shards";
import type { StudioWorkflowWindowSaveRequest } from "../../types/studio-workflow-window";
import { createStudioWorkflowCooperative, type StudioWorkflowCooperative } from "./studio-workflow-cooperative";
import { createStudioWorkflowMainSaveService } from "./studio-workflow-main-save";
import { createStudioWorkflowProjectGate, type StudioWorkflowSessionOwner } from "./studio-workflow-project-gate";
import { readStudioWorkflowWindow } from "./studio-workflow-read-window";
import { publishStudioWorkflowSaveBundle, type StudioWorkflowSaveTransaction } from "./studio-workflow-save-journal";

type Guard = () => void | Promise<void>;
type RealPublish = typeof import("./studio-workflow-save-journal").publishStudioWorkflowSaveBundleCooperative;
type PublishCall = {
  transaction: StudioWorkflowSaveTransaction; assertBefore: Guard; assertOwner: () => void; assertBeforeFlip: Guard; coop: StudioWorkflowCooperative;
};

const hook = vi.hoisted(() => ({
  /** armed: 截下保存链交给发布的那一次调用,不落盘——用例拿真事务、真守卫直接调真发布。 */
  armed: false,
  call: null as null | PublishCall,
  /** observe: 照常发布,只看清主存盘链交来的写盘前守卫回的是不是 Promise、是不是跨事件循环才落定。 */
  observe: null as null | ((verdict: { thenable: boolean; settledWithinTheTurn: boolean }) => void),
  /** failBeforeMatch: 让主存盘链「before」那一次协作比对按用例指定的方式失败(盘面不动),测主链上的失败回执;after 照常。 */
  failBeforeMatch: null as null | (() => Promise<boolean>),
  real: null as null | RealPublish,
}));

vi.mock("./studio-workflow-save-journal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-workflow-save-journal")>();
  hook.real = actual.publishStudioWorkflowSaveBundleCooperative;
  return { ...actual,
    matchesStudioWorkflowSaveImageCooperative: (...args: Parameters<typeof actual.matchesStudioWorkflowSaveImageCooperative>) =>
      hook.failBeforeMatch && args[1] === "before" ? hook.failBeforeMatch() : actual.matchesStudioWorkflowSaveImageCooperative(...args),
    publishStudioWorkflowSaveBundleCooperative: async (...args: Parameters<RealPublish>) => {
      if (hook.armed) {
        hook.call = { transaction: args[0], assertBefore: args[1], assertOwner: args[2], assertBeforeFlip: args[3], coop: args[4] };
        return undefined;
      }
      if (hook.observe) {
        // 包住主链交来的守卫本身,不另发一次比对(评审 1220):看它回的是不是 Promise、下一轮微任务时落定了没有。
        const observe = hook.observe;
        hook.observe = null;
        const guard = args[1];
        args[1] = () => {
          const pending = guard();
          const thenable = pending !== null && pending !== undefined && typeof (pending as Promise<void>).then === "function";
          if (!thenable) { observe({ thenable: false, settledWithinTheTurn: false }); return pending; }
          let settled = false;
          (pending as Promise<void>).then(() => { settled = true; }, () => { settled = true; });
          void Promise.resolve().then(() => observe({ thenable: true, settledWithinTheTurn: settled }));
          return pending;
        };
      }
      return actual.publishStudioWorkflowSaveBundleCooperative(...args);
    } };
});

const fixtures = createStorageTestFixtures();

afterEach(() => { hook.armed = false; hook.call = null; hook.observe = null; hook.failBeforeMatch = null; });

function fixture(chapters = 3) {
  const pid = `project-${crypto.randomUUID()}`;
  const root = fs.realpathSync(fixtures.makeDir("workflow-publish-guard-"));
  const novelChapters = Array.from({ length: chapters }, (_, index) => ({
    id: `chapter-${index + 1}`, index: index + 1, title: `chapter ${index + 1}`, sourceText: `body ${index + 1}`,
  }));
  const state = {
    activeChapterId: "chapter-1",
    novelChapters,
    storyboards: novelChapters.map((chapter) => ({ id: `storyboard-${chapter.id}`, episodeId: chapter.id, text: "baseline" })),
    materials: [{ id: "global", text: "shared" }],
  };
  const plan = planStudioWorkflowShards(JSON.stringify({ state, version: 10 }), { emitChapterIndex: true });
  for (const file of plan.files) {
    const target = path.join(root, "store/studio-workflow", file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  fs.writeFileSync(path.join(root, "store/studio-workflow/manifest.json"), JSON.stringify(plan.manifest));
  const locations: Record<string, string> = { [pid]: root };
  const allLocations = () => locations;
  const service = createStudioWorkflowMainSaveService({
    gate: createStudioWorkflowProjectGate(allLocations), allLocations, yieldSliceMs: 0,
  });
  const owner: StudioWorkflowSessionOwner = { sender: {}, frame: {}, url: "file:///index.html", isCurrent: () => true };
  const save = async (): Promise<Awaited<ReturnType<typeof service.save>>> => {
    const response = await service.read({ projectId: pid, readId: crypto.randomUUID() }, owner);
    const value = JSON.parse(response.value!);
    value.state.storyboards = [{ id: "storyboard-chapter-1", episodeId: "chapter-1", text: "edited" }];
    const input: StudioWorkflowWindowSaveRequest = {
      protocol: 1, projectId: pid, readId: response.readId, sourceToken: response.sourceToken!,
      requestId: crypto.randomUUID(), predecessorRequestId: null, value: JSON.stringify(value),
    };
    return service.save(input, owner);
  };
  return { pid, root, save };
}

/** 项目根下每个文件的相对路径与内容摘要:盘面一字未动的判据。 */
function snapshot(root: string): string[] {
  const out: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(target);
      else out.push(`${path.relative(root, target)}:${crypto.createHash("sha256").update(fs.readFileSync(target)).digest("hex")}`);
    }
  };
  walk(root);
  return out;
}

/** 存盘的后像:清单与各分片,不含以点开头的包与日志(文件名里带事务号,两笔本来就不一样)。 */
const storeImage = (root: string): string[] =>
  snapshot(path.join(root, "store/studio-workflow")).filter((line) => !line.split("/").some((segment) => segment.startsWith(".")));

async function prepared(): Promise<ReturnType<typeof fixture> & { call: PublishCall }> {
  const f = fixture();
  hook.armed = true;
  hook.call = null;
  let receipt: Awaited<ReturnType<typeof f.save>>;
  try { receipt = await f.save(); } finally { hook.armed = false; }
  expect(receipt.status).toBe("not-published");
  expect(hook.call, "发布调用没有截到").not.toBeNull();
  return { ...f, call: hook.call! };
}

const settleLater = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 40); });

/** 守卫进入后交出的信号与闸门:先等 `entered`,再断言盘面,不靠墙钟赌发布走到了哪一步(评审 1220)。 */
function gate(): { entered: Promise<void>; markEntered: () => void; pending: Promise<void>; release: () => void } {
  let release!: () => void;
  let markEntered!: () => void;
  const entered = new Promise<void>((resolve) => { markEntered = resolve; });
  const pending = new Promise<void>((resolve) => { release = resolve; });
  return { entered, markEntered, pending, release };
}

describe("publish waits for its before-guards", { timeout: 30_000 }, () => {
  it("the save chain hands publish a before-guard that compares cooperatively", async () => {
    // 小库就够:核对要跨好几片,预算为 0 时每个片边界都让出一次宏任务,守卫不可能在同一轮里做完。
    const f = fixture();
    const verdict = new Promise<Parameters<NonNullable<typeof hook.observe>>[0]>((resolve) => { hook.observe = resolve; });
    const receipt = await f.save();
    expect(receipt.status).toBe("published");
    expect(await verdict).toEqual({ thenable: true, settledWithinTheTurn: false });
    expect(JSON.parse(readStudioWorkflowWindow({ projectId: f.pid, readId: "verify" }, () => ({ [f.pid]: f.root })).value!).state.storyboards)
      .toEqual([{ id: "storyboard-chapter-1", episodeId: "chapter-1", text: "edited" }]);
  });

  it("writes nothing while an asynchronous before-guard is pending, then publishes", async () => {
    const { root, call } = await prepared();
    const before = snapshot(root);
    const g = gate();
    let entered = 0;
    const assertBeforeFlip = vi.fn();
    const run = hook.real!(call.transaction, async () => { entered += 1; g.markEntered(); await g.pending; entered += 1; }, () => {}, assertBeforeFlip, createStudioWorkflowCooperative(0));
    await g.entered;
    await settleLater();
    expect(entered).toBe(1);
    expect(snapshot(root)).toEqual(before);
    g.release();
    await expect(run).resolves.toBeUndefined();
    expect(entered).toBe(2);
    expect(assertBeforeFlip).toHaveBeenCalledTimes(1);
    expect(snapshot(root)).not.toEqual(before);
  });

  it("fails the publish, writing nothing, when an asynchronous before-guard rejects", async () => {
    const { root, call } = await prepared();
    const before = snapshot(root);
    const g = gate();
    let reject!: (error: Error) => void;
    const run = hook.real!(call.transaction, () => { g.markEntered(); return new Promise<void>((_, fail) => { reject = fail; }); }, () => {}, () => {}, createStudioWorkflowCooperative(0));
    await g.entered;
    await settleLater();
    expect(snapshot(root)).toEqual(before);
    reject(new Error("guard rejected"));
    await expect(run).rejects.toThrow(/guard rejected/);
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses an asynchronous guard in the synchronous publish, writing nothing", async () => {
    const { root, call } = await prepared();
    const before = snapshot(root);
    expect(() => publishStudioWorkflowSaveBundle(call.transaction, () => new Promise<void>(() => {}), () => {}))
      .toThrow(/cannot wait for an asynchronous step/);
    expect(snapshot(root)).toEqual(before);
  });

  it("a promise handed to the synchronous driver that rejects later does not surface as an unhandled rejection, and the generator still closes", async () => {
    // 同步发布生成器没有 finally;这里直接在驱动器上验:被丢下的拒绝有人接住、生成器关掉。
    // vitest 会把未处理的拒绝报成运行期错误,所以这条用例若没挂处理会红。
    const { drainStudioWorkflowSteps } = await import("./studio-workflow-cooperative");
    let closed = false;
    function* steps(): Generator<void | Promise<void>, never, void> {
      try {
        yield new Promise<void>((_, reject) => { setTimeout(() => reject(new Error("late rejection")), 5); });
      } finally { closed = true; }
      throw new Error("unreachable");
    }
    expect(() => drainStudioWorkflowSteps(steps())).toThrow(/cannot wait for an asynchronous step/);
    expect(closed).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it("waits for an asynchronous before-flip guard too: nothing flips until it settles", async () => {
    const { root, call } = await prepared();
    const manifestPath = path.join(root, "store/studio-workflow/manifest.json");
    const beforeManifest = fs.readFileSync(manifestPath);
    const g = gate();
    const run = hook.real!(call.transaction, () => {}, () => {}, async () => { g.markEntered(); await g.pending; }, createStudioWorkflowCooperative(0));
    await g.entered;
    await settleLater();
    expect(fs.readFileSync(manifestPath)).toEqual(beforeManifest);
    g.release();
    await expect(run).resolves.toBeUndefined();
    expect(fs.readFileSync(manifestPath)).not.toEqual(beforeManifest);
  });

  it("re-checks the owner after an asynchronous guard settles, before anything is written", async () => {
    const { root, call } = await prepared();
    const before = snapshot(root);
    const g = gate();
    let owner = true;
    const run = hook.real!(call.transaction, async () => { g.markEntered(); await g.pending; owner = false; }, () => { if (!owner) throw new Error("Main-window owner changed"); }, () => {}, createStudioWorkflowCooperative(0));
    await g.entered;
    await settleLater();
    expect(snapshot(root)).toEqual(before);
    g.release();
    await expect(run).rejects.toThrow(/owner changed/);
    expect(snapshot(root)).toEqual(before);
  });

  it("re-checks the owner after an asynchronous before-flip guard settles, before the manifest flips", async () => {
    const { root, call } = await prepared();
    const manifestPath = path.join(root, "store/studio-workflow/manifest.json");
    const beforeManifest = fs.readFileSync(manifestPath);
    const g = gate();
    let owner = true;
    const run = hook.real!(call.transaction, () => {}, () => { if (!owner) throw new Error("Main-window owner changed"); },
      async () => { g.markEntered(); await g.pending; owner = false; }, createStudioWorkflowCooperative(0));
    await g.entered;
    await settleLater();
    g.release();
    await expect(run).rejects.toThrow(/owner changed/);
    expect(fs.readFileSync(manifestPath)).toEqual(beforeManifest);
  });

  it("publishes the same store through asynchronous guards as through synchronous ones", async () => {
    const throughSynchronous = await prepared();
    const throughAsynchronous = await prepared();
    const before = storeImage(throughSynchronous.root);
    await hook.real!(throughSynchronous.call.transaction, () => {}, () => {}, () => {}, createStudioWorkflowCooperative(0));
    await hook.real!(throughAsynchronous.call.transaction,
      async () => { await Promise.resolve(); }, () => {}, async () => { await Promise.resolve(); }, createStudioWorkflowCooperative(0));
    expect(storeImage(throughSynchronous.root)).not.toEqual(before);
    expect(storeImage(throughAsynchronous.root)).toEqual(storeImage(throughSynchronous.root));
  });

  it("through the save chain, a failed cooperative before-image comparison still returns not-published without writing", async () => {
    const f = fixture();
    const before = snapshot(f.root);
    hook.failBeforeMatch = async () => false;
    const receipt = await f.save();
    expect(receipt).toMatchObject({ status: "not-published", cause: "not-published" });
    expect(receipt.reason).toContain("Workflow source changed before manifest publication");
    expect(snapshot(f.root)).toEqual(before);
  });

  it("through the save chain, a rejected cooperative before-image comparison returns not-published with the error and writes nothing", async () => {
    const f = fixture();
    const before = snapshot(f.root);
    hook.failBeforeMatch = async () => { throw new Error("Workflow full before-image CAS conflict"); };
    const receipt = await f.save();
    // 与旧的同步守卫抛错走同一个出口:盘面未动 → not-published,回执 reason 带原错。
    expect(receipt).toMatchObject({ status: "not-published", cause: "not-published" });
    expect(receipt.reason).toContain("Workflow full before-image CAS conflict");
    expect(snapshot(f.root)).toEqual(before);
  });
});
