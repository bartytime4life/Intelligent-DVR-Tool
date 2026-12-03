"""Bounded model bytes shared by the CPU and live-CUDA loading adapters."""
import hashlib
import os

from .fileops import open_regular

MODEL_BYTES = 512 * 1024**2
READ_BYTES = 1024**2


def signature(info):
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def read_model(path, expected_sha256=None):
    """Read a stable ordinary file; hash exactly the bytes returned to the parser.

    The optional fingerprint preserves the CPU adapter's direct-call contract.
    Catalog callers supply it. This input-size bound is not an RSS quota.
    """
    try:
        stream = open_regular(path)
    except (OSError, ValueError):
        raise ValueError('The model is unavailable or is not an ordinary file') from None
    try:
        with stream:
            before = signature(os.fstat(stream.fileno()))
            if not 0 < before[2] <= MODEL_BYTES:
                raise ValueError('The model is empty or exceeds the 512 MiB loading limit')
            chunks, digest, count = [], hashlib.sha256(), 0
            while True:
                block = stream.read(min(READ_BYTES, before[2] - count + 1))
                if not block:
                    break
                count += len(block)
                if count > before[2]:
                    raise ValueError('The model changed during loading')
                chunks.append(block)
                digest.update(block)
            # Compare descriptor metadata with itself, including on Windows.
            if count != before[2] or signature(os.fstat(stream.fileno())) != before:
                raise ValueError('The model changed during loading')
    except OSError:
        raise ValueError('The model is unavailable or changed during loading') from None
    if expected_sha256 is not None and digest.hexdigest() != expected_sha256:
        raise ValueError('The model changed after hash verification')
    return b''.join(chunks)
