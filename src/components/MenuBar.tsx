import React, { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Code2,
  Columns2,
  ImagePlus,
  Link2,
  List,
  ListOrdered,
  Lock,
  Music,
  Paintbrush,
  Paperclip,
  Plus,
  RemoveFormatting,
  Rows2,
  Settings,
  Share2,
  Table as TableIcon,
  Video,
} from "lucide-react";
import { useAppStore } from "../stores/useAppStore";
import {
  CODE_LANGUAGE_OPTIONS,
  detectLanguageFromFormat,
  formatLanguageLabel,
  isCodeFormat,
} from "../lib/codeLanguages";
import type { MediaAlign, MediaLayoutMode } from "./editor/mediaExtensions";
import {
  detachMediaFromRow,
  getMediaContext,
  MEDIA_LAYOUT_OPTIONS,
  moveMediaInRow,
  pairWithAdjacentMedia,
  pickAndInsertMediaBeside,
  resetMediaFloatPosition,
  setMediaBehindText,
  setMediaLayoutMode,
} from "./editor/mediaLayoutUtils";

interface MenuBarProps {
  editor: Editor | null;
  editorTick: number;
  onInsertImage: () => void;
  onInsertVideo: () => void;
  onInsertAudio: () => void;
  onExportPdf: () => void;
  onPasteImage: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onInsertTimestamp: () => void;
}

type MenuKey =
  | "file"
  | "edit"
  | "insert"
  | "view"
  | "styles"
  | "lists"
  | "link"
  | "table"
  | "attach"
  | "codeLang"
  | null;

interface TextStyleOption {
  id: string;
  label: string;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  sizePx: number;
  weight: string;
}

const TEXT_STYLES: TextStyleOption[] = [
  { id: "h1", label: "Judul", level: 1, sizePx: 26, weight: "font-semibold" },
  { id: "h2", label: "Subjudul", level: 2, sizePx: 20, weight: "font-normal" },
  { id: "h3", label: "Judul", level: 3, sizePx: 17, weight: "font-semibold" },
  { id: "h4", label: "Subjudul", level: 4, sizePx: 15, weight: "font-semibold" },
  { id: "h5", label: "Bagian", level: 5, sizePx: 13.5, weight: "font-semibold" },
  { id: "h6", label: "Subbagian", level: 6, sizePx: 12.5, weight: "font-semibold" },
  { id: "body", label: "Isi", sizePx: 13, weight: "font-normal" },
];

