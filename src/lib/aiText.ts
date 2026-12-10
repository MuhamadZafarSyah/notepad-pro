// Converting between the editor and the AI service: what is sent, and how answers are inserted.
// No Tauri or React imports, so it also works in tests.

import type { Node as PMNode } from "@tiptap/pm/model";

export const AI_SECRET_PLACEHOLDER = "[HIDDEN]";

export interface AiSelectionText {
  /** Text with `secret`-marked parts replaced by a placeholder. This is sent by default. */
  redacted: string;
  /** Text including secret parts, sent only when the user opts in for one request. */
  full: string;
  hasSecret: boolean;
  hasMedia: boolean;
}

/**
 * Reads the text between `from` and `to` the way `doc.textBetween` does (blocks separated by
 * newlines), but tracks secret marks and skips media nodes.
 */
export function extractAiText(doc: PMNode, from: number, to: number): AiSelectionText {
  let redacted = "";
  let full = "";
  let first = true;
  let hasSecret = false;
  let hasMedia = false;
  let lastWasSecret = false;

  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isBlock && node.isTextblock) {
      if (first) first = false;
      else {
        redacted += "\n";
        full += "\n";
      }
      lastWasSecret = false;
      return true;
    }
    if (node.isText) {
      const text = (node.text ?? "").slice(Math.max(from, pos) - pos, to - pos);
      if (!text) return false;
      full += text;
      if (node.marks.some((m) => m.type.name === "secret")) {
        hasSecret = true;
        if (!lastWasSecret) redacted += AI_SECRET_PLACEHOLDER;
        lastWasSecret = true;
      } else {
        redacted += text;
        lastWasSecret = false;
      }
      return false;
    }
    if (node.isLeaf) {
      if (node.type.name === "hardBreak") {
        redacted += "\n";
        full += "\n";
        lastWasSecret = false;
      } else if (node.isInline || node.isBlock) {
        // Images, videos, audio and YouTube embeds are not sent.
        hasMedia = true;
      }
      return false;
    }
    return true;
  });

  return { redacted, full, hasSecret, hasMedia };
}

// ---------- AI answer (simple Markdown) → TipTap JSON ----------

export interface JsonMark {
  type: string;
}

export interface JsonNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JsonNode[];
  text?: string;
  marks?: JsonMark[];
}

