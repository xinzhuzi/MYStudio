const { test } = await import(process.env.VITEST ? "vitest" : "node:test");
import assert from "node:assert/strict";
import { sampleFrontmostApplication, hasMYStudioForegroundViolation } from "./smoke-focus.mjs";

function macSample(info) {
  let call = 0;
  return sampleFrontmostApplication("test", { platform: "darwin", run: () => ({ status: 0, stderr: "", stdout: call++ === 0 ? "ASN:0x0-0x15015" : info }) });
}

test("legacy macOS output remains supported", () => {
  const value = macSample('"LSDisplayName"="Editor"\n"pid"=42\n"LSBundlePath"="/Applications/Editor.app"');
  assert.equal(value.applicationName, "Editor");
  assert.equal(value.processId, 42);
  assert.equal(value.bundlePath, "/Applications/Editor.app");
  assert.equal(hasMYStudioForegroundViolation([value]), false);
});
test("current macOS lsappinfo output is parsed", () => {
  const value = macSample('"ZCode" ASN:0x0-0x15015: (in front)\n    bundle path="/Applications/ZCode.app"\n    pid = 745 !cgsConnection');
  assert.equal(value.applicationName, "ZCode");
  assert.equal(value.processId, 745);
  assert.equal(value.bundlePath, "/Applications/ZCode.app");
  assert.equal(hasMYStudioForegroundViolation([value]), false);
});
test("actual foreground MYStudio still blocks", () => {
  assert.equal(hasMYStudioForegroundViolation([macSample('"漫影工作室" ASN:0x0-0x1:\n pid = 99')]), true);
});
test("missing name and failed commands remain fail-closed", () => {
  assert.equal(hasMYStudioForegroundViolation([macSample('pid = 42')]), true);
  const value = sampleFrontmostApplication("test", { platform: "win32", run: () => ({status: 1, stdout: "", stderr: "denied"}) });
  assert.equal(hasMYStudioForegroundViolation([value]), true);
});
test("Windows native foreground process is used", () => {
  const value = sampleFrontmostApplication("test", { platform: "win32", run: () => ({status: 0, stderr: "", stdout: JSON.stringify({applicationName:"Code",processId:123,bundlePath:"C:/Code.exe"})}) });
  assert.equal(value.applicationName, "Code");
  assert.equal(value.processId, 123);
  assert.equal(hasMYStudioForegroundViolation([value]), false);
});
test("Windows MYStudio foreground still blocks", () => {
  const value = sampleFrontmostApplication("test", { platform: "win32", run: () => ({status: 0, stderr: "", stdout: JSON.stringify({applicationName:"manying-studio",processId:123,bundlePath:"E:/IP/manying-studio/manying-studio.exe"})}) });
  assert.equal(hasMYStudioForegroundViolation([value]), true);
});
