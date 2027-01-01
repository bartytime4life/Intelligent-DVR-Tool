"""Check the project's Git rules in isolation using fictional paths only."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class PrivateFileTests(unittest.TestCase):
    def test_published_worksheets_remain_blank_templates(self):
        # Tracked forms bypass .gitignore. Review any structural change before
        # updating these pins. Never print the contents of a populated form.
        templates = {
            'five-camera-pilot/capture-recovery/Intelligent-DVR-PR138-Recovery-Worksheet.xlsx':
                '5a40ee3f2f32b32dc5680e75c57f4ea388e05e85ba7d1d41f21a4a31bea033d4',
            'five-camera-pilot/Cameras.csv': 'e51ca5dd3a0568ecfa5c646d5484f3e40a1b48797d9d22c6a7f54629e261fd8d',
            'five-camera-pilot/Faults.csv': '8d60dc3eab8b8e52ca452d175fb5a899a90c89d53838605049b87671f285567f',
            'five-camera-pilot/Measurements.csv': '594e5ce231b86cd1c1ec9b27deb0d8a2501a6a182db30e15d13ef5ab32a7bdf3',
            'five-camera-pilot/Opportunity-ledger.csv': '47a121b8f020683997f76f02e58703053ae1eb57ba4380a4b19c34116a5d1c69',
            'xprotect/Field-checks.csv': 'd3f6aeb979e604f9f327de79aa4a09687dac5068f064d04764b0b81ddbba3359',
        }
        for name, digest in templates.items():
            with self.subTest(template=name):
                contents = (ROOT / 'docs/verification' / name).read_bytes()
                self.assertEqual(hashlib.sha256(contents).hexdigest(), digest,
                                 'Review the public template. Fill in a private copy outside the repo.')

    def test_private_files_ignored_and_public_examples_visible(self):
        private = {
            '.env.local', 'key.pem', 'viewer.pfx', 'credentials.json', 'operator/.aws/credentials',
            'viewer.har', 'traffic.pcapng', 'key.kdbx', 'viewer.db-wal', 'recordings.sqlite',
            'local-feeds.json', 'local-feeds.json.bak', '.local-feeds.json.swp',
            'private/local-recorder.json', 'guided-recorder.json', 'xprotect-inventory (1).json',
            '.dvr-write-example.tmp', 'inbox/.dvr-import-example.part',
            'edge/people/0000000000000000.json', 'edge/people/0000000000000000.tmp',
            'custom/trained/trained-000000000000.rules.json', 'local-analysis/catalog.json',
            'custom/job-' + '0' * 32 + '/review.json', 'custom/diagnostics/service.log.1',
            'outcomes.sqlite3-wal', 'custom/library.sqlite3', 'inbox/model.onnx',
            'saved/clip.webm', 'clip.MKV', 'clip.Mp4', 'clip.avi', 'clip.dav', 'clip.M2TS', 'clip.mts',
            'dvr-facilities-backup.json', 'dvr-events.csv', 'dvr-site-installer-sheet.html',
            'dvr-000000000000-report.html', 'facility-frame-A.png', 'facility-planar-calibration.json',
            'training-calibration-000000000000.json', 'host-snapshot.json',
            'operator/Cameras.csv', 'Field-checks (1).csv', 'Intelligent-DVR-PR138-Recovery-Worksheet (1).xlsx',
        }
        public = {
            '.env.example', 'edge/local-feeds.example.json', 'edge/lan-recorder.example.json',
            'edge/local-analysis.example.json', 'src/xprotect-inventory.mjs',
            'docs/verification/xprotect/Field-checks.csv', 'docs/verification/five-camera-pilot/Cameras.csv',
            'docs/media/current/manifest.json', 'tests/fixtures/evaluation/trace.json',
        }
        with tempfile.TemporaryDirectory() as directory:
            subprocess.run(['git', 'init', '-q'], cwd=directory, check=True)
            shutil.copyfile(ROOT / '.gitignore', Path(directory) / '.gitignore')
            result = subprocess.run(
                ['git', '-c', 'core.excludesFile=', 'check-ignore', '-z', '--stdin'],
                cwd=directory, input=('\0'.join(sorted(private | public)) + '\0').encode(),
                capture_output=True, check=True,
            )
            self.assertEqual(set(result.stdout.decode().removesuffix('\0').split('\0')), private)
