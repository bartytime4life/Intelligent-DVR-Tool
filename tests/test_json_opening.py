"""JSON replacement faults: generated local files, no devices or inference."""
import contextlib
import hashlib
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from edge import evaluation


class JsonOpeningTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.source = self.root / 'input.json'
        self.raw = '{"name":"café","values":[1,2,3]}\n'.encode()
        self.source.write_bytes(self.raw)

    @contextlib.contextmanager
    def after_validation(self, replace):
        checked = evaluation.local_file
        def validate(path, root=None):
            result = checked(path, root)
            if result == self.source:
                replace(result)
            return result
        with patch.object(evaluation, 'local_file', side_effect=validate):
            yield

    def test_regular_bytes_and_fingerprint_remain_exact(self):
        value, digest = evaluation.read_json_snapshot(self.source, len(self.raw))
        self.assertEqual(value, {'name': 'café', 'values': [1, 2, 3]})
        self.assertEqual(digest, hashlib.sha256(self.raw).hexdigest())

    def test_directory_replacement_is_a_neutral_input_error(self):
        def directory(path):
            path.unlink()
            path.mkdir()
        with self.after_validation(directory):
            with self.assertRaises(ValueError) as caught:
                evaluation.read_json_snapshot(self.source)
        self.assertNotIn(str(self.root), str(caught.exception))

    def test_disappearance_after_validation_is_a_neutral_input_error(self):
        with self.after_validation(lambda path: path.unlink()):
            with self.assertRaises(ValueError) as caught:
                evaluation.read_json_snapshot(self.source)
        self.assertNotIn(str(self.root), str(caught.exception))

    @unittest.skipUnless(getattr(os, 'O_NOFOLLOW', 0), 'Final-link refusal requires O_NOFOLLOW')
    def test_final_symlink_replacement_is_refused(self):
        other = self.root / 'other.json'
        other.write_text('{"different":true}')
        def linked(path):
            path.unlink()
            path.symlink_to(other)
        with self.after_validation(linked):
            with self.assertRaises(ValueError):
                evaluation.read_json_snapshot(self.source)

    @unittest.skipUnless(hasattr(os, 'mkfifo') and getattr(os, 'O_NONBLOCK', 0),
                         'Named-pipe fixture requires POSIX nonblocking FIFO support')
    def test_fifo_replacement_does_not_wait_for_a_writer(self):
        done = threading.Event()
        errors, values = [], []
        def fifo(path):
            path.unlink()
            os.mkfifo(path)
        def read():
            try:
                values.append(evaluation.read_json_snapshot(self.source))
            except Exception as error:
                errors.append(error)
            finally:
                done.set()
        with self.after_validation(fifo):
            thread = threading.Thread(target=read, daemon=True)
            thread.start()
            finished_without_writer = done.wait(1)
            # Release the old blocking implementation before leaving the test.
            # No FIFO writer exists until after the bounded completion check.
            deadline = time.monotonic() + 3
            while thread.is_alive() and time.monotonic() < deadline:
                with contextlib.suppress(OSError):
                    writer = os.open(self.source, os.O_WRONLY | os.O_NONBLOCK)
                    os.close(writer)
                thread.join(.02)
        self.assertFalse(thread.is_alive(), 'Fixture reader did not stop after cleanup')
        self.assertTrue(finished_without_writer, 'JSON opening waited for a FIFO writer')
        self.assertEqual(values, [])
        self.assertEqual(len(errors), 1)
        self.assertIsInstance(errors[0], ValueError)


if __name__ == '__main__':
    unittest.main()
