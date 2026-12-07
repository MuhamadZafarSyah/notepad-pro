import { detectLanguageFromFormat, formatLanguageLabel, isCodeFormat, lowlight } from "./codeLanguages";
import {
  extractPlainTextFromDoc,
  isSafeShareHref,
  type ShareDocNode,
  type ShareMark,
} from "./shareNote";
import { api } from "./tauriApi";
import type { Note } from "../types/note";

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hastNodesToHtml(nodes: HastNode[]): string {
  return nodes
    .map((n) => {
      if (n.type === "text") return escapeHtml(n.value ?? "");
      if (n.type === "element") {
        const classes = n.properties?.className?.length
          ? ` class="${escapeHtml(n.properties.className.join(" "))}"`
          : "";
        const inner = hastNodesToHtml(n.children ?? []);
        return `<span${classes}>${inner}</span>`;
      }
      return hastNodesToHtml(n.children ?? []);
    })
    .join("");
}

function renderHighlightedCodeHtml(code: string, language: string | null): string {
  try {
    const tree =
      language && lowlight.registered(language)
        ? lowlight.highlight(language, code)
        : lowlight.highlightAuto(code);
    return hastNodesToHtml((tree.children ?? []) as unknown as HastNode[]);
  } catch {
    return escapeHtml(code);
  }
}

