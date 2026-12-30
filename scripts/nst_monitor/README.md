# NST fixed-window recorder

The installed Studio recorder and its current window are independent of this candidate. Use a new output directory for every rehearsal. Run the tests with Python 3.11+ from this folder on the mounted Studio Data volume.

    python3 -B -m unittest -v
    python3 -B stage.py /Volumes/Data/Services/nst-ops START_EPOCH

The second command creates two candidate LaunchAgent property lists. Replace START_EPOCH with integer Unix seconds for the requested start. Staging registers nothing. Validate each plist with plutil. During a separately authorized activation, use the existing Studio login job management process for that user. Review job labels first to avoid overlapping schedules. An interactive launchctl bootstrap alone expires at logout. A user LaunchAgent starts on login and cannot guarantee collection while logged out. Ensure the signed-in account can read the external volume. Missing volume or process failure triggers a throttled retry. A completed window exits successfully.

Heartbeat probes public Worker liveness each minute. Samples check Worker, standby, HTML, DWR, briefing, rain and FloodDash every two minutes. Every fifth sample checks the southern river forecast. Each role has an independent lock. One numbered JSON per observed slot preserves observed times and provider trace IDs. The next process skips old slots, even if the clock moves backwards. A stall that crosses a deadline can leave a gap. The final summary lists every missing slot. Diagnose an interruption using both series, actual check times and host boot evidence. Never fill a gap with the last known observation.

A successful HTTP response alone does not establish readiness. Inspect recent station counts, tiers and source clocks. River coverage requires five distinct reaches with finite nonnegative discharge and a snapshot within 30 minutes. It is model output. An unavailable result carries no all-clear meaning.
