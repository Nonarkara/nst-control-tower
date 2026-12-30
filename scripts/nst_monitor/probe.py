"""Read public NST and local standby status without saving response bodies."""
import datetime as dt
import json
import math
import subprocess
import time

API = 'https://nst-control-tower-api.drnon.workers.dev/api/'
urls = {
    'worker': API + 'health',
    'studio': 'http://127.0.0.1:15274/api/health',
    'page': 'https://nst.nonarkara.org/flood-ops',
    'ews': API + 'water/ews',
    'briefing': API + 'flood/operations',
    'flooddash': 'https://flood.nonarkara.org/api/health',
    'rain': API + 'water/rain',
    'rivers': API + 'flood/south/rivers',
}
USABLE = ('live', 'cache')


def age(timestamp, now):
    try:
        value = dt.datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
        if value.tzinfo is not None:
            return now - value.timestamp()
    except (ValueError, AttributeError, OverflowError):
        pass
    return math.inf


def recent(records, now):
    return sum(0 <= age(r.get('observedAt'), now) <= 7200 for r in records)


def classify(key, row, data, now):
    if key in ('worker', 'studio', 'flooddash'):
        row.update(ok=data.get('ok') is True, revision=data.get('version'))
        return
    meta, features = data['meta'], data['features']
    row.update(tier=meta['fallbackTier'], fetched=meta['fetchedAt'],
               age=meta.get('ageMinutes'), count=len(features))
    if key == 'rivers':
        reaches = features[0]['reaches'] if len(features) == 1 else []
        ids = [v.get('id') for v in reaches]
        values = [v.get('discharge') for v in reaches]
        row['usable'] = sum(type(n) in (int, float) and math.isfinite(n) and n >= 0 for n in values)
        row['ok'] = (len(reaches) == row['usable'] == 5 and len(set(ids)) == 5
                     and all(ids) and -60 <= age(row['fetched'], now) <= 1800
                     and row['tier'] in USABLE)
    elif key in ('rain', 'ews'):
        eligible = features
        if key == 'ews':
            eligible = [s for s in features if s.get('statusKnown') is True
                        and not s.get('stale') and type(s.get('status')) is int
                        and 0 <= s['status'] <= 3]
        row['recent'] = recent(eligible, now)
        row['ok'] = row['recent'] > 0 and row['tier'] in USABLE
    elif key == 'briefing':
        brief = features[0]
        row.update(gauges=len(brief['gauges']), rain=len(brief['rain']),
                   waterTier=brief['waterMeta']['fallbackTier'], rainTier=brief['rainMeta']['fallbackTier'],
                   recentGauges=recent(brief['gauges'], now), recentRain=recent(brief['rain'], now),
                   partialContext=any(gap.startswith('Supplementary flood context') for gap in brief['gaps']))
        timing = brief.get('timing') or {}
        for field in ('observationsMs', 'optionalWaitMs', 'totalMs'):
            if type(timing.get(field)) in (int, float) and math.isfinite(timing[field]):
                row[field] = timing[field]
        row['ok'] = (row['recentGauges'] > 0 and row['recentRain'] > 0
                     and row['waterTier'] in USABLE and row['rainTier'] in USABLE)


def sample(key):
    start = time.monotonic()
    row = {'at': time.time(), 'ok': False}
    try:
        args = ['/usr/bin/curl', '-q', '-sS', '--max-time', '32', '--connect-timeout', '8',
                '-w', '\n%{http_code} %header{cf-ray}', urls[key]]
        if key == 'studio':
            args.extend(['--noproxy', '*'])
        raw = subprocess.check_output(args, timeout=36, stderr=subprocess.PIPE)
        content, status = raw.rsplit(b'\n', 1)
        code, _, ray = status.partition(b' ')
        if ray:
            row['trace'] = ray.decode('ascii')[:40]
        row['http'] = int(code)
        if code != b'200':
            row['reason'] = 'HTTP error'
        elif key == 'page':
            row['ok'] = b'/assets/index-' in content
        else:
            classify(key, row, json.loads(content), time.time())
    except Exception as exc:
        row['reason'] = type(exc).__name__
    row['seconds'] = round(time.monotonic() - start, 3)
    return row
