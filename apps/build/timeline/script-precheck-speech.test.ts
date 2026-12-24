// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runScriptPrecheckGate, scriptPrecheckInputsProjection, type ScriptPrecheckGateInput, type ScriptPrecheckGateShot } from "./script-precheck";

const sha = "a".repeat(64);
const none = { shotId: "quiet", speechMode: "none" as const, durationUs: 12_000_000, sourceSha256: sha };
const spoken = { shotId: "voice", durationUs: 10_000_000, sourceSha256: sha, audioPath: "/absent.wav", ttsSpokenText: "走吧", audioSha256: sha, textSha256: sha };
function input(patch: Partial<ScriptPrecheckGateInput> = {}): ScriptPrecheckGateInput {
  return { automationDir: fs.mkdtempSync(path.join(os.tmpdir(), "w0-none-")), projectId: "p", chapterId: "c",
    shots: [none], storeStoryboards: [{ id: "quiet", episodeId: "c", speechMode: "none", lines: "无有词声" }],
    scriptVoiceLines: [], durationCapSeconds: 195, hashJson: async () => sha, ...patch };
}
function read(dir: string, name: string) { return JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")); }

describe("W0 gate explicit none", () => {
  it("all-none never probes WAV and records ordered video-only measurements", async () => {
    const probe = vi.fn(async () => { throw new Error("must not probe none"); });
    const data = input({ probe });
    const receipt = await runScriptPrecheckGate(data);
    expect(receipt).toMatchObject({ passed: true, pendingCount: 0 });
    expect(probe).not.toHaveBeenCalled();
    expect(read(data.automationDir, "script-precheck-inputs.json").shots).toEqual([none]);
    expect(read(data.automationDir, "script-precheck-measurement.json").shots).toEqual([
      { index: 1, shotId: "quiet", speechMode: "none", declaredSeconds: 12, chars: 0, cpsA: 0, cpsB: null,
        audioProbed: false, storeLine: "无有词声", verbatimMatch: null },
    ]);
    expect(read(data.automationDir, "script-precheck-acceptance.json").totalSeconds).toBe(12);
  });

  it("mixed inputs retain ordering, total duration and only spoken pending", async () => {
    const data = input({ shots: [none, spoken], storeStoryboards: [
      { id: "quiet", episodeId: "c", speechMode: "none", lines: "无有词声" },
      { id: "voice", episodeId: "c", lines: "甲：走吧" },
    ], scriptVoiceLines: [{ scene: "1", kind: "dialogue", speech: "走吧" }] });
    const receipt = await runScriptPrecheckGate(data);
    expect(receipt).toMatchObject({ passed: true, pendingCount: 1 });
    expect(read(data.automationDir, "script-precheck-measurement.json").shots.map((shot: { shotId: string; index: number }) => [shot.shotId, shot.index])).toEqual([["quiet", 1], ["voice", 2]]);
    expect(read(data.automationDir, "script-precheck-acceptance.json").totalSeconds).toBe(22);
  });

  it("keeps legacy projection bytes and conditions explicit mode", () => {
    const old = { shots: [{ shotId: "voice", textSha256: sha, audioSha256: sha }], slots: [{ shotId: "voice", sourceSha256: sha }] };
    expect(JSON.stringify(scriptPrecheckInputsProjection([spoken]))).toBe(JSON.stringify(old));
    expect(scriptPrecheckInputsProjection([none])).toEqual({ shots: [{ shotId: "quiet", speechMode: "none" }], slots: [{ shotId: "quiet", sourceSha256: sha, speechMode: "none" }] });
    expect(scriptPrecheckInputsProjection([{ ...spoken, speechMode: "spoken" }])).toEqual({
      shots: [{ ...old.shots[0], speechMode: "spoken" }], slots: [{ ...old.slots[0], speechMode: "spoken" }],
    });
  });

  for (const field of ["audioPath", "ttsSpokenText", "audioSha256", "textSha256"]) {
    it.each([undefined, null, "", "retained"])("rejects present none " + field + "=%s", async (value) => {
      await expect(runScriptPrecheckGate(input({ shots: [{ ...none, [field]: value } as unknown as ScriptPrecheckGateShot] }))).rejects.toThrow();
    });
  }
  it.each([
    { speechMode: "spoken" }, { speechMode: undefined }, { speechMode: "silent" },
    { lines: "甲：走吧" }, { audioRef: {} }, { ttsJob: {} },
  ])("rejects mismatched or contaminated Store row %j", async (patch) => {
    const data = input();
    data.storeStoryboards = [{ ...data.storeStoryboards[0]!, ...patch } as ScriptPrecheckGateInput["storeStoryboards"][number]];
    await expect(runScriptPrecheckGate(data)).rejects.toThrow();
  });
  it.each(["cap", "missing"])("none still fails %s with persisted false receipt", async (reason) => {
    const data = input(reason === "cap" ? { durationCapSeconds: 11 } : { scriptVoiceLines: [{ scene: "1", kind: "dialogue", speech: "走吧" }] });
    await expect(runScriptPrecheckGate(data)).rejects.toThrow("script-precheck-gate-failed");
    expect(read(data.automationDir, "script-precheck-acceptance.json").passed).toBe(false);
  });
  it("a soft cap only lands yellow and never fails the gate (1225: strict Daojie film duration is a weak limit)", async () => {
    const data = input({ durationCapSeconds: 11, durationCapSeverity: "yellow" });
    const receipt = await runScriptPrecheckGate(data);
    expect(receipt).toMatchObject({ passed: true, red: [] });
    expect(receipt.yellow.some((item) => item.includes("12秒") && item.includes("11秒"))).toBe(true);
    // 证据里记下当时用的是弱限制(评审 1225 建议),不靠黄线文案反推
    const persisted = read(data.automationDir, "script-precheck-acceptance.json");
    expect(persisted).toMatchObject({ passed: true, durationCapSeconds: 11, durationCapSeverity: "yellow", totalSeconds: 12, red: [] });
    expect(persisted.yellow).toEqual(receipt.yellow);
    expect(read(data.automationDir, "script-precheck-inputs.json")).toMatchObject({ durationCapSeconds: 11, durationCapSeverity: "yellow" });
  });
  it("leaves both evidence files in their legacy shape when the caller passes no severity", async () => {
    const data = input();
    await runScriptPrecheckGate(data);
    expect(read(data.automationDir, "script-precheck-acceptance.json")).not.toHaveProperty("durationCapSeverity");
    expect(read(data.automationDir, "script-precheck-inputs.json")).not.toHaveProperty("durationCapSeverity");
  });
  it("a soft cap does not soften the other RED items", async () => {
    const data = input({ durationCapSeconds: 11, durationCapSeverity: "yellow",
      scriptVoiceLines: [{ scene: "1", kind: "dialogue", speech: "走吧" }] });
    await expect(runScriptPrecheckGate(data)).rejects.toThrow("script-precheck-gate-failed");
    const red = read(data.automationDir, "script-precheck-acceptance.json").red as string[];
    expect(red.some((item) => item.includes("台词勾销缺句"))).toBe(true);
    expect(red.some((item) => item.includes("分镜总时长"))).toBe(false);
  });
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects none duration %s", async (durationUs) => {
    await expect(runScriptPrecheckGate(input({ shots: [{ ...none, durationUs }] }))).rejects.toThrow();
  });
});
