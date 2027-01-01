// @vitest-environment node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const EXPECTED_CHANNELS = `
api-image-request
api-model-test
api-text-completion
api-text-completion-stream
app-devtools-open
app-open-path
app-show-in-folder
app-updater-check
app-updater-get-current-version
app-updater-open-link
artifact-deletion-recovery-query
artifact-execute-deletion
artifact-get-project-artifacts
artifact-inventory-scan
artifact-plan-deletion
artifact-update-metadata
assets:add
assets:add-image
assets:batch-match
assets:delete
assets:get
assets:get-by-name
assets:import-from-toonflow
assets:list
assets:list-family
assets:read-image-data-url
assets:read-image-prompt-text
assets:read-url-data-url
assets:remove-image
assets:rename-image
assets:replace-image
assets:resolve-file-url
assets:select-audio-file
assets:select-image-file
assets:select-image-files
assets:update
audio-gen-runtime-download-model
audio-gen-runtime-generate
audio-gen-runtime-scan-model
audio-gen-runtime-setup
audio-gen-runtime-status
chapter-qc-get-report
chapter-qc-run
chapter-qc-submit-calibration-case
chapter-qc-submit-human-review
chapter-qc-submit-semantic
chapter-qc-submit-vision-preflight
comfy-cloud-relay-response
comfy-workbench:bridge-action
diagnostics-log-clear
diagnostics-log-export-bundle
diagnostics-log-get-info
diagnostics-log-open-folder
diagnostics-log-query
diagnostics-log-write
file-storage-exists
file-storage-get
file-storage-list
file-storage-list-dirs
file-storage-remove
file-storage-remove-dir
file-storage-rename
file-storage-set
get-absolute-path
get-image-path
h3-power-save-start
h3-power-save-stop
hy-registry-deps-check
hy-registry-deps-download
image-gen-runtime-download-model
image-gen-runtime-local-token
image-gen-runtime-prepare
image-gen-runtime-probe
image-gen-runtime-rollback
image-gen-runtime-scan-model
image-gen-runtime-set-active-model
image-gen-runtime-setup
image-gen-runtime-status
image-gen-runtime-stop
image-host-upload
image-probe-size
mcp-server-disconnect
mcp-server-test
move-image
open-media-category
project-file-delete
project-file-get-absolute-path
project-file-list
project-file-move
project-file-read-base64
project-file-read-text
project-file-remove-text
project-file-save-image
project-file-write-binary
project-file-write-text
project-folder-copy-novel
project-folder-import
project-folder-move
project-folder-move-cancel
project-folder-prepare
project-folder-remove
project-folder-rename
project-folder-status
purge:confirm
purge:relaunch
purge:stage
read-image-base64
remotion-chapter-audio-import
remotion-chapter-audio-probe
remotion-chapter-manifest-read
remotion-chapter-manifest-write
remotion-preview-create
remotion-preview-release
remotion-queue-enqueue-chapter-scenes
remotion-runtime-download
remotion-runtime-status
remotion-shot-audio-write-generated
remotion-studio-ensure-session
render-hw-get
render-hw-set
save-file-dialog
save-image
secure-storage-decrypt
secure-storage-encrypt
secure-storage-is-available
seedvr2-restore-probe
self-media:cancel-task
self-media:configure-provider
self-media:create-task
self-media:daily-publish-stats
self-media:list-accounts
self-media:list-providers
self-media:list-tasks
self-media:poll-task
self-media:set-account-proxy
self-media:start-login
sfx-gen-runtime-download-model
sfx-gen-runtime-generate
sfx-gen-runtime-scan-model
sfx-gen-runtime-setup
sfx-gen-runtime-status
shot-keyframe-extract
shot-video-probe
source-memory-build
source-memory-commit-build
source-memory-rebuild-index
source-memory-search
source-memory-stage-records
source-memory-status
storage-clear-cache
storage-export-data
storage-export-media-data
storage-export-project-data
storage-get-cache-size
storage-get-paths
storage-import-data
storage-import-media-data
storage-import-project-data
storage-link-data
storage-link-media-data
storage-link-project-data
storage-move-data
storage-move-media-data
storage-move-project-data
storage-select-directory
storage-update-config
storage-validate-data-dir
storage-validate-project-dir
studio-list-assets
studio-probe-media-evidence
studio-save-material
studio-skill-create-text
studio-skill-delete-text
studio-skill-list
studio-skill-read-text
studio-skill-restore-text
studio-skill-write-text
studio-visual-manual-create
studio-visual-manual-duplicate
studio-visual-manual-list
studio-visual-manual-read
studio-visual-manual-write
studio-visual-manual-write-images
studio-workflow-quit-handshake-settled
studio-workflow-read-window
studio-workflow-save-status
studio-workflow-save-window
subtitleFonts:delete
subtitleFonts:import
subtitleFonts:list
subtitleFonts:read
tts-reference-audio-resolve
tts-runtime-delete
tts-runtime-get-config
tts-runtime-migrate-storage
tts-runtime-read-requirements
tts-runtime-request
tts-runtime-request-bytes
tts-runtime-request-formdata
tts-runtime-scan-model-inventory
tts-runtime-set-config
tts-runtime-set-model-cache-dir
tts-runtime-setup
tts-runtime-start
tts-runtime-status
tts-runtime-stop
video-pipeline-export-log-bundle
video-qc-runtime-delete-model
video-qc-runtime-download-model
video-qc-runtime-download-progress
video-qc-runtime-get-config
video-qc-runtime-probe
video-qc-runtime-refresh
video-qc-runtime-rollback
video-qc-runtime-scan-model
video-qc-runtime-set-model-cache-dir
video-qc-runtime-setup
video-qc-runtime-status
vlm-review-model-delete
vlm-review-model-download
vlm-review-model-progress
vlm-review-run
vlm-review-runtime-probe
vlm-review-runtime-setup
`.trim().split("\n");

const NAMED_IPC_CHANNELS = {
  "C1_PURGE_IPC_CHANNELS.confirm": "purge:confirm",
  "C1_PURGE_IPC_CHANNELS.relaunch": "purge:relaunch",
  "C1_PURGE_IPC_CHANNELS.stage": "purge:stage",
  COMFY_CLOUD_RELAY_RESPONSE_CHANNEL: "comfy-cloud-relay-response",
  // 退出前保存握手的回报通道(类型文件里的常量;preload 与主进程都用它)
  QUIT_SAVE_HANDSHAKE_SETTLED_IPC: "studio-workflow-quit-handshake-settled",
  IMAGE_GEN_PREPARE_CHANNEL: "image-gen-runtime-prepare",
  IMAGE_GEN_PROBE_CHANNEL: "image-gen-runtime-probe",
  IMAGE_GEN_ROLLBACK_CHANNEL: "image-gen-runtime-rollback",
  REMOTION_CHAPTER_AUDIO_IMPORT_CHANNEL: "remotion-chapter-audio-import",
  REMOTION_CHAPTER_AUDIO_PROBE_CHANNEL: "remotion-chapter-audio-probe",
  REMOTION_CHAPTER_MANIFEST_READ_CHANNEL: "remotion-chapter-manifest-read",
  REMOTION_CHAPTER_MANIFEST_WRITE_CHANNEL: "remotion-chapter-manifest-write",
  REMOTION_QUEUE_ENQUEUE_CHAPTER_SCENES_CHANNEL: "remotion-queue-enqueue-chapter-scenes",
  REMOTION_PREVIEW_CREATE_CHANNEL: "remotion-preview-create",
  REMOTION_PREVIEW_RELEASE_CHANNEL: "remotion-preview-release",
  REMOTION_RUNTIME_DOWNLOAD_CHANNEL: "remotion-runtime-download",
  REMOTION_RUNTIME_STATUS_CHANNEL: "remotion-runtime-status",
  REMOTION_STUDIO_ENSURE_SESSION_CHANNEL: "remotion-studio-ensure-session",
  REMOTION_SHOT_AUDIO_WRITE_GENERATED_CHANNEL: "remotion-shot-audio-write-generated",
  "SELF_MEDIA_IPC.cancelTask": "self-media:cancel-task",
  "SELF_MEDIA_IPC.configureProvider": "self-media:configure-provider",
  "SELF_MEDIA_IPC.createTask": "self-media:create-task",
  "SELF_MEDIA_IPC.dailyPublishStats": "self-media:daily-publish-stats",
  "SELF_MEDIA_IPC.listAccounts": "self-media:list-accounts",
  "SELF_MEDIA_IPC.listTasks": "self-media:list-tasks",
  "SELF_MEDIA_IPC.listProviders": "self-media:list-providers",
  "SELF_MEDIA_IPC.pollTask": "self-media:poll-task",
  "SELF_MEDIA_IPC.setAccountProxy": "self-media:set-account-proxy",
  "SELF_MEDIA_IPC.startLogin": "self-media:start-login",
  "SECURE_STORAGE_IPC_CHANNELS.decrypt": "secure-storage-decrypt",
  "SECURE_STORAGE_IPC_CHANNELS.encrypt": "secure-storage-encrypt",
  "SECURE_STORAGE_IPC_CHANNELS.isAvailable": "secure-storage-is-available",
  SHOT_KEYFRAME_EXTRACT_CHANNEL: "shot-keyframe-extract",
  SHOT_VIDEO_PROBE_CHANNEL: "shot-video-probe",
  // 第四期 P3:后期制作工作台桥动作(宿主件 main-workbench-chapter.ts 注册;
  // 页面经 preload.comfyWorkbench 单通道 invoke)
  WORKBENCH_BRIDGE_ACTION_CHANNEL: "comfy-workbench:bridge-action",
} as const;

function listTypeScriptFiles(root: string): string[] {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(root, entry.name);
    // The AiToEarn snapshot is an isolated source lane. Its upstream modules
    // may contain their own ipcMain handlers, but they are not registered by
    // MYStudio and must not expand the app-owned IPC contract.
    if (entry.isDirectory() && path.resolve(fullPath) === AITOEARN_VENDOR_ROOT) return [];
    if (entry.isDirectory()) return listTypeScriptFiles(fullPath);
    return entry.name.endsWith(".ts") && !entry.name.includes(".test.") ? [fullPath] : [];
  });
}

function listIpcCallChannels(
  source: string,
  call: "ipcMain.handle" | "ipcRenderer.invoke",
): string[] {
  const escapedCall = call.replace(".", "\\.");
  const literalPattern = new RegExp(`${escapedCall}\\(['\"]([^'\"]+)['\"]`, "g");
  const literalChannels = [...source.matchAll(literalPattern)].map((match) => match[1]);
  const namedChannels = Object.entries(NAMED_IPC_CHANNELS)
    .filter(([name]) => source.includes(`${call}(${name}`))
    .map(([, channel]) => channel);
  return [...literalChannels, ...namedChannels];
}

const electronRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AITOEARN_VENDOR_ROOT = path.resolve(electronRoot, "aitoearn", "vendor");

describe("Electron IPC contract", () => {
  it("registers workflow window reads with the authoritative locations and main window", () => {
    const mainSource = fs.readFileSync(path.join(electronRoot, "main", "main.ts"), "utf8");
    expect(mainSource).toContain("import {registerStudioWorkflowWindowIpcHandlers} from '../ipc/files/studio-workflow-window-ipc'");
    expect(mainSource).toMatch(/registerStudioWorkflowWindowIpcHandlers\(\{\s*allLocations: projectLocationStore\.all,\s*getWindow: getWin,\s*saveService: studioWorkflowMainSaveService,\s*\}\)/);
    expect(mainSource).toContain('import {studioWorkflowProjectGate} from "./main-ipc-bootstrap"');
    expect(mainSource).toMatch(/createStudioWorkflowMainSaveService\(\{\s*gate: studioWorkflowProjectGate,\s*allLocations: projectLocationStore\.all,/);
    const bootstrap = fs.readFileSync(path.join(electronRoot, "main", "main-ipc-bootstrap.ts"), "utf8");
    expect(bootstrap).toContain("export const studioWorkflowProjectGate = createStudioWorkflowProjectGate(projectLocationStore.all)");
    expect(bootstrap).toMatch(/registerProjectFileIpcHandlers\(\{[^}]*studioWorkflowProjectGate,\s*getWindow: getWin,/);
    expect(mainSource).toMatch(/registerStorageMediaIpcHandlers\(\{[^}]*studioWorkflowProjectGate,\s*getWindow: getWin,/);
    expect(mainSource).not.toContain("createStudioWorkflowProjectGate(");
  });

  it("registers the established channel list exactly once", () => {
    const channels = listTypeScriptFiles(electronRoot).flatMap((filePath) => {
      const source = fs.readFileSync(filePath, "utf8");
      return listIpcCallChannels(source, "ipcMain.handle");
    });

    expect(channels).toHaveLength(new Set(channels).size);
    expect([...channels].sort()).toEqual(EXPECTED_CHANNELS);
  });

  it("keeps every preload invoke mapped to a registered channel", () => {
    const handlerChannels = listTypeScriptFiles(electronRoot).flatMap((filePath) => {
      const source = fs.readFileSync(filePath, "utf8");
      return listIpcCallChannels(source, "ipcMain.handle");
    });
    const preloadSource = fs.readFileSync(path.join(electronRoot, "preload", "preload.ts"), "utf8")
      + fs.readFileSync(path.join(electronRoot, "preload", "preload-runtime.ts"), "utf8");
    const invokeChannels = listIpcCallChannels(preloadSource, "ipcRenderer.invoke");
    {
      const a=[...new Set(EXPECTED_CHANNELS)];
      const b=[...new Set(handlerChannels)];
      expect(a.filter(c=>!b.includes(c))).toEqual([]);
      expect(b.filter(c=>!a.includes(c))).toEqual([]);
    }
    const handlerOnlyChannels = [...new Set(handlerChannels)]
      .filter((channel) => !new Set(invokeChannels).has(channel))
      .sort();

    expect(invokeChannels).toHaveLength(new Set(invokeChannels).size);
    expect(invokeChannels.every((channel) => EXPECTED_CHANNELS.includes(channel))).toBe(true);
    expect(handlerOnlyChannels).toEqual([
      "seedvr2-restore-probe",
      "storage-export-media-data",
      "storage-export-project-data",
      "storage-import-media-data",
      "storage-import-project-data",
      "storage-link-media-data",
      "storage-link-project-data",
      "storage-move-media-data",
      "storage-move-project-data",
      "storage-validate-project-dir",
  "studio-list-assets",
    ]);
  });
});
