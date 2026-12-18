"""Contracts for the isolated RGB FLUX.3 Daojie pipeline."""
import copy
import hashlib
import importlib.util
import json
import re
from pathlib import Path

import pytest

ROOT=Path(__file__).resolve().parents[4]
SPEC=importlib.util.spec_from_file_location('flux_workflow',ROOT/'apps/build/scripts/flux3_daojie_workflow.py')
w=importlib.util.module_from_spec(SPEC)
try:
    SPEC.loader.exec_module(w)
except FileNotFoundError as error:
    # 被测脚本在导入期读取任务证据件;证据只留本机 .trellis/tasks(任务档不入库,1203
    # 用户裁定),干净克隆里整件跳过。缺的不是任务档(脚本自身路径写错等)照常抛出。
    if '.trellis/tasks' not in str(error.filename or ''):
        raise
    pytest.skip(f'flux3 工作流证据件不在本机: {error}', allow_module_level=True)


# Original byte anchors remain distinct from the exact 1127 note-only variants.
# 1217 随迁重钉(12-17-workflow-slot-consistency-audit,用户令「继续做完」):flux3-文生图.json 只把四个控件的
# 具名槽写成与列表槽同值(#12 clip_name / #9 filename_prefix / #20 #21 说明文字;列表槽=画布按位置恢复
# 一直在跑的值,执行图不变),P2 横幅反转仍成立。原锚 before=e052bf9026d69f6fc75d394bb6f7139f7c8f81ea2a7c6fecea15e6e14e979283
# p2=f24477cd43215a946770a53db35275926342ac128654e6c23197fb9582c81de0;归档位 artifacts/source-hashes.json
# 的同件条目同笔随迁(1021/1030 回执随迁先例)。
# 1218 随迁重钉(任务 12-18-qi21-lora-prompt-refresh,用户令「用新的…按照你的建议去做完」+「继续做完」):
# flux3-道劫-t2i.json 节点 400 主体句同步例句文档 §1 新句(观感锚「眉目秀美…下颌线条清秀，身形纤秀」);
# 原锚 before=3f1e1350… p2=ce594c5e…;P2 横幅反转仍成立(横幅 sha 不变)。
FLUX_P2_SHA256 = {
    'flux3-文生图.json': (
        '06a8ca3fcf02de12157823c0d4d15226caa85d75bc26c47980c208035e2e2158',
        '2cef4f8c058b20cca103ff1d566b780ae4fa9f9495b271b14fe25d3c2f12bf48',
    ),
    'flux3-道劫-t2i.json': (
        'a7432b913e647dec293f07d134a53f435f700c459d396b199f06499b5449593e',
        'b0352cb641462013ae122ffa0d5e8c682385ad87b471be98f699a834efd2fb6a',
    ),
}
P2_BANNER_SHA256 = '2481601207fbd2d1a118da31cb7e9fb72ec9623afca8a895b274f86dc633b69d'


def _before_p2_banner(content, filename):
    """Reverse only the pinned note edit, then verify every original byte."""
    before_sha, p2_sha = FLUX_P2_SHA256[filename]
    current_sha = hashlib.sha256(content).hexdigest()
    if current_sha == before_sha:
        return content
    assert current_sha == p2_sha, filename
    gui = json.loads(content)
    note_id = 20 if filename == 'flux3-文生图.json' else 4202
    notes = [node for node in gui['nodes'] if node['id'] == note_id]
    assert len(notes) == 1 and notes[0]['type'] == 'MarkdownNote'
    note = notes[0]
    if note_id == 20:
        banner, separator, original = note['widgets_values'][0].partition('\n\n')
        assert separator == '\n\n'
        note['widgets_values'][0] = original
        named_banner, separator, named_original = note['widgets_values_named']['text'].partition('\n\n')
        assert named_banner == banner and separator == '\n\n'
        note['widgets_values_named']['text'] = named_original
    else:
        banner, = note['widgets_values']
        assert gui['nodes'][-1] is note and gui['last_node_id'] == 4202
        gui['nodes'].pop()
        gui['last_node_id'] = 4201
    assert hashlib.sha256(banner.encode()).hexdigest() == P2_BANNER_SHA256
    restored = (json.dumps(gui, ensure_ascii=False, indent=2) + '\n').encode()
    assert hashlib.sha256(restored).hexdigest() == before_sha, filename
    return restored


