// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAssetSummary } from "@/types/studio-assets";
import type { StudioAssetLibrary as Library } from "./StudioAssetLibrary";
const mocks = vi.hoisted(() => ({ list: vi.fn(), listFamily: vi.fn(), delete: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn(), empty: [], action: vi.fn() }));
vi.mock("@/lib/bridge/studio-assets", () => ({ getStudioAssetsBridge: () => ({ list: mocks.list, listFamily: mocks.listFamily, delete: mocks.delete }) }));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: mocks.toastSuccess } }));
vi.mock("@/stores/library/props-library-store", () => ({ usePropsLibraryStore: (s: (v: unknown) => unknown) => s({ items: mocks.empty }) }));
vi.mock("@/stores/studio/studio-store", () => ({ useStudioStore: (s: (v: unknown) => unknown) => s({ materials: mocks.empty, entityExtractions: mocks.empty }) }));
vi.mock("@/stores/tts/tts-store", () => ({ useTtsStore: (s: (v: unknown) => unknown) => s({ setActiveProjectId: mocks.action, createVoiceProfile: mocks.action, bindSpeaker: mocks.action }) }));
vi.mock("@/lib/ai/ai-manager", () => ({ aiManager: {} }));
vi.mock("./AddAssetDialog", () => ({ AddAssetDialog: () => null }));
vi.mock("./AssetGenerationBar", () => ({ AssetGenerationBar: () => null }));
// Mock only the viewport-dependent grid; exercise the real query controller.
vi.mock("./audio-grouped-grid", () => ({ AudioGroupedGrid: (p: {
 items: StudioAssetSummary[]; isLoading: boolean; isLoadingMore: boolean; error: string;
 selectedIds: Set<string>; onToggleSelect: (id: string) => void; onOpen: (asset: StudioAssetSummary) => void;
 canLoadMore: boolean; onLoadMore: () => void; onRefresh: () => void;
}) => <div>
 <output data-testid="status">{p.isLoading ? "loading" : p.isLoadingMore ? "appending" : "idle"}</output>
 <output data-testid="error">{p.error}</output><output data-testid="selected">{p.selectedIds.size}</output>
 {p.items.map(i => <span key={i.id}><button onClick={() => p.onToggleSelect(i.id)}>{i.name}</button><output data-testid={`thumb-${i.id}`}>{i.thumbnailUrl ?? ""}</output><button data-testid={`open-${i.id}`} onClick={() => p.onOpen(i)}>open</button></span>)}
 {p.canLoadMore && <button onClick={p.onLoadMore}>next-page</button>}
 <button onClick={p.onRefresh}>refresh-query</button>
 </div> }));
function deferred() {
 let resolve!: (v: { items: StudioAssetSummary[]; total: number }) => void;
 let reject!: (e: Error) => void;
 const promise = new Promise<{ items: StudioAssetSummary[]; total: number }>((a,b) => { resolve=a; reject=b; });
 return { promise, resolve, reject };
}
const row = (id: string): StudioAssetSummary => ({ id, name: id, type: "role", source: "manying-local" });
const result = (...ids: string[]) => ({ items: ids.map(row), total: ids.length });
let StudioAssetLibrary: typeof Library;
let GlobalConfirmDialog: typeof import("@/components/GlobalConfirmDialog")["GlobalConfirmDialog"];
let useAssetDetailViewStore: typeof import("@/stores/assets/asset-detail-view-store")["useAssetDetailViewStore"];
beforeEach(async () => {
  vi.resetModules(); vi.resetAllMocks();
  ({ StudioAssetLibrary } = await import("./StudioAssetLibrary"));
  ({ GlobalConfirmDialog } = await import("@/components/GlobalConfirmDialog"));
  ({ useAssetDetailViewStore } = await import("@/stores/assets/asset-detail-view-store"));
  useAssetDetailViewStore.setState({ target: null, origin: null, closedAt: null });
});
afterEach(cleanup);
async function search(value: string) {
 fireEvent.change(screen.getByPlaceholderText("搜索名称"), { target: { value } });
 await act(async () => { await new Promise(r => setTimeout(r,210)); });
}
async function settle(d: ReturnType<typeof deferred>, ...ids: string[]) { await act(async () => { d.resolve(result(...ids)); }); }

