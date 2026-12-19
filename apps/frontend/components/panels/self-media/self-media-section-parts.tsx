// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

/**
 * 自媒体面板·分区展示件(2026-12-18 WP4 自 index.tsx 外提,零行为变更)。
 * index.tsx 超出 file_size_gate 硬线(800L)且未豁免,这里承接跨项目全局历史视图、
 * 状态文案映射与「按产品筛选」下拉;由 index.tsx 静态 import,自 main.tsx 运行时边可达。
 */

import { useEffect, useMemo } from "react";
import { AlertCircle, History, Layers, Loader2, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useProductStore } from "@/stores/product/product-store";
import { useSelfMediaGlobalStore } from "@/stores/self-media/self-media-global-store";

/** Radix SelectItem 禁 value="":「全部产品」用哨兵项占位,对外仍回空串。 */
const ALL_PRODUCTS_OPTION = "__all__";

export function statusLabel(status: string) {
  const labels: Record<string, string> = {
    online: "在线",
    offline: "离线",
    expired: "登录过期",
    error: "异常",
    success: "已发布",
    failure: "失败",
    partial: "部分成功",
    audit: "审核中",
    scheduled: "已排期",
    running: "发布中",
    canceled: "已取消",
    "expired-login": "登录过期",
  };
  return labels[status] ?? status;
}

export function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "success" || status === "online") return "default";
  if (status === "failure" || status === "error" || status === "expired" || status === "expired-login") return "destructive";
  if (status === "running" || status === "scheduled" || status === "audit") return "secondary";
  return "outline";
}

/** 「按产品筛选」下拉(发布历史 / 全部产品历史共用)。 */
export function ProductFilterSelect({
  ariaLabel,
  value,
  onChange,
  products,
}: {
  ariaLabel: string;
  value: string;
  onChange: (productId: string) => void;
  products: Array<{ id: string; name: string }>;
}) {
  return (
    <Select value={value || ALL_PRODUCTS_OPTION} onValueChange={(next) => onChange(next === ALL_PRODUCTS_OPTION ? "" : next)}>
      <SelectTrigger aria-label={ariaLabel} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_PRODUCTS_OPTION}>全部产品</SelectItem>
        {products.map((product) => (
          <SelectItem key={product.id} value={product.id}>{product.name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** B3: 跨项目全局历史视图——聚合所有项目的 task history */
export function GlobalHistoryView() {
  const products = useProductStore((state) => state.products);
  const loadAllHistory = useSelfMediaGlobalStore((state) => state.loadAllHistory);
  const loadMore = useSelfMediaGlobalStore((state) => state.loadMore);
  const loading = useSelfMediaGlobalStore((state) => state.loading);
  const loaded = useSelfMediaGlobalStore((state) => state.loaded);
  const error = useSelfMediaGlobalStore((state) => state.error);
  const filterProductId = useSelfMediaGlobalStore((state) => state.filterProductId);
  const setFilterProductId = useSelfMediaGlobalStore((state) => state.setFilterProductId);
  const allHistory = useSelfMediaGlobalStore((state) => state.allHistory);
  const currentPage = useSelfMediaGlobalStore((state) => state.currentPage);
  const pageSize = useSelfMediaGlobalStore((state) => state.pageSize);

  // 从稳定状态派生计算值，避免 selector 中调用方法导致无限重渲染
  const filteredHistory = useMemo(
    () => (filterProductId ? allHistory.filter((r) => r.productId === filterProductId) : allHistory),
    [allHistory, filterProductId],
  );
  const pagedHistory = useMemo(
    () => filteredHistory.slice(0, currentPage * pageSize),
    [filteredHistory, currentPage, pageSize],
  );
  const total = filteredHistory.length;
  const canLoadMore = currentPage * pageSize < total;

  useEffect(() => {
    loadAllHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // 只在挂载时加载一次

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground">
            <Layers className="h-5 w-5 text-primary" />
            全部产品历史
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            跨项目聚合发布历史，共 {total} 条记录
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => loadAllHistory(true)}
          disabled={loading}
          className="gap-1.5 transition-all duration-200"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
          刷新
        </Button>
      </div>

      {products.length > 0 && (
        <label className="block space-y-2 text-sm">
          <span className="font-medium text-foreground">按产品筛选</span>
          <ProductFilterSelect
            ariaLabel="按产品筛选全局历史"
            value={filterProductId}
            onChange={setFilterProductId}
            products={products}
          />
        </label>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span className="font-medium">{error}</span>
        </div>
      )}

      {loading && !loaded ? (
        <div className="flex items-center justify-center rounded-lg border border-border/40 bg-background/80 py-16">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <span className="ml-3 text-base text-muted-foreground">正在加载跨项目历史...</span>
        </div>
      ) : pagedHistory.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/60 bg-background/80 px-6 py-16 text-center">
          <History className="mx-auto h-12 w-12 text-muted-foreground/40" />
          <p className="mt-4 text-base font-medium text-muted-foreground">
            {filterProductId ? "该产品暂无发布历史" : "暂无跨项目发布历史"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {filterProductId ? "请切换筛选条件或查看其他产品" : "发布内容后将在此显示历史记录"}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {pagedHistory.map((record) => (
              <div
                key={`${record.projectId}-${record.id}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/80 px-4 py-3.5 transition-all duration-200 hover:border-border/70 hover:bg-background/90"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <p className="truncate text-sm font-semibold text-foreground">{record.resultUrl ?? record.id}</p>
                    <Badge variant="outline" className="shrink-0 text-xs font-medium">
                      {record.projectName}
                    </Badge>
                  </div>
                  <p className="mt-1.5 truncate text-xs text-muted-foreground">
                    {statusLabel(record.status)} · {record.finishedAt ?? record.updatedAt}
                    {record.error ? ` · ${record.error.code}: ${record.error.message}` : ""}
                  </p>
                </div>
                <Badge variant={statusVariant(record.status)} className="text-xs font-medium">
                  {statusLabel(record.status)}
                </Badge>
              </div>
            ))}
          </div>

          {canLoadMore && (
            <div className="flex justify-center pt-6">
              <Button
                variant="outline"
                onClick={loadMore}
                disabled={loading}
                className="gap-1.5 transition-all duration-200"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                加载更多
              </Button>
            </div>
          )}

          <p className="text-center text-xs text-muted-foreground">
            显示 {pagedHistory.length} / {total} 条记录
          </p>
        </>
      )}
    </div>
  );
}
