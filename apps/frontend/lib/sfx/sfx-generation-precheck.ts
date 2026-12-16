// Local sfx generation readiness precheck — mirrors lib/upscale/upscale-model-precheck.ts:
//   ready   → enabled model downloaded, generation can run
//   missing → model absent; caller should surface the toast + 去设置 deep-link
//   unknown → bridge unavailable or status read failed; fail-closed without
//             nagging the user (web mode).
// 显式下载铁律:生成前只探测,绝不触发下载。

import { toast } from "sonner";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import type { SfxGenModelRow, SfxGenRuntimeStatus } from "@/types/sfx-gen";

export type SfxModelReadiness = "ready" | "missing" | "unknown";

interface SfxGenStatusBridge {
  status: () => Promise<SfxGenRuntimeStatus>;
  /** 让主进程扫一遍模型目录(只探测,不下载);老桥上没有这个口 */
  scanModel?: () => Promise<{ models: SfxGenModelRow[] }>;
}

function getSfxGenStatusBridge(): SfxGenStatusBridge | undefined {
  return typeof window !== "undefined"
    ? (window as { sfxGenRuntime?: SfxGenStatusBridge }).sfxGenRuntime
    : undefined;
}

const enabledModel = (status: SfxGenRuntimeStatus) => status.models.find((row) => row.enabled !== false);

export async function checkSfxModelReady(): Promise<SfxModelReadiness> {
  const bridge = getSfxGenStatusBridge();
  if (!bridge) return "unknown";
  try {
    let status = await bridge.status();
    // 1215 F5:主进程那份模型清单只有扫过盘才有内容(应用新启动后是空的,进过设置页才补上)。
    // 清单里没有启用的模型时先扫一次盘再判——只读清单会把盘上已有的模型判成「未就绪」。
    // 扫盘出错不打断:照原来的判法走下去。
    if (!enabledModel(status) && bridge.scanModel) {
      try {
        await bridge.scanModel();
        status = await bridge.status();
      } catch {
        /* 扫不成,按手里这份清单判 */
      }
    }
    const enabled = enabledModel(status);
    if (!enabled) return "missing";
    return enabled.downloaded ? "ready" : "missing";
  } catch {
    return "unknown";
  }
}

/** surface the missing-model toast with the 去设置 deep-link(depth/upscale pattern)。 */
export function notifySfxModelMissing(): void {
  // 1216:引擎模式下「未就绪」=当前引擎那台机器上没有模型(去设置页看是哪台引擎、怎么切);
  // 本机模式才是「未下载」。
  toast.error(
    "音效模型未就绪,无法生成。请前往 设置 → 本地配置 → 音效生成 查看当前引擎上的模型状态(引擎模式切到放了模型的引擎地址;本机模式下载模型)",
    {
      action: {
        label: "去设置",
        onClick: () => {
          const nav = useMediaPanelStore.getState();
          nav.requestSettingsTab("plugins");
          nav.setActiveTab("settings");
        },
      },
    },
  );
}
