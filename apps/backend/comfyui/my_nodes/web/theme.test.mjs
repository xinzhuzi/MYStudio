// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
const source = readFileSync(new URL("./theme.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace(/export\s*\{[^}]+\};/g, "")
  .replace(/\bexport (?=(?:const|let|async|function)\b)/g, "");

async function readFlags(settings) {
  const app = { ui: { settings }, registerExtension() {} };
  const document = { getElementById: () => true, documentElement: { dataset: {} } };
  const context = vm.createContext({ app, window: { app }, document });
  vm.runInContext(source, context, { filename: "theme.js" });
  await context.syncMySettingsFlags();
  const { myAnimationsEnabled, myTooltipsEnabled } = vm.runInContext(
    "({ myAnimationsEnabled, myTooltipsEnabled })", context,
  );
  return { myAnimationsEnabled, myTooltipsEnabled, myNoAnim: document.documentElement.dataset.myNoAnim };
}

test("现装设置:关闭动画和停用提示分别同步到面板", async () => {
  const flags = await readFlags({
    values: { "Comfy.Appearance.DisableAnimations": true, "Comfy.EnableTooltips": false },
    getSettingValue(key) { return this.values[key]; },
  });
  assert.deepEqual(flags, { myAnimationsEnabled: false, myTooltipsEnabled: false, myNoAnim: "1" });
});

test("新旧接口同时存在时以同步设置为准,保留显式 false", async () => {
  const flags = await readFlags({
    getSettingValue: () => false,
    getSettingValueAsync: async () => true,
  });
  assert.deepEqual(flags, { myAnimationsEnabled: true, myTooltipsEnabled: false, myNoAnim: "" });
});

test("旧异步接口仍可关闭动画,没有设置接口时保底全开", async () => {
  const flags = await readFlags({ getSettingValueAsync: async () => true });
  assert.deepEqual(flags, { myAnimationsEnabled: false, myTooltipsEnabled: true, myNoAnim: "1" });
  assert.deepEqual(await readFlags(undefined), { myAnimationsEnabled: true, myTooltipsEnabled: true, myNoAnim: "" });
});
