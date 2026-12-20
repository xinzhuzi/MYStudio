"""章一故事数据缺件守卫(测试模块导入即生效)。

章一故事数据(未发表小说改编)0924 隐私出库后不入公开仓;build_chapter001_workflow.py 在导入期读
MYSTUDIO_CHAPTER001_STORY_DATA 指向的文件(缺省 ~/.zcode/mystudio-local/chapter001-story-data.json)。
缺件的机器(如 CI runner)上,依赖它的测试模块整份跳过——与 test_apply_chapter001_source_semantics.py
对只留本机的渲染脚本的同款处理。

用法:在触发导入章一模块(或连带导入它的管线模块)之前写一行
    from apps.build.chapter_video.tests import _chapter001_story_data_guard  # noqa: F401
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest

story_data_path = Path(os.environ.get(
    "MYSTUDIO_CHAPTER001_STORY_DATA",
    Path.home() / ".zcode" / "mystudio-local" / "chapter001-story-data.json",
))

if not story_data_path.is_file():
    pytest.skip(f"章一故事数据不在本机(不入公开仓): {story_data_path}", allow_module_level=True)
