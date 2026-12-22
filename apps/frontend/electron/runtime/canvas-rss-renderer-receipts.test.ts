import { EventEmitter } from "node:events";
import type { WebContents, webContents } from "electron/main";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  createCanvasRssRendererReceipts,
  type CanvasRssRendererReceiptOptions,
} from "./canvas-rss-renderer-receipts";

class FakeContents extends EventEmitter {
  hostWebContents: FakeContents | null = null;
  destroyed = false;
  crashed = false;
  loading = false;
  failRemove = false;

  constructor(
    public id: number,
    public pid: number,
    private readonly type: "window" | "webview",
  ) {
    super();
  }

  getType() { return this.type; }
  getOSProcessId() { return this.pid; }
  isDestroyed() { return this.destroyed; }
  isCrashed() { return this.crashed; }
  isLoadingMainFrame() { return this.loading; }

  override removeListener(...args: Parameters<EventEmitter["removeListener"]>) {
    if (this.failRemove) throw new Error("fake remove failure");
    return super.removeListener(...args);
  }
}

const targets = { hostTargetId: "host-A", guestTargetId: "guest-A" };

function fixture(options: Partial<CanvasRssRendererReceiptOptions> = {}) {
  const host = new FakeContents(10, 401, "window");
  const guest = new FakeContents(11, 402, "webview");
  guest.hostWebContents = host;
  const lookups = new Map([[targets.hostTargetId, host], [targets.guestTargetId, guest]]);
  const births = new Map([[401, "birth-401"], [402, "birth-402"]]);
  const clock = { now: 10 };
  const sources = {
    lookup: (targetId: string) => lookups.get(targetId),
    birth: (pid: number) => births.get(pid) ?? null,
    time: () => clock.now,
  };
  const receipts = createCanvasRssRendererReceipts({
    host,
    sessionId: "session-A",
    fromDevToolsTargetId: (targetId) => sources.lookup(targetId),
    readBirthIdentity: (pid) => sources.birth(pid),
    now: () => sources.time(),
    ...options,
  });
  const attach = (contents = guest) => host.emit("did-attach-webview", {}, contents);
  return { host, guest, lookups, births, clock, sources, receipts, attach };
}

