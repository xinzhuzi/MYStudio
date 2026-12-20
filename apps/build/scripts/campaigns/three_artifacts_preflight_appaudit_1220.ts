#!/usr/bin/env ts
/**
 * 三件套入库·应用自家校验的实弹预检(1220,任务 11-29-three-artifacts-ingest;只读)。
 *
 * 做什么:导入器入库之后,应用里会对分镜行跑的校验里最严的一道是「自动成片」的口播审计
 * (apps/frontend/lib/studio/chapter-auto-video.ts 的 auditVoiceoverStoryboards:逐镜过
 * assertStoryboardSpeech,带本章角色表与章身份)。那个函数没有导出,这里用同一个应用函数
 * (assertStoryboardSpeech)按同样的次序把检查重做一遍,在真写库之前先知道哪些章会报错。
 *
 * 查两批章,用的是同一把尺子:
 *   planned  批表(tools/plan_batches_1220.py 的输出)里要入库的章——分镜行读 staging 的 rows.json,
 *            角色表与章身份读 Mac 真存盘里本章现有的分片;
 *   baseline 已在库的卷四到卷十各章——分镜行、角色表、章身份都读 Mac 真存盘(对照:这些章今天在应用里能用)。
 * 只读:不写 IP/MA,只往 --out 指定的路径写一份结果 JSON;不建锁、不碰存盘。
 *
 * 用法(在 apps/ 下):
 *   NODE_OPTIONS=--max-old-space-size=8192 npx vite-node --config build/timeline/vite-node.config.ts \
 *     build/scripts/campaigns/three_artifacts_preflight_appaudit_1220.ts \
 *     --plan <批表json> --project-dir <项目根> --out <结果json>
 * 退出码:0 = 跑完(有没有报错的章都算跑完,看结果 JSON);1 = 参数或读盘错误。
 */
import fs from "node:fs";
import path from "node:path";

import { assertStoryboardSpeech, type VoiceoverCharacterIdentity } from "@/lib/studio/chapter-voiceover";
import type { StoryboardItem } from "@/lib/studio/storyboard-types";

interface AuditFailure {
  n: number;
  errors: string[];
}

interface AuditGroup {
  chapters: number;
  rows: number;
  failingChapters: number;
  failingRows: number;
  failures: AuditFailure[];
}

function arg(name: string): string {
  const prefix = "--" + name + "=";
  const hit = process.argv.slice(2).find((value) => value.startsWith(prefix));
  if (!hit) throw new Error(`缺少参数 --${name}=`);
  return hit.slice(prefix.length);
}

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

interface StoreReader {
  shards: string[];
  cache: Map<string, unknown>;
}

function shard(reader: StoreReader, storeDir: string, name: string): unknown {
  let parsed = reader.cache.get(name);
  if (parsed === undefined) {
    parsed = readJson(path.join(storeDir, name));
    reader.cache.set(name, parsed);
  }
  return parsed;
}

function itemsOf(reader: StoreReader, storeDir: string, chapter: string, domain: string, stateKey: string): Array<Record<string, unknown>> {
  const found: Array<Record<string, unknown>> = [];
  for (const name of reader.shards) {
    if (!name.startsWith(`chapters/${chapter}/${domain}-`)) continue;
    const parsed = shard(reader, storeDir, name) as { state?: Record<string, unknown> };
    const list = parsed.state?.[stateKey];
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && typeof item === "object" && (item as Record<string, unknown>).episodeId === chapter) {
          found.push(item as Record<string, unknown>);
        }
      }
    }
  }
  return found;
}

