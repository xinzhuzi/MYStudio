import { describe, expect, it } from "vitest";
import { checkDialogueCoverage, checkOsBudget, checkSpeechRate, runScriptPrecheck, type ScriptPrecheckRowInput } from "./script-precheck";

const none = { index: 1, duration: 12, lines: "无有词声", speechMode: "none" as const };

describe("W0 explicit speech mode", () => {
  it.each(["无有词声", "无台词", "—", ""])("none %s has no speech measurement or pending", (lines) => {
    const result = runScriptPrecheck({ rows: [{ ...none, lines }], durationCapSeconds: 195, scriptVoiceLines: [] });
    expect(result.passed).toBe(true);
    expect(result.pending).toEqual([]);
    expect(result.checks.speechRate.rows).toEqual([{ index: 1, kind: "none", chars: 0, cpsA: 0, cpsB: null, band: "green" }]);
    expect(result.checks.durationCap.totalSeconds).toBe(12);
  });

  it("keeps the legacy marker literal and spoken thresholds", () => {
    const legacy = { index: 1, duration: 12, lines: "无有词声" };
    expect(checkSpeechRate([legacy]).rows[0]).toMatchObject({ kind: "dialogue", chars: 4, band: "pending" });
    expect(checkSpeechRate([{ ...legacy, speechMode: "spoken" }]).rows[0]).toMatchObject({ kind: "dialogue", chars: 4, band: "pending" });
  });

  it.each([
    { lines: "甲：走吧" }, { duration: 0 }, { duration: NaN }, { duration: Infinity },
    { audioActualSeconds: 1 }, { audioActualSeconds: 0 }, { speechMode: "silent" },
  ])("rejects contradictory or invalid explicit rows %j", (patch) => {
    const row = { ...none, ...patch } as ScriptPrecheckRowInput;
    expect(() => checkSpeechRate([row])).toThrow();
    expect(() => checkDialogueCoverage([], [row])).toThrow();
    expect(() => checkOsBudget([row])).toThrow();
  });

  it("none cannot satisfy a script voice line or evade the duration cap", () => {
    const receipt = runScriptPrecheck({ rows: [{ ...none, duration: 196 }], durationCapSeconds: 195,
      scriptVoiceLines: [{ scene: "1", kind: "dialogue", speech: "无有词声" }] });
    expect(receipt.passed).toBe(false);
    expect(receipt.checks.durationCap).toMatchObject({ totalSeconds: 196, passed: false });
    expect(receipt.checks.dialogueCoverage.missing).toHaveLength(1);
  });

  it("none adds no OS chars and remains transparent to the existing consecutive OS rule", () => {
    const os = (index: number) => ({ index, duration: 5, lines: "旁白：风起" });
    const result = checkOsBudget([os(1), { ...none, index: 2 }, os(3), os(4), { index: 5, duration: 12, lines: "甲：" + "走".repeat(30) }]);
    expect(result.maxConsecutiveOs).toBe(3);
    expect(result.osRatio).toBeCloseTo(6 / 36);
  });
});
