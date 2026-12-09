import React, { useEffect, useRef } from "react";
import { useAppStore } from "../../stores/useAppStore";

interface MarkdownPreviewViewProps {
  html: string;
}

let mermaidSeq = 0;

export const MarkdownPreviewView: React.FC<MarkdownPreviewViewProps> = ({ html }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const theme = useAppStore((s) => s.theme);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const blocks = Array.from(
      root.querySelectorAll<HTMLElement>(".winpad-mermaid[data-mermaid]")
    );
    if (blocks.length === 0) return;

    let cancelled = false;

    const renderMermaid = async () => {
      const { default: mermaid } = await import("mermaid");
      if (cancelled) return;

      const isDark =
        theme === "dark" ||
        (theme === "system" &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);

      mermaid.initialize({
        startOnLoad: false,
        theme: isDark ? "dark" : "default",
        securityLevel: "strict",
      });

      for (const el of blocks) {
        if (cancelled) return;
        const code = el.getAttribute("data-mermaid") ?? "";
        if (!code.trim()) continue;
        mermaidSeq += 1;
        const id = `winpad-mermaid-${mermaidSeq}`;
        try {
          const { svg } = await mermaid.render(id, code);
          if (!cancelled) {
            el.innerHTML = svg;
          }
        } catch (err) {
          // Keep fallback code block visible and show subtle parse error note
          const msg = err instanceof Error ? err.message : "Invalid Mermaid syntax";
          if (!cancelled) {
            const errBanner = document.createElement("div");
            errBanner.className = "mb-2 text-[11px] text-amber-500 font-mono";
            errBanner.textContent = `Mermaid: ${msg}`;
            el.prepend(errBanner);
          }
        }
      }
    };

    void renderMermaid();
    return () => {
      cancelled = true;
    };
  }, [html, theme]);

  return (
    <div
      ref={containerRef}
      onClick={(e) => {
        const secretEl = (e.target as HTMLElement | null)?.closest?.(
          '[data-secret="true"]'
        ) as HTMLElement | null;
        if (secretEl) {
          const revealed = secretEl.classList.toggle("winpad-secret-revealed");
          secretEl.setAttribute("data-revealed", revealed ? "true" : "false");
        }
      }}
      className="winpad-editor winpad-markdown-preview"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