function wrapTextWithMarks(escapedText: string, marks?: ShareMark[]): string {
  if (!marks || marks.length === 0) return escapedText;
  let out = escapedText;
  for (const m of marks) {
    switch (m.type) {
      case "bold":
        out = `<strong>${out}</strong>`;
        break;
      case "italic":
        out = `<em>${out}</em>`;
        break;
      case "underline":
        out = `<u>${out}</u>`;
        break;
      case "strike":
        out = `<s>${out}</s>`;
        break;
      case "code":
        out = `<code>${out}</code>`;
        break;
      case "link": {
        const href = isSafeShareHref(m.attrs?.href);
        if (href) {
          out = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${out}</a>`;
        }
        break;
      }
      case "textStyle": {
        const color = typeof m.attrs?.color === "string" ? m.attrs.color.trim() : "";
        if (color && /^#[0-9a-f]{3,8}$|^rgba?\([^)]+\)$/i.test(color)) {
          out = `<span style="color:${escapeHtml(color)}">${out}</span>`;
        }
        break;
      }
      case "highlight": {
        const bg = typeof m.attrs?.color === "string" ? m.attrs.color.trim() : "";
        if (bg && /^#[0-9a-f]{3,8}$|^rgba?\([^)]+\)$/i.test(bg)) {
          out = `<mark style="background-color:${escapeHtml(bg)}">${out}</mark>`;
        } else {
          out = `<mark>${out}</mark>`;
        }
        break;
      }
      default:
        break;
    }
  }
  return out;
}

async function renderNodeHtml(
  node: ShareDocNode,
  imageDataMap: Map<string, string>
): Promise<string> {
  if (node.type === "text") {
    return wrapTextWithMarks(escapeHtml(node.text ?? ""), node.marks);
  }
  if (node.type === "hardBreak") {
    return "<br />";
  }
  if (node.type === "horizontalRule") {
    return "<hr />";
  }

  const childrenHtml = (
    await Promise.all((node.content ?? []).map((c) => renderNodeHtml(c, imageDataMap)))
  ).join("");

  const align = typeof node.attrs?.textAlign === "string" ? node.attrs.textAlign : "";
  const alignStyle =
    align === "center" || align === "right" || align === "left"
      ? ` style="text-align:${align}"`
      : "";

  switch (node.type) {
    case "doc":
      return childrenHtml;
    case "paragraph":
      return `<p${alignStyle}>${childrenHtml || "<br />"}</p>`;
    case "heading": {
      const lvl = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1) || 1));
      return `<h${lvl}${alignStyle}>${childrenHtml}</h${lvl}>`;
    }
    case "bulletList":
      return `<ul>${childrenHtml}</ul>`;
    case "orderedList":
      return `<ol>${childrenHtml}</ol>`;
    case "listItem":
      return `<li>${childrenHtml}</li>`;
    case "taskList":
      return `<ul class="task-list">${childrenHtml}</ul>`;
    case "taskItem": {
      const checked = !!node.attrs?.checked;
      return `<li class="task-item" data-checked="${checked ? "true" : "false"}"><input type="checkbox" disabled ${
        checked ? "checked" : ""
      } /><div>${childrenHtml}</div></li>`;
    }
    case "blockquote":
      return `<blockquote>${childrenHtml}</blockquote>`;
    case "codeBlock": {
      const rawCode = (node.content ?? []).map((c) => c.text ?? "").join("");
      const lang =
        typeof node.attrs?.language === "string" ? node.attrs.language : null;
      const highlighted = renderHighlightedCodeHtml(rawCode, lang);
      return `<pre><code>${highlighted}</code></pre>`;
    }
    case "table":
      return `<div class="table-wrap"><table><tbody>${childrenHtml}</tbody></table></div>`;
    case "tableRow":
      return `<tr>${childrenHtml}</tr>`;
    case "tableHeader": {
      const colspan = Number(node.attrs?.colspan ?? 1) > 1 ? ` colspan="${Number(node.attrs?.colspan)}"` : "";
      const rowspan = Number(node.attrs?.rowspan ?? 1) > 1 ? ` rowspan="${Number(node.attrs?.rowspan)}"` : "";
      return `<th${colspan}${rowspan}>${childrenHtml}</th>`;
    }
    case "tableCell": {
      const colspan = Number(node.attrs?.colspan ?? 1) > 1 ? ` colspan="${Number(node.attrs?.colspan)}"` : "";
      const rowspan = Number(node.attrs?.rowspan ?? 1) > 1 ? ` rowspan="${Number(node.attrs?.rowspan)}"` : "";
      return `<td${colspan}${rowspan}>${childrenHtml}</td>`;
    }
    case "columnList":
      return `<div class="np-columns">${childrenHtml}</div>`;
    case "column": {
      const colFlex = Number(node.attrs?.colFlex ?? 1) || 1;
      return `<div class="np-column" style="flex:${colFlex} 1 220px;min-width:0;">${childrenHtml}</div>`;
    }
    case "mediaRow": {
      const rowAlign = typeof node.attrs?.align === "string" ? node.attrs.align : "left";
      const justify =
        rowAlign === "center" ? "center" : rowAlign === "right" ? "flex-end" : "flex-start";
      return `<div class="media-row-grid" style="justify-content:${justify}">${childrenHtml}</div>`;
    }
    case "localImage": {
      const srcPath = typeof node.attrs?.sourcePath === "string" ? node.attrs.sourcePath : "";
      const name = typeof node.attrs?.name === "string" ? node.attrs.name : "Image";
      const width = Number(node.attrs?.width ?? 0);
      const widthPct = Number(node.attrs?.widthPct ?? 0);
      const rowFlex = Number(node.attrs?.rowFlex ?? 0);
      const layout = typeof node.attrs?.layout === "string" ? node.attrs.layout : "block";
      const floatX = Number(node.attrs?.floatX ?? 0);
      const floatY = Number(node.attrs?.floatY ?? 0);
      const dataUrl = srcPath ? imageDataMap.get(srcPath) : undefined;
      const flexStyle = rowFlex > 0 ? `flex:${rowFlex} 1 200px;` : "";
      if (dataUrl) {
        if (layout === "wrapLeft" || layout === "wrapRight") {
          const side = layout === "wrapLeft" ? "left" : "right";
          const margin = layout === "wrapLeft" ? "4px 16px 10px 0" : "4px 0 10px 16px";
          const wrapWidth = width > 0 ? `${Math.round(width)}px` : "320px";
          return `<div class="media-wrap" style="float:${side};margin:${margin};width:${wrapWidth};max-width:65%;"><img src="${dataUrl}" alt="${escapeHtml(
            name
          )}" style="width:100%;border-radius:10px;height:auto;" /></div>`;
        }
        if (layout === "float") {
          const floatWidth = width > 0 ? `${Math.round(width)}px` : "320px";
          const behindText = !!node.attrs?.behindText;
          const zIdx = behindText ? 0 : 10;
          const opacity = behindText ? "opacity:0.75;" : "";
          return `<div style="position:relative;height:0;overflow:visible;z-index:${zIdx};${opacity}"><img src="${dataUrl}" alt="${escapeHtml(
            name
          )}" style="position:relative;left:${Math.round(floatX)}px;top:${Math.round(
            floatY
          )}px;width:${floatWidth};max-width:100%;border-radius:10px;height:auto;box-shadow:0 8px 24px rgba(0,0,0,0.22);" /></div>`;
        }
        const inlineWidthStyle =
          widthPct > 0
            ? `width:calc(${Math.round(widthPct)}% - 6px);`
            : width > 0
            ? `width:${Math.round(width)}px;`
            : "";
        return `<span class="media-inline" style="display:inline-block;vertical-align:middle;margin:4px 6px 4px 0;max-width:100%;${inlineWidthStyle}${flexStyle}"><img src="${dataUrl}" alt="${escapeHtml(
          name
        )}" style="width:${widthPct > 0 || width > 0 ? "100%" : "auto"};max-width:100%;border-radius:8px;height:auto;display:block;" /></span>`;
      }
      return `<span class="media-missing" style="display:inline-block;${flexStyle}">Image not embedded: ${escapeHtml(name)}</span>`;
    }
    case "localVideo":
    case "localAudio": {
      const kind = node.type === "localVideo" ? "Video" : "Audio";
      const name = typeof node.attrs?.name === "string" ? node.attrs.name : kind;
      return `<div class="media-missing">${kind} attachment (${escapeHtml(
        name
      )}) — local media files are not embedded in exported HTML</div>`;
    }
    default:
      return childrenHtml;
  }
}