describe("canvas RSS renderer receipts", () => {
  it("accepts the installed Electron type contracts without loading Electron", () => {
    expectTypeOf<WebContents>().toExtend<CanvasRssRendererReceiptOptions["host"]>();
    expectTypeOf<typeof webContents.fromDevToolsTargetId>()
      .toExtend<CanvasRssRendererReceiptOptions["fromDevToolsTargetId"]>();
  });

  it("rejects an attached guest whose actual owner is not the registered host", () => {
    const { host, guest, receipts, attach } = fixture();
    guest.hostWebContents = new FakeContents(host.id, host.pid, "window");
    attach();

    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "invalid-guest" } });
  });

  it("issues a pair using the attached objects, exact IDs, OS identities and one clock", () => {
    const { clock, receipts, attach } = fixture();
    attach();
    clock.now = 11.5;

    expect(receipts.evidence().guestAttached).toEqual({
      sessionId: "session-A", sequence: 1, monotonicMs: 10, contentsId: 11,
    });
    expect(receipts.sample(targets)).toEqual({
      ok: true,
      receipt: {
        sessionId: "session-A", sequence: 2, monotonicMs: 11.5,
        host: { role: "host", targetId: "host-A", contentsId: 10, pid: 401, birthIdentity: "birth-401" },
        guest: { role: "guest", targetId: "guest-A", contentsId: 11, pid: 402, birthIdentity: "birth-402" },
      },
    });
    expect(receipts.sample(targets)).toMatchObject({ ok: true, receipt: { sequence: 3, monotonicMs: 11.5 } });
  });

  it("never substitutes lookup and owner for a missing attach event", () => {
    const { receipts, attach } = fixture();
    const failed = receipts.sample(targets);
    expect(failed).toMatchObject({ ok: false, failure: { reason: "missing-attachment" } });
    attach();
    expect(receipts.sample(targets)).toEqual(failed);
  });

  it("rejects a guest supplied as the trusted host", () => {
    const { receipts } = fixture({ host: new FakeContents(11, 402, "webview") });
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "invalid-host" } });
  });

  it.each(["hostTargetId", "guestTargetId"] as const)(
    "rejects an unregistered object returned for %s even when its ID and PID match",
    (roleTarget) => {
      const { host, guest, receipts, lookups, attach } = fixture();
      attach();
      const original = roleTarget === "hostTargetId" ? host : guest;
      const other = new FakeContents(original.id, original.pid, original.getType());
      other.hostWebContents = original.hostWebContents;
      lookups.set(targets[roleTarget], other);
      expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "target-mismatch" } });
    },
  );

  it.each([
    ["swapped", { hostTargetId: "guest-A", guestTargetId: "host-A" }, "target-mismatch"],
    ["duplicate", { hostTargetId: "host-A", guestTargetId: "host-A" }, "invalid-targets"],
    ["case-changed", { hostTargetId: "HOST-A", guestTargetId: "guest-A" }, "target-mismatch"],
    ["whitespace", { hostTargetId: " host-A", guestTargetId: "guest-A" }, "invalid-targets"],
  ] as const)("rejects %s target claims", (_label, request, reason) => {
    const { receipts, attach } = fixture();
    attach();
    expect(receipts.sample(request)).toMatchObject({ ok: false, failure: { reason } });
  });

  it("stops on a second attachment rather than switching to a different guest", () => {
    const { host, receipts, attach } = fixture();
    attach();
    const newGuest = new FakeContents(12, 403, "webview");
    newGuest.hostWebContents = host;
    attach(newGuest);
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "unexpected-attachment" } });
  });

  it.each(["host", "guest"] as const)("rejects birth identity drift for the same %s PID", (role) => {
    const { host, guest, births, receipts, attach } = fixture();
    attach();
    expect(receipts.sample(targets).ok).toBe(true);
    const pid = (role === "host" ? host : guest).pid;
    const birth = births.get(pid) ?? "";
    births.set(pid, "reused-birth");
    const failed = receipts.sample(targets);
    expect(failed).toMatchObject({ ok: false, failure: { reason: "identity-drift" } });
    births.set(pid, birth);
    expect(receipts.sample(targets)).toEqual(failed);
  });

  it.each([
    ["PID", ({ guest, births }) => { guest.pid = 403; births.set(403, "birth-403"); }, "identity-drift"],
    ["contents ID", ({ host }) => { host.id = 88; }, "identity-drift"],
    ["owner", ({ guest }) => { guest.hostWebContents = null; }, "identity-drift"],
    ["lookup", ({ lookups }) => { lookups.delete(targets.guestTargetId); }, "target-mismatch"],
    ["missed destruction", ({ guest }) => { guest.destroyed = true; }, "renderer-not-ready"],
    ["missed crash", ({ host }) => { host.crashed = true; }, "renderer-not-ready"],
    ["main-frame load", ({ guest }) => { guest.loading = true; }, "renderer-not-ready"],
  ] satisfies Array<[string, (f: ReturnType<typeof fixture>) => void, string]>)(
    "rejects %s drift after binding",
    (_label, drift, reason) => {
      const fake = fixture();
      fake.attach();
      expect(fake.receipts.sample(targets).ok).toBe(true);
      drift(fake);
      expect(fake.receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason } });
    },
  );

  it("checks the host again if the guest birth read changes the host PID in flight", () => {
    const { host, receipts, sources, births, attach } = fixture();
    attach();
    births.set(403, "birth-403");
    sources.birth = (pid) => {
      if (pid === 402) host.pid = 403;
      return births.get(pid) ?? null;
    };
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "identity-drift" } });
  });

  it("rejects a guest PID that changes during the last host birth check", () => {
    const { host, guest, receipts, sources, births, attach } = fixture();
    attach();
    let hostBirthReads = 0;
    sources.birth = (pid) => {
      if (pid === host.pid && ++hostBirthReads === 2) guest.pid = 403;
      return births.get(pid) ?? null;
    };
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "identity-drift" } });
  });

  it("will not mint two roles for one OS renderer", () => {
    const { host, guest, receipts, attach } = fixture();
    guest.pid = host.pid;
    attach();
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "shared-renderer" } });
  });

  it.each([0, -1, 402.5, Number.NaN])("rejects invalid guest OS PID %s", (pid) => {
    const { guest, receipts, attach } = fixture();
    guest.pid = pid;
    attach();
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "renderer-not-ready" } });
  });

  it("never issues a pair when a lifecycle event arrives during an identity read", () => {
    const { guest, receipts, sources, attach } = fixture();
    attach();
    const birth = sources.birth;
    sources.birth = (pid) => {
      guest.emit("destroyed");
      return birth(pid);
    };
    expect(receipts.sample(targets)).toMatchObject({
      ok: false, failure: { sequence: 2, reason: "destroyed", lifecycle: { role: "guest", contentsId: 11 } },
    });
  });

  it.each([null, "", " ".repeat(3), "x".repeat(129)])("rejects invalid birth metadata %j", (birth) => {
    const { receipts, attach } = fixture({ readBirthIdentity: () => birth });
    attach();
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "birth-unavailable" } });
  });

  it.each(["lookup", "birth"] as const)("fails closed when the %s source throws", (source) => {
    const { receipts, sources, attach } = fixture();
    attach();
    sources[source] = () => { throw new Error("private source payload"); };
    const failed = receipts.sample(targets);
    expect(failed).toMatchObject({ ok: false, failure: { reason: "source-unavailable" } });
    expect(JSON.stringify(failed)).not.toContain("private source payload");
  });

  it.each(["host", "guest"] as const)("invalidates destruction of the %s without inventing exit data", (role) => {
    const fake = fixture();
    fake.attach();
    expect(fake.receipts.sample(targets).ok).toBe(true);
    const contents = fake[role];
    contents.emit("destroyed");
    expect(fake.receipts.evidence().failure).toEqual({
      sessionId: "session-A", sequence: 3, monotonicMs: 10, reason: "destroyed",
      lifecycle: { role, contentsId: contents.id },
    });
    expect(fake.receipts.sample(targets).ok).toBe(false);
    expect(fake.host.eventNames()).toEqual([]);
    expect(fake.guest.eventNames()).toEqual([]);
  });

  it.each(["host", "guest"] as const)("keeps only Electron-reported disappearance data for the %s", (role) => {
    const fake = fixture();
    fake.attach();
    const contents = fake[role];
    contents.emit("render-process-gone", {}, { reason: "crashed", exitCode: -9, privatePayload: "ignored" });
    const failed = fake.receipts.sample(targets);
    expect(failed).toEqual({
      ok: false,
      failure: {
        sessionId: "session-A", sequence: 2, monotonicMs: 10, reason: "render-process-gone",
        lifecycle: {
          role, contentsId: contents.id,
          rendererGone: { source: "electron-render-process-gone", reason: "crashed", reportedExitCode: -9 },
        },
      },
    });
    contents.emit("destroyed");
    expect(fake.receipts.sample(targets)).toEqual(failed);
  });

  it("does not synthesize exit details when Electron provides none", () => {
    const { guest, receipts, attach } = fixture();
    attach();
    guest.emit("render-process-gone", {});
    expect(receipts.sample(targets)).toMatchObject({
      ok: false,
      failure: { lifecycle: { rendererGone: { reason: null, reportedExitCode: null } } },
    });
  });

  it("accepts bootstrap and subframe navigation but stops on bound main-frame navigation", () => {
    const { host, guest, receipts, attach } = fixture();
    attach();
    host.emit("did-start-navigation", { isMainFrame: true });
    expect(receipts.sample(targets).ok).toBe(true);
    guest.emit("did-start-navigation", { isMainFrame: false });
    expect(receipts.sample(targets).ok).toBe(true);
    guest.emit("did-start-navigation", { isMainFrame: true });
    expect(receipts.sample(targets)).toMatchObject({
      ok: false,
      failure: { sequence: 4, reason: "navigation", lifecycle: { role: "guest", contentsId: 11 } },
    });
  });

  it("invalidates if a registered lifecycle listener is silently removed", () => {
    const { guest, receipts, attach } = fixture();
    attach();
    expect(receipts.sample(targets).ok).toBe(true);
    guest.removeAllListeners("destroyed");
    expect(receipts.sample(targets)).toMatchObject({ ok: false, failure: { reason: "observer-gap" } });
  });

  it("keeps a caller-reported gap terminal even when the identities still match", () => {
    const { receipts, attach } = fixture();
    attach();
    expect(receipts.sample(targets).ok).toBe(true);
    receipts.invalidate();
    receipts.dispose();
    expect(receipts.sample(targets)).toMatchObject({
      ok: false, failure: { sequence: 3, reason: "observer-gap" },
    });
  });

  it.each([9, Number.NaN, Number.POSITIVE_INFINITY])("does not fabricate a monotonically valid time for %s", (now) => {
    const { clock, receipts, attach } = fixture();
    attach();
    clock.now = now;
    expect(receipts.sample(targets)).toMatchObject({
      ok: false, failure: { sequence: 2, monotonicMs: null, reason: "clock-invalid" },
    });
  });

  it("keeps only bounded attachment and terminal evidence and detaches its listeners", () => {
    const { host, guest, receipts, attach } = fixture();
    const independentListener = () => undefined;
    host.on("destroyed", independentListener);
    attach();
    for (let index = 0; index < 300; index++) {
      expect(receipts.sample(targets).ok).toBe(true);
    }
    receipts.dispose();
    receipts.dispose();
    expect(receipts.evidence()).toEqual({
      guestAttached: { sessionId: "session-A", sequence: 1, monotonicMs: 10, contentsId: 11 },
      failure: { sessionId: "session-A", sequence: 302, monotonicMs: 10, reason: "disposed" },
      cleanupFailed: false,
    });
    expect(host.eventNames()).toEqual(["destroyed"]);
    expect(host.listeners("destroyed")).toEqual([independentListener]);
    expect(guest.eventNames()).toEqual([]);
    expect(receipts.sample(targets).ok).toBe(false);
  });

  it("records listener cleanup failure while still detaching from the other source", () => {
    const { host, guest, receipts, attach } = fixture();
    attach();
    guest.failRemove = true;
    receipts.dispose();
    expect(receipts.evidence()).toMatchObject({ cleanupFailed: true, failure: { reason: "disposed" } });
    expect(receipts.sample(targets).ok).toBe(false);
    expect(host.eventNames()).toEqual([]);
  });
});

