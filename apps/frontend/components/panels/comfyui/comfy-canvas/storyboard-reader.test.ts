import { createHash, randomBytes, webcrypto } from "node:crypto";
import vm from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { makeStoryboardReader } from "./storyboard-reader";

const register = vi.hoisted(() => vi.fn());
vi.mock("@/lib/comfyui/comfy/comfy-sidecar-bridge", () => ({ comfySidecarRequest: register }));
const engine = "https://engine.example";
const scope = { originProjectId: "p", currentEpisodeId: "e" };

afterEach(() => { vi.unstubAllGlobals(); register.mockReset(); });

function fixture(origin = engine) {
  vi.stubGlobal("crypto", webcrypto);
  const key = randomBytes(32).toString("hex");
  const confirm = vi.fn();
  const guest = { prepareStoryboardReader: () => key, confirmStoryboardReader: confirm };
  const view = {
    executeJavaScript: vi.fn(async (script: string) => {
      expect(script.includes(key)).toBe(false);
      return vm.runInNewContext(script.replace(/import\([^)]+\)/, "guest"), { location: { origin }, guest });
    }),
  };
  const current = vi.fn<() => typeof scope | null>(() => scope);
  const renew = makeStoryboardReader(view, engine, current);
  return { key, current, confirm, renew, view };
}

it("pairs only the current workflow view, sends a digest, and coalesces concurrent renewals", async () => {
  register.mockResolvedValue({ accepted: true });
  const { key, renew, confirm } = fixture();
  await Promise.all([renew(), renew()]);
  expect(register).toHaveBeenCalledTimes(1);
  expect(register).toHaveBeenCalledWith("POST", "/comfy/bridge/storyboards/reader", {
    body: { ...scope, origin: engine, digest: createHash("sha256").update(key).digest("hex") },
    timeoutMs: 3000,
  });
  expect(confirm).toHaveBeenCalledTimes(1);
});

it("navigation and detached or changed views cannot enrol a reader", async () => {
  const foreign = fixture("https://other.example");
  await foreign.renew();
  const changed = fixture();
  changed.current.mockReturnValueOnce(scope).mockReturnValue({ ...scope, currentEpisodeId: "other" });
  await changed.renew();
  const detached = fixture();
  detached.current.mockReturnValue(null);
  await detached.renew();
  expect(detached.view.executeJavaScript).not.toHaveBeenCalled();
  expect(register).not.toHaveBeenCalled();
});

it("does not confirm a failed request or an obsolete response, then recovers on the next refresh", async () => {
  const { renew, current, confirm } = fixture();
  register.mockRejectedValueOnce(new Error("offline")).mockImplementationOnce(async () => {
    current.mockReturnValue(null);
    return { accepted: true };
  }).mockResolvedValue({ accepted: true });
  await renew();
  await renew();
  expect(confirm).not.toHaveBeenCalled();
  current.mockReturnValue(scope);
  await renew();
  expect(confirm).toHaveBeenCalledTimes(1);
});
