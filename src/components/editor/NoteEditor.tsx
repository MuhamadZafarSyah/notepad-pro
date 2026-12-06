import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { EditorState, NodeSelection } from "@tiptap/pm/state";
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
import { Copy, FilePlus2, Lock } from "lucide-react";
import {
  ColumnListNode,
  ColumnNode,
  LocalAudioNode,
  LocalImageNode,
  LocalVideoNode,
  MediaRowNode,
} from "./mediaExtensions";
import {
  buildMediaNodeSpec,
  getMediaContext,
  insertMediaBesideNode,
  insertMediaSpecs,
  insertMediaSpecsAt,
  insertMediaSpecsInColumn,
  isMediaNodeName,
  mediaTypeFromPath,
  moveMediaInRow,
  moveMediaStepVertical,
  type MediaNodeTypeName,
} from "./mediaLayoutUtils";
import {
  detectEditorDropTarget,
  getFloatSnapGuides,
  getMediaDropTarget,
  setMediaDropTarget,
  subscribeMediaDrag,
  type FloatSnapGuides,
  type MediaDropTarget,
} from "./mediaDragState";
import { WinPadCodeBlock } from "./codeBlockExtension";
import { BlockFocusExtension } from "./blockFocusExtension";
import { FindHighlightExtension } from "./findHighlight";
import {
  SlashCommandMenu,
  buildSlashCommands,
  filterSlashCommands,
  type SlashCommandItem,
} from "./SlashCommandMenu";
import { SelectionBubbleMenu } from "./SelectionBubbleMenu";
import {
  api,
  docJsonToPlainText,
  EMPTY_DOC_JSON,
  fileNameFromPath,
} from "../../lib/tauriApi";
import { isNotepadProShareLink } from "../../lib/shareNote";
import {
  detectLanguageFromFileName,
  detectLanguageFromFormat,
  isCodeFormat,
  lowlight,
} from "../../lib/codeLanguages";
import { useAppStore } from "../../stores/useAppStore";
import { FindBar } from "../FindBar";

