import type { Event, RenderProcessGoneDetails, WebContents } from "electron/main";

type RendererEvents = {
  destroyed: [];
  "render-process-gone": [event: Event, details: RenderProcessGoneDetails];
  "did-start-navigation": [details: { isMainFrame: boolean }];
};

type HostEvents = RendererEvents & {
  "did-attach-webview": [event: Event, guest: CanvasRssRendererContents];
};

type RendererProperties = Pick<
  WebContents, "id" | "getType" | "getOSProcessId" | "isDestroyed" | "isCrashed" | "isLoadingMainFrame"
> & { readonly hostWebContents: CanvasRssRendererContents | null };

type ContentsEvents<Events extends { [K in keyof Events]: unknown[] }> = {
  on<K extends keyof Events>(event: K, listener: (...args: Events[K]) => void): void;
  removeListener<K extends keyof Events>(event: K, listener: (...args: Events[K]) => void): void;
  listeners(event: keyof Events): readonly unknown[];
};

export type CanvasRssRendererContents = RendererProperties & ContentsEvents<RendererEvents>;
export type CanvasRssHostContents = RendererProperties & ContentsEvents<HostEvents>;

export interface CanvasRssRendererReceiptOptions {
  sessionId: string;
  host: CanvasRssHostContents;
  fromDevToolsTargetId(targetId: string): CanvasRssRendererContents | undefined;
  /** Read a compact, stable OS birth identifier for this PID, or null if unknown. */
  readBirthIdentity(pid: number): string | null;
  /** Non-decreasing milliseconds on the main process's monotonic clock. */
  now(): number;
}

export interface CanvasRssRendererTargets {
  hostTargetId: string;
  guestTargetId: string;
}

type Role = "host" | "guest";
type Stamp = Readonly<{ sessionId: string; sequence: number; monotonicMs: number }>;
type Identity<R extends Role = Role> = Readonly<{
  role: R;
  targetId: string;
  contentsId: number;
  pid: number;
  birthIdentity: string;
}>;

type FailureReason =
  | "invalid-host" | "invalid-guest" | "unexpected-attachment" | "missing-attachment"
  | "invalid-targets" | "target-mismatch" | "renderer-not-ready" | "shared-renderer"
  | "birth-unavailable" | "identity-drift" | "source-unavailable" | "observer-gap"
  | "destroyed" | "render-process-gone" | "navigation" | "clock-invalid" | "disposed"
  | "remount-not-ready" | "remount-in-progress" | "remount-deadline" | "remount-limit" | "stale-guest";

type Lifecycle = Readonly<{ role: Role; contentsId: number; rendererGone?: RendererGone }>;
type RendererGone = Readonly<{
  // WebContents events don't identify an OS process or supply a wait/exit receipt.
  source: "electron-render-process-gone";
  reason: RenderProcessGoneDetails["reason"] | null;
  reportedExitCode: number | null;
}>;

export type CanvasRssRendererFailure = Readonly<{
  sessionId: string;
  sequence: number;
  monotonicMs: number | null;
  reason: FailureReason;
  lifecycle?: Lifecycle;
}>;

type FailedReceipt = { readonly ok: false; readonly failure: CanvasRssRendererFailure };
type RemountEvidence = Readonly<{
  started: Stamp;
  deadlineMs: number;
  oldGuestTargetId: string;
  oldGuestContentsId: number;
  oldGuestDestroyed: Stamp | null;
  completed: (Stamp & { readonly targetId: string; readonly contentsId: number }) | null;
}>;

export type CanvasRssRendererSample =
  | { readonly ok: true; readonly receipt: Stamp & { readonly host: Identity<"host">; readonly guest: Identity<"guest"> } }
  | FailedReceipt;

export interface CanvasRssRendererReceipts {
  /** Pins the host for the whole observation and the guest until an explicitly authorized replacement. */
  sample(targets: CanvasRssRendererTargets): CanvasRssRendererSample;
  /** Authorize one of up to three guest replacements before an exclusive monotonic deadline. */
  beginRemount(deadlineMs: number): { readonly ok: true; readonly started: Stamp } | FailedReceipt;
  /** A caller-observed coverage/ownership gap permanently closes this observation. */
  invalidate(): void;
  /** Retained metadata only; a null failure is not a live identity check. */
  evidence(): Readonly<{
    guestAttached: (Stamp & { readonly contentsId: number }) | null;
    failure: CanvasRssRendererFailure | null;
    cleanupFailed: boolean;
    remount?: RemountEvidence;
  }>;
  dispose(): void;
}

