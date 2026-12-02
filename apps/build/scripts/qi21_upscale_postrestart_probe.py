"""Smoke the installed template after restoring the authenticated engine."""
import asyncio
import json
from pathlib import Path

import aiohttp

from qi21_upscale_windows_acceptance import run_case


async def main():
    root = Path('E:/IP/manying-studio/resources/backend/comfyui/workflows')
    path = next(root.rglob('qwen21-道劫-t2i-api.json'))
    graph = json.loads(path.read_text(encoding='utf-8'))['graph']
    graph['6:4010']['inputs']['base'] = '道具'
    graph['400']['inputs']['value'] = '一把古朴的青铜钥匙，单件居中，完整轮廓，简洁背景'
    graph['7:7014']['inputs']['value'] = 11280201
    for key in ('8', '504'):
        graph[key]['inputs']['filename_prefix'] = 'acceptance-upscale-1128/postrestart-prop-auto-' + key
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60)) as session:
        await run_case(session, 'postrestart-prop-auto', graph, False)


if __name__ == '__main__':
    asyncio.run(main())
