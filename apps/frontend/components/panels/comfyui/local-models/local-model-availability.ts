/** Krea2 标准和加速档共用的暂停原因。恢复前须在目标引擎核验模型。 */
export function getLocalModelPauseReason(): string | null {
  return "Krea2 模型缺失，标准档和加速档已暂停。";
}
