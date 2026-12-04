import { create } from "zustand";
import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import {
  api,
  docJsonHasMedia,
  docJsonToPlainText,
  EMPTY_DOC_JSON,
  fileNameFromPath,
  getExtension,
} from "../lib/tauriApi";
import { detectBestLocalAi } from "../lib/aiService";
import type { EditorStats, Group, LocalAiStatus, Note, SessionState } from "../types/note";

interface AppStore {
  initialized: boolean;
  groups: Group[];
  notes: Note[];
  openTabIds: string[];
  activeTabId: string | null;
  dirtyMap: Record<string, boolean>;
  savedSnapshots: Record<string, Note>;
  pendingCloseNoteId: string | null;

  sidebarOpen: boolean;
  theme: "system" | "light" | "dark";
  wordWrap: boolean;
  statusBarVisible: boolean;
  autoSaveOnSwitch: boolean;
  zoomLevel: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle: string;
  fontSize: number;

  findOpen: boolean;
  findReplaceMode: boolean;
  settingsOpen: boolean;
  lightboxSrc: { src: string; name: string } | null;
  editorStats: EditorStats;
  toastMessage: string | null;

  aiStatus: LocalAiStatus | null;
  aiModel: string;
  aiCustomEndpoint: string;
  refreshAiStatus: () => Promise<LocalAiStatus>;
  setAiModel: (model: string) => void;
  setAiCustomEndpoint: (endpoint: string) => void;

  initWorkspace: () => Promise<void>;
  persistSession: () => void;

  createNewTab: (groupId?: string | null) => Promise<Note>;
  openNoteInTab: (noteId: string) => void;
  closeTab: (noteId: string) => Promise<void>;
  resolveCloseTab: (action: "save" | "discard" | "cancel") => Promise<void>;
  setActiveTab: (noteId: string) => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;

  updateNoteContent: (noteId: string, contentJson: string) => void;
  renameNoteTitle: (noteId: string, title: string) => Promise<void>;
  deleteNotePermanently: (noteId: string) => Promise<void>;

  createGroup: (name: string) => Promise<void>;
  renameGroup: (id: string, name: string) => Promise<void>;
  deleteGroup: (id: string) => Promise<void>;
  reorderGroups: (fromId: string, toId: string) => Promise<void>;
  assignNoteGroup: (noteId: string, groupId: string | null) => Promise<void>;
  togglePinNote: (noteId: string) => Promise<void>;

  openExternalFile: () => Promise<void>;
  openExternalFilePath: (filePath: string) => Promise<void>;
  saveActiveNote: (saveAs?: boolean) => Promise<boolean>;
  flushAutoSaveOnExit: () => Promise<void>;

  toggleSidebar: () => void;
  setFindOpen: (open: boolean, replaceMode?: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setLightboxSrc: (val: { src: string; name: string } | null) => void;
  setEditorStats: (stats: EditorStats) => void;
  updateSettings: (
    patch: Partial<
      Pick<
        SessionState,
        | "theme"
        | "wordWrap"
        | "statusBarVisible"
        | "autoSaveOnSwitch"
        | "zoomLevel"
        | "fontFamily"
        | "fontWeight"
        | "fontStyle"
        | "fontSize"
      >
    >
  ) => void;
  showToast: (msg: string) => void;
}

let sessionTimer: number | undefined;
let toastTimer: number | undefined;

function buildSessionSnapshot(s: AppStore): SessionState {
  return {
    openTabIds: s.openTabIds,
    activeTabId: s.activeTabId,
    sidebarOpen: s.sidebarOpen,
    theme: s.theme,
    wordWrap: s.wordWrap,
    statusBarVisible: s.statusBarVisible,
    autoSaveOnSwitch: s.autoSaveOnSwitch,
    zoomLevel: s.zoomLevel,
    fontFamily: s.fontFamily,
    fontWeight: s.fontWeight,
    fontStyle: s.fontStyle,
    fontSize: s.fontSize,
  };
}

function makeUntitledNote(groupId: string | null = null): Note {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    title: "Untitled",
    groupId,
    pinned: false,
    filePath: null,
    format: "wpnote",
    contentJson: EMPTY_DOC_JSON,
    plainPreview: "",
    updatedAt: now,
    createdAt: now,
  };
}

