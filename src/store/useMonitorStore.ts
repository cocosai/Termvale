import { create } from "zustand";
import { apiBridge, isTauriRuntime } from "../services/bridge";
import type { ServerTelemetry } from "../types/api";

const MAX_HISTORY_POINTS = 60;
// Removing a token invalidates old polls without keeping closed session IDs forever.
const inFlightSessions = new Map<string, symbol>();

export interface SessionTelemetryHistory {
  latest: ServerTelemetry | null;
  cpu: number[];
  mem: number[];
  netRx: number[];
  netTx: number[];
  timestamps: number[];
  error: string | null;
}

interface MonitorState {
  targetSessionId: string | null;
  paused: boolean;
  bySession: Record<string, SessionTelemetryHistory>;

  setTargetSession: (sessionId: string | null) => void;
  togglePaused: () => void;
  pollSession: (sessionId: string) => Promise<void>;
  killProcess: (sessionId: string, pid: number, force: boolean) => Promise<void>;
  remapSession: (oldId: string, newId: string) => void;
  clearSession: (sessionId: string) => void;
}

function appendPoint(arr: number[], value: number): number[] {
  const next = [...arr, value];
  return next.length > MAX_HISTORY_POINTS
    ? next.slice(next.length - MAX_HISTORY_POINTS)
    : next;
}

export const useMonitorStore = create<MonitorState>((set, get) => ({
  targetSessionId: null,
  paused: false,
  bySession: {},

  setTargetSession: (targetSessionId) => set({ targetSessionId }),
  togglePaused: () => set((s) => ({ paused: !s.paused })),

  pollSession: async (sessionId) => {
    if (!isTauriRuntime()) return;
    // Prevent overlapping slow-link poll pileups!
    if (inFlightSessions.has(sessionId)) return;
    const token = Symbol();
    inFlightSessions.set(sessionId, token);

    try {
      const snap = await apiBridge.getMonitorSnapshot(sessionId);
      if (inFlightSessions.get(sessionId) !== token) return;
      set((s) => {
        const prev = s.bySession[sessionId] ?? {
          latest: null,
          cpu: [],
          mem: [],
          netRx: [],
          netTx: [],
          timestamps: [],
          error: null,
        };
        return {
          bySession: {
            ...s.bySession,
            [sessionId]: {
              latest: snap,
              cpu: appendPoint(prev.cpu, snap.cpuPercent),
              mem: appendPoint(prev.mem, snap.memPercent),
              netRx: appendPoint(prev.netRx, snap.netRxBytesPerSec),
              netTx: appendPoint(prev.netTx, snap.netTxBytesPerSec),
              timestamps: appendPoint(prev.timestamps, snap.timestampMs),
              error: null,
            },
          },
        };
      });
    } catch (err) {
      if (inFlightSessions.get(sessionId) !== token) return;
      set((s) => {
        const prev = s.bySession[sessionId] ?? {
          latest: null,
          cpu: [],
          mem: [],
          netRx: [],
          netTx: [],
          timestamps: [],
          error: null,
        };
        return {
          bySession: {
            ...s.bySession,
            [sessionId]: { ...prev, error: String(err) },
          },
        };
      });
    } finally {
      if (inFlightSessions.get(sessionId) === token) inFlightSessions.delete(sessionId);
    }
  },

  killProcess: async (sessionId, pid, force) => {
    await apiBridge.killRemoteProcess(sessionId, pid, force);
    await get().pollSession(sessionId);
  },

  remapSession: (oldId, newId) => {
    inFlightSessions.delete(oldId);
    set((s) => {
      const copy = { ...s.bySession };
      if (copy[oldId]) {
        copy[newId] = { ...copy[oldId], latest: null, error: null };
        delete copy[oldId];
      }
      return {
        bySession: copy,
        targetSessionId: s.targetSessionId === oldId ? newId : s.targetSessionId,
      };
    });
  },

  clearSession: (sessionId) => {
    inFlightSessions.delete(sessionId);
    set((s) => {
      const copy = { ...s.bySession };
      delete copy[sessionId];
      return {
        bySession: copy,
        targetSessionId: s.targetSessionId === sessionId ? null : s.targetSessionId,
      };
    });
  },
}));