type TrackedContents = { contents: CanvasRssRendererContents; contentsId: number };
type IdentityPair = { host: Identity<"host">; guest: Identity<"guest"> };
type Subscription = { source: object; remove: () => void; installed: () => boolean };

const MAX_REMOUNTS = 3;

const rendererGoneReasons = new Set<RenderProcessGoneDetails["reason"]>([
  "clean-exit", "abnormal-exit", "killed", "crashed", "oom", "launch-failed",
  "integrity-failure", "memory-eviction",
]);

function isMetadataId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && value.trim() === value;
}

function isPositiveId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function sameIdentity(a: Identity, b: Identity): boolean {
  return a.targetId === b.targetId && a.contentsId === b.contentsId &&
    a.pid === b.pid && a.birthIdentity === b.birthIdentity;
}

/** Main-only, one continuous host/guest observation. Construct before the guest attaches. */
export function createCanvasRssRendererReceipts({
  sessionId, host, fromDevToolsTargetId, readBirthIdentity, now,
}: CanvasRssRendererReceiptOptions): CanvasRssRendererReceipts {
  if (!isMetadataId(sessionId)) throw new TypeError("Invalid canvas RSS session ID");

  const subscriptions: Subscription[] = [];
  // Reject replays across rounds without keeping old WebContents alive or exposing history.
  const retiredObjects = new WeakSet<CanvasRssRendererContents>();
  const retiredContentsIds = new Set<number>();
  const retiredTargetIds = new Set<string>();
  let activeHost: TrackedContents | null = null;
  let activeGuest: TrackedContents | null = null;
  let guestAttached: (Stamp & { readonly contentsId: number }) | null = null;
  let pinned: IdentityPair | null = null;
  let latestRemount: RemountEvidence | null = null;
  let retiringGuest: TrackedContents | null = null;
  let failure: CanvasRssRendererFailure | null = null;
  let cleanupFailed = false;
  let sampling = false;
  let readingClock = false;
  let sequence = 0;
  let lastTime = 0;

  function pendingRemount(): RemountEvidence | null {
    return latestRemount && !latestRemount.completed ? latestRemount : null;
  }

  function stamp(monotonicMs: number): Stamp {
    return Object.freeze({ sessionId, sequence: ++sequence, monotonicMs });
  }

  function readTime(): number | null {
    if (readingClock) return null;
    readingClock = true;
    try {
      const time = now();
      if (Number.isFinite(time) && time >= lastTime) {
        lastTime = time;
        return time;
      }
    } catch {
      return null;
    } finally {
      readingClock = false;
    }
    return null;
  }

  function removeSubscription(subscription: Subscription): void {
    try {
      subscription.remove();
      if (subscription.installed()) cleanupFailed = true;
    } catch {
      cleanupFailed = true;
    }
  }

  function cleanup(): void {
    activeHost = null;
    activeGuest = null;
    pinned = null;
    retiringGuest = null;
    retiredContentsIds.clear();
    retiredTargetIds.clear();
    for (const subscription of subscriptions.splice(0)) removeSubscription(subscription);
  }

  function stop(reason: FailureReason, lifecycle?: Lifecycle): CanvasRssRendererFailure {
    if (failure) return failure;
    const monotonicMs = reason === "clock-invalid" ? null : readTime();
    if (failure) return failure;
    failure = Object.freeze({
      sessionId,
      sequence: ++sequence,
      monotonicMs,
      reason,
      ...(lifecycle ? { lifecycle: Object.freeze(lifecycle) } : {}),
    });
    cleanup();
    return failure;
  }

  function failed(reason: FailureReason): FailedReceipt {
    return { ok: false, failure: stop(reason) };
  }

  function listen<Events extends { [K in keyof Events]: unknown[] }, K extends keyof Events>(
    contents: ContentsEvents<Events>, event: K, listener: (...args: Events[K]) => void,
  ): void {
    if (failure) return;
    const subscription = {
      source: contents,
      remove: () => contents.removeListener(event, listener),
      installed: () => contents.listeners(event).includes(listener),
    };
    try {
      contents.on(event, listener);
    } finally {
      if (failure) removeSubscription(subscription);
      else subscriptions.push(subscription);
    }
  }

  function watchRenderer(tracked: TrackedContents, role: Role): void {
    const { contents, contentsId } = tracked;
    const destroyed = () => {
      const remount = pendingRemount();
      if (role !== "guest" || !remount || tracked !== activeGuest || remount.oldGuestDestroyed) {
        stop("destroyed", { role, contentsId });
        return;
      }
      if (failure || sampling) {
        stop("observer-gap");
        return;
      }
      sampling = true;
      try {
        const at = observeRemountPoint(remount.deadlineMs);
        if (typeof at === "string") {
          stop(at);
          return;
        }
        retiringGuest = tracked;
        activeGuest = null;
        latestRemount = Object.freeze({ ...remount, oldGuestDestroyed: stamp(at) });
      } catch {
        stop("source-unavailable");
      } finally {
        sampling = false;
      }
    };
    const gone = (_event: Event, details: RenderProcessGoneDetails) => {
      const reason = details?.reason;
      const reportedExitCode = details?.exitCode;
      stop("render-process-gone", {
        role,
        contentsId,
        rendererGone: Object.freeze({
          source: "electron-render-process-gone",
          reason: rendererGoneReasons.has(reason) ? reason : null,
          reportedExitCode: Number.isSafeInteger(reportedExitCode) ? reportedExitCode : null,
        }),
      });
    };
    const navigating = ({ isMainFrame }: { isMainFrame: boolean }) => {
      if (!isMainFrame) return;
      const remount = pendingRemount();
      if (role !== "guest" || sampling || !remount?.oldGuestDestroyed || tracked !== activeGuest) {
        if (pinned || sampling) stop("navigation", { role, contentsId });
        return;
      }
      sampling = true;
      try {
        const at = observeRemountPoint(remount.deadlineMs, remount.oldGuestTargetId);
        if (typeof at === "string") stop(at);
      } catch {
        stop("source-unavailable");
      } finally {
        sampling = false;
      }
    };
    listen(contents, "destroyed", destroyed);
    listen(contents, "render-process-gone", gone);
    listen(contents, "did-start-navigation", navigating);
  }

  function attachGuest(_event: Event, contents: CanvasRssRendererContents): void {
    if (failure || !activeHost) return;
    if (activeGuest || sampling) {
      stop("unexpected-attachment");
      return;
    }
    const remount = pendingRemount();
    if (remount) sampling = true;
    try {
      const contentsId = contents.id;
      if (remount) {
        const at = transitionTime(remount.deadlineMs);
        if (typeof at === "string") {
          stop(at);
          return;
        }
        if (!remount.oldGuestDestroyed || !retiringGuest) {
          stop("unexpected-attachment");
          return;
        }
        if (fromDevToolsTargetId(remount.oldGuestTargetId) !== undefined ||
            retiredObjects.has(contents) || retiredContentsIds.has(contentsId)) {
          stop("stale-guest");
          return;
        }
        if (failure) return;
      }
      if (contents.isDestroyed() || contents.isCrashed() || contents.getType() !== "webview" ||
          !isPositiveId(contentsId) || contentsId === activeHost.contentsId ||
          contents.hostWebContents !== activeHost.contents) {
        stop("invalid-guest");
        return;
      }
      if (failure) return;
      activeGuest = { contents, contentsId };
      watchRenderer(activeGuest, "guest");
      if (failure) return;
      const at = remount ? observeRemountPoint(remount.deadlineMs, remount.oldGuestTargetId) : readTime();
      if (at === null || typeof at === "string") stop(at ?? "clock-invalid");
      else if (!failure) {
        guestAttached = Object.freeze({ ...stamp(at), contentsId });
      }
    } catch {
      stop("source-unavailable");
    } finally {
      if (remount) sampling = false;
    }
  }

  function readContentsPid(
    tracked: TrackedContents, role: Role, owner: CanvasRssRendererContents | null,
  ): number | FailureReason {
    const { contents, contentsId } = tracked;
    if (contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame()) return "renderer-not-ready";
    if (contents.id !== contentsId || contents.hostWebContents !== owner ||
        contents.getType() !== (role === "host" ? "window" : "webview")) {
      return "identity-drift";
    }
    const pid = contents.getOSProcessId();
    return isPositiveId(pid) ? pid : "renderer-not-ready";
  }

  function readIdentity<R extends Role>(
    tracked: TrackedContents, role: R, targetId: string, owner: CanvasRssRendererContents | null,
  ): Identity<R> | FailureReason {
    if (fromDevToolsTargetId(targetId) !== tracked.contents) return "target-mismatch";
    const pid = readContentsPid(tracked, role, owner);
    if (typeof pid !== "number") return pid;
    const birthIdentity = readBirthIdentity(pid);
    if (!isMetadataId(birthIdentity)) return "birth-unavailable";
    return Object.freeze({ role, targetId, contentsId: tracked.contentsId, pid, birthIdentity });
  }

  function listenersIntact(): boolean {
    return subscriptions.every(({ installed }) => installed()) && !failure;
  }

  function transitionTime(deadlineMs: number, absentTargetId?: string): number | FailureReason {
    const at = readTime();
    if (at === null) return "clock-invalid";
    if (!Number.isFinite(deadlineMs) || at >= deadlineMs) return "remount-deadline";
    if (failure) return "observer-gap";
    if (absentTargetId !== undefined && fromDevToolsTargetId(absentTargetId) !== undefined) return "stale-guest";
    if (!listenersIntact()) return "observer-gap";
    return at;
  }

  function observeRemountPoint(deadlineMs: number, absentTargetId?: string): number | FailureReason {
    const before = transitionTime(deadlineMs, absentTargetId);
    if (typeof before === "string") return before;
    const host = activeHost;
    if (!host || !pinned) return "observer-gap";
    const { host: expected } = pinned;
    const identity = readIdentity(host, "host", expected.targetId, null);
    if (typeof identity === "string") return identity;
    if (failure) return "observer-gap";
    if (!sameIdentity(expected, identity)) return "identity-drift";
    const at = transitionTime(deadlineMs, absentTargetId);
    if (typeof at === "string") return at;
    if (fromDevToolsTargetId(expected.targetId) !== host.contents) return "target-mismatch";
    if (!listenersIntact()) return "observer-gap";
    const pid = readContentsPid(host, "host", null);
    if (typeof pid === "string") return pid;
    return pid === expected.pid ? at : "identity-drift";
  }

  function checkPairBindings(host: TrackedContents, guest: TrackedContents, pair: IdentityPair): FailureReason | null {
    // Resolve both targets before reading either PID. The WebContents getters below
    // are synchronous and observational, not another OS birth probe.
    if (fromDevToolsTargetId(pair.host.targetId) !== host.contents ||
        fromDevToolsTargetId(pair.guest.targetId) !== guest.contents) return "target-mismatch";
    if (!listenersIntact()) return "observer-gap";
    const hostPid = readContentsPid(host, "host", null);
    if (typeof hostPid === "string") return hostPid;
    const guestPid = readContentsPid(guest, "guest", host.contents);
    if (typeof guestPid === "string") return guestPid;
    if (failure) return "observer-gap";
    return hostPid === pair.host.pid && guestPid === pair.guest.pid ? null : "identity-drift";
  }

  function readPair(
    host: TrackedContents, guest: TrackedContents, { hostTargetId, guestTargetId }: CanvasRssRendererTargets,
    changingGuest = false,
  ): (IdentityPair & { monotonicMs: number }) | FailureReason {
    if (!listenersIntact()) return "observer-gap";
    const hostIdentity = readIdentity(host, "host", hostTargetId, null);
    if (typeof hostIdentity === "string") return hostIdentity;
    if (failure) return "observer-gap";
    const guestIdentity = readIdentity(guest, "guest", guestTargetId, host.contents);
    if (typeof guestIdentity === "string") return guestIdentity;
    if (hostIdentity.pid === guestIdentity.pid) return "shared-renderer";
    if (pinned && (!sameIdentity(pinned.host, hostIdentity) ||
        (!changingGuest && !sameIdentity(pinned.guest, guestIdentity)))) return "identity-drift";
    const monotonicMs = readTime();
    if (monotonicMs === null) return "clock-invalid";
    if (failure) return "observer-gap";
    // Bracket the sample time; probing the guest can invalidate an earlier host read.
    const guestCheck = readIdentity(guest, "guest", guestTargetId, host.contents);
    if (typeof guestCheck === "string") return guestCheck;
    if (failure) return "observer-gap";
    const hostCheck = readIdentity(host, "host", hostTargetId, null);
    if (typeof hostCheck === "string") return hostCheck;
    if (!sameIdentity(hostCheck, hostIdentity) || !sameIdentity(guestCheck, guestIdentity)) return "identity-drift";
    const pair = { host: pinned?.host ?? hostIdentity, guest: guestIdentity };
    const bindingFailure = checkPairBindings(host, guest, pair);
    return bindingFailure ?? { ...pair, monotonicMs };
  }

  try {
    const contentsId = host.id;
    if (host.isDestroyed() || host.isCrashed() || host.getType() !== "window" ||
        !isPositiveId(contentsId) || host.hostWebContents !== null) {
      stop("invalid-host");
    } else {
      activeHost = { contents: host, contentsId };
      watchRenderer(activeHost, "host");
      listen(host, "did-attach-webview", attachGuest);
    }
  } catch {
    stop("source-unavailable");
  }

  return {
    beginRemount(deadlineMs) {
      if (failure || sampling) return failed("observer-gap");
      if (pendingRemount()) return failed("remount-in-progress");
      if (retiredTargetIds.size >= MAX_REMOUNTS) return failed("remount-limit");
      const host = activeHost;
      const guest = activeGuest;
      if (!pinned || !host || !guest) return failed("remount-not-ready");
      const { host: expectedHost, guest: old } = pinned;
      sampling = true;
      try {
        const at = transitionTime(deadlineMs);
        if (typeof at === "string") return failed(at);
        const pair = readPair(host, guest, { hostTargetId: expectedHost.targetId, guestTargetId: old.targetId });
        if (typeof pair === "string") return failed(pair);
        const checkedAt = transitionTime(deadlineMs);
        if (typeof checkedAt === "string") return failed(checkedAt);
        const bindingFailure = checkPairBindings(host, guest, pair);
        if (bindingFailure) return failed(bindingFailure);
        const started = stamp(checkedAt);
        retiredObjects.add(guest.contents);
        retiredContentsIds.add(old.contentsId);
        retiredTargetIds.add(old.targetId);
        latestRemount = Object.freeze({
          started, deadlineMs, oldGuestTargetId: old.targetId, oldGuestContentsId: old.contentsId,
          oldGuestDestroyed: null, completed: null,
        });
        return { ok: true, started };
      } catch {
        return failed("source-unavailable");
      } finally {
        sampling = false;
      }
    },
    sample({ hostTargetId, guestTargetId }) {
      if (failure || sampling) return failed("observer-gap");
      const host = activeHost;
      const guest = activeGuest;
      const remount = pendingRemount();
      sampling = true;
      try {
        if (remount) {
          const at = transitionTime(remount.deadlineMs);
          if (typeof at === "string") return failed(at);
          if (!remount.oldGuestDestroyed || !retiringGuest) return failed("remount-not-ready");
          if (retiredTargetIds.has(guestTargetId) ||
              fromDevToolsTargetId(remount.oldGuestTargetId) !== undefined) return failed("stale-guest");
        }
        if (!host || !guest || !guestAttached) return failed("missing-attachment");
        if (!isMetadataId(hostTargetId) || !isMetadataId(guestTargetId) || hostTargetId === guestTargetId) {
          return failed("invalid-targets");
        }
        const requested = { hostTargetId, guestTargetId };
        const pair = readPair(host, guest, requested, remount !== null);
        if (typeof pair === "string") return failed(pair);
        let at = pair.monotonicMs;
        if (remount && retiringGuest) {
          const { contents } = retiringGuest;
          const retired = subscriptions.filter(({ source }) => source === contents);
          for (const subscription of retired) {
            if (!listenersIntact()) return failed("observer-gap");
            removeSubscription(subscription);
            if (cleanupFailed || failure) return failed("observer-gap");
            subscriptions.splice(subscriptions.indexOf(subscription), 1);
          }
          if (fromDevToolsTargetId(remount.oldGuestTargetId) !== undefined) return failed("stale-guest");
          // Removing old listeners can synchronously call other Electron listeners.
          const confirmed = readPair(host, guest, requested, true);
          if (typeof confirmed === "string") return failed(confirmed);
          if (!sameIdentity(pair.host, confirmed.host) || !sameIdentity(pair.guest, confirmed.guest)) {
            return failed("identity-drift");
          }
          const checkedAt = transitionTime(remount.deadlineMs, remount.oldGuestTargetId);
          if (typeof checkedAt === "string") return failed(checkedAt);
          const bindingFailure = checkPairBindings(host, guest, confirmed);
          if (bindingFailure) return failed(bindingFailure);
          at = checkedAt;
        }
        const sampled = stamp(at);
        if (remount) {
          latestRemount = Object.freeze({
            ...remount, completed: Object.freeze({ ...sampled, targetId: guestTargetId, contentsId: guest.contentsId }),
          });
          retiringGuest = null;
        }
        pinned = { host: pair.host, guest: pair.guest };
        return { ok: true, receipt: Object.freeze({ ...sampled, ...pinned }) };
      } catch {
        return failed("source-unavailable");
      } finally {
        sampling = false;
      }
    },
    invalidate() { stop("observer-gap"); },
    evidence() { return { guestAttached, failure, cleanupFailed, ...(latestRemount ? { remount: latestRemount } : {}) }; },
    dispose() { stop("disposed"); },
  };
}