/** Strips a single surrounding ``` fence, which models often add around code even when asked not to. */
export function stripOuterCodeFence(text: string): string {
  const m = /^\s*```[^\n`]*\n([\s\S]*?)\n?```\s*$/.exec(text);
  return m ? m[1] : text;
}

function textNode(text: string, marks: JsonMark[]): JsonNode {
  return marks.length > 0 ? { type: "text", text, marks: marks.map((m) => ({ ...m })) } : { type: "text", text };
}

/**
 * Inline Markdown subset: **bold**, *italic* / _italic_, `code`, and [label](url), which is kept
 * as plain "label (url)" text so answers can never create links. Anything else stays literal.
 */
export function parseInline(text: string): JsonNode[] {
  const out: JsonNode[] = [];
  const push = (value: string, marks: JsonMark[]) => {
    if (!value) return;
    const last = out[out.length - 1];
    const sameMarks =
      last &&
      JSON.stringify(last.marks ?? []) === JSON.stringify(marks.length > 0 ? marks : []);
    if (last && last.type === "text" && sameMarks) last.text = (last.text ?? "") + value;
    else out.push(textNode(value, marks));
  };

  const walk = (src: string, marks: JsonMark[]) => {
    const re = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\*([^*\n]+?)\*|(?<![A-Za-z0-9])_([^_\n]+?)_(?![A-Za-z0-9])|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      push(src.slice(last, m.index), marks);
      if (m[1] !== undefined) {
        push(m[1], [...marks.filter((x) => x.type !== "code"), { type: "code" }]);
      } else if (m[2] !== undefined || m[3] !== undefined) {
        walk(m[2] ?? m[3], [...marks, { type: "bold" }]);
      } else if (m[4] !== undefined || m[5] !== undefined) {
        walk(m[4] ?? m[5], [...marks, { type: "italic" }]);
      } else {
        push(`${m[6]} (${m[7]})`, marks);
      }
      last = m.index + m[0].length;
    }
    push(src.slice(last), marks);
  };

  walk(text, []);
  return out;
}

function paragraph(lines: string[]): JsonNode {
  const content: JsonNode[] = [];
  lines.forEach((line, i) => {
    if (i > 0) content.push({ type: "hardBreak" });
    content.push(...parseInline(line));
  });
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
}

/**
 * Converts the AI answer into block nodes. Supports paragraphs, headings, bullet and numbered
 * lists, block quotes and fenced code. Nothing is interpreted as HTML.
 */
export function markdownToNodes(markdown: string): JsonNode[] {
  const lines = markdown.replace(/\r\n?/g, "\n").replace(/\s+$/, "").split("\n");
  const blocks: JsonNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: JsonNode[] } | null = null;
  let quote: string[] | null = null;

  const flushPara = () => {
    if (para.length > 0) blocks.push(paragraph(para));
    para = [];
  };
  const flushList = () => {
    if (list) {
      blocks.push({
        type: list.ordered ? "orderedList" : "bulletList",
        content: list.items,
      });
    }
    list = null;
  };
  const flushQuote = () => {
    if (quote) blocks.push({ type: "blockquote", content: [paragraph(quote)] });
    quote = null;
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const fence = /^\s*```\s*([A-Za-z0-9_+#.-]*)\s*$/.exec(line);
    if (fence) {
      flushAll();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      const text = code.join("\n");
      blocks.push({
        type: "codeBlock",
        attrs: { language: fence[1] ? fence[1].toLowerCase() : null },
        ...(text ? { content: [{ type: "text", text }] } : {}),
      });
      continue;
    }

    if (!line.trim()) {
      flushAll();
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushAll();
      const content = parseInline(heading[2].replace(/\s+#+\s*$/, ""));
      blocks.push({
        type: "heading",
        attrs: { level: Math.min(heading[1].length, 3) },
        ...(content.length > 0 ? { content } : {}),
      });
      continue;
    }

    const item = /^\s*(?:([-*+])|(\d{1,3})[.)])\s+(.*)$/.exec(line);
    if (item) {
      flushPara();
      flushQuote();
      const ordered = item[2] !== undefined;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push({ type: "listItem", content: [paragraph([item[3]])] });
      continue;
    }

    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) {
      flushPara();
      flushList();
      quote ??= [];
      quote.push(q[1]);
      continue;
    }

    if (list) {
      // A wrapped continuation line of the previous list item.
      const lastItem = list.items[list.items.length - 1];
      const p = lastItem.content?.[0];
      if (p) {
        p.content = [...(p.content ?? []), { type: "hardBreak" }, ...parseInline(line.trim())];
        continue;
      }
    }
    flushQuote();
    para.push(line);
  }
  flushAll();
  return blocks;
}

/** Plain text of the answer, for code files, code blocks and the clipboard. */
export function answerAsPlainText(answer: string, inCode: boolean): string {
  const text = answer.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  return inCode ? stripOuterCodeFence(text) : text;
}

// ---------- word diff for "Fix spelling" ----------

export interface DiffPart {
  kind: "same" | "added" | "removed";
  text: string;
}

const MAX_DIFF_TOKENS = 2_000;

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/** Word-level diff (LCS). Returns null when the texts are too long to diff cheaply. */
export function diffWords(before: string, after: string): DiffPart[] | null {
  const a = tokenize(before);
  const b = tokenize(after);
  if (a.length > MAX_DIFF_TOKENS || b.length > MAX_DIFF_TOKENS) return null;

  const n = a.length;
  const m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push("removed", a[i++]);
    } else {
      push("added", b[j++]);
    }
  }
  while (i < n) push("removed", a[i++]);
  while (j < m) push("added", b[j++]);
  return parts;
}
