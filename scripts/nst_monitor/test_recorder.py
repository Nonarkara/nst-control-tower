import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import recorder
import probe


class RecorderTests(unittest.TestCase):
    def setUp(self):
        case = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(case.cleanup)
        self.root = Path(case.name)
        (self.root / 'window.json').write_text('{"start":0,"end":600}')
        self.t = 0

    def sleep(self, n):
        self.t += n

    def execute(self, fn):
        recorder.run(self.root, 'samples', lambda: self.t, self.sleep, fn)

    def test_late_mount_lock_and_restart(self):
        with patch.object(Path, 'is_mount', return_value=False), self.assertRaises(OSError):
            self.execute(None)
        self.assertFalse((self.root / 'samples').exists())
        self.t = 121
        def read(role, slot):
            self.execute(None)
            if slot == 2:
                raise InterruptedError
            return {}
        with self.assertRaises(InterruptedError):
            self.execute(read)
        self.t = 361
        self.execute(lambda *_: {})
        path = self.root / 'samples'
        self.assertEqual(json.loads((path / 'summary.json').read_text())['missing'], [0, 2])
        self.assertEqual(len(list(path.glob('[0-9]*.json'))), 3)

    def test_clock_and_connectivity(self):
        seen = []
        def read(role, slot):
            seen.append(slot)
            if slot == 1:
                self.t -= 80
            if slot == 2:
                self.t += 260
            return {'ok': slot > 0}
        self.execute(read)
        self.assertEqual(seen, [0,1,2,4])
        self.assertTrue(json.loads((self.root/'samples/1.json').read_text())['checks']['ok'])

    def test_river_rate_and_coverage(self):
        self.assertIn('rivers', recorder.collect('samples', 5, str))
        self.assertNotIn('rivers', recorder.collect('samples', 6, str))
        now = probe.dt.datetime.now(probe.dt.timezone.utc).isoformat()
        rows = [{'id': str(i), 'discharge': 0} for i in range(5)]
        payload = dict(meta=dict(fetchedAt=now, fallbackTier='cache'), features=[dict(reaches=rows)])
        def read():
            body = json.dumps(payload).encode()+b'\n200 trace-BKK'
            with patch.object(probe.subprocess, 'check_output', return_value=body):
                return probe.sample('rivers')['ok']
        self.assertTrue(read())
        rows[0]['discharge'] = None
        self.assertFalse(read())
        rows.pop()
        self.assertFalse(read())

    def test_real_probe_retry(self):
        with patch.object(probe.subprocess, 'check_output', side_effect=[TimeoutError(), b'{"ok":true}\n200 trace']):
            self.assertFalse(probe.sample('worker')['ok'])
            self.assertTrue(probe.sample('worker')['ok'])

    def test_expired_status_and_partial_briefing(self):
        now = 1800000000
        stamp = probe.dt.datetime.fromtimestamp(now, probe.dt.timezone.utc)
        station = dict(observedAt=stamp.isoformat(), statusKnown=True, status=0)
        meta = dict(fetchedAt=stamp.isoformat(), fallbackTier='cache')
        feed = dict(meta=meta, features=[station])
        row = {}
        probe.classify('ews', row, feed, now+7200)
        self.assertTrue(row['ok'])
        probe.classify('ews', row, feed, now+7200.001)
        self.assertFalse(row['ok'])
        feed['features'] = [dict(gauges=[station], rain=[dict(observedAt='invalid')],
                                 waterMeta=meta, rainMeta=meta,
                                 gaps=['Supplementary flood context deadline exceeded'],
                                 timing={'optionalWaitMs': 2000})]
        probe.classify('briefing', row, feed, now)
        self.assertFalse(row['ok'])
        self.assertEqual(row['recentGauges'], 1)

        self.assertTrue(row['partialContext'])
        self.assertEqual(row['optionalWaitMs'], 2000)
