"""Migrate only four installed QI21 template gates, preserving local differences."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
HOME = Path('E:/IP/manying-studio/resources/backend/comfyui/workflows')
EXPECTED = {
    'qi21-道劫-t2i.json': 'b0565d44a7e8d8064712fe47edf4e5df49ff5b57f3981c497faf1962cdf5a442',
    'qi21-道劫-i2i.json': '6ea7c7d23bedddbbb356b64072dd2a6d373ee8ee1a5a01dedfead566d2d87c1b',
    'qwen21-道劫-t2i-api.json': '3635b4a819e7c3e08daba2bf3f8442f415432cd1d3b0ba713599fa857773406d',
    'qwen21-道劫-i2i-api.json': '7bdb550308d453540e4f3684d66b303e6a7e6d6d2106eaffacba62fd1a37d1da',
}


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + '.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    migrate = load('qi21_upscale_gate_migrate').migrate
    guard = load('qi21_upscale_policy').guard_upscale_graph
    pending = []
    for name, expected in EXPECTED.items():
        paths = list(HOME.rglob(name))
        assert len(paths) == 1, name
        path = paths[0]
        raw = path.read_bytes()
        assert hashlib.sha256(raw).hexdigest() == expected, 'concurrent or unexpected template: ' + name
        doc = json.loads(raw)
        if 'graph' in doc:
            doc['graph'] = guard(doc['graph'])
            for key, field in (('upscale_mode', 'mode'), ('asset_kind', 'asset_kind')):
                doc['inputs'][key] = {'node': '504', 'field': field, 'class_type': 'MyQi21UpscaleGate'}
        else:
            doc = migrate(doc)
        encoded = (json.dumps(doc, ensure_ascii=False, indent=2) + '\n').encode()
        pending.append((path, raw, encoded))
    rows = []
    for path, raw, encoded in pending:
        if args.apply:
            backup = ROOT / 'before-templates' / path.name
            backup.parent.mkdir(parents=True, exist_ok=True)
            assert not backup.exists(), 'backup already exists: ' + path.name
            backup.write_bytes(raw)
            assert path.read_bytes() == raw, 'concurrent write: ' + path.name
            path.write_bytes(encoded)
        rows.append({'file': str(path), 'before': hashlib.sha256(raw).hexdigest(),
                     'after': hashlib.sha256(encoded).hexdigest(), 'applied': args.apply})
    result = {'pass': True, 'templates': rows}
    if args.apply:
        (ROOT / 'template-deploy.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=True))


if __name__ == '__main__':
    main()
