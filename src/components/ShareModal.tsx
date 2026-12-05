import React, { useEffect, useState } from "react";
import { save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  Link2,
  Lock,
  X,
} from "lucide-react";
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
          format: activeNote.format || "wpnote",
          createdAt: now,
          exp: ttlMs ? now + ttlMs : null,
          doc: cleanDoc,
        });
        if (cancelled) return;
        setStrippedMedia(strippedCount);
        setShareLink(buildShareLink(encoded));
      } catch (err) {
        if (cancelled) return;
        setEncodingError(err instanceof Error ? err.message : "Failed to generate link");
        setShareLink("");
      }
    };

    void generate();
    return () => {
      cancelled = true;
    };
  }, [shareOpen, activeNote, expiry]);

  if (!shareOpen || !activeNote) return null;

  const health = getShareLinkHealth(shareLink.length);

  const handleCopyLink = async () => {
    if (!shareLink) return;
    await navigator.clipboard.writeText(shareLink);
    setCopied(true);
    showToast("WinPad share link copied! Paste it into WinPad to open read-only.");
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
        (activeNote.title.replace(/\.[^.]+$/, "") || "Untitled").replace(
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
          `Exported HTML (${embeddedImages} images embedded, ${failedImages} missing)`
        );
      } else if (embeddedImages > 0) {
        showToast(`Exported read-only HTML with ${embeddedImages} embedded image(s).`);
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
      className="winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px]"
      onClick={() => setShareOpen(false)}
    >
      <div
        className="winpad-animate-modal max-h-[88vh] w-[520px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border p-5 shadow-2xl select-none"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4" style={{ color: "var(--np-accent)" }} />
            <h2 className="text-[15.5px] font-semibold">Share Note (Read-Only)</h2>
          </div>
          <button
            type="button"
            onClick={() => setShareOpen(false)}
            className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-[12.5px]">
          {/* Section 1: WinPad-to-WinPad Link */}
          <div
            className="rounded-lg border p-3.5"
            style={{ backgroundColor: "var(--np-canvas)", borderColor: "var(--np-border)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium">
                <Link2 className="h-3.5 w-3.5" style={{ color: "var(--np-accent)" }} />
                <span>WinPad Share Link</span>
              </div>
              <span className="text-[11px]" style={{ color: "var(--np-muted)" }}>
                100% Offline · Zero server
              </span>
            </div>

            <p className="mt-1 text-[11.5px]" style={{ color: "var(--np-muted)" }}>
              Send this <code>winpad://share/...</code> link to another user. When they paste it
              into WinPad (<code>Ctrl+V</code> or <em>File → Open Shared Link</em>), it opens
              directly in a Read-Only tab.
            </p>

            {/* Expiration Pills */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11.5px]" style={{ color: "var(--np-muted)" }}>
                Link expiry:
              </span>
              {EXPIRY_OPTIONS.map((opt) => {
                const active = expiry === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setExpiry(opt.id)}
                    className={`rounded-md border px-2.5 py-1 text-[11.5px] transition-colors ${
                      active
                        ? "border-transparent font-medium text-white"
                        : "hover:bg-black/5 dark:hover:bg-white/10"
                    }`}
                    style={
                      active
                        ? { backgroundColor: "var(--np-accent)" }
                        : { borderColor: "var(--np-border)" }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Link Preview + Copy */}
            <div className="mt-3 flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={
                  encodingError
                    ? `Error: ${encodingError}`
                    : shareLink || "Generating link..."
                }
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 rounded-md border px-2.5 py-1.5 font-mono text-[11.5px] outline-none select-all"
                style={{
                  backgroundColor: "var(--np-surface)",
                  borderColor: "var(--np-border)",
                  color: "var(--np-text)",
                }}
              />
              <button
                type="button"
                disabled={!shareLink}
                onClick={() => void handleCopyLink()}
                className="flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: "var(--np-accent)" }}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy Link"}</span>
              </button>
              <button
                type="button"
                disabled={!shareLink}
                onClick={() => void handlePreviewTab()}
                title="Preview as Read-Only tab in WinPad"
                className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-md border hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/10"
                style={{ borderColor: "var(--np-border)" }}
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
            </div>

            {shareLink && (
              <div
                className={`mt-2 text-[11px] ${
                  health.level === "too_long"
                    ? "text-amber-600 dark:text-amber-400"
                    : ""
                }`}
                style={health.level === "too_long" ? undefined : { color: "var(--np-muted)" }}
              >
                {health.message}
              </div>
            )}

            {strippedMedia > 0 && (
              <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11.5px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {strippedMedia} local media item(s) omitted from the link. Use{" "}
                  <strong>Export Read-Only HTML</strong> below to include images.
                </span>
              </div>
            )}
          </div>

          {/* Section 2: Standalone Offline Read-Only HTML */}
          <div
            className="flex items-center justify-between gap-3 rounded-lg border p-3.5"
            style={{ backgroundColor: "var(--np-canvas)", borderColor: "var(--np-border)" }}
          >
            <div>
              <div className="font-medium">Export Read-Only HTML (with Images)</div>
              <div className="mt-0.5 text-[11.5px]" style={{ color: "var(--np-muted)" }}>
                Saves a standalone <code>.html</code> file with embedded images &amp; syntax
                colors.
              </div>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportHtml()}
              className="flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 font-medium transition-colors hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/10"
              style={{ borderColor: "var(--np-border)" }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? "Exporting..." : "Export HTML..."}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
