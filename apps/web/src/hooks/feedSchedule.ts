// Keep operational feeds active for unattended dashboard displays.
export function operational(path: string, interval: number) {
  return interval <= 60_000 || /\/api\/(water|flood|precip-nowcast|incidents)(\/|\?|$)/.test(path);
}

export function nextPoll(interval: number, failures: number, priority: boolean, random = Math.random()) {
  if (!failures) return interval;
  const base = priority ? Math.min(interval, 30_000)
    : Math.min(interval, 900_000, 60_000 * 2 ** Math.min(4, failures - 1));
  return Math.round(base * (0.85 + random * 0.15));
}

// A valid empty incident list can clear a warning. A gauge or summary feed
// without a single reading cannot replace the previous observation.
export function requiresEvidence(path: string) {
  return /\/api\/(water\/(gauges|rain|ews)|flood\/(operations|gauges|dam|south\/(risk|rivers))|air-quality(\/air4thai)?|mayor-desk)(\?|$)/.test(path);
}

export function reconnectDelay(priority: boolean, random = Math.random()) {
  return Math.floor(random * (priority ? 750 : 8000));
}
