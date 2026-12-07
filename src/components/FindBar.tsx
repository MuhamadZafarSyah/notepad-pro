import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import type { Editor } from "@tiptap/react";
import { useAppStore } from "../stores/useAppStore";
import { findAllMatches, findHighlightKey } from "./editor/findHighlight";

interface FindBarProps {
  editor: Editor | null;
}

export const FindBar: React.FC<FindBarProps> = ({ editor }) => {
  const { findOpen, findReplaceMode, findFocusTick, activeTabId, setFindOpen } = useAppStore();
  const [query, setQuery] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [matchStatus, setMatchStatus] = useState("");
  const activeIdxRef = useRef(0);
  const findInputRef = useRef<HTMLInputElement>(null);

  const applyHighlightMeta = useCallback(
    (q: string, idx: number) => {
      if (!editor || editor.isDestroyed) return;
      const tr = editor.state.tr.setMeta(findHighlightKey, {
        query: q,
        activeIndex: idx,
      });
      editor.view.dispatch(tr);
    },
    [editor]
  );

  const scrollActiveMatchIntoView = useCallback(() => {
    requestAnimationFrame(() => {
      const el = document.querySelector(".winpad-find-match-active");
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }, []);

  useEffect(() => {
    if (!findOpen) {
      applyHighlightMeta("", 0);
      return;
    }
    findInputRef.current?.focus();
    findInputRef.current?.select();
  }, [findOpen, findFocusTick, applyHighlightMeta]);

  // Update highlights dynamically when query changes without stealing focus from input
  useEffect(() => {
    if (!findOpen || !editor) return;
    if (!query) {
      activeIdxRef.current = 0;
      applyHighlightMeta("", 0);
      setMatchStatus("");
      return;
    }

    const matches = findAllMatches(editor.state.doc, query);
    if (matches.length === 0) {
      activeIdxRef.current = 0;
      applyHighlightMeta(query, 0);
      setMatchStatus("0 matches");
      return;
    }

    const clamped = Math.min(activeIdxRef.current, matches.length - 1);
    activeIdxRef.current = clamped;
    applyHighlightMeta(query, clamped);
    setMatchStatus(`${clamped + 1} of ${matches.length}`);
    scrollActiveMatchIntoView();
  }, [query, findOpen, editor, activeTabId, applyHighlightMeta, scrollActiveMatchIntoView]);

  if (!findOpen) return null;

  const stepMatch = (direction: 1 | -1) => {
    if (!editor || !query) return;
    const matches = findAllMatches(editor.state.doc, query);
    if (matches.length === 0) {
      setMatchStatus("0 matches");
      return;
    }

    const nextIdx =
      (activeIdxRef.current + direction + matches.length) % matches.length;
    activeIdxRef.current = nextIdx;
    applyHighlightMeta(query, nextIdx);
    setMatchStatus(`${nextIdx + 1} of ${matches.length}`);
    scrollActiveMatchIntoView();
    // Ensure keyboard focus stays in the Find input while spamming Enter
    findInputRef.current?.focus();
  };

  const replaceOne = () => {
    if (!editor || !query) return;
    const matches = findAllMatches(editor.state.doc, query);
    if (matches.length === 0) {
      setMatchStatus("0 matches");
      return;
    }

    const idx = Math.min(activeIdxRef.current, matches.length - 1);
    const target = matches[idx];
    const tr = editor.state.tr.insertText(replaceText, target.from, target.to);
    editor.view.dispatch(tr);

    const remaining = findAllMatches(editor.state.doc, query);
    if (remaining.length === 0) {
      activeIdxRef.current = 0;
      applyHighlightMeta(query, 0);
      setMatchStatus("0 matches");
    } else {
      const nextIdx = idx % remaining.length;
      activeIdxRef.current = nextIdx;
      applyHighlightMeta(query, nextIdx);
      setMatchStatus(`${nextIdx + 1} of ${remaining.length}`);
      scrollActiveMatchIntoView();
    }
  };

  const replaceAll = () => {
    if (!editor || !query) return;
    const matches = findAllMatches(editor.state.doc, query);
    if (matches.length === 0) {
      setMatchStatus("0 matches");
      return;
    }
    const tr = editor.state.tr;
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      tr.insertText(replaceText, m.from, m.to);
    }
    editor.view.dispatch(tr);
    activeIdxRef.current = 0;
    applyHighlightMeta(query, 0);
    setMatchStatus(`Replaced ${matches.length}`);
  };

  const handleClose = () => {
    applyHighlightMeta("", 0);
    setFindOpen(false);
    editor?.commands.focus();
  };

  return (
    <div
      className="winpad-find-bar winpad-animate-find no-print fixed top-[80px] right-6 z-40 w-[330px] rounded-lg border p-2.5 shadow-xl"
      style={{
        backgroundColor: "var(--np-surface)",
        borderColor: "var(--np-border)",
        color: "var(--np-text)",
      }}
    >
      <div className="flex items-center gap-1.5">
        <input
          ref={findInputRef}
          autoFocus
          type="text"
          placeholder="Find..."
          value={query}
          onChange={(e) => {
            activeIdxRef.current = 0;
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              stepMatch(e.shiftKey ? -1 : 1);
            } else if (e.key === "Escape") {
              e.preventDefault();
              handleClose();
            }
          }}
          className="flex-1 rounded border px-2 py-1 text-[12.5px] outline-none"
          style={{
            backgroundColor: "var(--np-canvas)",
            borderColor: "var(--np-border)",
          }}
        />
        <button
          type="button"
          onClick={() => stepMatch(-1)}
          title="Previous match (Shift+Enter)"
          className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
        >
          <ChevronUp className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => stepMatch(1)}
          title="Next match (Enter)"
          className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
        >
          <ChevronDown className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleClose}
          title="Close (Esc)"
          className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {findReplaceMode && (
        <div className="mt-2 flex items-center gap-1.5">
          <input
            type="text"
            placeholder="Replace with..."
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                handleClose();
              }
            }}
            className="flex-1 rounded border px-2 py-1 text-[12.5px] outline-none"
            style={{
              backgroundColor: "var(--np-canvas)",
              borderColor: "var(--np-border)",
            }}
          />
          <button
            type="button"
            onClick={replaceOne}
            className="rounded border px-2 py-1 text-[11.5px] hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            Replace
          </button>
          <button
            type="button"
            onClick={replaceAll}
            className="rounded border px-2 py-1 text-[11.5px] hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            All
          </button>
        </div>
      )}

      <div
        className="mt-1.5 flex items-center justify-between text-[11px]"
        style={{ color: "var(--np-muted)" }}
      >
        <button
          type="button"
          onClick={() => setFindOpen(true, !findReplaceMode)}
          className="hover:underline"
        >
          {findReplaceMode ? "Hide Replace" : "Show Replace"}
        </button>
        <span>{matchStatus}</span>
      </div>
    </div>
  );
};
