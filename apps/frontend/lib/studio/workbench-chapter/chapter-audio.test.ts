/**
 * 章共享音频映射·行为例(1201 缺口 A):章 manifest sharedAudioBindings → chapterAudio 条目。
 *
 * 跑法(cwd=apps/):npx vitest run --config frontend/config/vite.config.ts \
 *   frontend/lib/studio/workbench-chapter/
 *
 * 被测件:./chapter-audio.ts(宿主 main-workbench-chapter.ts 的 readWorkbenchChapterAudio 调它;
 * 接线次序与 fail-soft 分支的源码契约在 electron/main/main-workbench-chapter-contract.test.ts)。
 *
 * 钉面:
 *  A 字段期望=buildWorkbenchMediaWhitelist 的读法:src(绝对路径,进白名单登记 capability URL)、
 *    label(素材面板展示名);另带 role/bindingId/时间音量与原条目(原样带出)
 *  B fail-soft:非数组/缺字段/路径不安全/解析抛错 → 该条跳过,不抛、不整批作废
 *  C 真 manifest 形状:仓内夹具经 validateRemotionChapterManifestV2 后的 sharedAudioBindings 能映射
 */
import { describe, expect, it, vi } from "vitest";
import { mapChapterAudioBindings, type ChapterAudioEntry } from "./chapter-audio";
import { validateRemotionChapterManifestV2 } from "@/lib/studio/remotion/remotion-manifest-validation";
import { makeChapterManifestV2 } from "@/lib/studio/remotion/remotion-workspace-test-fixtures";

const ROOT = "/data/projects/dao";

/** 位置无关的解析桩:相对路径 → 绝对路径;可指定哪些路径「解析抛错」(宿主 assertInsideRoot 逃逸形态) */
const resolver = (throwing: string[] = []) =>
  vi.fn((relativePath: string): string => {
    if (throwing.includes(relativePath)) throw new Error("工作台章音频 escapes storage root");
    return `${ROOT}/${relativePath}`;
  });

const binding = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  schemaVersion: 2,
  bindingId: "bgm-chapter-001-seg1",
  renderScope: "chapter",
  role: "bgm",
  source: { kind: "local-import", relativePath: "remotion/audio/chapter-001/shared/bgm/b4f4.flac", contentSha256: "b".repeat(64) },
  chapterStartUs: 0,
  durationUs: 45_000_000,
  volume: 0.45,
  fadeInUs: 2_000_000,
  fadeOutUs: 1_500_000,
  ...overrides,
});

describe("A 章共享音频映射:字段期望=buildWorkbenchMediaWhitelist 的读法(src/label)", () => {
  it("bgm/ambience 逐条映射:src=解析后的绝对路径、kind=audio、label 按角色编号、时间音量与原条目带出", () => {
    const bgm1 = binding();
    const ambience = binding({ bindingId: "ambience-chapter-001", role: "ambience", chapterStartUs: 3_000_000, durationUs: 9_000_000, volume: 0.2, source: { relativePath: "remotion/audio/chapter-001/shared/ambience/c9d0.wav" } });
    const bgm2 = binding({ bindingId: "bgm-chapter-001-seg2", chapterStartUs: 45_000_000, durationUs: 35_700_000, source: { relativePath: "remotion/audio/chapter-001/shared/bgm/3042.flac" } });
    const resolveSource = resolver();
    const entries = mapChapterAudioBindings([bgm1, ambience, bgm2], { resolveSource });
    expect(entries).toHaveLength(3);
    expect(resolveSource.mock.calls).toEqual([
      ["remotion/audio/chapter-001/shared/bgm/b4f4.flac"],
      ["remotion/audio/chapter-001/shared/ambience/c9d0.wav"],
      ["remotion/audio/chapter-001/shared/bgm/3042.flac"],
    ]);
    const [first, second, third] = entries as ChapterAudioEntry[];
    // 白名单读的两个字段:非空字符串
    for (const entry of entries) {
      expect(typeof entry.src).toBe("string");
      expect(entry.src.length).toBeGreaterThan(0);
      expect(typeof entry.label).toBe("string");
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.kind).toBe("audio");
    }
    expect(first.src).toBe(`${ROOT}/remotion/audio/chapter-001/shared/bgm/b4f4.flac`);
    expect(first).toMatchObject({
      label: "背景音乐 1", kind: "audio", role: "bgm", bindingId: "bgm-chapter-001-seg1",
      chapterStartUs: 0, durationUs: 45_000_000, volume: 0.45,
    });
    expect(first.binding).toBe(bgm1);
    expect(second).toMatchObject({ label: "环境声 1", role: "ambience", chapterStartUs: 3_000_000, durationUs: 9_000_000, volume: 0.2 });
    expect(third).toMatchObject({ label: "背景音乐 2", role: "bgm", chapterStartUs: 45_000_000, durationUs: 35_700_000 });
    // 条目可进 WorkbenchChapterContext.chapterAudio(Array<Record<string, unknown>>)
    const contextAudio: Array<Record<string, unknown>> = entries;
    expect(contextAudio[0].src).toBe(first.src);
  });

  it("未知角色照常带出(角色原文当标签前缀),不让一条新角色把整批音频弄丢", () => {
    const entries = mapChapterAudioBindings(
      [binding({ role: "stinger", bindingId: "stinger-1" }), binding({ role: "stinger", bindingId: "stinger-2" })],
      { resolveSource: resolver() },
    );
    expect(entries.map((entry) => entry.label)).toEqual(["stinger 1", "stinger 2"]);
    expect(entries.map((entry) => entry.role)).toEqual(["stinger", "stinger"]);
  });

  it("同一文件绑两段(两个 binding 同源):chapterAudio 保留两条 binding(白名单按路径去重是 buildWorkbenchMediaWhitelist 的事)", () => {
    const shared = "remotion/audio/chapter-001/shared/bgm/b4f4.flac";
    const entries = mapChapterAudioBindings(
      [binding({ bindingId: "seg1" }), binding({ bindingId: "seg2", chapterStartUs: 45_000_000, source: { relativePath: shared } })],
      { resolveSource: resolver() },
    );
    expect(entries).toHaveLength(2);
    expect(entries[0].src).toBe(entries[1].src);
    expect(entries.map((entry) => entry.bindingId)).toEqual(["seg1", "seg2"]);
  });
});

