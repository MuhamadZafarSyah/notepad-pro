import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TextAlign from "@tiptap/extension-text-align";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { LocalImageNode, LocalVideoNode } from "./mediaExtensions";
import { FindHighlightExtension } from "./findHighlight";
import {
  api,
  EMPTY_DOC_JSON,
  fileNameFromPath,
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
          if (node.type.name === "localImage" || node.type.name === "localVideo") {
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
            "Start typing, paste screenshots (Ctrl+V), or drag & drop images/videos here...",
        }),
        Link.configure({
          openOnClick: false,
          autolink: true,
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
      ],
      content: activeNote
        ? JSON.parse(activeNote.contentJson || EMPTY_DOC_JSON)
        : JSON.parse(EMPTY_DOC_JSON),
      editorProps: {
        attributes: {
          class: "winpad-editor",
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
      },
      onSelectionUpdate: ({ editor: ed }) => {
        saveCurrentCursorState(activeNoteIdRef.current, ed);
        computeStats(ed);
        onTransactionTick?.();
      },
      onTransaction: () => {
        onTransactionTick?.();
      },
    });

    useEffect(() => {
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
    }, [editor, insertImagePath, insertVideoPath, openExternalFilePath, showToast]);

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
        pasteImageFromClipboard,
        insertTimestamp,
      }),
      [
        editor,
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
        className="relative flex-1 overflow-auto"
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
          className={`min-h-full px-6 py-4 ${wordWrap ? "whitespace-pre-wrap" : "whitespace-pre"}`}
          style={{
            fontFamily: cssFontFamily,
            fontWeight,
            fontStyle,
            fontSize: `${effectiveFontSize}px`,
          }}
        >
          <EditorContent editor={editor} />
        </div>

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
                Images & videos link directly from disk · .txt / .wpnote open in a new tab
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
          </div>
        )}
      </div>
    );
  }
);

NoteEditor.displayName = "NoteEditor";
