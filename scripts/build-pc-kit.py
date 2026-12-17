"""Build a small cross-platform PC test kit from an already-built trusted checkout."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
# These are the reviewed public templates. Check the exact bytes about to be
# archived, even when building outside a Git checkout. Review edits before
# updating a digest. Local settings must never replace an example in a kit.
PUBLIC_EXAMPLES = {
    'edge/local-feeds.example.json': 'b1d6cf1c7e5320e16e999d228745f85aaa4d7c0ef1b63ea7a7f408b3b311fe8e',
    'edge/public-webcams.example.json': 'ab837c2e6b58bafd9c4b8e09a2da2d127b9114b11dd48bfe42ae340ce5f68082',
    'edge/local-analysis.example.json': '43cc9e8dc7aad85520a8f0eab21bda3e851590c9bc07a0d0ba9c29cd782065a1',
    'edge/rules.example.json': '1bcb777f5d4a6c0b888bcfc1aa413993576dd353359096c7a31d3da20300515a',
    'edge/lan-recorder.example.json': '5a276e5a25ab32aa435b66b0bd611e7ecb0bc1b73396ca7efcc9f7ac1aab8aff',
}
FIXED = (
    'docs/oem-backup.md', 'docs/oem-field-acceptance.md',
    'edge/requirements-live-cuda.txt', 'docs/live-gpu.md',
    'edge/requirements-qualification.txt', *PUBLIC_EXAMPLES,
    'edge/candidates/opencv-zoo-yolox-s-2022nov.json', 'edge/labels/coco80.json',
    'scripts/run-linux.sh', 'scripts/Start-IntelligentDvr.ps1',
    'Install-Windows.cmd', 'Check-Windows.cmd', 'Start-Windows.cmd',
    'Start-Training-Linux.sh', 'Start-Training-Windows.cmd',
    'Start-DVR-Companion-Linux.sh', 'Start-DVR-Companion-Windows.cmd',
)


def public_client_file(name):
    return (name in {'index.html', 'ollama-lab/offline.html'} or
            re.fullmatch(r'licenses/[\w-]+-LICENSE\.txt', name) or
            re.fullmatch(r'assets/[\w.-]+\.(?:js|css|woff2)', name))


def collect(root=ROOT):
    files = {name: root / name for name in FIXED}
    for pattern in ('edge/*.py', 'dist/client/**/*'):
        for file in root.glob(pattern):
            if file.is_file():
                if file.is_relative_to(root / 'dist/client'):
                    name = file.relative_to(root / 'dist/client').as_posix()
                    if not public_client_file(name):
                        raise ValueError('Unexpected client file. Review public/ and rebuild from a clean checkout.')
                files[file.relative_to(root).as_posix()] = file
    files['START-HERE.md'] = root / 'docs/pc-testing.md'
    if 'dist/client/index.html' not in files or not any(n.startswith('dist/client/assets/') and n.endswith('.js') for n in files):
        raise ValueError('Run npm ci and npm run build before packaging.')
    for name, file in files.items():
        if (file.is_symlink() or not file.is_file() or
                not file.resolve().is_relative_to(root.resolve())):
            raise ValueError('Unsafe or missing package input: ' + name)
    contents = {name: file.read_bytes() for name, file in sorted(files.items())}
    for name, expected in PUBLIC_EXAMPLES.items():
        if hashlib.sha256(contents[name]).hexdigest() != expected:
            raise ValueError('Refusing to package a changed settings example: ' + name)
    return contents


def build(output, revision, root=ROOT):
    if not re.fullmatch('[a-f0-9]{40}', revision):
        raise ValueError('Supply the exact 40-character source commit.')
    files = collect(root)
    manifest = {'schema': 'intelligent-dvr.pc-kit.v1', 'source_commit': revision,
                'files': {name: hashlib.sha256(data).hexdigest() for name, data in files.items()},
                'weights_included': False, 'device_qualification': 'not_established_by_packaging'}
    files['pc-kit.json'] = (json.dumps(manifest, indent=2, sort_keys=True) + '\n').encode()
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    # Exclusive creation prevents an accidental overwrite of a reviewed kit.
    with output.open('xb') as target, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(files.items()):
            item = zipfile.ZipInfo('Intelligent-DVR-PC/' + name, date_time=(2026, 10, 29, 0, 0, 0))
            item.compress_type = zipfile.ZIP_DEFLATED
            item.external_attr = (0o100755 if name.endswith('.sh') else 0o100644) << 16
            archive.writestr(item, data)
    sha = hashlib.sha256(output.read_bytes()).hexdigest()
    with output.with_suffix('.zip.sha256').open('x', encoding='utf-8', newline='\n') as file:
        file.write(sha + '  ' + output.name + '\n')
    return {'archive': output.name, 'sha256': sha, 'source_commit': revision, 'files': len(files)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--revision', required=True)
    args = parser.parse_args()
    print(json.dumps(build(args.output, args.revision)))
