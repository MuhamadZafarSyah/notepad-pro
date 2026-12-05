import React, { useEffect, useState } from "react";
import { ClipboardPaste, X } from "lucide-react";
import { useAppStore } from "../stores/useAppStore";

export const OpenSharedLinkModal: React.FC = () => {
  const { openLinkModalOpen, setOpenLinkModalOpen, openSharedLink, showToast } =
    useAppStore();
  const [linkInput, setLinkInput] = useState("");
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (!openLinkModalOpen) {
      setLinkInput("");
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenLinkModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openLinkModalOpen, setOpenLinkModalOpen]);

  if (!openLinkModalOpen) return null;

  const handleOpen = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = linkInput.trim();
    if (!trimmed) return;
    setOpening(true);
    try {
      const ok = await openSharedLink(trimmed);
      if (ok) {
        setOpenLinkModalOpen(false);
        setLinkInput("");
      }
    } finally {
      setOpening(false);
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        showToast("Clipboard is empty.");
        return;
      }
      setLinkInput(text.trim());
    } catch {
      showToast("Could not read clipboard. Press Ctrl+V in the box.");
    }
  };

  return (
    <div
      className="winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      onClick={() => setOpenLinkModalOpen(false)}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="winpad-open-link-title"
        onSubmit={(e) => void handleOpen(e)}
        onClick={(e) => e.stopPropagation()}
        className="winpad-animate-modal w-full max-w-[440px] rounded-xl border p-5 shadow-2xl select-none"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="winpad-open-link-title" className="text-[15px] font-semibold">
            Open shared note
          </h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setOpenLinkModalOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-black/6 active:scale-95 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <label
          htmlFor="winpad-open-link-input"
          className="mt-3 block text-[12px]"
          style={{ color: "var(--np-muted)" }}
        >
          Paste a Notepad Pro share link to open it read-only.
        </label>

        <div className="mt-2 flex items-center gap-1.5">
          <input
            id="winpad-open-link-input"
            autoFocus
            type="text"
            value={linkInput}
            onChange={(e) => setLinkInput(e.target.value)}
            placeholder="npro://share/..."
            className="min-w-0 flex-1 rounded-md border px-2.5 py-2 font-mono text-[12px]"
            style={{
              backgroundColor: "var(--np-canvas)",
              borderColor: "var(--np-border)",
              color: "var(--np-text)",
            }}
          />
          <button
            type="button"
            onClick={() => void handlePasteFromClipboard()}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[12px] transition-colors hover:bg-black/6 active:scale-95 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Paste</span>
          </button>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 text-[12.5px]">
          <button
            type="button"
            onClick={() => setOpenLinkModalOpen(false)}
            className="h-9 rounded-md border px-3.5 transition-colors hover:bg-black/6 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!linkInput.trim() || opening}
            className="h-9 rounded-md px-4 font-semibold transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-45"
            style={{
              backgroundColor: "var(--np-accent)",
              color: "var(--np-accent-fg)",
            }}
          >
            {opening ? "Opening..." : "Open note"}
          </button>
        </div>
      </form>
    </div>
  );
};
