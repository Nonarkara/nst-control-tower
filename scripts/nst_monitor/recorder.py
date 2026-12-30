"""Run a fixed monitoring window. One immutable JSON file per observed slot."""
from concurrent.futures import ThreadPoolExecutor
import fcntl
import json
import os
from pathlib import Path
import sys
import time

from probe import sample, urls

VOLUME = Path('/Volumes/Data')
INTERVAL = {'heartbeat': 60, 'samples': 120}


def guard(root):
    if not VOLUME.is_mount() or not root.resolve().is_relative_to(VOLUME) or root.stat().st_dev != VOLUME.stat().st_dev:
        raise OSError('NST evidence volume unavailable')


def collect(role, slot, read=sample):
    if role == 'heartbeat':
        return {'worker': read('worker')}
    keys = [k for k in urls if k != 'rivers' or slot % 5 == 0]
    with ThreadPoolExecutor(max_workers=3) as pool:
        return dict(zip(keys, pool.map(read, keys)))


def run(root, role, now=time.time, sleep=time.sleep, fetch=collect):
    guard(root)
    window = json.loads((root / 'window.json').read_text())
    start, end = window['start'], window['end']
    step = INTERVAL[role]
    if not 0 < end - start <= 86400:
        raise ValueError('Invalid recording window')
    count = int((end - start + step - 1) // step)
    folder = root / role
    folder.mkdir(exist_ok=True)
    guard(folder)
    with (folder / '.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        seen = {int(p.stem) for p in folder.glob('[0-9]*.json') if p.stem.isdigit()}
        last = max(seen, default=-1)
        while True:
            at = now()
            if at >= end:
                break
            slot = int((at - start) // step)
            if slot <= last:
                sleep(min(30, start + (last + 1) * step - at, end - at))
                continue
            checks = fetch(role, slot)
            guard(folder)
            row = dict(slot=slot, at=at, collected=now(), pid=os.getpid(), checks=checks)
            tmp = folder / '.pending'
            tmp.write_text(json.dumps(row, allow_nan=False))
            tmp.replace(folder / f'{slot}.json')
            seen.add(slot)
            last = slot
        guard(folder)
        report = dict(expected=count, recorded=len(seen), missing=sorted(set(range(count)) - seen))
        tmp = folder / '.summary'
        tmp.write_text(json.dumps(report))
        tmp.replace(folder / 'summary.json')


if __name__ == '__main__':
    os.umask(0o077)
    run(Path(sys.argv[1]), sys.argv[2])
