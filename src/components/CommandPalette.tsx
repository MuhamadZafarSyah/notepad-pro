import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  BookOpen,
  FilePlus,
  FileText,
  FolderOpen,
  Maximize2,
  Pin,
  Search,
  Settings,
  Share2,
  Sparkles,
  Youtube,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useAppStore } from "../stores/useAppStore";

interface PaletteItem {
  id: string;
  section: "Notes & Recent" | "Groups" | "Commands";
  title: string;
  subtitle?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  editor: Editor | null;
  onExportPdf: () => void;
  onInsertYoutube: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  editor,
  onExportPdf,
  onInsertYoutube,
}) => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    notes,
    groups,
    openTabIds,
    activeTabId,
    wordWrap,
    statusBarVisible,
    alwaysOnTop,
    zenMode,
    zoomLevel,
    markdownPreviewMap,
    openNoteInTab,
    createNewTab,
    openExternalFile,
    saveActiveNote,
    toggleSidebar,
    toggleMarkdownPreview,
    toggleAlwaysOnTop,
    toggleZenMode,
    setFindOpen,
    setSettingsOpen,
    setShareOpen,
    setOpenLinkModalOpen,
    updateSettings,
  } = useAppStore();

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery("");
      setSelectedIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [commandPaletteOpen]);

  const activeNote = notes.find((n) => n.id === activeTabId);
  const isMarkdownPreview = !!(activeNote && markdownPreviewMap[activeNote.id]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const groupMap = new Map(groups.map((g) => [g.id, g.name]));

    const sortedNotes = [...notes].sort((a, b) => {
      const aOpen = openTabIds.includes(a.id) ? 1 : 0;
      const bOpen = openTabIds.includes(b.id) ? 1 : 0;
      if (aOpen !== bOpen) return bOpen - aOpen;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    const noteItems: PaletteItem[] = sortedNotes.map((n) => {
      const groupName = n.groupId ? groupMap.get(n.groupId) : undefined;
      const isOpen = openTabIds.includes(n.id);
      return {
        id: `note-${n.id}`,
        section: "Notes & Recent",
        title: n.title || "Untitled",
        subtitle: n.filePath
          ? n.filePath
          : groupName
          ? `Group: ${groupName}${n.plainPreview ? ` · ${n.plainPreview.slice(0, 50)}` : ""}`
          : n.plainPreview?.slice(0, 60) || (isOpen ? "Open tab" : "Recent note"),
        shortcut: n.id === activeTabId ? "Active" : isOpen ? "Open" : undefined,
        icon: <FileText className="h-3.5 w-3.5 opacity-80" />,
        run: () => openNoteInTab(n.id),
      };
    });

    const groupItems: PaletteItem[] = groups.map((g) => ({
      id: `group-${g.id}`,
      section: "Groups",
      title: `New note in "${g.name}"`,
      subtitle: "Create and open a note in this group",
      icon: <FolderOpen className="h-3.5 w-3.5 opacity-80" />,
      run: () => void createNewTab(g.id),
    }));

    const commandItems: PaletteItem[] = [
      {
        id: "cmd-new-tab",
        section: "Commands",
        title: "New tab",
        shortcut: "Ctrl+T",
        icon: <FilePlus className="h-3.5 w-3.5 opacity-80" />,
        run: () => void createNewTab(),
      },
      {
        id: "cmd-open-file",
        section: "Commands",
        title: "Open file from computer...",
        shortcut: "Ctrl+O",
        icon: <FolderOpen className="h-3.5 w-3.5 opacity-80" />,
        run: () => void openExternalFile(),
      },
      {
        id: "cmd-save",
        section: "Commands",
        title: "Save note",
        shortcut: "Ctrl+S",
        icon: <FileText className="h-3.5 w-3.5 opacity-80" />,
        run: () => void saveActiveNote(false),
      },
      {
        id: "cmd-md-preview",
        section: "Commands",
        title: isMarkdownPreview ? "Exit Markdown Preview" : "View as Markdown Preview",
        shortcut: "Ctrl+Shift+M",
        icon: <BookOpen className="h-3.5 w-3.5 opacity-80" />,
        run: () => toggleMarkdownPreview(),
      },
      {
        id: "cmd-zen",
        section: "Commands",
        title: zenMode ? "Exit Zen / Focus Mode" : "Enter Zen / Focus Mode",
        shortcut: "F11",
        icon: <Maximize2 className="h-3.5 w-3.5 opacity-80" />,
        run: () => toggleZenMode(),
      },
      {
        id: "cmd-pin-window",
        section: "Commands",
        title: alwaysOnTop ? "Unpin Window (Always on Top)" : "Pin Window on Top",
        icon: <Pin className="h-3.5 w-3.5 opacity-80" />,
        run: () => void toggleAlwaysOnTop(),
      },
      {
        id: "cmd-sidebar",
        section: "Commands",
        title: "Toggle Groups Sidebar",
        shortcut: "Ctrl+\\",
        icon: <FolderOpen className="h-3.5 w-3.5 opacity-80" />,
        run: () => toggleSidebar(),
      },
      {
        id: "cmd-find",
        section: "Commands",
        title: "Find in note",
        shortcut: "Ctrl+F",
        icon: <Search className="h-3.5 w-3.5 opacity-80" />,
        run: () => setFindOpen(true, false),
      },
      {
        id: "cmd-replace",
        section: "Commands",
        title: "Find & Replace",
        shortcut: "Ctrl+H",
        icon: <Search className="h-3.5 w-3.5 opacity-80" />,
        run: () => setFindOpen(true, true),
      },
      {
        id: "cmd-youtube",
        section: "Commands",
        title: "Embed YouTube video...",
        icon: <Youtube className="h-3.5 w-3.5 text-[#ff0000]" />,
        run: () => onInsertYoutube(),
      },
      {
        id: "cmd-word-wrap",
        section: "Commands",
        title: wordWrap ? "Disable Word Wrap" : "Enable Word Wrap",
        icon: <Sparkles className="h-3.5 w-3.5 opacity-80" />,
        run: () => updateSettings({ wordWrap: !wordWrap }),
      },
      {
        id: "cmd-status-bar",
        section: "Commands",
        title: statusBarVisible ? "Hide Status Bar" : "Show Status Bar",
        icon: <Sparkles className="h-3.5 w-3.5 opacity-80" />,
        run: () => updateSettings({ statusBarVisible: !statusBarVisible }),
      },
      {
        id: "cmd-zoom-in",
        section: "Commands",
        title: "Zoom In",
        shortcut: "Ctrl++",
        icon: <ZoomIn className="h-3.5 w-3.5 opacity-80" />,
        run: () => updateSettings({ zoomLevel: Math.min(250, zoomLevel + 10) }),
      },
      {
        id: "cmd-zoom-out",
        section: "Commands",
        title: "Zoom Out",
        shortcut: "Ctrl+-",
        icon: <ZoomOut className="h-3.5 w-3.5 opacity-80" />,
        run: () => updateSettings({ zoomLevel: Math.max(50, zoomLevel - 10) }),
      },
      {
        id: "cmd-share",
        section: "Commands",
        title: "Share note (Read-Only)...",
        icon: <Share2 className="h-3.5 w-3.5 opacity-80" />,
        run: () => setShareOpen(true),
      },
      {
        id: "cmd-open-link",
        section: "Commands",
        title: "Open shared link...",
        shortcut: "Ctrl+Shift+O",
        icon: <Share2 className="h-3.5 w-3.5 opacity-80" />,
        run: () => setOpenLinkModalOpen(true),
      },
      {
        id: "cmd-export-pdf",
        section: "Commands",
        title: "Export as PDF...",
        shortcut: "Ctrl+P",
        icon: <FileText className="h-3.5 w-3.5 opacity-80" />,
        run: () => onExportPdf(),
      },
      {
        id: "cmd-settings",
        section: "Commands",
        title: "Open Settings",
        icon: <Settings className="h-3.5 w-3.5 opacity-80" />,
        run: () => setSettingsOpen(true),
      },
    ];

    return [...noteItems, ...groupItems, ...commandItems];
  }, [
    notes,
    groups,
    openTabIds,
    activeTabId,
    isMarkdownPreview,
    zenMode,
    alwaysOnTop,
    wordWrap,
    statusBarVisible,
    zoomLevel,
    openNoteInTab,
    createNewTab,
    openExternalFile,
    saveActiveNote,
    toggleMarkdownPreview,
    toggleZenMode,
    toggleAlwaysOnTop,
    toggleSidebar,
    setFindOpen,
    onInsertYoutube,
    updateSettings,
    setShareOpen,
    setOpenLinkModalOpen,
    onExportPdf,
    setSettingsOpen,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 24);
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.section.toLowerCase().includes(q)
    );
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!commandPaletteOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector(
      `[data-palette-idx="${selectedIdx}"]`
    ) as HTMLElement | null;
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [commandPaletteOpen, selectedIdx]);

  if (!commandPaletteOpen) return null;

  const executeItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    setCommandPaletteOpen(false);
    item.run();
    if (item.section === "Notes & Recent" && editor) {
      requestAnimationFrame(() => editor.commands.focus());
    }
  };

  const sections: Array<"Notes & Recent" | "Groups" | "Commands"> = [
    "Notes & Recent",
    "Groups",
    "Commands",
  ];

  let flatIdx = -1;

  return (
    <div
      className="no-print winpad-animate-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-[12vh] px-3 backdrop-blur-[1px]"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setCommandPaletteOpen(false);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            if (filtered.length > 0) {
              setSelectedIdx((i) => (i + 1) % filtered.length);
            }
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (filtered.length > 0) {
              setSelectedIdx((i) => (i - 1 + filtered.length) % filtered.length);
            }
          } else if (e.key === "Enter") {
            e.preventDefault();
            executeItem(filtered[selectedIdx] ?? filtered[0]);
          }
        }}
        className="winpad-animate-modal flex max-h-[68vh] w-[540px] max-w-full flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
      >
        <div
          className="flex items-center gap-2.5 border-b px-3.5 py-2.5"
          style={{ borderColor: "var(--np-border)" }}
        >
          <Search className="h-4 w-4 shrink-0 opacity-60" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, recent files, groups, or commands..."
            className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none"
          />
          <span
            className="rounded border px-1.5 py-0.5 font-mono text-[10.5px] opacity-60"
            style={{ borderColor: "var(--np-border)" }}
          >
            Esc
          </span>
        </div>

        <div ref={listRef} className="winpad-canvas-scroll flex-1 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-[12.5px]" style={{ color: "var(--np-muted)" }}>
              No matching notes or commands
            </div>
          ) : (
            sections.map((sec) => {
              const secItems = filtered.filter((i) => i.section === sec);
              if (secItems.length === 0) return null;

              return (
                <div key={sec} className="mb-1.5 last:mb-0">
                  <div
                    className="px-2.5 py-1 text-[10.5px] font-semibold tracking-wide uppercase"
                    style={{ color: "var(--np-muted)" }}
                  >
                    {sec}
                  </div>
                  <div className="space-y-0.5">
                    {secItems.map((item) => {
                      flatIdx += 1;
                      const idx = flatIdx;
                      const active = idx === selectedIdx;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-palette-idx={idx}
                          onMouseEnter={() => setSelectedIdx(idx)}
                          onClick={() => executeItem(item)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                            active
                              ? "bg-black/8 dark:bg-white/12"
                              : "hover:bg-black/5 dark:hover:bg-white/6"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="shrink-0">{item.icon}</span>
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-medium leading-tight">
                                {item.title}
                              </div>
                              {item.subtitle && (
                                <div
                                  className="truncate text-[11px] leading-tight"
                                  style={{ color: "var(--np-muted)" }}
                                >
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                          </div>

                          {item.shortcut && (
                            <span
                              className="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]"
                              style={{
                                borderColor: "var(--np-border)",
                                color: "var(--np-muted)",
                              }}
                            >
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
