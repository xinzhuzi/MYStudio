// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtifactStage } from "@/types/artifacts";
import { ArtifactTree, type ArtifactTreeProject } from "./ArtifactTree";

afterEach(cleanup);

const project: ArtifactTreeProject = {
  id: "project-1",
  name: "项目一",
  fileTree: [
    {
      path: "exports",
      name: "exports",
      type: "directory",
      children: [
        {
          path: "exports/chapter-001",
          name: "chapter-001",
          type: "directory",
          children: [{ path: "exports/chapter-001/final.mp4", name: "final.mp4", type: "file", artifactIds: ["artifact-1"] }],
        },
      ],
    },
  ],
  chapters: [{
    id: "chapter-001",
    label: "第 1 章",
    count: 1,
    stages: [{ id: "export" as ArtifactStage, label: "导出输出", count: 1 }],
  }],
};

describe("ArtifactTree", () => {
  it("uses one tab stop and arrows move between visible files in tree order", () => {
    const onExpandToggle = vi.fn();
    const onDirectoryClick = vi.fn();
    render(<ArtifactTree
      projects={[project]}
      expandedNodes={new Set(["files:project-1"])}
      onExpandToggle={onExpandToggle}
      onDirectoryClick={onDirectoryClick}
    />);
    const tree = screen.getByRole("tree", { name: "项目产物文件树" });
    const files = screen.getByRole("treeitem", { name: /本地文件/ });
    const exports = screen.getByRole("treeitem", { name: "exports" });
    files.focus();
    fireEvent.keyDown(files, { key: "ArrowDown" });
    expect(document.activeElement).toBe(exports);
    expect(Array.from(tree.querySelectorAll("[tabindex='0']"))).toEqual([exports]);
    fireEvent.keyDown(exports, { key: "ArrowRight" });
    expect(onExpandToggle).toHaveBeenCalledExactlyOnceWith("file:project-1:exports");
    fireEvent.keyDown(exports, { key: "Enter" });
    expect(onDirectoryClick).toHaveBeenCalledExactlyOnceWith("exports");
    fireEvent.keyDown(exports, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(files);
  });

  it("renders local files → folders/files and chapter → stage branches directly in single-project mode", () => {
    const onExpandToggle = vi.fn();
    const onDirectoryClick = vi.fn();
    const onFileClick = vi.fn();
    const onChapterClick = vi.fn();
    const onStageClick = vi.fn();

    render(
      <ArtifactTree
        projects={[project]}
        activeProjectId="project-1"
        expandedNodes={new Set([
          "files:project-1",
          "file:project-1:exports",
          "file:project-1:exports/chapter-001",
          "chapter:project-1:chapter-001",
        ])}
        onExpandToggle={onExpandToggle}
        onDirectoryClick={onDirectoryClick}
        onFileClick={onFileClick}
        onChapterClick={onChapterClick}
        onStageClick={onStageClick}
      />,
    );

    // In single project mode, redundant root node "项目一" is omitted as sidebar header has it.
    expect(screen.queryByRole("treeitem", { name: /项目一/ })).toBeNull();
    expect(screen.getByRole("treeitem", { name: /本地文件/ })).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: "exports" })).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: "chapter-001" })).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: /final\.mp4/ })).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: /第 1 章/ })).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: /导出输出/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("treeitem", { name: "exports" }));
    fireEvent.click(screen.getByRole("treeitem", { name: /final\.mp4/ }));
    fireEvent.click(screen.getByRole("treeitem", { name: /第 1 章/ }));
    fireEvent.click(screen.getByRole("treeitem", { name: /导出输出/ }));

    expect(onDirectoryClick).toHaveBeenCalledWith("exports");
    expect(onFileClick).toHaveBeenCalledWith("exports/chapter-001/final.mp4");
    expect(onChapterClick).toHaveBeenCalledWith("chapter-001");
    expect(onStageClick).toHaveBeenCalledWith("export", "chapter-001");

    const toggle = screen.getByRole("button", { name: "折叠 exports" });
    expect(toggle.closest('[role="treeitem"]')).toBeNull();
    fireEvent.click(toggle);
    expect(onExpandToggle).toHaveBeenCalled();
  });

  it("renders project root folder nodes when multiple projects exist", () => {
    const project2 = { ...project, id: "project-2", name: "项目二" };
    render(
      <ArtifactTree
        projects={[project, project2]}
        activeProjectId="project-1"
        expandedNodes={new Set(["project:project-1"])}
      />,
    );

    expect(screen.getByRole("treeitem", { name: /项目一/ })).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: /项目二/ })).toBeTruthy();
  });
});
