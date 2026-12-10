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
import { Copy, ExternalLink, FilePlus2, Lock, Sparkles, Youtube } from "lucide-react";
import {
  LocalAudioNode,
  LocalImageNode,
  LocalVideoNode,
  YoutubeEmbedNode,
} from "./mediaExtensions";
import {
  buildMediaNodeSpec,
  insertInlineMediaSpecs,
  isMediaNodeName,
  mediaTypeFromPath,
  normalizeMediaDocJson,
} from "./mediaLayoutUtils";
import {
  detectInlineDropCaret,
  getInlineDropCaret,
  setInlineDropCaret,
  subscribeMediaDrag,
  type InlineDropCaret,
} from "./mediaDragState";
import { WinPadCodeBlock } from "./codeBlockExtension";
import { BlockFocusExtension } from "./blockFocusExtension";
import { FindHighlightExtension, findHighlightKey } from "./findHighlight";
import { SecretMark, secretRevealKey } from "./secretMarkExtension";
import { SecretFloatingPill } from "./SecretFloatingPill";
import { MarkdownPreviewView } from "./MarkdownPreviewView";
import {
  SlashCommandMenu,
  buildSlashCommands,
  filterSlashCommands,
  type SlashCommandItem,
} from "./SlashCommandMenu";
import { SelectionBubbleMenu } from "./SelectionBubbleMenu";
import { AiPanel, type AiSession } from "./AiPanel";
import { AiHighlightExtension, getAiRange, setAiRange } from "./aiHighlightExtension";
import {
  api,
  docJsonToPlainText,
  EMPTY_DOC_JSON,
} from "../../lib/tauriApi";
import { isAiConfigured } from "../../lib/aiClient";
import { extractAiText } from "../../lib/aiText";
import { useAiStore } from "../../stores/useAiStore";
import { isNotepadProShareLink } from "../../lib/shareNote";
import { docJsonToMarkdownSource, markdownToHtml } from "../../lib/markdownRenderer";
import { buildYoutubeWatchUrl, parseYoutubeVideoId } from "../../lib/youtube";
import {
  detectLanguageFromFileName,
  detectLanguageFromFormat,
  isCodeFormat,
  lowlight,
} from "../../lib/codeLanguages";
import { useAppStore } from "../../stores/useAppStore";
import { FindBar } from "../FindBar";

const DocDropLineIndicator: React.FC = () => {
  const [caret, setCaret] = useState<InlineDropCaret | null>(() => getInlineDropCaret());

  useEffect(() => {
    return subscribeMediaDrag(() => setCaret(getInlineDropCaret()));
  }, []);

  if (!caret) return null;

  return (
    <div
      className="pointer-events-none fixed z-50 w-0.5 rounded-full shadow-sm"
      style={{
        left: caret.rect.left,
        top: caret.rect.top,
        height: caret.rect.height,
        backgroundColor: "var(--np-accent)",
      }}
    />
  );
};

