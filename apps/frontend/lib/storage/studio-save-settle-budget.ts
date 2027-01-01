/**
 * 「等保存链静止」的预算常量:切章等旧窗口链静止,与退出前保存握手。平台无关、不 import 任何东西——
 * 主进程与渲染层都引用它(主进程不能引用保存桥,桥依赖渲染层全局)。数值与依据见
 * .trellis/tasks/12-31-studio-quit-save-handshake/design.md §4。
 */

/** 切章等旧窗口保存链静止的上限;也是 macOS 上退出握手的封顶。 */
export const STUDIO_SAVE_SETTLE_CAP_MS = 120_000;

/** 退出握手预算的底数:一次 IPC 往返 + 出回执采样与旧片回收的尾巴。 */
export const QUIT_SAVE_BASE_MS = 5_000;
/** 每笔保存的预算:Mac 一笔 19–23 秒、Windows 一笔 36–59 秒(都是引用的实测读数),各加余量。 */
export const QUIT_SAVE_PER_SAVE_MS: Readonly<Record<"darwin" | "win32", number>> = { darwin: 25_000, win32: 65_000 };
export const QUIT_SAVE_CAP_MS: Readonly<Record<"darwin" | "win32", number>> = { darwin: 120_000, win32: 240_000 };
/** 渲染层未就绪时的等待:只给页面加载与 IPC,不是在等保存(没就绪的渲染层不可能交出过保存)。 */
export const QUIT_SAVE_RENDERER_READY_WAIT_MS = 3_000;
/** 看门狗 A:close 放行后窗口还在这么久就中止并解冻(关窗被 beforeunload 取消)。 */
export const QUIT_SAVE_RELEASE_WATCHDOG_MS = 5_000;
/** 看门狗 B:续走已调用、退出清理不在进行,这么久仍没有 close 就中止。 */
export const QUIT_SAVE_STALL_MS = 5_000;
/** 看门狗 B 的上界:退出清理一直在进行时最多等这么久。 */
export const QUIT_SAVE_STALL_CAP_MS = 60_000;
/** macOS 关窗超时后补读终态回执的上限(窗口销毁后在途笔要到下一处属主核对才中止)。 */
export const QUIT_SAVE_FINAL_CAP_MS = 5_000;
/** 渲染层自保的余量:回报发出后「上界 + 余量」还没有结果就自行解冻。 */
export const QUIT_SAVE_SELF_RELEASE_GRACE_MS = 5_000;
/** 主进程轮询主进程在途的间隔。 */
export const QUIT_SAVE_POLL_MS = 200;
/** 看门狗 B 看退出清理在不在进行的间隔。 */
export const QUIT_SAVE_STALL_POLL_MS = 1_000;
/** 等待卡片的提示延迟:这么快就结束的握手不显示卡片。 */
export const QUIT_SAVE_HINT_AFTER_MS = 500;

export interface QuitSaveBudget {
  perSaveMs: number;
  capMs: number;
  baseMs: number;
}

function positiveInt(value: string | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = Number.parseInt(value, 10);
  return parsed > 0 ? parsed : undefined;
}

/**
 * 按平台取每笔预算与封顶。环境变量 MYSTUDIO_QUIT_SAVE_PER_SAVE_MS / MYSTUDIO_QUIT_SAVE_CAP_MS 可覆盖
 * (场地实测用),调用方把环境对象传进来——渲染层没有 `process`,这里不读它。
 */
export function resolveQuitSaveBudget(
  platform: string,
  env: Record<string, string | undefined>,
): QuitSaveBudget {
  const key = platform === "win32" ? "win32" : "darwin";
  const perSaveMs = positiveInt(env.MYSTUDIO_QUIT_SAVE_PER_SAVE_MS) ?? QUIT_SAVE_PER_SAVE_MS[key];
  const capMs = positiveInt(env.MYSTUDIO_QUIT_SAVE_CAP_MS) ?? QUIT_SAVE_CAP_MS[key];
  return { perSaveMs, capMs: Math.max(capMs, perSaveMs + QUIT_SAVE_BASE_MS), baseMs: QUIT_SAVE_BASE_MS };
}
