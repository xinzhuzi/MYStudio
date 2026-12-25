import { describe, expect, it } from "vitest";
import { checkFinalVideoDuration } from "./final-video-duration-policy.mjs";

// 1225:最终成片的时长口径跟 run-full-pipeline 报告里的 durationPolicy 走——
// 道劫改编=195 秒最佳时长、弱限制(超过只提醒);通用=180 秒硬上限。
describe("checkFinalVideoDuration", () => {
  const strict = { strictDaojie: true, durationCapSeconds: 195, durationCapSeverity: "yellow" };
  const generic = { strictDaojie: false, durationCapSeconds: 180, durationCapSeverity: "red" };

  it("道劫改编的成片超过 195 秒只给提醒,不抛", () => {
    const result = checkFinalVideoDuration({ durationSeconds: 211.4, policy: strict, genericCapSeconds: 180 });
    expect(result.exceeded).toBe(true);
    expect(result.capSeconds).toBe(195);
    expect(result.warning).toContain("211.40s/195s");
    expect(result.warning).toContain("最佳时长");
  });

  it.each([195, 194.99, 120])("道劫改编的成片在 %s 秒(含恰好 195 秒)不提醒", (durationSeconds) => {
    expect(checkFinalVideoDuration({ durationSeconds, policy: strict, genericCapSeconds: 180 })).toEqual({ exceeded: false, capSeconds: 195, warning: "" });
  });

  it("通用成片在 180 秒内(含恰好)不提醒", () => {
    expect(checkFinalVideoDuration({ durationSeconds: 180, policy: generic, genericCapSeconds: 180 })).toEqual({ exceeded: false, capSeconds: 180, warning: "" });
  });

  it.each([
    ["红分带(通用)", generic],
    ["报告里没有这一项", undefined],
    ["这一项是 null", null],
    ["这一项是空对象", {}],
    ["帽不是正数", { durationCapSeconds: 0, durationCapSeverity: "yellow" }],
    ["只写了分带没写帽", { durationCapSeverity: "yellow" }],
  ])("%s:超过 180 秒照旧抛「超过3分钟规格」", (_label, policy) => {
    expect(() => checkFinalVideoDuration({ durationSeconds: 180.5, policy, genericCapSeconds: 180 }))
      .toThrow("最终视频时长超过3分钟规格: 180.50s/180s");
  });

  it("超过帽但读数无效(非正数)时交给调用方既有的读数校验,这里不提醒也不抛", () => {
    expect(checkFinalVideoDuration({ durationSeconds: Number.NaN, policy: strict, genericCapSeconds: 180 }).exceeded).toBe(false);
  });
});
