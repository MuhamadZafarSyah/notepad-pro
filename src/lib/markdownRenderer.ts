function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(url: string): string | null {
  const trimmed = url.trim();
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function renderInline(raw: string): string {
  const secretTokens: string[] = [];
  let text = raw.replace(/\u0001SECRET([\s\S]*?)\u0001/g, (_m, secret: string) => {
    const idx = secretTokens.length;
    secretTokens.push(
      `<span class="winpad-secret" data-secret="true" data-revealed="false" title="Click to show / hide">${escapeHtml(secret)}</span>`
    );
    return `\u0000SECRET${idx}\u0000`;
  });

  const codeTokens: string[] = [];
  text = text.replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  text = escapeHtml(text);

  // Images ![alt](url)
  text = text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, url: string) => {
    const safe = sanitizeUrl(url);
    if (!safe) return escapeHtml(alt);
    return `<img src="${escapeHtml(safe)}" alt="${alt}" class="max-w-full rounded-md my-2" />`;
  });

  // Links [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => {
    const safe = sanitizeUrl(url);
    if (!safe) return label;
    return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // Bold, Italic, Strikethrough
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  text = text.replace(/(^|[^\w*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
  text = text.replace(/(^|[^\w_])_([^_]+)_(?!_)/g, "$1<em>$2</em>");

  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, i: string) => codeTokens[Number(i)] ?? "");
  text = text.replace(/\u0000SECRET(\d+)\u0000/g, (_m, i: string) => secretTokens[Number(i)] ?? "");
  return text;
}

interface TipTapNode {
  type?: string;
  text?: string;
  marks?: Array<{ type?: string }>;
  attrs?: Record<string, unknown>;
  content?: TipTapNode[];
}

/** Extracts plain text from TipTap JSON while preserving `secret` marks so passwords stay blurred in preview. */
export function docJsonToMarkdownSource(contentJson: string): string {
  try {
    const doc = JSON.parse(contentJson) as TipTapNode;
    const extract = (node: TipTapNode): string => {
      if (node.type === "text") {
        const txt = node.text ?? "";
        const isSecret = node.marks?.some((m) => m.type === "secret");
        return isSecret ? `\u0001SECRET${txt}\u0001` : txt;
      }
      if (node.type === "localImage") return "[Image]";
      if (node.type === "localVideo") return "[Video]";
      if (node.type === "localAudio") return "[Audio]";
      if (node.type === "youtubeEmbed") {
        const url = node.attrs?.url;
        return typeof url === "string" && url ? url : "[YouTube]";
      }
      if (node.type === "mediaRow") {
        return (node.content ?? []).map(extract).join(" ");
      }
      if (node.type === "columnList" || node.type === "column") {
        return (node.content ?? []).map(extract).join("\n");
      }
      if (!node.content) return "";
      return node.content.map(extract).join("");
    };
    return (doc.content ?? []).map(extract).join("\n");
  } catch {
    return "";
  }
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = trimmed
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([\w-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || "plaintext";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const codeBody = codeLines.join("\n");
      if (lang.toLowerCase() === "mermaid") {
        out.push(
          `<div class="winpad-mermaid" data-mermaid="${escapeHtml(codeBody)}"><pre><code>${escapeHtml(codeBody)}</code></pre></div>`
        );
      } else {
        out.push(
          `<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(codeBody)}</code></pre>`
        );
      }
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push("<hr />");
      i += 1;
      continue;
    }

    // Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers
        .map((h) => `<th>${renderInline(h)}</th>`)
        .join("")}</tr></thead>`;
      const tbody =
        rows.length > 0
          ? `<tbody>${rows
              .map(
                (r) =>
                  `<tr>${headers
                    .map((_, idx) => `<td>${renderInline(r[idx] ?? "")}</td>`)
                    .join("")}</tr>`
              )
              .join("")}</tbody>`
          : "";
      out.push(`<div class="winpad-md-table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote><p>${quoteLines.map(renderInline).join("<br />")}</p></blockquote>`);
      continue;
    }

    // Task list / Bullet list
    if (/^[-*+]\s+/.test(trimmed)) {
      const isTask = /^[-*+]\s+\[[ xX]\]\s+/.test(trimmed);
      if (isTask) {
        const items: string[] = [];
        while (i < lines.length && /^[-*+]\s+\[[ xX]\]\s+/.test(lines[i].trim())) {
          const itemMatch = lines[i].trim().match(/^[-*+]\s+\[([ xX])\]\s+(.*)$/);
          if (itemMatch) {
            const checked = itemMatch[1].toLowerCase() === "x";
            items.push(
              `<li data-type="taskItem" data-checked="${checked}"><label><input type="checkbox" ${
                checked ? "checked" : ""
              } disabled /><span>${renderInline(itemMatch[2])}</span></label></li>`
            );
          }
          i += 1;
        }
        out.push(`<ul data-type="taskList">${items.join("")}</ul>`);
      } else {
        const items: string[] = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*+]\s+/, ""))}</li>`);
          i += 1;
        }
        out.push(`<ul>${items.join("")}</ul>`);
      }
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^```/.test(curTrim) ||
        /^#{1,6}\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        curTrim.startsWith(">") ||
        /^[-*+]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        (cur.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(renderInline(cur));
      i += 1;
    }
    out.push(`<p>${paraLines.join("<br />")}</p>`);
  }

  return out.join("\n");
}
