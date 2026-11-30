import { spawnSync } from "node:child_process";

export const MYSTUDIO_APP_NAME = "漫影工作室";

export function sampleFrontmostApplication(reason, { platform = process.platform, run = spawnSync } = {}) {
  const sample = {
    at: new Date().toISOString(),
    reason,
    applicationName: "",
    processId: null,
    bundlePath: "",
  };
  if (platform === "win32") {
    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class SmokeForeground { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint id); }'
[uint32]$foregroundId = 0
[void][SmokeForeground]::GetWindowThreadProcessId([SmokeForeground]::GetForegroundWindow(), [ref]$foregroundId)
$foregroundProcess = Get-Process -Id $foregroundId
@{ applicationName = $foregroundProcess.ProcessName; processId = $foregroundProcess.Id; bundlePath = $foregroundProcess.Path } | ConvertTo-Json -Compress
`;
    const info = run("powershell.exe", ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8", timeout: 10_000 });
    try {
      if (info.status !== 0) throw new Error(info.stderr?.trim() || "Windows foreground query failed");
      const value = JSON.parse(info.stdout);
      if (!value.applicationName || !Number.isInteger(value.processId) || value.processId <= 0) throw new Error("Windows foreground query returned no process");
      return { ...sample, ...value, applicationName: value.applicationName === "manying-studio" ? MYSTUDIO_APP_NAME : value.applicationName };
    } catch (error) {
      return { ...sample, error: error.message };
    }
  }
  if (platform !== "darwin") {
    return { ...sample, error: "frontmost application sampling is macOS-only" };
  }

  const front = run("/usr/bin/lsappinfo", ["front"], {
    encoding: "utf8",
  });
  const asn = front.status === 0 ? front.stdout.trim() : "";
  if (!asn) {
    return {
      ...sample,
      error: front.stderr.trim() || "lsappinfo front returned no application",
    };
  }

  const info = run("/usr/bin/lsappinfo", [
    "info",
    "-only",
    "name",
    "pid",
    "bundlepath",
    asn,
  ], {
    encoding: "utf8",
  });
  const nameMatch = info.stdout.match(/"LSDisplayName"="([^"]*)"/) ?? info.stdout.match(/^"([^"]+)"\s+ASN:/m);
  const processIdMatch = info.stdout.match(/(?:"pid"|pid)\s*=\s*(\d+)/);
  const bundlePathMatch = info.stdout.match(/(?:"LSBundlePath"|bundle path)\s*=\s*"([^"]*)"/);
  if (info.status !== 0 || !nameMatch) {
    return {
      ...sample,
      error: info.stderr.trim() || "lsappinfo did not return LSDisplayName",
    };
  }
  return {
    ...sample,
    applicationName: nameMatch[1],
    processId: processIdMatch ? Number(processIdMatch[1]) : null,
    bundlePath: bundlePathMatch?.[1] ?? "",
  };
}

export function hasMYStudioForegroundViolation(samples) {
  return samples.some(
    (sample) =>
      sample.applicationName === MYSTUDIO_APP_NAME ||
      (typeof sample.error === "string" && sample.error.trim().length > 0),
  );
}
