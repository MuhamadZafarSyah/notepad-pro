import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import {
  AlignLeft,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  CornerDownLeft,
  EyeOff,
  Feather,
  FileCode2,
  Languages,
  ListPlus,
  MessageSquareText,
  PenLine,
  RefreshCw,
  Replace,
  Smile,
  Sparkles,
  SpellCheck,
  Square,
  X,
} from "lucide-react";
import {
  AI_MAX_INSTRUCTION_CHARS,
  AI_MAX_TEXT_CHARS,
  AiError,
  describeAiError,
  formatResetIn,
  streamAiCompletion,
  type AiAction,
  type AiRequest,
  type AiTone,
} from "../../lib/aiClient";
import {
  AI_SECRET_PLACEHOLDER,
  answerAsPlainText,
  diffWords,
  extractAiText,
  markdownToNodes,
  type AiSelectionText,
} from "../../lib/aiText";
import { api } from "../../lib/tauriApi";
import { useAiStore } from "../../stores/useAiStore";
import { aiHighlightKey, getAiRange, type AiRange } from "./aiHighlightExtension";

export interface AiSession {
  id: number;
  range: AiRange;
  text: AiSelectionText;
  readOnly: boolean;
  /** Code file, or a selection inside a code block: answers are inserted as plain text. */
  inCode: boolean;
}

interface AiPanelProps {
  editor: Editor;
  session: AiSession;
  onClose: (opts?: { restoreSelection?: boolean }) => void;
  onToast: (msg: string) => void;
}

type SubMenu = "length" | "tone" | "translate";

interface MenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  keywords: string[];
  request?: Omit<AiRequest, "text">;
  sub?: SubMenu;
  ask?: boolean;
}

type View =
  | { kind: "consent" }
  | { kind: "menu"; sub: SubMenu | null }
  | { kind: "running"; label: string }
  | { kind: "result"; label: string }
  | { kind: "error"; message: string; retry: boolean; editQuestion: boolean };

const ICON = "h-4 w-4";

const LANGUAGES: Array<[string, string, string[]]> = [
  ["en", "English", ["inggris"]],
  ["id", "Indonesian", ["indonesia", "bahasa"]],
  ["ms", "Malay", ["melayu", "malaysia"]],
  ["ja", "Japanese", ["jepang"]],
  ["ko", "Korean", ["korea"]],
  ["zh", "Chinese (Simplified)", ["mandarin", "china", "cina"]],
  ["ar", "Arabic", ["arab"]],
  ["es", "Spanish", ["spanyol"]],
  ["fr", "French", ["prancis"]],
  ["de", "German", ["jerman"]],
  ["pt", "Portuguese", ["portugis"]],
  ["ru", "Russian", ["rusia"]],
  ["hi", "Hindi", ["india"]],
  ["th", "Thai", ["thailand"]],
  ["vi", "Vietnamese", ["vietnam"]],
];

const TONES: Array<[AiTone, string]> = [
  ["professional", "Professional"],
  ["formal", "Formal"],
  ["casual", "Casual"],
  ["friendly", "Friendly"],
];

