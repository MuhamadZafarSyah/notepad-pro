import React, { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { findSecretRangeAtPos, secretRevealKey } from "./secretMarkExtension";
import { api } from "../../lib/tauriApi";

interface SecretFloatingPillProps {
  editor: Editor | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onToast: (msg: string) => void;
}

interface HoveredSecret {
  el: HTMLElement;
  rect: DOMRect;
  revealed: boolean;
}

function isSecretElementRevealed(el: HTMLElement): boolean {
  return (
    el.classList.contains("winpad-secret-revealed") ||
    Boolean(el.querySelector(".winpad-secret-revealed")) ||
    Boolean(el.closest(".winpad-secret-revealed"))
  );
}

export const SecretFloatingPill: React.FC<SecretFloatingPillProps> = ({
  editor,
  containerRef,
  onToast,
}) => {
  const [hovered, setHovered] = useState<HoveredSecret | null>(null);
  const [copied, setCopied] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const pillHoverRef = useRef(false);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const scheduleHide = () => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      if (!pillHoverRef.current) {
        setHovered(null);
        setCopied(false);
      }
    }, 220);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const syncFromEl = (el: HTMLElement) => {
      if (!document.contains(el)) {
        setHovered(null);
        return;
      }
      setHovered({
        el,
        rect: el.getBoundingClientRect(),
        revealed: isSecretElementRevealed(el),
      });
    };

    const onMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const secretEl = target?.closest?.('[data-secret="true"]') as HTMLElement | null;
      if (secretEl && container.contains(secretEl)) {
        clearHideTimer();
        syncFromEl(secretEl);
      }
    };

    const onMouseOut = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const secretEl = target?.closest?.('[data-secret="true"]') as HTMLElement | null;
      if (!secretEl) return;
      const related = e.relatedTarget as HTMLElement | null;
      if (related && secretEl.contains(related)) return;
      scheduleHide();
    };

    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const secretEl = target?.closest?.('[data-secret="true"]') as HTMLElement | null;
      if (secretEl && container.contains(secretEl)) {
        requestAnimationFrame(() => syncFromEl(secretEl));
      }
    };

    const onScroll = () => {
      setHovered((prev) => {
        if (!prev || !document.contains(prev.el)) return null;
        return {
          ...prev,
          rect: prev.el.getBoundingClientRect(),
          revealed: isSecretElementRevealed(prev.el),
        };
      });
    };

    container.addEventListener("mouseover", onMouseOver);
    container.addEventListener("mouseout", onMouseOut);
    container.addEventListener("click", onClick);
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearHideTimer();
      container.removeEventListener("mouseover", onMouseOver);
      container.removeEventListener("mouseout", onMouseOut);
      container.removeEventListener("click", onClick);
      container.removeEventListener("scroll", onScroll);
    };
  }, [containerRef]);

  if (!hovered || !editor) return null;

  const top = Math.max(8, hovered.rect.top - 32);
  const left = Math.max(8, Math.min(window.innerWidth - 150, hovered.rect.left));

  const handleToggleReveal = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { el } = hovered;
    if (!document.contains(el)) {
      setHovered(null);
      return;
    }
    let domPos: number;
    try {
      domPos = editor.view.posAtDOM(el, 0);
    } catch {
      const r = el.getBoundingClientRect();
      const coords = editor.view.posAtCoords({
        left: r.left + Math.min(6, r.width / 2),
        top: r.top + r.height / 2,
      });
      if (!coords) return;
      domPos = coords.pos;
    }

    const range =
      findSecretRangeAtPos(editor.state.doc, domPos, "secret") ??
      findSecretRangeAtPos(editor.state.doc, domPos + 1, "secret") ??
      findSecretRangeAtPos(editor.state.doc, domPos - 1, "secret");

    if (!range) return;
    editor.view.dispatch(
      editor.state.tr.setMeta(secretRevealKey, { toggleRange: range })
    );
    requestAnimationFrame(() => {
      if (document.contains(el)) {
        setHovered({
          el,
          rect: el.getBoundingClientRect(),
          revealed: isSecretElementRevealed(el),
        });
      }
    });
  };

  const handleCopySecret = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const text = hovered.el.textContent ?? "";
    if (!text) return;
    try {
      await api.writeClipboardText(text);
    } catch {
      await navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopied(true);
    onToast("Password copied to clipboard.");
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div
      onMouseEnter={() => {
        pillHoverRef.current = true;
        clearHideTimer();
      }}
      onMouseLeave={() => {
        pillHoverRef.current = false;
        scheduleHide();
      }}
      onMouseDown={(e) => e.preventDefault()}
      className="no-print winpad-animate-pop fixed z-50 flex items-center gap-0.5 rounded-lg border px-1 py-0.5 text-[11px] shadow-lg select-none"
      style={{
        top,
        left,
        backgroundColor: "var(--np-surface)",
        borderColor: "var(--np-border)",
        color: "var(--np-text)",
      }}
    >
      <button
        type="button"
        onClick={handleToggleReveal}
        className="flex h-6 items-center gap-1 rounded px-1.5 font-medium transition-colors hover:bg-black/8 dark:hover:bg-white/12"
        title={hovered.revealed ? "Hide password" : "Show password"}
      >
        {hovered.revealed ? (
          <>
            <EyeOff className="h-3 w-3 opacity-80" />
            <span>Hide</span>
          </>
        ) : (
          <>
            <Eye className="h-3 w-3" style={{ color: "var(--np-accent)" }} />
            <span>Show</span>
          </>
        )}
      </button>

      <span className="h-3.5 w-px bg-current opacity-15" />

      <button
        type="button"
        onClick={(e) => void handleCopySecret(e)}
        className="flex h-6 items-center gap-1 rounded px-1.5 font-medium transition-colors hover:bg-black/8 dark:hover:bg-white/12"
        title="Copy password"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-emerald-500" />
            <span className="text-emerald-500">Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3 opacity-80" />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
};