function collectImagePaths(node: ShareDocNode, out: Set<string>) {
  if (node.type === "localImage" && typeof node.attrs?.sourcePath === "string" && node.attrs.sourcePath) {
    out.add(node.attrs.sourcePath);
  }
  for (const child of node.content ?? []) {
    collectImagePaths(child, out);
  }
}

export async function buildStandaloneShareHtml(note: Note): Promise<{
  html: string;
  embeddedImages: number;
  failedImages: number;
}> {
  const doc = JSON.parse(note.contentJson || '{"type":"doc","content":[]}') as ShareDocNode;
  const imagePaths = new Set<string>();
  collectImagePaths(doc, imagePaths);

  const imageDataMap = new Map<string, string>();
  let failedImages = 0;

  for (const p of imagePaths) {
    try {
      const dataUrl = await api.readImageAsDataUrl(p);
      imageDataMap.set(p, dataUrl);
    } catch {
      failedImages += 1;
    }
  }

  const bodyHtml = await renderNodeHtml(doc, imageDataMap);
  const plainText = extractPlainTextFromDoc(doc);
  const isCode = isCodeFormat(note.format);
  const lang = detectLanguageFromFormat(note.format);
  const formatBadge = isCode && lang ? formatLanguageLabel(lang) : note.format.toUpperCase();
  const safeTitle = escapeHtml(note.title || "Untitled");
  const safePlainJson = JSON.stringify(plainText).replace(/</g, "\\u003c");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} - Notepad Pro (Read-Only)</title>
  <style>
    :root {
      --bg: #f3f3f3;
      --surface: #ffffff;
      --surface-alt: #f9f9f9;
      --border: #e5e5e5;
      --text: #1a1a1a;
      --muted: #5f5f5f;
      --accent: #0067c0;
    }
    .dark {
      --bg: #202020;
      --surface: #272727;
      --surface-alt: #2c2c2c;
      --border: #383838;
      --text: #f3f3f3;
      --muted: #a8a8a8;
      --accent: #4cc2ff;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif;
      transition: background-color 180ms ease, color 180ms ease;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 20px;
      background: var(--surface-alt);
      border-bottom: 1px solid var(--border);
    }
    .title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .badge {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--border);
      color: var(--muted);
      white-space: nowrap;
    }
    .badge-ro {
      color: var(--accent);
      border-color: color-mix(in srgb, var(--accent) 45%, transparent);
    }
    .note-title {
      font-size: 14px;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .actions { display: flex; align-items: center; gap: 8px; }
    button {
      cursor: pointer;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      font-family: inherit;
    }
    button:hover { opacity: 0.88; }
    main {
      max-width: 920px;
      margin: 24px auto;
      padding: 28px 32px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      line-height: 1.6;
      font-size: 14.5px;
      position: relative;
    }
    main::after {
      content: "";
      display: table;
      clear: both;
    }
    main.code-mode {
      font-family: "Consolas", "Cascadia Mono", ui-monospace, monospace;
      font-size: 13.5px;
    }
    main.code-mode pre {
      background: transparent;
      border: none;
      padding: 0;
      margin: 0;
    }
    p { margin: 0 0 0.45em; }
    h1 { font-size: 1.95em; font-weight: 600; margin: 0.4em 0 0.25em; }
    h2 { font-size: 1.48em; font-weight: 500; color: var(--muted); margin: 0.35em 0 0.2em; }
    h3 { font-size: 1.28em; font-weight: 600; margin: 0.35em 0 0.15em; }
    h4, h5, h6 { font-weight: 600; margin: 0.25em 0 0.15em; }
    ul, ol { padding-left: 1.5em; margin: 0.35em 0; }
    .task-list { list-style: none; padding-left: 0.2em; }
    .task-item { display: flex; align-items: flex-start; gap: 0.55em; margin: 0.2em 0; }
    .task-item[data-checked="true"] > div { text-decoration: line-through; opacity: 0.6; }
    blockquote { border-left: 3px solid var(--accent); padding-left: 0.9em; margin: 0.4em 0; color: var(--muted); }
    code { background: rgba(128,128,128,0.16); border-radius: 4px; padding: 0.1em 0.35em; font-family: "Consolas", "Cascadia Mono", monospace; font-size: 0.9em; }
    pre { background: var(--surface-alt); border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; overflow-x: auto; margin: 0.5em 0; }
    pre code { background: transparent; padding: 0; font-size: 0.92em; white-space: pre; }
    a { color: var(--accent); }
    .table-wrap { overflow-x: auto; margin: 0.6em 0; }
    table { border-collapse: collapse; min-width: 240px; width: 100%; }
    th, td { border: 1px solid var(--border); padding: 6px 10px; text-align: left; }
    th { background: var(--surface-alt); font-weight: 600; }
    .np-columns { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; margin: 12px 0; }
    .np-column > :first-child { margin-top: 0; }
    .np-column > :last-child { margin-bottom: 0; }
    .media-row-grid { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 12px 0; break-inside: avoid; }
    .media-row-grid > .media-row, .media-row-grid > .media-missing { flex: 1 1 220px; min-width: 0; margin: 0; }
    .media-row-grid > .media-row img { width: 100% !important; border-radius: 10px; }
    .media-row { display: flex; margin: 12px 0; }
    .media-row img { border-radius: 8px; height: auto; }
    .media-missing { margin: 8px 0; padding: 8px 12px; border: 1px dashed var(--border); border-radius: 6px; color: var(--muted); font-size: 12.5px; }
    .hljs-comment, .hljs-quote { color: #6e7781; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag, .hljs-subst, .hljs-meta-keyword { color: #cf222e; }
    .hljs-string, .hljs-regexp, .hljs-addition { color: #0a3069; }
    .hljs-number, .hljs-literal, .hljs-symbol, .hljs-bullet, .hljs-built_in, .hljs-type { color: #0550ae; }
    .hljs-title, .hljs-section { color: #8250df; }
    .hljs-name, .hljs-tag, .hljs-selector-id, .hljs-selector-class { color: #116329; }
    .hljs-attr, .hljs-attribute, .hljs-property, .hljs-variable, .hljs-params { color: #953800; }
    .dark .hljs-comment, .dark .hljs-quote { color: #8b949e; }
    .dark .hljs-keyword, .dark .hljs-selector-tag, .dark .hljs-subst, .dark .hljs-meta-keyword { color: #ff7b72; }
    .dark .hljs-string, .dark .hljs-regexp, .dark .hljs-addition { color: #a5d6ff; }
    .dark .hljs-number, .dark .hljs-literal, .dark .hljs-symbol, .dark .hljs-bullet, .dark .hljs-built_in, .dark .hljs-type { color: #79c0ff; }
    .dark .hljs-title, .dark .hljs-section { color: #d2a8ff; }
    .dark .hljs-name, .dark .hljs-tag, .dark .hljs-selector-id, .dark .hljs-selector-class { color: #7ee787; }
    .dark .hljs-attr, .dark .hljs-attribute, .dark .hljs-property, .dark .hljs-variable, .dark .hljs-params { color: #ffa657; }
    @media (max-width: 640px) {
      main { margin: 12px; padding: 18px 16px; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="title-wrap">
      <span class="badge badge-ro">Notepad Pro · Read-Only</span>
      <span class="note-title">${safeTitle}</span>
      <span class="badge">${escapeHtml(formatBadge)}</span>
    </div>
    <div class="actions">
      <button type="button" id="copyBtn">Copy Text</button>
      <button type="button" id="themeBtn">Toggle Theme</button>
    </div>
  </header>
  <main class="${isCode ? "code-mode" : ""}">
    ${bodyHtml}
  </main>
  <script>
    (function () {
      var root = document.documentElement;
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
        root.classList.add("dark");
      }
      document.getElementById("themeBtn").addEventListener("click", function () {
        root.classList.toggle("dark");
      });
      var rawText = ${safePlainJson};
      var copyBtn = document.getElementById("copyBtn");
      copyBtn.addEventListener("click", function () {
        navigator.clipboard.writeText(rawText).then(function () {
          copyBtn.textContent = "Copied!";
          setTimeout(function () { copyBtn.textContent = "Copy Text"; }, 1600);
        });
      });
    })();
  </script>
</body>
</html>`;

  return {
    html,
    embeddedImages: imageDataMap.size,
    failedImages,
  };
}
