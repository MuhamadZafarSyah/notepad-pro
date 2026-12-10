import { create } from "zustand";
import {
  clearAiToken,
  fetchAiQuota,
  isAiConfigured,
  loadAiEnabled,
  saveAiEnabled,
  type AiQuota,
} from "../lib/aiClient";

interface AiStore {
  /** The user accepted the privacy notice and turned AI on. Off by default. */
  enabled: boolean;
  quota: AiQuota | null;
  quotaLoading: boolean;
  /** Ask the editor to open the AI panel on the current selection (Ctrl+J, menus). */
  openRequest: number;
  setEnabled: (enabled: boolean) => void;
  setQuota: (quota: AiQuota | null) => void;
  refreshQuota: () => Promise<void>;
  resetIdentity: () => void;
  requestOpen: () => void;
}

export const useAiStore = create<AiStore>((set, get) => ({
  enabled: isAiConfigured() && loadAiEnabled(),
  quota: null,
  quotaLoading: false,
  openRequest: 0,

  setEnabled: (enabled) => {
    saveAiEnabled(enabled);
    set({ enabled });
    if (enabled) void get().refreshQuota();
  },

  setQuota: (quota) => set({ quota }),

  refreshQuota: async () => {
    if (!get().enabled || get().quotaLoading) return;
    set({ quotaLoading: true });
    try {
      set({ quota: await fetchAiQuota() });
    } catch {
      // Shown as "unknown"; the next request reports the real state.
    } finally {
      set({ quotaLoading: false });
    }
  },

  resetIdentity: () => {
    clearAiToken();
    set({ quota: null });
  },

  requestOpen: () => set((s) => ({ openRequest: s.openRequest + 1 })),
}));
