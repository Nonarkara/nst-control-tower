# Studio recovery checklist for a second operator

This exercise uses only synthetic observations. Keep production, FloodDash, monitoring and required backups running independently. Leave M3, archive, live volumes containing private state and installed jobs untouched. Use the approved Studio account. Keep credentials in the operator's password manager and out of logs.

1. Record the incident time in ICT and UTC, affected role, last verified slot, next expected deadline and the operator responsible for any live decision. Compare existing public and standby evidence separately. A healthy HTTP response says nothing about fresh observations. If evidence is missing, mark the interval unknown.
2. From the reviewed Studio checkout, confirm the physical paths and available capacity below. Both paths must be on the expected external Data device, with at least 90 GiB available for this exercise. If the volume is absent, read-only, under pressure or a required backup is delayed, defer the drill. Never create a replacement mount directory.
3. Run once with Python 3.11+ in an existing dedicated batch-d-* evidence directory. Keep the log and generated recovery-* folder private. The recorder uses a simulated twelve-minute clock. Do not stage, register or restart jobs.

```sh
(
  set -eu
  umask 077
  export TMPDIR=/Volumes/Data/Services/nst-ops/batch-d-20261230
  pwd -P
  df -h . "$TMPDIR"
  log=$(mktemp "$TMPDIR/recovery-log.XXXXXXXX")
  echo "$log"
  python3 -B scripts/nst_monitor/recovery_drill.py "$TMPDIR" >"$log" 2>&1
  cat "$log"
)
```

4. Require exit zero and a new result.json. Compare synthetic and restored summaries with this table. Confirm sha256.json covers window.json and all 16 observations. The drill checks both snapshot and restored bytes, then rebuilds summaries from observations with fetching forbidden.

| Role | Expected | Recorded | Missing zero-based slots |
| --- | ---: | ---: | --- |
| heartbeat | 12 | 12 | none |
| samples | 6 | 4 | 3 and 4 |

5. If any step fails, retain the run directory, pending files and log. Record the failure, missing slots and whether the heartbeat continued. Escalate to the operator responsible for storage or service recovery. Do not infer provider downtime, fill gaps, promote a partial restore or retry in the same folder.
6. For a real incident, request separate authorization for access to verified backups and any cutover. Restore into a fresh isolated destination, verify against an independently trusted manifest, and compare revision, coverage and clock continuity before considering activation. Record public and standby checks separately, known data loss, rollback target and reviewer sign-off. Keep the previous state intact until the owner accepts recovery.

The isolated writer holds one pending file and queues two more samples. Overflow drops incoming slots and leaves visible gaps. Slot 5 proves collection resumes after draining. The candidate heartbeat recorder writes while the pending sample remains blocked. This exercises a single stalled writer. It cannot establish resilience to a host-wide stall, reboot, loss of the shared disk or corruption of real backups. The installed monitor has not acquired this queue. Same-volume synthetic copies provide no independent disaster backup.
