import { useEffect, useState } from "react";
import { API_BASE } from "../lib/apiBase";

export type SystemStatus = "healthy" | "degraded" | "down" | "unknown";

export interface AdapterHealth {
  name: string;
  status: SystemStatus;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  consecutiveFailures: number;
  totalCalls: number;
  totalErrors: number;
  ageMinutes: number | null;
}

interface HealthResponse {
  system: {
    status: SystemStatus;
    healthy: number;
    degraded: number;
    down: number;
    total: number;
  };
  adapters: AdapterHealth[];
  mqtt: { connected: boolean; messageCount: number; lastError: string | null };
  at: string;
}

function validStatus(value: unknown): value is SystemStatus {
  return value === "healthy" || value === "degraded" || value === "down" || value === "unknown";
}

export function useSystemHealth(pollMs = 30_000) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let paused = false;
    function sync() {
      if (document.hidden || navigator.onLine === false) {
        paused = true;
        clearTimeout(timer);
        active?.abort();
        active = undefined;
        if (navigator.onLine === false) {
          setHealth(null);
          setError("Offline");
        }
      } else if (paused) {
        paused = false;
        void fetchHealth();
      }
    }
    async function fetchHealth() {
      if (active || paused) return;
      const controller = new AbortController();
      active = controller;
      try {
        const res = await fetch(`${API_BASE}/api/health/detailed`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as HealthResponse;
        const system = data?.system;
        if (!validStatus(system?.status) ||
            ![system.healthy, system.degraded, system.down, system.total].every(n => Number.isInteger(n) && n >= 0) ||
            !Array.isArray(data.adapters) || !data.adapters.every(a =>
              validStatus(a?.status) && typeof a.name === "string" &&
              (a.lastErrorMessage == null || typeof a.lastErrorMessage === "string"))) {
          throw new Error("Invalid health response");
        }
        if (active === controller) {
          setHealth(data);
          setError(null);
        }
      } catch (err) {
        if (active === controller) {
          setHealth(null);
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (active === controller) {
          active = undefined;
          timer = setTimeout(fetchHealth, pollMs);
        }
      }
    }
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("offline", sync);
    window.addEventListener("online", sync);
    sync();
    void fetchHealth();
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener("online", sync);
      active?.abort();
      active = undefined;
      clearTimeout(timer);
    };
  }, [pollMs]);

  return { health, error };
}
