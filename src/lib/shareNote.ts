export const NPRO_SHARE_PREFIX = "npro://share/";
const LEGACY_WINPAD_SHARE_PREFIX = "winpad://share/";

export interface ShareMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface ShareDocNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: ShareMark[];
  content?: ShareDocNode[];
}

export interface SharePayload {
  v: 1;
  title: string;
  format: string;
  createdAt: number;
  exp?: number | null;
  doc: ShareDocNode;
}

export type ShareExpiryOption = "never" | "1h" | "24h" | "7d" | "30d";

export class ShareExpiredError extends Error {
  title: string;
  expiredAt: number;
  constructor(title: string, expiredAt: number) {
    super(`Share link for "${title}" expired`);
    this.name = "ShareExpiredError";
    this.title = title;
    this.expiredAt = expiredAt;
  }
}

export function expiryOptionToMs(opt: ShareExpiryOption): number | null {
  switch (opt) {
    case "1h":
      return 60 * 60 * 1000;
    case "24h":
      return 24 * 60 * 60 * 1000;
    case "7d":
      return 7 * 24 * 60 * 60 * 1000;
    case "30d":
      return 30 * 24 * 60 * 60 * 1000;
    default:
      return null;
  }
}

export function isSafeShareHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  return null;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = padded + "=".repeat(padLen);
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function runTransformStream(
  stream: CompressionStream | DecompressionStream,
  input: Uint8Array
): Promise<Uint8Array> {
  // Consume readable side first so stream never deadlocks on backpressure
  const readPromise = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  await writer.write(new Uint8Array(input));
  await writer.close();
  const buf = await readPromise;
  return new Uint8Array(buf);
}

export async function compressDeflateRaw(input: Uint8Array): Promise<Uint8Array> {
  return runTransformStream(new CompressionStream("deflate-raw"), input);
}

export async function decompressDeflateRaw(input: Uint8Array): Promise<Uint8Array> {
  return runTransformStream(new DecompressionStream("deflate-raw"), input);
}

/** Replaces local-only media nodes with lightweight placeholders before URL encoding. */
export function stripLocalMediaForUrl(node: ShareDocNode): {
  node: ShareDocNode;
  strippedCount: number;
} {
  let strippedCount = 0;

  const transform = (n: ShareDocNode, inInlineParent = false): ShareDocNode => {
    if (n.type === "localImage" || n.type === "localVideo" || n.type === "localAudio") {
      strippedCount += 1;
      const kindLabel =
        n.type === "localImage"
          ? "Image"
          : n.type === "localVideo"
          ? "Video"
          : "Audio";
      const fileName =
        typeof n.attrs?.name === "string" && n.attrs.name
          ? n.attrs.name
          : kindLabel;
      const placeholderText: ShareDocNode = {
        type: "text",
        marks: [{ type: "italic" }],
        text: `[${kindLabel}: ${fileName}, omitted from link. Use Export HTML to include images.]`,
      };
      return inInlineParent
        ? placeholderText
        : { type: "paragraph", content: [placeholderText] };
    }

    if (!n.content) return n;
    const childInInline = n.type === "paragraph" || n.type === "heading";
    const nextChildren: ShareDocNode[] = [];
    for (const child of n.content) {
      if (child.type === "mediaRow") {
        for (const item of child.content ?? []) {
          nextChildren.push(transform(item, false));
        }
      } else {
        nextChildren.push(transform(child, childInInline));
      }
    }
    return {
      ...n,
      content: nextChildren,
    };
  };

  return {
    node: transform(node, false),
    strippedCount,
  };
}

export async function encodeSharePayload(payload: SharePayload): Promise<string> {
  const json = JSON.stringify(payload);
  const rawBytes = new TextEncoder().encode(json);
  try {
    if (typeof CompressionStream !== "undefined") {
      const compressed = await Promise.race([
        compressDeflateRaw(rawBytes),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Compression timeout")), 1200)
        ),
      ]);
      return bytesToBase64Url(compressed);
    }
  } catch {
    // Fallback to uncompressed Base64URL with `r.` prefix if CompressionStream stalls or fails
  }
  return `r.${bytesToBase64Url(rawBytes)}`;
}