def _before_subject_path_refresh(content):
    """Undo the two documented reference-only edits before checking the historical hash."""
    current = (
        '。生产路=每情绪独立生成再拼,单发九宫格仅作快览。原 `daojie_emotion_compose_0920.py` '
        '九句模板已删除,当前没有唯一九句真源或逐句契约测试;恢复批量九句前须先建机读模板并逐句验证,'
        '不得把旧脚本名当现行入口。'
    ).encode()
    approved = (
        ';活模板见 apps/build/scripts/campaigns/daojie_emotion_compose_0920.py '
        '九句(每表情独立生成再拼=生产路,单发九宫格仅作快览)。'
    ).encode()
    if current in content:
        assert content.count(current) == 1
        line = content.splitlines()[18]
        assert line.startswith('**表情类硬规则(09-20 裁定13)**:'.encode())
        assert line.endswith(current)
        content = content.replace(current, approved, 1)

    quoted_reference = '型层契约=`qi21_bases.json#types[zh=人脸基准]`(真源,无手册节)'.encode()
    historical_reference = '型层契约=qi21_bases.json#types[zh=人脸基准](真源,无手册节)'.encode()
    if quoted_reference in content:
        assert content.count(quoted_reference) == 1
        line = content.splitlines()[174]  # 1218 例句同步后段落位移(原 168)
        assert line.startswith('> 1102 首例(14 型补全役起草,'.encode())
        assert quoted_reference in line
        content = content.replace(quoted_reference, historical_reference, 1)

    normalized = content.replace('人物海报'.encode(), '人物'.encode()).replace('高清人头'.encode(), '高清人脸'.encode())
    assert hashlib.sha256(normalized).hexdigest() == 'cda5e307d797a7535a919b3186d2ebf3c7d356717a847b18ccbf093b7be88c53'  # 1218 例句同步重钉
    return content


@pytest.mark.parametrize('filename', tuple(FLUX_P2_SHA256))
def test_p2_provenance_rejects_unrecorded_execution_edits(filename):
    path = w.sources()[1].with_name(filename)
    current = json.loads(path.read_bytes())
    current['links'][0][4] += 1
    modified = (json.dumps(current, ensure_ascii=False, indent=2) + '\n').encode()
    with pytest.raises(AssertionError):
        _before_p2_banner(modified, filename)