describe("explicit canvas guest remounts", () => {
  function pinnedFixture() {
    const fake = fixture();
    fake.attach();
    expect(fake.receipts.sample(targets).ok).toBe(true);
    return fake;
  }

  function retire(fake: ReturnType<typeof fixture>, guest = fake.guest, targetId = targets.guestTargetId) {
    guest.destroyed = true;
    guest.emit("destroyed");
    fake.lookups.delete(targetId);
  }

  function replacement(fake: ReturnType<typeof fixture>, round = 1) {
    const guest = new FakeContents(11 + round, 402 + round, "webview");
    const request = { ...targets, guestTargetId: `guest-next-${round}` };
    guest.hostWebContents = fake.host;
    fake.lookups.set(request.guestTargetId, guest);
    fake.births.set(guest.pid, `birth-${guest.pid}`);
    return { guest, request };
  }

  it("binds three successive guests without replacing the host pin or listeners", () => {
    const fake = pinnedFixture();
    const { host, receipts, clock } = fake;
    const hostListeners = host.eventNames().map((name) => host.listeners(name));
    let oldGuest = fake.guest;
    let oldTarget = targets.guestTargetId;
    for (let round = 1; round <= 3; round++) {
      clock.now = round * 20;
      expect(receipts.beginRemount(clock.now + 10)).toMatchObject({ ok: true });
      clock.now += 1;
      retire(fake, oldGuest, oldTarget);
      const next = replacement(fake, round);
      clock.now += 1;
      fake.attach(next.guest);
      next.guest.emit("did-start-navigation", { isMainFrame: true });
      clock.now += 1;
      expect(receipts.sample(next.request)).toMatchObject({
        ok: true,
        receipt: {
          host: { targetId: "host-A", contentsId: 10, pid: 401, birthIdentity: "birth-401" },
          guest: { targetId: next.request.guestTargetId, contentsId: next.guest.id, pid: next.guest.pid },
        },
      });
      expect(oldGuest.eventNames()).toEqual([]);
      host.eventNames().forEach((name, i) => {
        expect(host.listeners(name)).toEqual(hostListeners[i]);
        expect(host.listeners(name)[0]).toBe(hostListeners[i][0]);
      });
      oldGuest = next.guest;
      oldTarget = next.request.guestTargetId;
    }
    expect(receipts.evidence()).toEqual({
      guestAttached: { sessionId: "session-A", sequence: 13, monotonicMs: 62, contentsId: 14 },
      failure: null,
      cleanupFailed: false,
      remount: {
        started: { sessionId: "session-A", sequence: 11, monotonicMs: 60 },
        deadlineMs: 70,
        oldGuestTargetId: "guest-next-2",
        oldGuestContentsId: 13,
        oldGuestDestroyed: { sessionId: "session-A", sequence: 12, monotonicMs: 61 },
        completed: { sessionId: "session-A", sequence: 14, monotonicMs: 63, targetId: "guest-next-3", contentsId: 14 },
      },
    });
  });

  function expectStopped(fake: ReturnType<typeof fixture>, reason: string) {
    const { failure } = fake.receipts.evidence();
    expect(failure).toMatchObject({ reason });
    expect(fake.receipts.beginRemount(100)).toEqual({ ok: false, failure });
    expect(fake.receipts.sample(targets)).toEqual({ ok: false, failure });
  }

  function afterHostBirthReads(fake: ReturnType<typeof fixture>, minimum: number) {
    const { birth } = fake.sources;
    const hostPid = fake.host.pid;
    let reads = 0;
    fake.sources.birth = (pid) => {
      if (pid === hostPid) reads++;
      return birth(pid);
    };
    return () => reads >= minimum;
  }

  it.each(["host", "guest"] as const)("does not start with a %s PID changed by the final clock read", (role) => {
    const fake = pinnedFixture();
    const afterIdentityReads = afterHostBirthReads(fake, 2);
    fake.sources.time = () => {
      if (afterIdentityReads()) fake[role].pid = 499;
      return fake.clock.now;
    };

    expect(fake.receipts.beginRemount(20).ok).toBe(false);
    expectStopped(fake, "identity-drift");
    expect(fake.receipts.evidence().remount).toBeUndefined();
  });

  it.each([
    ["clock", "host"], ["clock", "guest"], ["old target lookup", "host"], ["old target lookup", "guest"],
  ] as const)("does not complete when the final %s changes the %s PID", (source, role) => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    const contents = role === "host" ? fake.host : next.guest;
    const afterIdentityReads = afterHostBirthReads(fake, 4);
    const { lookup, time } = fake.sources;
    if (source === "clock") {
      fake.sources.time = () => {
        if (afterIdentityReads()) contents.pid = 499;
        return time();
      };
    } else {
      fake.sources.lookup = (id) => {
        if (id === targets.guestTargetId && afterIdentityReads()) contents.pid = 499;
        return lookup(id);
      };
    }

    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "identity-drift");
    expect(fake.receipts.evidence().remount?.completed).toBeNull();
  });

  it("does not complete when the final clock read makes the old target resolvable", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    const afterIdentityReads = afterHostBirthReads(fake, 4);
    fake.sources.time = () => {
      if (afterIdentityReads()) fake.lookups.set(targets.guestTargetId, next.guest);
      return fake.clock.now;
    };

    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "stale-guest");
    expect(fake.receipts.evidence().remount?.completed).toBeNull();
  });

  it.each(["destruction", "attachment", "bootstrap"] as const)(
    "does not accept %s when its final clock read changes the host PID",
    (phase) => {
      const fake = pinnedFixture();
      expect(fake.receipts.beginRemount(20).ok).toBe(true);
      if (phase !== "destruction") retire(fake);
      const next = replacement(fake);
      if (phase === "bootstrap") fake.attach(next.guest);
      const { guestAttached } = fake.receipts.evidence();
      const afterIdentityReads = afterHostBirthReads(fake, 1);
      fake.sources.time = () => {
        if (afterIdentityReads()) fake.host.pid = 499;
        return fake.clock.now;
      };
      if (phase === "destruction") retire(fake);
      else if (phase === "attachment") fake.attach(next.guest);
      else next.guest.emit("did-start-navigation", { isMainFrame: true });

      expectStopped(fake, "identity-drift");
      expect(fake.receipts.evidence().guestAttached).toEqual(guestAttached);
      if (phase === "destruction") expect(fake.receipts.evidence().remount?.oldGuestDestroyed).toBeNull();
    },
  );

  it.each(["attachment", "bootstrap"] as const)(
    "rejects %s if its final clock read makes the old target resolvable",
    (phase) => {
      const fake = pinnedFixture();
      expect(fake.receipts.beginRemount(20).ok).toBe(true);
      retire(fake);
      const next = replacement(fake);
      if (phase === "bootstrap") fake.attach(next.guest);
      const { guestAttached } = fake.receipts.evidence();
      const afterIdentityReads = afterHostBirthReads(fake, 1);
      fake.sources.time = () => {
        if (afterIdentityReads()) fake.lookups.set(targets.guestTargetId, next.guest);
        return fake.clock.now;
      };
      if (phase === "attachment") fake.attach(next.guest);
      else next.guest.emit("did-start-navigation", { isMainFrame: true });

      expectStopped(fake, "stale-guest");
      expect(fake.receipts.evidence().guestAttached).toEqual(guestAttached);
    },
  );

  it("closes the observation on a fourth begin without overwriting the third round", () => {
    const fake = pinnedFixture();
    let previous = { guest: fake.guest, request: targets };
    for (let round = 1; round <= 3; round++) {
      expect(fake.receipts.beginRemount(20).ok).toBe(true);
      retire(fake, previous.guest, previous.request.guestTargetId);
      previous = replacement(fake, round);
      fake.attach(previous.guest);
      expect(fake.receipts.sample(previous.request).ok).toBe(true);
    }
    const third = fake.receipts.evidence().remount;
    expect(fake.receipts.sample(previous.request).ok).toBe(true);

    expect(fake.receipts.beginRemount(20).ok).toBe(false);
    expectStopped(fake, "remount-limit");
    expect(fake.receipts.evidence().remount).toBe(third);
    expect(fake.host.eventNames()).toEqual([]);
    expect(previous.guest.eventNames()).toEqual([]);
  });

  it("requires a successful sample before begin, and cannot be retried after refusal", () => {
    const fake = fixture();
    fake.attach();
    expect(fake.receipts.beginRemount(20)).toMatchObject({ ok: false });
    expectStopped(fake, "remount-not-ready");
  });

  it("stops on a duplicate begin without replacing its first deadline", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    expect(fake.receipts.beginRemount(30).ok).toBe(false);
    expectStopped(fake, "remount-in-progress");
    expect(fake.receipts.evidence().remount?.deadlineMs).toBe(20);
  });

  it.each([10, 9, Number.NaN, Number.POSITIVE_INFINITY])("rejects a begin deadline of %s", (deadline) => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(deadline).ok).toBe(false);
    expectStopped(fake, "remount-deadline");
  });

  it.each(["destruction", "attachment", "bootstrap", "first sample"] as const)(
    "fails at the exact deadline on %s", (step) => {
      const fake = pinnedFixture();
      expect(fake.receipts.beginRemount(20).ok).toBe(true);
      if (step === "destruction") fake.clock.now = 20;
      retire(fake);
      const next = replacement(fake);
      if (step === "attachment") fake.clock.now = 20;
      fake.attach(next.guest);
      if (step === "bootstrap") fake.clock.now = 20;
      next.guest.emit("did-start-navigation", { isMainFrame: true });
      if (step === "first sample") {
        fake.clock.now = 20;
        expect(fake.receipts.sample(next.request).ok).toBe(false);
      }
      expectStopped(fake, "remount-deadline");
    },
  );

  it("does not complete a sample if a birth read advances the clock to the deadline", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    const birth = fake.sources.birth;
    fake.sources.birth = (pid) => {
      if (pid === next.guest.pid) fake.clock.now = 20;
      return birth(pid);
    };
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "remount-deadline");
    expect(fake.receipts.evidence().remount?.completed).toBeNull();
  });

  it("does not infer old destruction from an already unresolvable target", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    fake.guest.destroyed = true;
    fake.lookups.delete(targets.guestTargetId);
    fake.attach(replacement(fake).guest);
    expectStopped(fake, "unexpected-attachment");
    expect(fake.receipts.evidence().remount?.oldGuestDestroyed).toBeNull();
  });

  it("does not infer a new attachment from target lookup and owner", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    expect(fake.receipts.sample(replacement(fake).request).ok).toBe(false);
    expectStopped(fake, "missing-attachment");
  });

  it.each(["at attach", "after attach"] as const)("stops on an old target that resolves %s", (step) => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    if (step === "at attach") fake.lookups.set(targets.guestTargetId, next.guest);
    fake.attach(next.guest);
    if (step === "after attach") fake.lookups.set(targets.guestTargetId, next.guest);
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "stale-guest");
  });

  it.each(["target", "contents ID", "object"] as const)("rejects replay of a guest's %s across rounds", (field) => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const first = replacement(fake);
    fake.attach(first.guest);
    expect(fake.receipts.sample(first.request).ok).toBe(true);
    expect(fake.receipts.beginRemount(30).ok).toBe(true);
    retire(fake, first.guest, first.request.guestTargetId);
    const second = replacement(fake, 2);
    if (field === "target") second.request.guestTargetId = targets.guestTargetId;
    if (field === "contents ID") second.guest.id = 11;
    if (field === "object") {
      fake.guest.destroyed = false;
      fake.guest.id = second.guest.id;
      fake.guest.pid = second.guest.pid;
      second.guest = fake.guest;
    }
    fake.lookups.set(second.request.guestTargetId, second.guest);
    fake.attach(second.guest);
    expect(fake.receipts.sample(second.request).ok).toBe(false);
    expectStopped(fake, "stale-guest");
  });

  it.each(["host", "guest"] as const)("checks the %s pin again at begin", (role) => {
    const fake = pinnedFixture();
    fake.births.set(fake[role].pid, "changed-birth");
    expect(fake.receipts.beginRemount(20).ok).toBe(false);
    expectStopped(fake, "identity-drift");
  });

  it("refuses old destruction evidence when the pinned host PID has drifted", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    fake.host.pid = 490;
    fake.births.set(490, "birth-490");
    retire(fake);
    expectStopped(fake, "identity-drift");
    expect(fake.receipts.evidence().remount?.oldGuestDestroyed).toBeNull();
  });

  it("rejects a replacement attach when the pinned host birth has drifted", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    fake.births.set(fake.host.pid, "changed-birth");
    fake.attach(replacement(fake).guest);
    expectStopped(fake, "identity-drift");
    expect(fake.receipts.evidence().guestAttached?.contentsId).toBe(11);
  });

  it("does not bind or detach a different host returned by lookup", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    const otherHost = new FakeContents(fake.host.id, fake.host.pid, "window");
    fake.lookups.set(targets.hostTargetId, otherHost);
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "target-mismatch");
    expect(otherHost.eventNames()).toEqual([]);
    expect(fake.host.eventNames()).toEqual([]);
  });

  it("rejects a replacement guest attached under a different host object", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    next.guest.hostWebContents = new FakeContents(fake.host.id, fake.host.pid, "window");
    fake.attach(next.guest);
    expectStopped(fake, "invalid-guest");
  });

  it("stops on host main-frame navigation between the two guests", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    fake.host.emit("did-start-navigation", { isMainFrame: true });
    expectStopped(fake, "navigation");
  });

  it.each(["host", "old guest", "new guest"] as const)("stops if it loses a %s listener", (which) => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    if (which === "host") fake.host.removeAllListeners("did-start-navigation");
    if (which === "old guest") fake.guest.removeAllListeners("render-process-gone");
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    if (which === "new guest") next.guest.removeAllListeners("did-start-navigation");
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "observer-gap");
  });

  it("stops on repeated destruction even after the replacement attaches", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    fake.attach(replacement(fake).guest);
    fake.guest.emit("destroyed");
    expectStopped(fake, "destroyed");
  });

  it("does not accept an Electron exit report as old guest destruction", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    fake.guest.emit("render-process-gone", {}, { reason: "clean-exit", exitCode: 0 });
    expectStopped(fake, "render-process-gone");
    expect(fake.receipts.evidence().remount?.oldGuestDestroyed).toBeNull();
  });

  it("stops both operations when a birth source reenters during remount binding", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    const birth = fake.sources.birth;
    fake.sources.birth = (pid) => {
      expect(fake.receipts.beginRemount(30).ok).toBe(false);
      return birth(pid);
    };
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "observer-gap");
    expect(fake.receipts.evidence().remount?.completed).toBeNull();
  });

  it("rejects guest PID drift caused by retiring the old listeners", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    fake.guest.on("removeListener", () => { next.guest.pid = 404; });
    fake.births.set(404, "birth-404");
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "identity-drift");
  });

  it("rejects guest birth drift caused by retiring the old listeners", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    fake.guest.on("removeListener", () => { fake.births.set(next.guest.pid, "unexpected-birth"); });
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "identity-drift");
  });

  it("invalidates a listener removed by an old guest cleanup callback", () => {
    const fake = pinnedFixture();
    expect(fake.receipts.beginRemount(20).ok).toBe(true);
    retire(fake);
    const next = replacement(fake);
    fake.attach(next.guest);
    fake.guest.once("removeListener", () => { fake.guest.removeAllListeners("did-start-navigation"); });
    expect(fake.receipts.sample(next.request).ok).toBe(false);
    expectStopped(fake, "observer-gap");
  });
});
