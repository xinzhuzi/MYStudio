import { Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import {
  GPT_IMAGE_SIZE_MAP,
  IMAGE_ASPECT_RATIOS,
  IMAGE_RESOLUTIONS,
  getImageSizeLabel,
} from "@/lib/ai/image-size-presets";
import type { ImageGenerationSettings } from "@/stores/app/app-settings-store";
import { LOCAL_ENGINE_FAMILIES } from "@/lib/studio/engine-line/engine-options";

type ImageSizeSettingsTabProps = {
  settings: ImageGenerationSettings;
  onChange: (settings: Partial<ImageGenerationSettings>) => void;
};

/**
 * 生图引擎候选(09-12 生图路由设置,Q1a 裁定=默认模型下拉):
 * 空串=跟随渠道链;大模型免费走内置 sidecar,云端模型走「接口配置」里认领
 * 它的渠道(未配会在生成时报错指路,Q3a)。
 * 1102 控制中心役(G1):本地段改吃共享单源(lib/studio/engine-line,控制中心
 * 族下拉同源;qi21 补位——现役主力曾缺席此表);云端段仍留本页(控制中心族
 * 下拉本地纯净化,G2 裁定)。blocked/stopped 族在此页不列(本页只给可选项)。
 */
const IMAGE_ENGINE_OPTIONS: { value: string; label: string; hint: string }[] = [
  { value: "", label: "自动", hint: "跟随渠道链(现状)" },
  ...LOCAL_ENGINE_FAMILIES.filter((family) => family.status === "ready").map((family) => ({
    value: family.value,
    label: family.label,
    hint: family.hint,
  })),
  { value: "gpt-image-2", label: "GPT Image 2", hint: "云端 · 付费" },
  { value: "gpt-image-1.5", label: "GPT Image 1.5", hint: "云端 · 付费" },
  { value: "gemini-3-pro-image-preview", label: "Nano Banana Pro", hint: "云端 · 付费" },
  { value: "gemini-2.5-flash-image", label: "Nano Banana", hint: "云端 · 付费" },
];

export function ImageSizeSettingsTab({
  settings,
  onChange,
}: ImageSizeSettingsTabProps) {
  return (
    <ScrollArea className="h-full">
      <div className="p-8 w-full space-y-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
              <ImageIcon className="h-5 w-5" />
              图片规格
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              统一控制资产库、剧本资产和自由生图默认规格；显式选择过比例的业务流程会优先使用自己的设置。
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card px-4 py-3 text-right">
            <div className="text-xs text-muted-foreground">当前默认输出</div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              {getImageSizeLabel({
                aspectRatio: settings.defaultAspectRatio,
                resolution: settings.defaultResolution,
              })}
            </div>
            <div className="text-xs text-muted-foreground">
              {settings.defaultAspectRatio} · {settings.defaultResolution}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div>
            <div className="text-sm font-semibold text-foreground">生图引擎</div>
            <p className="mt-1 text-xs text-muted-foreground">
              统一控制分镜批量生图、剧本资产与自由生图的默认引擎;工作流里显式指定过模型的除外。
              大模型免费走内置引擎;云端模型走「接口配置」中认领它的渠道,未配置时生成会提示先去配置。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {IMAGE_ENGINE_OPTIONS.map((option) => (
              <Button
                key={option.value || "auto"}
                type="button"
                variant={settings.defaultImageModel === option.value ? "default" : "outline"}
                aria-pressed={settings.defaultImageModel === option.value}
                size="sm"
                className={settings.defaultImageModel === option.value
                  ? "h-8 bg-primary px-3 text-xs text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/85"
                  : "h-8 px-3 text-xs"}
                data-image-engine-option={option.value || "auto"}
                title={option.hint}
                onClick={() => onChange({ defaultImageModel: option.value })}
              >
                {option.label}
                <span className={settings.defaultImageModel === option.value
                  ? "ml-1.5 text-[10px] text-primary-foreground/80"
                  : "ml-1.5 text-[10px] text-muted-foreground"}>{option.hint}</span>
              </Button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-5 space-y-5">
            <div>
              <div className="text-sm font-semibold text-foreground">
                默认生图规格
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                分辨率档（1K/2K/4K）仅对云端供应商生效；本地 Krea2 Turbo（主力）、FLUX.2 Klein 9B 与 Z-Image-Turbo
                使用内置画幅尺寸：1:1→1024×1024，16:9→1152×640，9:16→640×1152，4:3→1072×808，3:4→808×1072。本地
                Qwen-Image-Edit 使用官方固定像素档（约
                1.7MP），不受此处分辨率影响：1:1→1328×1328，16:9→1664×928，9:16→928×1664，4:3→1472×1140，3:4→1140×1472。
              </p>
              <div className="mt-1 text-xs text-muted-foreground">
                未传入 `aspectRatio / resolution` 的生图请求会使用这里的默认值。
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">
                默认画幅比例
              </Label>
              <div className="flex flex-wrap gap-2">
                {IMAGE_ASPECT_RATIOS.map((ratio) => (
                  <Button
                    key={ratio}
                    type="button"
                    variant={
                      settings.defaultAspectRatio === ratio
                        ? "default"
                        : "outline"
                    }
                    size="sm"
                    className="h-8 px-3 text-xs"
                    onClick={() => onChange({ defaultAspectRatio: ratio })}
                  >
                    {ratio}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">
                默认分辨率
              </Label>
              <div className="flex flex-wrap gap-2">
                {IMAGE_RESOLUTIONS.map((resolution) => (
                  <Button
                    key={resolution}
                    type="button"
                    variant={
                      settings.defaultResolution === resolution
                        ? "default"
                        : "outline"
                    }
                    size="sm"
                    className="h-8 px-4 text-xs"
                    onClick={() => onChange({ defaultResolution: resolution })}
                  >
                    {resolution}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-foreground">
                  自动去噪（轻度）
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  生图保存时自动压掉画面上的斑驳噪点和脏斑（保留人物、线稿和颜色，肉眼无感）。适合参考图容易带脏斑的出图；追求原图质感可关闭。
                </div>
              </div>
              <label
                className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground"
                data-image-auto-denoise-checkbox
                title="开启后生图保存时自动去噪"
              >
                <Checkbox
                  checked={settings.autoDenoiseEnabled}
                  onCheckedChange={(checked) =>
                    onChange({ autoDenoiseEnabled: checked === true })
                  }
                  aria-label="自动去噪（轻度）"
                />
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-foreground">
                  兼容重试
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  网络失败或供应商临时错误时，使用更保守的规格重试一次。
                </div>
              </div>
              <label
                className="flex cursor-pointer items-center"
                data-compatibility-retry-checkbox
              >
                <Checkbox
                  checked={settings.compatibilityRetryEnabled}
                  onCheckedChange={(checked) =>
                    onChange({ compatibilityRetryEnabled: checked === true })
                  }
                  aria-label="兼容重试"
                />
              </label>
            </div>

            <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
              <div className="text-xs text-muted-foreground">重试输出</div>
              <div className="mt-1 text-base font-semibold text-foreground">
                {getImageSizeLabel({
                  aspectRatio: settings.compatibilityRetryAspectRatio,
                  resolution: settings.compatibilityRetryResolution,
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">重试比例</Label>
              <div className="flex flex-wrap gap-2">
                {IMAGE_ASPECT_RATIOS.map((ratio) => (
                  <Button
                    key={ratio}
                    type="button"
                    variant={
                      settings.compatibilityRetryAspectRatio === ratio
                        ? "default"
                        : "outline"
                    }
                    size="sm"
                    className="h-7 px-2 text-[11px]"
                    disabled={!settings.compatibilityRetryEnabled}
                    onClick={() =>
                      onChange({ compatibilityRetryAspectRatio: ratio })
                    }
                  >
                    {ratio}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">
                重试分辨率
              </Label>
              <div className="flex flex-wrap gap-2">
                {IMAGE_RESOLUTIONS.map((resolution) => (
                  <Button
                    key={resolution}
                    type="button"
                    variant={
                      settings.compatibilityRetryResolution === resolution
                        ? "default"
                        : "outline"
                    }
                    size="sm"
                    className="h-7 px-3 text-[11px]"
                    disabled={!settings.compatibilityRetryEnabled}
                    onClick={() =>
                      onChange({ compatibilityRetryResolution: resolution })
                    }
                  >
                    {resolution}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-4">
            <div className="text-sm font-semibold text-foreground">
              GPT Image 规格矩阵（仅云端 GPT 供应商）
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              GPT Image 请求会把比例和分辨率转换为标准 `size`
              字段；其他供应商可能继续使用 `aspect_ratio / resolution`。
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="border-b border-border px-3 py-2 font-medium">
                    比例
                  </th>
                  {IMAGE_RESOLUTIONS.map((resolution) => (
                    <th
                      key={resolution}
                      className="border-b border-border px-3 py-2 font-medium"
                    >
                      {resolution}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {IMAGE_ASPECT_RATIOS.map((ratio) => (
                  <tr key={ratio}>
                    <td className="border-b border-border/60 px-3 py-2 font-medium text-foreground">
                      {ratio}
                    </td>
                    {IMAGE_RESOLUTIONS.map((resolution) => (
                      <td
                        key={resolution}
                        className="border-b border-border/60 px-3 py-2 text-muted-foreground"
                      >
                        {GPT_IMAGE_SIZE_MAP[ratio][resolution]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ScrollArea>
  );
}
