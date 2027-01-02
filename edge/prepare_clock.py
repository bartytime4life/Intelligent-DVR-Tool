"""Install the optional text reader for clocks printed on the picture. Runs only when you run it.

    python -m edge.prepare_clock --config local-analysis/catalog.json --download

One file of about 15 MB is fetched from the Python package index, or taken from a copy you already have with
--from-file. Only its two pinned model files are kept, each checked against its own fingerprint, in a folder
named "clock" beside the catalog. Nothing from it is run or installed as a program. No recording is read and
nothing is sent. Delete that folder to remove the models.
"""
import argparse
import os
from pathlib import Path
import shutil
import sys
import tempfile
import urllib.request
import zipfile

from .prepare_sound import copy_exact
from .printed_clock import MODELS

SOURCE = ('https://files.pythonhosted.org/packages/ba/12/1e5497183bdbe782dbb91bad1d0d2297dba4d2831b2652657f7517bfc6df/'
          'rapidocr_onnxruntime-1.4.4-py3-none-any.whl')
BYTES, SHA256 = 14915192, '971d7d5f223a7a808662229df1ef69893809d8457d834e6373d3854bc1782cbf'
FOLDER = 'rapidocr_onnxruntime/models/'


def prepare(config, *, file=None, opener=None, source=(SOURCE, BYTES, SHA256), models=MODELS, say=print):
    """Publish <config folder>/clock in one step, or leave everything as it was."""
    config = Path(config).absolute()
    if not config.is_file():
        raise ValueError('Choose the catalog.json that the local app uses.')
    target = config.parent / 'clock'
    if target.exists() or target.is_symlink():
        raise ValueError(f'{target} already exists and was left alone. Delete it first to install the text reader again.')
    place, size, sha256 = source
    work = Path(tempfile.mkdtemp(prefix='.clock-setup-', dir=config.parent))
    try:
        ready = work / 'clock'
        ready.mkdir(mode=0o700)
        say(f'{"Reading" if file else "Downloading"} the text reader ({size / 1e6:.0f} MB)')
        package = work / 'package.zip'
        with Path(file).open('rb') if file else opener(place) as stream:
            copy_exact(stream, package, size, sha256, 'The package')
        with zipfile.ZipFile(package) as packed:
            for spec in models.values():  # Only these two files, written under our own names.
                with packed.open(FOLDER + spec['file']) as stream:
                    copy_exact(stream, ready / spec['file'], spec['bytes'], spec['sha256'], spec['file'])
                (ready / spec['file']).chmod(0o600)
        os.rename(ready, target)
        return target
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--config', type=Path, required=True, help='The catalog.json that the local app uses')
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--download', action='store_true', help='Download about 15 MB from the Python package index')
    source.add_argument('--from-file', type=Path, help='Use this copy of rapidocr_onnxruntime-1.4.4-py3-none-any.whl instead of downloading')
    args = parser.parse_args(argv)
    try:
        target = prepare(args.config, file=args.from_file, opener=lambda url: urllib.request.urlopen(url, timeout=60))
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        print(error, file=sys.stderr)
        return 1
    print(f'Text reader installed in {target}.')
    print('Restart the local app, then use "Read the printed clock" under the timeline.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
