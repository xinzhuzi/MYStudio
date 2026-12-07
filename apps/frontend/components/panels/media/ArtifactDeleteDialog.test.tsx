// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { DeletionPlan } from "@/types/artifacts";
import { ArtifactDeleteDialog } from "./ArtifactDeleteDialog";

afterEach(() => cleanup());

function makePlan(overrides: Partial<DeletionPlan> = {}): DeletionPlan {
  return {
    planId: "plan-1",
    schemaVersion: "1.0.0",
    projectId: "project-1",
    chapterId: "chapter-001",
    scope: "chapter",
    selectedArtifactIds: [],
    createdAt: 1,
    fingerprint: "fingerprint-1",
    deleteItems: [{
      artifactId: "export:export-video:chapter-001-final",
      kind: "export-video",
      stage: "export",
      name: "chapter-001-final.mp4",
      bytes: 2048,
      physicalPath: "/project/exports/chapter-001/chapter-001-final.mp4",
      physicalHash256: "sha256-delete",
      physicalRefs: [{
        type: "project-file",
        path: "exports/chapter-001/chapter-001-final.mp4",
        bytes: 1024,
      }],
      upstreamOwnerIds: ["production:production-track:track-1"],
      reason: "章节独占导出",
    }],
    migrateItems: [{
      artifactId: "assets:character-variant:variant-1",
      kind: "character-variant",
      stage: "assets",
      name: "保留角色变体",
      bytes: 4096,
      physicalPath: "/project/workflow-images/chapter-001/variant.png",
    }],
    retainItems: [{
      artifactId: "assets:base-character:character-1",
      kind: "base-character",
      stage: "assets",
      name: "共享角色",
      bytes: 8192,
      upstreamOwnerIds: ["chapter-002"],
    }],
    blockerItems: [],
    backupImpact: [{
      format: "mixed-multi-chapter-backup",
      filePath: "/project/backups/studio-state.json.bak",
      action: "rewrite",
      reason: "仅剔除 chapter-001",
    }],
    byteTotals: {
      deleteBytes: 2048,
      migrateBytes: 4096,
      retainBytes: 8192,
      totalBytes: 14336,
    },
    confirmationRequired: { type: "chapter-title", value: "第一章" },
    executionAllowed: true,
    ...overrides,
  };
}

describe("ArtifactDeleteDialog", () => {
  it("lets only the topmost dialog handle Escape", () => {
    const onClose = vi.fn();
    function StackedDialogs() {
      const [deleteOpen, setDeleteOpen] = useState(true);
      const [topOpen, setTopOpen] = useState(false);
      return (
        <>
          <ArtifactDeleteDialog isOpen={deleteOpen} plan={makePlan()} onExecute={vi.fn()} onClose={() => {
            onClose();
            setDeleteOpen(false);
          }} />
          <button type="button" onClick={() => setTopOpen(true)}>显示上层提示</button>
          <Dialog open={topOpen} onOpenChange={setTopOpen}>
            <DialogContent>
              <DialogTitle>上层提示</DialogTitle>
              <DialogDescription>上层提示内容</DialogDescription>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<StackedDialogs />);
    const openTop = screen.getByText("显示上层提示");
    fireEvent.click(openTop);
    fireEvent.keyDown(screen.getByRole("dialog", { name: "上层提示" }), { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "上层提示" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByPlaceholderText("输入确认值"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("does not dismiss on Escape while the confirmed request is pending", async () => {
    const onClose = vi.fn();
    const onExecute = vi.fn().mockRejectedValue(new Error("测试删除错误"));
    render(<ArtifactDeleteDialog isOpen plan={makePlan()} onClose={onClose} onExecute={onExecute} />);

    const input = screen.getByPlaceholderText("输入确认值");
    fireEvent.change(input, { target: { value: "第一章" } });
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
    fireEvent.keyDown(input, { key: "Escape" });

    expect(onClose).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toContain("测试删除错误");
  });

  it("shows delete items, backup impact and item evidence", () => {
    render(
      <ArtifactDeleteDialog
        isOpen
        plan={makePlan()}
        onClose={vi.fn()}
        onExecute={vi.fn()}
      />,
    );

    // Title — the dialog title contains "确认删除"
    expect(screen.getAllByText(/确认删除/).length).toBeGreaterThan(0);
    // Permanent warning
    expect(screen.getByText(/永久删除/)).toBeTruthy();

    // Delete group item
    expect(screen.getByText("chapter-001-final.mp4")).toBeTruthy();
    expect(screen.getByText("章节独占导出")).toBeTruthy();

    // Migrate group
    expect(screen.getByText("保留角色变体")).toBeTruthy();

    // Retain group
    expect(screen.getByText("共享角色")).toBeTruthy();

    // Backup impact
    expect(screen.getByText("/project/backups/studio-state.json.bak")).toBeTruthy();
    expect(screen.getByText("REWRITE")).toBeTruthy();

    // Byte totals — use getAllByText since bytes appear in multiple badges
    expect(screen.getAllByText("2 KB").length).toBeGreaterThan(0);
  });

  it("requires the exact chapter confirmation before executing", async () => {
    const onExecute = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <ArtifactDeleteDialog
        isOpen
        plan={makePlan()}
        onClose={onClose}
        onExecute={onExecute}
      />,
    );

    const confirmButton = screen.getByRole("button", { name: "确认删除" });
    const input = screen.getByPlaceholderText("输入确认值");
    expect(confirmButton.hasAttribute("disabled")).toBe(true);

    fireEvent.change(input, { target: { value: "第一章 " } });
    expect(confirmButton.hasAttribute("disabled")).toBe(true);
    fireEvent.change(input, { target: { value: "第一章" } });
    expect(confirmButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(confirmButton);

    await waitFor(() => expect(onExecute).toHaveBeenCalledWith({ type: "chapter", chapterTitle: "第一章" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps execution disabled when the plan contains blockers", () => {
    render(
      <ArtifactDeleteDialog
        isOpen
        plan={makePlan({
          executionAllowed: false,
          blockerItems: [{
            artifactId: "unknown:media-file:blocker-1",
            kind: "media-file",
            stage: "media-library",
            name: "未知归属文件",
            reason: "无法判定章节归属",
          }],
        })}
        onClose={vi.fn()}
        onExecute={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("输入确认值"), { target: { value: "第一章" } });
    expect(screen.getByRole("button", { name: "确认删除" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("无法判定章节归属")).toBeTruthy();
  });
});
