"""Keep the movement model exception narrow in PC builds."""
from pathlib import Path
import runpy
import tempfile
import unittest


class MotionAssets(unittest.TestCase):
    def test_reviewed_assets_only(self):
        module = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts/build-pc-kit.py'))
        allowed = module['public_client_file']
        self.assertEqual(len(module['MODEL_ASSETS']), 5)
        for name in module['MODEL_ASSETS']:
            self.assertTrue(allowed(name))
            self.assertFalse(allowed(name.replace('assets/', 'assets/other-')))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            client = root / 'dist/client'
            (client / 'assets').mkdir(parents=True)
            for name in ['index.html', 'assets/main.js', next(iter(module['MODEL_ASSETS']))]:
                (client / name).write_bytes(b'changed')
            (root / 'docs').mkdir()
            (root / 'docs/pc-testing.md').touch()
            collect = module['collect']
            collect.__globals__.update(FIXED=(), PUBLIC_EXAMPLES={})
            with self.assertRaisesRegex(ValueError, 'movement model contents'):
                collect(root)
