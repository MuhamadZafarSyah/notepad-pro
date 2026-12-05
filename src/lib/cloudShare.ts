import { api, fileNameFromPath, getExtension } from "./tauriApi";
import {
  base64UrlToBytes,
  buildShareLink,
  bytesToBase64Url,
  compressDeflateRaw,
  decompressDeflateRaw,
  extractShareToken,
  ShareExpiredError,
  type ShareDocNode,
  type SharePayload,
} from "./shareNote";

const ARCHIVE_MAGIC = [0x4e, 0x50, 0x52, 0x31] as const; // "NPR1"
const MAX_TOTAL_MEDIA_BYTES = 48 * 1024 * 1024; // Keep headroom under 50 MiB Worker cap
const SHARE_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_CLOUD_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CLOUD_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const DEFAULT_CLOUD_SHARE_ENDPOINT = (
  (import.meta.env.VITE_SHARE_API_URL as string | undefined) || ""
)
  .trim()
  .replace(/\/+$/, "");

export class CloudShareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudShareError";
  }
}

interface ArchiveAssetMeta {
  id: string;
  name: string;
  ext: string;
  byteLength: number;
}

interface ArchiveMetadata {
  v: 2;
  title: string;
  format: string;
  createdAt: number;
  exp: number | null;
  doc: ShareDocNode;
  assets: ArchiveAssetMeta[];
}

interface PackedAsset {
  meta: ArchiveAssetMeta;
  bytes: Uint8Array;
}

export interface CloudShareResult {
  link: string;
  assetCount: number;
  totalBytes: number;
}

/** Validates an HTTPS Cloudflare Worker endpoint (or localhost for local Wrangler dev). */
export function validateShareEndpointUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === "https:";
    const isLocalDev =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (!isHttps && !isLocalDev) return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

export function resolveShareEndpoint(configuredUrl?: string): string | null {
  if (configuredUrl && configuredUrl.trim()) {
    return validateShareEndpointUrl(configuredUrl);
  }
  if (DEFAULT_CLOUD_SHARE_ENDPOINT) {
    return validateShareEndpointUrl(DEFAULT_CLOUD_SHARE_ENDPOINT);
  }
  return null;
}

export function isCloudShareToken(token: string): boolean {
  return token.startsWith("c.") || token.startsWith("c2.");
}

export function isCloudShareLink(rawLink: string): boolean {
  const token = extractShareToken(rawLink);
  return token ? isCloudShareToken(token) : false;
}

function fallbackExtForMediaType(nodeType: string): string {
  if (nodeType === "localImage") return "png";
  if (nodeType === "localVideo") return "mp4";
  if (nodeType === "localAudio") return "mp3";
  return "bin";
}

function isMediaNodeType(type: string): boolean {
  return type === "localImage" || type === "localVideo" || type === "localAudio";
}

async function collectAndStripLocalMedia(doc: ShareDocNode): Promise<{
  cloudDoc: ShareDocNode;
  assets: PackedAsset[];
  totalMediaBytes: number;
  missingNames: string[];
}> {
  const pathToAssetId = new Map<string, string>();
  const assets: PackedAsset[] = [];
  const missingNames: string[] = [];
  let totalMediaBytes = 0;

  const transform = async (node: ShareDocNode): Promise<ShareDocNode> => {
    if (isMediaNodeType(node.type)) {
      const sourcePath =
        typeof node.attrs?.sourcePath === "string" ? node.attrs.sourcePath : "";
      const name =
        typeof node.attrs?.name === "string" && node.attrs.name
          ? node.attrs.name
          : sourcePath
          ? fileNameFromPath(sourcePath)
          : node.type;

      if (!sourcePath) {
        missingNames.push(name);
        return node;
      }

      let assetId = pathToAssetId.get(sourcePath);
      if (!assetId) {
        try {
          const buf = await api.readMediaFileBytes(sourcePath);
          const bytes = new Uint8Array(buf);
          totalMediaBytes += bytes.byteLength;
          if (totalMediaBytes > MAX_TOTAL_MEDIA_BYTES) {
            throw new CloudShareError(
              "Total attached media exceeds the 48 MB encrypted share limit."
            );
          }

          assetId = `a${assets.length}`;
          const ext = getExtension(sourcePath) || fallbackExtForMediaType(node.type);
          pathToAssetId.set(sourcePath, assetId);
          assets.push({
            meta: { id: assetId, name, ext, byteLength: bytes.byteLength },
            bytes,
          });
        } catch (err) {
          if (err instanceof CloudShareError) throw err;
          throw new CloudShareError(
            err instanceof Error
              ? `Cannot read "${name}": ${err.message}`
              : `Cannot read media file "${name}".`
          );
        }
      }

      const nextAttrs = { ...(node.attrs ?? {}) };
      delete nextAttrs.sourcePath;
      nextAttrs.sharedAssetId = assetId;
      nextAttrs.mode = "managed";
      return { ...node, attrs: nextAttrs };
    }

    if (!node.content || node.content.length === 0) return node;
    const nextContent = await Promise.all(node.content.map(transform));
    return { ...node, content: nextContent };
  };

  const cloudDoc = await transform(doc);
  return { cloudDoc, assets, totalMediaBytes, missingNames };
}

