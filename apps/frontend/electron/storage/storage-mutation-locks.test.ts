// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { withFileStorageMutationLock, withFileStorageMutationLocks } from "./storage-mutation-locks";

describe("shared mutation tails", () => {
  it("shares the same file tail across reloaded module copies", async () => {
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const first = withFileStorageMutationLock("/module-copy-lock", async () => {
      started();
      await new Promise<void>((resolve) => { release = resolve; });
    });
    await entered;
    vi.resetModules();
    const copy = await import("./storage-mutation-locks");
    const action = vi.fn();
    const second = copy.withFileStorageMutationLock("/module-copy-lock", action);
    await Promise.resolve();
    expect(action).not.toHaveBeenCalled();
    release();
    await Promise.all([first, second]);
    expect(action).toHaveBeenCalledOnce();
  });

  it("deduplicates and sorts content locks and releases on rejection", async () => {
    await expect(withFileStorageMutationLocks(["/b", "/a", "/b"], () => { throw new Error("fail"); })).rejects.toThrow("fail");
    await expect(withFileStorageMutationLocks(["/a", "/b"], () => "released")).resolves.toBe("released");
  });
});
