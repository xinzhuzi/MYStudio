// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { HOST_SOURCE, PAGE_SOURCE, type ChapterContext } from "./bridge";
import { togglePlay } from "./playerRef";
import { useStore } from "./store";
import type { ProjectData } from "./types";

vi.mock("@remotion/player", () => ({ Player: () => <div /> }));
vi.mock("./playerRef", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./playerRef")>()),
  togglePlay: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
}

const sample = (): ProjectData => ({
  name: "Fixture",
  width: 1920,
  height: 1080,
  fps: 30,
  tracks: [{
    id: "track-1",
    name: "Fixture track",
    clips: [{
      id: "clip-1", cardId: "video-clip", start: 0, duration: 90, inOffset: 0,
      speed: 1, opacity: 1, scale: 1, x: 24, y: 0, props: {},
    }],
  }],
});

let container: HTMLDivElement;
let root: Root;
const postMessage = vi.fn();
const store = () => useStore.getState();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("parent", { postMessage });
  useStore.setState({ project: sample(), selectedClipId: null, past: [], future: [], playhead: 0, pxPerFrame: 2 });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useStore.setState({ project: null, selectedClipId: null, past: [], future: [] });
});

async function mount() {
  await act(async () => root.render(<App />));
}

function node<T extends HTMLElement>(selector: string): T {
  const found = container.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

const pointer = (target: EventTarget, type: string, x = 10) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 10 }));
const key = (target: EventTarget, value: string, options: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(event);
  return event;
};
const dirtyMessages = () => postMessage.mock.calls.filter(([message]) => message.type === "dirty" && message.dirty);
const lastDirty = () => postMessage.mock.calls.filter(([message]) => message.type === "dirty").at(-1)?.[0].dirty;
const hostSays = (message: Record<string, unknown>) =>
  window.dispatchEvent(new MessageEvent("message", { data: { source: HOST_SOURCE, ...message } }));

function chapterContext(episodeId: string, revision: number): ChapterContext["raw"] {
  return {
    originProjectId: "project-1", originEpisodeId: episodeId, baseRevision: revision,
    mediaUrls: [], chapterAudio: [], updatedAt: revision,
    chapterProject: {
      schemaVersion: 1, id: episodeId, projectId: "project-1", episodeId, name: "Fixture chapter",
      revision, sourceSnapshotHash: "fixture", createdBy: "manual", manuallyEdited: false, stale: false,
      renderSettings: {
        width: 1920, height: 1080, fps: 30, codec: "h264", subtitleMode: "burn-in", loudnessLufs: -16, truePeakDbtp: -1,
      },
      tracks: [{ id: "track-1", kind: "text", name: "Captions", order: 0, clipIds: ["clip-1"], muted: false, locked: false }],
      clips: [{
        id: "clip-1", trackId: "track-1", name: "Caption", source: { kind: "text", text: "Fixture", evidence: {} },
        startUs: 0, durationUs: 1_000_000, trimStartUs: 0, speed: 1, volume: 0, muted: true,
      }],
      transitions: [], effects: [], proposals: [], createdAt: 0, updatedAt: revision,
    },
  };
}

