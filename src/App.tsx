import React, { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { TitleTabBar } from "./components/TitleTabBar";
import { MenuBar } from "./components/MenuBar";
import { SidebarGroups } from "./components/SidebarGroups";
import { StatusBar } from "./components/StatusBar";
import { SettingsModal } from "./components/SettingsModal";
import { LightboxModal } from "./components/LightboxModal";
import { UnsavedChangesModal } from "./components/UnsavedChangesModal";
import { NoteEditor, type NoteEditorHandle } from "./components/editor/NoteEditor";
import { checkForAppUpdate } from "./lib/updater";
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
    setFindOpen,
    updateSettings,
  } = useAppStore();

  const editorRef = useRef<NoteEditorHandle>(null);
  const [editorInstance, setEditorInstance] = useState<Editor | null>(null);
  const [editorTick, setEditorTick] = useState(0);

  useEffect(() => {
    void initWorkspace();
  }, [initWorkspace]);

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
        toggleSidebar();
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
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTabId,
    closeTab,
    createNewTab,
    openExternalFile,
    openTabIds,
    saveActiveNote,
    setActiveTab,
    setFindOpen,
    toggleSidebar,
    updateSettings,
    zoomLevel,
  ]);

  if (!initialized) {
    return (
      <div
        className="flex h-full items-center justify-center text-[13px]"
        style={{ backgroundColor: "var(--np-canvas)", color: "var(--np-muted)" }}
      >
        Loading Notepad...
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden">
      <TitleTabBar />
      <MenuBar
        editor={editorInstance}
        editorTick={editorTick}
        onInsertImage={() => void editorRef.current?.insertImageFromPicker()}
        onInsertVideo={() => void editorRef.current?.insertVideoFromPicker()}
        onPasteImage={() => void editorRef.current?.pasteImageFromClipboard()}
        onUndo={() => editorRef.current?.getEditor()?.chain().focus().undo().run()}
        onRedo={() => editorRef.current?.getEditor()?.chain().focus().redo().run()}
        onInsertTimestamp={() => editorRef.current?.insertTimestamp()}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <SidebarGroups />
        <NoteEditor
          ref={editorRef}
          onEditorChange={setEditorInstance}
          onTransactionTick={() => setEditorTick((t) => t + 1)}
        />
      </div>

      <StatusBar />
      <SettingsModal />
      <LightboxModal />
      <UnsavedChangesModal />

      {toastMessage && (
        <div
          className="fixed right-4 bottom-9 z-50 rounded-md border px-3 py-1.5 text-[12px] shadow-lg"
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