export interface NoteEditorHandle {
  getEditor: () => Editor | null;
  insertImageFromPicker: () => Promise<void>;
  insertVideoFromPicker: () => Promise<void>;
  insertAudioFromPicker: () => Promise<void>;
  insertYoutubePrompt: () => void;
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
      markdownPreviewMap,
      showToast,
    } = useAppStore();

    const activeNote = notes.find((n) => n.id === activeTabId);
    const isReadOnly = !!activeNote?.readOnly;
    const isCodeFile = !!activeNote && isCodeFormat(activeNote.format);
    const isMarkdownPreview = !!(activeNote && markdownPreviewMap[activeNote.id]);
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
    const [pendingLinkUrl, setPendingLinkUrl] = useState<string | null>(null);
    const [youtubeModalOpen, setYoutubeModalOpen] = useState(false);
    const [youtubeUrlInput, setYoutubeUrlInput] = useState("");
    const [youtubeError, setYoutubeError] = useState<string | null>(null);
    const [tabSwitchTick, setTabSwitchTick] = useState(0);
    const [aiSession, setAiSession] = useState<AiSession | null>(null);
    const aiOpenRequest = useAiStore((s) => s.openRequest);
    const aiEnabled = useAiStore((s) => s.enabled);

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
      insertYoutube: () => void;
      askAi: () => void;
    }>({
      insertImage: async () => {},
      insertVideo: async () => {},
      insertAudio: async () => {},
      insertYoutube: () => {},
      askAi: () => {},
    });

    const slashCommands = React.useMemo(
      () =>
        buildSlashCommands({
          onInsertImage: () => pickerRefs.current.insertImage(),
          onInsertVideo: () => pickerRefs.current.insertVideo(),
          onInsertAudio: () => pickerRefs.current.insertAudio(),
          onInsertYoutube: () => pickerRefs.current.insertYoutube(),
          onAskAi: aiEnabled ? () => pickerRefs.current.askAi() : undefined,
        }),
      [aiEnabled]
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
          if (isMediaNodeName(node.type.name)) {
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
        insertInlineMediaSpecs(ed, [buildMediaNodeSpec(filePath, "localImage", mode)]);
      },
      []
    );

    const insertVideoPath = useCallback(async (ed: Editor, filePath: string) => {
      await api.allowAssetPath(filePath).catch(() => {});
      insertInlineMediaSpecs(ed, [buildMediaNodeSpec(filePath, "localVideo")]);
    }, []);

    const insertAudioPath = useCallback(async (ed: Editor, filePath: string) => {
      await api.allowAssetPath(filePath).catch(() => {});
      insertInlineMediaSpecs(ed, [buildMediaNodeSpec(filePath, "localAudio")]);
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
          HTMLAttributes: {
            title: "Ctrl+Click to open link",
          },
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
        SecretMark,
        AiHighlightExtension,
        LocalImageNode,
        LocalVideoNode,
        LocalAudioNode,
        YoutubeEmbedNode,
      ],
      content: normalizeMediaDocJson(
        activeNote
          ? JSON.parse(activeNote.contentJson || EMPTY_DOC_JSON)
          : JSON.parse(EMPTY_DOC_JSON)
      ),
      editorProps: {
        attributes: {
          class: "winpad-editor",
        },
        handleKeyDown: (view, event) => {
          // Pressing Enter when an inline media node is selected pushes it down cleanly (like MS Word)
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            view.state.selection instanceof NodeSelection &&
            isMediaNodeName(view.state.selection.node.type.name)
          ) {
            event.preventDefault();
            const selPos = view.state.selection.from;
            const $pos = view.state.doc.resolve(selPos);
            const tr = view.state.tr;

            if (selPos > $pos.start()) {
              tr.split(selPos);
              tr.setSelection(NodeSelection.create(tr.doc, selPos + 2));
            } else {
              const pType = view.state.schema.nodes.paragraph;
              if (pType) {
                const emptyP = pType.create();
                const blockPos = $pos.before();
                tr.insert(blockPos, emptyP);
                tr.setSelection(NodeSelection.create(tr.doc, selPos + emptyP.nodeSize));
              }
            }
            view.dispatch(tr.scrollIntoView());
            return true;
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

    // ---------- AI assistant ----------
    const openAiPanel = useCallback(() => {
      const ed = editorInstanceRef.current;
      if (!ed || ed.isDestroyed) return;
      if (!isAiConfigured()) {
        showToast("AI is not available in this build.");
        return;
      }
      if (!useAiStore.getState().enabled) {
        showToast("AI is turned off. Turn it on in Settings.");
        return;
      }
      const { selection, doc } = ed.state;
      if (selection.empty || selection instanceof NodeSelection) {
        showToast("Select some text first to use AI.");
        return;
      }
      const { from, to } = selection;
      const text = extractAiText(doc, from, to);
      if (!text.full.trim()) {
        showToast("Select some text first to use AI.");
        return;
      }
      const inCodeBlock = selection.$from.parent.type.name === "codeBlock";
      ed.view.dispatch(setAiRange(ed.state.tr, { from, to }));
      setAiSession({
        id: Date.now(),
        range: { from, to },
        text,
        readOnly: isReadOnlyRef.current,
        inCode: isCodeFileRef.current || inCodeBlock,
      });
    }, [showToast]);

    const closeAiPanel = useCallback((opts?: { restoreSelection?: boolean }) => {
      setAiSession(null);
      const ed = editorInstanceRef.current;
      if (!ed || ed.isDestroyed) return;
      const range = getAiRange(ed.state);
      if (range) ed.view.dispatch(setAiRange(ed.state.tr, null));
      if (opts?.restoreSelection && range) {
        ed.chain().focus().setTextSelection(range).run();
      }
    }, []);

    pickerRefs.current.askAi = () => {
      const ed = editorInstanceRef.current;
      if (!ed) return;
      // Slash command: select the current block's text, then open the panel.
      const { $from } = ed.state.selection;
      if ($from.parent.isTextblock && $from.parent.content.size > 0) {
        ed.commands.setTextSelection({ from: $from.start(), to: $from.end() });
      }
      openAiPanel();
    };

    // Ctrl+J opens the AI panel, also in read-only notes where the editor cannot take focus.
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "j") return;
        if (isMarkdownPreview) return;
        e.preventDefault();
        if (!aiSession) openAiPanel();
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [aiSession, isMarkdownPreview, openAiPanel]);

    useEffect(() => {
      if (aiOpenRequest > 0) openAiPanel();
    }, [aiOpenRequest, openAiPanel]);

    // The panel belongs to one tab and one view.
    useEffect(() => {
      setAiSession(null);
    }, [activeTabId, isMarkdownPreview]);

    const createIsolatedEditorState = useCallback((ed: Editor, contentJson: string) => {
      let docNode;
      try {
        const parsed = normalizeMediaDocJson(JSON.parse(contentJson || EMPTY_DOC_JSON));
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
        if (!useAppStore.getState().findOpen && findHighlightKey.getState(editor.state)?.query) {
          editor.view.dispatch(
            editor.state.tr.setMeta(findHighlightKey, { query: "", activeIndex: 0 })
          );
        }
        if (getAiRange(editor.state)) {
          editor.view.dispatch(setAiRange(editor.state.tr, null));
        }
        if (activeTabId) {
          editorStateMemoryRef.current[activeTabId] = editor.state;
        }
      } finally {
        isHydratingRef.current = false;
      }

      const saved = activeTabId ? cursorMemoryRef.current[activeTabId] : undefined;
      requestAnimationFrame(() => {
        if (!editor || editor.isDestroyed) return;
        const maxPos = editor.state.doc.content.size;
        const findBarFocused = Boolean(document.activeElement?.closest(".winpad-find-bar"));
        if (saved) {
          const from = Math.max(0, Math.min(saved.from, maxPos));
          const to = Math.max(0, Math.min(saved.to, maxPos));
          if (findBarFocused) {
            editor.commands.setTextSelection({ from, to });
          } else {
            editor.chain().focus().setTextSelection({ from, to }).run();
          }
          if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = saved.scrollTop;
          }
        } else if (!findBarFocused) {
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
              ? detectInlineDropCaret(editor, pos.x / dpr, pos.y / dpr)
              : null;
            setInlineDropCaret(target);
            setDragHover(!target);
          } else if (event.payload.type === "leave") {
            setDragHover(false);
            setInlineDropCaret(null);
          } else if (event.payload.type === "drop") {
            const pos = event.payload.position;
            const dpr = window.devicePixelRatio || 1;
            const dropTarget = pos
              ? detectInlineDropCaret(editor, pos.x / dpr, pos.y / dpr)
              : null;
            setDragHover(false);
            setInlineDropCaret(null);

            const uniquePaths = Array.from(new Set(event.payload.paths));
            const mediaSpecs = [];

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
              insertInlineMediaSpecs(editor, mediaSpecs, dropTarget?.insertPos);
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

    // Dismiss custom context menu on click, Escape, or window blur
    useEffect(() => {
      if (!contextMenu) return;
      const close = () => setContextMenu(null);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setContextMenu(null);
      };
      window.addEventListener("click", close);
      window.addEventListener("blur", close);
      window.addEventListener("keydown", onKey);
      return () => {
        window.removeEventListener("click", close);
        window.removeEventListener("blur", close);
        window.removeEventListener("keydown", onKey);
      };
    }, [contextMenu]);

    const writeTextToClipboard = useCallback(async (text: string): Promise<boolean> => {
      try {
        await api.writeClipboardText(text);
        return true;
      } catch {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          return false;
        }
      }
    }, []);

    const readTextFromClipboard = useCallback(async (): Promise<string | null> => {
      try {
        const text = await api.readClipboardText();
        if (text && text.length > 0) return text;
      } catch {
        // Fallback to browser clipboard API when outside Tauri runtime
      }
      try {
        const text = await navigator.clipboard.readText();
        return text && text.length > 0 ? text : null;
      } catch {
        return null;
      }
    }, []);

    const getSelectedEditorText = useCallback((): string => {
      if (!editor) return "";
      const { selection } = editor.state;
      if (!selection.empty) {
        const docText = editor.state.doc.textBetween(selection.from, selection.to, "\n");
        if (docText) return docText;
      }
      return window.getSelection()?.toString() ?? "";
    }, [editor]);

    const handleContextCopy = useCallback(async () => {
      const selectedText = getSelectedEditorText();
      if (!selectedText) return;
      const ok = await writeTextToClipboard(selectedText);
      if (!ok) {
        showToast("Unable to copy text to clipboard.");
      }
    }, [getSelectedEditorText, showToast, writeTextToClipboard]);

    const handleContextCut = useCallback(async () => {
      if (!editor || isReadOnly) return;
      const selectedText = getSelectedEditorText();
      if (!selectedText) return;
      const ok = await writeTextToClipboard(selectedText);
      if (ok) {
        editor.chain().focus().deleteSelection().run();
      } else {
        showToast("Unable to access clipboard.");
      }
    }, [editor, getSelectedEditorText, isReadOnly, showToast, writeTextToClipboard]);

    const handleContextPaste = useCallback(async () => {
      if (!editor || isReadOnly) return;
      const text = await readTextFromClipboard();
      if (text !== null) {
        const trimmed = text.trim();
        if (trimmed && isNotepadProShareLink(trimmed)) {
          void openSharedLinkRef.current(trimmed);
          return;
        }
        editor.commands.focus();
        editor.view.pasteText(text);
        return;
      }
      if (!isCodeFileRef.current) {
        await handleClipboardImagePaste(editor);
      }
    }, [editor, handleClipboardImagePaste, isReadOnly, readTextFromClipboard]);

    const insertMediaFromPicker = useCallback(
      async (
        kind: "localImage" | "localVideo" | "localAudio",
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
        const specs = [];
        for (const p of list) {
          await api.allowAssetPath(p).catch(() => {});
          specs.push(buildMediaNodeSpec(p, kind));
        }
        insertInlineMediaSpecs(editor, specs);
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

    const insertYoutubePrompt = useCallback(() => {
      if (isCodeFileRef.current) {
        showToast("Code files do not support embedded media. Use a .npro note.");
        return;
      }
      setYoutubeUrlInput("");
      setYoutubeError(null);
      setYoutubeModalOpen(true);
    }, [showToast]);

    const handleConfirmYoutubeEmbed = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        if (!editor) return;
        const videoId = parseYoutubeVideoId(youtubeUrlInput);
        if (!videoId) {
          setYoutubeError("Paste a valid YouTube URL (watch, youtu.be, or shorts).");
          return;
        }
        insertInlineMediaSpecs(editor, [
          {
            type: "youtubeEmbed",
            attrs: {
              videoId,
              url: buildYoutubeWatchUrl(videoId),
              width: 560,
              widthPct: null,
            },
          },
        ]);
        setYoutubeModalOpen(false);
        setYoutubeUrlInput("");
        setYoutubeError(null);
      },
      [editor, youtubeUrlInput]
    );

    useEffect(() => {
      pickerRefs.current.insertImage = insertImageFromPicker;
      pickerRefs.current.insertVideo = insertVideoFromPicker;
      pickerRefs.current.insertAudio = insertAudioFromPicker;
      pickerRefs.current.insertYoutube = insertYoutubePrompt;
    }, [insertAudioFromPicker, insertImageFromPicker, insertVideoFromPicker, insertYoutubePrompt]);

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
        insertYoutubePrompt,
        pasteImageFromClipboard,
        insertTimestamp,
      }),
      [
        editor,
        insertAudioFromPicker,
        insertImageFromPicker,
        insertVideoFromPicker,
        insertYoutubePrompt,
        pasteImageFromClipboard,
        insertTimestamp,
      ]
    );

    const effectiveFontSize = Math.round((fontSize * zoomLevel) / 100);
    const cssFontFamily = fontFamily.includes(",") ? fontFamily : `"${fontFamily}", sans-serif`;
    const markdownHtml = React.useMemo(() => {
      if (!isMarkdownPreview || !activeNote) return "";
      const rawText = docJsonToMarkdownSource(activeNote.contentJson || EMPTY_DOC_JSON);
      return markdownToHtml(rawText);
    }, [isMarkdownPreview, activeNote]);

    useEffect(() => {
      if (isMarkdownPreview && scrollContainerRef.current) {
        scrollContainerRef.current.scrollLeft = 0;
      }
    }, [isMarkdownPreview]);

    return (
      <div
        ref={scrollContainerRef}
        onScroll={() => saveCurrentCursorState(activeNoteIdRef.current, editor)}
        onClickCapture={(e) => {
          const anchor = (e.target as HTMLElement | null)?.closest?.(
            "a[href]"
          ) as HTMLAnchorElement | null;
          if (!anchor) return;
          const href = anchor.getAttribute("href")?.trim();
          if (!href) return;
          if (isMarkdownPreview || e.ctrlKey || e.metaKey) {
            e.preventDefault();
            e.stopPropagation();
            if (isNotepadProShareLink(href)) {
              void openSharedLinkRef.current(href);
            } else {
              setPendingLinkUrl(href);
            }
          }
        }}
        onPasteCapture={(e) => {
          const pasted = e.clipboardData?.getData("text/plain")?.trim() ?? "";
          if (pasted && isNotepadProShareLink(pasted)) {
            e.preventDefault();
            e.stopPropagation();
            void openSharedLinkRef.current(pasted);
          }
        }}
        className={`print-scroll-reset winpad-canvas-scroll relative flex-1 ${
          isMarkdownPreview ? "overflow-y-auto overflow-x-hidden" : "overflow-auto"
        }`}
        style={{ backgroundColor: "var(--np-canvas)", color: "var(--np-text)" }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            if (editor && (secretRevealKey.getState(editor.state)?.length ?? 0) > 0) {
              editor.view.dispatch(
                editor.state.tr.setMeta(secretRevealKey, { clearAll: true })
              );
            }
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
            isMarkdownPreview
              ? "whitespace-normal"
              : `${wordWrap ? "whitespace-pre-wrap" : "whitespace-pre"} ${
                  isCodeFile ? "winpad-code-file" : ""
                }`
          } ${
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
          {isMarkdownPreview && <MarkdownPreviewView html={markdownHtml} />}
          <div className={isMarkdownPreview ? "hidden" : undefined}>
            <SelectionBubbleMenu
              editor={editor}
              onAskAi={aiEnabled ? openAiPanel : undefined}
              suppressed={!!aiSession}
            />
            <EditorContent editor={editor} />
          </div>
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

        {aiSession && editor && (
          <AiPanel
            key={aiSession.id}
            editor={editor}
            session={aiSession}
            onClose={closeAiPanel}
            onToast={showToast}
          />
        )}

        <SecretFloatingPill
          editor={editor}
          containerRef={scrollContainerRef}
          onToast={showToast}
        />

        {/* Embed YouTube Video Modal */}
        {youtubeModalOpen && (
          <div
            className="no-print winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
            onClick={() => setYoutubeModalOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setYoutubeModalOpen(false);
            }}
          >
            <form
              onSubmit={handleConfirmYoutubeEmbed}
              onClick={(e) => e.stopPropagation()}
              className="winpad-animate-modal w-[420px] max-w-[calc(100vw-32px)] rounded-xl border p-4 shadow-2xl"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
                color: "var(--np-text)",
              }}
            >
              <div className="mb-1.5 flex items-center gap-2">
                <Youtube className="h-4 w-4 shrink-0 text-[#ff0000]" aria-hidden="true" />
                <h3 className="text-[14px] font-semibold">Embed YouTube Video</h3>
              </div>
              <p className="mb-2.5 text-[12px]" style={{ color: "var(--np-muted)" }}>
                Paste a YouTube video link (youtube.com/watch?v=..., youtu.be/..., or shorts/...):
              </p>
              <input
                type="text"
                autoFocus
                value={youtubeUrlInput}
                onChange={(e) => {
                  setYoutubeUrlInput(e.target.value);
                  if (youtubeError) setYoutubeError(null);
                }}
                placeholder="https://www.youtube.com/watch?v=..."
                className="mb-2 w-full rounded-lg border px-3 py-2 text-[12.5px] outline-none focus:border-[#0067c0] dark:focus:border-[#4cc2ff]"
                style={{
                  backgroundColor: "var(--np-canvas)",
                  borderColor: "var(--np-border)",
                }}
              />
              {youtubeError && (
                <p className="mb-2.5 text-[11.5px] text-red-500">{youtubeError}</p>
              )}
              <div className="mt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setYoutubeModalOpen(false)}
                  className="rounded-md border px-3 py-1.5 text-[12px] hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: "var(--np-border)" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: "var(--np-accent)" }}
                >
                  <Youtube className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Embed Video</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Ctrl+Click / Markdown Preview Link Redirect Popup */}
        {pendingLinkUrl && (
          <div
            className="no-print winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
            onClick={() => setPendingLinkUrl(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPendingLinkUrl(null);
            }}
          >
            <div
              className="winpad-animate-modal w-[420px] max-w-[calc(100vw-32px)] rounded-xl border p-4 shadow-2xl"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
                color: "var(--np-text)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-1.5 flex items-center gap-2">
                <ExternalLink
                  className="h-4 w-4 shrink-0"
                  style={{ color: "var(--np-accent)" }}
                  aria-hidden="true"
                />
                <h3 className="text-[14px] font-semibold">Open external link?</h3>
              </div>
              <p className="mb-2.5 text-[12px]" style={{ color: "var(--np-muted)" }}>
                This link will open in your default web browser:
              </p>
              <div
                className="mb-4 max-h-24 overflow-y-auto rounded-lg border px-3 py-2 font-mono text-[11.5px] break-all select-all"
                style={{
                  backgroundColor: "var(--np-canvas)",
                  borderColor: "var(--np-border)",
                }}
              >
                {pendingLinkUrl}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const url = pendingLinkUrl;
                    setPendingLinkUrl(null);
                    void api
                      .writeClipboardText(url)
                      .catch(() => navigator.clipboard.writeText(url))
                      .then(() => showToast("Link copied to clipboard."));
                  }}
                  className="rounded-md border px-3 py-1.5 text-[12px] hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: "var(--np-border)" }}
                >
                  Copy URL
                </button>
                <button
                  type="button"
                  onClick={() => setPendingLinkUrl(null)}
                  className="rounded-md border px-3 py-1.5 text-[12px] hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: "var(--np-border)" }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    const url = pendingLinkUrl;
                    setPendingLinkUrl(null);
                    void api.openExternalUrl(url).catch((err) => {
                      showToast(err instanceof Error ? err.message : String(err));
                    });
                  }}
                  className="flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: "var(--np-accent)" }}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open Link</span>
                </button>
              </div>
            </div>
          </div>
        )}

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
        {contextMenu && (() => {
          const hasTextSelection = Boolean(
            editor && (!editor.state.selection.empty || window.getSelection()?.toString())
          );
          const hasRangeSelection = Boolean(editor && !editor.state.selection.empty);
          const menuItemClass =
            "flex w-full items-center justify-between rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40";

          return (
            <div
              className="winpad-animate-pop fixed z-50 w-60 rounded-lg border p-1 text-[12.5px] shadow-xl select-none"
              style={{
                top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 360)),
                left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 250)),
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
                color: "var(--np-text)",
              }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => e.stopPropagation()}
            >
              {hasRangeSelection && aiEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setContextMenu(null);
                      openAiPanel();
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--np-accent)" }} aria-hidden="true" />
                      Ask AI
                    </span>
                    <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                      Ctrl+J
                    </span>
                  </button>
                  <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
                </>
              )}
              {!isReadOnly && (
                <button
                  type="button"
                  disabled={!hasRangeSelection}
                  onClick={() => {
                    setContextMenu(null);
                    void handleContextCut();
                  }}
                  className={menuItemClass}
                >
                  <span>Cut</span>
                  <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                    Ctrl+X
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={!hasTextSelection}
                onClick={() => {
                  setContextMenu(null);
                  void handleContextCopy();
                }}
                className={menuItemClass}
              >
                <span>Copy</span>
                <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                  Ctrl+C
                </span>
              </button>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    void handleContextPaste();
                  }}
                  className={menuItemClass}
                >
                  <span>Paste</span>
                  <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                    Ctrl+V
                  </span>
                </button>
              )}
              {!isReadOnly && (
                <button
                  type="button"
                  disabled={!hasRangeSelection}
                  onClick={() => {
                    setContextMenu(null);
                    editor?.chain().focus().deleteSelection().run();
                  }}
                  className={menuItemClass}
                >
                  <span>Delete</span>
                  <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                    Del
                  </span>
                </button>
              )}

              {!isReadOnly && !isCodeFile && hasTextSelection && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    editor?.chain().focus().toggleMark("secret").run();
                  }}
                  className={menuItemClass}
                >
                  <span>{editor?.isActive("secret") ? "Unblur Password" : "Blur Password"}</span>
                  <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                    Ctrl+Shift+H
                  </span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />

              <button
                type="button"
                onClick={() => {
                  setContextMenu(null);
                  editor?.chain().focus().selectAll().run();
                }}
                className={menuItemClass}
              >
                <span>Select all</span>
                <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                  Ctrl+A
                </span>
              </button>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    insertTimestamp();
                  }}
                  className={menuItemClass}
                >
                  <span>Insert Time/Date</span>
                  <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                    F5
                  </span>
                </button>
              )}

              {!isReadOnly && !isCodeFile ? (
                <>
                  <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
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
                      insertYoutubePrompt();
                    }}
                    className="w-full rounded px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    Embed YouTube video...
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
                </>
              ) : (
                isReadOnly &&
                activeNote && (
                  <>
                    {!isReadOnly && !isCodeFile && hasTextSelection && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    editor?.chain().focus().toggleMark("secret").run();
                  }}
                  className={menuItemClass}
                >
                  <span>{editor?.isActive("secret") ? "Unblur Password" : "Blur Password"}</span>
                  <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                    Ctrl+Shift+H
                  </span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: "var(--np-border)" }} />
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
                  </>
                )
              )}

              {!isReadOnly && editor?.isActive("table") && (
                <>
                  {!isReadOnly && !isCodeFile && hasTextSelection && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    editor?.chain().focus().toggleMark("secret").run();
                  }}
                  className={menuItemClass}
                >
                  <span>{editor?.isActive("secret") ? "Unblur Password" : "Blur Password"}</span>
                  <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                    Ctrl+Shift+H
                  </span>
                </button>
              )}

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
          );
        })()}
      </div>
    );
  }
);

NoteEditor.displayName = "NoteEditor";
