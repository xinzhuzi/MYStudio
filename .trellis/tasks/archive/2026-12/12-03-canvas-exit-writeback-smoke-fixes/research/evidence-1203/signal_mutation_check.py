#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""1203 评审补验:真身运行信号用例(ComfyCanvasStudio.running-signal.test.tsx)的「见红」检查。
不碰共享件本体:把 ComfyCanvasStudio.tsx 拷成同目录临时件(相对导入改成绝对路径)、
抽掉上报信号那一行,再拿信号用例的临时拷贝去跑——三条用例应全红;原件零改动。
临时件结束时经路径断言删除。用法: python3 -I -B signal_mutation_check.py
"""
import os
import subprocess
import sys

REPO = "/Users/zhengbingjin/Project/Github/MYStudio"
CANVAS = os.path.join(REPO, "apps/frontend/components/panels/comfyui/comfy-canvas")
APPS = os.path.join(REPO, "apps")
ORIG_COMPONENT = os.path.join(CANVAS, "ComfyCanvasStudio.tsx")
ORIG_TEST = os.path.join(CANVAS, "ComfyCanvasStudio.running-signal.test.tsx")
MUT_COMPONENT = os.path.join(CANVAS, "__mc1203.ComfyCanvasStudio.tsx")
MUT_TEST = os.path.join(CANVAS, "__mc1203.running-signal.test.tsx")
SIGNAL_LINE = "    onCanvasRunningChangeRef.current?.(running);\n"


def remove_temp(path):
    real = os.path.realpath(path)
    assert os.path.dirname(real) == os.path.realpath(CANVAS), real
    assert os.path.basename(real).startswith("__mc1203."), real
    if os.path.exists(real):
        os.unlink(real)


def main():
    for path in (MUT_COMPONENT, MUT_TEST):
        assert not os.path.exists(path), "上次残留未清: %s" % path
    try:
        with open(ORIG_COMPONENT, encoding="utf-8") as fh:
            component = fh.read()
        assert component.count(SIGNAL_LINE) == 1, "信号上报行应恰有一处"
        mutated = component.replace(SIGNAL_LINE, "").replace('from "./', 'from "%s/' % CANVAS)
        assert mutated.count('from "%s/' % CANVAS) >= 8
        with open(MUT_COMPONENT, "w", encoding="utf-8") as fh:
            fh.write(mutated)
        with open(ORIG_TEST, encoding="utf-8") as fh:
            test = fh.read()
        needle = 'from "./ComfyCanvasStudio";'
        assert test.count(needle) == 1
        with open(MUT_TEST, "w", encoding="utf-8") as fh:
            fh.write(test.replace(needle, 'from "./__mc1203.ComfyCanvasStudio";'))
        proc = subprocess.run(
            ["npx", "vitest", "run", "--config", "frontend/config/vite.config.ts",
             "frontend/components/panels/comfyui/comfy-canvas/__mc1203.running-signal.test.tsx"],
            cwd=APPS, capture_output=True, text=True, timeout=300,
        )
        out = proc.stdout + proc.stderr
        for line in out.splitlines():
            if line.strip().startswith(("✓", "×")) or "Tests " in line or "Test Files " in line:
                print(line.strip())
        print("vitest rc=%d" % proc.returncode)
        sys.exit(0 if proc.returncode != 0 else 1)
    finally:
        remove_temp(MUT_COMPONENT)
        remove_temp(MUT_TEST)
        print("临时件已清:", [p for p in (MUT_COMPONENT, MUT_TEST) if os.path.exists(p)])


if __name__ == "__main__":
    main()
