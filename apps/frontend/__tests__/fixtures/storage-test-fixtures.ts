import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";

const output = fileURLToPath(new URL("../../../output/", import.meta.url));

export function createStorageTestFixtures(): { makeDir(prefix: string): string } {
  let root: string | undefined;
  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  return {
    makeDir(prefix) {
      if (!prefix || prefix === "." || prefix === ".." || /[\\/:]/.test(prefix) || prefix.includes("\0")) {
        throw new Error("Storage test fixture prefix must be a single path component");
      }
      if (!root) {
        mkdirSync(output, { recursive: true });
        root = mkdtempSync(join(realpathSync(output), "storage-test-fixtures-"));
      }
      return mkdtempSync(join(root, prefix));
    },
  };
}