describe("B fail-soft:缺的跳过,不抛、不整批作废", () => {
  it("非数组(undefined/null/{}/字符串)→ 空数组,且不去解析任何路径", () => {
    for (const value of [undefined, null, {}, "x", 0, true]) {
      const resolveSource = resolver();
      expect(mapChapterAudioBindings(value, { resolveSource })).toEqual([]);
      expect(resolveSource).not.toHaveBeenCalled();
    }
  });

  it("缺 source / relativePath 非串 / 空串:该条跳过,其余照常", () => {
    const entries = mapChapterAudioBindings(
      [null, "x", 42, {}, { role: "bgm" }, binding({ source: {} }), binding({ source: { relativePath: 7 } }), binding({ source: { relativePath: "" } }), binding()],
      { resolveSource: resolver() },
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].bindingId).toBe("bgm-chapter-001-seg1");
    expect(entries[0].label).toBe("背景音乐 1");
  });

  it("路径不安全(绝对/上溯/反斜杠/盘符式/scheme/编码上溯/空段):该条跳过——与 validateRemotionChapterManifestV2 的 relativePath 判据同口径", () => {
    const unsafe = [
      "/etc/passwd.flac",
      "../x.flac",
      "remotion/../../x.flac",
      "remotion\\audio\\x.flac",
      "C:/x.flac",
      "file:///x.flac",
      "a/%2e%2e/b.flac",
      "a//b.flac",
      "a/./b.flac",
    ];
    const bad = unsafe.map((relativePath, index) => binding({ bindingId: `bad-${index}`, source: { relativePath } }));
    const entries = mapChapterAudioBindings([...bad, binding()], { resolveSource: resolver() });
    expect(entries).toHaveLength(1);
    expect(entries[0].bindingId).toBe("bgm-chapter-001-seg1");
  });

  it("宿主解析抛错(含根校验逃逸)或回空:只跳过那一条", () => {
    const escape = "remotion/audio/chapter-001/shared/bgm/evil.flac";
    const entries = mapChapterAudioBindings(
      [binding({ bindingId: "ok-1" }), binding({ bindingId: "evil", source: { relativePath: escape } }), binding({ bindingId: "ok-2" })],
      { resolveSource: resolver([escape]) },
    );
    expect(entries.map((entry) => entry.bindingId)).toEqual(["ok-1", "ok-2"]);
    expect(entries.map((entry) => entry.label)).toEqual(["背景音乐 1", "背景音乐 2"]);
    const blanks = mapChapterAudioBindings([binding()], { resolveSource: () => "" });
    expect(blanks).toEqual([]);
  });

  it("缺时间/音量/ID 字段:数值给 0、音量给 1、ID 给空串,条目仍成立", () => {
    const [entry] = mapChapterAudioBindings(
      [{ role: "bgm", source: { relativePath: "remotion/audio/x.flac" } }],
      { resolveSource: resolver() },
    );
    expect(entry).toMatchObject({ bindingId: "", chapterStartUs: 0, durationUs: 0, volume: 1, role: "bgm", label: "背景音乐 1" });
  });
});

describe("C 真 manifest 形状:仓内夹具经 validateRemotionChapterManifestV2 的 sharedAudioBindings 能映射", () => {
  it("makeChapterManifestV2 → 结构校验过 → 1 条 bgm 映射成 chapterAudio 条目", async () => {
    const manifest = await makeChapterManifestV2();
    const validated = validateRemotionChapterManifestV2(manifest);
    expect(validated.success).toBe(true);
    if (!validated.success) return;
    const resolveSource = resolver();
    const entries = mapChapterAudioBindings(validated.value.sharedAudioBindings, { resolveSource });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "audio", role: "bgm", label: "背景音乐 1", volume: 0.25 });
    expect(entries[0].src).toMatch(new RegExp(`^${ROOT}/remotion/audio/chapter-001/shared/bgm/[0-9a-f]{64}\\.wav$`));
    // 缺字段(manifest 没有 sharedAudioBindings)→ 空数组
    const withoutAudio: Record<string, unknown> = { ...validated.value };
    delete withoutAudio.sharedAudioBindings;
    expect(mapChapterAudioBindings(withoutAudio.sharedAudioBindings, { resolveSource: resolver() })).toEqual([]);
  });
});