function topItems(session: AiSession): MenuItem[] {
  const translate: MenuItem = {
    id: "translate",
    label: "Translate",
    icon: <Languages className={ICON} />,
    keywords: ["translate", "terjemah", "language", "bahasa"],
    sub: "translate",
  };
  if (session.inCode) {
    const items: MenuItem[] = [
      {
        id: "explain_code",
        label: "Explain code",
        icon: <FileCode2 className={ICON} />,
        keywords: ["explain", "jelaskan", "code", "kode"],
        request: { action: "explain_code" },
      },
    ];
    if (!session.readOnly) {
      items.push({
        id: "comment_code",
        label: "Add comments",
        icon: <MessageSquareText className={ICON} />,
        keywords: ["comment", "komentar", "document", "docs"],
        request: { action: "comment_code" },
      });
    }
    return items;
  }
  const summarize: MenuItem = {
    id: "summarize",
    label: "Summarize",
    icon: <AlignLeft className={ICON} />,
    keywords: ["summary", "summarize", "ringkas", "rangkum", "tldr"],
    request: { action: "summarize" },
  };
  const explain: MenuItem = {
    id: "explain",
    label: "Explain",
    icon: <CircleHelp className={ICON} />,
    keywords: ["explain", "jelaskan", "meaning", "arti"],
    request: { action: "explain" },
  };
  if (session.readOnly) return [summarize, explain, translate];
  return [
    {
      id: "improve",
      label: "Improve writing",
      icon: <PenLine className={ICON} />,
      keywords: ["improve", "perbaiki", "rewrite", "tulis ulang", "better"],
      request: { action: "improve" },
    },
    {
      id: "fix_spelling",
      label: "Fix spelling & grammar",
      icon: <SpellCheck className={ICON} />,
      keywords: ["spelling", "grammar", "ejaan", "typo", "tata bahasa"],
      request: { action: "fix_spelling" },
    },
    summarize,
    {
      id: "simplify",
      label: "Simplify",
      icon: <Feather className={ICON} />,
      keywords: ["simplify", "sederhana", "simple", "mudah"],
      request: { action: "simplify" },
    },
    {
      id: "length",
      label: "Make shorter / longer",
      icon: <ArrowLeftRight className={ICON} />,
      keywords: ["shorter", "longer", "pendek", "panjang", "length"],
      sub: "length",
    },
    {
      id: "tone",
      label: "Change tone",
      icon: <Smile className={ICON} />,
      keywords: ["tone", "nada", "formal", "casual", "santai", "professional", "friendly"],
      sub: "tone",
    },
    translate,
    explain,
  ];
}

function subItems(sub: SubMenu): MenuItem[] {
  if (sub === "length") {
    return [
      { id: "shorter", label: "Make shorter", icon: <ArrowLeftRight className={ICON} />, keywords: ["shorter", "pendek"], request: { action: "shorter" } },
      { id: "longer", label: "Make longer", icon: <ArrowLeftRight className={ICON} />, keywords: ["longer", "panjang"], request: { action: "longer" } },
    ];
  }
  if (sub === "tone") {
    return TONES.map(([tone, label]) => ({
      id: `tone-${tone}`,
      label,
      icon: <Smile className={ICON} />,
      keywords: [tone, label.toLowerCase()],
      request: { action: "tone", tone },
    }));
  }
  return LANGUAGES.map(([code, label, extra]) => ({
    id: `lang-${code}`,
    label,
    icon: <Languages className={ICON} />,
    keywords: [code, label.toLowerCase(), ...extra],
    request: { action: "translate", targetLang: code },
  }));
}

const SUB_TITLES: Record<SubMenu, string> = {
  length: "Length",
  tone: "Change tone",
  translate: "Translate to",
};

function matches(item: MenuItem, q: string): boolean {
  return item.label.toLowerCase().includes(q) || item.keywords.some((k) => k.includes(q));
}

function labelFor(req: AiRequest): string {
  switch (req.action) {
    case "improve":
      return "Improve writing";
    case "fix_spelling":
      return "Fix spelling & grammar";
    case "summarize":
      return "Summary";
    case "simplify":
      return "Simplified";
    case "shorter":
      return "Shorter";
    case "longer":
      return "Longer";
    case "tone":
      return `${TONES.find(([t]) => t === req.tone)?.[1] ?? "New"} tone`;
    case "translate":
      return `Translation (${LANGUAGES.find(([c]) => c === req.targetLang)?.[1] ?? req.targetLang})`;
    case "explain":
      return "Explanation";
    case "explain_code":
      return "Code explanation";
    case "comment_code":
      return "Commented code";
    case "ask":
      return "Answer";
  }
}

/** Actions whose answer is meant to stand in for the selection. Others default to "Insert below". */
const REPLACING_ACTIONS = new Set<AiAction>([
  "improve",
  "fix_spelling",
  "simplify",
  "shorter",
  "longer",
  "tone",
  "translate",
  "comment_code",
]);

const RETRYABLE = new Set([
  "NETWORK",
  "SERVICE_BUSY",
  "SERVICE_UNAVAILABLE",
  "UPSTREAM_ERROR",
  "RATE_LIMITED",
  "REQUEST_IN_PROGRESS",
  "UNKNOWN",
]);

