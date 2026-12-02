"""Exercise the installed Windows sidecar and capture actual ComfyUI nodes."""
import asyncio
import base64
import json
import os
from pathlib import Path
import time

import aiohttp

import qi21_upscale_windows_acceptance as acceptance


async def run_case(session, mode, token):
    engine = 'http://127.0.0.1:17000'
    queue = await (await session.get(engine + '/queue')).json()
    assert not queue['queue_running'] and not queue['queue_pending'], 'engine busy'
    name = 'installed-api-' + ('default' if mode is None else {'开启': 'on', '关闭': 'off'}[mode])
    body = {'model': 'qwen-image-2-1', 'prompt': '一把古朴的青铜钥匙，单件居中，完整轮廓，简洁背景',
            'base_type': '道具', 'asset_kind': 'tool', 'aspect_ratio': '1:1', 'resolution': '1024'}
    if mode is not None:
        body['upscale_mode'] = mode
    before = time.monotonic()
    async def submit():
        async with session.post('http://127.0.0.1:17595/v1/images/generations', json=body,
                                headers={'Authorization': 'Bearer ' + token}) as response:
            data = await response.json()
            return response.status, data
    task = asyncio.create_task(submit())
    entry = None
    for _ in range(600):
        if task.done():
            status, response = await task
            raise RuntimeError(('API finished before queue observation', status, str(response)[:600]))
        q = await (await session.get(engine + '/queue')).json()
        entries = q['queue_running'] + q['queue_pending']
        if entries:
            assert len(entries) == 1, 'unexpected concurrent generation'
            entry = entries[0]
            break
        await asyncio.sleep(0.1)
    if entry is None:
        task.cancel()
        raise RuntimeError('no ComfyUI submission observed')
    pid, graph, extra = entry[1], entry[2], entry[3]
    assert graph['504']['inputs']['mode'] == (mode or '自动'), graph['504']['inputs']
    assert graph['504']['inputs']['asset_kind'] == 'tool'
    events = []
    async with session.ws_connect(engine + '/ws', params={'clientId': extra['client_id']}) as ws:
        while not task.done():
            try:
                msg = await asyncio.wait_for(ws.receive(), 1)
                if msg.type == aiohttp.WSMsgType.TEXT:
                    event = json.loads(msg.data)
                    if event.get('data', {}).get('prompt_id') == pid:
                        events.append(event)
            except asyncio.TimeoutError:
                pass
        status, response = await task
    assert status == 200, (status, response)
    image = base64.b64decode(response['data'][0]['b64_json'])
    history = (await (await session.get(engine + '/history/' + pid)).json())[pid]
    root = acceptance.ROOT
    (root / (name + '-events.json')).write_text(json.dumps(events), encoding='utf-8')
    (root / (name + '-history.json')).write_text(json.dumps(history), encoding='utf-8')
    receipt = await acceptance.inspect_result(session, name, graph, mode == '开启', False, history, events, pid)
    receipt.update(api_status=status, api_wall_seconds=round(time.monotonic()-before, 3),
                   request=body, returned_width=int.from_bytes(image[16:20], 'big'),
                   returned_height=int.from_bytes(image[20:24], 'big'))
    (root / (name + '-receipt.json')).write_text(json.dumps(receipt, ensure_ascii=False, indent=2), encoding='utf-8')
    return receipt


async def main():
    config = Path(os.environ['APPDATA']) / '漫影工作室/python/profiles/image-gen/config.json'
    token = json.loads(config.read_text(encoding='utf-8'))['controlToken']
    acceptance.ROOT = Path(__file__).resolve().parent
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=900)) as session:
        result = []
        for mode in [None, '关闭', '开启']:
            result.append(await run_case(session, mode, token))
        (acceptance.ROOT/'installed-api-acceptance.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    asyncio.run(main())
