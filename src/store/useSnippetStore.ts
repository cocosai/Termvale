import { create } from "zustand";
import { apiBridge, isTauriRuntime } from "../services/bridge";
import type { Snippet, SnippetUpsertRequest } from "../types/api";

interface SnippetState {
  snippets: Snippet[];
  loaded: boolean;
  loadError: string | null;
  loadSnippets: () => Promise<void>;
  upsertSnippet: (req: SnippetUpsertRequest) => Promise<Snippet>;
  deleteSnippet: (id: string) => Promise<void>;
}

let loadVersion = 0;

export const useSnippetStore = create<SnippetState>((set) => ({
  snippets: [],
  loaded: false,
  loadError: null,

  loadSnippets: async () => {
    const version = ++loadVersion;
    if (!isTauriRuntime()) {
      set({ loaded: true });
      return;
    }
    try {
      const snippets = await apiBridge.listSnippets();
      if (version === loadVersion) set({ snippets, loaded: true, loadError: null });
    } catch (err) {
      if (version === loadVersion) set({ loaded: true, loadError: String(err) });
    }
  },

  upsertSnippet: async (req) => {
    const saved = await apiBridge.upsertSnippet(req);
    loadVersion++;
    set((s) => {
      const exists = s.snippets.some((x) => x.id === saved.id);
      return {
        loaded: true,
        snippets: exists
          ? s.snippets.map((x) => (x.id === saved.id ? saved : x))
          : [saved, ...s.snippets],
      };
    });
    return saved;
  },

  deleteSnippet: async (id) => {
    await apiBridge.deleteSnippet(id);
    loadVersion++;
    set((s) => ({ snippets: s.snippets.filter((x) => x.id !== id) }));
  },
}));
