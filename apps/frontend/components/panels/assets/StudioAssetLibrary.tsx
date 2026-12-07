"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePropsLibraryStore } from "@/stores/library/props-library-store";
import { useStudioStore } from "@/stores/studio/studio-store";
import { useProjectStore } from "@/stores/project/project-store";
import { useTtsStore } from "@/stores/tts/tts-store";
import type { StudioAssetKind, StudioAssetSummary } from "@/types/studio-assets";
import { latestKindImage } from "@/lib/studio/asset-image-kind";
import { Box, CheckSquare, Film, Loader2, Map, Mic2, Music2, Plus, RefreshCw, Search, Square, Trash2, UserCircle } from "lucide-react";
import { toast } from "sonner";
import { useAssetDetailViewStore } from "@/stores/assets/asset-detail-view-store";
import { AddAssetDialog } from "./AddAssetDialog";
import { AssetGenerationBar } from "./AssetGenerationBar";
import { AudioGroupedGrid } from "./audio-grouped-grid";
import { cn } from "@/lib/utils";
import { eventBus } from "@/lib/events/event-bus";
import {
  assignAudioToRolesWithAi,
  buildRoleAudioCandidates,
  createNarratorVoiceTarget,
  parseRoleAudioAiMatchResult,
  planFixedRoleVoices,
  type RoleAudioAiMatchRequest,
} from "./role-audio-auto-assign";
import { aiManager } from "@/lib/ai/ai-manager";
import { getStudioAssetsBridge } from "@/lib/bridge/studio-assets";
import { getTtsRuntimeBridge } from "@/lib/bridge/tts-runtime";
import { useLibraryDeleteConfirm, watchLibraryDelete } from "./use-library-delete-confirm";
import {
  resolveCanonicalSpeakerId,
  type VoiceoverCharacterIdentity,
} from "@/lib/studio/chapter-voiceover";

const PAGE_SIZE = 60;

// 全局缓存：避免侧边栏切换时重复加载
const assetCache: Record<string, { items: StudioAssetSummary[]; total: number; timestamp: number }> = {};
const CACHE_TTL = 60_000; // 60秒内不重新请求

// 1120 详情独立页(§9 候裁3):进详情=列表态组件卸载(滚动回顶),搜索词/分类
// 筛选经本模块级会话缓存保活(与 assetCache 同款范式;重挂载播种回填,跨
// 「列表↔详情」往返不丢)。
const libraryUiStateCache: Partial<Record<StudioAssetKind, { searchInput: string; category: string }>> = {};

function getCacheKey(type: StudioAssetKind, search: string, category = "") {
  return `${type}:${search}:${category}`;
}

const ASSET_KIND_CONFIG = {
  role: {
    title: "角色库",
    icon: UserCircle,
    empty: "还没有角色素材",
  },
  scene: {
    title: "场景库",
    icon: Map,
    empty: "还没有场景素材",
  },
  tool: {
    title: "道具库",
    icon: Box,
    empty: "还没有道具素材",
  },
  clip: {
    title: "素材库",
    icon: Film,
    empty: "还没有视频或图片素材",
  },
  audio: {
    title: "配音库",
    icon: Music2,
    empty: "还没有配音素材",
  },
} as const;

