// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Radix SelectItem 禁 value="":未选素材用哨兵项占位,对外仍回空数组(assetIds 契约不变)。 */
const NO_ASSET_OPTION = "__none__";

export interface MediaAssetPickerProps {
  /** 候选素材(调用方已按内容类型过滤:视频档只给视频,图文档只给图片) */
  media: Array<{ id: string; name: string }>;
  contentType: "video" | "image-text";
  /** 选中素材 id:视频档至多 1 个;图文档多选,顺序=清单顺序(同原原生 multiple select 的 selectedOptions) */
  value: string[];
  onChange: (assetIds: string[]) => void;
  /** 当前类型下没有可选素材时的提示 */
  emptyLabel: string;
}

/**
 * 发布表单「媒体资产」选择器(WP4 12-18-ui-visual-polish):视频档=ui/Select 单选;
 * 图文档=主题化 Checkbox 清单(L2 内嵌井,限高滚动),替代原生 select multiple。
 * 键盘可达:Tab 聚焦、Space 勾选;清单与触发器均以「媒体资产」为可访问名称。
 */
export function MediaAssetPicker({ media, contentType, value, onChange, emptyLabel }: MediaAssetPickerProps) {
  if (contentType === "image-text") {
    // 只数清单内被勾选的项:已不在清单里的旧值(素材被删等)不计入提示
    const selectedCount = media.filter((item) => value.includes(item.id)).length;
    return (
      <div
        role="group"
        aria-label="媒体资产"
        className="max-h-40 space-y-1 overflow-y-auto scrollbar-thin rounded-lg border border-border/60 bg-muted/45 p-2"
      >
        {media.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          <>
            <p className="px-2 text-xs text-muted-foreground">
              {selectedCount === 0 ? "尚未选择素材" : `已选 ${selectedCount} 个`}
            </p>
            {media.map((item) => {
              const checked = value.includes(item.id);
              return (
                <label
                  key={item.id}
                  className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors duration-150 hover:bg-background/80"
                >
                  <Checkbox
                    aria-label={item.name}
                    checked={checked}
                    onCheckedChange={() => onChange(toggleAsset(value, media, item.id))}
                  />
                  <span className={checked ? "truncate font-medium text-foreground" : "truncate text-muted-foreground"}>
                    {item.name}
                  </span>
                </label>
              );
            })}
          </>
        )}
      </div>
    );
  }
  return (
    <Select
      value={value[0] ?? NO_ASSET_OPTION}
      onValueChange={(next) => onChange(next === NO_ASSET_OPTION ? [] : [next])}
    >
      <SelectTrigger aria-label="媒体资产" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_ASSET_OPTION} disabled>
          {media.length > 0 ? "选择当前项目素材" : emptyLabel}
        </SelectItem>
        {media.map((item) => (
          <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** 同原生 select multiple 的 selectedOptions 口径:结果=当前清单里被勾选的项,按清单顺序。 */
function toggleAsset(value: string[], media: Array<{ id: string }>, assetId: string) {
  const next = new Set(value);
  if (next.has(assetId)) next.delete(assetId);
  else next.add(assetId);
  return media.filter((item) => next.has(item.id)).map((item) => item.id);
}