/** 与应用 auditVoiceoverStoryboards 同样的次序(不带「已烧录音频」的分支:待入库的行都没有音频产物)。 */
function auditChapter(rows: Array<Record<string, unknown>>, chapter: string, characters: VoiceoverCharacterIdentity[], expected: { sourceId: string; revision: number }): string[] {
  const errors: string[] = [];
  const ordered = [...rows].sort((left, right) => Number(left.index) - Number(right.index));
  if (ordered.length === 0) return [`${chapter} 没有分镜行`];
  for (const row of ordered) {
    const id = String(row.id);
    const item = row as unknown as StoryboardItem;
    try {
      assertStoryboardSpeech({ speechMode: item.speechMode });
    } catch (error) {
      errors.push(`分镜 ${id} ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (item.sourceId !== undefined && item.sourceId !== expected.sourceId) {
      errors.push(`分镜 ${id} sourceId 与期望不一致: ${item.sourceId}/${expected.sourceId}`);
    }
    if (item.revision !== undefined && item.revision !== expected.revision) {
      errors.push(`分镜 ${id} revision 与期望不一致: ${item.revision}/${expected.revision}`);
    }
    if (item.speechMode === "none") {
      try {
        assertStoryboardSpeech(item, characters);
      } catch (error) {
        errors.push(`分镜 ${id} ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!Number.isFinite(item.durationTarget) || !(Number(item.durationTarget) > 0)) {
        errors.push(`分镜 ${id} durationTarget 必须为有限正数`);
      }
      continue;
    }
    for (const field of ["speaker", "speakerId", "line", "ttsSpokenText", "voiceStyle"] as const) {
      if (!String(item[field] ?? "").trim()) errors.push(`分镜 ${id} 缺少 ${field}`);
    }
    if (!(Number(item.durationTarget) > 0)) errors.push(`分镜 ${id} durationTarget 必须大于 0`);
    if (item.requiresFixedVoice !== true) errors.push(`分镜 ${id} requiresFixedVoice 必须为 true`);
    try {
      assertStoryboardSpeech(item, characters);
    } catch (error) {
      errors.push(`分镜 ${id} ${error instanceof Error ? error.message : String(error)}`);
    }
    // 更严的一道(应用生成分镜行时做的结构校验,不带角色表):也记下来,单列,不计入成败。
    try {
      assertStoryboardSpeech(item);
    } catch (error) {
      errors.push(`[结构] 分镜 ${id} ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return errors;
}

function main(): void {
  const planFile = arg("plan");
  const projectDir = path.resolve(arg("project-dir"));
  const outFile = path.resolve(arg("out"));
  const storeDir = path.join(projectDir, "store", "studio-workflow");
  const plan = readJson(planFile) as { batches?: Array<{ chapters?: number[] }>; canary?: { chapters?: number[] }; hold?: number[] };
  const planned: number[] = [...(plan.canary?.chapters ?? []), ...(plan.batches ?? []).flatMap((batch) => batch.chapters ?? [])].sort((left, right) => left - right);
  const manifest = readJson(path.join(storeDir, "manifest.json")) as { shards: string[] };
  const reader: StoreReader = { shards: manifest.shards, cache: new Map() };

  const inStore = new Set<number>();
  for (const name of manifest.shards) {
    const hit = /^chapters\/chapter-(\d{4})\/agent-work-data-/.exec(name);
    if (hit) inStore.add(Number(hit[1]));
  }

  const volOf = (n: number): number => {
    if (n <= 1723) return 4;
    if (n <= 2142) return 5;
    if (n <= 2546) return 6;
    if (n <= 2953) return 7;
    if (n <= 3354) return 8;
    if (n <= 3740) return 9;
    return 10;
  };

  const group = (): AuditGroup => ({ chapters: 0, rows: 0, failingChapters: 0, failingRows: 0, failures: [] });
  const run = (chapters: number[], rowsOf: (chapter: string) => Array<Record<string, unknown>>): AuditGroup => {
    const out = group();
    for (const n of chapters) {
      const chapter = "chapter-" + String(n).padStart(4, "0");
      const rows = rowsOf(chapter);
      if (rows.length === 0) continue;
      out.chapters += 1;
      out.rows += rows.length;
      const tables = itemsOf(reader, storeDir, chapter, "entity-extractions", "entityExtractions");
      const characters: VoiceoverCharacterIdentity[] = [];
      for (const table of tables) {
        const list = table.characters;
        if (!Array.isArray(list)) continue;
        for (const person of list) {
          const record = person as Partial<VoiceoverCharacterIdentity>;
          if (typeof record.characterId === "string" && typeof record.name === "string") {
            characters.push({ characterId: record.characterId, name: record.name, aliases: Array.isArray(record.aliases) ? record.aliases.filter((alias): alias is string => typeof alias === "string") : [] });
          }
        }
      }
      const novels = itemsOf(reader, storeDir, chapter, "novel-chapters", "novelChapters");
      const novel = novels[0];
      const expected = {
        sourceId: typeof novel?.sourceId === "string" ? novel.sourceId : chapter,
        revision: typeof novel?.revision === "number" ? novel.revision : 1,
      };
      const errors = auditChapter(rows, chapter, characters, expected);
      if (errors.length > 0) {
        out.failingChapters += 1;
        out.failingRows += new Set(errors.map((line) => line.split(" ")[1])).size;
        out.failures.push({ n, errors });
      }
    }
    return out;
  };

  const plannedGroup = run(planned, (chapter) => {
    const n = Number(chapter.slice("chapter-".length));
    const file = path.join(projectDir, "three-artifacts", `vol${volOf(n)}_batch`, "ch", chapter, "rows.json");
    return readJson(file) as Array<Record<string, unknown>>;
  });
  const baselineChapters = [...inStore].filter((n) => n >= 1278).sort((left, right) => left - right);
  const baselineGroup = run(baselineChapters, (chapter) => itemsOf(reader, storeDir, chapter, "storyboards", "storyboards"));

  const result = { generatedAt: new Date().toISOString(), plannedChapters: planned.length, baselineChapters: baselineChapters.length, planned: plannedGroup, baseline: baselineGroup };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
  process.stdout.write(`${JSON.stringify({
    plannedChapters: plannedGroup.chapters, plannedRows: plannedGroup.rows, plannedFailingChapters: plannedGroup.failingChapters,
    baselineChapters: baselineGroup.chapters, baselineRows: baselineGroup.rows, baselineFailingChapters: baselineGroup.failingChapters,
    out: outFile,
  })}\n`);
}

try {
  main();
} catch (error: unknown) {
  process.stderr.write(`[preflight] 失败: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