export function StudioAssetLibrary({ type, active = true }: { type: StudioAssetKind; active?: boolean }) {
  const config = ASSET_KIND_CONFIG[type];
  const Icon = config.icon;
  const [searchInput, setSearchInput] = useState(() => libraryUiStateCache[type]?.searchInput ?? "");
  // 1121 搜索词缓存播种(重挂载零闪屏):落地滤镜初值同源取缓存词(与 searchInput
  // 同址播种)——重挂载(进详情=列表卸载)后首拍 fetch 即带缓存词,勿再空串出
  // 未过滤首页+180ms debounce 二次请求。debounce 首拍 setSearch(同 trim 值)=React
  // 同值 no-op,不触发二次请求;localItems 首渲染即过滤。
  const [search, setSearch] = useState(() => libraryUiStateCache[type]?.searchInput?.trim() ?? "");
  const [runtimeItems, setRuntimeItems] = useState<StudioAssetSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [category, setCategory] = useState<string>(
    () => libraryUiStateCache[type]?.category ?? (type === "tool" ? TOOL_CATEGORIES[0] : ""),
  );
  const [isAutoAssigningAudio, setIsAutoAssigningAudio] = useState(false);
  const requestIdRef = useRef(0);
  // 1120 详情独立页:卡片点击改经 detail-view store 下钻(内嵌详情弹窗退役);
  // familyImages 族图拉取随详情视图自取(原 handleOpenDetail 的 fetch 迁 View)。
  const openFromLibrary = useAssetDetailViewStore((state) => state.openFromLibrary);

  // 搜索词/分类筛选写回会话缓存(1120 候裁3 保活;assetCache 模块级同款)
  useEffect(() => {
    libraryUiStateCache[type] = { searchInput, category };
  }, [type, searchInput, category]);

  const props = usePropsLibraryStore((state) => state.items);
  const materials = useStudioStore((state) => state.materials);
  const entityExtractions = useStudioStore((state) => state.entityExtractions);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const setTtsActiveProjectId = useTtsStore((state) => state.setActiveProjectId);
  const createVoiceProfile = useTtsStore((state) => state.createVoiceProfile);
  const bindSpeaker = useTtsStore((state) => state.bindSpeaker);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // 1120 详情独立页:卡片点击=主入口,经 store 下钻(族聚显拉取在详情视图内按
  // 同键(资产类型+资产名)自取,R4 扩面口径零变化——role/scene/tool 聚,audio/clip 不聚)。
  const handleOpenDetail = useCallback((asset: StudioAssetSummary) => {
    openFromLibrary(asset);
  }, [openFromLibrary]);

  const localItems = useMemo(() => {
    const keyword = search.toLocaleLowerCase("zh-Hans-CN");
    const entries: StudioAssetSummary[] = [];
    if (type === "tool") {
      // 道具库的本地 props 没有经济资源分类，仅在"其他"分类下展示，避免污染 11 个分类
      if (!category || category === "其他") {
        entries.push(...props.map((item) => ({
        id: `manying-prop:${item.id}`,
        source: "manying-local" as const,
        type,
        name: item.name,
        description: item.description || item.visualPrompt || "",
        setting: item.description || item.visualPrompt || "",
        prompt: item.visualPrompt || item.description || "",
        thumbnailUrl: item.imageUrl,
        previewUrl: item.imageUrl,
        filePath: item.imageUrl,
      })));
      }
    }
    if (type === "clip") {
      entries.push(...materials.filter((item) => item.kind !== "audio").map((item) => ({
        id: `manying-material:${item.id}`,
        source: "manying-local" as const,
        type,
        name: item.name,
        description: item.sourceName,
        setting: item.sourceName,
        thumbnailUrl: item.kind === "image" ? item.localPath : undefined,
        previewUrl: item.localPath,
        filePath: item.localPath,
        sourcePath: item.sourceName,
      })));
    }
    if (type === "audio") {
      entries.push(...materials.filter((item) => item.kind === "audio").map((item) => ({
        id: `manying-material:${item.id}`,
        source: "manying-local" as const,
        type,
        name: item.name,
        description: item.sourceName,
        setting: item.sourceName,
        previewUrl: item.localPath,
        filePath: item.localPath,
        sourcePath: item.sourceName,
      })));
    }
    if (!keyword) return entries;
    return entries.filter((item) => `${item.name} ${item.description ?? ""} ${item.filePath ?? ""}`.toLocaleLowerCase("zh-Hans-CN").includes(keyword));
  }, [materials, props, search, type, category]);

  const items = useMemo(() => {
    const seen = new Set<string>();
    return [...localItems, ...runtimeItems]
      .filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
      .map((item) => {
        // 10-26 用户令「角色库外部有高清人脸就用高清人脸表达」:角色卡封面优先
        // 最新「高清人头」图(纯展示层覆写,不动 DB 主图;旧名高清人脸 1120 改名);无则原封面不变
        if (item.type !== "role" || !item.images?.length) return item;
        const face = latestKindImage(item.images, "高清人头");
        if (!face?.url || item.thumbnailUrl === face.url) return item;
        return { ...item, thumbnailUrl: face.url, previewUrl: face.url };
      });
  }, [localItems, runtimeItems]);

  const runtimeItemsRef = useRef(runtimeItems);
  runtimeItemsRef.current = runtimeItems;

  const loadAssets = useCallback(async (offset: number, mode: "replace" | "append", refresh = false) => {
    // A cache hit is also a new query: invalidate older requests before any exit.
    const requestId = ++requestIdRef.current;
    setError("");
    setIsLoading(false);
    setIsLoadingMore(false);
    const studioAssets = getStudioAssetsBridge();
    if (!studioAssets?.list) {
      setError("当前环境不支持读取本地素材，请在 Electron 中打开");
      return;
    }

    // 首次加载时检查缓存
    if (mode === "replace" && offset === 0 && !refresh) {
      const cacheKey = getCacheKey(type, search, category);
      const cached = assetCache[cacheKey];
      if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
        setRuntimeItems(cached.items);
        setTotal(cached.total);
        return;
      }
    }

    if (mode === "replace") setIsLoading(true);
    else setIsLoadingMore(true);

    try {
      const response = await studioAssets.list({
        type,
        search,
        offset,
        limit: PAGE_SIZE,
        category: category || undefined,
        refresh,
      });
      if (requestIdRef.current !== requestId) return;
      if (!response.items) throw new Error("读取素材失败");
      const newItems = mode === "replace" ? response.items : mergeAssetItems(runtimeItemsRef.current, response.items);
      setRuntimeItems(newItems);
      setTotal(response.total);

      // 更新缓存
      if (mode === "replace") {
        assetCache[getCacheKey(type, search, category)] = { items: newItems, total: response.total, timestamp: Date.now() };
      }
    } catch (loadError) {
      if (requestIdRef.current !== requestId) return;
      const message = loadError instanceof Error ? loadError.message : "读取素材失败";
      setError(message);
      toast.error(message);
    } finally {
      if (requestIdRef.current === requestId) {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    }
  }, [search, type, category]);

  useEffect(() => {
    setSelectedIds(new Set());
    // 有缓存时不清空，避免闪烁
    const cacheKey = getCacheKey(type, search, category);
    const cached = assetCache[cacheKey];
    if (!cached || Date.now() - cached.timestamp >= CACHE_TTL) {
      setRuntimeItems([]);
      setTotal(0);
    }
    void loadAssets(0, "replace");
    return () => { requestIdRef.current += 1; };
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAssets]);

  // 监听素材删除事件，强制刷新
  useEffect(() => {
    const unsub = eventBus.on("asset:deleted", () => {
      delete assetCache[getCacheKey(type, search, category)];
      setRuntimeItems([]);
      void loadAssets(0, "replace", true);
    });
    return unsub;
// eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, search, loadAssets]);

  const canLoadMore = runtimeItems.length < total;
  const loadedTotal = localItems.length + runtimeItems.length;
  const confirmDelete = useLibraryDeleteConfirm(active, type, searchInput, category, selectMode, selectedIds, items);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(items.map((i) => i.id)));
  const deselectAll = () => { setSelectedIds(new Set()); setSelectMode(false); };

  const handleBatchDelete = async () => {
    const studioAssets = getStudioAssetsBridge();
    if (!active || !selectMode || !selectedIds.size || !studioAssets?.delete) return;
    const targets = items.filter(({ id }) => selectedIds.has(id));
    if (targets.length !== selectedIds.size) return;
    await confirmDelete({
      title: `删除${config.title}中的 ${targets.length} 个素材`,
      description: `所选素材「${targets.slice(0, 3).map(({ name }) => name).join("、")}」${targets.length > 3 ? "等" : ""}将从资产库移除，操作不可撤销。`,
      confirmText: "删除所选素材",
      cancelText: "保留素材",
      variant: "destructive",
    }, async (isCurrent) => {
      let deleted = 0;
      try {
        for (const { id } of targets) {
          if (!isCurrent()) break;
          if (await studioAssets.delete(id)) deleted++;
        }
      } catch (error) {
        if (isCurrent()) toast.error(error instanceof Error ? error.message : "删除所选素材失败");
        return;
      } finally {
        delete assetCache[getCacheKey(type, search, category)];
      }
      if (!isCurrent()) return;
      toast.success(`已删除 ${deleted} 个素材`);
      deselectAll();
      void loadAssets(0, "replace", true);
    }, watchLibraryDelete(useAssetDetailViewStore, (state) => state.target));
  };

  const [isAddOpen, setIsAddOpen] = useState(false);

  const handleAdd = () => setIsAddOpen(true);

  // 批量超分已撤(09-10 用户裁定:超分全量走 ComfyUI,应用侧 Real-ESRGAN 链退役)。

  const handleAutoAssignAudio = async () => {
    if (type !== "role") return;
    if (!activeProjectId) {
      toast.error("当前没有项目，无法写入音色绑定");
      return;
    }
    const studioAssets = getStudioAssetsBridge();
    if (!studioAssets?.list) {
      toast.error("素材读取接口仅在桌面应用中可用");
      return;
    }
    const roleResult = await studioAssets.list({ type: "role", limit: 9999 });
    const roleItems = mergeAssetItems(
      localItems.filter((item) => item.type === "role"),
      roleResult.items ?? items.filter((item) => item.type === "role"),
    ).filter((item) => item.type === "role");
    if (roleItems.length === 0) {
      toast.info("角色库暂无可分配的角色");
      return;
    }

    setIsAutoAssigningAudio(true);
    try {
      const audioResult = await studioAssets.list({ type: "audio", limit: 9999 });
      const candidates = buildRoleAudioCandidates(materials, audioResult.items ?? []);
      const canUseAiMatcher = Boolean(aiManager.resolve({ agent: "universalAi" }));
      const identities = buildProjectVoiceIdentities(entityExtractions);
      const targets = [
        createNarratorVoiceTarget(),
        ...roleItems.map((role) => {
          const speakerId = resolveCanonicalSpeakerId(role.name, identities);
          return {
            speakerId,
            role: {
              ...role,
              id: speakerId.slice("character:".length),
            },
          };
        }),
      ];

      setTtsActiveProjectId(activeProjectId);
      const ttsState = useTtsStore.getState();
      const ttsProject = ttsState.projects[activeProjectId];
      const plan = await planFixedRoleVoices({
        targets,
        candidates,
        bindings: ttsProject?.bindings ?? {},
        voiceProfiles: ttsState.voiceProfiles,
        resolveReferenceAudioPath: async (audioPath) =>
          getTtsRuntimeBridge()?.resolveReferenceAudioPath(audioPath) ?? null,
        assignUnbound: canUseAiMatcher
          ? (roles, audioCandidates) => assignAudioToRolesWithAi(
              roles,
              audioCandidates,
              {
                maxCandidatesPerRole: 8,
                match: matchRoleAudioWithAi,
              },
            )
          : undefined,
      });
      if (plan.errors.length > 0) {
        throw new Error(plan.errors.map((item) => item.message).join("；"));
      }
      for (const item of plan.created) {
        const profile = createVoiceProfile(item.draft.profile);
        bindSpeaker({
          ...item.draft.binding,
          profileId: profile.id,
        });
      }

      toast.success(
        `固定音色校验完成：复用 ${plan.fixed.length}，新建 ${plan.created.length}${canUseAiMatcher ? "（AI语义匹配）" : "（本地规则）"}`,
      );
    } catch (assignError) {
      toast.error(assignError instanceof Error ? assignError.message : "自动分配音频失败");
    } finally {
      setIsAutoAssigningAudio(false);
    }
  };

  return (
    <div className="studio-asset-library flex h-full flex-col">
      <div className="studio-asset-library-header shrink-0 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <Icon className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">{config.title}</h2>
            <Badge variant="outline">{loadedTotal} / {localItems.length + total}</Badge>
          </div>
          <div className="flex items-center gap-2">
            {selectMode ? (
              <>
                <Button variant="outline" size="sm" onClick={selectAll}>
                  <CheckSquare className="mr-1.5 h-3.5 w-3.5" />
                  全选
                </Button>
                <Button variant="destructive" size="sm" onClick={handleBatchDelete} disabled={!selectedIds.size}>
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  删除({selectedIds.size})
                </Button>
                                <Button variant="outline" size="sm" onClick={deselectAll}>取消</Button>
              </>
            ) : (
              <>
                {type === "role" ? (
                  <Button variant="outline" size="sm" onClick={() => void handleAutoAssignAudio()} disabled={isAutoAssigningAudio || isLoading}>
                    {isAutoAssigningAudio ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Mic2 className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    自动分配音频
                  </Button>
                ) : null}
                <Button variant="outline" size="sm" onClick={() => setSelectMode(true)}>
                  <Square className="mr-1.5 h-3.5 w-3.5" />
                  多选
                </Button>
                <Button variant="outline" size="sm" onClick={handleAdd}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  添加
                </Button>
              </>
            )}
            <Button type="button" aria-label="刷新资产列表" variant="outline" size="sm" onClick={() => { delete assetCache[getCacheKey(type, search, category)]; loadAssets(0, "replace", true); }} disabled={isLoading}>
              <RefreshCw className={isLoading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            </Button>
          </div>
        </div>
        <div className="mt-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="搜索名称"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
        {/* 资产润色操作栏 — 仅角色/场景/道具显示 */}
        {(type === "role" || type === "scene" || type === "tool") && (
          <AssetGenerationBar
            assetType={type === "tool" ? "prop" : type === "role" ? "character" : type}
          />
        )}
        {error ? (
          <div className="mt-2 truncate text-[11px] text-destructive" title={error}>
            {error}
          </div>
        ) : null}
        {type === "tool" ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {TOOL_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={cn(
                  "px-2.5 py-1 rounded-md text-xs border transition-colors",
                  category === cat ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:bg-muted"
                )}
              >
                {cat}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1">
        <AudioGroupedGrid
          type={type}
          items={items}
          isLoading={isLoading}
          Icon={Icon}
          error={error}
          emptyText={config.empty}
          selectedIds={selectedIds}
          selectMode={selectMode}
          onToggleSelect={toggleSelect}
          onOpen={handleOpenDetail}
          canLoadMore={canLoadMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => loadAssets(runtimeItems.length, "append")}
          onRefresh={() => { delete assetCache[getCacheKey(type, search, category)]; void loadAssets(0, "replace", true); }}
        />
      </div>
      {/* 1120 详情独立页:内嵌旧详情弹窗退役——卡片点击经
          detail-view store 下钻,由 AssetsView 二态渲染 StudioAssetDetailView */}
      <AddAssetDialog
        type={type}
        open={isAddOpen}
        onOpenChange={(open) => {
          setIsAddOpen(open);
          if (!open) {
            delete assetCache[getCacheKey(type, search, category)];
            void loadAssets(0, "replace", true);
          }
        }}
      />
    </div>
  );
}

function buildProjectVoiceIdentities(
  batches: ReturnType<typeof useStudioStore.getState>["entityExtractions"],
): VoiceoverCharacterIdentity[] {
  const byId = new globalThis.Map<string, VoiceoverCharacterIdentity>();
  for (const character of batches.flatMap((batch) => batch.characters)) {
    const existing = byId.get(character.characterId);
    if (!existing) {
      byId.set(character.characterId, {
        characterId: character.characterId,
        name: character.name,
        aliases: [...character.aliases],
      });
      continue;
    }
    existing.aliases = [...new Set([...existing.aliases, ...character.aliases])];
  }
  return [...byId.values()];
}

function mergeAssetItems(current: StudioAssetSummary[], next: StudioAssetSummary[]) {
  const seen = new Set(current.map((item) => item.id));
  return [
    ...current,
    ...next.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }),
  ];
}

async function matchRoleAudioWithAi(request: RoleAudioAiMatchRequest) {
  const result = await aiManager.text({
    binding: { agent: "universalAi" },
    messages: [
      {
        role: "system",
        content: [
          "你是一个音色匹配助手。",
          "根据角色性别、年龄、身份、性格、气质和参考音频名称/说话内容，从候选音色中选择最适合角色克隆的一个。",
          "只能选择候选列表里出现的 audioId；没有合适音色时返回 null。",
          "只返回 JSON，不要解释，不要 Markdown。",
          "格式：{\"audioId\":\"候选ID或null\",\"reason\":\"一句中文理由\"}",
        ].join("\n"),
      },
      {
        role: "user",
        content: buildRoleAudioAiPrompt(request),
      },
    ],
    temperature: 0.2,
    fallbackToUniversal: false,
  });
  if (!result.success || !result.text) return null;
  return parseRoleAudioAiMatchResult(result.text);
}

function buildRoleAudioAiPrompt({ role, candidates, localAssignment }: RoleAudioAiMatchRequest) {
  const roleLines = [
    `角色ID：${role.id}`,
    `角色名：${role.name || "未命名角色"}`,
    `描述：${role.description || "无"}`,
    `设定：${role.setting || "无"}`,
    `提示词：${role.prompt || "无"}`,
    `标签：${role.tags?.join("、") || "无"}`,
  ];
  const candidateLines = candidates.map((candidate, index) => [
    `${index + 1}. audioId：${candidate.id}`,
    `名称：${candidate.name}`,
    `说话内容：${candidate.referenceText || "无识别文本"}`,
    `本地路径：${candidate.filePath}`,
  ].join("\n"));

  return [
    "请为下面角色选择最适合的克隆音色。",
    "",
    "角色信息：",
    roleLines.join("\n"),
    "",
    `本地规则当前推荐：${localAssignment.audio.id}（${localAssignment.audio.name}），理由：${localAssignment.reason}`,
    "",
    "候选音色：",
    candidateLines.join("\n\n"),
    "",
    "输出 JSON 示例：{\"audioId\":\"audio-123\",\"reason\":\"声音年龄、性别和气质更贴合角色\"}",
  ].join("\n");
}

const TOOL_CATEGORIES = ["货币", "灵草", "灵矿", "灵兽", "灵材", "灵气", "灵食", "丹药", "法宝", "丹药配方", "炼器配方", "其他"];
