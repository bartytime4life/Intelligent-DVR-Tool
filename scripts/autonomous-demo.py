"""Execute a bounded work plan using the actual tracker, importers and evaluators."""
import argparse
import copy
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys
import time
import uuid
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT/'tests'))
from edge.evaluation import digest, read_json_snapshot, require, number


def write(path, value):
    with path.open('x', encoding='utf-8', newline='\n') as stream:
        json.dump(value, stream, indent=2, allow_nan=False)
        stream.write('\n')


def execute(plan_path, output):
    plan, plan_hash = read_json_snapshot(plan_path, 64*1024)
    require(isinstance(plan, dict) and set(plan) == {'schema', 'goal', 'scenarios', 'score_threshold', 'iou_threshold'},
            'Plan must contain only the documented fields')
    require(plan['schema'] == 'intelligent-dvr.autonomous-demo-plan.v1', 'Unknown work-plan schema')
    require(isinstance(plan['goal'], str) and 0 < len(plan['goal']) <= 300, 'Use a short goal')
    number(plan['score_threshold'], 'score threshold', .1, 1)
    number(plan['iou_threshold'], 'IoU threshold', .01, 1)
    # Trusted repository fixtures prescribe independent paths and supplied detector
    # observations; make_fixture runs the actual Tracker and RuleEngine on them.
    from tracking_evaluation_fixtures import make_fixture, scenarios
    recipes = scenarios()
    names = plan['scenarios']
    require(isinstance(names, list) and 1 <= len(names) <= 4 and all(isinstance(n, str) for n in names)
            and len(set(names)) == len(names) and all(n in recipes for n in names), 'Choose 1–4 known scenarios')
    output = Path(output).absolute()
    output.mkdir(parents=True, exist_ok=False)
    write(output/'work-plan.json', plan)
    summary = {'schema': 'intelligent-dvr.autonomous-demo-run.v1', 'goal': plan['goal'], 'work_plan': plan,
               'plan_sha256': plan_hash, 'saved_plan_sha256': digest(output/'work-plan.json'),
               'status': 'RUNNING', 'steps': [], 'cases': [],
               'data_kind': 'synthetic', 'qualification': 'unqualified',
               'started_at': datetime.now(timezone.utc).isoformat(),
               'execution': 'Actual tracker, rule engine, annotation import and metric code; supplied synthetic detections.',
               'not_executed': ['camera capture', 'detector/model inference', 'GPU benchmark', 'deployment'],
               'script_sha256': digest(Path(__file__))}

    def save():
        # This is the executor's own incremental journal, not an imported source.
        (output/'execution.json').write_text(json.dumps(summary, indent=2, allow_nan=False)+'\n', encoding='utf-8')

    def step(title, fn):
        row = {'title': title, 'status': 'RUNNING', 'started_at': datetime.now(timezone.utc).isoformat()}
        summary['steps'].append(row)
        save()
        print('START '+title, flush=True)
        start = time.monotonic()
        try:
            result = fn()
            row['status'] = 'DONE'
            return result
        except Exception as error:
            row.update(status='FAILED', error=str(error))
            raise
        finally:
            row['duration_ms'] = round((time.monotonic()-start)*1000, 3)
            save()
            print(row['status']+' '+title, flush=True)

    def command(module, arguments, expected=0):
        args = [sys.executable, '-m', module, *map(str, arguments)]
        completed = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, timeout=60)
        summary['steps'][-1].update(command=args, exit_code=completed.returncode,
                                    stdout=completed.stdout[-4000:], stderr=completed.stderr[-4000:])
        require(completed.returncode == expected, f'{module} returned {completed.returncode}; expected {expected}')

    def collection_entry(name, split, manifest, scene):
        value, _ = read_json_snapshot(manifest)
        clip = value['clips'][0]
        return {'id': name, 'split': split, 'manifest': str(manifest.relative_to(output)),
                'manifest_sha256': digest(manifest), 'clips': [{'camera': clip['camera'],
                'source_sha256': clip['source_sha256'], 'groups': [{'kind': 'scene', 'id': scene}]}]}

    try:
        step('Prepare independent empty-scene development data',
             lambda: make_fixture(output/'development', [[], [], []], [[], [], []]))
        for name in names:
            truth, predictions = recipes[name]
            folder = output/name
            manifest, trace = step('Execute tracker: '+name,
                                   lambda: make_fixture(folder, truth, predictions))
            def prepare():
                annotations = []
                ids = {key: index+1 for index, key in enumerate(sorted({o['track_id'] for frame in truth for o in frame}))}
                for frame in manifest['clips'][0]['frames']:
                    for obj in frame['objects']:
                        x, y, w, h = obj['box']
                        annotations.append(','.join(map(str, [frame['frame_index']+1, ids[obj['track_id']],
                                                              x*1000, y*600, w*1000, h*600, 1, 1, 1])))
                (folder/'gt.txt').write_text('\n'.join(annotations), encoding='utf-8')
                template = copy.deepcopy(manifest)
                template['classes'] = ['person']
                template['clips'][0]['frames'] = []
                write(folder/'template.json', template)
                write(folder/'import-plan.json', {
                    'schema': 'intelligent-dvr.mot-import-plan.v1', 'manifest_sha256': digest(folder/'template.json'),
                    'annotations_sha256': digest(folder/'gt.txt'), 'dataset': 'generated-path-demonstration',
                    'release': '1', 'sequence': name, 'source_reference': 'tests/tracking_evaluation_fixtures.py',
                    'rights_reference': 'generated metadata; no footage or participant data', 'allowed_use': 'software demonstration',
                    'reviewed_by': 'deterministic-demo-generator', 'reviewed_at': summary['started_at'],
                    'id_policy': 'Independent prescribed paths; anonymous object IDs within each synthetic sequence.',
                    'independent_labels': True, 'exhaustive_sequence': True, 'frame_mapping_reviewed': True,
                    'sequence_length': trace['frames_read'], 'fps': trace['fps_metadata'],
                    'width': 1000, 'height': 600, 'box_origin': 0})
            step('Produce annotation work order: '+name, prepare)
            step('Import MOT labels: '+name, lambda: command('edge.import_mot', [
                '--manifest', folder/'template.json', '--annotations', folder/'gt.txt',
                '--plan', folder/'import-plan.json', '--output', folder/'imported.json']))
            collection = {'schema': 'intelligent-dvr.split-collection.v1',
                          'reviewed_by': 'deterministic-demo-generator', 'reviewed_at': summary['started_at'],
                          'grouping_policy': 'Generated empty-scene development and independently prescribed motion scenario.',
                          'grouping_reviewed': True,
                          'manifests': [collection_entry('development', 'train', output/'development/manifest.json', 'empty-control'),
                                        collection_entry('heldout', 'test', folder/'imported.json', name)]}
            write(output/(name+'-splits.json'), collection)
            step('Check splits and score: '+name, lambda: command('edge.evaluation_run', [
                '--collection', output/(name+'-splits.json'), '--manifest-id', 'heldout', '--mode', 'tracking',
                '--score-threshold', plan['score_threshold'], '--iou-threshold', plan['iou_threshold'],
                '--output', folder/'evaluated.json']))
            result, _ = read_json_snapshot(folder/'evaluated.json')
            require(result['status'] == 'COMPLETED', 'Expected completed scoring')
            summary['cases'].append({'name': name, 'metrics': result['evaluation']['aggregate'],
                                     'frames': result['evaluation']['frames_scored'],
                                     'report_sha256': digest(folder/'evaluated.json'),
                                     'paths': [{'frame': f['frame_index'], 'truth': truth[i],
                                                'predictions': f['detections']} for i, f in enumerate(trace['frames'])]})
        # A separate deliberately invalid work packet demonstrates refusal. It is
        # never repaired by renaming data or treated as a scored experiment.
        bad = copy.deepcopy(collection)
        bad['manifests'][1]['clips'][0]['groups'][0]['id'] = 'empty-control'
        write(output/'conflicting-splits.json', bad)
        step('Refuse deliberately overlapping split', lambda: command('edge.evaluation_run', [
            '--collection', output/'conflicting-splits.json', '--manifest-id', 'heldout', '--mode', 'tracking',
            '--output', output/'blocked-run.json'], expected=1))
        blocked, _ = read_json_snapshot(output/'blocked-run.json')
        require(blocked['status'] == 'BLOCKED' and blocked['evaluation'] is None, 'Conflict was not blocked')
        summary['blocked_control'] = {'status': blocked['status'], 'scoring_executed': False,
                                      'conflicts': len(blocked['split_validation']['conflicts'])}
        summary['status'] = 'COMPLETED'
    except Exception as error:
        summary.update(status='FAILED', error=str(error))
    summary['finished_at'] = datetime.now(timezone.utc).isoformat()
    summary['artifacts'] = [{'path': str(p.relative_to(output)), 'bytes': p.stat().st_size, 'sha256': digest(p)}
                            for p in sorted(output.rglob('*')) if p.is_file() and p.name != 'execution.json']
    save()
    payload = json.dumps(summary, allow_nan=False).replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')
    html = (ROOT/'scripts/templates/autonomous-demo.html').read_text(encoding='utf-8').replace('/*RUN_DATA*/', payload)
    (output/'Autonomous-DVR-Demo.html').write_text(html, encoding='utf-8')
    print(f'{summary["status"]}: {output / "Autonomous-DVR-Demo.html"}', flush=True)
    return summary


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', type=Path, default=ROOT/'docs/demo-work-plan.json')
    parser.add_argument('--output', type=Path, help='New output directory; default: a unique folder in qa-local')
    parser.add_argument('--guided', action='store_true', help='Explain the workflow and wait for Start or Cancel')
    parser.add_argument('--open', action='store_true', dest='open_report', help='Open the finished local report in your browser')
    args = parser.parse_args(argv)
    if args.guided:
        print('\nIntelligent DVR — guided practice\n')
        print('This runs generated tracking examples, checks the results, and creates a visual report.')
        print('No camera or model is needed. Your recordings and settings are not changed.')
        print(f'Work plan: {args.plan}')
        try:
            while True:
                choice = input('Press Enter to start, or type q to cancel: ').strip().lower()
                if choice in ('q', 'quit', 'cancel'):
                    print('Cancelled. No demo files created.')
                    return 0
                if choice == '':
                    break
                print('Use Enter to start or q to cancel.')
        except (EOFError, KeyboardInterrupt):
            print('\nCancelled. No demo files created.')
            return 0
    output = args.output or ROOT/'qa-local'/('demo-'+datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:8])
    try:
        result = execute(args.plan, output)
    except ImportError as error:
        print(f'Setup needed: this Python environment cannot load {error.name or "a required module"}.', file=sys.stderr)
        print('Use the repository evaluation environment described in docs/tracking-evaluation.md. No packages were installed.', file=sys.stderr)
        return 2
    except FileExistsError:
        print(f'Results already exist at {output}. Run without --output to use a new folder.', file=sys.stderr)
        return 2
    except (ValueError, OSError) as error:
        parser.error(str(error))
    report = output.absolute()/'Autonomous-DVR-Demo.html'
    print('\nYour report: '+str(report))
    if result['status'] == 'COMPLETED':
        print('Ready to explore: choose a scenario, press Play, then read What happened.')
    else:
        print('Work stopped early. Open the report for the failed step and download its receipt for troubleshooting.')
    if args.open_report:
        try:
            opened = webbrowser.open(report.as_uri())
        except (OSError, webbrowser.Error):
            opened = False
        if not opened:
            print('The browser could not open automatically. Open the report file shown above.')
    return 0 if result['status'] == 'COMPLETED' else 1


if __name__ == '__main__':
    raise SystemExit(main())
