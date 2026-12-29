import { create } from "zustand";
import { apiBridge, isTauriRuntime } from "../services/bridge";
import type {
  HostProfile,
  HostUpsertRequest,
  ImportHostCandidate,
} from "../types/api";

interface HostState {
  hosts: HostProfile[];
  loading: boolean;
  loadFailed: boolean;
  selectedGroup: string;
  searchQuery: string;

  loadHosts: () => Promise<void>;
  upsertHost: (req: HostUpsertRequest) => Promise<HostProfile>;
  deleteHost: (hostId: string) => Promise<void>;
  touchLastConnected: (hostId: string, connectedAt: string) => void;
  setDetectedOs: (hostId: string, detectedOs: string) => void;
  importSshConfig: () => Promise<HostProfile[]>;
  commitImportHosts: (
    candidates: ImportHostCandidate[],
    overrideGroup?: string | null,
    batchId?: string | null,
    selectedIndices?: number[] | null,
  ) => Promise<HostProfile[]>;
  setSelectedGroup: (group: string) => void;
  setSearchQuery: (query: string) => void;
}

export const useHostStore = create<HostState>((set) => ({
  hosts: [],
  loading: false,
  loadFailed: false,
  selectedGroup: "__all__",
  searchQuery: "",

  loadHosts: async () => {
    if (!isTauriRuntime()) {
      if (
        typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).get("demo50") === "1"
      ) {
        // Dynamically loaded ONLY in browser QA fixture mode (never bundled in main chunk!)
        const { buildDemo50Hosts } = await import("../utils/demoHosts");
        set({ hosts: buildDemo50Hosts(), loading: false });
      }
      return;
    }
    set({ loading: true, loadFailed: false });
    try {
      const hosts = await apiBridge.listHosts();
      set({ hosts, loading: false, loadFailed: false });
    } catch {
      set({ loading: false, loadFailed: true });
    }
  },

  upsertHost: async (req) => {
    const saved = await apiBridge.upsertHost(req);
    set((s) => {
      const exists = s.hosts.some((h) => h.id === saved.id);
      return {
        hosts: exists
          ? s.hosts.map((h) => (h.id === saved.id ? saved : h))
          : [saved, ...s.hosts],
      };
    });
    return saved;
  },

  deleteHost: async (hostId) => {
    await apiBridge.deleteHost(hostId);
    set((s) => ({
      hosts: s.hosts
        .filter((h) => h.id !== hostId)
        .map((h) =>
          h.proxy?.jumpHostId === hostId
            ? {
                ...h,
                proxy: { ...h.proxy, jumpHostId: null },
              }
            : h,
        ),
    }));
  },

  touchLastConnected: (hostId, connectedAt) => {
    set((s) => ({
      hosts: s.hosts.map((h) =>
        h.id === hostId ? { ...h, lastConnectedAt: connectedAt } : h,
      ),
    }));
  },

  setDetectedOs: (hostId, detectedOs) => {
    set((s) => ({
      hosts: s.hosts.map((h) =>
        h.id === hostId ? { ...h, detectedOs } : h,
      ),
    }));
  },

  importSshConfig: async () => {
    const imported = await apiBridge.importSshConfig();
    const hosts = await apiBridge.listHosts();
    set({ hosts });
    return imported;
  },

  commitImportHosts: async (candidates, overrideGroup, batchId, selectedIndices) => {
    const imported = await apiBridge.commitImportHosts(
      candidates,
      overrideGroup,
      batchId,
      selectedIndices,
    );
    const hosts = await apiBridge.listHosts();
    set({ hosts });
    return imported;
  },

  setSelectedGroup: (selectedGroup) => set({ selectedGroup }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
}));