it.each(["cancel", "hidden-and-restored", "confirm"] as const)("batch delete: %s only writes on a fresh confirmation", async (decision) => {
  mocks.list.mockResolvedValue(result("batch-target"));
  mocks.delete.mockResolvedValue(true);
  const viewFor = (active: boolean) => <><StudioAssetLibrary type="role" active={active} /><GlobalConfirmDialog /></>;
  const view = render(viewFor(true));
  await screen.findByText("batch-target");
  fireEvent.click(screen.getByRole("button", { name: "多选" }));
  fireEvent.click(screen.getByRole("button", { name: "batch-target" }));
  fireEvent.click(screen.getByRole("button", { name: "删除(1)" }));
  expect(screen.getByRole("alertdialog", { name: "删除角色库中的 1 个素材" })).toBeTruthy();
  expect(mocks.delete).not.toHaveBeenCalled();
  if (decision === "hidden-and-restored") {
    view.rerender(viewFor(false));
    view.rerender(viewFor(true));
  }
  const answer = decision === "cancel" ? "保留素材" : "删除所选素材";
  await act(async () => fireEvent.click(screen.getByRole("button", { name: answer })));
  if (decision === "confirm") {
    expect(mocks.delete).toHaveBeenCalledExactlyOnceWith("batch-target");
  } else {
    expect(mocks.delete).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "删除(1)" })).toBeTruthy();
  }
});

describe("asset query lifecycle", () => {
 it("invalidates a late success when returning to cached data", async () => {
  const old=deferred(); mocks.list.mockResolvedValueOnce(result("cached")).mockReturnValueOnce(old.promise);
  render(<StudioAssetLibrary type="role" />); await screen.findByText("cached");
  await search("slow"); expect(screen.getByTestId("status").textContent).toBe("loading");
  await search(""); expect(screen.getByTestId("status").textContent).toBe("idle");
  await settle(old,"obsolete"); expect(screen.queryByText("obsolete")).toBeNull(); expect(screen.getByText("cached")).toBeTruthy();
  expect(mocks.list).toHaveBeenCalledTimes(2);
 });
 it("ignores stale rejections without ending the latest loading state", async () => {
  const old=deferred(),latest=deferred(); mocks.list.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
  render(<StudioAssetLibrary type="role" />); await search("latest");
  await act(async () => { old.reject(new Error("obsolete failure")); });
  expect(screen.getByTestId("error").textContent).toBe(""); expect(mocks.toastError).not.toHaveBeenCalled();
  expect(screen.getByTestId("status").textContent).toBe("loading"); await settle(latest,"current"); expect(screen.getByText("current")).toBeTruthy();
 });
 it("clears a current failure when returning to cached data", async () => {
  mocks.list.mockResolvedValueOnce(result("cached")).mockRejectedValueOnce(new Error("active failure"));
  render(<StudioAssetLibrary type="role" />); await screen.findByText("cached"); await search("broken");
  expect(screen.getByTestId("error").textContent).toBe("active failure"); await search("");
  expect(screen.getByTestId("error").textContent).toBe(""); expect(screen.getByText("cached")).toBeTruthy();
 });
 it("deduplicates append results and rejects old pages after search", async () => {
  const page=deferred(); mocks.list.mockResolvedValueOnce({ ...result("first"), total:4 }).mockResolvedValueOnce({ ...result("first","second"), total:4 }).mockReturnValueOnce(page.promise).mockResolvedValueOnce(result("filtered"));
  render(<StudioAssetLibrary type="role" />); await screen.findByText("first"); fireEvent.click(screen.getByText("next-page")); await screen.findByText("second");
  expect(screen.getAllByText("first")).toHaveLength(1); expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({offset:1,limit:60}));
  fireEvent.click(screen.getByText("next-page")); await search("filtered"); await settle(page,"wrong-page");
  expect(screen.queryByText("wrong-page")).toBeNull(); expect(screen.queryByText("first")).toBeNull(); expect(screen.getByText("filtered")).toBeTruthy();
 });
 it("refreshes cached data and clears selection on search and category changes", async () => {
  mocks.list.mockResolvedValueOnce(result("first")).mockResolvedValueOnce(result("refreshed")).mockResolvedValueOnce(result("filtered")).mockResolvedValueOnce(result("new-category"));
  render(<StudioAssetLibrary type="tool" />); await screen.findByText("first"); fireEvent.click(screen.getByText("refresh-query")); await screen.findByText("refreshed");
  expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({refresh:true,category:"货币"}));
  fireEvent.click(screen.getByText("refreshed")); expect(screen.getByTestId("selected").textContent).toBe("1"); await search("filtered"); expect(screen.getByTestId("selected").textContent).toBe("0");
  fireEvent.click(screen.getByText("filtered")); fireEvent.click(screen.getByText("灵草")); await screen.findByText("new-category");
  expect(screen.getByTestId("selected").textContent).toBe("0"); expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({category:"灵草"}));
 });
 it("ignores errors after unmount", async () => {
  const old=deferred(); mocks.list.mockReturnValueOnce(old.promise);
  const view=render(<StudioAssetLibrary type="role" />); view.unmount();
  await act(async () => { old.reject(new Error("unmounted")); }); expect(mocks.toastError).not.toHaveBeenCalled();
 });
});