def test_gui_expands_to_the_same_execution_graph_as_the_recorded_case(monkeypatch):
    # 1104 随迁:主体句文档经 1102 §12-§14 三型入列(5b0103f2)演进,回执 source 双 sha
    # 与本测试字节锚已按 1030 回执随迁先例同笔重钉;人物海报→人物 兼容替换口径不变。
    # 1114 随迁:用户令「现在批准当前 canon 即重钉」批准 GLM 设定卡 v4(c4dd6cb6)+daoyan(59db5fb0)
    # 演进后的当前 canon(bases comp f32a4517 / subject comp 2748852e),回执/台账/路径键同笔重钉。
    case=json.loads((w.TASK/'artifacts/cases.json').read_text())[0]
    receipt_bytes=(w.TASK/'reports/approved-live-subject-revision-1021-3dcutaway.json').read_bytes()
    assert hashlib.sha256(receipt_bytes).hexdigest()=='aac086a60959871b771025613840d78a18374ad9596c6b92a54d17742310f8a3'  # 1218 例句同步重钉(subject_sha256/gui.sha256/source 双 sha+provenance+revision_1218 段;原 9374a842…1217 版)  # 1217 随迁重钉
    receipt=json.loads(receipt_bytes)
    for evidence in receipt['evidence']+receipt['frozen']:
        assert hashlib.sha256(w.resolve(ROOT, evidence['path']).read_bytes()).hexdigest()==evidence['sha256'],evidence['path']
    approval=json.loads(w.resolve(ROOT, receipt['evidence'][0]['path']).read_text())['messages']
    proposal=next(message for message in approval if message['sequence']==14)
    human=next(message for message in approval if message['sequence']==15)
    assert proposal['role']=='assistant' and 'flux3-道劫-t2i.json' in proposal['parts'][0]['text']
    assert human['session']==receipt['approval']['session'] and human['message']==receipt['approval']['message']
    assert human['role']=='user' and human['semantics']['origin']=='real_user' and human['semantics']['kind']=='user_prompt'
    assert human['parts'][0]['text']=='好'
    historical=w.expand_gui(json.loads((w.TASK/'artifacts/gui-template.json').read_text()))
    assert historical==w.api_graph(case)
    source=_before_subject_path_refresh(w.resolve(ROOT, receipt['source']['path']).read_bytes())
    # Historical receipt predates the label rename; compare its unchanged payload.
    assert hashlib.sha256(source.replace('人物海报'.encode(), '人物'.encode()).replace('高清人头'.encode(), '高清人脸'.encode())).hexdigest()==receipt['source']['observed_sha256']
    blocks=re.findall(r'^## (\d+)\.[^\n]*\n.*?^```[^\n]*\n(.*?)^```',source.decode('utf-8'),re.MULTILINE|re.DOTALL)
    assert len(blocks)==14 and blocks[0][0]=='1'  # 1021 §11 3D剖面入列(十→十一型);1102 §12-§14 三型入列(十一→十四型)
    subject=blocks[0][1].strip()
    assert hashlib.sha256(subject.encode('utf-8')).hexdigest()==receipt['subject_sha256']
    path=w.sources()[1].with_name('flux3-道劫-t2i.json')
    assert path==ROOT/receipt['gui']['path']
    current_bytes=path.read_bytes()
    before_p2=_before_p2_banner(current_bytes, path.name)
    assert hashlib.sha256(before_p2.replace('人物海报'.encode(), '人物'.encode())).hexdigest()==receipt['gui']['sha256']
    current_gui=json.loads(current_bytes)
    subjects=[node for node in current_gui['nodes'] if node['id']==400]
    assert len(subjects)==1
    assert subjects[0]['widgets_values_named']['value']==subject
    assert subjects[0]['widgets_values']==[subject]
    current_case=copy.deepcopy(case)
    current_case['subject']=subject
    current_case['type']='人物海报'
    graph=w.expand_gui(current_gui)
    if current_bytes!=before_p2:
        # expand_gui also emits frontend notes; exclude only the verified P2 card.
        assert graph.pop('4202')=={'class_type':'MarkdownNote','inputs':{}}
    assert graph==w.api_graph(current_case)
    restored=copy.deepcopy(graph)
    restored['400']['inputs']['value']=case['subject']
    restored['4010']['inputs']['base']=case['type']
    assert restored==historical
    # Validate the current GUI against the current node's enum, not the frozen receipt.
    from comfyui.my_nodes.nodes.my_qi21_base import MyQi21DaojieBase
    current_info=copy.deepcopy(w.INFO)
    current_info['MyQi21DaojieBase']['input']=MyQi21DaojieBase.INPUT_TYPES()
    monkeypatch.setattr(w,'INFO',current_info)
    assert w.validate_api(graph)
    assert graph['4013']['inputs']['AI扩写开关'] is True
    assert graph['4013']['inputs']['api_url']=='http://127.0.0.1:1234'
    assert graph['4013']['inputs']['model']==w.MODEL
    assert graph['4013']['inputs']['max_tokens']==2048
    assert graph['4013']['inputs']['透明模式']==['4017',3]
    assert graph['4014']['inputs']['透明模式']==['4013',2]
    assert graph['6']['inputs']['width']==['4013',3]
    assert graph['6']['inputs']['height']==['4013',4]
    assert graph['4']['inputs']['text']==['4014',0]
    assert graph['5']['inputs']['text']==['4014',1]
    assert graph['7']['inputs']['steps']==15
    assert graph['7']['inputs']['cfg']==1
    forbidden=('Lora','SeedVR','TextGenerate','TextEncodeQwen')
    assert not any(any(f in n['class_type'] for f in forbidden) for n in graph.values())


def test_ten_cases_preserve_source_facts_and_native_dimensions():
    cases=json.loads((w.TASK/'artifacts/cases.json').read_text())
    # Frozen generation cases retain the type name used when they actually ran.
    assert [c['type'] for c in cases]==['人物','场景','道具','美宣','人物多视图','高清人脸','分镜剧情图','表情差分','概念气氛图','设定卡']
    assert [(c['width'],c['height']) for c in cases]==[(1088,1440),(1664,944),(1024,1024),(1920,832),(1792,1008),(1024,1024),(1664,944),(1248,1248),(1664,944),(1664,944)]
    assert len({c['seed'] for c in cases})==10
    for c in cases:
        assert c['subject'] and c['source_sha256']
        w.validate_api(w.api_graph(c))


