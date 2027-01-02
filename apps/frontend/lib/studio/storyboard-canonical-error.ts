/**
 * 分镜正典提示词断言拒发(1117 门A 锚词断言 / §4.2 体裁断言 / 型底座重叠预检)。
 *
 * 这三道门判的是同一份已装配好的提示词与锚集合——输入不变、结论不变,重试与降载
 * 都改变不了内容,所以批量阶梯遇到它应立刻失败上报,不再烧 initial→retry→degraded 三段。
 */
export class StoryboardCanonicalPromptRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoryboardCanonicalPromptRejectedError";
  }
}

/** 批量阶梯判据:确定性内容拒发(重试无意义)。 */
export function isStoryboardCanonicalPromptRejected(error: unknown): boolean {
  return error instanceof StoryboardCanonicalPromptRejectedError;
}
