import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import aiEventAnalysisIconUrl from "@/assets/brand/ai-event-analysis-icon.svg";
import { useProjectStore } from "@/stores/project/project-store";
import { SOURCE_BIBLE_MAX_CHARS, SOURCE_BIBLE_TEMPLATE, readResidentBible } from "@/lib/studio/source-bible";
import { getProjectFilesBridge } from "@/lib/bridge/project-files";
import type { NovelChapter } from "@/types/studio";
import { BookOpen, Library, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createArtifactDeletionPlan,
  executeArtifactDeletionPlan,
} from "@/stores/artifacts/artifact-store";
import type { DeletionConfirmation, DeletionPlan } from "@/types/artifacts";
import { NovelChapterTable } from "./NovelChapterTable";
import { NovelBibleEditorDialog, NovelBibleGuideDialog } from "./NovelBibleEditorDialog";
import { NovelEditDialog, type NovelEditDraft } from "./NovelEditDialog";
import { NovelImportDialog } from "./NovelImportDialog";
import { NovelSourceMemoryDialog } from "./NovelSourceMemoryDialog";
import { ArtifactDeleteDialog } from "../media/ArtifactDeleteDialog";

export function NovelEmptyState({
  hasNovelChapters,
  onImport,
}: {
  hasNovelChapters: boolean;
  onImport: () => void;
}) {
  if (hasNovelChapters) {
    return <span>没有匹配的章节。</span>;
  }

  return (
    <button
      type="button"
      onClick={onImport}
      className="mx-auto flex flex-col items-center gap-3 rounded-lg px-6 py-4 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
    >
      <span>还没有导入小说。</span>
      <span className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
        <Plus className="h-4 w-4" />
        导入原文
      </span>
    </button>
  );
}

export function NovelTab(props: {
  novelDraft: string;
  setNovelDraft: (value: string) => void;
  handleNovelFile: (file?: File) => void | Promise<void>;
  appendNovelText: (value: string, sourceName?: string) => void;
  replaceNovelText: (value: string, sourceName?: string) => void;
  novelChapters: NovelChapter[];
  updateNovelChapter: (id: string, updates: Partial<NovelChapter>) => void;
  /** 1127 正文按需装载:轻索引条目(窗口化)无 sourceText,编辑前经此读回正文文件全文;缺省=不装载(旧行为) */
  onEnsureChapterBody?: (chapterId: string) => Promise<NovelChapter | null>;
  analyzeEvents: (chapters: NovelChapter[]) => void | Promise<void>;
  sourceBible: string;
  saveSourceBible: (text: string) => void;
  generateBibleDraft: () => Promise<string>;
}) {
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<"append" | "replace">("append");
  const [importSourceName, setImportSourceName] = useState("");
  const [searchText, setSearchText] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingChapter, setEditingChapter] = useState<NovelChapter | null>(
    null,
  );
  const [deletingChapter, setDeletingChapter] = useState<NovelChapter | null>(
    null,
  );
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePlan, setDeletePlan] = useState<DeletionPlan | null>(null);
  const [bibleOpen, setBibleOpen] = useState(false);
  const [bibleDraft, setBibleDraft] = useState("");
  const [bibleGenerating, setBibleGenerating] = useState(false);
  const [bibleGuideOpen, setBibleGuideOpen] = useState(false);
  const [sourceMemoryOpen, setSourceMemoryOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<NovelEditDraft>({
    volume: "",
    title: "",
    sourceText: "",
    eventSummary: "",
    eventState: "",
  });
  const activeProjectId = useProjectStore((state) => state.activeProjectId);

  const query = searchText.trim().toLowerCase();
  const filteredChapters = query
    ? props.novelChapters.filter((chapter) =>
        [
          chapter.title,
          chapter.volume,
          chapter.sourceText,
          chapter.eventSummary,
          chapter.eventState,
        ].some((value) => value?.toLowerCase().includes(query)),
      )
    : props.novelChapters;
  const selectedChapters = useMemo(
    () => props.novelChapters.filter((chapter) => selectedIds.has(chapter.id)),
    [props.novelChapters, selectedIds],
  );
  const visibleSelectedCount = filteredChapters.filter((chapter) =>
    selectedIds.has(chapter.id),
  ).length;
  const allVisibleSelected =
    filteredChapters.length > 0 &&
    visibleSelectedCount === filteredChapters.length;

  const handleOpenImport = useCallback(() => {
    setImportMode("append");
    setImportOpen(true);
  }, []);

  const handleImportFile = async (file?: File) => {
    if (!file) return;
    setImportSourceName(file.name);
    await props.handleNovelFile(file);
  };

  const handleConfirmImport = () => {
    const sourceText = props.novelDraft.trim();
    if (!sourceText) return;
    if (importMode === "replace") {
      props.replaceNovelText(sourceText, importSourceName || undefined);
    } else {
      props.appendNovelText(sourceText, importSourceName || undefined);
    }
    props.setNovelDraft("");
    setImportSourceName("");
    setImportOpen(false);
    toast.success(
      importMode === "replace" ? "小说章节已覆盖导入" : "小说章节已追加导入",
    );
    if (!props.sourceBible.trim()) {
      setBibleGuideOpen(true);
    }
  };

  const toggleChapter = (id: string, checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const toggleAllVisible = (checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const chapter of filteredChapters) {
        if (checked) {
          next.add(chapter.id);
        } else {
          next.delete(chapter.id);
        }
      }
      return next;
    });
  };

