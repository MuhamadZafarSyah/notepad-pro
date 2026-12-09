import React, { useEffect, useMemo, useState } from "react";
import { Check, Clock, Copy, FileText, Lock, Moon, Sun, WrapText } from "lucide-react";
import {
  decodeSharePayload,
  extractPlainTextFromDoc,
  isSafeShareHref,
  type ShareDocNode,
  type ShareMark,
  type SharePayload,
} from "../lib/shareNote";
import {
  detectLanguageFromFormat,
  formatLanguageLabel,
  isCodeFormat,
  lowlight,
} from "../lib/codeLanguages";

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
}

function renderHastToReact(nodes: HastNode[], keyPrefix = "h"): React.ReactNode[] {
  return nodes.map((n, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (n.type === "text") {
      return <React.Fragment key={key}>{n.value ?? ""}</React.Fragment>;
    }
    if (n.type === "element") {
      const cls = n.properties?.className?.join(" ") || undefined;
      return (
        <span key={key} className={cls}>
          {renderHastToReact(n.children ?? [], key)}
        </span>
      );
    }
    return <React.Fragment key={key}>{renderHastToReact(n.children ?? [], key)}</React.Fragment>;
  });
}

function renderHighlightedCodeReact(code: string, language: string | null): React.ReactNode {
  try {
    const tree =
      language && lowlight.registered(language)
        ? lowlight.highlight(language, code)
        : lowlight.highlightAuto(code);
    return renderHastToReact((tree.children ?? []) as unknown as HastNode[]);
  } catch {
    return code;
  }
}

function ShareSecretSpan({ children }: { children: React.ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      className={`winpad-secret ${revealed ? "winpad-secret-revealed" : ""}`}
      data-secret="true"
      data-revealed={revealed ? "true" : "false"}
      title="Click to show / hide"
      onClick={() => setRevealed((v) => !v)}
    >
      {children}
    </span>
  );
}

function renderMarkedText(text: string, marks: ShareMark[] | undefined, key: string): React.ReactNode {
  let node: React.ReactNode = text;
  if (!marks || marks.length === 0) return <React.Fragment key={key}>{node}</React.Fragment>;

  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    const mkKey = `${key}-m${i}`;
    switch (m.type) {
      case "bold":
        node = <strong key={mkKey}>{node}</strong>;
        break;
      case "italic":
        node = <em key={mkKey}>{node}</em>;
        break;
      case "underline":
        node = <u key={mkKey}>{node}</u>;
        break;
      case "strike":
        node = <s key={mkKey}>{node}</s>;
        break;
      case "code":
        node = <code key={mkKey}>{node}</code>;
        break;
      case "secret":
        node = <ShareSecretSpan key={mkKey}>{node}</ShareSecretSpan>;
        break;
      case "link": {
        const href = isSafeShareHref(m.attrs?.href);
        if (href) {
          node = (
            <a key={mkKey} href={href} target="_blank" rel="noopener noreferrer">
              {node}
            </a>
          );
        }
        break;
      }
      case "textStyle": {
        const color = typeof m.attrs?.color === "string" ? m.attrs.color.trim() : "";
        if (color && /^#[0-9a-f]{3,8}$|^rgba?\([^)]+\)$/i.test(color)) {
          node = (
            <span key={mkKey} style={{ color }}>
              {node}
            </span>
          );
        }
        break;
      }
      case "highlight": {
        const bg = typeof m.attrs?.color === "string" ? m.attrs.color.trim() : "";
        node = (
          <mark
            key={mkKey}
            style={
              bg && /^#[0-9a-f]{3,8}$|^rgba?\([^)]+\)$/i.test(bg)
                ? { backgroundColor: bg }
                : undefined
            }
          >
            {node}
          </mark>
        );
        break;
      }
      default:
        break;
    }
  }

  return <React.Fragment key={key}>{node}</React.Fragment>;
}