async function packAndEncryptArchive(
  metadata: ArchiveMetadata,
  assets: PackedAsset[]
): Promise<{ envelope: Uint8Array; rawKey: Uint8Array }> {
  const metaJsonBytes = new TextEncoder().encode(JSON.stringify(metadata));
  const compressedMeta =
    typeof CompressionStream !== "undefined"
      ? await compressDeflateRaw(metaJsonBytes)
      : metaJsonBytes;

  let totalAssetBytes = 0;
  for (const asset of assets) {
    totalAssetBytes += asset.bytes.byteLength;
  }

  const plaintext = new Uint8Array(8 + compressedMeta.byteLength + totalAssetBytes);
  plaintext.set(ARCHIVE_MAGIC, 0);
  new DataView(plaintext.buffer).setUint32(4, compressedMeta.byteLength, true);
  plaintext.set(compressedMeta, 8);

  let offset = 8 + compressedMeta.byteLength;
  for (const asset of assets) {
    plaintext.set(asset.bytes, offset);
    offset += asset.bytes.byteLength;
  }

  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const rawKey = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv) },
    key,
    new Uint8Array(plaintext)
  );
  const ciphertext = new Uint8Array(cipherBuf);

  const envelope = new Uint8Array(iv.byteLength + ciphertext.byteLength);
  envelope.set(iv, 0);
  envelope.set(ciphertext, iv.byteLength);

  return { envelope, rawKey };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SHARE_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      credentials: "omit",
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new CloudShareError("Cloud share request timed out.");
    }
    throw new CloudShareError("Network error while contacting Cloud Share Worker.");
  } finally {
    window.clearTimeout(timer);
  }
}

export async function createEncryptedCloudShare(params: {
  title: string;
  format: string;
  exp: number | null;
  doc: ShareDocNode;
  endpointUrl: string;
  authToken?: string;
}): Promise<CloudShareResult> {
  const endpoint = validateShareEndpointUrl(params.endpointUrl);
  if (!endpoint) {
    throw new CloudShareError("Invalid Cloud Share Worker URL.");
  }

  const { cloudDoc, assets, missingNames } = await collectAndStripLocalMedia(params.doc);
  if (missingNames.length > 0) {
    throw new CloudShareError(
      `Missing local media path for: ${missingNames.join(", ")}.`
    );
  }

  const now = Date.now();
  const effectiveExp = Math.min(
    params.exp && params.exp > now ? params.exp : now + DEFAULT_CLOUD_TTL_MS,
    now + MAX_CLOUD_TTL_MS
  );

  const metadata: ArchiveMetadata = {
    v: 2,
    title: params.title,
    format: params.format,
    createdAt: now,
    exp: effectiveExp,
    doc: cloudDoc,
    assets: assets.map((a) => a.meta),
  };

  const { envelope, rawKey } = await packAndEncryptArchive(metadata, assets);

  const headers: Record<string, string> = {
    "Content-Type": "application/octet-stream",
    "X-Share-Exp": String(effectiveExp),
  };
  const token = params.authToken?.trim();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetchWithTimeout(`${endpoint}/shares`, {
    method: "POST",
    headers,
    body: new Uint8Array(envelope),
  });

  if (!response.ok) {
    let reason = `Upload failed (HTTP ${response.status}).`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (errBody?.error) reason = errBody.error;
    } catch {
      // ignore non-JSON error body
    }
    throw new CloudShareError(reason);
  }

  const result = (await response.json()) as { id?: string };
  if (!result?.id || !/^[A-Za-z0-9_-]{8,64}$/.test(result.id)) {
    throw new CloudShareError("Unexpected response from Cloud Share Worker.");
  }

  const keyB64 = bytesToBase64Url(rawKey);
  const builtIn = validateShareEndpointUrl(DEFAULT_CLOUD_SHARE_ENDPOINT);
  const shareToken =
    builtIn && endpoint === builtIn
      ? `c.${result.id}.${keyB64}`
      : `c2.${result.id}.${keyB64}.${bytesToBase64Url(
          new TextEncoder().encode(endpoint)
        )}`;

  return {
    link: buildShareLink(shareToken),
    assetCount: assets.length,
    totalBytes: envelope.byteLength,
  };
}

function parseCloudShareToken(
  token: string,
  configuredEndpointUrl?: string
): { id: string; rawKey: Uint8Array; endpoint: string } {
  const parts = token.split(".");
  if (parts[0] === "c" && parts.length === 3) {
    const endpoint = resolveShareEndpoint(configuredEndpointUrl);
    if (!endpoint) {
      throw new CloudShareError(
        "Configure your Cloud Share Worker URL in Settings to open this link."
      );
    }
    return { id: parts[1], rawKey: base64UrlToBytes(parts[2]), endpoint };
  }

  if (parts[0] === "c2" && parts.length === 4) {
    const decodedEndpoint = new TextDecoder().decode(base64UrlToBytes(parts[3]));
    const endpoint = validateShareEndpointUrl(decodedEndpoint);
    if (!endpoint) {
      throw new CloudShareError("Invalid Cloud Share endpoint inside link.");
    }
    return { id: parts[1], rawKey: base64UrlToBytes(parts[2]), endpoint };
  }

  throw new CloudShareError("Invalid encrypted share link.");
}

