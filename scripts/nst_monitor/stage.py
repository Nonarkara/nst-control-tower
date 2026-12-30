"""Stage login jobs for a future, explicitly selected window. Never register jobs here."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import sys
from recorder import INTERVAL, guard


def stage(root, start):
    guard(root)
    directory = root / f'nst-{start}'
    directory.mkdir(mode=0o700)
    (directory/'window.json').write_text(json.dumps(dict(start=start, end=start+86400)))
    for role in INTERVAL:
        label = f'org.nonarkara.nst-window-{start}-{role}'
        job = dict(Label=label, RunAtLoad=True, KeepAlive={'SuccessfulExit':False},
                   ThrottleInterval=30, ProcessType='Background',
                   EnvironmentVariables=dict(TMPDIR=str(directory), PYTHONDONTWRITEBYTECODE='1'),
                   ProgramArguments=[sys.executable,'-B',str(Path(__file__).resolve().with_name('recorder.py')),str(directory),role])
        (directory/(label+'.plist')).write_bytes(plistlib.dumps(job))
    return directory


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('start', type=int, help='Unix seconds')
    args = parser.parse_args()
    print(stage(args.root.resolve(), args.start))
