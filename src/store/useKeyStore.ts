import { create } from "zustand";
import { apiBridge, isTauriRuntime } from "../services/bridge";
import type {
  KeyGenerateRequest,
  KeyImportRequest,
  KeyUpdateRequest,
  LocalKeyCandidate,
  SshKeyMeta,
} from "../types/api";

interface KeyState {
  keys: SshKeyMeta[];
  localKeys: LocalKeyCandidate[];
  loading: boolean;
  loaded: boolean;

  loadKeys: () => Promise<void>;
  loadLocalKeys: () => Promise<LocalKeyCandidate[]>;
  generateKey: (req: KeyGenerateRequest) => Promise<SshKeyMeta>;
  importKey: (req: KeyImportRequest) => Promise<SshKeyMeta>;
  importKeyFromFile: (name: string, filePath: string, passphrase?: string | null) => Promise<SshKeyMeta>;
  updateKey: (req: KeyUpdateRequest) => Promise<SshKeyMeta>;
  deleteKey: (keyId: string) => Promise<void>;
}

export const useKeyStore = create<KeyState>((set) => ({
  keys: [],
  localKeys: [],
  loading: false,
  loaded: false,

  loadKeys: async () => {
    if (!isTauriRuntime()) {
      set({ loaded: true });
      return;
    }
    set({ loading: true });
    try {
      const keys = await apiBridge.listKeys();
      set({ keys, loading: false, loaded: true });
    } catch {
      set({ loading: false, loaded: true });
    }
  },

  loadLocalKeys: async () => {
    if (!isTauriRuntime()) return [];
    try {
      const localKeys = await apiBridge.discoverLocalKeys();
      set({ localKeys });
      return localKeys;
    } catch {
      return [];
    }
  },

  generateKey: async (req) => {
    const created = await apiBridge.generateKey(req);
    set((s) => ({ keys: [created, ...s.keys] }));
    return created;
  },

  importKey: async (req) => {
    const imported = await apiBridge.importKey(req);
    set((s) => ({ keys: [imported, ...s.keys] }));
    return imported;
  },

  importKeyFromFile: async (name, filePath, passphrase) => {
    const imported = await apiBridge.importKeyFromFile(name, filePath, passphrase);
    set((s) => ({ keys: [imported, ...s.keys] }));
    return imported;
  },

  updateKey: async (req) => {
    const updated = await apiBridge.updateKey(req);
    set((s) => ({
      keys: s.keys.map((k) => (k.id === updated.id ? updated : k)),
    }));
    return updated;
  },

  deleteKey: async (keyId) => {
    await apiBridge.deleteKey(keyId);
    set((s) => ({ keys: s.keys.filter((k) => k.id !== keyId) }));
  },
}));