const DocDropLineIndicator: React.FC = () => {
  const [target, setTarget] = useState<MediaDropTarget | null>(() => getMediaDropTarget());
  const [guides, setGuides] = useState<FloatSnapGuides>(() => getFloatSnapGuides());

  useEffect(() => {
    return subscribeMediaDrag(() => {
      setTarget(getMediaDropTarget());
      setGuides(getFloatSnapGuides());
    });
  }, []);

  return (
    <>
      {target?.kind === "docLine" && (
        <div
          className="pointer-events-none fixed z-50 h-0.5 rounded-full"
          style={{
            left: target.rect.left,
            top: target.rect.top,
            width: target.rect.width,
            backgroundColor: "var(--np-accent)",
          }}
        >
          <div
            className="absolute -top-1 -left-1 h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: "var(--np-accent)" }}
          />
        </div>
      )}

      {target?.kind === "docColumn" && (
        <div
          className="pointer-events-none fixed z-50 w-1 rounded-full shadow-sm"
          style={{
            left: target.rect.left,
            top: target.rect.top,
            height: target.rect.height,
            backgroundColor: "var(--np-accent)",
          }}
        />
      )}

      {guides.vGuideX !== null && (
        <div
          className="pointer-events-none fixed top-0 bottom-0 z-40 w-px border-l border-dashed"
          style={{
            left: guides.vGuideX,
            borderColor: "var(--np-accent)",
          }}
        />
      )}

      {guides.hGuideY !== null && (
        <div
          className="pointer-events-none fixed right-0 left-0 z-40 h-px border-t border-dashed"
          style={{
            top: guides.hGuideY,
            borderColor: "var(--np-accent)",
          }}
        />
      )}
    </>
  );
};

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
      openTabIds,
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
      openSharedLink,
      duplicateNoteAsEditable,
      showToast,
    } = useAppStore();

    const activeNote = notes.find((n) => n.id === activeTabId);
    const isReadOnly = !!activeNote?.readOnly;
    const isCodeFile = !!activeNote && isCodeFormat(activeNote.format);
    const activeCodeLanguage = activeNote
      ? detectLanguageFromFormat(activeNote.format) ??
        detectLanguageFromFileName(activeNote.filePath ?? activeNote.title)
      : null;
    const isCodeFileRef = useRef(isCodeFile);
    isCodeFileRef.current = isCodeFile;
    const isReadOnlyRef = useRef(isReadOnly);
    isReadOnlyRef.current = isReadOnly;
    const openSharedLinkRef = useRef(openSharedLink);
    openSharedLinkRef.current = openSharedLink;
    const activeNoteIdRef = useRef<string | null>(activeTabId);
    const isHydratingRef = useRef(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const cursorMemoryRef = useRef<Record<string, CursorMemory>>({});
    const editorStateMemoryRef = useRef<Record<string, EditorState>>({});

    const [dragHover, setDragHover] = useState(false);
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
    const [tabSwitchTick, setTabSwitchTick] = useState(0);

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
    const slashStateRef = useRef(slashState);
    slashStateRef.current = slashState;
    const slashIndexRef = useRef(slashIndex);
    slashIndexRef.current = slashIndex;

    const pickerRefs = useRef<{
      insertImage: () => Promise<void>;
      insertVideo: () => Promise<void>;
      insertAudio: () => Promise<void>;
    }>({
      insertImage: async () => {},
      insertVideo: async () => {},
      insertAudio: async () => {},
    });

    const slashCommands = React.useMemo(
      () =>
        buildSlashCommands({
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
          codeBlock: false,
        }),
        WinPadCodeBlock.configure({
          lowlight,
          defaultLanguage: "plaintext",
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
        BlockFocusExtension,
        FindHighlightExtension,
        ColumnNode,
        ColumnListNode,
        MediaRowNode,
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
          // Alt + Arrow keys: reposition or nudge selected media card cleanly without mouse
          if (
            event.altKey &&
            view.state.selection instanceof NodeSelection &&
            isMediaNodeName(view.state.selection.node.type.name) &&
            editor
          ) {
            const selNode = view.state.selection.node;
            const pos = view.state.selection.from;
            const ctx = getMediaContext(editor, pos);
            const isFloat = !ctx.inRow && selNode.attrs.layout === "float";
            const step = event.shiftKey ? 4 : 16;

            if (event.key === "ArrowLeft") {
              event.preventDefault();
              if (ctx.inRow) {
                moveMediaInRow(editor, pos, "left");
              } else if (isFloat) {
                const tr = view.state.tr.setNodeMarkup(pos, undefined, {
                  ...selNode.attrs,
                  floatX: Math.max(-160, Number(selNode.attrs.floatX ?? 0) - step),
                });
                tr.setSelection(NodeSelection.create(tr.doc, pos));
                view.dispatch(tr);
              }
              return true;
            }
            if (event.key === "ArrowRight") {
              event.preventDefault();
              if (ctx.inRow) {
                moveMediaInRow(editor, pos, "right");
              } else if (isFloat) {
                const tr = view.state.tr.setNodeMarkup(pos, undefined, {
                  ...selNode.attrs,
                  floatX: Number(selNode.attrs.floatX ?? 0) + step,
                });
                tr.setSelection(NodeSelection.create(tr.doc, pos));
                view.dispatch(tr);
              }
              return true;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              if (isFloat) {
                const tr = view.state.tr.setNodeMarkup(pos, undefined, {
                  ...selNode.attrs,
                  floatY: Math.max(-240, Number(selNode.attrs.floatY ?? 0) - step),
                });
                tr.setSelection(NodeSelection.create(tr.doc, pos));
                view.dispatch(tr);
              } else {
                moveMediaStepVertical(editor, pos, "up");
              }
              return true;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              if (isFloat) {
                const tr = view.state.tr.setNodeMarkup(pos, undefined, {
                  ...selNode.attrs,
                  floatY: Number(selNode.attrs.floatY ?? 0) + step,
                });
                tr.setSelection(NodeSelection.create(tr.doc, pos));
                view.dispatch(tr);
              } else {
                moveMediaStepVertical(editor, pos, "down");
              }
              return true;
            }
          }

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
        handlePaste: (view, event) => {
          const pastedPlain = event.clipboardData?.getData("text/plain")?.trim() ?? "";
          if (pastedPlain && isNotepadProShareLink(pastedPlain)) {
            event.preventDefault();
            void openSharedLinkRef.current(pastedPlain);
            return true;
          }

          if (isReadOnlyRef.current) {
            event.preventDefault();
            return true;
          }

          if (isCodeFileRef.current) {
            const plain = event.clipboardData?.getData("text/plain");
            if (plain !== undefined && plain.length > 0) {
              event.preventDefault();
              const normalized = plain.replace(/\r\n/g, "\n");
              view.dispatch(view.state.tr.insertText(normalized));
              return true;
            }
            const items = Array.from(event.clipboardData?.items ?? []);
            const hasImage = items.some((i) => i.type.startsWith("image/"));
            if (hasImage) {
              event.preventDefault();
              showToast("Code files do not support embedded images. Use a .npro note.");
              return true;
            }
            return false;
          }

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

    const createIsolatedEditorState = useCallback((ed: Editor, contentJson: string) => {
      let docNode;
      try {
        const parsed = JSON.parse(contentJson || EMPTY_DOC_JSON);
        docNode = ed.schema.nodeFromJSON(parsed);
      } catch {
        docNode = ed.schema.nodeFromJSON(JSON.parse(EMPTY_DOC_JSON));
      }
      return EditorState.create({
        schema: ed.schema,
        doc: docNode,
        plugins: ed.state.plugins,
      });
    }, []);

    // Drop cached editor state & cursor memory for closed tabs so Undo history never leaks
    useEffect(() => {
      const openSet = new Set(openTabIds);
      for (const id of Object.keys(editorStateMemoryRef.current)) {
        if (!openSet.has(id)) {
          delete editorStateMemoryRef.current[id];
          delete cursorMemoryRef.current[id];
        }
      }
    }, [openTabIds]);

    // Hydrate editor with per-tab isolated EditorState (separate Undo/Redo history per tab)
    useEffect(() => {
      const prevId = activeNoteIdRef.current;
      if (prevId && prevId !== activeTabId && editor) {
        saveCurrentCursorState(prevId, editor);
        if (useAppStore.getState().openTabIds.includes(prevId)) {
          editorStateMemoryRef.current[prevId] = editor.view.state;
        } else {
          delete editorStateMemoryRef.current[prevId];
          delete cursorMemoryRef.current[prevId];
        }
      }

      activeNoteIdRef.current = activeTabId;
      if (!editor || !activeNote) return;

      const codeStorage = editor.storage.codeBlock as
        | { codeFileMode: boolean; codeLanguage: string | null }
        | undefined;
      if (codeStorage) {
        codeStorage.codeFileMode = isCodeFile;
        codeStorage.codeLanguage = activeCodeLanguage;
      }
      const focusStorage = editor.storage.winpadBlockFocus as
        | { enabled: boolean }
        | undefined;
      if (focusStorage) {
        focusStorage.enabled = !isCodeFile && !isReadOnly;
      }
      editor.setEditable(!isReadOnly, false);
      if (prevId && prevId !== activeTabId) {
        setTabSwitchTick((t) => t + 1);
      }

      isHydratingRef.current = true;
      try {
        const cachedState = activeTabId
          ? editorStateMemoryRef.current[activeTabId]
          : undefined;
        const canReuseCached =
          cachedState &&
          (!isCodeFile ||
            (cachedState.doc.childCount === 1 &&
              cachedState.doc.firstChild?.type.name === "codeBlock"));
        const nextState = canReuseCached
          ? cachedState
          : createIsolatedEditorState(editor, activeNote.contentJson);
        editor.view.updateState(nextState);
        if (activeTabId) {
          editorStateMemoryRef.current[activeTabId] = nextState;
        }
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
          editor.commands.focus(isCodeFile ? "start" : "end");
        }
        computeStats(editor);
        onTransactionTick?.();
      });
    }, [activeTabId, editor]);

    // Sync code-file mode & re-hydrate if a plain/untitled tab is saved as a code file
    useEffect(() => {
      if (!editor || !activeNote) return;
      const codeStorage = editor.storage.codeBlock as
        | { codeFileMode: boolean; codeLanguage: string | null }
        | undefined;
      if (codeStorage) {
        codeStorage.codeFileMode = isCodeFile;
        codeStorage.codeLanguage = activeCodeLanguage;
      }
      const focusStorage = editor.storage.winpadBlockFocus as
        | { enabled: boolean }
        | undefined;
      if (focusStorage) {
        focusStorage.enabled = !isCodeFile && !isReadOnly;
      }
      editor.setEditable(!isReadOnly, false);
      if (
        isCodeFile &&
        (editor.state.doc.childCount !== 1 ||
          editor.state.doc.firstChild?.type.name !== "codeBlock")
      ) {
        isHydratingRef.current = true;
        try {
          const nextState = createIsolatedEditorState(editor, activeNote.contentJson);
          editor.view.updateState(nextState);
          editorStateMemoryRef.current[activeNote.id] = nextState;
        } finally {
          isHydratingRef.current = false;
        }
      }
    }, [editor, activeNote?.format, activeNote?.readOnly, isCodeFile, isReadOnly, activeCodeLanguage, createIsolatedEditorState]);

    // Listen to native Tauri drag-and-drop events (with cancellation guard for StrictMode)
    useEffect(() => {
      if (!editor) return;
      let cancelled = false;
      let unlisten: (() => void) | undefined;

      void getCurrentWebview()
        .onDragDropEvent(async (event) => {
          if (cancelled) return;
          if (event.payload.type === "over" || event.payload.type === "enter") {
            const pos = event.payload.position;
            const dpr = window.devicePixelRatio || 1;
            const target = pos
              ? detectEditorDropTarget(editor, pos.x / dpr, pos.y / dpr)
              : null;
            setMediaDropTarget(target);
            setDragHover(!target);
          } else if (event.payload.type === "leave") {
            setDragHover(false);
            setMediaDropTarget(null);
          } else if (event.payload.type === "drop") {
            const pos = event.payload.position;
            const dpr = window.devicePixelRatio || 1;
            const dropTarget = pos
              ? detectEditorDropTarget(editor, pos.x / dpr, pos.y / dpr)
              : null;
            setDragHover(false);
            setMediaDropTarget(null);

            const uniquePaths = Array.from(new Set(event.payload.paths));
            const mediaSpecs: Array<{
              type: MediaNodeTypeName;
              attrs: Record<string, unknown>;
            }> = [];

            for (const p of uniquePaths) {
              const kind = mediaTypeFromPath(p);
              if (kind) {
                if (isCodeFileRef.current) {
                  showToast("Switch to a .npro tab to embed media.");
                } else {
                  await api.allowAssetPath(p).catch(() => {});
                  mediaSpecs.push(buildMediaNodeSpec(p, kind));
                }
              } else {
                await openExternalFilePath(p);
              }
            }

            if (mediaSpecs.length > 0) {
              if (
                dropTarget?.kind === "media" &&
                (dropTarget.side === "left" || dropTarget.side === "right")
              ) {
                let anchor = dropTarget.targetPos;
                for (const spec of mediaSpecs) {
                  insertMediaBesideNode(editor, anchor, spec, dropTarget.side);
                  if (dropTarget.side === "right") {
                    const rowNode = editor.state.doc.nodeAt(anchor);
                    if (rowNode?.type.name === "mediaRow") {
                      anchor += 1 + rowNode.child(0).nodeSize;
                    } else if (rowNode) {
                      anchor += 1 + rowNode.nodeSize;
                    }
                  }
                }
              } else if (dropTarget?.kind === "docColumn") {
                insertMediaSpecsInColumn(
                  editor,
                  mediaSpecs,
                  dropTarget.targetPos,
                  dropTarget.side
                );
              } else if (dropTarget?.kind === "docLine") {
                insertMediaSpecsAt(editor, mediaSpecs, dropTarget.insertPos);
              } else {
                insertMediaSpecs(editor, mediaSpecs);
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

    const insertMediaFromPicker = useCallback(
      async (
        kind: MediaNodeTypeName,
        filterName: string,
        extensions: string[],
        codeHint: string
      ) => {
        if (!editor) return;
        if (isCodeFileRef.current) {
          showToast(codeHint);
          return;
        }
        const picked = await openFileDialog({
          multiple: true,
          filters: [{ name: filterName, extensions }],
        });
        if (!picked) return;
        const list = Array.isArray(picked) ? picked : [picked];
        const specs: Array<{ type: MediaNodeTypeName; attrs: Record<string, unknown> }> =
          [];
        for (const p of list) {
          await api.allowAssetPath(p).catch(() => {});
          specs.push(buildMediaNodeSpec(p, kind));
        }
        insertMediaSpecs(editor, specs);
      },
      [editor, showToast]
    );

    const insertImageFromPicker = useCallback(
      () =>
        insertMediaFromPicker(
          "localImage",
          "Images",
          ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"],
          "Switch to a .npro tab to embed images."
        ),
      [insertMediaFromPicker]
    );

    const insertVideoFromPicker = useCallback(
      () =>
        insertMediaFromPicker(
          "localVideo",
          "Videos",
          ["mp4", "webm", "mov", "m4v", "ogg"],
          "Switch to a .npro tab to embed videos."
        ),
      [insertMediaFromPicker]
    );

    const insertAudioFromPicker = useCallback(
      () =>
        insertMediaFromPicker(
          "localAudio",
          "Audio",
          ["mp3", "wav", "m4a", "aac", "flac", "opus", "weba", "ogg"],
          "Switch to a .npro tab to embed audio."
        ),
      [insertMediaFromPicker]
    );

    useEffect(() => {
      pickerRefs.current.insertImage = insertImageFromPicker;
      pickerRefs.current.insertVideo = insertVideoFromPicker;
      pickerRefs.current.insertAudio = insertAudioFromPicker;
    }, [insertAudioFromPicker, insertImageFromPicker, insertVideoFromPicker]);

    const pasteImageFromClipboard = useCallback(async () => {
      if (!editor) return;
      if (isCodeFileRef.current) {
        showToast("Code files do not support embedded images. Use a .npro note.");
        return;
      }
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
        onPasteCapture={(e) => {
          const pasted = e.clipboardData?.getData("text/plain")?.trim() ?? "";
          if (pasted && isNotepadProShareLink(pasted)) {
            e.preventDefault();
            e.stopPropagation();
            void openSharedLinkRef.current(pasted);
          }
        }}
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

        {isReadOnly && activeNote && (
          <div
            className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b px-6 py-2 text-[12px] select-none"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
              color: "var(--np-text)",
            }}
          >
            <div className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--np-accent)" }} aria-hidden="true" />
              <span className="font-medium">Read-only shared note</span>
              {activeNote.shareExpiresAt && (
                <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                  (expires {new Date(activeNote.shareExpiresAt).toLocaleString()})
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const plain = docJsonToPlainText(activeNote.contentJson);
                  void navigator.clipboard.writeText(plain).then(() => {
                    showToast("Copied note content to clipboard.");
                  });
                }}
                className="flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11.5px] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: "var(--np-border)" }}
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Copy text</span>
              </button>
              <button
                type="button"
                onClick={() => duplicateNoteAsEditable(activeNote.id)}
                className="flex h-7 items-center gap-1 rounded-md px-2.5 text-[11.5px] font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--np-accent)",
                  color: "var(--np-accent-fg)",
                }}
              >
                <FilePlus2 className="h-3 w-3" aria-hidden="true" />
                <span>Make editable copy</span>
              </button>
            </div>
          </div>
        )}

        <div
          className={`print-editor-pad min-h-full px-6 py-4 ${
            wordWrap ? "whitespace-pre-wrap" : "whitespace-pre"
          } ${isCodeFile ? "winpad-code-file" : ""} ${
            tabSwitchTick > 0
              ? tabSwitchTick % 2 === 0
                ? "winpad-editor-switch-a"
                : "winpad-editor-switch-b"
              : ""
          }`}
          style={{
            fontFamily: cssFontFamily,
            fontWeight,
            fontStyle,
            fontSize: `${effectiveFontSize}px`,
          }}
        >
          <SelectionBubbleMenu editor={editor} />
          <EditorContent editor={editor} />
        </div>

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

        <DocDropLineIndicator />

        {/* Drag & Drop overlay */}
        {dragHover && (
          <div className="winpad-animate-backdrop pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#0067c0]/10 backdrop-blur-[1px]">
            <div
              className="winpad-animate-modal rounded-xl border-2 border-dashed px-8 py-5 text-center shadow-lg"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-accent)",
                color: "var(--np-text)",
              }}
            >
              <div className="text-[15px] font-semibold">Drop file to embed or open</div>
              <div className="mt-1 text-[12px]" style={{ color: "var(--np-muted)" }}>
                Images, videos &amp; audio link from disk · Text &amp; code files open in a new tab
              </div>
            </div>
          </div>
        )}

        {/* Right-click context menu */}
        {contextMenu && (
          <div
            className="winpad-animate-pop fixed z-50 w-56 rounded-lg border p-1 text-[12.5px] shadow-xl select-none"
            style={{
              top: Math.min(contextMenu.y, window.innerHeight - 240),
              left: Math.min(contextMenu.x, window.innerWidth - 230),
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
              color: "var(--np-text)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {!isReadOnly ? (
              <>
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
              </>
            ) : (
              activeNote && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setContextMenu(null);
                      duplicateNoteAsEditable(activeNote.id);
                    }}
                    className="w-full rounded px-3 py-1.5 text-left font-medium hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ color: "var(--np-accent)" }}
                  >
                    Make editable copy
                  </button>
                  <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
                </>
              )
            )}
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
            {!isReadOnly && (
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
            )}

            {!isReadOnly && editor?.isActive("table") && (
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