def test_shared_sources_are_unchanged_since_the_builder_snapshot():
    """Verify registered source provenance, not frozen historical runtime rendering."""
    import hashlib
    drift=json.loads((w.TASK/'reports/source-drift.json').read_text())
    assert set(drift)=={'apps/backend/comfyui/workflows/1_图片/QwenImage2.1/1_文生图/qi21-道劫-t2i.json'}
    base='apps/frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/json/qi21_bases.json'
    subject='docs/prompts/道劫_类型主体句示例.md'
    revisions=json.loads((w.TASK/'reports/shared-source-revisions.json').read_text())
    assert set(revisions)=={base,subject}
    assert revisions[subject]=={
        'original_sha256':'40ecae03da80454b5dbec330c0bf17d2eedf6725993864e329f3b040a1ef99ea',
        'approved_sha256':'cda5e307d797a7535a919b3186d2ebf3c7d356717a847b18ccbf093b7be88c53',  # 1218 例句同步(§1/§6 观感锚+§7 短刀)
        'role':'runtime_execution_input_updated_after_snapshot',
        'historical_backup':'.trellis/tasks/archive/2026-10/10-18-daojie-conflict-p3-subject-docs/backups/道劫_类型主体句示例.md.bak-1019-p3',
        'leaf_receipt':'.trellis/tasks/10-16-flux3-daojie-ten-types/reports/approved-live-subject-revision-1021-3dcutaway.json',
        'leaf_receipt_sha256':'aac086a60959871b771025613840d78a18374ad9596c6b92a54d17742310f8a3',
    }
    subject_revision=revisions[subject]
    assert hashlib.sha256(w.resolve(ROOT, subject_revision['historical_backup']).read_bytes()).hexdigest()==subject_revision['original_sha256']
    assert hashlib.sha256(w.resolve(ROOT, subject_revision['leaf_receipt']).read_bytes()).hexdigest()==subject_revision['leaf_receipt_sha256']
    receipt=json.loads(w.resolve(ROOT, subject_revision['leaf_receipt']).read_text())
    assert receipt['scope']=='approved_document_and_subject_revision'
    assert receipt['source']['approved_sha256']==subject_revision['approved_sha256']
    for evidence in receipt['evidence']+receipt['frozen']:
        assert hashlib.sha256(w.resolve(ROOT, evidence['path']).read_bytes()).hexdigest()==evidence['sha256'],evidence['path']
    gender=json.loads(w.resolve(ROOT, receipt['evidence'][-1]['path']).read_text())['messages']
    assert [message['sequence'] for message in gender]==[121,122,123]
    for human in (gender[0],gender[2]):
        assert human['role']=='user' and human['semantics']['origin']=='real_user' and human['semantics']['kind']=='user_prompt'
    assert gender[0]['parts'][0]['text']=='女性和男性必须保持一致,不能男性变女性,也不能女性变男性'
    assert '性别恒定' in gender[1]['parts'][0]['text']
    assert gender[2]['message']==receipt['gender_approval']['message']
    assert gender[2]['parts'][0]['text']=='按照你的建议去做'
    assert revisions[base]=={
        'original_sha256':'a2df104bf740670cbea1fbe9b06ba43c7695b7d2be26d0a6cfc621e422967bff',
        'approved_sha256':'0fe461701f1add203e50cbb58d42ac6234ec33e5f089793e7cb683b3fec1b668',  # 1123 设定卡全卡版式跟随武器类别(Phase 6;1121 K2 死档清档基础上;只增 sheet_card_qwen 类别驱动键)
        'role':'runtime_execution_input_updated_after_snapshot',
        'historical_backup':'.trellis/tasks/archive/2026-10/10-18-daojie-conflict-p1-canon/backups/qi21_bases.json',
        'approval':{
            'path':'.trellis/tasks/10-16-flux3-daojie-ten-types/reports/bases-reapproval-1123-sheet-weapon-category.md',
            'anchor':'## Decisions(1123 用户令「按照你的建议,要解决这个问题」)',
            'sha256':'07da2b2530a299d695fdca22a0f42d6c74c85d27b32a5f91af3901b34ffb6ce7',
        },
        'change_ledger':{
            'path':'.trellis/tasks/10-16-flux3-daojie-ten-types/reports/bases-change-ledger-1123-sheet-weapon-category.md',
            'anchor':'## 字段级变更(1123 用户令「按照你的建议,要解决这个问题」)',
            'sha256':'b00486bc4990427ea3045886b7c489aa26a59a094b65bff8ade51bb5be65bd95',
        },
    }
    revision=revisions[base]
    assert hashlib.sha256((ROOT/revision['historical_backup']).read_bytes()).hexdigest()==revision['original_sha256']
    for evidence in (revision['approval'],revision['change_ledger']):
        content=w.resolve(ROOT, evidence['path']).read_bytes()
        assert hashlib.sha256(content).hexdigest()==evidence['sha256']
        assert evidence['anchor'] in content.decode('utf-8').splitlines()
    latest_bytes = (w.TASK / 'reports/bases-reapproval-1128-layout-closeout.json').read_bytes()
    assert hashlib.sha256(latest_bytes).hexdigest() == '4b2558a7dcdfd473d4ffc63712dc43d00d34970da27c72ea749b6b02f9088419'
    latest = json.loads(latest_bytes)
    assert latest['source'] == base
    assert latest['previous_approved_sha256'] == revision['approved_sha256']
    change_ledger = latest['change_ledger']
    assert hashlib.sha256((ROOT / change_ledger['path']).read_bytes()).hexdigest() == change_ledger['sha256']
    # 1218 qi21 提示词刷新(任务 12-18-qi21-lora-prompt-refresh,用户令「用新的…其他的按照你的建议去做完」):
    # 底座末追加平色面句+分镜剧情图型文撤两句——共用真源修订回执,链在 1128 之上;
    # 两句只在 qi21 上做过同 seed 对拍,跨线波及与回退办法记在回执 approval_context。
    latest_1218_bytes = (w.TASK / 'reports/bases-reapproval-1218-qi21-prompt-refresh.json').read_bytes()
    assert hashlib.sha256(latest_1218_bytes).hexdigest() == '989eaf46306317eac0c0743e2a63c33b458dbd557d956cd4b0664a2e1eb2cea0'
    latest_1218 = json.loads(latest_1218_bytes)
    assert latest_1218['source'] == base
    assert latest_1218['previous_approved_sha256'] == latest['approved_sha256']
    change_ledger_1218 = latest_1218['change_ledger']
    # 1218 晚:任务档已归档到 archive/2026-12,证据件经 w.resolve 落归档位(回执记原路径不改)
    assert hashlib.sha256(w.resolve(ROOT, change_ledger_1218['path']).read_bytes()).hexdigest() == change_ledger_1218['sha256']
    latest = latest_1218
    snapshot=json.loads((w.TASK/'artifacts/source-hashes.json').read_text())
    assert snapshot[base]==revision['original_sha256']
    for name,digest in snapshot.items():
        content=(ROOT/name).read_bytes()
        if Path(name).name in FLUX_P2_SHA256:
            content=_before_p2_banner(content, Path(name).name)
        if name==subject:
            content=_before_subject_path_refresh(content)
        if name in (base,subject):
            if name == base:
                assert hashlib.sha256(content).hexdigest() == latest['raw_source_sha256'], name
            content=content.replace('人物海报'.encode(), '人物'.encode())
            # 1120 改名随迁:高清人脸→高清人头(现文还原为冻结时旧名比对)
            content=content.replace('高清人头'.encode(), '高清人脸'.encode())
        if name==base:
            # Frozen receipts predate the body type's display-label rename too.
            content=content.replace('无衣物定妆'.encode(), '全身定妆'.encode())
        current=hashlib.sha256(content).hexdigest()
        if name==base:
            assert current == latest['approved_sha256'], name
        elif name==subject:
            assert digest==subject_revision['original_sha256']
            assert current==subject_revision['approved_sha256'],name
        elif name in drift:
            assert Path(name).name=='qi21-道劫-t2i.json'
            assert drift[name]['original_sha256']==digest
            assert drift[name]['role']=='reference_only_not_execution_input'
            first=json.loads((w.TASK/'artifacts/cases.json').read_text())[0]
            assert w.expand_gui(json.loads((w.TASK/'artifacts/gui-template.json').read_text()))==w.api_graph(first)
        else:assert current==digest,name


