import readmeTemplate from '@/assets/docs/studio-workflow/README.md?raw';
import projectReadmeTemplate from '@/assets/docs/project/README.md?raw';
import backupsReadmeTemplate from '@/assets/docs/backups/README.md?raw';
import type { ProjectFilesTextBridge } from "./project-storage";
import { STUDIO_WORKFLOW_SHARD_DIR, md5Utf8 } from "./studio-workflow-shards";

function getProjectFilesBridge(): ProjectFilesTextBridge | undefined {
  return typeof window !== 'undefined'
    ? (window as { projectFiles?: ProjectFilesTextBridge }).projectFiles
    : undefined;
}

/** 模板守护通用实现：读取 relativePath，与模板逐字比对，不一致（含缺失）即覆盖。 */
export async function ensureReadmeMatches(
  pid: string,
  relativePath: string,
  template: string,
  label: string,
): Promise<void> {
  try {
    const bridge = getProjectFilesBridge();
    if (!bridge?.writeText) return;
    const existing = await bridge.readText?.({ projectId: pid, relativePath });
    const existingText = typeof existing === 'string'
      ? existing
      : existing?.success && typeof existing.text === 'string'
        ? existing.text
        : null;
    if (existingText !== null && existingText === template) return;
    if (existingText !== null) {
      console.warn(
        `[StudioWorkflowShardedStorage] ${label} 与权威模板不一致(md5: 现场=${md5Utf8(existingText)} 模板=${md5Utf8(template)})，自动覆盖修复`
      );
    }
    await bridge.writeText(`_p/${pid}/${relativePath}`, template);
  } catch (error) {
    console.warn(`[StudioWorkflowShardedStorage] ${label} 校验/修复失败（不影响数据）:`, error);
  }
}

/**
 * README.md 守护：项目 studio-workflow/ 下的自述文档必须与仓内权威模板逐字一致。
 * 每次分片保存后校验 md5——缺失或内容漂移（手改/损坏）→ 用模板覆盖修复。
 */
export async function ensureStudioWorkflowReadme(pid: string): Promise<void> {
  await ensureReadmeMatches(
    pid,
    `${STUDIO_WORKFLOW_SHARD_DIR}/README.md`,
    readmeTemplate,
    'studio-workflow/README.md',
  );
}

/**
 * 项目根 README.md 守护：全目录介绍文档（仓内权威模板 assets/docs/project/README.md），
 * 创建项目时预写、每次分片保存后校验自愈——与 studio-workflow README 同一套机制。
 */
export async function ensureProjectRootReadme(pid: string): Promise<void> {
  await ensureReadmeMatches(pid, 'README.md', projectReadmeTemplate, '项目根 README.md');
}

/**
 * backups/README.md 守护：备份统一目录的自述（分类规划表），
 * 与其他自述文档同一套机制（创建项目预写 + 每次保存校验自愈）。
 */
export async function ensureBackupsReadme(pid: string): Promise<void> {
  await ensureReadmeMatches(pid, 'backups/README.md', backupsReadmeTemplate, 'backups/README.md');
}