export async function decodeSharePayload(tokenOrHash: string): Promise<SharePayload> {
  const clean = tokenOrHash.startsWith("#") ? tokenOrHash.slice(1) : tokenOrHash;
  if (!clean) {
    throw new Error("EMPTY_HASH");
  }
  let rawBytes: Uint8Array;
  if (clean.startsWith("r.")) {
    rawBytes = base64UrlToBytes(clean.slice(2));
  } else {
    const compressed = base64UrlToBytes(clean);
    rawBytes = await decompressDeflateRaw(compressed);
  }
  const json = new TextDecoder().decode(rawBytes);
  const parsed = JSON.parse(json) as SharePayload;
  if (!parsed || parsed.v !== 1 || !parsed.doc || typeof parsed.doc !== "object") {
    throw new Error("INVALID_PAYLOAD");
  }
  return parsed;
}

export function buildShareLink(encoded: string): string {
  return `${NPRO_SHARE_PREFIX}${encoded}`;
}

/** Extracts encoded share token from `npro://share/...`, legacy `winpad://share/...`, or `#<token>` links. */
export function extractShareToken(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  for (const prefix of [NPRO_SHARE_PREFIX, LEGACY_WINPAD_SHARE_PREFIX]) {
    if (trimmed.startsWith(prefix)) {
      const token = trimmed.slice(prefix.length).trim();
      return /^[A-Za-z0-9._-]+$/.test(token) && token.length >= 8 ? token : null;
    }
  }

  const hashIdx = trimmed.indexOf("#");
  if (/^https?:\/\//i.test(trimmed) && hashIdx >= 0) {
    const token = trimmed.slice(hashIdx + 1).trim();
    if (/^[A-Za-z0-9._-]+$/.test(token) && token.length >= 8) {
      return token;
    }
  }

  return null;
}

export function isNotepadProShareLink(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (
    trimmed.startsWith(NPRO_SHARE_PREFIX) ||
    trimmed.startsWith(LEGACY_WINPAD_SHARE_PREFIX)
  ) {
    return extractShareToken(trimmed) !== null;
  }
  if (/^https?:\/\/.*share\.html#[A-Za-z0-9._-]+$/i.test(trimmed)) {
    return extractShareToken(trimmed) !== null;
  }
  return false;
}

export async function decodeShareLink(
  rawInput: string,
  customResolver?: (token: string) => Promise<SharePayload | null>
): Promise<SharePayload> {
  const token = extractShareToken(rawInput);
  if (!token) {
    throw new Error("INVALID_SHARE_LINK");
  }
  const payload =
    (customResolver ? await customResolver(token) : null) ??
    (await decodeSharePayload(token));
  if (payload.exp && Date.now() > payload.exp) {
    throw new ShareExpiredError(payload.title || "Untitled", payload.exp);
  }
  return payload;
}

export function getShareLinkHealth(linkLength: number): {
  level: "ok" | "warn" | "too_long";
  message: string;
} {
  if (linkLength <= 4000) {
    return {
      level: "ok",
      message: `${linkLength.toLocaleString()} characters, ready to paste in chat.`,
    };
  }
  if (linkLength <= 16000) {
    return {
      level: "warn",
      message: `${linkLength.toLocaleString()} characters. Long links may wrap in some chat apps.`,
    };
  }
  return {
    level: "too_long",
    message: `${linkLength.toLocaleString()} characters. Very long note; Export HTML is more reliable.`,
  };
}

export function extractPlainTextFromDoc(node: ShareDocNode): string {
  const lines: string[] = [];
  const walkInline = (n: ShareDocNode): string => {
    if (n.type === "text") return n.text ?? "";
    if (n.type === "hardBreak") return "\n";
    if (n.type === "localImage") return `[Image: ${String(n.attrs?.name ?? "image")}]`;
    if (n.type === "localVideo") return `[Video: ${String(n.attrs?.name ?? "video")}]`;
    if (n.type === "localAudio") return `[Audio: ${String(n.attrs?.name ?? "audio")}]`;
    if (n.type === "mediaRow") {
      return (n.content ?? []).map(walkInline).join(" ");
    }
    return (n.content ?? []).map(walkInline).join("");
  };
  for (const child of node.content ?? []) {
    lines.push(walkInline(child));
  }
  return lines.join("\n");
}
