// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.

import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Radix SelectItem 禁 value="":值为空串的选项(未选/占位)用哨兵项,对外仍回空串。 */
const NONE_OPTION = "__none__";

export interface WorkbenchSelectOption {
  /** 对外契约值(同名 store/IPC 字段的原值);空串表示「未选」 */
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

export interface WorkbenchSelectFieldProps {
  /** 触发器的可访问名称 */
  ariaLabel: string;
  value: string;
  onValueChange: (value: string) => void;
  options: WorkbenchSelectOption[];
  /** 探针锚(data-*),落在触发器上;单测与装机冒烟按它定位 */
  dataAttributes?: Record<`data-${string}`, string | true>;
  className?: string;
  disabled?: boolean;
}

/**
 * 视频工作台工具条的紧凑下拉(12-18 WP4:原生 select → ui/Select)。
 * - 触发器带可访问名称与探针锚(data-*);
 * - 每个选项带 data-value(=对外契约值),装机冒烟按值定位选项,不依赖文案;
 * - 空串值 ↔ 哨兵项双向映射。
 */
export function WorkbenchSelectField({
  ariaLabel,
  value,
  onValueChange,
  options,
  dataAttributes,
  className,
  disabled,
}: WorkbenchSelectFieldProps) {
  return (
    <Select
      value={value || NONE_OPTION}
      onValueChange={(next) => onValueChange(next === NONE_OPTION ? "" : next)}
      disabled={disabled}
    >
      <SelectTrigger aria-label={ariaLabel} className={className} {...dataAttributes}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={option.value || NONE_OPTION}
            value={option.value || NONE_OPTION}
            disabled={option.disabled}
            data-value={option.value}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
