#!/usr/bin/env ts
/**
 * 一次性检查(1128,任务 11-28-ch001-storyboard-rebuild 的补件):对一份存盘副本里的第一章分镜行,
 * 跑应用自己的水合自愈函数 healStaleFingerprintDrift,模拟应用下次启动时的检查。
 * 预期:修复后的行一个都不会被改(不会再被标成过期)。只读,不写任何文件。
 * 环境变量:CH001_STORE_DIR=要检查的 studio-workflow 目录。
 * 运行(在 apps/ 下):npx vite-node --config build/timeline/vite-node.config.ts build/scripts/campaigns/ch001_heal_simulation_check_1128.ts
 */
import fs from "node:fs";
import path from "node:path";

import { healStaleFingerprintDrift } from "@/stores/studio/studio-store-continuity-helpers";

type Row = Record<string, unknown> & { id: string; index: number; episodeId?: string };

function main(): void {
  const storeDir = (process.env.CH001_STORE_DIR ?? "").trim();
  if (!storeDir) throw new Error("缺少环境变量 CH001_STORE_DIR");
  const manifest = JSON.parse(fs.readFileSync(path.join(storeDir, "manifest.json"), "utf8")) as { shards: string[] };
  const names = manifest.shards.filter((name) => name.startsWith("chapters/chapter-001/storyboards-"));
  const rows: Row[] = names.flatMap((name) => (
    JSON.parse(fs.readFileSync(path.join(storeDir, name), "utf8")) as { state?: { storyboards?: Row[] } }
  ).state?.storyboards ?? []);
  const healed = healStaleFingerprintDrift(rows as never[]) as unknown as Row[];
  const changed = rows
    .map((row, i) => ({ row, next: healed[i] }))
    .filter(({ row, next }) => JSON.stringify(row) !== JSON.stringify(next))
    .map(({ row }) => row.index);
  process.stdout.write(`${JSON.stringify({ rows: rows.length, changedByHeal: changed })}\n`);
  if (rows.length !== 19 || changed.length) process.exit(1);
}

main();
