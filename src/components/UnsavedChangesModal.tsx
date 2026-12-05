import React from "react";
import { useAppStore } from "../stores/useAppStore";

export const UnsavedChangesModal: React.FC = () => {
  const { pendingCloseNoteId, notes, resolveCloseTab } = useAppStore();

  if (!pendingCloseNoteId) return null;

  const note = notes.find((n) => n.id === pendingCloseNoteId);
  const title = note?.title || "Untitled";

  return (
    <div
      className="winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px]"
      onClick={() => void resolveCloseTab("cancel")}
    >
      <div
        className="winpad-animate-modal w-[410px] rounded-xl border p-5 shadow-2xl select-none"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-[16px] font-semibold">Notepad Pro</h3>
        <p className="mt-2 text-[13px]" style={{ color: "var(--np-muted)" }}>
          Do you want to save changes to{" "}
          <span className="font-medium" style={{ color: "var(--np-text)" }}>
            {title}
          </span>
          ?
        </p>

        <div className="mt-5 flex items-center justify-end gap-2 text-[12.5px]">
          <button
            type="button"
            onClick={() => void resolveCloseTab("save")}
            className="rounded-md px-4 py-1.5 font-medium text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--np-accent)" }}
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => void resolveCloseTab("discard")}
            className="rounded-md border px-3.5 py-1.5 hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            Don&apos;t save
          </button>
          <button
            type="button"
            onClick={() => void resolveCloseTab("cancel")}
            className="rounded-md border px-3.5 py-1.5 hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