describe("1120 详情独立页:卡片点击经 detail-view store 下钻(主入口)", () => {
 it("点角色卡→openFromLibrary 落 target+origin(族聚显拉取已随详情视图自取,本层零拉)", async () => {
  mocks.list.mockResolvedValueOnce(result("晏燎"));
  render(<StudioAssetLibrary type="role" />); await screen.findByText("晏燎");
  fireEvent.click(screen.getByTestId("open-晏燎"));
  expect(useAssetDetailViewStore.getState().target?.name).toBe("晏燎");
  expect(useAssetDetailViewStore.getState().origin).toBe("library");
  // 族拉取迁详情视图后,列表层不再发族查询(覆盖面随迁 view-interaction 族图用例)
  expect(mocks.listFamily).not.toHaveBeenCalled();
 });

 it("audio 卡点击同样落位(不聚族判定在视图层,入口统一)", async () => {
  mocks.list.mockResolvedValueOnce({ items: [{ id: "audio-1", name: "旁白", type: "audio", source: "manying-local" }], total: 1 });
  render(<StudioAssetLibrary type="audio" />); await screen.findByText("旁白");
  fireEvent.click(screen.getByTestId("open-audio-1"));
  expect(useAssetDetailViewStore.getState().target?.name).toBe("旁白");
  expect(mocks.listFamily).not.toHaveBeenCalled();
 });

 it("连点两卡→target 恒为最后点击(下钻目标位单值)", async () => {
  mocks.list.mockResolvedValueOnce(result("晏燎", "独孤剑尘"));
  render(<StudioAssetLibrary type="role" />); await screen.findByText("晏燎");
  fireEvent.click(screen.getByTestId("open-晏燎"));
  fireEvent.click(screen.getByTestId("open-独孤剑尘"));
  expect(useAssetDetailViewStore.getState().target?.name).toBe("独孤剑尘");
 });
});

describe("1121 搜索词缓存播种(重挂载零闪屏:落地滤镜首拍即带缓存词)", () => {
  it("搜索后进详情再返回:重挂载首拍即过滤,未过滤项不在场(勿等 180ms debounce,零二次请求)", async () => {
    // 桩按入参过滤——红绿可分的关键:红态(落地滤镜初值空串)首拍 fetch search=""
    // 出全量;绿态(播种缓存词)首拍 fetch search="剑" 出过滤批。勿用恒返同批的
    // mockResolvedValue(红绿同批不可分)。
    mocks.list.mockImplementation(({ search }: { search?: string }) =>
      Promise.resolve(search ? result("剑修") : result("剑修", "丹炉")));

    render(<StudioAssetLibrary type="role" />);
    // 首拍(空词)出全量
    await screen.findByText("丹炉");
    // 输入搜索词(210ms 真等:debounce 落地+缓存写回)
    await search("剑");

    // 模拟进详情=列表卸载(index.tsx 条件渲染),返回=重挂载(模块级缓存保活)
    cleanup();
    render(<StudioAssetLibrary type="role" />);

    // 绿态:首渲染即播种缓存词,「丹炉」从未在场;红态:180ms debounce 前
    // 首拍必是全量(丹炉在场)→ 100ms 短超时等不到消失=红(勿用 fake timers,
    // 与本文件既有 210ms 真等助手互斥)
    await waitFor(() => expect(screen.queryByText("丹炉")).toBeNull(), { timeout: 100 });
    await screen.findByText("剑修");
    // 参数补面(非计数断言):缓存词确实作为 fetch 参发出过
    expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ search: "剑" }));
  });
});

describe("10-26 角色卡封面择优(有高清人头用高清人头)", () => {
  it("role 带高清人头图→卡封面覆写为该图;无→原样", async () => {
    const withFace: StudioAssetSummary = {
      ...row("晏燎"), thumbnailUrl: "asset-file://role/全身.png",
      images: [
        { name: "晏燎_无衣物定妆_v1", filePath: "role/晏燎/晏燎_无衣物定妆_v1.png", url: "asset-file://role/全身.png", kind: "无衣物定妆" },
        { name: "晏燎_高清人头_v1", filePath: "role/晏燎/晏燎_高清人头_v1.png", url: "asset-file://role/人脸.png", kind: "高清人头" },
      ],
    };
    const noFace: StudioAssetSummary = { ...row("小杂役"), thumbnailUrl: "asset-file://role/杂役.png" };
    mocks.list.mockResolvedValueOnce({ items: [withFace, noFace], total: 2 });
    render(<StudioAssetLibrary type="role" />);
    await screen.findAllByText("晏燎");
    expect(screen.getByTestId("thumb-晏燎").textContent).toBe("asset-file://role/人脸.png");
    expect(screen.getByTestId("thumb-小杂役").textContent).toBe("asset-file://role/杂役.png");
  });
});
