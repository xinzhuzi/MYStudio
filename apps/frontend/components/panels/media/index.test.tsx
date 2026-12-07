// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaFile, MediaFolder } from "@/types/media";
import { MediaView } from "./index";
import { MediaItemPreview } from "./MediaLibraryGrid";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";

const mocks = vi.hoisted(() => ({
  activeProject: { id: "project-1" } as { id: string } | null,
  shareMedia: false,
  currentFolderId: null as string | null,
  mediaFiles: [] as MediaFile[],
  folders: [] as MediaFolder[],
  addMediaFile: vi.fn(),
  removeMediaFile: vi.fn(),
  addFolder: vi.fn(),
  renameFolder: vi.fn(),
  deleteFolder: vi.fn(),
  setCurrentFolder: vi.fn(),
  renameMediaFile: vi.fn(),
  moveToFolder: vi.fn(),
  getOrCreateCategoryFolder: vi.fn(() => "upload-folder"),
  setPreviewItem: vi.fn(),
  setStoryboardImage: vi.fn(),
  setStoryboardStatus: vi.fn(),
  setProjectFolderId: vi.fn(),
  setActiveTab: vi.fn(),
  projectListeners: new Set<() => void>(),
  exposeTemporary: false,
}));

vi.mock("@/stores/media/media-store", () => ({
  SYSTEM_CATEGORIES: [],
  generateVideoThumbnail: vi.fn(),
  getMediaDuration: vi.fn(),
  useMediaStore: Object.assign(() => ({
    mediaFiles: mocks.mediaFiles,
    folders: mocks.folders,
    currentFolderId: mocks.currentFolderId,
    addMediaFile: mocks.addMediaFile,
    removeMediaFile: mocks.removeMediaFile,
    addFolder: mocks.addFolder,
    renameFolder: mocks.renameFolder,
    deleteFolder: mocks.deleteFolder,
    setCurrentFolder: mocks.setCurrentFolder,
    renameMediaFile: mocks.renameMediaFile,
    moveToFolder: mocks.moveToFolder,
    getOrCreateCategoryFolder: mocks.getOrCreateCategoryFolder,
  }), {
    getState: () => mocks,
    subscribe: () => () => {},
  }),
}));

vi.mock("@/stores/project/project-store", () => ({
  useProjectStore: Object.assign(() => ({ activeProject: mocks.activeProject }), {
    getState: () => ({ activeProjectId: mocks.activeProject?.id }),
    subscribe: (listener: () => void) => {
      mocks.projectListeners.add(listener);
      return () => { mocks.projectListeners.delete(listener); };
    },
  }),
}));

vi.mock("@/stores/app/app-settings-store", () => ({
  useAppSettingsStore: Object.assign(() => ({
    resourceSharing: { shareMedia: mocks.shareMedia },
  }), {
    getState: () => ({ resourceSharing: { shareMedia: mocks.shareMedia }, storagePaths: { basePath: "/test" } }),
    subscribe: () => () => {},
  }),
}));

vi.mock("@/stores/playback/preview-store", () => ({
  usePreviewStore: () => ({ setPreviewItem: mocks.setPreviewItem }),
}));

vi.mock("@/stores/director/director-store", () => {
  const useDirectorStore = Object.assign(
    () => ({
      setStoryboardImage: mocks.setStoryboardImage,
      setStoryboardStatus: mocks.setStoryboardStatus,
      setProjectFolderId: mocks.setProjectFolderId,
    }),
    {
      getState: () => ({
        setSplitScenes: vi.fn(),
        setStoryboardConfig: vi.fn(),
      }),
    },
  );
  return { useDirectorStore };
});

vi.mock("@/stores/navigation/media-panel-store", () => ({
  useMediaPanelStore: () => ({ setActiveTab: mocks.setActiveTab }),
}));

vi.mock("@/lib/media/media-processing", () => ({
  processMediaFiles: vi.fn(),
}));

vi.mock("./media-view-helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./media-view-helpers")>();
  return {
    ...actual,
    getFilteredMediaItems: (...args: Parameters<typeof actual.getFilteredMediaItems>) =>
      mocks.exposeTemporary ? args[0] : actual.getFilteredMediaItems(...args),
  };
});

vi.mock("./media-context-menus", () => ({
  FolderContextMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
  MediaItemWithContextMenu: ({ children, item, onRemove }: {
    children: ReactNode;
    item: MediaFile;
    onRemove: (event: React.MouseEvent, id: string) => Promise<void>;
  }) => (
    <>{children}<button type="button" onClick={(event) => void onRemove(event, item.id)}>删除 {item.name}</button></>
  ),
  getFolderIcon: () => () => <span />,
}));

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogFooter: ({ children }: { children: ReactNode }) => <footer>{children}</footer>,
}));

beforeEach(() => {
  mocks.activeProject = { id: "project-1" };
  mocks.shareMedia = false;
  mocks.currentFolderId = null;
  mocks.mediaFiles = [];
  mocks.folders = [];
  mocks.exposeTemporary = false;
});

afterEach(() => {
  cleanup();
  useConfirmDialogStore.getState().cancelAll();
  vi.clearAllMocks();
});

