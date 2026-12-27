import type {
  IFinderErrorResponse,
  IFinderRequest,
  TFinderErrorCode,
} from "@/definitions";
import { MAX_BODY_BYTES } from "@/constants/dhikr-finder";
import { finderRequestSchema } from "@/schemas/dhikr-finder";

// ───── CONSTANTS & ERROR CATALOG ──────────────────────────────

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_REQUESTS = 10;
export const MAX_RATE_LIMIT_BUCKETS = 5_000;

interface IErrorDescriptor {
  status: number;
  message: string;
}

const ERROR_CATALOG: Readonly<Record<TFinderErrorCode, IErrorDescriptor>> = {
  method_not_allowed: {
    status: 405,
    message: "Only POST requests are supported.",
  },
  rate_limited: {
    status: 429,
    message: "Too many requests. Please try again later.",
  },
  forbidden_origin: {
    status: 403,
    message: "Cross-origin requests are not allowed.",
  },
  unsupported_media_type: {
    status: 415,
    message: "Content-Type must be application/json.",
  },
  payload_too_large: {
    status: 413,
    message: "Request body exceeds the 4 KB limit.",
  },
  invalid_input: {
    status: 400,
    message: "Request body is invalid.",
  },
  service_unavailable: {
    status: 503,
    message: "The dhikr database is temporarily unavailable.",
  },
  internal_error: {
    status: 500,
    message: "An unexpected error occurred.",
  },
};

export interface IBuildErrorResponseOptions {
  extraHeaders?: HeadersInit;
  omitBody?: boolean;
}

export function buildErrorResponse(
  code: TFinderErrorCode,
  options?: IBuildErrorResponseOptions,
): Response {
  const { status, message } = ERROR_CATALOG[code];
  const headers = new Headers(options?.extraHeaders);
  headers.set("Cache-Control", "no-store");
  headers.set("Content-Type", "application/json");

  if (options?.omitBody) {
    return new Response(null, { status, headers });
  }

  const body: IFinderErrorResponse = { error: { code, message } };
  return new Response(JSON.stringify(body), { status, headers });
}

// ───── BOUNDED LRU RATE LIMITER ──────────────────────────────

export interface IRateLimitConfig {
  windowMs?: number;
  maxRequests?: number;
  maxBuckets?: number;
}

export interface IRateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface IRateLimiter {
  check(key: string, nowMs?: number): IRateLimitCheckResult;
  size(): number;
}

export function createRateLimiter(config?: IRateLimitConfig): IRateLimiter {
  const windowMs = config?.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const maxRequests = config?.maxRequests ?? RATE_LIMIT_MAX_REQUESTS;
  const maxBuckets = config?.maxBuckets ?? MAX_RATE_LIMIT_BUCKETS;
  const buckets = new Map<string, number[]>();

  const prune = (timestamps: number[], cutoff: number): number[] => {
    let firstValid = 0;
    while (firstValid < timestamps.length && timestamps[firstValid] <= cutoff) {
      firstValid += 1;
    }
    return firstValid === 0 ? timestamps : timestamps.slice(firstValid);
  };

  const sweepExpired = (cutoff: number): void => {
    for (const [key, timestamps] of buckets) {
      const active = prune(timestamps, cutoff);
      if (active.length === 0) {
        buckets.delete(key);
      } else if (active.length !== timestamps.length) {
        buckets.set(key, active);
      }
    }
  };

  return {
    check(key: string, nowMs: number = Date.now()): IRateLimitCheckResult {
      const cutoff = nowMs - windowMs;
      const existing = buckets.get(key);
      let active = existing ? prune(existing, cutoff) : [];

      if (existing !== undefined) {
        // Re-insert to maintain LRU order in Map.
        buckets.delete(key);
      } else if (buckets.size >= maxBuckets) {
        sweepExpired(cutoff);
        if (buckets.size >= maxBuckets) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) {
            buckets.delete(oldestKey);
          }
        }
      }

      if (active.length >= maxRequests) {
        buckets.set(key, active);
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((active[0] + windowMs - nowMs) / 1000),
        );
        return { allowed: false, retryAfterSeconds };
      }

      active = [...active, nowMs];
      buckets.set(key, active);
      return { allowed: true, retryAfterSeconds: 0 };
    },
    size(): number {
      return buckets.size;
    },
  };
}

// shortcut: in-process rolling window is best-effort per warm instance; pair with Vercel WAF edge rule in production.
const defaultRateLimiter = createRateLimiter();

// ───── HEADER & ORIGIN HELPERS ──────────────────────────────

