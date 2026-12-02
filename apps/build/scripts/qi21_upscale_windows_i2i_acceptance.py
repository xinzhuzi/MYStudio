"""Verify real i2i prop gating with an uploaded generated reference."""
import asyncio
import copy
import json

import aiohttp

from qi21_upscale_windows_acceptance import ROOT, URL, run_case


async def main():
    template = json.loads((ROOT / 'i2i-acceptance-graph.json').read_text(encoding='utf-8'))
    receipt = json.loads((ROOT / 'prop-auto-receipt.json').read_text(encoding='utf-8'))
    reference = receipt['images'][0]
    results = []
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=60)) as session:
        response = await session.get(URL + '/view', params={k: reference[k] for k in ('filename', 'subfolder', 'type')})
        assert response.status == 200
        data = await response.read()
        form = aiohttp.FormData()
        form.add_field('image', data, filename='qi21-upscale-1128-reference.png', content_type='image/png')
        form.add_field('subfolder', 'acceptance-upscale-1128')
        response = await session.post(URL + '/upload/image', data=form)
        upload = await response.json()
        assert response.status == 200, upload
        image_name = '/'.join(filter(None, [upload['subfolder'], upload['name']]))
        for index, (name, mode) in enumerate((('i2i-prop-auto', '自动'), ('i2i-prop-off', '关闭'))):
            graph = copy.deepcopy(template)
            graph['10']['inputs']['image'] = image_name
            graph['6:4010']['inputs']['base'] = '道具'
            graph['7:7014']['inputs']['value'] = 11280101 + index
            graph['504']['inputs'].update(mode=mode, asset_kind='tool')
            for key in ('8', '504'):
                graph[key]['inputs']['filename_prefix'] = 'acceptance-upscale-1128/' + name + '-' + key
            results.append(await run_case(session, name, graph, False))
    (ROOT / 'i2i-acceptance.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    asyncio.run(main())
