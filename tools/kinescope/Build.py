"""Build the self-contained local review app from a pinned npm archive without extracting it."""
import argparse
import base64
import hashlib
import json
import tarfile
from pathlib import Path

BASE = Path(__file__).resolve().parent
ARCHIVE = 'mediapipe-holistic-0.5.1675471629.tgz'
SHA256 = '8a3c0632e40e761e637d020738e96dc54d9bbbd4330ce2b206469fe467fd708b'
ASSETS = (
    'holistic.binarypb', 'pose_landmark_full.tflite',
    'holistic_solution_packed_assets.data', 'holistic_solution_packed_assets_loader.js',
    'holistic_solution_simd_wasm_bin.data', 'holistic_solution_simd_wasm_bin.js',
    'holistic_solution_simd_wasm_bin.wasm', 'holistic_solution_wasm_bin.js',
    'holistic_solution_wasm_bin.wasm',
)


def build(archive):
    from io import BytesIO
    with archive.open('rb') as stream:
        raw = stream.read(80 * 1024 * 1024)
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise ValueError('Unexpected MediaPipe archive. Check the package version and SHA-256.')
    with tarfile.open(fileobj=BytesIO(raw), mode='r:gz') as tar:
        def read(name):
            return tar.extractfile('package/' + name).read()
        engine = read('holistic.js').decode('utf8')
        assets = {name: base64.b64encode(read(name)).decode('ascii') for name in ASSETS}
    page = (BASE / 'Kinescope.template').read_text('utf8')
    license_text = (BASE / 'Apache-2.0.txt').read_text('utf8')
    output = page.replace('/*ENGINE*/', engine).replace('/*LICENSE*/', license_text)
    return output.replace('/*BUNDLE*/', json.dumps(assets))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path, nargs='?', default=BASE / ARCHIVE)
    args = parser.parse_args()
    result = build(args.archive)
    target = BASE / 'Kinescope-2.html'
    target.write_text(result, encoding='utf8', newline='\n')
    print('Built', target.name)