def test_resolve_archive_fallback_unique_hit_and_ambiguity(tmp_path):
    # 1218 晚:任务归到 2026-10 以外的月份后,回执里记的原路径经 resolve 落归档位;
    # 次序=活动位 → archive/2026-10 → 其余月份唯一命中;跨月同名=歧义,显式报错不静默取件
    rel='.trellis/tasks/12-18-demo/research/ledger.md'
    active=tmp_path/rel
    active.parent.mkdir(parents=True);active.write_text('active',encoding='utf-8')
    assert w.resolve(tmp_path,rel)==active
    active.unlink()
    october=tmp_path/'.trellis/tasks/archive/2026-10/12-18-demo/research/ledger.md'
    november=tmp_path/'.trellis/tasks/archive/2026-11/12-18-demo/research/ledger.md'
    december=tmp_path/'.trellis/tasks/archive/2026-12/12-18-demo/research/ledger.md'
    for path,text in ((december,'dec'),(october,'oct')):
        path.parent.mkdir(parents=True);path.write_text(text,encoding='utf-8')
    assert w.resolve(tmp_path,rel)==october
    october.unlink()
    assert w.resolve(tmp_path,rel)==december
    november.parent.mkdir(parents=True);november.write_text('nov',encoding='utf-8')
    with pytest.raises(FileNotFoundError) as caught:
        w.resolve(tmp_path,rel)
    assert '多件同名证据' in str(caught.value)
    missing='.trellis/tasks/none/none.md'
    assert w.resolve(tmp_path,missing)==tmp_path/missing