async function restoreLocalMediaPaths(
  doc: ShareDocNode,
  pathByAssetId: Map<string, string>
): Promise<ShareDocNode> {
  const walk = (node: ShareDocNode): ShareDocNode => {
    if (isMediaNodeType(node.type)) {
      const assetId =
        typeof node.attrs?.sharedAssetId === "string"
          ? node.attrs.sharedAssetId
          : "";
      const localPath = assetId ? pathByAssetId.get(assetId) : undefined;
      if (localPath) {
        const nextAttrs = { ...(node.attrs ?? {}) };
        delete nextAttrs.sharedAssetId;
        nextAttrs.sourcePath = localPath;
        nextAttrs.mode = "managed";
        return { ...node, attrs: nextAttrs };
      }
    }

    if (!node.content || node.content.length === 0) return node;
    return { ...node, content: node.content.map(walk) };
  };

  return walk(doc);
}

export async function decodeCloudShareToken(
  token: string,
  configuredEndpointUrl?: string
): Promise<SharePayload> {
  const { id, rawKey, endpoint } = parseCloudShareToken(
    token,
    configuredEndpointUrl
  );

  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id) || rawKey.byteLength !== 32) {
    throw new CloudShareError("Malformed encrypted share token.");
  }

  const response = await fetchWithTimeout(`${endpoint}/shares/${id}`, {
    method: "GET",
  });

  if (response.status === 410) {
    throw new ShareExpiredError("Shared Note", Date.now());
  }
  if (response.status === 404) {
    throw new CloudShareError("Shared note not found or already deleted.");
  }
  if (!response.ok) {
    throw new CloudShareError(`Failed to download shared note (HTTP ${response.status}).`);
  }

  const envelope = new Uint8Array(await response.arrayBuffer());
  if (envelope.byteLength < 28) {
    throw new CloudShareError("Corrupted encrypted share payload.");
  }

  const iv = envelope.subarray(0, 12);
  const ciphertext = envelope.subarray(12);

  let decrypted: Uint8Array;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new Uint8Array(rawKey),
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(iv) },
      key,
      new Uint8Array(ciphertext)
    );
    decrypted = new Uint8Array(plainBuf);
  } catch {
    throw new CloudShareError("Could not decrypt shared note. Link may be incomplete.");
  }

  if (
    decrypted.byteLength < 8 ||
    decrypted[0] !== ARCHIVE_MAGIC[0] ||
    decrypted[1] !== ARCHIVE_MAGIC[1] ||
    decrypted[2] !== ARCHIVE_MAGIC[2] ||
    decrypted[3] !== ARCHIVE_MAGIC[3]
  ) {
    throw new CloudShareError("Invalid Notepad Pro archive header.");
  }

  const metaLen = new DataView(
    decrypted.buffer,
    decrypted.byteOffset,
    decrypted.byteLength
  ).getUint32(4, true);

  if (metaLen === 0 || 8 + metaLen > decrypted.byteLength) {
    throw new CloudShareError("Corrupted archive metadata.");
  }

  const metaSlice = decrypted.subarray(8, 8 + metaLen);
  let metaBytes: Uint8Array;
  // Support compressed metadata (RFC 1951 JSON starts with '{' only when uncompressed)
  if (metaSlice[0] === 0x7b) {
    metaBytes = metaSlice;
  } else {
    metaBytes = await decompressDeflateRaw(metaSlice);
  }

  const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as ArchiveMetadata;
  if (!meta || meta.v !== 2 || !meta.doc || !Array.isArray(meta.assets)) {
    throw new CloudShareError("Invalid shared note metadata.");
  }
  if (meta.exp && Date.now() > meta.exp) {
    throw new ShareExpiredError(meta.title || "Untitled", meta.exp);
  }

  const pathByAssetId = new Map<string, string>();
  let assetOffset = 8 + metaLen;
  for (const asset of meta.assets) {
    const end = assetOffset + asset.byteLength;
    if (asset.byteLength < 0 || end > decrypted.byteLength) {
      throw new CloudShareError("Corrupted media attachment inside archive.");
    }
    const slice = decrypted.subarray(assetOffset, end);
    assetOffset = end;

    const saved = await api.saveSharedMediaBytes(
      asset.ext || "bin",
      new Uint8Array(slice)
    );
    pathByAssetId.set(asset.id, saved.path);
  }

  const restoredDoc = await restoreLocalMediaPaths(meta.doc, pathByAssetId);

  return {
    v: 1,
    title: meta.title || "Shared Note",
    format: meta.format || "npro",
    createdAt: meta.createdAt || Date.now(),
    exp: meta.exp ?? null,
    doc: restoredDoc,
  };
}
