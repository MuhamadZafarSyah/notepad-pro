import { create } from "zustand";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import {
  api,
  docJsonHasMedia,
  docJsonToPlainText,
  EMPTY_DOC_JSON,
  fileNameFromPath,
  getExtension,
  isRichNoteFormat,
} from "../lib/tauriApi";
import {
  CODE_FILE_EXTENSIONS,
  convertPlainTextToCodeBlockJson,
  detectLanguageFromFileName,
  detectLanguageFromFormat,
  isCodeFormat,
} from "../lib/codeLanguages";
import {
  decodeShareLink,
  extractPlainTextFromDoc,
  ShareExpiredError,
} from "../lib/shareNote";
import {
  CloudShareError,
  decodeCloudShareToken,
  isCloudShareLink,
  isCloudShareToken,
} from "../lib/cloudShare";
import type { EditorStats, Group, Note, SessionState } from "../types/note";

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
  sidebarHoverPeek: boolean;
  alwaysOnTop: boolean;
  zenMode: boolean;
  commandPaletteOpen: boolean;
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
  findFocusTick: number;
  markdownPreviewMap: Record<string, boolean>;
  settingsOpen: boolean;
  shareOpen: boolean;
  openLinkModalOpen: boolean;
  lightboxSrc: { src: string; name: string } | null;
  editorStats: EditorStats;
  toastMessage: string | null;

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
  openSharedLink: (rawLink: string) => Promise<boolean>;
  duplicateNoteAsEditable: (noteId: string) => void;
  saveActiveNote: (saveAs?: boolean) => Promise<boolean>;
  flushAutoSaveOnExit: () => Promise<void>;

  toggleSidebar: () => void;
  setSidebarHoverPeek: (enabled: boolean) => void;
  toggleAlwaysOnTop: () => Promise<void>;
  toggleZenMode: () => void;
  setZenMode: (val: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleMarkdownPreview: (noteId?: string) => void;
  setFindOpen: (open: boolean, replaceMode?: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setShareOpen: (open: boolean) => void;
  setOpenLinkModalOpen: (open: boolean) => void;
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
const draftTimers = new Map<string, number>();

function isEmptyUntitledDraft(note: Note): boolean {
  return (
    !note.filePath &&
    !note.groupId &&
    !note.pinned &&
    note.title === "Untitled" &&
    note.plainPreview.trim() === "" &&
    !docJsonHasMedia(note.contentJson)
  );
}

function scheduleDraftDbSave(noteId: string, getState: () => AppStore) {
  const existing = draftTimers.get(noteId);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  const timer = window.setTimeout(() => {
    draftTimers.delete(noteId);
    const note = getState().notes.find((n) => n.id === noteId);
    if (!note || note.readOnly || isEmptyUntitledDraft(note)) return;
    void api.upsertNote(note).catch(() => {});
  }, 400);
  draftTimers.set(noteId, timer);
}

function clearDraftDbTimer(noteId: string) {
  const existing = draftTimers.get(noteId);
  if (existing !== undefined) {
    window.clearTimeout(existing);
    draftTimers.delete(noteId);
  }
}

function buildSessionSnapshot(s: AppStore): SessionState {
  const readOnlyIds = new Set(s.notes.filter((n) => n.readOnly).map((n) => n.id));
  const persistedTabs = s.openTabIds.filter((id) => !readOnlyIds.has(id));
  const activeTabId =
    s.activeTabId && !readOnlyIds.has(s.activeTabId)
      ? s.activeTabId
      : persistedTabs[0] ?? null;
  const dirtyNoteIds = Object.keys(s.dirtyMap).filter(
    (id) => s.dirtyMap[id] && !readOnlyIds.has(id)
  );

  return {
    openTabIds: persistedTabs,
    activeTabId,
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
    dirtyNoteIds,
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
    format: "npro",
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
  sidebarHoverPeek: localStorage.getItem("winpad_sidebar_hover_peek") !== "false",
  alwaysOnTop: false,
  zenMode: false,
  commandPaletteOpen: false,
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
  findFocusTick: 0,
  markdownPreviewMap: {},
  settingsOpen: false,
  shareOpen: false,
  openLinkModalOpen: false,
  lightboxSrc: null,
  editorStats: { line: 1, col: 1, charCount: 0, mediaCount: 0 },
  toastMessage: null,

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

      const restoredDirtyIds = new Set(
        (ws.session.dirtyNoteIds ?? []).filter((id) => notes.some((n) => n.id === id))
      );
      const dirtyMap: Record<string, boolean> = {};
      const savedSnapshots: Record<string, Note> = {};
      for (const n of ws.notes) {
        if (restoredDirtyIds.has(n.id)) {
          dirtyMap[n.id] = true;
          // External files retain dirty flag until Ctrl+S; unsaved drafts have no snapshot until saved
          if (n.filePath) {
            savedSnapshots[n.id] = n;
          }
        } else {
          savedSnapshots[n.id] = n;
        }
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
        dirtyMap,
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

    clearDraftDbTimer(noteId);
    if (isNeverSaved) {
      void api.deleteNote(noteId).catch(() => {});
    }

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

    // Discard unsaved edits: revert to last saved snapshot (or disk file) or drop if never saved
    clearDraftDbTimer(noteId);
    const targetNote = state.notes.find((n) => n.id === noteId);
    let snapshot = state.savedSnapshots[noteId];

    if (targetNote?.filePath && state.dirtyMap[noteId]) {
      try {
        const disk = await api.readExternalFile(targetNote.filePath);
        snapshot = {
          ...targetNote,
          title: disk.title,
          format: disk.format,
          contentJson: disk.contentJson,
          plainPreview: disk.plainPreview,
        };
      } catch {
        // Fallback to cached snapshot if file moved/deleted
      }
    }

    if (snapshot && targetNote?.filePath) {
      void api.upsertNote(snapshot).catch(() => {});
    } else if (snapshot && !state.dirtyMap[noteId]) {
      void api.upsertNote(snapshot).catch(() => {});
    } else if (!snapshot) {
      void api.deleteNote(noteId).catch(() => {});
    } else {
      void api.upsertNote(snapshot).catch(() => {});
    }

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
    const target = get().notes.find((n) => n.id === noteId);
    if (!target || target.readOnly) return;
    const wasDirty = !!get().dirtyMap[noteId];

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

    if (!wasDirty) {
      get().persistSession();
    }
    scheduleDraftDbSave(noteId, get);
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
    if (updated && (get().savedSnapshots[noteId] || !isEmptyUntitledDraft(updated))) {
      clearDraftDbTimer(noteId);
      await api.upsertNote(updated);
    }
  },

  deleteNotePermanently: async (noteId: string) => {
    const state = get();
    if (state.dirtyMap[noteId]) {
      set({ pendingCloseNoteId: noteId });
      return;
    }
    await api.deleteNote(noteId);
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
        {
          name: "All Supported Files",
          extensions: ["npro", "wpnote", "txt", "md", "log", "csv", ...CODE_FILE_EXTENSIONS],
        },
        { name: "Code Files", extensions: CODE_FILE_EXTENSIONS },
        { name: "Notepad Pro Note", extensions: ["npro", "wpnote"] },
        { name: "Text & Markdown", extensions: ["txt", "md", "log", "csv"] },
        { name: "All Files", extensions: ["*"] },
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

    try {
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
    } catch (err) {
      get().showToast(typeof err === "string" ? err : `Cannot open file: ${fileNameFromPath(filePath)}`);
    }
  },

  openSharedLink: async (rawLink: string) => {
    try {
      if (isCloudShareLink(rawLink)) {
        get().showToast("Downloading & decrypting shared note...");
      }
      const payload = await decodeShareLink(rawLink, async (token) => {
        if (!isCloudShareToken(token)) return null;
        return await decodeCloudShareToken(token);
      });
      const now = new Date().toISOString();
      const contentJson = JSON.stringify(payload.doc);
      const plainPreview = extractPlainTextFromDoc(payload.doc).slice(0, 160);

      const sharedNote: Note = {
        id: crypto.randomUUID(),
        title: payload.title || "Shared Note",
        groupId: null,
        pinned: false,
        filePath: null,
        format: payload.format || "npro",
        contentJson,
        plainPreview,
        updatedAt: now,
        createdAt: now,
        readOnly: true,
        shareExpiresAt: payload.exp ?? null,
      };

      set((s) => {
        const active = s.notes.find((n) => n.id === s.activeTabId);
        const replaceEmptyUntitled =
          active &&
          !active.readOnly &&
          !active.filePath &&
          !active.groupId &&
          !active.pinned &&
          !s.dirtyMap[active.id] &&
          !s.savedSnapshots[active.id] &&
          active.title === "Untitled" &&
          active.plainPreview.trim() === "" &&
          !docJsonHasMedia(active.contentJson);

        if (replaceEmptyUntitled && active) {
          return {
            notes: [sharedNote, ...s.notes.filter((n) => n.id !== active.id)],
            openTabIds: s.openTabIds.map((id) => (id === active.id ? sharedNote.id : id)),
            activeTabId: sharedNote.id,
          };
        }

        return {
          notes: [sharedNote, ...s.notes],
          openTabIds: [...s.openTabIds, sharedNote.id],
          activeTabId: sharedNote.id,
        };
      });

      get().showToast(`Opened "${sharedNote.title}" (Read-Only)`);
      return true;
    } catch (err) {
      if (err instanceof ShareExpiredError) {
        get().showToast(`Share link for "${err.title}" has expired.`);
      } else if (err instanceof CloudShareError) {
        get().showToast(err.message);
      } else if (typeof err === "string") {
        // Rejected Tauri commands throw plain strings: the link itself is fine.
        get().showToast(`Cannot open shared note: ${err}`);
      } else {
        get().showToast("Invalid or corrupted Notepad Pro share link.");
      }
      return false;
    }
  },

  duplicateNoteAsEditable: (noteId: string) => {
    const source = get().notes.find((n) => n.id === noteId);
    if (!source) return;
    const now = new Date().toISOString();
    const copyNote: Note = {
      id: crypto.randomUUID(),
      title: `${source.title || "Shared Note"} (Copy)`,
      groupId: null,
      pinned: false,
      filePath: null,
      format: source.format,
      contentJson: source.contentJson,
      plainPreview: source.plainPreview,
      updatedAt: now,
      createdAt: now,
      readOnly: false,
    };

    set((s) => ({
      notes: [copyNote, ...s.notes],
      openTabIds: [...s.openTabIds, copyNote.id],
      activeTabId: copyNote.id,
      dirtyMap: { ...s.dirtyMap, [copyNote.id]: true },
    }));
    scheduleDraftDbSave(copyNote.id, get);
    get().persistSession();
    get().showToast(`Created editable copy: ${copyNote.title}`);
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
    let forceSaveAs = saveAs || !!note.readOnly;

    // If a .txt file now contains media, seamlessly upgrade & replace it with .npro (no duplicate file)
    if (!forceSaveAs && targetPath && targetFormat === "txt" && hasMedia) {
      targetPath = targetPath.replace(/\.txt$/i, ".npro");
      targetFormat = "npro";
      if (oldPath && oldPath.toLowerCase() !== targetPath.toLowerCase()) {
        replacedOldTxtPath = oldPath;
      }
    } else if (!forceSaveAs && targetPath && !isRichNoteFormat(targetFormat) && hasMedia) {
      forceSaveAs = true;
    }

    if (forceSaveAs || !targetPath) {
      const hasExistingExt = !!note.filePath && !!note.format;
      const defaultExt = hasMedia
        ? "npro"
        : hasExistingExt
        ? note.format
        : "npro";
      const baseTitle = hasExistingExt
        ? note.title.replace(/\.[^.]+$/, "")
        : note.title.replace(/\.(npro|wpnote|txt|md)$/i, "");
      const suggestedName = (baseTitle || "Untitled").replace(/[\\/:*?"<>|]/g, "_");
      const defaultSaveName =
        !hasMedia &&
        note.filePath &&
        !note.title.includes(".") &&
        note.title.toLowerCase() === note.format.toLowerCase()
          ? suggestedName
          : `${suggestedName}.${defaultExt}`;

      const codeFilter =
        !hasMedia && isCodeFormat(note.format)
          ? [
              {
                name: `${note.format.toUpperCase()} File (*.${note.format})`,
                extensions: [note.format],
              },
            ]
          : [];

      const chosen = await saveFileDialog({
        defaultPath: defaultSaveName,
        filters: hasMedia
          ? [{ name: "Notepad Pro Note (*.npro)", extensions: ["npro"] }]
          : [
              ...codeFilter,
              { name: "Notepad Pro Note (*.npro)", extensions: ["npro"] },
              { name: "Text Document (*.txt)", extensions: ["txt"] },
              { name: "Markdown (*.md)", extensions: ["md"] },
              { name: "Code Files", extensions: CODE_FILE_EXTENSIONS },
              { name: "All Files", extensions: ["*"] },
            ],
      });
      if (!chosen) return false;
      targetPath = chosen;
      const ext = getExtension(chosen);
      if (hasMedia) {
        targetFormat = "npro";
      } else if (ext) {
        targetFormat = ext;
      } else {
        targetFormat = detectLanguageFromFileName(chosen) ?? "txt";
      }
    }

    const plainText = docJsonToPlainText(note.contentJson);
    const payload = isRichNoteFormat(targetFormat) ? note.contentJson : plainText;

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

    // If an untitled/plain note was saved as a code file, upgrade its JSON to a highlighted codeBlock
    const detectedLang =
      detectLanguageFromFormat(targetFormat) ?? detectLanguageFromFileName(targetPath);
    const nextContentJson =
      !isRichNoteFormat(targetFormat) && detectedLang && !isCodeFormat(note.format)
        ? convertPlainTextToCodeBlockJson(plainText, detectedLang)
        : note.contentJson;

    const updatedNote: Note = {
      ...note,
      title: newTitle,
      filePath: targetPath,
      format: targetFormat,
      contentJson: nextContentJson,
      plainPreview:
        isRichNoteFormat(targetFormat) ? note.plainPreview : plainText.slice(0, 160),
      updatedAt: new Date().toISOString(),
      readOnly: false,
      shareExpiresAt: null,
    };
    clearDraftDbTimer(note.id);
    await api.upsertNote(updatedNote);

    set((s) => ({
      notes: s.notes.map((n) => (n.id === note.id ? updatedNote : n)),
      dirtyMap: { ...s.dirtyMap, [note.id]: false },
      savedSnapshots: { ...s.savedSnapshots, [note.id]: updatedNote },
    }));
    get().persistSession();
    get().showToast(
      replacedOldTxtPath
        ? `Replaced ${fileNameFromPath(replacedOldTxtPath)} with ${newTitle}`
        : `Saved ${newTitle}`
    );
    return true;
  },

  flushAutoSaveOnExit: async () => {
    window.clearTimeout(sessionTimer);
    for (const timer of draftTimers.values()) {
      window.clearTimeout(timer);
    }
    draftTimers.clear();

    const state = get();
    const dirtyIds = Object.keys(state.dirtyMap).filter((id) => state.dirtyMap[id]);
    for (const id of dirtyIds) {
      const note = get().notes.find((n) => n.id === id);
      if (!note || note.readOnly) continue;

      const hasMedia = docJsonHasMedia(note.contentJson);
      let targetPath = note.filePath;
      let targetFormat = note.format;
      let updatedNote = { ...note, updatedAt: new Date().toISOString() };

      // Only flush to external disk files automatically if autoSaveOnSwitch is enabled
      if (state.autoSaveOnSwitch && targetPath) {
        let oldTxtToDelete: string | null = null;
        if (targetFormat === "txt" && hasMedia) {
          const upgraded = targetPath.replace(/\.txt$/i, ".npro");
          if (upgraded.toLowerCase() !== targetPath.toLowerCase()) {
            oldTxtToDelete = targetPath;
          }
          targetPath = upgraded;
          targetFormat = "npro";
        }

        const payload =
          isRichNoteFormat(targetFormat)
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

      if (!isEmptyUntitledDraft(updatedNote)) {
        await api.upsertNote(updatedNote).catch(() => {});
        if (state.autoSaveOnSwitch) {
          set((s) => ({
            notes: s.notes.map((n) => (n.id === id ? updatedNote : n)),
            dirtyMap: { ...s.dirtyMap, [id]: false },
            savedSnapshots: { ...s.savedSnapshots, [id]: updatedNote },
          }));
        } else {
          set((s) => ({
            notes: s.notes.map((n) => (n.id === id ? updatedNote : n)),
          }));
        }
      }
    }
    const snapshot = buildSessionSnapshot(get());
    await api.saveSessionState(snapshot).catch(() => {});
  },

  toggleSidebar: () => {
    set((s) => ({ sidebarOpen: !s.sidebarOpen }));
    get().persistSession();
  },

  setSidebarHoverPeek: (enabled: boolean) => {
    localStorage.setItem("winpad_sidebar_hover_peek", String(enabled));
    set({ sidebarHoverPeek: enabled });
  },

  toggleAlwaysOnTop: async () => {
    const next = !get().alwaysOnTop;
    try {
      await getCurrentWindow().setAlwaysOnTop(next);
      set({ alwaysOnTop: next });
      get().showToast(next ? "Window pinned on top." : "Window unpinned.");
    } catch {
      get().showToast("Unable to change Always on Top in this environment.");
    }
  },

  toggleZenMode: () => {
    set((s) => ({ zenMode: !s.zenMode }));
  },

  setZenMode: (val: boolean) => set({ zenMode: val }),
  setCommandPaletteOpen: (open: boolean) => set({ commandPaletteOpen: open }),

  toggleMarkdownPreview: (noteId?: string) => {
    set((s) => {
      const targetId = noteId ?? s.activeTabId;
      if (!targetId) return s;
      return {
        markdownPreviewMap: {
          ...s.markdownPreviewMap,
          [targetId]: !s.markdownPreviewMap[targetId],
        },
      };
    });
  },

  setFindOpen: (open: boolean, replaceMode = false) => {
    set((s) => ({
      findOpen: open,
      findReplaceMode: replaceMode,
      findFocusTick: open ? s.findFocusTick + 1 : s.findFocusTick,
    }));
  },

  setSettingsOpen: (open: boolean) => set({ settingsOpen: open }),
  setShareOpen: (open: boolean) => set({ shareOpen: open }),
  setOpenLinkModalOpen: (open: boolean) => set({ openLinkModalOpen: open }),
  setLightboxSrc: (val) => set({ lightboxSrc: val }),
  setEditorStats: (stats) => set({ editorStats: stats }),

  updateSettings: (patch) => {
    set((s) => ({ ...s, ...patch }));
    get().persistSession();
  },
}));
