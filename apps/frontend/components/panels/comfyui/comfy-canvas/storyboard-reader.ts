import { comfySidecarRequest } from "@/lib/comfyui/comfy/comfy-sidecar-bridge";
import type { WebviewElement } from "./comfy-canvas-open-workflow";

type Scope = { originProjectId: string; currentEpisodeId: string };

/** The app registers the document's digest. Neither app credentials nor project data enter the script. */
export function makeStoryboardReader(
  view: Pick<WebviewElement, "executeJavaScript">,
  engineBase: string,
  current: () => Scope | null,
) {
  const origin = new URL(engineBase).origin;
  const invoke = (method: "prepareStoryboardReader" | "confirmStoryboardReader") =>
    view.executeJavaScript?.(`(async () => {
      if (location.origin !== ${JSON.stringify(origin)}) return null;
      const bridge = await import("/extensions/my-nodes/bridge-action.js");
      return bridge.${method}();
    })()`);
  let pending = false;
  return async () => {
    if (pending) return;
    const scope = current();
    if (!scope) return;
    const active = () => {
      const now = current();
      return now?.originProjectId === scope.originProjectId && now.currentEpisodeId === scope.currentEpisodeId;
    };
    pending = true;
    try {
      const key = await invoke("prepareStoryboardReader");
      if (typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key)) return;
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
      const digest = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (!active()) return;
      const reply = await comfySidecarRequest<{ accepted: boolean }>("POST", "/comfy/bridge/storyboards/reader", {
        body: { ...scope, origin, digest }, timeoutMs: 3000,
      });
      if (reply.accepted === true && active()) await invoke("confirmStoryboardReader");
    } catch {
      // Older extensions and sidecars keep using their existing credentials. Next push retries.
    } finally {
      pending = false;
    }
  };
}
