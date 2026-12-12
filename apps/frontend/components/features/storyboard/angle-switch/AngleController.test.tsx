// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DraggableMediaItem } from "@/components/features/media/draggable-item";
import { AngleController } from "./AngleController";

vi.mock("@/stores/playback/playback-store", () => ({
  usePlaybackStore: (selector: (state: { currentTime: number }) => number) => selector({ currentTime: 1 }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("keeps one mousemove listener through successive orbit updates", () => {
  const listener = vi.spyOn(window, "addEventListener");
  const onAngleChange = vi.fn();
  const { container } = render(<AngleController onAngleChange={onAngleChange} />);
  const orbit = container.querySelector("svg")?.parentElement;
  expect(orbit).toBeTruthy();
  fireEvent.mouseDown(orbit!, { clientX: 0, clientY: 0 });
  fireEvent.mouseMove(window, { clientX: 100, clientY: 0 });
  fireEvent.mouseMove(window, { clientX: 200, clientY: 0 });
  fireEvent.mouseUp(window);
  expect(listener.mock.calls.filter(([event]) => event === "mousemove")).toHaveLength(1);
  expect(onAngleChange).toHaveBeenCalledTimes(2);
});

it("adjusts azimuth and elevation with the keyboard", () => {
  const onAngleChange = vi.fn();
  render(<AngleController onAngleChange={onAngleChange} />);
  const orbit = screen.getByRole("slider", { name: "调整视角" });
  fireEvent.keyDown(orbit, { key: "ArrowRight" });
  expect(onAngleChange).toHaveBeenLastCalledWith(expect.objectContaining({ direction: "right-side" }));
  fireEvent.keyDown(orbit, { key: "ArrowUp" });
  expect(onAngleChange).toHaveBeenLastCalledWith(expect.objectContaining({ elevation: "elevated" }));
});

it("does not duplicate suffixes in 9 to 18 character media labels", () => {
  const name = "twelve-frame.png";
  render(<DraggableMediaItem name={name} preview={<span />} dragData={{ id: "fixture" }} />);
  expect(screen.getByTitle(name).textContent).toBe(name);
});