export const MenuBar: React.FC<MenuBarProps> = ({
  editor,
  editorTick: _editorTick,
  onInsertImage,
  onInsertVideo,
  onInsertAudio,
  onExportPdf,
  onPasteImage,
  onUndo,
  onRedo,
  onInsertTimestamp,
}) => {
  const {
    notes,
    activeTabId,
    wordWrap,
    statusBarVisible,
    sidebarOpen,
    zoomLevel,
    createNewTab,
    openExternalFile,
    saveActiveNote,
    closeTab,
    setFindOpen,
    setSettingsOpen,
    setShareOpen,
    setOpenLinkModalOpen,
    toggleSidebar,
    updateSettings,
  } = useAppStore();

  const activeNote = notes.find((n) => n.id === activeTabId);
  const isReadOnly = !!activeNote?.readOnly;
  const isCodeFile = !!activeNote && isCodeFormat(activeNote.format);
  const inCodeBlock = !!editor?.isActive("codeBlock");
  const currentCodeLanguage =
    (editor?.getAttributes("codeBlock")?.language as string | undefined) ||
    (activeNote ? detectLanguageFromFormat(activeNote.format) : null) ||
    "plaintext";

  const applyCodeLanguage = (language: string) => {
    if (!editor) return;
    if (editor.isActive("codeBlock")) {
      editor.chain().focus().updateAttributes("codeBlock", { language }).run();
    } else if (isCodeFile && editor.state.doc.firstChild?.type.name === "codeBlock") {
      const tr = editor.state.tr.setNodeMarkup(0, undefined, {
        ...editor.state.doc.firstChild.attrs,
        language,
      });
      editor.view.dispatch(tr);
      editor.commands.focus();
    }
    setOpenMenu(null);
  };

  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [compactMode, setCompactMode] = useState(false);
  const [compactToolbarOpen, setCompactToolbarOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [tableHover, setTableHover] = useState<{ rows: number; cols: number }>({
    rows: 3,
    cols: 3,
  });
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? window.innerWidth;
      const shouldCompact = width < 760;
      setCompactMode(shouldCompact);
      if (!shouldCompact) setCompactToolbarOpen(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setCompactToolbarOpen(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, []);

  const runAndClose = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const renderItem = (
    label: string,
    shortcut: string,
    onClick: () => void,
    checked?: boolean
  ) => (
    <button
      type="button"
      onClick={() => runAndClose(onClick)}
      className="flex w-full items-center justify-between rounded px-3 py-1.5 text-left text-[12.5px] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
      style={{ color: "var(--np-text)" }}
    >
      <span className="flex items-center gap-2">
        <span className="w-3 text-center text-[11px]">{checked ? "✓" : ""}</span>
        <span>{label}</span>
      </span>
      {shortcut && (
        <span className="ml-6 text-[11.5px]" style={{ color: "var(--np-muted)" }}>
          {shortcut}
        </span>
      )}
    </button>
  );

  const menuBtnClass = (key: MenuKey) =>
    `rounded px-2 py-1 text-[12.5px] transition-all duration-150 active:scale-95 ${
      openMenu === key
        ? "bg-black/10 dark:bg-white/15"
        : "hover:bg-black/5 dark:hover:bg-white/10"
    }`;

  const fmtBtnClass = (active = false) =>
    `flex h-7 items-center justify-center rounded px-1.5 text-[12.5px] transition-all duration-150 active:scale-95 ${
      active
        ? "bg-black/12 font-semibold dark:bg-white/16"
        : "hover:bg-black/6 dark:hover:bg-white/10"
    }`;

  const selectedMediaNode =
    editor &&
    editor.state.selection instanceof NodeSelection &&
    (editor.state.selection.node.type.name === "localImage" ||
      editor.state.selection.node.type.name === "localVideo" ||
      editor.state.selection.node.type.name === "localAudio")
      ? editor.state.selection.node
      : null;

  const selectedMediaPos =
    selectedMediaNode && editor ? editor.state.selection.from : null;
  const selectedMediaCtx =
    editor && selectedMediaPos !== null
      ? getMediaContext(editor, selectedMediaPos)
      : null;

  const currentAlign: MediaAlign = selectedMediaNode
    ? ((selectedMediaNode.attrs.align as MediaAlign) || "left")
    : editor?.isActive({ textAlign: "center" })
    ? "center"
    : editor?.isActive({ textAlign: "right" })
    ? "right"
    : "left";

  const applyAlignment = (align: MediaAlign) => {
    if (!editor) return;
    if (selectedMediaNode && selectedMediaCtx?.inRow && selectedMediaCtx.rowPos !== null) {
      const tr = editor.state.tr.setNodeMarkup(selectedMediaCtx.rowPos, undefined, {
        ...editor.state.doc.nodeAt(selectedMediaCtx.rowPos)?.attrs,
        align,
      });
      editor.view.dispatch(tr);
    } else if (selectedMediaNode) {
      editor
        .chain()
        .focus()
        .updateAttributes(selectedMediaNode.type.name, { align })
        .run();
    } else {
      editor.chain().focus().setTextAlign(align).run();
    }
  };

  const activeHeadingLevel = ([1, 2, 3, 4, 5, 6] as const).find((lvl) =>
    editor?.isActive("heading", { level: lvl })
  );
  const activeStyleLabel = activeHeadingLevel ? `H${activeHeadingLevel}` : "H1";

  const openLinkPopover = () => {
    if (openMenu === "link") {
      setOpenMenu(null);
      return;
    }
    const existingHref = (editor?.getAttributes("link").href as string) || "";
    setLinkUrl(existingHref);
    setOpenMenu("link");
  };

  const applyLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else {
      const normalized =
        /^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)
          ? trimmed
          : `https://${trimmed}`;
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: normalized })
        .run();
    }
    setOpenMenu(null);
  };

  const inTable = !!editor?.isActive("table");

  const formattingTools = (
    <div className="flex flex-wrap items-center justify-center gap-0.5">
      {/* H1 Style Dropdown */}
      <div className="relative">
        <button
          type="button"
          title="Text styles"
          onClick={() => setOpenMenu(openMenu === "styles" ? null : "styles")}
          className={fmtBtnClass(!!activeHeadingLevel || openMenu === "styles")}
        >
          <span className="min-w-[18px] text-center font-medium">{activeStyleLabel}</span>
          <ChevronDown className="ml-0.5 h-3 w-3 opacity-75" />
        </button>

        {openMenu === "styles" && (
          <div
            className="winpad-animate-pop absolute top-full left-0 z-50 mt-1.5 w-[210px] rounded-xl border p-1.5 shadow-2xl"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            {TEXT_STYLES.map((opt) => {
              const isSelected = opt.level
                ? editor?.isActive("heading", { level: opt.level })
                : !activeHeadingLevel;

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    if (!editor) return;
                    if (opt.level) {
                      editor.chain().focus().setHeading({ level: opt.level }).run();
                    } else {
                      editor.chain().focus().setParagraph().run();
                    }
                    setOpenMenu(null);
                  }}
                  className={`relative flex w-full items-center rounded-md px-3.5 py-2 text-left transition-colors ${
                    isSelected
                      ? "bg-black/7 dark:bg-white/10"
                      : "hover:bg-black/5 dark:hover:bg-white/6"
                  }`}
                  style={{
                    fontSize: `${opt.sizePx}px`,
                    color: "var(--np-text)",
                  }}
                >
                  {isSelected && (
                    <span
                      className="absolute top-2 bottom-2 left-1 w-[3px] rounded-full"
                      style={{ backgroundColor: "var(--np-accent)" }}
                    />
                  )}
                  <span className={opt.weight}>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* List Dropdown */}
      <div className="relative">
        <button
          type="button"
          title="Lists"
          onClick={() => setOpenMenu(openMenu === "lists" ? null : "lists")}
          className={fmtBtnClass(
            !!editor?.isActive("bulletList") ||
              !!editor?.isActive("orderedList") ||
              openMenu === "lists"
          )}
        >
          <List className="h-3.5 w-3.5" />
          <ChevronDown className="ml-0.5 h-3 w-3 opacity-75" />
        </button>

        {openMenu === "lists" && (
          <div
            className="winpad-animate-pop absolute top-full left-0 z-50 mt-1.5 w-44 rounded-lg border p-1 shadow-xl"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            <button
              type="button"
              onClick={() =>
                runAndClose(() => editor?.chain().focus().toggleBulletList().run())
              }
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-[12.5px] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <List className="h-3.5 w-3.5" />
              <span>Bulleted list</span>
            </button>
            <button
              type="button"
              onClick={() =>
                runAndClose(() => editor?.chain().focus().toggleOrderedList().run())
              }
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-[12.5px] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ListOrdered className="h-3.5 w-3.5" />
              <span>Numbered list</span>
            </button>
          </div>
        )}
      </div>

      {/* Bold, Italic, Strikethrough */}
      <button
        type="button"
        title="Bold (Ctrl+B)"
        onClick={() => editor?.chain().focus().toggleBold().run()}
        className={`${fmtBtnClass(!!editor?.isActive("bold"))} w-6.5 font-bold`}
      >
        B
      </button>
      <button
        type="button"
        title="Italic (Ctrl+I)"
        onClick={() => editor?.chain().focus().toggleItalic().run()}
        className={`${fmtBtnClass(!!editor?.isActive("italic"))} w-6.5 font-serif italic`}
      >
        I
      </button>
      <button
        type="button"
        title="Strikethrough"
        onClick={() => editor?.chain().focus().toggleStrike().run()}
        className={`${fmtBtnClass(!!editor?.isActive("strike"))} w-6.5 line-through`}
      >
        S
      </button>

      {/* Link */}
      <div className="relative">
        <button
          type="button"
          title="Insert link"
          onClick={openLinkPopover}
          className={`${fmtBtnClass(!!editor?.isActive("link") || openMenu === "link")} w-6.5`}
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>

        {openMenu === "link" && (
          <form
            onSubmit={applyLink}
            className="winpad-animate-pop absolute top-full left-1/2 z-50 mt-1.5 flex w-68 -translate-x-1/2 items-center gap-1.5 rounded-lg border p-2 shadow-xl"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            <input
              autoFocus
              type="text"
              placeholder="https://example.com"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              className="flex-1 rounded border px-2 py-1 text-[12px] outline-none"
              style={{
                backgroundColor: "var(--np-canvas)",
                borderColor: "var(--np-border)",
              }}
            />
            <button
              type="submit"
              className="rounded px-2.5 py-1 text-[12px] font-medium text-white"
              style={{ backgroundColor: "var(--np-accent)" }}
            >
              Apply
            </button>
          </form>
        )}
      </div>

      {/* Table Dropdown */}
      <div className="relative">
        <button
          type="button"
          title="Insert table"
          onClick={() => setOpenMenu(openMenu === "table" ? null : "table")}
          className={fmtBtnClass(inTable || openMenu === "table")}
        >
          <TableIcon className="h-3.5 w-3.5" />
          <ChevronDown className="ml-0.5 h-3 w-3 opacity-75" />
        </button>

        {openMenu === "table" && (
          <div
            className="winpad-animate-pop absolute top-full left-0 z-50 mt-1.5 w-52 rounded-lg border p-2 shadow-xl"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: "var(--np-muted)" }}>
              Insert {tableHover.rows} × {tableHover.cols} table
            </div>
            <div className="grid grid-cols-6 gap-1">
              {Array.from({ length: 6 }).map((_, rIdx) =>
                Array.from({ length: 6 }).map((__, cIdx) => {
                  const r = rIdx + 1;
                  const c = cIdx + 1;
                  const active = r <= tableHover.rows && c <= tableHover.cols;
                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      onMouseEnter={() => setTableHover({ rows: r, cols: c })}
                      onClick={() =>
                        runAndClose(() =>
                          editor
                            ?.chain()
                            .focus()
                            .insertTable({ rows: r, cols: c, withHeaderRow: true })
                            .run()
                        )
                      }
                      className={`h-5 w-full rounded-sm border transition-colors ${
                        active
                          ? "border-[#0067c0] bg-[#0067c0]/25 dark:border-[#4cc2ff] dark:bg-[#4cc2ff]/30"
                          : "border-current/20 hover:border-current/40"
                      }`}
                    />
                  );
                })
              )}
            </div>

            {inTable && (
              <div
                className="mt-2 space-y-0.5 border-t pt-1.5 text-[12px]"
                style={{ borderColor: "var(--np-border)" }}
              >
                <button
                  type="button"
                  onClick={() => runAndClose(() => editor?.chain().focus().addRowAfter().run())}
                  className="w-full rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Add row below
                </button>
                <button
                  type="button"
                  onClick={() => runAndClose(() => editor?.chain().focus().addColumnAfter().run())}
                  className="w-full rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Add column right
                </button>
                <button
                  type="button"
                  onClick={() => runAndClose(() => editor?.chain().focus().deleteRow().run())}
                  className="w-full rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Delete row
                </button>
                <button
                  type="button"
                  onClick={() => runAndClose(() => editor?.chain().focus().deleteColumn().run())}
                  className="w-full rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Delete column
                </button>
                <button
                  type="button"
                  onClick={() => runAndClose(() => editor?.chain().focus().deleteTable().run())}
                  className="w-full rounded px-2 py-1 text-left text-red-500 hover:bg-red-500/10"
                >
                  Delete table
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Clear Formatting */}
      <button
        type="button"
        title="Clear formatting"
        onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}
        className={`${fmtBtnClass(false)} w-6.5`}
      >
        <RemoveFormatting className="h-3.5 w-3.5" />
      </button>

      <span className="mx-0.5 h-4 w-px bg-current opacity-15" />

      {/* Alignment controls (text & selected images/videos) */}
      <button
        type="button"
        title="Align Left"
        onClick={() => applyAlignment("left")}
        className={`${fmtBtnClass(currentAlign === "left")} w-6.5`}
      >
        <AlignLeft className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Align Center"
        onClick={() => applyAlignment("center")}
        className={`${fmtBtnClass(currentAlign === "center")} w-6.5`}
      >
        <AlignCenter className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Align Right"
        onClick={() => applyAlignment("right")}
        className={`${fmtBtnClass(currentAlign === "right")} w-6.5`}
      >
        <AlignRight className="h-3.5 w-3.5" />
      </button>

      {selectedMediaNode && editor && selectedMediaPos !== null && (
        <>
          <span className="mx-0.5 h-4 w-px bg-current opacity-15" />
          {selectedMediaCtx?.inRow && selectedMediaCtx.indexInRow > 0 && (
            <button
              type="button"
              title="Move media left"
              onClick={() => moveMediaInRow(editor, selectedMediaPos, "left")}
              className={`${fmtBtnClass(false)} w-6.5`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          {selectedMediaCtx?.inRow &&
            selectedMediaCtx.indexInRow < selectedMediaCtx.rowCount - 1 && (
              <button
                type="button"
                title="Move media right"
                onClick={() => moveMediaInRow(editor, selectedMediaPos, "right")}
                className={`${fmtBtnClass(false)} w-6.5`}
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          {selectedMediaCtx?.inRow && (
            <button
              type="button"
              title="Stack on separate line"
              onClick={() => detachMediaFromRow(editor, selectedMediaPos)}
              className={`${fmtBtnClass(false)} w-6.5`}
            >
              <Rows2 className="h-3.5 w-3.5" />
            </button>
          )}
          {!selectedMediaCtx?.inRow &&
            (selectedMediaCtx?.prevAdjacentMediaPos !== null ||
              selectedMediaCtx?.nextAdjacentMediaPos !== null) && (
              <button
                type="button"
                title="Place side-by-side"
                onClick={() =>
                  pairWithAdjacentMedia(
                    editor,
                    selectedMediaPos,
                    selectedMediaCtx?.prevAdjacentMediaPos !== null ? "prev" : "next"
                  )
                }
                className={`${fmtBtnClass(false)} w-6.5`}
              >
                <Columns2 className="h-3.5 w-3.5" />
              </button>
            )}
          <button
            type="button"
            title="Add media beside..."
            onClick={() => void pickAndInsertMediaBeside(editor, selectedMediaPos, "right")}
            className={`${fmtBtnClass(false)} w-6.5`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-current opacity-15" />
          <div className="flex items-center gap-0.5 rounded bg-black/5 p-0.5 dark:bg-white/6">
            {MEDIA_LAYOUT_OPTIONS.map((opt) => {
              const currentLayout =
                ((selectedMediaNode.attrs.layout as MediaLayoutMode) || "block") as MediaLayoutMode;
              const isActive = !selectedMediaCtx?.inRow && currentLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.label}
                  onClick={() => setMediaLayoutMode(editor, selectedMediaPos, opt.id)}
                  className={`rounded px-1.5 py-0.5 text-[11px] transition-colors ${
                    isActive
                      ? "bg-white font-medium shadow-xs dark:bg-white/20"
                      : "opacity-75 hover:opacity-100"
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
          {!selectedMediaCtx?.inRow &&
            selectedMediaNode.attrs.layout === "float" && (
              <>
                <button
                  type="button"
                  title="Toggle Behind Text / In Front of Text"
                  onClick={() =>
                    setMediaBehindText(
                      editor,
                      selectedMediaPos,
                      !selectedMediaNode.attrs.behindText
                    )
                  }
                  className={`${fmtBtnClass(!!selectedMediaNode.attrs.behindText)} px-1.5 text-[11px]`}
                >
                  {selectedMediaNode.attrs.behindText ? "Behind" : "Front"}
                </button>
                <button
                  type="button"
                  title="Reset free float position"
                  onClick={() => resetMediaFloatPosition(editor, selectedMediaPos)}
                  className={`${fmtBtnClass(false)} px-1.5 text-[11px]`}
                >
                  Reset
                </button>
              </>
            )}
        </>
      )}

      {inCodeBlock && !isCodeFile && (
        <>
          <span className="mx-0.5 h-4 w-px bg-current opacity-15" />
          <div className="relative">
            <button
              type="button"
              title="Code block language"
              onClick={() => setOpenMenu(openMenu === "codeLang" ? null : "codeLang")}
              className={`${fmtBtnClass(openMenu === "codeLang")} gap-1 px-2`}
            >
              <Code2 className="h-3.5 w-3.5 opacity-80" />
              <span className="text-[12px] font-medium">
                {formatLanguageLabel(currentCodeLanguage)}
              </span>
              <ChevronDown className="h-3 w-3 opacity-75" />
            </button>

            {openMenu === "codeLang" && (
              <div
                className="winpad-animate-pop absolute top-full right-0 z-50 mt-1.5 max-h-72 w-48 overflow-y-auto rounded-lg border p-1 shadow-xl"
                style={{
                  backgroundColor: "var(--np-surface)",
                  borderColor: "var(--np-border)",
                }}
              >
                {CODE_LANGUAGE_OPTIONS.map((opt) => {
                  const selected = currentCodeLanguage === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => applyCodeLanguage(opt.value)}
                      className={`flex w-full items-center justify-between rounded px-2.5 py-1 text-left text-[12px] ${
                        selected
                          ? "bg-black/10 font-medium dark:bg-white/15"
                          : "hover:bg-black/5 dark:hover:bg-white/10"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selected && <span className="text-[11px]">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );

  const codeFileToolbar = (
    <div className="flex items-center justify-center gap-1.5">
      <div className="relative">
        <button
          type="button"
          title="Select syntax highlighting language"
          onClick={() => setOpenMenu(openMenu === "codeLang" ? null : "codeLang")}
          className={`${fmtBtnClass(openMenu === "codeLang")} gap-1.5 px-2.5`}
        >
          <Code2 className="h-3.5 w-3.5 opacity-80" />
          <span className="text-[12px] opacity-70">Syntax:</span>
          <span className="text-[12px] font-medium">
            {formatLanguageLabel(currentCodeLanguage)}
          </span>
          <ChevronDown className="h-3 w-3 opacity-75" />
        </button>

        {openMenu === "codeLang" && (
          <div
            className="winpad-animate-pop absolute top-full left-1/2 z-50 mt-1.5 max-h-72 w-48 -translate-x-1/2 overflow-y-auto rounded-lg border p-1 shadow-xl"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            {CODE_LANGUAGE_OPTIONS.map((opt) => {
              const selected = currentCodeLanguage === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => applyCodeLanguage(opt.value)}
                  className={`flex w-full items-center justify-between rounded px-2.5 py-1 text-left text-[12px] ${
                    selected
                      ? "bg-black/10 font-medium dark:bg-white/15"
                      : "hover:bg-black/5 dark:hover:bg-white/10"
                  }`}
                >
                  <span>{opt.label}</span>
                  {selected && <span className="text-[11px]">✓</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={menuRef}
      className="no-print relative flex h-[36px] items-center justify-between border-b px-2 select-none"
      style={{
        backgroundColor: "var(--np-surface)",
        borderColor: "var(--np-border)",
        color: "var(--np-text)",
      }}
    >
      {/* Left: Classic Notepad Menu Items + Compact Formatting Toggle when narrow */}
      <div className="flex shrink-0 items-center gap-0.5">
        {/* File */}
        <div className="relative">
          <button
            type="button"
            className={menuBtnClass("file")}
            onClick={() => setOpenMenu(openMenu === "file" ? null : "file")}
            onMouseEnter={() =>
              openMenu && ["file", "edit", "insert", "view"].includes(openMenu) && setOpenMenu("file")
            }
          >
            File
          </button>
          {openMenu === "file" && (
            <div
              className="winpad-animate-pop absolute top-full left-0 z-50 mt-1 w-56 rounded-lg border p-1 shadow-lg"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              {renderItem("New tab", "Ctrl+T", () => void createNewTab())}
              {renderItem("Open...", "Ctrl+O", () => void openExternalFile())}
              {renderItem("Open shared link...", "Ctrl+Shift+O", () => setOpenLinkModalOpen(true))}
              {renderItem("Save", "Ctrl+S", () => void saveActiveNote(false))}
              {renderItem("Save as...", "Ctrl+Shift+S", () => void saveActiveNote(true))}
              {renderItem("Export as PDF...", "Ctrl+P", onExportPdf)}
              {renderItem("Share (Read-Only)...", "", () => setShareOpen(true))}
              <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
              {renderItem("Close tab", "Ctrl+W", () => {
                if (activeTabId) void closeTab(activeTabId);
              })}
              {renderItem("Exit", "Alt+F4", () => void getCurrentWindow().close())}
            </div>
          )}
        </div>

        {/* Edit */}
        <div className="relative">
          <button
            type="button"
            className={menuBtnClass("edit")}
            onClick={() => setOpenMenu(openMenu === "edit" ? null : "edit")}
            onMouseEnter={() =>
              openMenu && ["file", "edit", "insert", "view"].includes(openMenu) && setOpenMenu("edit")
            }
          >
            Edit
          </button>
          {openMenu === "edit" && (
            <div
              className="winpad-animate-pop absolute top-full left-0 z-50 mt-1 w-56 rounded-lg border p-1 shadow-lg"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              {renderItem("Undo", "Ctrl+Z", onUndo)}
              {renderItem("Redo", "Ctrl+Y", onRedo)}
              <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
              {renderItem("Find", "Ctrl+F", () => setFindOpen(true, false))}
              {renderItem("Replace", "Ctrl+H", () => setFindOpen(true, true))}
              <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
              {renderItem("Time/Date", "F5", onInsertTimestamp)}
            </div>
          )}
        </div>

        {/* Insert */}
        <div className="relative">
          <button
            type="button"
            className={menuBtnClass("insert")}
            onClick={() => setOpenMenu(openMenu === "insert" ? null : "insert")}
            onMouseEnter={() =>
              openMenu && ["file", "edit", "insert", "view"].includes(openMenu) && setOpenMenu("insert")
            }
          >
            Insert
          </button>
          {openMenu === "insert" && (
            <div
              className="winpad-animate-pop absolute top-full left-0 z-50 mt-1 w-64 rounded-lg border p-1 shadow-lg"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              {renderItem("Image from computer...", "", onInsertImage)}
              {renderItem("Video from computer...", "", onInsertVideo)}
              {renderItem("Audio from computer...", "", onInsertAudio)}
              <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
              {renderItem("Paste image from clipboard", "Ctrl+V", onPasteImage)}
            </div>
          )}
        </div>

        {/* View */}
        <div className="relative">
          <button
            type="button"
            className={menuBtnClass("view")}
            onClick={() => setOpenMenu(openMenu === "view" ? null : "view")}
            onMouseEnter={() =>
              openMenu && ["file", "edit", "insert", "view"].includes(openMenu) && setOpenMenu("view")
            }
          >
            View
          </button>
          {openMenu === "view" && (
            <div
              className="winpad-animate-pop absolute top-full left-0 z-50 mt-1 w-56 rounded-lg border p-1 shadow-lg"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              {renderItem("Zoom in", "Ctrl+Plus", () =>
                updateSettings({ zoomLevel: Math.min(250, zoomLevel + 10) })
              )}
              {renderItem("Zoom out", "Ctrl+Minus", () =>
                updateSettings({ zoomLevel: Math.max(50, zoomLevel - 10) })
              )}
              {renderItem("Restore default zoom", "Ctrl+0", () =>
                updateSettings({ zoomLevel: 100 })
              )}
              <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
              {renderItem("Groups sidebar", "Ctrl+\\", toggleSidebar, sidebarOpen)}
              {renderItem(
                "Status bar",
                "",
                () => updateSettings({ statusBarVisible: !statusBarVisible }),
                statusBarVisible
              )}
              {renderItem(
                "Word wrap",
                "",
                () => updateSettings({ wordWrap: !wordWrap }),
                wordWrap
              )}
            </div>
          )}
        </div>

        {/* Compact Formatting Toggle Button (shown when window is narrow like Windows 11 Notepad) */}
        {compactMode && !isCodeFile && !isReadOnly && (
          <button
            type="button"
            title="Formatting tools"
            onClick={() => {
              setOpenMenu(null);
              setCompactToolbarOpen((v) => !v);
            }}
            className={`ml-1 flex h-7 w-7 items-center justify-center rounded transition-colors ${
              compactToolbarOpen
                ? "bg-black/12 dark:bg-white/16"
                : "hover:bg-black/5 dark:hover:bg-white/10"
            }`}
          >
            <Paintbrush className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Center: Inline Formatting Toolbar (or Code Syntax / Read-Only Indicator) */}
      {isReadOnly ? (
        <div
          className="flex flex-1 items-center justify-center gap-1.5 px-2 text-[12px]"
          style={{ color: "var(--np-muted)" }}
        >
          <Lock className="h-3.5 w-3.5" style={{ color: "var(--np-accent)" }} />
          <span>Read-Only Mode</span>
        </div>
      ) : (
        <>
          {!compactMode && (
            <div className="flex flex-1 items-center justify-center px-2">
              {isCodeFile ? codeFileToolbar : formattingTools}
            </div>
          )}
          {compactMode && isCodeFile && (
            <div className="flex flex-1 items-center justify-center px-2">
              {codeFileToolbar}
            </div>
          )}
        </>
      )}

      {/* Compact Floating Formatting Popover on narrow windows */}
      {compactMode && !isCodeFile && !isReadOnly && compactToolbarOpen && (
        <div
          className="winpad-animate-pop absolute top-full left-1/2 z-40 mt-1.5 w-max max-w-[calc(100vw-16px)] -translate-x-1/2 rounded-xl border px-2 py-1 shadow-2xl"
          style={{
            backgroundColor: "var(--np-surface)",
            borderColor: "var(--np-border)",
          }}
        >
          {formattingTools}
        </div>
      )}

      {/* Right: Single clean Attach Media dropdown + Share + Settings gear */}
      <div className="flex shrink-0 items-center gap-0.5">
        {!isCodeFile && !isReadOnly && (
          <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === "attach" ? null : "attach")}
            title="Attach media"
            className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
              openMenu === "attach"
                ? "bg-black/10 dark:bg-white/15"
                : "hover:bg-black/5 dark:hover:bg-white/10"
            }`}
            style={{ color: "var(--np-muted)" }}
          >
            <Paperclip className="h-3.5 w-3.5" />
          </button>

          {openMenu === "attach" && (
            <div
              className="winpad-animate-pop absolute top-full right-0 z-50 mt-1 w-48 rounded-lg border p-1 shadow-xl"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              <button
                type="button"
                onClick={() => runAndClose(onInsertImage)}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12.5px] hover:bg-black/5 dark:hover:bg-white/10"
              >
                <ImagePlus className="h-3.5 w-3.5 opacity-75" />
                <span>Image...</span>
              </button>
              <button
                type="button"
                onClick={() => runAndClose(onInsertVideo)}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12.5px] hover:bg-black/5 dark:hover:bg-white/10"
              >
                <Video className="h-3.5 w-3.5 opacity-75" />
                <span>Video...</span>
              </button>
              <button
                type="button"
                onClick={() => runAndClose(onInsertAudio)}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12.5px] hover:bg-black/5 dark:hover:bg-white/10"
              >
                <Music className="h-3.5 w-3.5 opacity-75" />
                <span>Audio...</span>
              </button>
            </div>
          )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setShareOpen(true)}
          title="Share note (Read-Only)"
          className="flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-black/5 dark:hover:bg-white/10"
          style={{ color: "var(--np-muted)" }}
        >
          <Share2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="Settings"
          className="flex h-7 w-7 items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10"
          style={{ color: "var(--np-text)" }}
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
