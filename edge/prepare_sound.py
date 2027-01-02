"""Install the optional speech and sound models. Runs only when you run it.

    python -m pip install --require-hashes -r edge/requirements-sound.txt
    python -m edge.prepare_sound --config local-analysis/catalog.json --download

Files are fetched from the sherpa-onnx project's GitHub releases, or taken from archives you already have with
--from-folder. Only the six pinned files are kept, each checked against its own fingerprint, in a folder named
"sound" beside the catalog. No recording is read and nothing is sent. Delete that folder to remove the models.
"""
import argparse
import hashlib
import importlib.util
import os
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import urllib.request

from .sound import MODELS

RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/'
# Archive, size and fingerprint, then the files wanted from it: name in the archive -> key in MODELS.
ARCHIVES = (
    ('asr-models/silero_vad.onnx', 643854, MODELS['speech-finder']['sha256'], {None: 'speech-finder'}),
    ('asr-models/sherpa-onnx-whisper-base.en.tar.bz2', 208576005, '475bc7052ce299c007f6d5d5407ba8601f819a2867f6eecee510ed17df581542', {
        'sherpa-onnx-whisper-base.en/base.en-encoder.int8.onnx': 'words-encoder',
        'sherpa-onnx-whisper-base.en/base.en-decoder.int8.onnx': 'words-decoder',
        'sherpa-onnx-whisper-base.en/base.en-tokens.txt': 'words-tokens'}),
    ('audio-tagging-models/sherpa-onnx-zipformer-small-audio-tagging-2024-04-15.tar.bz2', 111034072,
     '07e2fafcdcbc461f2816188d9b0bbafced12584030cf67d5652e549ef256a2c6', {
        'sherpa-onnx-zipformer-small-audio-tagging-2024-04-15/model.int8.onnx': 'sounds',
        'sherpa-onnx-zipformer-small-audio-tagging-2024-04-15/class_labels_indices.csv': 'sounds-labels'}),
)


def copy_exact(stream, target, size, sha256, name):
    """Write at most the expected bytes, and accept them only with the expected fingerprint."""
    digest, left = hashlib.sha256(), size
    with target.open('xb') as output:
        while block := stream.read(min(1 << 20, left + 1)):
            left -= len(block)
            if left < 0:
                break
            digest.update(block)
            output.write(block)
    if left or digest.hexdigest() != sha256:
        raise ValueError(f'{name} is not the pinned file. Nothing was installed.')


def prepare(config, *, folder=None, opener=None, archives=ARCHIVES, models=MODELS, say=print):
    """Publish <config folder>/sound in one step, or leave everything as it was."""
    config = Path(config).absolute()
    if not config.is_file():
        raise ValueError('Choose the catalog.json that the local app uses.')
    target = config.parent / 'sound'
    if target.exists() or target.is_symlink():
        raise ValueError(f'{target} already exists and was left alone. Delete it first to install the models again.')
    if shutil.disk_usage(config.parent).free < 600 * 1024**2:
        raise ValueError('Installing the models needs about 600 MiB of free disk space.')
    work = Path(tempfile.mkdtemp(prefix='.sound-setup-', dir=config.parent))
    try:
        ready = work / 'sound'
        ready.mkdir(mode=0o700)
        for place, size, sha256, wanted in archives:
            name = place.rsplit('/', 1)[1]
            say(f'{"Reading" if folder else "Downloading"} {name} ({size / 1e6:.0f} MB)')
            archive = work / name
            with (Path(folder) / name).open('rb') if folder else opener(RELEASES + place) as stream:
                copy_exact(stream, archive, size, sha256, name)
            if None in wanted:
                archive.rename(ready / models[wanted[None]]['file'])
                continue
            missing = dict(wanted)
            with tarfile.open(archive, 'r:bz2') as tar:
                for member in tar:  # Only these regular files, written under our own names.
                    key = missing.pop(member.name, None) if member.isfile() else None
                    if key:
                        spec = models[key]
                        copy_exact(tar.extractfile(member), ready / spec['file'], spec['bytes'], spec['sha256'], spec['file'])
                    if not missing:
                        break
            if missing:
                raise ValueError(f'{name} does not hold the pinned files. Nothing was installed.')
            archive.unlink()
        for file in ready.iterdir():
            file.chmod(0o600)
        os.rename(ready, target)
        return target
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--config', type=Path, required=True, help='The catalog.json that the local app uses')
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--download', action='store_true', help='Download about 320 MB from the sherpa-onnx GitHub releases')
    source.add_argument('--from-folder', type=Path, help='Use the same three files from this folder instead of downloading')
    args = parser.parse_args(argv)
    try:
        target = prepare(args.config, folder=args.from_folder, opener=lambda url: urllib.request.urlopen(url, timeout=60))
    except (OSError, ValueError, tarfile.TarError) as error:
        print(error, file=sys.stderr)
        return 1
    print(f'Speech and sound models installed in {target}.')
    if importlib.util.find_spec('sherpa_onnx') is None:
        print('Their runtime is not installed yet. Run: python -m pip install --require-hashes -r edge/requirements-sound.txt')
    print('Restart the local app, then use "Listen to this recording" under the timeline.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
