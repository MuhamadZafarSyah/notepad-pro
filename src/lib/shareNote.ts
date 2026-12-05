export const DEFAULT_SHARE_VIEWER_URL =
  "https://muhamadzafarsyah.github.io/notepad-pro/share.html";

export const SHARE_VIEWER_STORAGE_KEY = "winpad_share_viewer_url";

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

export type ShareExpiryOption = "never" | "1h" | "24h" | "7d";

export function expiryOptionToMs(opt: ShareExpiryOption): number | null {
  switch (opt) {
    case "1h":
      return 60 * 60 * 1000;
    case "24h":
      return 24 * 60 * 60 * 1000;
    case "7d":
      return 7 * 24 * 60 * 60 * 1000;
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

function bytesToBase64Url(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(b64url: string): Uint8Array {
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

async function compressDeflateRaw(input: Uint8Array): Promise<Uint8Array> {
  return runTransformStream(new CompressionStream("deflate-raw"), input);
}

async function decompressDeflateRaw(input: Uint8Array): Promise<Uint8Array> {
  return runTransformStream(new DecompressionStream("deflate-raw"), input);
}

/** Replaces local-only media nodes with lightweight placeholders before URL encoding. */
export function stripLocalMediaForUrl(node: ShareDocNode): {
  node: ShareDocNode;
  strippedCount: number;
} {
  let strippedCount = 0;

  const transform = (n: ShareDocNode): ShareDocNode => {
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
      return {
        type: "paragraph",
        content: [
          {
            type: "text",
            marks: [{ type: "italic" }],
            text: `[${kindLabel}: ${fileName} — omitted from URL link; use Export HTML to include images]`,
          },
        ],
      };
    }

    if (!n.content) return n;
    return {
      ...n,
      content: n.content.map(transform),
    };
  };

  return {
    node: transform(node),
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

export async function decodeSharePayload(hash: string): Promise<SharePayload> {
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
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

export function getSavedViewerBaseUrl(): string {
  try {
    const saved = localStorage.getItem(SHARE_VIEWER_STORAGE_KEY)?.trim();
    if (saved && /^https?:\/\//i.test(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SHARE_VIEWER_URL;
}

export function buildShareUrl(encoded: string, baseUrl?: string): string {
  const targetBase = (baseUrl?.trim() || getSavedViewerBaseUrl()).split("#")[0];
  return `${targetBase}#${encoded}`;
}

export function getShareUrlHealth(urlLength: number): {
  level: "ok" | "warn" | "too_long";
  message: string;
} {
  if (urlLength <= 4000) {
    return {
      level: "ok",
      message: `${urlLength.toLocaleString()} chars · Optimal for messaging apps & browsers`,
    };
  }
  if (urlLength <= 16000) {
    return {
      level: "warn",
      message: `${urlLength.toLocaleString()} chars · Works in browsers; long links may wrap in some chat apps`,
    };
  }
  return {
    level: "too_long",
    message: `${urlLength.toLocaleString()} chars · Very long note — Export Read-Only HTML is recommended`,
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
    return (n.content ?? []).map(walkInline).join("");
  };
  for (const child of node.content ?? []) {
    lines.push(walkInline(child));
  }
  return lines.join("\n");
}