export const AiPanel: React.FC<AiPanelProps> = ({ editor, session, onClose, onToast }) => {
  const noticeSeen = useAiStore((s) => s.noticeSeen);
  const quota = useAiStore((s) => s.quota);
  const acceptNotice = useAiStore((s) => s.acceptNotice);
  const setQuota = useAiStore((s) => s.setQuota);
  const refreshQuota = useAiStore((s) => s.refreshQuota);

  const tooLong = session.text.redacted.length > AI_MAX_TEXT_CHARS;
  const [view, setView] = useState<View>(() =>
    !noticeSeen
      ? { kind: "consent" }
      : tooLong
        ? {
            kind: "error",
            message: `The selection is too long (${session.text.redacted.length.toLocaleString()} characters). Select at most ${AI_MAX_TEXT_CHARS.toLocaleString()}.`,
            retry: false,
            editQuestion: false,
          }
        : { kind: "menu", sub: null }
  );
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [includeSecret, setIncludeSecret] = useState(false);
  const [output, setOutput] = useState("");
  const [lastRequest, setLastRequest] = useState<AiRequest | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void refreshQuota();
  }, [noticeSeen, refreshQuota]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // ---------- positioning ----------
  const updatePosition = useCallback(() => {
    if (editor.isDestroyed) return;
    const range = getAiRange(editor.state) ?? session.range;
    const max = editor.state.doc.content.size;
    let start: { left: number; top: number; bottom: number };
    let end: { left: number; top: number; bottom: number };
    try {
      start = editor.view.coordsAtPos(Math.min(range.from, max));
      end = editor.view.coordsAtPos(Math.min(range.to, max));
    } catch {
      return;
    }
    const width = Math.min(380, window.innerWidth - 24);
    const height = panelRef.current?.offsetHeight ?? 340;
    const margin = 8;
    const below = end.bottom + margin;
    const above = start.top - margin - height;
    const top =
      below + height <= window.innerHeight - 12 || above < 12
        ? Math.min(below, Math.max(12, window.innerHeight - height - 12))
        : above;
    const left = Math.min(Math.max(12, start.left), window.innerWidth - width - 12);
    setPos((prev) =>
      prev && prev.top === top && prev.left === left && prev.width === width ? prev : { top, left, width }
    );
  }, [editor, session.range]);

  useLayoutEffect(() => {
    updatePosition();
  });

  useEffect(() => {
    const onMove = () => updatePosition();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [updatePosition]);

  // ---------- focus ----------
  useEffect(() => {
    if (view.kind === "menu") inputRef.current?.focus();
    else if (view.kind === "result" || view.kind === "consent" || view.kind === "error") {
      (primaryRef.current ?? panelRef.current)?.focus();
    } else panelRef.current?.focus();
  }, [view]);

  // Close when clicking outside the panel (the editor click also moves the selection).
  // Window controls (maximize, pin, zen, title-bar drag) only resize or move the window, so they
  // must not throw away an answer; the resize listener above repositions the panel instead.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.("[data-window-chrome]")) return;
      if (panelRef.current && !panelRef.current.contains(target)) {
        abortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [onClose]);

  // ---------- menu items ----------
  const items = useMemo(() => {
    if (view.kind !== "menu") return [] as MenuItem[];
    const base = view.sub ? subItems(view.sub) : topItems(session);
    const q = query.trim().toLowerCase();
    if (!q) return base;
    const found = base.filter((i) => matches(i, q));
    if (view.sub) return found;
    const ask: MenuItem = {
      id: "ask",
      label: `Ask AI: “${query.trim()}”`,
      icon: <Sparkles className={ICON} />,
      keywords: [],
      ask: true,
    };
    return found.length > 0 ? [...found, ask] : [ask];
  }, [view, session, query]);

  useEffect(() => {
    setSelected(0);
  }, [query, view]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-ai-idx="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // ---------- running ----------
  const run = useCallback(
    async (req: Omit<AiRequest, "text">) => {
      const full: AiRequest = {
        ...req,
        text: includeSecret ? session.text.full : session.text.redacted,
      };
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLastRequest(full);
      setOutput("");
      setTruncated(false);
      setView({ kind: "running", label: labelFor(full) });
      try {
        const result = await streamAiCompletion(full, {
          signal: controller.signal,
          onDelta: (t) => setOutput((prev) => prev + t),
        });
        if (result.quota) setQuota(result.quota);
        setTruncated(result.truncated);
        setView({ kind: "result", label: labelFor(full) });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof AiError && err.quota) setQuota(err.quota);
        const code = err instanceof AiError ? err.code : "UNKNOWN";
        setView({
          kind: "error",
          message: describeAiError(err),
          retry: RETRYABLE.has(code),
          editQuestion: code === "OUT_OF_SCOPE",
        });
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [includeSecret, session, setQuota]
  );

  const choose = (item: MenuItem) => {
    if (item.sub) {
      setQuery("");
      setView({ kind: "menu", sub: item.sub });
      return;
    }
    if (item.ask) {
      const instruction = query.trim().slice(0, AI_MAX_INSTRUCTION_CHARS);
      if (instruction) void run({ action: "ask", instruction });
      return;
    }
    if (item.request) void run(item.request);
  };

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setView({ kind: "menu", sub: null });
  };

  // Seconds spent waiting, so a slow answer reads as "working", not "stuck".
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (view.kind !== "running") return;
    setElapsed(0);
    const started = Date.now();
    const id = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [view]);

  const waitingText =
    elapsed < 2
      ? "Sending to AI"
      : elapsed < 8
        ? "AI is reading your text"
        : elapsed < 20
          ? `Still working · ${elapsed}s`
          : `Taking longer than usual · ${elapsed}s`;

  // ---------- applying the answer ----------
  const answer = output;
  const plainAnswer = answerAsPlainText(answer, session.inCode);
  const sentRedacted = session.text.hasSecret && !includeSecret;
  const replaceBlockedReason = session.readOnly
    ? "This note is read-only."
    : truncated
      ? "The answer was cut off, so replacing would lose the rest of your text."
      : sentRedacted
      ? "Hidden (secret) text wasn't sent, so replacing would remove it."
      : session.text.hasMedia
        ? "Replacing would remove images or media in the selection."
        : null;
  const canInsert = !session.readOnly;
  const preferReplace =
    !replaceBlockedReason && !!lastRequest && REPLACING_ACTIONS.has(lastRequest.action);

  const copyAnswer = async () => {
    try {
      await api.writeClipboardText(plainAnswer);
    } catch {
      await navigator.clipboard.writeText(plainAnswer).catch(() => {});
    }
    onToast("AI answer copied to clipboard.");
    onClose({ restoreSelection: true });
  };

  const apply = (mode: "replace" | "insert") => {
    if (editor.isDestroyed || !editor.isEditable || !plainAnswer.trim()) return;
    const range = getAiRange(editor.state) ?? session.range;
    const { doc } = editor.state;
    if (range.to > doc.content.size) {
      onToast("The note changed. Copy the answer instead.");
      return;
    }
    if (mode === "replace" && extractAiText(doc, range.from, range.to).full !== session.text.full) {
      onToast("The selected text changed. Use Insert below or Copy instead.");
      return;
    }

    let ok = false;
    if (session.inCode) {
      ok = editor
        .chain()
        .focus()
        .command(({ tr }) => {
          closeHistory(tr);
          tr.setMeta(aiHighlightKey, { clear: true });
          if (mode === "replace") {
            tr.insertText(plainAnswer, range.from, range.to);
          } else {
            const $to = tr.doc.resolve(range.to);
            const lineText = $to.parent.textContent;
            const nl = lineText.indexOf("\n", $to.parentOffset);
            const at = $to.start() + (nl === -1 ? lineText.length : nl);
            tr.insertText(`\n${plainAnswer}`, at);
          }
          return true;
        })
        .run();
    } else {
      const nodes = markdownToNodes(answer);
      if (nodes.length === 0) return;
      const single = nodes.length === 1 && nodes[0].type === "paragraph";
      ok = editor
        .chain()
        .focus()
        .command(({ tr }) => {
          closeHistory(tr);
          tr.setMeta(aiHighlightKey, { clear: true });
          return true;
        })
        .command(({ tr, commands }) => {
          if (mode === "replace") {
            return commands.insertContentAt(
              { from: range.from, to: range.to },
              single ? (nodes[0].content ?? []) : nodes,
              { updateSelection: true }
            );
          }
          const $to = tr.doc.resolve(range.to);
          const at = $to.depth >= 1 ? $to.after(1) : range.to;
          return commands.insertContentAt(at, nodes, { updateSelection: true });
        })
        .run();
    }
    if (!ok) {
      onToast("Couldn't insert the answer here. Copy it instead.");
      return;
    }
    onClose();
  };

  // ---------- keyboard ----------
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keep panel keys away from the app's global shortcuts (Escape leaves zen mode, etc.).
    if (["Escape", "Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.stopPropagation();
    }
    if (view.kind === "menu") {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (items.length) setSelected((i) => (i + 1) % items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (items.length) setSelected((i) => (i - 1 + items.length) % items.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = items[selected] ?? items[0];
        if (item) choose(item);
      } else if (e.key === "ArrowRight" && items[selected]?.sub && !query) {
        e.preventDefault();
        choose(items[selected]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (view.sub) {
          setQuery("");
          setView({ kind: "menu", sub: null });
        } else onClose({ restoreSelection: true });
      } else if ((e.key === "Backspace" || e.key === "ArrowLeft") && !query && view.sub) {
        e.preventDefault();
        setView({ kind: "menu", sub: null });
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (view.kind === "running") stop();
      else onClose({ restoreSelection: true });
    }
  };

  // ---------- render ----------
  const remainingText = quota
    ? quota.remaining > 0
      ? `${quota.remaining} of ${quota.limit} AI requests left today`
      : `Daily limit reached · resets in ${formatResetIn(quota.resetAt)}`
    : "Checking today's AI quota…";

  const diff =
    view.kind === "result" && lastRequest?.action === "fix_spelling"
      ? diffWords(lastRequest.text, plainAnswer)
      : null;

  const btn =
    "flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[12px] transition-colors hover:bg-black/5 disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-white/10";
  const primaryBtn =
    "flex h-7 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-40";

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="AI assistant"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="no-print winpad-animate-pop fixed z-50 flex flex-col overflow-hidden rounded-xl border text-[12.5px] shadow-2xl outline-none select-none"
      style={{
        top: pos?.top ?? -9999,
        left: pos?.left ?? -9999,
        width: pos?.width ?? 380,
        maxHeight: "min(460px, calc(100vh - 24px))",
        backgroundColor: "var(--np-surface)",
        borderColor: "var(--np-border)",
        color: "var(--np-text)",
      }}
    >
      {view.kind === "consent" && (
        <div className="p-4">
          <div className="mb-2 flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: "var(--np-accent)" }} aria-hidden="true" />
            <h3 className="text-[14px] font-semibold">Before you use AI</h3>
          </div>
          <p className="mb-3 text-[12px] leading-snug" style={{ color: "var(--np-muted)" }}>
            Only the text you select is sent to Google Gemini, which may use it to improve its
            products. Don't use AI on sensitive information; secret text is sent as{" "}
            {AI_SECRET_PLACEHOLDER}.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} style={{ borderColor: "var(--np-border)" }} onClick={() => onClose({ restoreSelection: true })}>
              Not now
            </button>
            <button
              ref={primaryRef}
              type="button"
              className={primaryBtn}
              style={{ backgroundColor: "var(--np-accent)", color: "var(--np-accent-fg)" }}
              onClick={() => {
                acceptNotice();
                setView(
                  tooLong
                    ? {
                        kind: "error",
                        message: `The selection is too long. Select at most ${AI_MAX_TEXT_CHARS.toLocaleString()} characters.`,
                        retry: false,
                        editQuestion: false,
                      }
                    : { kind: "menu", sub: null }
                );
              }}
            >
              Continue
            </button>
          </div>
        </div>
      )}

      {view.kind === "menu" && (
        <>
          <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: "var(--np-border)" }}>
            {view.sub ? (
              <button
                type="button"
                title="Back"
                onClick={() => setView({ kind: "menu", sub: null })}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            ) : (
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: "var(--np-accent)" }} aria-hidden="true" />
            )}
            <input
              ref={inputRef}
              value={query}
              maxLength={AI_MAX_INSTRUCTION_CHARS}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                view.sub
                  ? `${SUB_TITLES[view.sub]}…`
                  : session.inCode
                    ? "Ask AI about this code…"
                    : "Ask AI about the selected text…"
              }
              aria-label="Ask AI or filter actions"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none select-text"
            />
            {query.trim() && !view.sub && (
              <CornerDownLeft className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
            )}
          </div>

          {(session.text.hasSecret || session.text.hasMedia) && !view.sub && (
            <div className="space-y-1 border-b px-3 py-2 text-[11.5px]" style={{ borderColor: "var(--np-border)", color: "var(--np-muted)" }}>
              {session.text.hasSecret && (
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeSecret}
                    onChange={(e) => setIncludeSecret(e.target.checked)}
                    className="accent-current"
                  />
                  <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {includeSecret
                      ? "Secret text will be sent to Gemini for this request"
                      : `Secret text is sent as ${AI_SECRET_PLACEHOLDER}. Tick to include it`}
                  </span>
                </label>
              )}
              {session.text.hasMedia && <div>Images and other media in the selection are not sent.</div>}
            </div>
          )}

          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5" role="listbox">
            {items.length === 0 ? (
              <div className="px-2.5 py-2" style={{ color: "var(--np-muted)" }}>
                No matching option
              </div>
            ) : (
              items.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === selected}
                  data-ai-idx={idx}
                  onMouseEnter={() => setSelected(idx)}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${
                    idx === selected ? "bg-black/8 dark:bg-white/12" : ""
                  }`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center opacity-80">{item.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.sub && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />}
                </button>
              ))
            )}
          </div>

          <div
            className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px]"
            style={{ borderColor: "var(--np-border)", color: "var(--np-muted)" }}
          >
            <span>{remainingText}</span>
            <span>Each request uses 1</span>
          </div>
        </>
      )}

      {(view.kind === "running" || view.kind === "result") && (
        <>
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2" style={{ borderColor: "var(--np-border)" }}>
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles
                className={`h-4 w-4 shrink-0 ${view.kind === "running" ? "animate-pulse" : ""}`}
                style={{ color: "var(--np-accent)" }}
                aria-hidden="true"
              />
              <span className="truncate font-medium">{view.label}</span>
            </div>
            <button
              type="button"
              title={view.kind === "running" ? "Stop and close (Esc)" : "Discard (Esc)"}
              aria-label="Discard"
              onClick={() => {
                abortRef.current?.abort();
                onClose({ restoreSelection: true });
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {view.kind === "running" && <div className="np-ai-progress" role="progressbar" aria-label="AI is working" />}

          {view.kind === "running" && !answer ? (
            <div className="min-h-[64px] px-3 py-3" aria-live="polite">
              <div className="flex items-center text-[12px]" style={{ color: "var(--np-muted)" }}>
                <span>{waitingText}</span>
                <span className="np-ai-dots ml-0.5" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              </div>
              <div className="mt-3 space-y-2" aria-hidden="true">
                <div className="np-ai-skeleton w-[92%]" />
                <div className="np-ai-skeleton w-[78%]" />
                <div className="np-ai-skeleton w-[55%]" />
              </div>
              {elapsed >= 20 && (
                <p className="mt-3 text-[11.5px]" style={{ color: "var(--np-muted)" }}>
                  The AI service is busy. You can stop and try again; a stopped request may still count.
                </p>
              )}
            </div>
          ) : (
          <div
            className={`min-h-[64px] flex-1 overflow-y-auto px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words select-text ${
              session.inCode ? "font-mono text-[12px]" : ""
            }`}
            aria-live="polite"
          >
            {diff
              ? diff.map((part, i) =>
                  part.kind === "same" ? (
                    <span key={i}>{part.text}</span>
                  ) : part.kind === "added" ? (
                    <span key={i} className="rounded-sm bg-green-500/20 text-green-700 dark:text-green-300">
                      {part.text}
                    </span>
                  ) : (
                    <span key={i} className="rounded-sm bg-red-500/15 text-red-600 line-through dark:text-red-400">
                      {part.text}
                    </span>
                  )
                )
              : view.kind === "result"
                ? plainAnswer
                : answer}
            {view.kind === "running" && (
              <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm align-middle" style={{ backgroundColor: "var(--np-accent)" }} />
            )}
          </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2" style={{ borderColor: "var(--np-border)" }}>
            {view.kind === "running" ? (
              <>
                <button type="button" className={btn} style={{ borderColor: "var(--np-border)" }} onClick={stop}>
                  <Square className="h-3 w-3" />
                  Stop
                </button>
                <span className="ml-auto text-[11px]" style={{ color: "var(--np-muted)" }}>
                  Esc to stop
                </span>
              </>
            ) : (
              <>
                {!session.readOnly && (
                  <button
                    ref={preferReplace ? primaryRef : undefined}
                    type="button"
                    disabled={!!replaceBlockedReason || !plainAnswer.trim()}
                    title={replaceBlockedReason ?? "Replace the selection (one Ctrl+Z undoes it)"}
                    onClick={() => apply("replace")}
                    className={preferReplace ? primaryBtn : btn}
                    style={
                      preferReplace
                        ? { backgroundColor: "var(--np-accent)", color: "var(--np-accent-fg)" }
                        : { borderColor: "var(--np-border)" }
                    }
                  >
                    <Replace className="h-3.5 w-3.5" />
                    Replace
                  </button>
                )}
                {canInsert && (
                  <button
                    ref={!preferReplace ? primaryRef : undefined}
                    type="button"
                    disabled={!plainAnswer.trim()}
                    title="Insert the answer below the selection"
                    onClick={() => apply("insert")}
                    className={!preferReplace ? primaryBtn : btn}
                    style={
                      !preferReplace
                        ? { backgroundColor: "var(--np-accent)", color: "var(--np-accent-fg)" }
                        : { borderColor: "var(--np-border)" }
                    }
                  >
                    <ListPlus className="h-3.5 w-3.5" />
                    Insert below
                  </button>
                )}
                <button
                  ref={session.readOnly ? primaryRef : undefined}
                  type="button"
                  disabled={!plainAnswer.trim()}
                  onClick={() => void copyAnswer()}
                  className={session.readOnly ? primaryBtn : btn}
                  style={
                    session.readOnly
                      ? { backgroundColor: "var(--np-accent)", color: "var(--np-accent-fg)" }
                      : { borderColor: "var(--np-border)" }
                  }
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
                <button
                  type="button"
                  title="Try again (uses 1 request)"
                  onClick={() => lastRequest && void run(lastRequest)}
                  className={btn}
                  style={{ borderColor: "var(--np-border)" }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
              </>
            )}
          </div>
          {view.kind === "result" && (
            <div className="px-3 pb-2 text-[11px]" style={{ color: "var(--np-muted)" }}>
              {replaceBlockedReason && !session.readOnly ? `${replaceBlockedReason} ` : ""}
              {remainingText}. AI can make mistakes; check the answer.
            </div>
          )}
        </>
      )}

      {view.kind === "error" && (
        <div className="p-4">
          <div className="mb-3 flex items-start gap-2">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--np-muted)" }} aria-hidden="true" />
            <p className="text-[12.5px] leading-snug">{view.message}</p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} style={{ borderColor: "var(--np-border)" }} onClick={() => onClose({ restoreSelection: true })}>
              Close
            </button>
            {view.editQuestion && (
              <button
                ref={primaryRef}
                type="button"
                className={primaryBtn}
                style={{ backgroundColor: "var(--np-accent)", color: "var(--np-accent-fg)" }}
                onClick={() => setView({ kind: "menu", sub: null })}
              >
                Edit question
              </button>
            )}
            {view.retry && lastRequest && (
              <button
                ref={view.editQuestion ? undefined : primaryRef}
                type="button"
                className={primaryBtn}
                style={{ backgroundColor: "var(--np-accent)", color: "var(--np-accent-fg)" }}
                onClick={() => void run(lastRequest)}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Try again
              </button>
            )}
            {!view.retry && !view.editQuestion && !tooLong && (
              <button
                ref={primaryRef}
                type="button"
                className={primaryBtn}
                style={{ backgroundColor: "var(--np-accent)", color: "var(--np-accent-fg)" }}
                onClick={() => setView({ kind: "menu", sub: null })}
              >
                Back
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
