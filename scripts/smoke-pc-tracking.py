"""Compare the extracted evaluator with the checkout using generated metadata only."""
import argparse
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

# Only the reference process sees the checkout. The actual CLI starts in a
# fresh isolated interpreter with just the extracted kit added.
SOURCE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(SOURCE), str(SOURCE / 'tests')]
from edge.tracking_evaluation import evaluate_tracking
from tracking_evaluation_fixtures import make_fixture, obj, prediction, scenarios


def cases():
    fixtures = scenarios()
    fixtures['empty'] = ([[] for _ in range(4)], [[] for _ in range(4)])
    fixtures['false-track'] = ([[obj()] for _ in range(4)],
                               [[prediction(obj()), prediction(obj('B', .7))] for _ in range(4)])
    cars = [[obj('C', .1 + i * .005, label='car')] for i in range(6)]
    fixtures['car-native'] = (cars, [[prediction(o) for o in frame] for frame in cars])
    truth = [[obj('A', .1), obj('B', .7)] for _ in range(4)]
    predictions = [[dict(prediction(o), track=j + 1 if i < 2 else 2 - j)
                    for j, o in enumerate(frame)] for i, frame in enumerate(truth)]
    fixtures['forced-swap'] = (truth, predictions)
    return fixtures


def check_answers(rows):
    expected = {
        'crossing': dict(frames=21, TP=42, FP=0, FN=0, IDSW=0, IDF1=1, HOTA=1),
        'forced-swap': dict(TP=8, FP=0, FN=0, IDSW=2, IDF1=.5, HOTA=math.sqrt(1/3), MOTA=.75),
        'car-native': dict(TP=6, IDSW=0),
        'false-track': dict(FP=4),
        'empty': dict(TP=0, FP=0, FN=0, IDF1=None, HOTA=None, MOTA=None),
    }
    for name, fields in expected.items():
        for field, value in fields.items():
            actual = rows[name][field]
            if actual != value and not (isinstance(value, float) and actual is not None and
                                        math.isclose(actual, value, abs_tol=1e-12, rel_tol=0)):
                raise RuntimeError(f'{name} {field}: expected {value}, got {actual}')


def check(root, output):
    python = root / '.venv' / ('Scripts/python.exe' if sys.platform == 'win32' else 'bin/python')
    command = [python, '-I', '-B', '-c',
               'import runpy, sys; sys.path.insert(0, sys.argv.pop(1)); '
               'runpy.run_module("edge.evaluate_tracking", run_name="__main__")', root]
    rows = {}
    with tempfile.TemporaryDirectory(prefix='DVR tracking controls ') as work:
        subprocess.run([*command, '--help'], cwd=work, check=True, timeout=30)
        for name, (truth, predictions) in cases().items():
            case = Path(work) / name
            make_fixture(case, truth, predictions, tracker=name != 'forced-swap')
            manifest, report = case / 'manifest.json', case / 'installed.json'
            reference = evaluate_tracking(manifest)
            subprocess.run([*command, '--manifest', manifest, '--output', report],
                           cwd=work, check=True, timeout=30)
            result = json.loads(report.read_text(encoding='utf-8'))
            for field in ('aggregate', 'per_class', 'errors', 'frames_scored', 'qualification'):
                if result[field] != reference[field]:
                    raise RuntimeError(f'Installed {name} differs from source for {field}')
            rows[name] = {'frames': result['frames_scored'], **{
                k: result['aggregate'][k] for k in ('TP', 'FP', 'FN', 'IDSW', 'IDF1', 'HOTA', 'MOTA')}}
    check_answers(rows)
    receipt = {'source_commit': json.loads((root / 'pc-kit.json').read_text())['source_commit'],
               'platform': sys.platform, 'data_kind': 'synthetic', 'source_agreement': True,
               'physical_camera_tracking_accuracy': 'unqualified', 'cases': rows}
    output.write_text(json.dumps(receipt, indent=2, allow_nan=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--installation', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    check(args.installation.resolve(), args.output)