function renderDocNode(node: ShareDocNode, key: string): React.ReactNode {
  if (node.type === "text") {
    return renderMarkedText(node.text ?? "", node.marks, key);
  }
  if (node.type === "hardBreak") {
    return <br key={key} />;
  }
  if (node.type === "horizontalRule") {
    return <hr key={key} className="my-4 border-t" style={{ borderColor: "var(--np-border)" }} />;
  }

  const children = (node.content ?? []).map((child, idx) =>
    renderDocNode(child, `${key}-${idx}`)
  );

  const align = typeof node.attrs?.textAlign === "string" ? node.attrs.textAlign : undefined;
  const textStyle =
    align === "center" || align === "right" || align === "left"
      ? ({ textAlign: align } as React.CSSProperties)
      : undefined;

  switch (node.type) {
    case "doc":
      return <>{children}</>;
    case "paragraph":
      return (
        <p key={key} style={textStyle}>
          {children.length > 0 ? children : <br />}
        </p>
      );
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1) || 1));
      const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return (
        <Tag key={key} style={textStyle}>
          {children}
        </Tag>
      );
    }
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return <ol key={key}>{children}</ol>;
    case "listItem":
      return <li key={key}>{children}</li>;
    case "taskList":
      return (
        <ul key={key} data-type="taskList">
          {children}
        </ul>
      );
    case "taskItem": {
      const checked = !!node.attrs?.checked;
      return (
        <li key={key} data-checked={checked ? "true" : "false"}>
          <label>
            <input type="checkbox" readOnly disabled checked={checked} />
          </label>
          <div>{children}</div>
        </li>
      );
    }
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "codeBlock": {
      const rawCode = (node.content ?? []).map((c) => c.text ?? "").join("");
      const lang = typeof node.attrs?.language === "string" ? node.attrs.language : null;
      return (
        <pre key={key}>
          <code>{renderHighlightedCodeReact(rawCode, lang)}</code>
        </pre>
      );
    }
    case "table":
      return (
        <div key={key} className="tableWrapper">
          <table>
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return <tr key={key}>{children}</tr>;
    case "tableHeader": {
      const colSpan = Number(node.attrs?.colspan ?? 1);
      const rowSpan = Number(node.attrs?.rowspan ?? 1);
      return (
        <th
          key={key}
          colSpan={colSpan > 1 ? colSpan : undefined}
          rowSpan={rowSpan > 1 ? rowSpan : undefined}
        >
          {children}
        </th>
      );
    }
    case "tableCell": {
      const colSpan = Number(node.attrs?.colspan ?? 1);
      const rowSpan = Number(node.attrs?.rowspan ?? 1);
      return (
        <td
          key={key}
          colSpan={colSpan > 1 ? colSpan : undefined}
          rowSpan={rowSpan > 1 ? rowSpan : undefined}
        >
          {children}
        </td>
      );
    }
    case "columnList":
      return (
        <div key={key} className="my-3 flex flex-wrap items-start gap-4">
          {children}
        </div>
      );
    case "column": {
      const colFlex = Number(node.attrs?.colFlex ?? 1) || 1;
      return (
        <div key={key} style={{ flex: `${colFlex} 1 220px`, minWidth: 0 }}>
          {children}
        </div>
      );
    }
    case "mediaRow":
      return (
        <div key={key} className="my-3 flex flex-wrap items-center gap-3">
          {children}
        </div>
      );
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

function formatRemainingTime(expMs: number): string {
  const diff = expMs - Date.now();
  if (diff <= 0) return "Expired";
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `Expires in ${Math.max(1, mins)}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `Expires in ${hours}h`;
  const days = Math.floor(hours / 24);
  return `Expires in ${days}d`;
}

export const ShareViewerApp: React.FC = () => {
  const [dark, setDark] = useState<boolean>(() =>
    window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false
  );
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "empty" }
    | { status: "error"; message: string }
    | { status: "expired"; title: string; expiredAt: number }
    | { status: "ready"; payload: SharePayload }
  >({ status: "loading" });

  const [wordWrap, setWordWrap] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    const load = async () => {
      const hash = window.location.hash;
      if (!hash || hash === "#") {
        setState({ status: "empty" });
        return;
      }
      try {
        const payload = await decodeSharePayload(hash);
        if (payload.exp && Date.now() > payload.exp) {
          setState({
            status: "expired",
            title: payload.title || "Untitled",
            expiredAt: payload.exp,
          });
          return;
        }
        document.title = `${payload.title || "Untitled"} - Notepad Pro (Read-Only)`;
        setState({ status: "ready", payload });
      } catch {
        setState({
          status: "error",
          message: "This shared link is invalid or corrupted.",
        });
      }
    };

    void load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);

  const plainText = useMemo(() => {
    if (state.status !== "ready") return "";
    return extractPlainTextFromDoc(state.payload.doc);
  }, [state]);

  const handleCopy = async () => {
    if (!plainText) return;
    await navigator.clipboard.writeText(plainText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="flex min-h-screen w-full flex-col overflow-auto"
      style={{
        backgroundColor: "var(--np-chrome)",
        color: "var(--np-text)",
        userSelect: "text",
      }}
    >
      {/* Top Read-Only Bar */}
      <header
        className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 select-none sm:px-6"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
            style={{
              borderColor: "color-mix(in srgb, var(--np-accent) 45%, transparent)",
              color: "var(--np-accent)",
            }}
          >
            <Lock className="h-3 w-3" />
            Notepad Pro · Read-Only
          </span>

          {state.status === "ready" && (
            <>
              <span className="truncate text-[13.5px] font-semibold">
                {state.payload.title || "Untitled"}
              </span>
              <span
                className="hidden rounded-full border px-2 py-0.5 text-[11px] sm:inline"
                style={{
                  borderColor: "var(--np-border)",
                  color: "var(--np-muted)",
                }}
              >
                {isCodeFormat(state.payload.format)
                  ? formatLanguageLabel(detectLanguageFromFormat(state.payload.format))
                  : state.payload.format.toUpperCase()}
              </span>
              {state.payload.exp && (
                <span
                  className="hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] md:inline-flex"
                  style={{
                    borderColor: "var(--np-border)",
                    color: "var(--np-muted)",
                  }}
                >
                  <Clock className="h-3 w-3" />
                  {formatRemainingTime(state.payload.exp)}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {state.status === "ready" && (
            <>
              <button
                type="button"
                onClick={() => setWordWrap((w) => !w)}
                title="Toggle word wrap"
                className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12px] transition-colors hover:bg-black/5 dark:hover:bg-white/10 ${
                  wordWrap ? "font-medium" : "opacity-75"
                }`}
                style={{ borderColor: "var(--np-border)" }}
              >
                <WrapText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{wordWrap ? "Wrap" : "No Wrap"}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopy()}
                className="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: "var(--np-border)" }}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            title="Toggle Light / Dark theme"
            className="flex h-7 w-7 items-center justify-center rounded-md border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: "var(--np-border)" }}
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[920px] flex-1 p-3 sm:p-6">
        {state.status === "loading" && (
          <div className="py-16 text-center text-[13px]" style={{ color: "var(--np-muted)" }}>
            Loading shared note...
          </div>
        )}

        {state.status === "empty" && (
          <div
            className="mx-auto mt-10 max-w-lg rounded-xl border p-6 text-center shadow-sm"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            <FileText className="mx-auto mb-3 h-8 w-8 opacity-60" />
            <h1 className="text-[16px] font-semibold">Notepad Pro Read-Only Viewer</h1>
            <p className="mt-2 text-[13px]" style={{ color: "var(--np-muted)" }}>
              Open a share link generated from Notepad Pro to view notes, tables, checklists, or
              syntax-highlighted code safely in read-only mode.
            </p>
          </div>
        )}

        {state.status === "expired" && (
          <div
            className="mx-auto mt-10 max-w-lg rounded-xl border p-6 text-center shadow-sm"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            <Clock className="mx-auto mb-3 h-8 w-8 text-amber-500" />
            <h1 className="text-[16px] font-semibold">Share Link Expired</h1>
            <p className="mt-2 text-[13px]" style={{ color: "var(--np-muted)" }}>
              The shared link for <strong style={{ color: "var(--np-text)" }}>{state.title}</strong>{" "}
              expired on {new Date(state.expiredAt).toLocaleString()}.
            </p>
          </div>
        )}

        {state.status === "error" && (
          <div
            className="mx-auto mt-10 max-w-lg rounded-xl border p-6 text-center shadow-sm"
            style={{
              backgroundColor: "var(--np-surface)",
              borderColor: "var(--np-border)",
            }}
          >
            <h1 className="text-[16px] font-semibold">Unable to Open Link</h1>
            <p className="mt-2 text-[13px]" style={{ color: "var(--np-muted)" }}>
              {state.message}
            </p>
          </div>
        )}

        {state.status === "ready" && (
          <article
            className={`rounded-xl border px-5 py-5 shadow-sm sm:px-8 sm:py-6 ${
              isCodeFormat(state.payload.format) ? "winpad-code-file" : ""
            }`}
            style={{
              backgroundColor: "var(--np-canvas)",
              borderColor: "var(--np-border)",
            }}
          >
            <div
              className={`winpad-editor ${
                wordWrap ? "whitespace-pre-wrap" : "whitespace-pre overflow-x-auto"
              }`}
              style={{
                fontFamily: isCodeFormat(state.payload.format)
                  ? '"Consolas", "Cascadia Mono", monospace'
                  : undefined,
                fontSize: isCodeFormat(state.payload.format) ? "13.5px" : "14.5px",
              }}
            >
              {renderDocNode(state.payload.doc, "root")}
            </div>
          </article>
        )}
      </main>
    </div>
  );
};