describe("MediaView", () => {
  it("preserves the compact image URL and replaces a broken thumbnail in place", () => {
    const item: MediaFile = { id: "thumb", name: "缩略图", type: "image", url: "blob:test-thumb" };
    const { container } = render(<MediaItemPreview item={item} compact />);
    const image = screen.getByRole("img", { name: item.name });
    expect(image.getAttribute("src")).toBe(item.url);
    fireEvent.error(image);
    expect(container.querySelector("[data-local-image-failed]")).not.toBeNull();
    expect(screen.queryByRole("img", { name: item.name })).toBeNull();
  });

  it("declines duplicate and project A–B–A delete intents for temporary media", async () => {
    mocks.shareMedia = true;
    // Exercise the legacy callback without changing the real library's filtering contract.
    mocks.exposeTemporary = true;
    mocks.mediaFiles = [{ id: "temp", name: "临时图", type: "image", url: "blob:temp", ephemeral: true, folderId: null }];
    render(<MediaView />);
    const button = screen.getByRole("button", { name: "删除 临时图" });
    const decide = async (ok: boolean, switchProject = false) => {
      fireEvent.click(button);
      fireEvent.click(button);
      const { current, queue, answer } = useConfirmDialogStore.getState();
      expect(current?.title).toContain("临时图");
      expect(queue).toHaveLength(0);
      await act(async () => {
        if (switchProject) {
          mocks.activeProject = { id: "project-2" };
          mocks.projectListeners.forEach((listener) => listener());
          mocks.activeProject = { id: "project-1" };
          mocks.projectListeners.forEach((listener) => listener());
        }
        answer(current!.id, ok);
      });
    };
    await decide(false);
    await decide(true, true);
    expect(mocks.removeMediaFile).not.toHaveBeenCalled();
    await decide(true);
    expect(mocks.removeMediaFile).toHaveBeenCalledExactlyOnceWith("project-1", "temp");
  });
  it("mounts the empty library without starting media processing", () => {
    render(<MediaView />);

    expect(screen.getByText("0 文件夹, 0 文件")).toBeTruthy();
    expect(screen.getByText("拖放文件到这里")).toBeTruthy();
    expect(screen.getByText("或点击上传按钮")).toBeTruthy();
  });

  it("opens the hidden file picker from the upload action", () => {
    const { container } = render(<MediaView />);
    const fileInput = container.querySelector<HTMLInputElement>(
      'input[type="file"]',
    );
    expect(fileInput).not.toBeNull();
    const click = vi.spyOn(fileInput!, "click");

    fireEvent.click(screen.getByRole("button", { name: "上传" }));

    expect(click).toHaveBeenCalledTimes(1);
  });

  it("creates a project-scoped folder from the controlled dialog", () => {
    const { container } = render(<MediaView />);
    const folderButton = container
      .querySelector("svg.lucide-folder-plus")
      ?.closest("button");
    expect(folderButton).not.toBeNull();

    fireEvent.click(folderButton!);
    fireEvent.change(screen.getByPlaceholderText("文件夹名称"), {
      target: { value: "素材" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建" }));

    expect(mocks.addFolder).toHaveBeenCalledWith("素材", null, "project-1");
  });

  it("switches populated media into list mode and previews the selected item", () => {
    mocks.folders = [
      {
        id: "upload-folder",
        name: "上传文件",
        parentId: null,
        isSystem: true,
        createdAt: 1,
      },
    ];
    mocks.mediaFiles = [
      {
        id: "video-1",
        name: "演示片段",
        type: "video",
        url: "local-video://demo.mp4",
        duration: 65,
        folderId: null,
        projectId: "project-1",
      },
    ];
    const { container } = render(<MediaView />);

    expect(screen.getByText("上传文件")).toBeTruthy();
    expect(screen.getByText("演示片段")).toBeTruthy();
    const listButton = container
      .querySelector("svg.lucide-list")
      ?.closest("button");
    expect(listButton).not.toBeNull();

    fireEvent.click(listButton!);
    expect(screen.getByText("video · 1:05")).toBeTruthy();
    fireEvent.click(screen.getByText("演示片段"));

    expect(mocks.setPreviewItem).toHaveBeenCalledWith({
      type: "video",
      url: "local-video://demo.mp4",
      name: "演示片段",
    });
  });

  it("drops breadcrumbs that become invisible after a project switch", () => {
    mocks.currentFolderId = "child";
    mocks.folders = [
      {
        id: "parent",
        name: "项目一目录",
        parentId: null,
        projectId: "project-1",
        createdAt: 1,
      },
      {
        id: "child",
        name: "项目一子目录",
        parentId: "parent",
        projectId: "project-1",
        createdAt: 2,
      },
    ];
    const { rerender } = render(<MediaView />);

    expect(screen.getByRole("button", { name: "项目一目录" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "项目一子目录" })).toBeTruthy();

    mocks.activeProject = { id: "project-2" };
    rerender(<MediaView />);

    expect(
      screen.queryByRole("button", { name: "项目一目录" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "项目一子目录" }),
    ).toBeNull();
    expect(mocks.setCurrentFolder).toHaveBeenCalledWith(null);
  });
});
