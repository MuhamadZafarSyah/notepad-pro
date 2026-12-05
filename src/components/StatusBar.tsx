import React from "react";
import { useAppStore } from "../stores/useAppStore";

export const StatusBar: React.FC = () => {
  const { statusBarVisible, editorStats, zoomLevel, wordWrap, notes, activeTabId } =
    useAppStore();

  if (!statusBarVisible) return null;

  const activeNote = notes.find((n) => n.id === activeTabId);
  const baseFormat = activeNote?.filePath
    ? activeNote.format.toUpperCase()
    : activeNote?.readOnly
    ? activeNote.format.toUpperCase()
    : "DRAFT";
  const formatLabel = activeNote?.readOnly ? `READ-ONLY · ${baseFormat}` : baseFormat;

  return (
    <div
      className="no-print flex h-[25px] shrink-0 items-center justify-between gap-2 overflow-hidden border-t px-3 text-[11.5px] whitespace-nowrap select-none"
      style={{
        backgroundColor: "var(--np-chrome)",
        borderColor: "var(--np-border)",
        color: "var(--np-muted)",
      }}
    >
      <div className="flex items-center gap-2.5 sm:gap-4">
        <span>
          Ln {editorStats.line}, Col {editorStats.col}
        </span>
        <span className="hidden opacity-40 sm:inline">|</span>
        <span className="hidden sm:inline">{editorStats.charCount} characters</span>
        {editorStats.mediaCount > 0 && (
          <>
            <span className="opacity-40">|</span>
            <span>{editorStats.mediaCount} media</span>
          </>
        )}
      </div>

      <div className="flex items-center gap-2.5 sm:gap-4">
        <span>{zoomLevel}%</span>
        <span className="hidden opacity-40 sm:inline">|</span>
        <span className="hidden sm:inline">{wordWrap ? "Word Wrap" : "No Wrap"}</span>
        <span className="hidden opacity-40 md:inline">|</span>
        <span className="hidden md:inline">UTF-8 ({formatLabel})</span>
      </div>
    </div>
  );
};
