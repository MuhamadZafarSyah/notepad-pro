import React, { useEffect, useState } from "react";
import { ClipboardPaste, Link2, X } from "lucide-react";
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
      className="winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px]"
      onClick={() => setOpenLinkModalOpen(false)}
    >
      <form
        onSubmit={(e) => void handleOpen(e)}
        onClick={(e) => e.stopPropagation()}
        className="winpad-animate-modal w-[480px] max-w-[calc(100vw-24px)] rounded-xl border p-5 shadow-2xl select-none"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4" style={{ color: "var(--np-accent)" }} />
            <h2 className="text-[15px] font-semibold">Open Shared Note Link</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpenLinkModalOpen(false)}
            className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[12px]" style={{ color: "var(--np-muted)" }}>
          Paste a <code>winpad://share/...</code> link below (or paste directly into any WinPad
          tab with <code>Ctrl+V</code>) to open it in Read-Only mode.
        </p>

        <div className="mt-3 flex items-center gap-1.5">
          <input
            autoFocus
            type="text"
            value={linkInput}
            onChange={(e) => setLinkInput(e.target.value)}
            placeholder="winpad://share/..."
            className="flex-1 rounded-md border px-2.5 py-1.5 font-mono text-[12px] outline-none"
            style={{
              backgroundColor: "var(--np-canvas)",
              borderColor: "var(--np-border)",
              color: "var(--np-text)",
            }}
          />
          <button
            type="button"
            onClick={() => void handlePasteFromClipboard()}
            title="Paste from clipboard"
            className="flex h-[32px] items-center gap-1 rounded-md border px-2.5 text-[12px] hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span>Paste</span>
          </button>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 text-[12.5px]">
          <button
            type="button"
            onClick={() => setOpenLinkModalOpen(false)}
            className="rounded-md border px-3.5 py-1.5 hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!linkInput.trim() || opening}
            className="rounded-md px-4 py-1.5 font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: "var(--np-accent)" }}
          >
            {opening ? "Opening..." : "Open Read-Only"}
          </button>
        </div>
      </form>
    </div>
  );
};
