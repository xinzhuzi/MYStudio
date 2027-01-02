// @vitest-environment node
import { expect, it, vi } from "vitest";

/**
 * 整个 fs 被替身换掉、里面没有 realpathSync 的测试(IPC 那几件就是这样)也要装载得了这一层(1231 实测:
 * 取 `fs.realpathSync.native` 取在模块装载那一刻时,这三件在装载处就抛「reading 'native'」)。
 * 这里解析不出别名指向哪里:报错照旧,只写被拒的那条路径。
 */
const standIn = vi.hoisted(() => ({ lstatSync: vi.fn(), readdirSync: vi.fn() }));
vi.mock("node:fs", () => ({ default: standIn }));

import { probeStudioWorkflowReadPath } from "./studio-workflow-path-probe";

const stat = (directory: boolean) => ({ isDirectory: () => directory, isSymbolicLink: () => !directory });

it("loads with an fs that has no realpathSync at all, and still rejects the alias by the path it was given", () => {
  standIn.lstatSync.mockImplementation((target: string) => (target === "/" ? stat(true) : stat(false)));
  standIn.readdirSync.mockReturnValue(["tmp"]);
  expect(() => probeStudioWorkflowReadPath("/tmp/x.json")).toThrow("Read requires canonical path segments, without alias: /tmp");
  expect(standIn.lstatSync).toHaveBeenCalledTimes(2);
});
