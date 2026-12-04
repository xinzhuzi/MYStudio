import type { StudioWorkflowShardManifest, StudioWorkflowShardPlan } from "./studio-workflow-shards";

/** Preserve the established domain-level window retention policy in both writers. */
export function retainStudioWorkflowWindowShardReferences(
  plan: StudioWorkflowShardPlan,
  diskManifest: StudioWorkflowShardManifest | null,
): void {
  const activeId = plan.manifest.activeChapterId ?? null;
  if (plan.manifest.chapterIndex !== undefined) {
    if (diskManifest) {
      const listed = new Set(plan.manifest.shards);
      // 激活章「按域缺则保留」守卫(10-20 ch1 两轮回收事件根修,二阶):
      // 旧设计跳过激活章全部盘上分片名(假设窗口必重规划该章;陈年 stamp
      // 借此走孤儿清理)。两个失效面:①窗口全空(切章装载竞态/CDP 直写/
      // 水合窗口期)→整章分片名丢失→整目录回收;②窗口半空(竞态窗口里
      // 该章只有部分域在内存,如仅 image-workflows)→按章跳过仍丢其余域
      // (08:54:51 实杀形态:29/31 件被清仅存 image-workflows)。
      // 修正=域粒度:plan 为该章重规划了哪个域(slug),只跳该域的盘上
      // 旧名;plan 没产出的域,其盘上分片名一律保留(读回自愈)。
      const planChapterDomains = new Set(
        plan.manifest.shards
          .filter((name) => name.startsWith('chapters/'))
          .map((name) => {
            const parts = name.split('/');
            const slugMatch = /^(.*)-\d{3,}-[a-f0-9]{8}$/.exec((parts[2] ?? '').replace(/\.json$/, ''));
            return `${parts[1]}/${slugMatch?.[1] ?? parts[2] ?? ''}`;
          }),
      );
      for (const shardName of diskManifest.shards) {
        if (!shardName.startsWith('chapters/')) continue;
        const parts = shardName.split('/');
        const shardChapter = parts[1] ?? '';
        const slugMatch = /^(.*)-\d{3,}-[a-f0-9]{8}$/.exec((parts[2] ?? '').replace(/\.json$/, ''));
        const domain = `${shardChapter}/${slugMatch?.[1] ?? parts[2] ?? ''}`;
        // 11-27 同章正文分片不再累积：重规划域「不抄旧名」从只对激活章
        // 生效扩到任何章的 novel-chapters 域——带正文的章节条目自带全部
        // 字段，新分片是完整替代；其余域（agent-work-data 等一次只写 1 条
        // 新数据的域）一律不让位，否则盘上旧分片被孤儿清理后该章其余
        // 条目会被整域删除。
        const replanned = planChapterDomains.has(domain);
        if (replanned && (shardChapter === activeId || slugMatch?.[1] === 'novel-chapters')) continue;
        if (listed.has(shardName)) continue;
        plan.manifest.shards.push(shardName);
        listed.add(shardName);
      }
    }
  }
}
