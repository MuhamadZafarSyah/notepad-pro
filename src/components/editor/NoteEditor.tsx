import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { CellSelection } from "@tiptap/pm/tables";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TextAlign from "@tiptap/extension-text-align";
import Underline from "@tiptap/extension-underline";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import TextStyle from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { LocalAudioNode, LocalImageNode, LocalVideoNode } from "./mediaExtensions";
import { FindHighlightExtension } from "./findHighlight";
import {
  SlashCommandMenu,
  buildSlashCommands,
  filterSlashCommands,
  type SlashCommandItem,
} from "./SlashCommandMenu";
import { SelectionBubbleMenu } from "./SelectionBubbleMenu";
import { AiPromptBar, type AiRequestContext } from "./AiPromptBar";
import type { AiPresetId } from "../../lib/aiService";
import {
  api,
  EMPTY_DOC_JSON,
  fileNameFromPath,
  isAudioPath,
  isImagePath,
  isNoteFilePath,
  isVideoPath,
} from "../../lib/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import { FindBar } from "../FindBar";

export interface NoteEditorHandle {
  getEditor: () => Editor | null;
  insertImageFromPicker: () => Promise<void>;
  insertVideoFromPicker: () => Promise<void>;
  insertAudioFromPicker: () => Promise<void>;
  pasteImageFromClipboard: () => Promise<void>;
  insertTimestamp: () => void;
}

interface NoteEditorProps {
  onEditorChange?: (editor: Editor | null) => void;
  onTransactionTick?: () => void;
}

interface CursorMemory {
  from: number;
  to: number;
  scrollTop: number;
}

