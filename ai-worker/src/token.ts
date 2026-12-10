// Install tokens: v1.<kid>.<installId>.<issuedAtSeconds>.<HMAC-SHA256 signature>
// No Cloudflare imports, so it can be unit-tested in Node.

const encoder = new TextEncoder();
const TOKEN_RE = /^v1\.([A-Za-z0-9]{1,16})\.([A-Za-z0-9_-]{22})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/;
const MAX_TOKEN_LENGTH = 200;

export interface TokenSecret {
  kid: string;
  secret: string;
}

export function toB64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Parses "k2:secret,k1:secret". The first entry signs new tokens; all entries verify. */
export function parseTokenSecrets(raw: string | undefined): TokenSecret[] {
  if (!raw) return [];
  const out: TokenSecret[] = [];
  for (const part of raw.split(",")) {
    const entry = part.trim();
    const sep = entry.indexOf(":");
    if (sep <= 0) continue;
    const kid = entry.slice(0, sep);
    const secret = entry.slice(sep + 1);
    if (/^[A-Za-z0-9]{1,16}$/.test(kid) && secret.length >= 32) out.push({ kid, secret });
  }
  return out;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"]
    );
    keyCache.set(secret, key);
  }
  return key;
}

export async function issueToken(
  secrets: TokenSecret[],
  now: number
): Promise<{ token: string; installId: string }> {
  const active = secrets[0];
  if (!active) throw new Error("No install token secret configured");
  const idBytes = new Uint8Array(16);
  crypto.getRandomValues(idBytes);
  const installId = toB64Url(idBytes);
  const payload = `v1.${active.kid}.${installId}.${Math.floor(now / 1000)}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", await hmacKey(active.secret), encoder.encode(payload))
  );
  return { token: `${payload}.${toB64Url(sig)}`, installId };
}

/** Returns the installId when the token is authentic, otherwise null. Uses constant-time verification. */
export async function verifyToken(secrets: TokenSecret[], token: string): Promise<string | null> {
  if (token.length > MAX_TOKEN_LENGTH) return null;
  const match = TOKEN_RE.exec(token);
  if (!match) return null;
  const [, kid, installId, , sigPart] = match;
  const secret = secrets.find((s) => s.kid === kid);
  if (!secret) return null;
  const sig = fromB64Url(sigPart);
  if (!sig || sig.length !== 32) return null;
  const payload = token.slice(0, token.length - sigPart.length - 1);
  const ok = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret.secret),
    sig,
    encoder.encode(payload)
  );
  return ok ? installId : null;
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/** Keyed hash, used so raw IP addresses are never stored. */
export async function keyedHash(secret: string, value: string): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(value)));
  return toHex(sig).slice(0, 32);
}

/** Short, non-reversible identifier for an API key, used for cooldown bookkeeping. */
export async function fingerprint(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return toHex(digest).slice(0, 16);
}
