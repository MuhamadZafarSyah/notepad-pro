import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { TitleTabBar } from "./components/TitleTabBar";
import { MenuBar } from "./components/MenuBar";
import { SidebarGroups } from "./components/SidebarGroups";
import { StatusBar } from "./components/StatusBar";
import { SettingsModal } from "./components/SettingsModal";
import { ShareModal } from "./components/ShareModal";
import { OpenSharedLinkModal } from "./components/OpenSharedLinkModal";
import { LightboxModal } from "./components/LightboxModal";
import { UnsavedChangesModal } from "./components/UnsavedChangesModal";
import { NoteEditor, type NoteEditorHandle } from "./components/editor/NoteEditor";
import { checkForAppUpdate } from "./lib/updater";
import { api } from "./lib/tauriApi";
import { useAppStore } from "./stores/useAppStore";

export const App: React.FC = () => {
  const {
    initialized,
    theme,
    openTabIds,
    activeTabId,
    zoomLevel,
    toastMessage,
    initWorkspace,
    createNewTab,
    closeTab,
    setActiveTab,
    openExternalFile,
    saveActiveNote,
    toggleSidebar,
    toggleMarkdownPreview,
    setFindOpen,
    setOpenLinkModalOpen,
    updateSettings,
  } = useAppStore();

  const editorRef = useRef<NoteEditorHandle>(null);
  const pinchAccumRef = useRef(0);
  const pinchResetTimerRef = useRef<number | undefined>(undefined);
  const [editorInstance, setEditorInstance] = useState<Editor | null>(null);
  const [editorTick, setEditorTick] = useState(0);

  const handleExportPdf = useCallback(() => {
    const state = useAppStore.getState();
    const note = state.notes.find((n) => n.id === state.activeTabId);
    const prevTitle = document.title;
    document.title = note?.title?.replace(/\.(npro|wpnote)$/i, "") || "Untitled";
    requestAnimationFrame(() => {
      window.print();
      window.setTimeout(() => {
        document.title = prevTitle;
      }, 300);
    });
  }, []);

  useEffect(() => {
    void initWorkspace().then(async () => {
      try {
        const startupFiles = await api.getStartupFiles();
        for (const p of startupFiles) {
          await useAppStore.getState().openExternalFilePath(p);
        }
      } catch {
        // ignore in browser preview
      }
    });
  }, [initWorkspace]);

  // Persist all unsaved drafts & session state cleanly before closing the window
  useEffect(() => {
    let cancelled = false;
    let isClosing = false;
    let unlisten: (() => void) | undefined;

    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        if (isClosing) return;
        event.preventDefault();
        isClosing = true;
        try {
          await useAppStore.getState().flushAutoSaveOnExit();
        } catch {
          // ignore flush errors so window can still close
        }
        await getCurrentWindow().destroy().catch(() => {});
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  // Silent startup update check (only notifies if a newer release is available)
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const timer = window.setTimeout(() => {
      void checkForAppUpdate()
        .then((update) => {
          if (update) {
            useAppStore
              .getState()
              .showToast(`Update v${update.version} available — open Settings to install.`);
          }
        })
        .catch(() => {});
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);

  // Apply light/dark class on <html>
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const isDark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", isDark);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  // Global keyboard shortcuts matching Windows Notepad + tab accessibility (Ctrl+T, Ctrl+1..9, Ctrl+Tab)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      if (ctrl && (keyLower === "n" || keyLower === "t")) {
        e.preventDefault();
        void createNewTab();
      } else if (ctrl && e.key >= "1" && e.key <= "9") {
        e.preventDefault();
        const num = Number(e.key);
        if (openTabIds.length > 0) {
          const targetIdx =
            num === 9 && openTabIds.length > 9
              ? openTabIds.length - 1
              : Math.min(num - 1, openTabIds.length - 1);
          const targetId = openTabIds[targetIdx];
          if (targetId) setActiveTab(targetId);
        }
      } else if (ctrl && e.key === "Tab") {
        e.preventDefault();
        if (openTabIds.length > 1 && activeTabId) {
          const idx = openTabIds.indexOf(activeTabId);
          const delta = e.shiftKey ? -1 : 1;
          const nextIdx = (idx + delta + openTabIds.length) % openTabIds.length;
          setActiveTab(openTabIds[nextIdx]);
        }
      } else if (ctrl && keyLower === "p") {
        e.preventDefault();
        handleExportPdf();
      } else if (ctrl && e.shiftKey && keyLower === "o") {
        e.preventDefault();
        setOpenLinkModalOpen(true);
      } else if (ctrl && keyLower === "o") {
        e.preventDefault();
        void openExternalFile();
      } else if (ctrl && e.shiftKey && keyLower === "s") {
        e.preventDefault();
        void saveActiveNote(true);
      } else if (ctrl && keyLower === "s") {
        e.preventDefault();
        void saveActiveNote(false);
      } else if (ctrl && keyLower === "w") {
        e.preventDefault();
        if (activeTabId) void closeTab(activeTabId);
      } else if (ctrl && (e.key === "\\" || e.code === "Backslash")) {
        e.preventDefault();
        if (e.repeat) return;
        toggleSidebar();
      } else if (ctrl && e.shiftKey && keyLower === "m") {
        e.preventDefault();
        toggleMarkdownPreview();
      } else if (ctrl && keyLower === "f") {
        e.preventDefault();
        setFindOpen(true, false);
      } else if (ctrl && keyLower === "h") {
        e.preventDefault();
        setFindOpen(true, true);
      } else if (ctrl && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        updateSettings({ zoomLevel: Math.min(250, zoomLevel + 10) });
      } else if (ctrl && e.key === "-") {
        e.preventDefault();
        updateSettings({ zoomLevel: Math.max(50, zoomLevel - 10) });
      } else if (ctrl && e.key === "0") {
        e.preventDefault();
        updateSettings({ zoomLevel: 100 });
      } else if (e.key === "F5") {
        e.preventDefault();
        editorRef.current?.insertTimestamp();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    activeTabId,
    closeTab,
    createNewTab,
    handleExportPdf,
    openExternalFile,
    openTabIds,
    saveActiveNote,
    setActiveTab,
    setFindOpen,
    setOpenLinkModalOpen,
    toggleSidebar,
    toggleMarkdownPreview,
    updateSettings,
    zoomLevel,
  ]);

  // Dedicated capture-phase wheel & 2-finger touch listener for Ctrl+Scroll & trackpad pinch-to-zoom
  useEffect(() => {
    const applyZoomStep = (stepDelta: number) => {
      if (stepDelta === 0) return;
      const currentZoom = useAppStore.getState().zoomLevel;
      const nextZoom = Math.min(250, Math.max(50, currentZoom + stepDelta));
      if (nextZoom !== currentZoom) {
        updateSettings({ zoomLevel: nextZoom });
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (e.deltaY === 0) return;

      const normDeltaY =
        e.deltaMode === 1
          ? e.deltaY * 16
          : e.deltaMode === 2
          ? e.deltaY * 120
          : e.deltaY;

      if (Math.abs(normDeltaY) >= 40) {
        // Discrete mouse wheel notch
        pinchAccumRef.current = 0;
        applyZoomStep(normDeltaY < 0 ? 10 : -10);
      } else {
        // Trackpad pinch-to-zoom (continuous small deltaY values)
        pinchAccumRef.current += -normDeltaY;
        window.clearTimeout(pinchResetTimerRef.current);
        pinchResetTimerRef.current = window.setTimeout(() => {
          pinchAccumRef.current = 0;
        }, 250);

        const threshold = 3;
        if (Math.abs(pinchAccumRef.current) >= threshold) {
          const steps = Math.trunc(pinchAccumRef.current / threshold);
          pinchAccumRef.current -= steps * threshold;
          applyZoomStep(steps * 5);
        }
      }
    };

    let lastTouchDist: number | null = null;
    const getTouchDist = (t: TouchList) =>
      Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        lastTouchDist = getTouchDist(e.touches);
      } else {
        lastTouchDist = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || lastTouchDist === null) return;
      e.preventDefault();
      const dist = getTouchDist(e.touches);
      const diff = dist - lastTouchDist;
      if (Math.abs(diff) >= 14) {
        const steps = Math.trunc(diff / 14);
        lastTouchDist = dist;
        applyZoomStep(steps * 5);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        lastTouchDist = null;
      }
    };

    window.addEventListener("wheel", onWheel, { capture: true, passive: false });
    window.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    window.addEventListener("touchmove", onTouchMove, { capture: true, passive: false });
    window.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
    return () => {
      window.clearTimeout(pinchResetTimerRef.current);
      window.removeEventListener("wheel", onWheel, { capture: true });
      window.removeEventListener("touchstart", onTouchStart, { capture: true });
      window.removeEventListener("touchmove", onTouchMove, { capture: true });
      window.removeEventListener("touchend", onTouchEnd, { capture: true });
    };
  }, [updateSettings]);

  if (!initialized) {
    return (
      <div
        className="flex h-full items-center justify-center text-[13px]"
        style={{ backgroundColor: "var(--np-canvas)", color: "var(--np-muted)" }}
      >
        Loading Notepad Pro...
      </div>
    );
  }

  return (
    <div className="print-root flex h-screen w-screen flex-col overflow-hidden">
      <TitleTabBar />
      <MenuBar
        editor={editorInstance}
        editorTick={editorTick}
        onInsertImage={() => void editorRef.current?.insertImageFromPicker()}
        onInsertVideo={() => void editorRef.current?.insertVideoFromPicker()}
        onInsertAudio={() => void editorRef.current?.insertAudioFromPicker()}
        onInsertYoutube={() => editorRef.current?.insertYoutubePrompt()}
        onExportPdf={handleExportPdf}
        onPasteImage={() => void editorRef.current?.pasteImageFromClipboard()}
        onUndo={() => editorRef.current?.getEditor()?.chain().focus().undo().run()}
        onRedo={() => editorRef.current?.getEditor()?.chain().focus().redo().run()}
        onInsertTimestamp={() => editorRef.current?.insertTimestamp()}
      />

      <div className="print-scroll-reset relative flex min-h-0 flex-1 overflow-hidden">
        <SidebarGroups />
        <NoteEditor
          ref={editorRef}
          onEditorChange={setEditorInstance}
          onTransactionTick={() => setEditorTick((t) => t + 1)}
        />
      </div>

      <StatusBar />
      <SettingsModal />
      <ShareModal />
      <OpenSharedLinkModal />
      <LightboxModal />
      <UnsavedChangesModal />

      {toastMessage && (
        <div
          className="winpad-animate-toast no-print fixed right-4 bottom-9 z-50 rounded-md border px-3 py-1.5 text-[12px] shadow-lg"
          style={{
            backgroundColor: "var(--np-surface)",
            borderColor: "var(--np-border)",
            color: "var(--np-text)",
          }}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export default App;
