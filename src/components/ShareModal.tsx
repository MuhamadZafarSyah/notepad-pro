import React, { useEffect, useState } from "react";
import { save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import { AlertTriangle, Check, Copy, Download, Eye, X } from "lucide-react";
import { useAppStore } from "../stores/useAppStore";
import { api } from "../lib/tauriApi";
import { buildStandaloneShareHtml } from "../lib/exportShareHtml";
import {
  buildShareLink,
  encodeSharePayload,
  expiryOptionToMs,
  getShareLinkHealth,
  stripLocalMediaForUrl,
  type ShareDocNode,
  type ShareExpiryOption,
} from "../lib/shareNote";

const EXPIRY_OPTIONS: Array<{ id: ShareExpiryOption; label: string }> = [
  { id: "never", label: "No expiry" },
  { id: "1h", label: "1 hour" },
  { id: "24h", label: "24 hours" },
  { id: "7d", label: "7 days" },
];

export const ShareModal: React.FC = () => {
  const {
    shareOpen,
    setShareOpen,
    notes,
    activeTabId,
    openSharedLink,
    showToast,
  } = useAppStore();
  const activeNote = notes.find((n) => n.id === activeTabId);

  const [expiry, setExpiry] = useState<ShareExpiryOption>("never");
  const [shareLink, setShareLink] = useState("");
  const [generating, setGenerating] = useState(false);
  const [strippedMedia, setStrippedMedia] = useState(0);
  const [encodingError, setEncodingError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!shareOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShareOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shareOpen, setShareOpen]);

  useEffect(() => {
    if (!shareOpen || !activeNote) return;
    let cancelled = false;

    const generate = async () => {
      setGenerating(true);
      setEncodingError(null);
      try {
        const parsedDoc = JSON.parse(
          activeNote.contentJson || '{"type":"doc","content":[]}'
        ) as ShareDocNode;
        const { node: cleanDoc, strippedCount } = stripLocalMediaForUrl(parsedDoc);
        const ttlMs = expiryOptionToMs(expiry);
        const now = Date.now();
        const encoded = await encodeSharePayload({
          v: 1,
          title: activeNote.title || "Untitled",
          format: activeNote.format || "npro",
          createdAt: now,
          exp: ttlMs ? now + ttlMs : null,
          doc: cleanDoc,
        });
        if (cancelled) return;
        setStrippedMedia(strippedCount);
        setShareLink(buildShareLink(encoded));
      } catch (err) {
        if (cancelled) return;
        setEncodingError(
          err instanceof Error ? err.message : "Could not generate a link for this note."
        );
        setShareLink("");
      } finally {
        if (!cancelled) setGenerating(false);
      }
    };

    void generate();
    return () => {
      cancelled = true;
    };
  }, [shareOpen, activeNote, expiry]);

  if (!shareOpen || !activeNote) return null;

  const health = getShareLinkHealth(shareLink.length);
  const noteTitle = activeNote.title || "Untitled";

  const handleCopyLink = async () => {
    if (!shareLink) return;
    await navigator.clipboard.writeText(shareLink);
    setCopied(true);
    showToast("Link copied. Paste it in Notepad Pro to open read-only.");
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handlePreviewTab = async () => {
    if (!shareLink) return;
    setShareOpen(false);
    await openSharedLink(shareLink);
  };

  const handleExportHtml = async () => {
    setExporting(true);
    try {
      const baseName =
        (noteTitle.replace(/\.[^.]+$/, "") || "Untitled").replace(
          /[\\/:*?"<>|]/g,
          "_"
        );
      const chosen = await saveFileDialog({
        defaultPath: `${baseName}.html`,
        filters: [{ name: "Read-Only HTML (*.html)", extensions: ["html"] }],
      });
      if (!chosen) return;

      const { html, embeddedImages, failedImages } =
        await buildStandaloneShareHtml(activeNote);
      await api.writeExternalFile(chosen, "html", html);

      if (failedImages > 0) {
        showToast(
          `Exported HTML (${embeddedImages} embedded, ${failedImages} missing)`
        );
      } else if (embeddedImages > 0) {
        showToast(`Exported HTML with ${embeddedImages} embedded image(s).`);
      } else {
        showToast("Exported read-only HTML.");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to export HTML");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      onClick={() => setShareOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="winpad-share-title"
        className="winpad-animate-modal max-h-[88vh] w-full max-w-[460px] overflow-y-auto rounded-xl border p-5 shadow-2xl select-none"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="winpad-share-title" className="text-[15.5px] font-semibold">
              Share read-only note
            </h2>
            <p className="mt-0.5 truncate text-[12px]" style={{ color: "var(--np-muted)" }}>
              {noteTitle}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={() => setShareOpen(false)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-black/8 active:scale-95 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Primary Section: WinPad Link */}
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="winpad-share-link-input"
              className="text-[12.5px] font-medium"
            >
              Link
            </label>

            <div
              role="group"
              aria-label="Link expiration"
              className="inline-flex rounded-lg bg-black/6 p-0.5 dark:bg-white/6"
            >
              {EXPIRY_OPTIONS.map((opt) => {
                const active = expiry === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setExpiry(opt.id)}
                    className={`rounded-md px-2.5 py-1 text-[11.5px] transition-colors ${
                      active
                        ? "font-medium shadow-xs"
                        : "opacity-75 hover:opacity-100"
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: "var(--np-canvas)",
                            color: "var(--np-text)",
                          }
                        : undefined
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="winpad-share-link-input"
              type="text"
              readOnly
              aria-busy={generating}
              value={
                encodingError
                  ? ""
                  : generating && !shareLink
                  ? "Generating link..."
                  : shareLink
              }
              placeholder={encodingError ? "Link unavailable" : undefined}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-md border px-2.5 py-2 font-mono text-[12px] select-all"
              style={{
                backgroundColor: "var(--np-canvas)",
                borderColor: "var(--np-border)",
                color: "var(--np-text)",
              }}
            />

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={!shareLink || generating}
                onClick={() => void handleCopyLink()}
                className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3.5 text-[12.5px] font-semibold transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-45 sm:flex-initial"
                style={{
                  backgroundColor: "var(--np-accent)",
                  color: "var(--np-accent-fg)",
                }}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "Copied" : "Copy link"}</span>
              </button>

              <button
                type="button"
                disabled={!shareLink || generating}
                onClick={() => void handlePreviewTab()}
                aria-label="Preview shared note in a new tab"
                title="Preview in Notepad Pro"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors hover:bg-black/6 active:scale-95 disabled:opacity-45 dark:hover:bg-white/10"
                style={{ borderColor: "var(--np-border)" }}
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {encodingError ? (
            <p
              role="alert"
              className="mt-2 text-[11.5px] text-red-700 dark:text-red-400"
            >
              {encodingError}
            </p>
          ) : strippedMedia > 0 ? (
            <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] text-[#92400e] dark:text-[#fcd34d]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {strippedMedia} local media item(s) omitted from the link. Use Export HTML
                below to include images.
              </span>
            </p>
          ) : health.level === "too_long" && shareLink ? (
            <p className="mt-2 text-[11.5px] text-[#92400e] dark:text-[#fcd34d]">
              {health.message}
            </p>
          ) : (
            <p className="mt-2 text-[11.5px]" style={{ color: "var(--np-muted)" }}>
              Anyone with Notepad Pro can paste this link (Ctrl+V) to read without editing.
            </p>
          )}
        </div>

        {/* Hairline Divider */}
        <div className="my-4 border-t" style={{ borderColor: "var(--np-border)" }} />

        {/* Secondary Export Row */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[12.5px] font-medium">Export as HTML</div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: "var(--np-muted)" }}>
              Includes embedded images for offline or browser viewing.
            </div>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportHtml()}
            className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border px-3 text-[12px] font-medium transition-colors hover:bg-black/6 active:scale-[0.98] disabled:opacity-45 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{exporting ? "Exporting..." : "Export HTML..."}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