function firstHeaderHop(value: string | null): string {
  if (!value) return "";
  return value.split(",", 1)[0].trim();
}

export function getClientKey(request: Request): string {
  const forwarded = firstHeaderHop(request.headers.get("x-forwarded-for"));
  if (forwarded) return forwarded;
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

const VALID_FORWARDED_HOST_REGEX =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

// Vercel Edge overwrites forwarded headers in production; reject malformed host values and fall back to request.url.
export function resolveExpectedOrigin(request: Request): string {
  const proto = firstHeaderHop(
    request.headers.get("x-forwarded-proto"),
  ).toLowerCase();
  const host = firstHeaderHop(request.headers.get("x-forwarded-host"));

  if (
    (proto === "http" || proto === "https") &&
    VALID_FORWARDED_HOST_REGEX.test(host)
  ) {
    try {
      const parsed = new URL(`${proto}://${host}`);
      if (
        parsed.username === "" &&
        parsed.password === "" &&
        parsed.search === "" &&
        parsed.hash === "" &&
        parsed.pathname === "/"
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall through to request.url origin below.
    }
  }

  return new URL(request.url).origin;
}

export function checkOrigin(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  if (originHeader === null) {
    return true;
  }
  const trimmed = originHeader.trim();
  if (trimmed === "" || trimmed.toLowerCase() === "null") {
    return false;
  }

  try {
    return new URL(trimmed).origin === resolveExpectedOrigin(request);
  } catch {
    return false;
  }
}

export function isJsonContentType(request: Request): boolean {
  const raw = request.headers.get("content-type");
  if (!raw) return false;
  const mediaType = raw.split(";", 1)[0].trim().toLowerCase();
  return mediaType === "application/json";
}

// ───── BOUNDED STREAMING BODY READER ──────────────────────────────

type TReadBodyResult =
  | { ok: true; text: string }
  | { ok: false; reason: "too_large" | "invalid_encoding" };

export async function readBoundedUtf8Body(
  request: Request,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<TReadBodyResult> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  if (!request.body) {
    return { ok: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    return { ok: true, text: decoder.decode(combined) };
  } catch {
    return { ok: false, reason: "invalid_encoding" };
  }
}

// ───── PRE-EXECUTION GUARD PIPELINE ──────────────────────────────

export interface IGuardDeps {
  rateLimiter?: IRateLimiter;
  nowMs?: number;
}

export type TGuardResult =
  | { ok: true; data: IFinderRequest }
  | { ok: false; response: Response };

/**
 * Enforces strict precedence before any AI or database call:
 * 405 -> 429 -> 403 -> 415 -> 413 -> 400.
 */
export async function runPreExecutionGuards(
  request: Request,
  deps?: IGuardDeps,
): Promise<TGuardResult> {
  const method = request.method.toUpperCase();

  // 1. 405 Method Not Allowed
  if (method !== "POST") {
    return {
      ok: false,
      response: buildErrorResponse("method_not_allowed", {
        extraHeaders: { Allow: "POST" },
        omitBody: method === "HEAD",
      }),
    };
  }

  // 2. 429 Rate Limited (counts rejected POSTs as well)
  const rateLimiter = deps?.rateLimiter ?? defaultRateLimiter;
  const rateResult = rateLimiter.check(getClientKey(request), deps?.nowMs);
  if (!rateResult.allowed) {
    return {
      ok: false,
      response: buildErrorResponse("rate_limited", {
        extraHeaders: { "Retry-After": String(rateResult.retryAfterSeconds) },
      }),
    };
  }

  // 3. 403 Forbidden Origin (fail closed)
  if (!checkOrigin(request)) {
    return { ok: false, response: buildErrorResponse("forbidden_origin") };
  }

  // 4. 415 Unsupported Media Type
  if (!isJsonContentType(request)) {
    return {
      ok: false,
      response: buildErrorResponse("unsupported_media_type"),
    };
  }

  // 5. 413 Payload Too Large (streaming byte cap)
  const bodyResult = await readBoundedUtf8Body(request, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return {
      ok: false,
      response: buildErrorResponse(
        bodyResult.reason === "too_large"
          ? "payload_too_large"
          : "invalid_input",
      ),
    };
  }

  // 6. 400 Invalid Input (JSON syntax + strict schema + normalization bounds)
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return { ok: false, response: buildErrorResponse("invalid_input") };
  }

  const parsedRequest = finderRequestSchema.safeParse(parsedJson);
  if (!parsedRequest.success) {
    return { ok: false, response: buildErrorResponse("invalid_input") };
  }

  return { ok: true, data: parsedRequest.data };
}
