// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { ArtifactRecord } from "@/types/artifacts";
import { ArtifactDetailPanel } from ".";
import { formatBytes } from "./helpers";

vi.mock("@/components/ui/tabs", () => ({
  Tabs: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TabsList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TabsTrigger: ({ children }: { children: ReactNode }) => <button type="button">{children}</button>,
  TabsContent: ({ children }: { children: ReactNode }) => <section>{children}</section>,
}));

vi.mock("@/components/ui/scroll-area", () => ({
  ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("../RefPreview", () => ({ RefPreview: () => <div data-testid="ref-preview" /> }));
vi.mock("./json-viewer", () => ({ JsonViewer: () => <div data-testid="json-viewer" /> }));

afterEach(() => cleanup());

const artifact: ArtifactRecord = {
  id: "export:export-video:detail-001",
  projectId: "project-1",
  chapterId: "chapter-001",
  stage: "export",
  kind: "export-video",
  state: "active",
  name: "shot.png",
  createdAt: 1,
  updatedAt: 1,
  bytes: 12,
  physicalRefs: [{ type: "project-file", path: "exports/chapter-001/shot.png", bytes: 12 }],
  upstreamIds: [],
  downstreamIds: [],
  deletePolicy: "delete-exclusive-downstream",
};

describe("ArtifactDetailPanel", () => {
  it.each(["输入名称...", "保存字段", "取消编辑字段"])(
    "uses Escape from %s to discard the field draft before dismissing the detail",
    (focusedControl) => {
      const onClose = vi.fn();
      const onMetadataUpdate = vi.fn();
      render(<ArtifactDetailPanel artifact={artifact} isOpen onClose={onClose} onMetadataUpdate={onMetadataUpdate} />);

      fireEvent.click(screen.getAllByRole("button", { name: "编辑字段" })[0]);
      const field = screen.getByPlaceholderText("输入名称...");
      fireEvent.change(field, { target: { value: "unsaved.png" } });
      const target = focusedControl === "输入名称..." ? field : screen.getByRole("button", { name: focusedControl });
      act(() => target.focus());
      expect(document.activeElement).toBe(target);
      fireEvent.keyDown(target, { key: "Escape" });

      expect(onClose).not.toHaveBeenCalled();
      expect(onMetadataUpdate).not.toHaveBeenCalled();
      expect(screen.queryByPlaceholderText("输入名称...")).toBeNull();
      const detail = screen.getByRole("dialog", { name: artifact.name });
      fireEvent.keyDown(detail, { key: "Escape" });
      expect(onClose).toHaveBeenCalledOnce();
    },
  );

  it("opens the containing folder in the artifact center instead of only the OS file manager", () => {
    const onOpenFolder = vi.fn();
    const onClose = vi.fn();

    render(
      <ArtifactDetailPanel
        artifact={artifact}
        isOpen
        onClose={onClose}
        onOpenFolder={onOpenFolder}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "在产物中心打开文件夹",
      }),
    );

    expect(onOpenFolder).toHaveBeenCalledWith("exports/chapter-001");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows a top-level folder action for live project-file URLs", () => {
    const onOpenFolder = vi.fn();
    render(
      <ArtifactDetailPanel
        artifact={{
          ...artifact,
          physicalRefs: [{
            type: "project-file",
            path: "project-file://project-1/exports/chapter-001/shot.png",
            bytes: 12,
          }],
        }}
        isOpen
        onClose={vi.fn()}
        onOpenFolder={onOpenFolder}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "在产物中心打开文件夹" }));

    expect(onOpenFolder).toHaveBeenCalledWith("exports/chapter-001");
  });

  it("opens the containing physical folder in the OS file manager", async () => {
    const getAbsolutePath = vi.fn().mockResolvedValue("/tmp/project-1/exports/chapter-001/shot.png");
    const openPath = vi.fn().mockResolvedValue({ success: true });
    vi.stubGlobal("projectFiles", { getAbsolutePath });
    vi.stubGlobal("electronAPI", { openPath });

    render(
      <ArtifactDetailPanel
        artifact={artifact}
        isOpen
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "弹出产物文件夹" }));

    await vi.waitFor(() => {
      expect(getAbsolutePath).toHaveBeenCalledWith("project-file://project-1/exports/chapter-001/shot.png");
      expect(openPath).toHaveBeenCalledWith("/tmp/project-1/exports/chapter-001");
    });
    vi.unstubAllGlobals();
  });

  it("offers the owning workflow as the only content-editing entry point", () => {
    const onOpenWorkflow = vi.fn();
    const workflowArtifact = { ...artifact, editRoute: "/script/episode/1" };

    render(
      <ArtifactDetailPanel
        artifact={workflowArtifact}
        isOpen
        onClose={vi.fn()}
        onOpenWorkflow={onOpenWorkflow}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "前往所属工作流" }));
    expect(onOpenWorkflow).toHaveBeenCalledWith(workflowArtifact);
  });

  it("shows zero-byte metadata and physical references as 0 B", () => {
    const zeroByteArtifact = {
      ...artifact,
      bytes: 0,
      physicalRefs: [{ type: "project-file" as const, path: "exports/chapter-001/empty.json", bytes: 0 }],
    };

    render(
      <ArtifactDetailPanel
        artifact={zeroByteArtifact}
        isOpen
        onClose={vi.fn()}
      />,
    );

    expect(formatBytes(0)).toBe("0 B");
    expect(screen.getByText("0 B")).toBeTruthy();
  });
});
