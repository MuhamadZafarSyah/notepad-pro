export interface Env {
  SHARES_BUCKET: R2Bucket;
  SHARE_UPLOAD_TOKEN?: string;
}

interface R2ListedObject {
  key: string;
  uploaded?: Date;
  customMetadata?: Record<string, string>;
}

interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | ReadableStream | string,
    options?: {
      httpMetadata?: { contentType?: string };
      customMetadata?: Record<string, string>;
    }
  ): Promise<unknown>;
  get(key: string): Promise<{
    body: ReadableStream;
    customMetadata?: Record<string, string>;
  } | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: {
    include?: ("httpMetadata" | "customMetadata")[];
    limit?: number;
    cursor?: string;
  }): Promise<{
    objects: R2ListedObject[];
    truncated: boolean;
    cursor?: string;
  }>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const MAX_PAYLOAD_BYTES = 52_428_800; // 50 MiB
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days hard cap

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Share-Exp",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function generateShareId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "GET" && (path === "/" || path === "/health")) {
      return jsonResponse({ ok: true, service: "notepad-pro-share" });
    }

    if (request.method === "POST" && path === "/shares") {
      const requiredToken = env.SHARE_UPLOAD_TOKEN?.trim();
      if (requiredToken) {
        const auth = request.headers.get("Authorization") ?? "";
        const provided = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
        if (!provided || !constantTimeEqual(provided, requiredToken)) {
          return jsonResponse({ error: "Unauthorized upload token." }, 401);
        }
      }

      const declaredLen = Number(request.headers.get("Content-Length") || "0");
      if (Number.isFinite(declaredLen) && declaredLen > MAX_PAYLOAD_BYTES) {
        return jsonResponse({ error: "Encrypted share exceeds 50 MiB limit." }, 413);
      }

      const body = await request.arrayBuffer();
      if (body.byteLength === 0) {
        return jsonResponse({ error: "Empty share payload." }, 400);
      }
      if (body.byteLength > MAX_PAYLOAD_BYTES) {
        return jsonResponse({ error: "Encrypted share exceeds 50 MiB limit." }, 413);
      }

      const now = Date.now();
      const expRaw = request.headers.get("X-Share-Exp");
      const expNum = expRaw ? Number(expRaw) : NaN;
      const requestedExp =
        Number.isFinite(expNum) && expNum > now ? Math.floor(expNum) : now + DEFAULT_TTL_MS;
      const expiresAt = Math.min(requestedExp, now + MAX_TTL_MS);

      const id = generateShareId();
      await env.SHARES_BUCKET.put(id, body, {
        httpMetadata: { contentType: "application/octet-stream" },
        customMetadata: { expiresAt: String(expiresAt) },
      });

      return jsonResponse({ id, expiresAt }, 201);
    }

    if (request.method === "GET") {
      const match = path.match(/^\/shares\/([A-Za-z0-9_-]{8,64})$/);
      if (!match) {
        return jsonResponse({ error: "Not found." }, 404);
      }

      const id = match[1];
      const object = await env.SHARES_BUCKET.get(id);
      if (!object) {
        return jsonResponse({ error: "Share link not found or deleted." }, 404);
      }

      const expRaw = object.customMetadata?.expiresAt;
      const expNum = expRaw ? Number(expRaw) : NaN;
      if (Number.isFinite(expNum) && expNum > 0 && Date.now() > expNum) {
        ctx.waitUntil(env.SHARES_BUCKET.delete(id));
        return jsonResponse({ error: "Share link has expired." }, 410);
      }

      return new Response(object.body, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/octet-stream",
          "Cache-Control": "no-store",
        },
      });
    }

    return jsonResponse({ error: "Method not allowed." }, 405);
  },

  async scheduled(
    _controller: unknown,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    const cleanup = async () => {
      const now = Date.now();
      let cursor: string | undefined;

      do {
        const listed = await env.SHARES_BUCKET.list({
          include: ["customMetadata"],
          limit: 1000,
          cursor,
        });

        const expiredKeys: string[] = [];
        for (const obj of listed.objects) {
          const expRaw = obj.customMetadata?.expiresAt;
          const expNum = expRaw ? Number(expRaw) : NaN;
          const fallbackExp = obj.uploaded ? obj.uploaded.getTime() + MAX_TTL_MS : 0;
          const effectiveExp = Number.isFinite(expNum) && expNum > 0 ? expNum : fallbackExp;
          if (effectiveExp > 0 && now > effectiveExp) {
            expiredKeys.push(obj.key);
          }
        }

        if (expiredKeys.length > 0) {
          await env.SHARES_BUCKET.delete(expiredKeys);
        }

        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);
    };

    ctx.waitUntil(cleanup());
  },
};