export const NoteEditor = React.forwardRef<NoteEditorHandle, NoteEditorProps>(
  ({ onEditorChange, onTransactionTick }, ref) => {
    const {
      notes,
      activeTabId,
      wordWrap,
      zoomLevel,
      fontFamily,
      fontWeight,
      fontStyle,
      fontSize,
      updateNoteContent,
      setEditorStats,
      openExternalFilePath,
      showToast,
    } = useAppStore();

    const activeNote = notes.find((n) => n.id === activeTabId);
    const activeNoteIdRef = useRef<string | null>(activeTabId);
    const isHydratingRef = useRef(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const cursorMemoryRef = useRef<Record<string, CursorMemory>>({});

    const [dragHover, setDragHover] = useState(false);
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

    const [slashState, setSlashState] = useState<{
      open: boolean;
      query: string;
      range: { from: number; to: number };
      coords: { left: number; top: number; bottom: number };
    }>({
      open: false,
      query: "",
      range: { from: 0, to: 0 },
      coords: { left: 0, top: 0, bottom: 0 },
    });
    const [slashIndex, setSlashIndex] = useState(0);
    const [aiRequest, setAiRequest] = useState<AiRequestContext | null>(null);
    const slashStateRef = useRef(slashState);
    slashStateRef.current = slashState;
    const slashIndexRef = useRef(slashIndex);
    slashIndexRef.current = slashIndex;

    const pickerRefs = useRef<{
      openAi: (range: { from: number; to: number }) => void;
      insertImage: () => Promise<void>;
      insertVideo: () => Promise<void>;
      insertAudio: () => Promise<void>;
    }>({
      openAi: () => {},
      insertImage: async () => {},
      insertVideo: async () => {},
      insertAudio: async () => {},
    });

    const slashCommands = React.useMemo(
      () =>
        buildSlashCommands({
          onOpenAi: (range) => pickerRefs.current.openAi(range),
          onInsertImage: () => pickerRefs.current.insertImage(),
          onInsertVideo: () => pickerRefs.current.insertVideo(),
          onInsertAudio: () => pickerRefs.current.insertAudio(),
        }),
      []
    );
    const filteredSlashItems = React.useMemo(
      () => filterSlashCommands(slashCommands, slashState.query),
      [slashCommands, slashState.query]
    );
    const filteredSlashRef = useRef<SlashCommandItem[]>(filteredSlashItems);
    filteredSlashRef.current = filteredSlashItems;
    const editorInstanceRef = useRef<Editor | null>(null);

    const evaluateSlashTrigger = useCallback(
      (ed: Editor) => {
        const { selection } = ed.state;
        if (!selection.empty) {
          setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
          return;
        }

        const { $from } = selection;
        if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") {
          setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
          return;
        }

        const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
        // Only trigger on '/' followed by single-word filter (no spaces); close immediately if no command matches
        const match = textBefore.match(/(?:^|\s)\/([a-zA-Z0-9]{0,15})$/);
        if (!match) {
          setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
          return;
        }

        const query = match[1] ?? "";
        const matching = filterSlashCommands(slashCommands, query);
        if (matching.length === 0) {
          setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
          return;
        }

        const slashOffsetInMatch = match[0].startsWith("/") ? 0 : 1;
        const slashPosInBlock = (match.index ?? 0) + slashOffsetInMatch;
        const from = $from.start() + slashPosInBlock;
        const to = $from.pos;
        const coords = ed.view.coordsAtPos(from);

        setSlashIndex(0);
        setSlashState({
          open: true,
          query,
          range: { from, to },
          coords: { left: coords.left, top: coords.top, bottom: coords.bottom },
        });
      },
      [slashCommands]
    );

    const saveCurrentCursorState = useCallback((noteId: string | null, ed: Editor | null) => {
      if (!noteId || !ed || isHydratingRef.current) return;
      const { from, to } = ed.state.selection;
      cursorMemoryRef.current[noteId] = {
        from,
        to,
        scrollTop: scrollContainerRef.current?.scrollTop ?? 0,
      };
    }, []);

    const computeStats = useCallback(
      (ed: Editor) => {
        const { from } = ed.state.selection;
        const textBefore = ed.state.doc.textBetween(0, from, "\n", "\n");
        const lines = textBefore.split("\n");
        const line = lines.length;
        const col = (lines[lines.length - 1]?.length ?? 0) + 1;

        const fullText = ed.state.doc.textBetween(0, ed.state.doc.content.size, "\n", "");
        let mediaCount = 0;
        ed.state.doc.descendants((node) => {
          if (
            node.type.name === "localImage" ||
            node.type.name === "localVideo" ||
            node.type.name === "localAudio"
          ) {
            mediaCount += 1;
          }
        });

        setEditorStats({
          line,
          col,
          charCount: fullText.length,
          mediaCount,
        });
      },
      [setEditorStats]
    );

    const insertImagePath = useCallback(
      async (ed: Editor, filePath: string, mode: "reference" | "managed") => {
        await api.allowAssetPath(filePath).catch(() => {});
        ed.chain()
          .focus()
          .insertContent([
            {
              type: "localImage",
              attrs: {
                sourcePath: filePath,
                mode,
                name: fileNameFromPath(filePath),
                align: "left",
              },
            },
            { type: "paragraph" },
          ])
          .run();
      },
      []
    );

    const insertVideoPath = useCallback(async (ed: Editor, filePath: string) => {
      await api.allowAssetPath(filePath).catch(() => {});
      ed.chain()
        .focus()
        .insertContent([
          {
            type: "localVideo",
            attrs: {
              sourcePath: filePath,
              mode: "reference",
              width: 560,
              name: fileNameFromPath(filePath),
              align: "left",
            },
          },
          { type: "paragraph" },
        ])
        .run();
    }, []);

    const insertAudioPath = useCallback(async (ed: Editor, filePath: string) => {
      await api.allowAssetPath(filePath).catch(() => {});
      ed.chain()
        .focus()
        .insertContent([
          {
            type: "localAudio",
            attrs: {
              sourcePath: filePath,
              mode: "reference",
              width: 440,
              name: fileNameFromPath(filePath),
              align: "left",
            },
          },
          { type: "paragraph" },
        ])
        .run();
    }, []);

    const handleClipboardImagePaste = useCallback(
      async (ed: Editor, fallbackFile?: File): Promise<boolean> => {
        try {
          const saved = await api.saveClipboardImage();
          if (saved) {
            await insertImagePath(ed, saved.path, "managed");
            return true;
          }
        } catch (err) {
          console.error("Clipboard image read error:", err);
        }

        if (fallbackFile) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = reject;
            reader.readAsDataURL(fallbackFile);
          });
          const saved = await api.saveBase64Image(dataUrl);
          await insertImagePath(ed, saved.path, "managed");
          return true;
        }

        return false;
      },
      [insertImagePath]
    );

    const editor = useEditor({
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4, 5, 6] },
        }),
        Placeholder.configure({
          placeholder:
            "Type '/' for commands, paste screenshots (Ctrl+V), or drag & drop images/videos...",
        }),
        Link.configure({
          openOnClick: false,
          autolink: true,
        }),
        Underline,
        TextStyle,
        Color,
        Highlight.configure({
          multicolor: true,
        }),
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        Table.configure({
          resizable: true,
        }),
        TableRow,
        TableHeader,
        TableCell,
        TextAlign.configure({
          types: ["heading", "paragraph"],
        }),
        FindHighlightExtension,
        LocalImageNode,
        LocalVideoNode,
        LocalAudioNode,
      ],
      content: activeNote
        ? JSON.parse(activeNote.contentJson || EMPTY_DOC_JSON)
        : JSON.parse(EMPTY_DOC_JSON),
      editorProps: {
        attributes: {
          class: "winpad-editor",
        },
        handleKeyDown: (view, event) => {
          // Delete entire table when all cells are highlighted with CellSelection and user presses Backspace/Delete
          if (
            (event.key === "Backspace" || event.key === "Delete") &&
            view.state.selection instanceof CellSelection
          ) {
            const cellSel = view.state.selection;
            let selectedCount = 0;
            cellSel.forEachCell(() => {
              selectedCount += 1;
            });

            let totalCount = 0;
            const $anchor = cellSel.$anchorCell;
            for (let d = $anchor.depth; d > 0; d--) {
              const node = $anchor.node(d);
              if (node.type.name === "table") {
                node.descendants((child) => {
                  if (child.type.name === "tableCell" || child.type.name === "tableHeader") {
                    totalCount += 1;
                  }
                });
                break;
              }
            }

            if (totalCount > 0 && selectedCount >= totalCount && editorInstanceRef.current) {
              event.preventDefault();
              editorInstanceRef.current.chain().focus().deleteTable().run();
              return true;
            }
          }

          if (!slashStateRef.current.open) return false;
          const items = filteredSlashRef.current;

          if (event.key === "ArrowDown") {
            event.preventDefault();
            if (items.length > 0) {
              setSlashIndex((i) => (i + 1) % items.length);
            }
            return true;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            if (items.length > 0) {
              setSlashIndex((i) => (i - 1 + items.length) % items.length);
            }
            return true;
          }
          if (event.key === "Enter" || event.key === "Tab") {
            if (items.length > 0 && editorInstanceRef.current) {
              event.preventDefault();
              const chosen = items[slashIndexRef.current] ?? items[0];
              const range = slashStateRef.current.range;
              setSlashState((prev) => ({ ...prev, open: false }));
              chosen.run(editorInstanceRef.current, range);
              return true;
            }
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setSlashState((prev) => ({ ...prev, open: false }));
            return true;
          }
          return false;
        },
        handlePaste: (_view, event) => {
          const items = Array.from(event.clipboardData?.items ?? []);
          const imageItem = items.find((i) => i.type.startsWith("image/"));
          const htmlData = event.clipboardData?.getData("text/html") ?? "";
          const hasBase64Img = htmlData.includes("data:image/");

          if (imageItem || hasBase64Img) {
            event.preventDefault();
            const file = imageItem?.getAsFile() ?? undefined;
            if (editor) {
              void handleClipboardImagePaste(editor, file).then((ok) => {
                if (!ok) {
                  showToast("Could not read image from clipboard.");
                }
              });
            }
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        if (isHydratingRef.current) return;
        const noteId = activeNoteIdRef.current;
        if (!noteId) return;
        updateNoteContent(noteId, JSON.stringify(ed.getJSON()));
        saveCurrentCursorState(noteId, ed);
        computeStats(ed);
        evaluateSlashTrigger(ed);
      },
      onSelectionUpdate: ({ editor: ed }) => {
        saveCurrentCursorState(activeNoteIdRef.current, ed);
        computeStats(ed);
        evaluateSlashTrigger(ed);
        onTransactionTick?.();
      },
      onTransaction: () => {
        onTransactionTick?.();
      },
    });

    useEffect(() => {
      editorInstanceRef.current = editor ?? null;
      onEditorChange?.(editor ?? null);
    }, [editor, onEditorChange]);

    // Hydrate editor & restore previous focus/cursor/scroll when switching tabs
    useEffect(() => {
      const prevId = activeNoteIdRef.current;
      if (prevId && prevId !== activeTabId && editor) {
        saveCurrentCursorState(prevId, editor);
      }

      activeNoteIdRef.current = activeTabId;
      if (!editor || !activeNote) return;

      isHydratingRef.current = true;
      try {
        const parsed = JSON.parse(activeNote.contentJson || EMPTY_DOC_JSON);
        editor.commands.setContent(parsed, false);
      } catch {
        editor.commands.setContent(JSON.parse(EMPTY_DOC_JSON), false);
      } finally {
        isHydratingRef.current = false;
      }

      const saved = activeTabId ? cursorMemoryRef.current[activeTabId] : undefined;
      requestAnimationFrame(() => {
        if (!editor || editor.isDestroyed) return;
        const maxPos = editor.state.doc.content.size;
        if (saved) {
          const from = Math.max(0, Math.min(saved.from, maxPos));
          const to = Math.max(0, Math.min(saved.to, maxPos));
          editor.chain().focus().setTextSelection({ from, to }).run();
          if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = saved.scrollTop;
          }
        } else {
          editor.commands.focus("end");
        }
        computeStats(editor);
        onTransactionTick?.();
      });
    }, [activeTabId, editor]);

    // Listen to native Tauri drag-and-drop events (with cancellation guard for StrictMode)
    useEffect(() => {
      if (!editor) return;
      let cancelled = false;
      let unlisten: (() => void) | undefined;

      void getCurrentWebview()
        .onDragDropEvent(async (event) => {
          if (cancelled) return;
          if (event.payload.type === "over" || event.payload.type === "enter") {
            setDragHover(true);
          } else if (event.payload.type === "leave") {
            setDragHover(false);
          } else if (event.payload.type === "drop") {
            setDragHover(false);
            const uniquePaths = Array.from(new Set(event.payload.paths));
            for (const p of uniquePaths) {
              if (isImagePath(p)) {
                await insertImagePath(editor, p, "reference");
              } else if (isVideoPath(p)) {
                await insertVideoPath(editor, p);
              } else if (isAudioPath(p)) {
                await insertAudioPath(editor, p);
              } else if (isNoteFilePath(p)) {
                await openExternalFilePath(p);
              } else {
                showToast(`Unsupported file type: ${fileNameFromPath(p)}`);
              }
            }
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
    }, [editor, insertAudioPath, insertImagePath, insertVideoPath, openExternalFilePath, showToast]);

    // Dismiss custom context menu
    useEffect(() => {
      const close = () => setContextMenu(null);
      window.addEventListener("click", close);
      return () => window.removeEventListener("click", close);
    }, []);

    const insertImageFromPicker = useCallback(async () => {
      if (!editor) return;
      const picked = await openFileDialog({
        multiple: true,
        filters: [
          { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"] },
        ],
      });
      if (!picked) return;
      const list = Array.isArray(picked) ? picked : [picked];
      for (const p of list) {
        await insertImagePath(editor, p, "reference");
      }
    }, [editor, insertImagePath]);

    const insertVideoFromPicker = useCallback(async () => {
      if (!editor) return;
      const picked = await openFileDialog({
        multiple: true,
        filters: [{ name: "Videos", extensions: ["mp4", "webm", "mov", "m4v", "ogg"] }],
      });
      if (!picked) return;
      const list = Array.isArray(picked) ? picked : [picked];
      for (const p of list) {
        await insertVideoPath(editor, p);
      }
    }, [editor, insertVideoPath]);

    const insertAudioFromPicker = useCallback(async () => {
      if (!editor) return;
      const picked = await openFileDialog({
        multiple: true,
        filters: [
          {
            name: "Audio",
            extensions: ["mp3", "wav", "m4a", "aac", "flac", "opus", "weba", "ogg"],
          },
        ],
      });
      if (!picked) return;
      const list = Array.isArray(picked) ? picked : [picked];
      for (const p of list) {
        await insertAudioPath(editor, p);
      }
    }, [editor, insertAudioPath]);

    const openAiFromSlash = useCallback(
      (range: { from: number; to: number }) => {
        if (!editor) return;
        const coords = editor.view.coordsAtPos(range.from);
        setAiRequest({
          open: true,
          coords: { left: coords.left, top: coords.top, bottom: coords.bottom },
          range,
          selectedText: "",
          initialPreset: "custom",
        });
      },
      [editor]
    );

    const openAiFromSelection = useCallback(
      (presetId: AiPresetId) => {
        if (!editor) return;
        const { from, to } = editor.state.selection;
        const selectedText = editor.state.doc.textBetween(from, to, "\n");
        const coords = editor.view.coordsAtPos(from);
        setAiRequest({
          open: true,
          coords: { left: coords.left, top: coords.top, bottom: coords.bottom },
          range: { from, to },
          selectedText,
          initialPreset: presetId,
        });
      },
      [editor]
    );

    useEffect(() => {
      pickerRefs.current.openAi = openAiFromSlash;
      pickerRefs.current.insertImage = insertImageFromPicker;
      pickerRefs.current.insertVideo = insertVideoFromPicker;
      pickerRefs.current.insertAudio = insertAudioFromPicker;
    }, [insertAudioFromPicker, insertImageFromPicker, insertVideoFromPicker, openAiFromSlash]);

    const pasteImageFromClipboard = useCallback(async () => {
      if (!editor) return;
      const ok = await handleClipboardImagePaste(editor);
      if (!ok) {
        showToast("No image found in clipboard.");
      }
    }, [editor, handleClipboardImagePaste, showToast]);

    const insertTimestamp = useCallback(() => {
      if (!editor) return;
      const now = new Date();
      const stamp =
        now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) +
        " " +
        now.toLocaleDateString();
      editor.chain().focus().insertContent(stamp).run();
    }, [editor]);

    useImperativeHandle(
      ref,
      () => ({
        getEditor: () => editor,
        insertImageFromPicker,
        insertVideoFromPicker,
        insertAudioFromPicker,
        pasteImageFromClipboard,
        insertTimestamp,
      }),
      [
        editor,
        insertAudioFromPicker,
        insertImageFromPicker,
        insertVideoFromPicker,
        pasteImageFromClipboard,
        insertTimestamp,
      ]
    );

    const effectiveFontSize = Math.round((fontSize * zoomLevel) / 100);
    const cssFontFamily = fontFamily.includes(",") ? fontFamily : `"${fontFamily}", sans-serif`;

    return (
      <div
        ref={scrollContainerRef}
        onScroll={() => saveCurrentCursorState(activeNoteIdRef.current, editor)}
        className="print-scroll-reset relative flex-1 overflow-auto"
        style={{ backgroundColor: "var(--np-canvas)", color: "var(--np-text)" }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            editor?.commands.focus("end");
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <FindBar editor={editor} />

        <div
          className={`print-editor-pad min-h-full px-6 py-4 ${wordWrap ? "whitespace-pre-wrap" : "whitespace-pre"}`}
          style={{
            fontFamily: cssFontFamily,
            fontWeight,
            fontStyle,
            fontSize: `${effectiveFontSize}px`,
          }}
        >
          <SelectionBubbleMenu editor={editor} onTriggerAi={openAiFromSelection} />
          <EditorContent editor={editor} />
        </div>

        <AiPromptBar
          editor={editor}
          request={aiRequest}
          onClose={() => {
            setAiRequest(null);
            editor?.commands.focus();
          }}
        />

        <SlashCommandMenu
          open={slashState.open}
          coords={slashState.coords}
          items={filteredSlashItems}
          selectedIndex={slashIndex}
          onHoverIndex={setSlashIndex}
          onSelect={(item) => {
            if (!editor) return;
            const range = slashState.range;
            setSlashState((prev) => ({ ...prev, open: false }));
            item.run(editor, range);
          }}
        />

        {/* Drag & Drop overlay */}
        {dragHover && (
          <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#0067c0]/10 backdrop-blur-[1px]">
            <div
              className="rounded-xl border-2 border-dashed px-8 py-5 text-center shadow-lg"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-accent)",
                color: "var(--np-text)",
              }}
            >
              <div className="text-[15px] font-semibold">Drop file to embed or open</div>
              <div className="mt-1 text-[12px]" style={{ color: "var(--np-muted)" }}>
                Images, videos & audio link from disk · .txt / .wpnote open in a new tab
              </div>
            </div>
          </div>
        )}

        {/* Right-click context menu */}
        {contextMenu && (
          <div
            className="fixed z-50 w-56 rounded-lg border p-1 text-[12.5px] shadow-xl select-none"
            style={{
              top: Math.min(contextMenu.y, window.innerHeight - 240),
              left: Math.min(contextMenu.x, window.innerWidth - 230),
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
              color: "var(--np-text)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                void insertImageFromPicker();
              }}
              className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
            >
              Insert image from computer...
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                void insertVideoFromPicker();
              }}
              className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
            >
              Insert video from computer...
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                void insertAudioFromPicker();
              }}
              className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
            >
              Insert audio from computer...
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                void pasteImageFromClipboard();
              }}
              className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
            >
              Paste image from clipboard
            </button>
            <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                editor?.chain().focus().selectAll().run();
              }}
              className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                insertTimestamp();
              }}
              className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
            >
              Insert Time/Date (F5)
            </button>

            {editor?.isActive("table") && (
              <>
                <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    editor.chain().focus().addRowAfter().run();
                  }}
                  className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Add table row below
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    editor.chain().focus().addColumnAfter().run();
                  }}
                  className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Add table column right
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    editor.chain().focus().deleteTable().run();
                  }}
                  className="w-full rounded px-3 py-1.5 text-left text-red-500 hover:bg-red-500/10"
                >
                  Delete table
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }
);

NoteEditor.displayName = "NoteEditor";
