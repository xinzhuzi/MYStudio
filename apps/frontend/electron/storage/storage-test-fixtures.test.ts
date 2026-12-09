import { existsSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStorageTestFixtures } from "@/__tests__/fixtures/storage-test-fixtures";

let outerDir: string | undefined;

afterAll(() => {
  expect(outerDir && existsSync(dirname(outerDir))).toBe(false);
});

describe("storage test fixtures", () => {
  const outer = createStorageTestFixtures();
  let innerDir: string | undefined;

  beforeAll(() => {
    outerDir = outer.makeDir("outer-");
    writeFileSync(join(outerDir, "keeper.txt"), "keep");
  });

  describe("cleanup boundary", () => {
    describe("nested fixture scope", () => {
      const inner = createStorageTestFixtures();

      it("allocates unique directories beneath one private root in apps/output", () => {
        innerDir = inner.makeDir("inner-");
        writeFileSync(join(innerDir, "fixture.json"), "{}");
        const output = fileURLToPath(new URL("../../../output/", import.meta.url));
        const root = dirname(realpathSync(innerDir));
        expect(dirname(root)).toBe(realpathSync(output));
        expect(basename(root)).toMatch(/^storage-test-fixtures-/);
        const anotherDir = inner.makeDir("inner-");
        expect(dirname(anotherDir)).toBe(root);
        expect(anotherDir).not.toBe(innerDir);
        if (!outerDir) throw new Error("Missing outer fixture");
        expect(dirname(outerDir)).not.toBe(root);
        symlinkSync(outerDir, join(innerDir, "outside"), "junction");
        expect(readFileSync(join(innerDir, "outside/keeper.txt"), "utf8")).toBe("keep");
      });
    });

    afterAll(() => {
      expect(innerDir && existsSync(dirname(innerDir))).toBe(false);
      if (!outerDir) throw new Error("Missing outer fixture");
      expect(readFileSync(join(outerDir, "keeper.txt"), "utf8")).toBe("keep");
    });
  });

  it("rejects prefixes outside a single directory component", () => {
    for (const prefix of ["", ".", "..", "../sibling", "a/b", "a\\b", "C:drive", "nul\0name"]) {
      expect(() => outer.makeDir(prefix)).toThrow("must be a single path component");
    }
  });
});
