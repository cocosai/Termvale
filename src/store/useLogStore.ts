import { create } from "zustand";
import { apiBridge, isTauriRuntime } from "../services/bridge";
import type { LogCategory, LogEntry, LogLevel } from "../types/api";

let logReqSeq = 0;
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const MAX_CLIENT_LOGS = 2000;

interface LogState {
  logs: LogEntry[];
  loading: boolean;
  levelFilter: LogLevel | "all";
  categoryFilter: LogCategory | "all";
  searchQuery: string;
  autoScroll: boolean;

  loadLogs: () => Promise<void>;
  appendLiveEntry: (entry: LogEntry) => void;
  clearLogs: () => Promise<void>;
  exportLogs: (filePath: string, format: "json" | "text") => Promise<number>;
  setLevelFilter: (level: LogLevel | "all") => void;
  setCategoryFilter: (cat: LogCategory | "all") => void;
  setSearchQuery: (q: string) => void;
  setAutoScroll: (v: boolean) => void;
}

export const useLogStore = create<LogState>((set, get) => ({
  logs: [],
  loading: false,
  levelFilter: "all",
  categoryFilter: "all",
  searchQuery: "",
  autoScroll: true,

  loadLogs: async () => {
    if (!isTauriRuntime()) return;
    const seq = ++logReqSeq;
    set({ loading: true });
    try {
      const { levelFilter, categoryFilter, searchQuery, logs: before } = get();
      const logs = await apiBridge.listLogs(
        levelFilter === "all" ? null : levelFilter,
        categoryFilter === "all" ? null : categoryFilter,
        searchQuery.trim() || null,
      );
      if (seq !== logReqSeq) return;
      const current = get().logs;
      if (current !== before) {
        const seen = new Set([...before, ...logs].map(entry => entry.id));
        const live = current.filter(entry => !seen.has(entry.id));
        set({ logs: [...logs, ...live].slice(-MAX_CLIENT_LOGS), loading: false });
      } else {
        set({ logs, loading: false });
      }
    } catch {
      if (seq === logReqSeq) set({ loading: false });
    }
  },

  appendLiveEntry: (entry) => {
    const { levelFilter, categoryFilter, searchQuery } = get();
    if (levelFilter !== "all" && entry.level !== levelFilter) return;
    if (categoryFilter !== "all" && entry.category !== categoryFilter) return;
    const q = searchQuery.trim().toLowerCase();
    if (
      q &&
      !entry.message.toLowerCase().includes(q) &&
      !(entry.details && entry.details.toLowerCase().includes(q))
    ) {
      return;
    }
    set((s) => {
      if (s.logs.some((l) => l.id === entry.id)) return s;
      const next = [...s.logs, entry];
      return {
        logs: next.length > MAX_CLIENT_LOGS ? next.slice(next.length - MAX_CLIENT_LOGS) : next,
      };
    });
  },

  clearLogs: async () => {
    await apiBridge.clearLogs();
    ++logReqSeq;
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
    set({ logs: [], loading: false });
  },

  exportLogs: async (filePath, format) => {
    return apiBridge.exportLogs(filePath, format);
  },

  setLevelFilter: (levelFilter) => {
    set({ levelFilter });
    void get().loadLogs();
  },

  setCategoryFilter: (categoryFilter) => {
    set({ categoryFilter });
    void get().loadLogs();
  },

  setSearchQuery: (searchQuery) => {
    ++logReqSeq;
    set({ searchQuery, loading: false });
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      void get().loadLogs();
    }, 180);
  },

  setAutoScroll: (autoScroll) => set({ autoScroll }),
}));