function enterText(field: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

test("selecting a clip and focusing the Inspector do not add history or signal dirty", async () => {
  await mount();
  await act(async () => {
    pointer(node(".clip"), "pointerdown");
    pointer(window, "pointerup");
  });
  expect(store().selectedClipId).toBe("clip-1");
  await act(async () => {
    const field = node<HTMLInputElement>('.inspector-scroll .prop-row input:not([type="range"])');
    field.focus();
    field.blur();
  });
  expect(store().past).toHaveLength(0);
  expect(dirtyMessages()).toHaveLength(0);
});

test("a move adds one snapshot only after the clip changes", async () => {
  await mount();
  await act(async () => {
    pointer(node(".clip"), "pointerdown");
    pointer(window, "pointermove", 11);
  });
  expect(store().past).toHaveLength(0);
  await act(async () => {
    pointer(window, "pointermove", 40);
    pointer(window, "pointermove", 54);
    pointer(window, "pointerup", 54);
  });
  expect(store().past).toHaveLength(1);
  expect(store().past[0].tracks[0].clips[0].start).toBe(0);
  expect(store().project?.tracks[0].clips[0].start).toBe(22);
  expect(dirtyMessages()).toHaveLength(1);
});

test("a coordinate accepts an empty draft and a minus sign, with one undo for the edit", async () => {
  store().select("clip-1");
  await mount();
  const row = [...container.querySelectorAll<HTMLLabelElement>(".prop-row")].find((item) => item.textContent?.includes("位移 X"));
  const field = row?.querySelector("input");
  if (!field) throw new Error("Missing X field");
  await act(async () => field.focus());
  await act(async () => enterText(field, ""));
  expect(field.value).toBe("");
  expect(store().project?.tracks[0].clips[0].x).toBe(24);
  await act(async () => enterText(field, "-"));
  expect(field.value).toBe("-");
  expect(store().past).toHaveLength(0);
  await act(async () => enterText(field, "-1"));
  await act(async () => enterText(field, "-120"));
  await act(async () => field.blur());
  expect(store().project?.tracks[0].clips[0].x).toBe(-120);
  expect(store().past).toHaveLength(1);
  expect(store().past[0].tracks[0].clips[0].x).toBe(24);
});

test("no track means no clip selection or history until a track is created", async () => {
  useStore.setState({ project: { ...sample(), tracks: [] } });
  store().addClip("video-clip");
  expect(store().selectedClipId).toBeNull();
  expect(store().past).toHaveLength(0);
  await mount();
  await act(async () => node<HTMLButtonElement>(".tl-empty button").click());
  expect(store().project?.tracks).toHaveLength(1);
});

test("Space and undo work while a range or loop checkbox has focus", async () => {
  store().commit();
  store().updateClip("clip-1", { x: 50 });
  await mount();
  const slider = node<HTMLInputElement>('.tl-toolbar input[type="range"]');
  const loop = node<HTMLInputElement>('.loop-toggle input[type="checkbox"]');
  expect(slider.max).toBe("10");
  await act(async () => {
    slider.focus();
    expect(key(slider, " ").defaultPrevented).toBe(true);
    loop.focus();
    expect(key(loop, " ").defaultPrevented).toBe(true);
    expect(key(loop, "z", { metaKey: true }).defaultPrevented).toBe(true);
  });
  expect(togglePlay).toHaveBeenCalledTimes(2);
  expect(loop.checked).toBe(true);
  expect(store().project?.tracks[0].clips[0].x).toBe(24);
});

test("track confirmation consumes Escape without calling the host or native confirm", async () => {
  vi.stubGlobal("confirm", vi.fn(() => false));
  await mount();
  const remove = node<HTMLButtonElement>(".track-actions button:last-child");
  await act(async () => remove.click());
  expect(window.confirm).not.toHaveBeenCalled();
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]');
  expect(dialog?.textContent).toContain("Fixture track");
  expect(dialog?.textContent).toContain("1");
  expect(document.activeElement?.textContent).toBe("取消");
  await act(async () => { key(document.activeElement!, "Escape"); });
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(store().project?.tracks).toHaveLength(1);
  expect(postMessage).not.toHaveBeenCalledWith({ source: "manying-workbench-page", type: "close-request" }, "*");
  await act(async () => { key(window, "Escape"); });
  expect(postMessage).toHaveBeenCalledWith({ source: "manying-workbench-page", type: "close-request" }, "*");
});

test("only the acknowledged snapshot is clean when undo and redo cross a save", async () => {
  await mount();
  await act(async () => { hostSays({ type: "context", context: chapterContext("chapter-1", 1) }); });
  const edit = (x: number) => {
    store().commit();
    store().updateClip("wbc_clip-1", { x });
  };
  await act(async () => { edit(10); });
  await act(async () => { hostSays({ type: "save-requested", requestId: "save-a" }); });
  expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
    source: PAGE_SOURCE, type: "save", requestId: "save-a",
    project: expect.objectContaining({ tracks: [expect.objectContaining({ clips: [expect.objectContaining({ x: 10 })] })] }),
  }), "*");
  await act(async () => { edit(20); });
  await act(async () => { hostSays({ type: "saved", requestId: "save-a", ok: true }); });
  expect(lastDirty()).toBe(true);
  await act(async () => { store().undo(); });
  expect(store().project?.tracks[0].clips[0].x).toBe(10);
  expect(lastDirty()).toBe(false);
  await act(async () => { store().undo(); });
  expect(store().project?.tracks[0].clips[0].x).toBe(0);
  expect(lastDirty()).toBe(true);
  await act(async () => { store().redo(); });
  expect(lastDirty()).toBe(false);
  await act(async () => { store().redo(); });
  expect(lastDirty()).toBe(true);
});

test.each(["chapter-1", "chapter-2"])("invalidates an open track confirmation when %s loads with the same track ID", async (nextChapter) => {
  await mount();
  await act(async () => { hostSays({ type: "context", context: chapterContext("chapter-1", 1) }); });
  await act(async () => node<HTMLButtonElement>(".track-actions button:last-child").click());
  const staleConfirm = node<HTMLButtonElement>('[role="alertdialog"] .danger');
  await act(async () => {
    hostSays({ type: "context", context: chapterContext(nextChapter, 2) });
    staleConfirm.click();
  });
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(store().project?.tracks.map((track) => track.id)).toEqual(["wbt_track-1"]);
  expect(store().past).toHaveLength(0);
  await act(async () => node<HTMLButtonElement>(".track-actions button:last-child").click());
  await act(async () => node<HTMLButtonElement>('[role="alertdialog"] .danger').click());
  expect(store().project?.tracks).toHaveLength(0);
});
