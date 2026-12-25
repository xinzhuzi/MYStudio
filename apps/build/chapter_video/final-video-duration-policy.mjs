/**
 * 最终成片时长的判法（2026-12-25）。
 *
 * 时长帽与分带跟 run-full-pipeline 报告里的 durationPolicy 走，与管线里成片门同一份口径：
 * 道劫改编 = 195 秒、最佳时长、弱限制，超过只提醒；通用 = 180 秒、硬上限。
 * 报告里没有这一项（旧报告）、帽不是正数、或只写了弱限制没写帽时，按调用方给的 genericCapSeconds 硬拦——与 1225 之前的行为相同。
 */

/**
 * @param {{ durationSeconds: number, policy?: { durationCapSeconds?: number, durationCapSeverity?: string } | null, genericCapSeconds: number }} input
 * @returns {{ exceeded: boolean, capSeconds: number, warning: string }} 超过且是弱限制时 warning 非空；超过且是硬上限时直接抛错
 */
export function checkFinalVideoDuration({ durationSeconds, policy, genericCapSeconds }) {
  const policyCap = Number(policy?.durationCapSeconds);
  // 报告里的口径要「帽是正数」且「写明是弱限制」才按弱限制判;缺一半的口径按硬上限处理(拿不准就不放行)
  const policyUsable = Number.isFinite(policyCap) && policyCap > 0;
  const capSeconds = policyUsable ? policyCap : genericCapSeconds;
  if (!(durationSeconds > capSeconds)) return { exceeded: false, capSeconds, warning: "" };
  const reading = `${durationSeconds.toFixed(2)}s/${capSeconds}s`;
  if (policyUsable && policy?.durationCapSeverity === "yellow") {
    return { exceeded: true, capSeconds, warning: `最终视频时长超过最佳时长（弱限制，不拦）: ${reading}` };
  }
  throw new Error(`最终视频时长超过${capSeconds / 60}分钟规格: ${reading}`);
}
