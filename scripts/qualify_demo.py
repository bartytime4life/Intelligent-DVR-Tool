"""Execute the desktop backend and retain evidence for report/browser checks."""
import argparse
import json
from pathlib import Path
import platform
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.demo_desktop import check_setup, run_demo, load_saved_run, SCENARIOS


def qualify(output):
    output = Path(output).absolute()
    output.mkdir(parents=True, exist_ok=False)
    evidence = {'schema': 'intelligent-dvr.demo-check.v1', 'status': 'FAILED',
                'platform': platform.platform(), 'python': sys.version,
                'scope': 'Synthetic desktop backend and saved-run round trip; no native GUI or camera qualification.'}
    try:
        ready, message = check_setup()
        if not ready:
            raise ValueError(message)
        result = run_demo(output)
        (output/'execution.log').write_text(result['log'], encoding='utf-8')
        evidence['run_folder'] = result['folder'].name
        if not result['complete']:
            raise ValueError('The desktop backend did not produce a completed run. Inspect execution.log.')
        receipt = json.loads((result['folder']/'execution.json').read_text(encoding='utf-8'))
        if [case['name'] for case in receipt['cases']] != list(SCENARIOS):
            raise ValueError('The run did not score all four expected examples in order.')
        if len(receipt['steps']) != 18 or any(step['status'] != 'DONE' for step in receipt['steps']):
            raise ValueError('The run did not complete all 18 steps.')
        if receipt.get('blocked_control', {}).get('status') != 'BLOCKED':
            raise ValueError('The overlapping-data stopping check did not block scoring.')
        before = {p.relative_to(result['folder']): p.read_bytes() for p in result['folder'].rglob('*') if p.is_file()}
        saved = load_saved_run(result['folder'])
        after = {p.relative_to(result['folder']): p.read_bytes() for p in result['folder'].rglob('*') if p.is_file()}
        if saved['status'] != 'COMPLETED' or before != after:
            raise ValueError('Reopening the saved result failed or changed its files.')
        evidence.update(status='PASSED', examples=4, steps=18, saved_run_unchanged=True)
    except Exception as error:
        evidence['error'] = str(error)
        raise
    finally:
        (output/'qualification.json').write_text(json.dumps(evidence, indent=2)+'\n', encoding='utf-8')
    return evidence


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True, type=Path, help='New evidence folder; existing folders are refused.')
    args = parser.parse_args()
    print(json.dumps(qualify(args.output), indent=2))
