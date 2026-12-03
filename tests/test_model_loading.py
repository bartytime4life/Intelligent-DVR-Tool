"""Model-loading resource contracts use fake parsers, never inference or CUDA."""
import contextlib
import hashlib
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from edge.cpu_backend import create_backend
from edge import live_backend
from edge.model_profiles import YOLOX_PROFILE

_UNSET = object()


class ModelLoadingTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='modèle-')
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.model = self.root / 'détecteur.onnx'
        self.data = b'generated model bytes'
        self.save(self.data)
        self.parsed = []
        net = SimpleNamespace(setPreferableBackend=lambda value: None,
                              setPreferableTarget=lambda value: None)
        self.cv2 = SimpleNamespace(dnn=SimpleNamespace(
            readNetFromONNX=lambda value: self.parsed.append(bytes(value)) or net,
            DNN_BACKEND_OPENCV=1, DNN_TARGET_CPU=2))
        self.np = SimpleNamespace(uint8='uint8', frombuffer=lambda data, dtype: data)

    def save(self, data):
        self.model.write_bytes(data)
        self.digest = hashlib.sha256(data).hexdigest()

    def load(self, kind, *, expected=_UNSET, model=None):
        expected = self.digest if expected is _UNSET else expected
        model = self.model if model is None else model
        if kind == 'cpu':
            return create_backend('opencv-cpu', model, 'yolov8-raw-640',
                                  self.cv2, self.np, 2, model_sha256=expected)
        def parse(name, snapshot, *args):
            self.assertEqual(name, 'onnxruntime-cuda')
            self.assertNotEqual(snapshot, model)
            self.parsed.append(snapshot.read_bytes())
            return SimpleNamespace(runtime={})
        with patch('edge.model_profiles.validate_binding'), \
                patch.object(live_backend, 'capability', return_value={'available': True}), \
                patch.object(live_backend, 'qualified_backend', side_effect=parse):
            return live_backend.create_cuda(model, expected, YOLOX_PROFILE, None, 2)

    @contextlib.contextmanager
    def observe(self, after_read=None):
        """Observe actual source reads through either path or descriptor APIs."""
        requests = []
        path_open, fd_open = Path.open, os.fdopen
        owner = self
        class Observed:
            def __init__(self, stream):
                self.stream = stream
            def __getattr__(self, name):
                return getattr(self.stream, name)
            def __enter__(self):
                return self
            def __exit__(self, *args):
                self.stream.close()
            def read(self, size=-1):
                requests.append(size)
                data = self.stream.read(size)
                if after_read is not None and len(requests) == 1:
                    after_read()
                return data
        def by_path(path, *args, **kwargs):
            stream = path_open(path, *args, **kwargs)
            return Observed(stream) if path == owner.model and (args[0] if args else kwargs.get('mode', 'r')) == 'rb' else stream
        def by_fd(fd, *args, **kwargs):
            stream = fd_open(fd, *args, **kwargs)
            return Observed(stream) if (args[0] if args else kwargs.get('mode', 'r')) == 'rb' else stream
        with patch.object(Path, 'open', new=by_path), patch('os.fdopen', new=by_fd):
            yield requests

    def test_model_reads_are_bounded_chunks(self):
        data = b'x' * (2 * 1024**2 + 17)
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind):
                self.parsed.clear()
                self.save(data)
                with self.observe() as requests:
                    self.load(kind)
                self.assertTrue(requests)
                self.assertTrue(all(0 < size <= 1024**2 for size in requests), requests)
                self.assertEqual(self.parsed, [data])

    def test_oversized_descriptor_is_rejected_before_read_or_parse(self):
        real_fstat = os.fstat
        def oversized(fd):
            info = real_fstat(fd)
            fields = {key: getattr(info, key) for key in
                      ('st_mode', 'st_dev', 'st_ino', 'st_size', 'st_mtime_ns', 'st_ctime_ns')}
            fields['st_size'] = 512 * 1024**2 + 1
            return SimpleNamespace(**fields)
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind), self.observe() as requests, \
                    patch('os.fstat', side_effect=oversized):
                self.parsed.clear()
                with self.assertRaises(ValueError):
                    self.load(kind)
                self.assertEqual(requests, [])
                self.assertEqual(self.parsed, [])

    def test_empty_models_are_rejected_before_parse(self):
        self.save(b'')
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind):
                self.parsed.clear()
                with self.assertRaises(ValueError):
                    self.load(kind)
                self.assertEqual(self.parsed, [])

    def test_growing_models_are_rejected_before_parse(self):
        def grow():
            with self.model.open('ab') as stream:
                stream.write(b'new bytes')
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind):
                self.parsed.clear()
                self.save(self.data)
                with self.observe(grow):
                    with self.assertRaises(ValueError):
                        self.load(kind)
                self.assertEqual(self.parsed, [])

    def test_truncated_models_are_rejected_before_parse(self):
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind):
                self.parsed.clear()
                self.save(self.data)
                with self.observe(lambda: self.model.write_bytes(b'x')):
                    with self.assertRaises(ValueError):
                        self.load(kind)
                self.assertEqual(self.parsed, [])

    def test_same_size_edits_are_rejected_before_parse(self):
        def edit():
            self.model.write_bytes(b'z' * len(self.data))
            # Make the metadata transition deterministic on coarse filesystems.
            os.utime(self.model, (1234567890, 1234567890))
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind):
                self.parsed.clear()
                self.save(self.data)
                with self.observe(edit):
                    with self.assertRaises(ValueError):
                        self.load(kind)
                self.assertEqual(self.parsed, [])

    def test_valid_unicode_paths_load_exact_verified_bytes(self):
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind):
                self.parsed.clear()
                self.load(kind)
                self.assertEqual(self.parsed, [self.data])

    def test_wrong_hash_never_reaches_a_parser(self):
        for kind in ('cpu', 'cuda'):
            with self.subTest(kind=kind):
                self.parsed.clear()
                with self.assertRaisesRegex(ValueError, 'changed'):
                    self.load(kind, expected='0' * 64)
                self.assertEqual(self.parsed, [])

    def test_unavailable_and_nonregular_inputs_have_neutral_errors(self):
        folder = self.root / 'not-a-model'
        folder.mkdir()
        for kind in ('cpu', 'cuda'):
            for model in (self.root / 'private-missing.onnx', folder):
                with self.subTest(kind=kind, model=model.name):
                    with self.assertRaises(ValueError) as caught:
                        self.load(kind, model=model)
                    self.assertNotIn(str(self.root), str(caught.exception))
                    self.assertEqual(self.parsed, [])

    def test_cuda_still_requires_a_fingerprint(self):
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.load('cuda', expected=None)
        self.assertEqual(self.parsed, [])

    def test_cpu_optional_fingerprint_still_uses_model_bytes(self):
        self.load('cpu', expected=None)
        self.assertEqual(self.parsed, [self.data])


if __name__ == '__main__':
    unittest.main()
