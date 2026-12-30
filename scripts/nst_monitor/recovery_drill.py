"""Offline Studio rehearsal. No installed recorder, network or real backup access."""
from hashlib import sha256
import json
import os
from pathlib import Path
from queue import Full, Queue
import shutil
import sys
import tempfile
from threading import Event, Thread

import recorder

BASE = recorder.VOLUME / 'Services/nst-ops'
STEP = recorder.INTERVAL['samples']
END = 6 * STEP


def require(ok, detail):
    if not ok:
        raise RuntimeError(detail)


def save(path, value):
    recorder.guard(path.parent)
    with path.open('x') as out:
        json.dump(value, out, allow_nan=False, sort_keys=True)


def fake(role, slot):
    return recorder.collect(role, slot, lambda key: dict(synthetic=True, source=key, slot=slot))


def exercise(root):
    # One active write plus two waiting. Advance simulated slots only after
    # observed events, so machine scheduling cannot change the expected gaps.
    pending = Queue(maxsize=2)
    blocked, resume, drained = Event(), Event(), Event()
    errors, overflow = [], []
    folder = root / 'samples'
    folder.mkdir()

    def writer():
        try:
            while (row := pending.get()) is not None:
                save(folder / '.pending', row)
                if row['slot'] == 0:
                    blocked.set()
                    resume.wait()  # always released by the producer's finally block
                recorder.guard(folder)
                (folder / '.pending').replace(folder / f"{row['slot']}.json")
                if row['slot'] == 2:
                    drained.set()
        except Exception as exc:
            errors.append(exc)
            blocked.set()
            drained.set()

    def offer(slot):
        at = slot * STEP
        row = dict(slot=slot, at=at, collected=at, pid=os.getpid(), checks=fake('samples', slot))
        try:
            pending.put_nowait(row)
        except Full:
            overflow.append(slot)

    thread = Thread(target=writer, daemon=True)
    thread.start()
    try:
        offer(0)
        require(blocked.wait(180), 'writer failed to start')
        if errors:
            raise errors[0]
        for slot in range(1, 5):
            offer(slot)
        require(overflow == [3, 4] and pending.full(), 'unexpected backpressure')

        clock = 0

        def advance(seconds):
            nonlocal clock
            clock += seconds

        recorder.run(root, 'heartbeat', lambda: clock, advance, fake)
        require((folder / '.pending').exists() and not (folder / '0.json').exists(),
                'sample writer was not blocked during independent heartbeat')
        resume.set()
        require(drained.wait(180), 'queue failed to drain')
        if errors:
            raise errors[0]
        offer(5)
    finally:
        resume.set()
        if not errors:
            pending.put(None, timeout=180)
        thread.join(180)
    if errors:
        raise errors[0]
    require(not thread.is_alive() and overflow == [3, 4], 'writer recovery failed')
    return overflow


def summarize(root):
    def forbid_fetch(*args):
        raise RuntimeError('expired window attempted a fetch')

    reports = {}
    for role, step in recorder.INTERVAL.items():
        recorder.run(root, role, now=lambda: END, fetch=forbid_fetch)
        report = json.loads((root / role / 'summary.json').read_text())
        gaps = [3, 4] if role == 'samples' else []
        expected = END // step
        require(report == dict(expected=expected, recorded=expected-len(gaps), missing=gaps),
                f'{role} gap mismatch {report}')
        for slot in set(range(expected)) - set(gaps):
            row = json.loads((root / role / f'{slot}.json').read_text())
            require(row['slot'] == slot and row['at'] == slot * step
                    and row['checks'] == fake(role, slot), 'invalid observation')
        reports[role] = report
    return reports


def manifest(root):
    files = [root / 'window.json']
    for role in recorder.INTERVAL:
        files.extend((root / role).glob('[0-9]*.json'))
    return {str(p.relative_to(root)): sha256(p.read_bytes()).hexdigest() for p in sorted(files)}


def main(parent):
    recorder.guard(parent)
    require(parent.resolve().parent == BASE and parent.name.startswith('batch-d-'),
            'use a dedicated batch-d-* directory under Studio nst-ops')
    require(shutil.disk_usage(parent).free >= 90 * 1024**3, 'less than 90 GiB free')
    run = Path(tempfile.mkdtemp(dir=parent, prefix='recovery-'))
    print(run, flush=True)
    source = run / 'synthetic'
    source.mkdir()
    save(source / 'window.json', dict(start=0, end=END))
    overflow = exercise(source)
    before = summarize(source)
    hashes = manifest(source)
    save(run / 'sha256.json', hashes)
    backup, restored = run / 'snapshot', run / 'restored'
    for src, dest in [(source, backup), (backup, restored)]:
        recorder.guard(run)
        dest.mkdir()
        for name in hashes:
            target = dest / name
            target.parent.mkdir(exist_ok=True)
            shutil.copyfile(src / name, target)
        require(manifest(dest) == hashes, f'checksum mismatch in {dest}')
    after = summarize(restored)
    require(before == after and manifest(restored) == hashes, 'restore changed evidence')
    report = dict(synthetic=True, queueCapacity=2, dropped=overflow, verifiedFiles=len(hashes),
                  original=before, restored=after)
    save(run / 'result.json', report)
    print(json.dumps(report))


if __name__ == '__main__':
    os.umask(0o077)
    main(Path(sys.argv[1]))
