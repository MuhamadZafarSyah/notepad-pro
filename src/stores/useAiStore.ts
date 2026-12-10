import { create } from "zustand";
import {
  fetchAiQuota,
  isAiConfigured,
  loadAiEnabled,
  loadAiNoticeSeen,
  loadCachedQuota,
  saveAiEnabled,
  saveAiNoticeSeen,
  saveCachedQuota,
  type AiQuota,
} from "../lib/aiClient";

interface AiStore {
  /** AI entry points are shown. On by default after install; the Settings toggle turns it off. */
  enabled: boolean;
  /** The one-time privacy notice was accepted; the panel shows it on first use until then. */
  noticeSeen: boolean;
  /** Last known quota. The server is the source of truth; this is cached for display. */
  quota: AiQuota | null;
  quotaLoading: boolean;
  /** Ask the editor to open the AI panel on the current selection (Ctrl+J, menus). */
  openRequest: number;
  setEnabled: (enabled: boolean) => void;
  acceptNotice: () => void;
  setQuota: (quota: AiQuota | null) => void;
  refreshQuota: () => Promise<void>;
  requestOpen: () => void;
}

export const useAiStore = create<AiStore>((set, get) => ({
  enabled: isAiConfigured() && loadAiEnabled(),
  noticeSeen: loadAiNoticeSeen(),
  quota: loadCachedQuota(),
  quotaLoading: false,
  openRequest: 0,

  setEnabled: (enabled) => {
    saveAiEnabled(enabled);
    set({ enabled });
  },

  acceptNotice: () => {
    saveAiNoticeSeen();
    set({ noticeSeen: true });
    void get().refreshQuota();
  },

  setQuota: (quota) => {
    saveCachedQuota(quota);
    set({ quota });
  },

  refreshQuota: async () => {
    // Asking the server for the quota creates this install's anonymous ID, so wait for consent.
    if (!get().enabled || !get().noticeSeen || get().quotaLoading) return;
    set({ quotaLoading: true });
    try {
      get().setQuota(await fetchAiQuota());
    } catch {
      // Offline: keep showing the cached value; the next request reports the real state.
    } finally {
      set({ quotaLoading: false });
    }
  },

  requestOpen: () => set((s) => ({ openRequest: s.openRequest + 1 })),
}));