// eslint-disable-next-line react-hooks/exhaustive-deps
  const openSingleDelete = async (chapter: NovelChapter) => {
    if (!activeProjectId) {
      toast.error("没有活动项目，未执行任何操作");
      return;
    }
    const requestedProjectId = activeProjectId;
    setDeletingChapter(chapter);
    setDeletePlan(null);
    const result = await createArtifactDeletionPlan({
      projectId: requestedProjectId,
      chapterId: chapter.id,
      scope: "chapter",
    });
    if (useProjectStore.getState().activeProjectId !== requestedProjectId) {
      setDeletingChapter(null);
      toast.error("活动项目已切换，旧删除计划已作废");
      return;
    }
    if (!result.success) {
      setDeletingChapter(null);
      toast.error(`生成删除计划失败：${result.error}`);
      return;
    }
    setDeletePlan(result.data);
    setDeleteOpen(true);
  };

  const openBatchDelete = useCallback(() => {
    if (selectedChapters.length !== 1) {
      toast.error("章节删除必须逐章确认，不能跨章节批量删除");
      return;
    }
    void openSingleDelete(selectedChapters[0]);
  }, [openSingleDelete, selectedChapters]);

  const handleAnalyzeSelectedChapters = useCallback(() => {
    props.analyzeEvents(selectedChapters);
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.analyzeEvents, selectedChapters]);

  const openBible = useCallback(async () => {
    // 打开即现读唯一 MEMORY.md；缺失时只展示新建模板，不把 store 旧缓存冒充事实源。
    const resident = await readResidentBible({
      projectId: activeProjectId,
      readText: getProjectFilesBridge()?.readText,
    });
    setBibleDraft(resident.trim() ? resident : SOURCE_BIBLE_TEMPLATE);
    setBibleOpen(true);
  }, [activeProjectId]);

  const runGenerateBible = useCallback(async () => {
    setBibleGenerating(true);
    try {
      const text = await props.generateBibleDraft();
      setBibleDraft(text);
      toast.success("原著圣经草稿已生成，请过目后保存");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBibleGenerating(false);
    }
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.generateBibleDraft]);

  const confirmBibleGuide = useCallback(() => {
    setBibleGuideOpen(false);
    setBibleDraft(SOURCE_BIBLE_TEMPLATE);
    setBibleOpen(true);
    void runGenerateBible();
  }, [runGenerateBible]);

  const saveBible = useCallback(() => {
    if (bibleDraft.length > SOURCE_BIBLE_MAX_CHARS) {
      toast.error(`原著圣经超过 ${SOURCE_BIBLE_MAX_CHARS} 字符上限，请精简后保存`);
      return;
    }
    props.saveSourceBible(bibleDraft);
    setBibleOpen(false);
    toast.success("原著圣经已保存");
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bibleDraft, props.saveSourceBible]);

  const executeDeletePlan = async (confirmation: DeletionConfirmation) => {
    if (!deletePlan) {
      throw new Error("删除服务不可用");
    }
    const requestedProjectId = deletePlan.projectId;
    if (useProjectStore.getState().activeProjectId !== requestedProjectId) {
      toast.error("活动项目已切换，请重新生成删除计划");
      throw new Error("活动项目已切换");
    }
    const result = await executeArtifactDeletionPlan(deletePlan, confirmation);
    if (!result.success) {
      toast.error(`删除失败：${result.error}`);
      throw new Error(result.error);
    }
    if (useProjectStore.getState().activeProjectId !== requestedProjectId) {
      toast.error("原项目删除已完成；当前项目未应用旧项目状态");
      return;
    }
    setSelectedIds((current) => {
      const next = new Set(current);
      if (deletingChapter) next.delete(deletingChapter.id);
      return next;
    });
    setDeletingChapter(null);
    setDeletePlan(null);
    toast.success("章节及其后续产物已删除");
  };

  // 1127 正文按需装载:轻索引条目无 sourceText(窗口化瘦身),直接开编辑=空文假丢。
  // 先经 onEnsureChapterBody 读回正文文件全文,装载中在弹窗标题显示;失败置
  // editLoadFailed 锁定保存(设计 §1.2),不以空文覆盖唯一真源。
  const [editLoading, setEditLoading] = useState(false);
  const [editLoadFailed, setEditLoadFailed] = useState(false);
  const [emptyBodyConfirmOpen, setEmptyBodyConfirmOpen] = useState(false);
  const editRequest = useRef(0);
  const closeEdit = useCallback(() => {
    editRequest.current += 1;
    setEditingChapter(null);
    setEditLoading(false);
    setEditLoadFailed(false);
    setEmptyBodyConfirmOpen(false);
  }, []);
  useLayoutEffect(() => {
    closeEdit();
    return () => { editRequest.current += 1; };
  }, [activeProjectId, closeEdit]);
  const openEdit = async (chapter: NovelChapter) => {
    const hasBody = typeof chapter.sourceText === "string" && chapter.sourceText.length > 0;
    const baseDraft = {
      volume: chapter.volume ?? "正文卷",
      title: chapter.title,
      sourceText: chapter.sourceText ?? "",
      eventSummary: chapter.eventSummary ?? "",
      eventState: chapter.eventState ?? "",
    };
    if (hasBody || !props.onEnsureChapterBody) {
      closeEdit();
      setEditingChapter(chapter);
      setEditDraft(baseDraft);
      return;
    }
    setEditingChapter(chapter);
    setEditDraft(baseDraft);
    setEditLoading(true);
    setEditLoadFailed(false);
    setEmptyBodyConfirmOpen(false);
    const request = ++editRequest.current;
    try {
      const full = await props.onEnsureChapterBody(chapter.id);
      if (request !== editRequest.current) return;
      setEditDraft({
        volume: (full ?? chapter).volume ?? "正文卷",
        title: (full ?? chapter).title,
        sourceText: (full ?? chapter).sourceText ?? "",
        eventSummary: (full ?? chapter).eventSummary ?? "",
        eventState: (full ?? chapter).eventState ?? "",
      });
      if (!full) {
        setEditLoadFailed(true);
        toast.error("正文文件缺失或无法读取，已锁定保存");
      }
    } catch {
      if (request !== editRequest.current) return;
      setEditLoadFailed(true);
      toast.error("正文读取失败，已锁定保存");
    } finally {
      if (request === editRequest.current) setEditLoading(false);
    }
  };

  const writeChapterFromDraft = () => {
    if (!editingChapter) return;
    props.updateNovelChapter(editingChapter.id, {
      volume: editDraft.volume.trim() || "正文卷",
      title: editDraft.title.trim() || editingChapter.title,
      sourceText: editDraft.sourceText,
      eventSummary: editDraft.eventSummary,
      eventState: editDraft.eventState,
    });
    closeEdit();
    toast.success("章节已保存");
  };

  const saveEdit = () => {
    if (!editingChapter || editLoadFailed) return;
    if (!editDraft.sourceText.trim()) {
      // 1127 保存守卫:空正文=清空正文文件,须二次确认(设计 §1.2)。
      setEmptyBodyConfirmOpen(true);
      return;
    }
    writeChapterFromDraft();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-panel/40 p-3">
        <Button onClick={handleOpenImport}>
          <Plus className="h-4 w-4" />
          导入原文
        </Button>
        <Button
          variant="destructive"
          disabled={selectedIds.size === 0}
          onClick={openBatchDelete}
        >
          <Trash2 className="h-4 w-4" />
          批量删除 ({selectedIds.size})
        </Button>
        <Button
          variant="secondary"
          disabled={selectedIds.size === 0}
          onClick={handleAnalyzeSelectedChapters}
        >
          <img
            src={aiEventAnalysisIconUrl}
            alt=""
            className="h-4 w-4 rounded-[3px]"
          />
          事件分析 ({selectedIds.size})
        </Button>
        <Button variant="secondary" onClick={openBible}>
          <BookOpen className="h-4 w-4" />
          原著圣经
        </Button>
        <Button variant="secondary" onClick={() => setSourceMemoryOpen(true)}>
          <Library className="h-4 w-4" />
          原著记忆库
        </Button>
        <div className="relative min-w-[260px] max-w-[520px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            className="pl-9"
            placeholder="搜索章节名称或正文..."
          />
        </div>
      </div>

      <NovelChapterTable
        chapters={filteredChapters}
        selectedIds={selectedIds}
        allVisibleSelected={allVisibleSelected}
        emptyState={
          <NovelEmptyState
            hasNovelChapters={props.novelChapters.length > 0}
            onImport={handleOpenImport}
          />
        }
        onDelete={openSingleDelete}
        onEdit={openEdit}
        onToggleAllVisible={toggleAllVisible}
        onToggleChapter={toggleChapter}
      />

      <NovelImportDialog
        open={importOpen}
        importMode={importMode}
        importSourceName={importSourceName}
        novelDraft={props.novelDraft}
        onOpenChange={setImportOpen}
        onImportModeChange={setImportMode}
        onNovelDraftChange={props.setNovelDraft}
        onFileChange={(file) => void handleImportFile(file)}
        onConfirmImport={handleConfirmImport}
      />

      <NovelEditDialog
        open={Boolean(editingChapter)}
        draft={editDraft}
        loading={editLoading}
        loadFailed={editLoadFailed}
        onOpenChange={(open) => {
          if (!open && !editLoading) closeEdit();
        }}
        onDraftChange={setEditDraft}
        onSave={saveEdit}
      />

      <AlertDialog
        open={emptyBodyConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setEmptyBodyConfirmOpen(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认清空该章正文？</AlertDialogTitle>
            <AlertDialogDescription>
              保存后该章正文文件的内容将被清空。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={writeChapterFromDraft}>
              确认
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <NovelBibleEditorDialog
        open={bibleOpen}
        value={bibleDraft}
        onOpenChange={setBibleOpen}
        onChange={setBibleDraft}
        onCancel={() => setBibleOpen(false)}
        onSave={saveBible}
        generating={bibleGenerating}
        onGenerate={runGenerateBible}
      />

      <NovelBibleGuideDialog
        open={bibleGuideOpen}
        onCancel={() => setBibleGuideOpen(false)}
        onConfirm={confirmBibleGuide}
      />

      <NovelSourceMemoryDialog
        open={sourceMemoryOpen}
        projectId={activeProjectId}
        onOpenChange={setSourceMemoryOpen}
      />

      <ArtifactDeleteDialog
        isOpen={deleteOpen}
        plan={deletePlan}
        onClose={() => {
          setDeleteOpen(false);
          setDeletePlan(null);
          setDeletingChapter(null);
        }}
        onExecute={executeDeletePlan}
      />
    </div>
  );
}
