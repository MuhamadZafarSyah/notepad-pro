import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, Copy, X, Plus, PanelLeft, Lock, Pin, Maximize2 } from "lucide-react";
import { useAppStore } from "../stores/useAppStore";

export const TitleTabBar: React.FC = () => {
  const {
    notes,
    openTabIds,
    activeTabId,
    dirtyMap,
    sidebarOpen,
    alwaysOnTop,
    toggleSidebar,
    toggleAlwaysOnTop,
    toggleZenMode,
    setActiveTab,
    closeTab,
    createNewTab,
    reorderTabs,
  } = useAppStore();

  const [isMaximized, setIsMaximized] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const appWindow = getCurrentWindow();

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    void appWindow
      .isMaximized()
      .then((val) => {
        if (!cancelled) setIsMaximized(val);
      })
      .catch(() => {});

    void appWindow
      .onResized(async () => {
        if (cancelled) return;
        try {
          const val = await appWindow.isMaximized();
          if (!cancelled) setIsMaximized(val);
        } catch {
          // ignore in browser preview
        }
      })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [appWindow]);

  const handleMinimize = () => void appWindow.minimize().catch(() => {});
  const handleToggleMax = async () => {
    try {
      await appWindow.toggleMaximize();
      setIsMaximized(await appWindow.isMaximized());
    } catch {
      // ignore
    }
  };
  const handleClose = () => void appWindow.close().catch(() => {});

  return (
    <div
      className="no-print flex h-[38px] items-end justify-between pl-2 pr-0 select-none"
      style={{ backgroundColor: "var(--np-chrome)" }}
    >
      {/* Left: Sidebar toggle + Tabs + New Tab */}
      <div className="flex min-w-0 flex-1 items-end gap-1 pt-1">
        <button
          type="button"
          onClick={toggleSidebar}
          title="Toggle Groups Sidebar (Ctrl+\)"
          className={`mb-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-all duration-150 active:scale-95 ${
            sidebarOpen ? "bg-black/10 dark:bg-white/15" : "hover:bg-black/5 dark:hover:bg-white/10"
          }`}
          style={{ color: "var(--np-text)" }}
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        {/* Tab strip */}
        <div className="flex min-w-0 items-end gap-0.5 overflow-x-auto">
          {openTabIds.map((tabId, idx) => {
            const note = notes.find((n) => n.id === tabId);
            if (!note) return null;
            const isActive = tabId === activeTabId;
            const isDirty = !!dirtyMap[tabId];

            return (
              <div
                key={tabId}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) {
                    reorderTabs(dragIdx, idx);
                  }
                  setDragIdx(null);
                }}
                onClick={() => setActiveTab(tabId)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    void closeTab(tabId);
                  }
                }}
                className={`winpad-animate-tab group relative flex h-[32px] max-w-[200px] min-w-[76px] shrink cursor-default items-center justify-between gap-1.5 rounded-t-[7px] px-2.5 text-[12.5px] transition-all duration-150 ${
                  isActive
                    ? "font-medium shadow-[0_-1px_0_rgba(0,0,0,0.04)]"
                    : "opacity-80 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/5"
                }`}
                style={{
                  backgroundColor: isActive ? "var(--np-surface)" : "transparent",
                  color: "var(--np-text)",
                }}
              >
                <span
                  className={`pointer-events-none absolute right-2.5 bottom-0 left-2.5 h-[2px] rounded-full transition-all duration-200 ${
                    isActive ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0"
                  }`}
                  style={{ backgroundColor: "var(--np-accent)" }}
                />
                <span className="flex min-w-0 items-center gap-1 truncate">
                  {note.readOnly && (
                    <Lock
                      className="h-3 w-3 shrink-0 opacity-75"
                      style={{ color: "var(--np-accent)" }}
                    />
                  )}
                  <span className="truncate">{note.title || "Untitled"}</span>
                </span>

                <div className="flex shrink-0 items-center gap-1">
                  {isDirty && (
                    <span
                      className="h-2 w-2 rounded-full group-hover:hidden"
                      style={{ backgroundColor: "var(--np-text)" }}
                      title="Unsaved changes"
                    />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void closeTab(tabId);
                    }}
                    title="Close tab (Ctrl+W)"
                    className={`flex h-5 w-5 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/15 ${
                      isDirty ? "hidden group-hover:flex" : "opacity-70 group-hover:opacity-100"
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void createNewTab()}
          title="Add New Tab (Ctrl+T)"
          className="mb-1 ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-all duration-150 hover:bg-black/5 active:scale-90 dark:hover:bg-white/10"
          style={{ color: "var(--np-text)" }}
        >
          <Plus className="h-4 w-4" />
        </button>

        {/* Window drag spacer */}
        <div
          data-tauri-drag-region
          data-window-chrome
          onDoubleClick={handleToggleMax}
          className="h-[34px] min-w-[20px] flex-1"
        />
      </div>

      {/* Right: Quick Pin + Zen Mode + Windows 11 Caption Buttons */}
      <div data-window-chrome className="flex h-full shrink-0 items-center">
        <button
          type="button"
          onClick={() => void toggleAlwaysOnTop()}
          title={alwaysOnTop ? "Unpin Window (Always on Top)" : "Pin Window on Top"}
          className={`flex h-full w-[34px] items-center justify-center transition-colors hover:bg-black/5 dark:hover:bg-white/10 ${
            alwaysOnTop ? "bg-[#0067c0]/12 dark:bg-[#4cc2ff]/15" : ""
          }`}
          style={{ color: alwaysOnTop ? "var(--np-accent)" : "var(--np-muted)" }}
        >
          <Pin className={`h-3.5 w-3.5 ${alwaysOnTop ? "fill-current" : ""}`} />
        </button>
        <button
          type="button"
          onClick={toggleZenMode}
          title="Zen / Focus Mode (F11)"
          className="flex h-full w-[34px] items-center justify-center transition-colors hover:bg-black/5 dark:hover:bg-white/10"
          style={{ color: "var(--np-muted)" }}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <span className="mx-0.5 h-4 w-px bg-current opacity-12" />
        <button
          type="button"
          onClick={handleMinimize}
          title="Minimize"
          className="flex h-full w-[42px] items-center justify-center transition-colors hover:bg-black/5 dark:hover:bg-white/10"
          style={{ color: "var(--np-text)" }}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMax}
          title={isMaximized ? "Restore" : "Maximize"}
          className="flex h-full w-[42px] items-center justify-center transition-colors hover:bg-black/5 dark:hover:bg-white/10"
          style={{ color: "var(--np-text)" }}
        >
          {isMaximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={handleClose}
          title="Close"
          className="flex h-full w-[42px] items-center justify-center transition-colors hover:bg-[#c42b1c] hover:text-white"
          style={{ color: "var(--np-text)" }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
