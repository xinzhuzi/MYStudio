// 发车前查扩写器权重(1209 用户令「发车前查扩写器权重,缺就按关态发车并提示」)。
// 引擎提交时会校验每一个连着的加载器:权重不在,扩写开的整单被拒。所以扩写开时先问引擎有没有这份权重,
// 没有就按关态发车并提示;问不出来(引擎不在线、清单读不到、清单可能被截断)时照旧按开态发车,不拦。
import { beforeEach, describe, expect, it, vi } from "vitest";

import { flushPromptFallbacks } from "./h3-prompt-fallback-note";
import { checkPeWeightOnEngine, withPromptExtendPreflight } from "./h3-prompt-extender-preflight";

const sidecarMock = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ warning: vi.fn() }));
const logEventMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/comfyui/comfy/comfy-execute", () => ({ comfySidecarJson: sidecarMock }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/diagnostics/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/diagnostics/logger")>();
  return { ...actual, logEvent: logEventMock };
});

const WEIGHT = "gemma4_12b_h3_pe_fp8_scaled.safetensors";
const online = (clips: string[]) => ({ engineOnline: true, detail: { input: { required: { clip_name: [clips] } } } });
const warningMessages = () => toast.warning.mock.calls.map(([message]) => String(message));
const weightLogs = () => logEventMock.mock.calls
  .map(([entry]) => entry as { operationId?: string; level?: string; message: string; context?: Record<string, unknown> })
  .filter((entry) => String(entry.operationId).startsWith("h3-prompt-extender-weight-missing"));

describe("checkPeWeightOnEngine(1209):问引擎的文本编码器清单里有没有扩写器权重", () => {
  it("清单里有 → present;问的是 sidecar 的单类节点详情 CLIPLoader", async () => {
    sidecarMock.mockResolvedValue(online(["qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", WEIGHT]));
    expect(await checkPeWeightOnEngine()).toEqual({ state: "present", weight: WEIGHT });
    expect(sidecarMock).toHaveBeenCalledWith("GET", "/comfy/engine/object-info", expect.objectContaining({ query: { class: "CLIPLoader" }, timeoutMs: 10_000 }));
  });

  it("清单里没有 → missing", async () => {
    sidecarMock.mockResolvedValue(online(["qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"]));
    expect(await checkPeWeightOnEngine()).toEqual({ state: "missing", weight: WEIGHT });
  });

  it("问不出来一律 unknown,不下「缺」的结论:引擎不在线 / 详情缺失 / 形状不对 / 请求抛错 / 清单被 sidecar 截断(≥500 项)", async () => {
    const unknownShapes = [
      { engineOnline: false, detail: null },
      { engineOnline: true, detail: null },
      { engineOnline: true, detail: { input: {} } },
      { engineOnline: true, detail: { input: { required: { clip_name: "不是清单" } } } },
      online(Array.from({ length: 500 }, (_, index) => `enc-${index}.safetensors`)), // 不含权重,但清单到了截断上限,可能被截掉
    ];
    for (const shape of unknownShapes) {
      sidecarMock.mockResolvedValueOnce(shape);
      expect(await checkPeWeightOnEngine()).toMatchObject({ state: "unknown" });
    }
    sidecarMock.mockRejectedValueOnce(new Error("本地生图服务未运行"));
    expect(await checkPeWeightOnEngine()).toMatchObject({ state: "unknown" });
  });

  it("清单到了截断上限但权重仍在里面 → present(截断只可能漏掉后面的,在清单里就是真在)", async () => {
    sidecarMock.mockResolvedValue(online([WEIGHT, ...Array.from({ length: 499 }, (_, index) => `enc-${index}.safetensors`)]));
    expect(await checkPeWeightOnEngine()).toMatchObject({ state: "present" });
  });
});

describe("withPromptExtendPreflight(1209):扩写开时先查权重,缺就按关态发车并提示", () => {
  beforeEach(() => {
    flushPromptFallbacks();
    toast.warning.mockClear();
    logEventMock.mockClear();
    sidecarMock.mockReset();
  });

  it("扩写关或不传:原样返回,不问引擎", async () => {
    for (const input of [{ promptExtend: false }, { tier: "960p" }]) {
      expect(await withPromptExtendPreflight(input, 1, false)).toBe(input);
    }
    expect(sidecarMock).not.toHaveBeenCalled();
  });

  it("配方不带扩写段(旧单段线、参考图线):扩写开着也不问引擎、不提示——没有扩写段,谈不上「按扩写关出片」", async () => {
    sidecarMock.mockResolvedValue(online([]));
    const input = { promptExtend: true, tier: "960p" };
    expect(await withPromptExtendPreflight(input, 1, false, false)).toBe(input);
    expect(sidecarMock).not.toHaveBeenCalled();
    expect(warningMessages()).toEqual([]);
    expect(weightLogs()).toHaveLength(0);
  });

  it("扩写开·权重在:原样返回,不提示", async () => {
    sidecarMock.mockResolvedValue(online([WEIGHT]));
    const input = { promptExtend: true, tier: "960p" };
    expect(await withPromptExtendPreflight(input, 1, false)).toBe(input);
    expect(warningMessages()).toEqual([]);
  });

  it("扩写开·权重缺·单镜:返回扩写关的副本(原入参不改),当场提示并落日志", async () => {
    sidecarMock.mockResolvedValue(online(["别的.safetensors"]));
    const input = { promptExtend: true, tier: "960p" };
    const result = await withPromptExtendPreflight(input, 2, false);
    expect(result).toEqual({ promptExtend: false, tier: "960p" });
    expect(input.promptExtend).toBe(true);
    expect(warningMessages()).toEqual([`引擎里没有扩写器权重 ${WEIGHT},已按扩写关出片:S02`]);
    expect(weightLogs()).toHaveLength(1);
    expect(weightLogs()[0]).toMatchObject({ level: "warn", message: "H3 提示词扩写器权重不在引擎上,已按扩写关出片", context: { shotIndex: 2, weight: WEIGHT } });
  });

  it("扩写开·权重缺·批量进行中:当场不提示,批末与其他留痕一起一次提示", async () => {
    sidecarMock.mockResolvedValue(online([]));
    await withPromptExtendPreflight({ promptExtend: true }, 2, true);
    await withPromptExtendPreflight({ promptExtend: true }, 5, true);
    expect(warningMessages()).toEqual([]);
    expect(weightLogs()).toHaveLength(2);
    flushPromptFallbacks();
    expect(warningMessages()).toEqual([`引擎里没有扩写器权重 ${WEIGHT},已按扩写关出片:S02 S05`]);
  });

  it("扩写开·问不出来(unknown):照旧按开态发车,不提示", async () => {
    for (const shape of [{ engineOnline: false, detail: null }]) {
      sidecarMock.mockResolvedValue(shape);
      const input = { promptExtend: true };
      expect(await withPromptExtendPreflight(input, 1, false)).toBe(input);
    }
    sidecarMock.mockRejectedValue(new Error("本地生图服务未运行"));
    const input = { promptExtend: true };
    expect(await withPromptExtendPreflight(input, 1, false)).toBe(input);
    expect(warningMessages()).toEqual([]);
    expect(weightLogs()).toHaveLength(0);
  });
});