export const useAppStore = create<AppStore>((set, get) => ({
  initialized: false,
  groups: [],
  notes: [],
  openTabIds: [],
  activeTabId: null,
  dirtyMap: {},
  savedSnapshots: {},
  pendingCloseNoteId: null,

  sidebarOpen: false,
  theme: "system",
  wordWrap: true,
  statusBarVisible: true,
  autoSaveOnSwitch: false,
  zoomLevel: 100,
  fontFamily: "Consolas",
  fontWeight: 400,
  fontStyle: "normal",
  fontSize: 14,

  findOpen: false,
  findReplaceMode: false,
  settingsOpen: false,
  lightboxSrc: null,
  editorStats: { line: 1, col: 1, charCount: 0, mediaCount: 0 },
  toastMessage: null,

  aiStatus: null,
  aiModel: localStorage.getItem("winpad_ai_model") || "qwen2.5:0.5b",
  aiCustomEndpoint: localStorage.getItem("winpad_ai_endpoint") || "",

  setAiModel: (model: string) => {
    localStorage.setItem("winpad_ai_model", model);
    set({ aiModel: model });
  },

  setAiCustomEndpoint: (endpoint: string) => {
    localStorage.setItem("winpad_ai_endpoint", endpoint);
    set({ aiCustomEndpoint: endpoint });
  },

  refreshAiStatus: async () => {
    try {
      const status = await detectBestLocalAi(get().aiCustomEndpoint);
      set((s) => {
        const nextModel =
          status.models.length > 0 && !status.models.includes(s.aiModel)
            ? status.models[0]
            : s.aiModel;
        if (nextModel !== s.aiModel) {
          localStorage.setItem("winpad_ai_model", nextModel);
        }
        return { aiStatus: status, aiModel: nextModel };
      });
      return status;
    } catch {
      const fallback: LocalAiStatus = {
        provider: "none",
        endpoint: "",
        running: false,
        installedCli: null,
        models: [],
      };
      set({ aiStatus: fallback });
      return fallback;
    }
  },

  showToast: (msg: string) => {
    window.clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = window.setTimeout(() => {
      set({ toastMessage: null });
    }, 2800);
  },

  persistSession: () => {
    window.clearTimeout(sessionTimer);
    sessionTimer = window.setTimeout(() => {
      const snapshot = buildSessionSnapshot(get());
      void api.saveSessionState(snapshot).catch(() => {});
    }, 250);
  },

  initWorkspace: async () => {
    if (get().initialized) return;
    try {
      const ws = await api.getWorkspaceState();
      let notes = ws.notes;
      let openTabIds = ws.session.openTabIds.filter((id) =>
        notes.some((n) => n.id === id)
      );
      let activeTabId =
        ws.session.activeTabId && openTabIds.includes(ws.session.activeTabId)
          ? ws.session.activeTabId
          : openTabIds[0] ?? null;

      const savedSnapshots: Record<string, Note> = {};
      for (const n of ws.notes) {
        savedSnapshots[n.id] = n;
      }

      if (notes.length === 0 || openTabIds.length === 0) {
        const fresh = makeUntitledNote();
        notes = [fresh, ...notes];
        openTabIds = [fresh.id];
        activeTabId = fresh.id;
      }

      set({
        initialized: true,
        groups: ws.groups,
        notes,
        openTabIds,
        activeTabId,
        savedSnapshots,
        sidebarOpen: ws.session.sidebarOpen,
        theme: (ws.session.theme as "system" | "light" | "dark") || "system",
        wordWrap: ws.session.wordWrap ?? true,
        statusBarVisible: ws.session.statusBarVisible ?? true,
        autoSaveOnSwitch: ws.session.autoSaveOnSwitch ?? false,
        zoomLevel: ws.session.zoomLevel || 100,
        fontFamily:
          ws.session.fontFamily === "Consolas, 'Cascadia Mono', monospace"
            ? "Consolas"
            : ws.session.fontFamily || "Consolas",
        fontWeight: ws.session.fontWeight || 400,
        fontStyle: ws.session.fontStyle || "normal",
        fontSize: ws.session.fontSize || 14,
      });
      get().persistSession();
      void get().refreshAiStatus();
    } catch (err) {
      console.error("Failed to load workspace:", err);
      const fallback = makeUntitledNote();
      set({
        initialized: true,
        notes: [fallback],
        openTabIds: [fallback.id],
        activeTabId: fallback.id,
      });
    }
  },

  createNewTab: async (groupId?: string | null) => {
    const prevId = get().activeTabId;
    if (get().autoSaveOnSwitch && prevId && get().dirtyMap[prevId]) {
      await get().flushAutoSaveOnExit();
    }
    const note = makeUntitledNote(groupId ?? null);
    set((s) => ({
      notes: [note, ...s.notes],
      openTabIds: [...s.openTabIds, note.id],
      activeTabId: note.id,
    }));
    get().persistSession();
    return note;
  },

  openNoteInTab: (noteId: string) => {
    const prevId = get().activeTabId;
    if (get().autoSaveOnSwitch && prevId && prevId !== noteId && get().dirtyMap[prevId]) {
      void get().flushAutoSaveOnExit();
    }
    set((s) => {
      const alreadyOpen = s.openTabIds.includes(noteId);
      return {
        openTabIds: alreadyOpen ? s.openTabIds : [...s.openTabIds, noteId],
        activeTabId: noteId,
      };
    });
    get().persistSession();
  },

  closeTab: async (noteId: string) => {
    const state = get();
    const isDirty = !!state.dirtyMap[noteId];
    if (isDirty) {
      if (state.autoSaveOnSwitch) {
        await state.flushAutoSaveOnExit();
      } else {
        set({ pendingCloseNoteId: noteId });
        return;
      }
    }

    const latest = get();
    const remainingTabs = latest.openTabIds.filter((id) => id !== noteId);
    const isNeverSaved = !latest.savedSnapshots[noteId];

    set((s) => ({
      notes: isNeverSaved ? s.notes.filter((n) => n.id !== noteId) : s.notes,
    }));

    if (remainingTabs.length === 0) {
      const fresh = makeUntitledNote();
      set((s) => ({
        notes: [fresh, ...s.notes],
        openTabIds: [fresh.id],
        activeTabId: fresh.id,
      }));
      get().persistSession();
      return;
    }

    let nextActive = latest.activeTabId;
    if (latest.activeTabId === noteId) {
      const oldIdx = latest.openTabIds.indexOf(noteId);
      nextActive = remainingTabs[Math.min(oldIdx, remainingTabs.length - 1)] ?? remainingTabs[0];
    }

    set((s) => {
      const nextDirty = { ...s.dirtyMap };
      delete nextDirty[noteId];
      return {
        openTabIds: remainingTabs,
        activeTabId: nextActive,
        dirtyMap: nextDirty,
      };
    });
    get().persistSession();
  },

  resolveCloseTab: async (action) => {
    const state = get();
    const noteId = state.pendingCloseNoteId;
    if (!noteId) return;

    if (action === "cancel") {
      set({ pendingCloseNoteId: null });
      return;
    }

    if (action === "save") {
      set({ activeTabId: noteId, pendingCloseNoteId: null });
      const saved = await get().saveActiveNote(false);
      if (!saved) return;
      await get().closeTab(noteId);
      return;
    }

    // Discard unsaved edits: revert to last saved snapshot or drop if never saved
    const snapshot = state.savedSnapshots[noteId];
    set((s) => {
      const nextDirty = { ...s.dirtyMap };
      delete nextDirty[noteId];
      const nextNotes = snapshot
        ? s.notes.map((n) => (n.id === noteId ? snapshot : n))
        : s.notes.filter((n) => n.id !== noteId);
      return {
        pendingCloseNoteId: null,
        dirtyMap: nextDirty,
        notes: nextNotes,
      };
    });
    await get().closeTab(noteId);
  },

  setActiveTab: (noteId: string) => {
    const prevId = get().activeTabId;
    if (get().autoSaveOnSwitch && prevId && prevId !== noteId && get().dirtyMap[prevId]) {
      void get().flushAutoSaveOnExit();
    }
    set({ activeTabId: noteId });
    get().persistSession();
  },

  reorderTabs: (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    set((s) => {
      const next = [...s.openTabIds];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return s;
      next.splice(toIndex, 0, moved);
      return { openTabIds: next };
    });
    get().persistSession();
  },

  updateNoteContent: (noteId: string, contentJson: string) => {
    const plain = docJsonToPlainText(contentJson);
    const firstLine = plain
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    const now = new Date().toISOString();

    set((s) => {
      const notes = s.notes.map((n) => {
        if (n.id !== noteId) return n;
        // Auto-derive title for untitled notes that aren't backed by a filePath yet
        const nextTitle =
          !n.filePath && (n.title === "Untitled" || n.title === n.plainPreview.split("\n")[0]?.trim().slice(0, 36))
            ? firstLine
              ? firstLine.slice(0, 36)
              : "Untitled"
            : n.title;
        return {
          ...n,
          title: nextTitle,
          contentJson,
          plainPreview: plain.slice(0, 180),
          updatedAt: now,
        };
      });
      return {
        notes,
        dirtyMap: { ...s.dirtyMap, [noteId]: true },
      };
    });
  },

  renameNoteTitle: async (noteId: string, title: string) => {
    const trimmed = title.trim() || "Untitled";
    const now = new Date().toISOString();
    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? { ...n, title: trimmed, updatedAt: now } : n)),
      savedSnapshots: s.savedSnapshots[noteId]
        ? {
            ...s.savedSnapshots,
            [noteId]: { ...s.savedSnapshots[noteId], title: trimmed, updatedAt: now },
          }
        : s.savedSnapshots,
    }));
    const updated = get().notes.find((n) => n.id === noteId);
    if (updated && get().savedSnapshots[noteId]) {
      await api.upsertNote(updated);
    }
  },

  deleteNotePermanently: async (noteId: string) => {
    await api.deleteNote(noteId);
    const state = get();
    const remainingNotes = state.notes.filter((n) => n.id !== noteId);
    let remainingTabs = state.openTabIds.filter((id) => id !== noteId);
    let activeTabId = state.activeTabId === noteId ? remainingTabs[0] ?? null : state.activeTabId;

    if (remainingNotes.length === 0 || remainingTabs.length === 0) {
      const fresh = makeUntitledNote();
      await api.upsertNote(fresh);
      set({
        notes: [fresh, ...remainingNotes],
        openTabIds: [fresh.id],
        activeTabId: fresh.id,
      });
    } else {
      set({
        notes: remainingNotes,
        openTabIds: remainingTabs,
        activeTabId,
      });
    }
    get().persistSession();
  },

  createGroup: async (name: string) => {
    const group = await api.createGroup(name);
    set((s) => ({ groups: [...s.groups, group] }));
  },

  renameGroup: async (id: string, name: string) => {
    await api.renameGroup(id, name);
    set((s) => ({
      groups: s.groups.map((g) => (g.id === id ? { ...g, name: name.trim() } : g)),
    }));
  },

  deleteGroup: async (id: string) => {
    await api.deleteGroup(id);
    set((s) => ({
      groups: s.groups.filter((g) => g.id !== id),
      notes: s.notes.map((n) => (n.groupId === id ? { ...n, groupId: null } : n)),
    }));
  },

  reorderGroups: async (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const current = [...get().groups];
    const fromIdx = current.findIndex((g) => g.id === fromId);
    const toIdx = current.findIndex((g) => g.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;

    const [moved] = current.splice(fromIdx, 1);
    current.splice(toIdx, 0, moved);
    const updated = current.map((g, idx) => ({ ...g, sortOrder: idx }));
    set({ groups: updated });
    await api.reorderGroups(updated.map((g) => g.id)).catch(() => {});
  },

  assignNoteGroup: async (noteId: string, groupId: string | null) => {
    const isSaved = !!get().savedSnapshots[noteId];
    if (isSaved) {
      await api.setNoteGroup(noteId, groupId);
    }
    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? { ...n, groupId } : n)),
      savedSnapshots: s.savedSnapshots[noteId]
        ? {
            ...s.savedSnapshots,
            [noteId]: { ...s.savedSnapshots[noteId], groupId },
          }
        : s.savedSnapshots,
    }));
  },

  togglePinNote: async (noteId: string) => {
    const target = get().notes.find((n) => n.id === noteId);
    if (!target) return;
    const nextPinned = !target.pinned;
    if (get().savedSnapshots[noteId]) {
      await api.setNotePinned(noteId, nextPinned);
    }
    set((s) => ({
      notes: s.notes.map((n) => (n.id === noteId ? { ...n, pinned: nextPinned } : n)),
      savedSnapshots: s.savedSnapshots[noteId]
        ? {
            ...s.savedSnapshots,
            [noteId]: { ...s.savedSnapshots[noteId], pinned: nextPinned },
          }
        : s.savedSnapshots,
    }));
  },

  openExternalFile: async () => {
    const selected = await openFileDialog({
      multiple: false,
      filters: [
        { name: "All Supported Notes", extensions: ["wpnote", "txt", "md"] },
        { name: "WinPad Note", extensions: ["wpnote"] },
        { name: "Text Documents", extensions: ["txt", "md"] },
      ],
    });
    if (typeof selected === "string") {
      await get().openExternalFilePath(selected);
    }
  },

  openExternalFilePath: async (filePath: string) => {
    const existing = get().notes.find(
      (n) => n.filePath?.toLowerCase() === filePath.toLowerCase()
    );
    if (existing) {
      get().openNoteInTab(existing.id);
      return;
    }

    const extContent = await api.readExternalFile(filePath);
    const now = new Date().toISOString();
    const note: Note = {
      id: crypto.randomUUID(),
      title: extContent.title,
      groupId: null,
      pinned: false,
      filePath: extContent.filePath,
      format: extContent.format,
      contentJson: extContent.contentJson,
      plainPreview: extContent.plainPreview,
      updatedAt: now,
      createdAt: now,
    };
    await api.upsertNote(note);
    set((s) => ({
      notes: [note, ...s.notes],
      openTabIds: [...s.openTabIds, note.id],
      activeTabId: note.id,
      dirtyMap: { ...s.dirtyMap, [note.id]: false },
      savedSnapshots: { ...s.savedSnapshots, [note.id]: note },
    }));
    get().persistSession();
  },

  saveActiveNote: async (saveAs = false) => {
    const state = get();
    const note = state.notes.find((n) => n.id === state.activeTabId);
    if (!note) return false;

    const hasMedia = docJsonHasMedia(note.contentJson);
    const oldPath = note.filePath;
    let targetPath = note.filePath;
    let targetFormat = note.format;
    let replacedOldTxtPath: string | null = null;

    // If a .txt file now contains media, seamlessly upgrade & replace it with .wpnote (no duplicate file)
    if (!saveAs && targetPath && targetFormat === "txt" && hasMedia) {
      targetPath = targetPath.replace(/\.txt$/i, ".wpnote");
      targetFormat = "wpnote";
      if (oldPath && oldPath.toLowerCase() !== targetPath.toLowerCase()) {
        replacedOldTxtPath = oldPath;
      }
    }

    if (saveAs || !targetPath) {
      const defaultExt = "wpnote";
      const suggestedName =
        (note.title.replace(/\.(wpnote|txt|md)$/i, "") || "Untitled").replace(
          /[\\/:*?"<>|]/g,
          "_"
        );
      const chosen = await saveFileDialog({
        defaultPath: `${suggestedName}.${defaultExt}`,
        filters: hasMedia
          ? [{ name: "WinPad Note (*.wpnote)", extensions: ["wpnote"] }]
          : [
              { name: "WinPad Note (*.wpnote)", extensions: ["wpnote"] },
              { name: "Text Document (*.txt)", extensions: ["txt"] },
              { name: "Markdown (*.md)", extensions: ["md"] },
            ],
      });
      if (!chosen) return false;
      targetPath = chosen;
      const ext = getExtension(chosen);
      targetFormat = ext === "txt" || ext === "md" ? ext : "wpnote";
    }

    const payload =
      targetFormat === "wpnote"
        ? note.contentJson
        : docJsonToPlainText(note.contentJson);

    await api.writeExternalFile(targetPath, targetFormat, payload);

    if (replacedOldTxtPath) {
      await api.deleteExternalFile(replacedOldTxtPath).catch(() => {});
    }

    const diskFileName = fileNameFromPath(targetPath);
    const oldDiskName = oldPath ? fileNameFromPath(oldPath) : null;
    // Preserve custom user-renamed title unless the note was still Untitled or matched the old disk filename
    const shouldUseDiskName =
      !note.title ||
      note.title === "Untitled" ||
      (oldDiskName !== null && note.title === oldDiskName);
    const newTitle = shouldUseDiskName ? diskFileName : note.title;
    const updatedNote: Note = {
      ...note,
      title: newTitle,
      filePath: targetPath,
      format: targetFormat,
      updatedAt: new Date().toISOString(),
    };
    await api.upsertNote(updatedNote);

    set((s) => ({
      notes: s.notes.map((n) => (n.id === note.id ? updatedNote : n)),
      dirtyMap: { ...s.dirtyMap, [note.id]: false },
      savedSnapshots: { ...s.savedSnapshots, [note.id]: updatedNote },
    }));
    get().showToast(
      replacedOldTxtPath
        ? `Replaced ${fileNameFromPath(replacedOldTxtPath)} with ${newTitle}`
        : `Saved ${newTitle}`
    );
    return true;
  },

  flushAutoSaveOnExit: async () => {
    const state = get();
    const dirtyIds = Object.keys(state.dirtyMap).filter((id) => state.dirtyMap[id]);
    for (const id of dirtyIds) {
      const note = get().notes.find((n) => n.id === id);
      if (!note) continue;

      const hasMedia = docJsonHasMedia(note.contentJson);
      let targetPath = note.filePath;
      let targetFormat = note.format;
      let updatedNote = { ...note, updatedAt: new Date().toISOString() };

      if (targetPath) {
        let oldTxtToDelete: string | null = null;
        if (targetFormat === "txt" && hasMedia) {
          const upgraded = targetPath.replace(/\.txt$/i, ".wpnote");
          if (upgraded.toLowerCase() !== targetPath.toLowerCase()) {
            oldTxtToDelete = targetPath;
          }
          targetPath = upgraded;
          targetFormat = "wpnote";
        }

        const payload =
          targetFormat === "wpnote"
            ? note.contentJson
            : docJsonToPlainText(note.contentJson);

        await api.writeExternalFile(targetPath, targetFormat, payload).catch(() => {});
        if (oldTxtToDelete) {
          await api.deleteExternalFile(oldTxtToDelete).catch(() => {});
        }
        const oldDiskName = fileNameFromPath(updatedNote.filePath ?? targetPath);
        const shouldUseDiskName =
          !updatedNote.title ||
          updatedNote.title === "Untitled" ||
          updatedNote.title === oldDiskName;
        updatedNote = {
          ...updatedNote,
          title: shouldUseDiskName ? fileNameFromPath(targetPath) : updatedNote.title,
          filePath: targetPath,
          format: targetFormat,
        };
      }

      // Skip saving completely empty untitled drafts to SQLite
      const isEmptyDraft =
        !updatedNote.filePath &&
        !updatedNote.groupId &&
        !updatedNote.pinned &&
        updatedNote.plainPreview.trim() === "" &&
        !hasMedia;

      if (!isEmptyDraft) {
        await api.upsertNote(updatedNote).catch(() => {});
        set((s) => ({
          notes: s.notes.map((n) => (n.id === id ? updatedNote : n)),
          dirtyMap: { ...s.dirtyMap, [id]: false },
          savedSnapshots: { ...s.savedSnapshots, [id]: updatedNote },
        }));
      }
    }
    const snapshot = buildSessionSnapshot(get());
    await api.saveSessionState(snapshot).catch(() => {});
  },

  toggleSidebar: () => {
    set((s) => ({ sidebarOpen: !s.sidebarOpen }));
    get().persistSession();
  },

  setFindOpen: (open: boolean, replaceMode = false) => {
    set({ findOpen: open, findReplaceMode: replaceMode });
  },

  setSettingsOpen: (open: boolean) => set({ settingsOpen: open }),
  setLightboxSrc: (val) => set({ lightboxSrc: val }),
  setEditorStats: (stats) => set({ editorStats: stats }),

  updateSettings: (patch) => {
    set((s) => ({ ...s, ...patch }));
    get().persistSession();
  },
}));
