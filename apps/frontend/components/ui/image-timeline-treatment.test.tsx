// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ImageTimelineTreatment } from "./image-timeline-treatment";

afterEach(cleanup);

it("stops loading when the image fails and restarts for another image", () => {
  const { rerender } = render(<ImageTimelineTreatment src="missing.png" alt="timeline" />);
  expect(screen.getByText("Loading...")).toBeTruthy();
  fireEvent.error(screen.getByAltText("timeline"));
  expect(screen.queryByText("Loading...")).toBeNull();
  expect(screen.getByText("图片加载失败")).toBeTruthy();

  rerender(<ImageTimelineTreatment src="valid.png" alt="timeline" />);
  expect(screen.getByText("Loading...")).toBeTruthy();
  fireEvent.load(screen.getByAltText("timeline"));
  expect(screen.queryByText("Loading...")).toBeNull();
  expect(screen.queryByText("图片加载失败")).toBeNull();
});
