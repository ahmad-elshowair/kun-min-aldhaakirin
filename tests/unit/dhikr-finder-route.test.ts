// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IFinderResponse } from "@/definitions";
import { MAX_BODY_BYTES } from "@/constants/dhikr-finder";
import {
  createRateLimiter,
  runPreExecutionGuards,
} from "@/lib/dhikr-finder/guards";

// ───── MOCK PIPELINE ──────────────────────────────

const mockRunDhikrFinder = vi.fn();

vi.mock("@/lib/dhikr-finder/pipeline", () => ({
  runDhikrFinder: (...args: unknown[]) => mockRunDhikrFinder(...args),
}));

import {
  DELETE,
  GET,
  HEAD,
  OPTIONS,
  PATCH,
  POST,
  PUT,
  maxDuration,
  runtime,
} from "@/app/api/dhikr-finder/route";

// ───── FIXTURES ──────────────────────────────

const APP_ORIGIN = "https://adhkar.example";
const ROUTE_URL = `${APP_ORIGIN}/api/dhikr-finder`;

const OK_RESPONSE: IFinderResponse = {
  status: "ok",
  mode: "grounded",
  fallback: false,
  fallbackReason: null,
  replyLanguage: "en",
  notices: [],
  suggestions: [],
};

function makeJsonPost(
  body: string | ReadableStream<Uint8Array>,
  headers?: Record<string, string>,
  url: string = ROUTE_URL,
): Request {
  const init: RequestInit & { duplex?: "half" } = {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.1",
      ...headers,
    },
    body,
  };
  if (typeof body !== "string") {
    init.duplex = "half";
  }
  return new Request(url, init);
}

function assertCommonSecurityHeaders(response: Response): void {
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
  expect(response.headers.get("access-control-allow-methods")).toBeNull();
  expect(response.headers.get("access-control-allow-headers")).toBeNull();
}

let ipCounter = 1;
function uniqueIp(): string {
  ipCounter += 1;
  return `198.51.100.${ipCounter % 250}`;
}

beforeEach(() => {
  mockRunDhikrFinder.mockReset();
  vi.restoreAllMocks();
});

// ───── ROUTE CONFIG & EXPLICIT 405 HANDLERS ──────────────────────────────

describe("route config & explicit 405 handlers", () => {
  it("exports nodejs runtime and maxDuration = 15", () => {
    expect(runtime).toBe("nodejs");
    expect(maxDuration).toBe(15);
  });

  it.each([
    { name: "GET", handler: GET, emptyBody: false },
    { name: "PUT", handler: PUT, emptyBody: false },
    { name: "PATCH", handler: PATCH, emptyBody: false },
    { name: "DELETE", handler: DELETE, emptyBody: false },
    { name: "HEAD", handler: HEAD, emptyBody: true },
    { name: "OPTIONS", handler: OPTIONS, emptyBody: false },
  ])("$name returns 405 with Allow: POST and no-store", async ({ handler, emptyBody }) => {
    const response = handler();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    assertCommonSecurityHeaders(response);

    if (emptyBody) {
      expect(await response.text()).toBe("");
    } else {
      const json = await response.json();
      expect(json).toEqual({
        error: {
          code: "method_not_allowed",
          message: "Only POST requests are supported.",
        },
      });
    }
    expect(mockRunDhikrFinder).not.toHaveBeenCalled();
  });
});

// ───── STRICT GUARD PRECEDENCE (405 -> 429 -> 403 -> 415 -> 413 -> 400) ─────────

describe("runPreExecutionGuards — strict precedence", () => {
  it("returns 405 before 429 even when rate limit is exhausted", async () => {
    const limiter = createRateLimiter({ maxRequests: 1, windowMs: 60_000 });
    limiter.check("203.0.113.9", 1000);

    const req = new Request(ROUTE_URL, {
      method: "GET",
      headers: {
        "x-forwarded-for": "203.0.113.9",
        origin: "https://evil.example",
      },
    });
    const result = await runPreExecutionGuards(req, {
      rateLimiter: limiter,
      nowMs: 1000,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(405);
    expect(result.response.headers.get("allow")).toBe("POST");
  });

  it("returns 429 before 403, 415, 413, and 400", async () => {
    const limiter = createRateLimiter({ maxRequests: 1, windowMs: 60_000 });
    limiter.check("203.0.113.10", 1000);

    const req = makeJsonPost("not-json", {
      "x-forwarded-for": "203.0.113.10",
      origin: "https://evil.example",
      "content-type": "text/plain",
      "content-length": "9999",
    });
    const result = await runPreExecutionGuards(req, {
      rateLimiter: limiter,
      nowMs: 1500,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(429);
    const retryAfter = result.response.headers.get("retry-after");
    expect(retryAfter).toMatch(/^\d+$/);
    expect(Number(retryAfter)).toBe(60);
    assertCommonSecurityHeaders(result.response);
  });

  it("returns 403 before 415, 413, and 400", async () => {
    const req = makeJsonPost("not-json", {
      "x-forwarded-for": uniqueIp(),
      origin: "https://evil.example",
      "content-type": "text/plain",
      "content-length": "9999",
    });
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(403);
  });

  it("returns 415 before 413 and 400", async () => {
    const req = makeJsonPost("not-json", {
      "x-forwarded-for": uniqueIp(),
      "content-type": "text/plain",
      "content-length": "9999",
    });
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(415);
  });

  it("returns 413 before 400", async () => {
    const req = makeJsonPost("not-json", {
      "x-forwarded-for": uniqueIp(),
      "content-length": String(MAX_BODY_BYTES + 1),
    });
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(413);
  });
});

// ───── RATE LIMITER: REJECTED POSTS & LRU EVICTION ──────────────────────────────

describe("createRateLimiter", () => {
  it("counts rejected POSTs toward the 10 req / 60s window", async () => {
    const limiter = createRateLimiter({ maxRequests: 2, windowMs: 60_000 });
    const ip = "198.51.100.77";

    const bad1 = await runPreExecutionGuards(
      makeJsonPost("invalid", { "x-forwarded-for": ip }),
      { rateLimiter: limiter, nowMs: 1000 },
    );
    expect(bad1.ok).toBe(false);
    if (!bad1.ok) expect(bad1.response.status).toBe(400);

    const bad2 = await runPreExecutionGuards(
      makeJsonPost("{}", {
        "x-forwarded-for": ip,
        "content-type": "text/plain",
      }),
      { rateLimiter: limiter, nowMs: 2000 },
    );
    expect(bad2.ok).toBe(false);
    if (!bad2.ok) expect(bad2.response.status).toBe(415);

    const limited = await runPreExecutionGuards(
      makeJsonPost(JSON.stringify({ query: "hello", language: "en" }), {
        "x-forwarded-for": ip,
      }),
      { rateLimiter: limiter, nowMs: 3000 },
    );
    expect(limited.ok).toBe(false);
    if (!limited.ok) expect(limited.response.status).toBe(429);
  });

  it("bounds memory to maxBuckets using LRU eviction", () => {
    const limiter = createRateLimiter({
      maxRequests: 10,
      windowMs: 60_000,
      maxBuckets: 5_000,
    });

    for (let i = 0; i < 5_000; i += 1) {
      limiter.check(`ip-${i}`, 1000);
    }
    expect(limiter.size()).toBe(5_000);

    // Adding one more stays capped at 5_000.
    limiter.check("ip-5000", 1000);
    expect(limiter.size()).toBe(5_000);
  });
});

// ───── ORIGIN, CONTENT-TYPE, BODY CAP & INPUT VALIDATION ────────────────────────

describe("origin, content-type, streaming body cap, and schema checks", () => {
  it.each([
    { label: "null origin", origin: "null" },
    { label: "malformed origin", origin: "not-a-url" },
    { label: "cross-origin", origin: "https://attacker.example" },
    { label: "different port", origin: `${APP_ORIGIN}:8443` },
  ])("fails closed with 403 for $label", async ({ origin }) => {
    const req = makeJsonPost(
      JSON.stringify({ query: "travel anxiety", language: "en" }),
      { "x-forwarded-for": uniqueIp(), origin },
    );
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(403);
  });

  it("accepts matching proxied origin via first hop of x-forwarded-proto/host", async () => {
    const req = makeJsonPost(
      JSON.stringify({ query: "travel anxiety", language: "en" }),
      {
        "x-forwarded-for": uniqueIp(),
        origin: "https://kun.example.com",
        "x-forwarded-proto": "https, http",
        "x-forwarded-host": "kun.example.com, internal.local",
      },
      "http://localhost:3000/api/dhikr-finder",
    );
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });
    expect(result.ok).toBe(true);
  });

  it.each([
    { label: "fragment injection", forwardedHost: "evil.example#app.com" },
    { label: "userinfo injection", forwardedHost: "evil.example@app.com" },
    { label: "query injection", forwardedHost: "evil.example?x=1" },
    { label: "path injection", forwardedHost: "evil.example/path" },
  ])(
    "ignores malformed x-forwarded-host ($label) and fails closed with 403",
    async ({ forwardedHost }) => {
      const req = makeJsonPost(
        JSON.stringify({ query: "travel anxiety", language: "en" }),
        {
          "x-forwarded-for": uniqueIp(),
          origin: "https://evil.example",
          "x-forwarded-proto": "https",
          "x-forwarded-host": forwardedHost,
        },
        "http://localhost:3000/api/dhikr-finder",
      );
      const result = await runPreExecutionGuards(req, {
        rateLimiter: createRateLimiter(),
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.response.status).toBe(403);
    },
  );

  it("accepts application/json with charset parameter", async () => {
    const req = makeJsonPost(
      JSON.stringify({ query: "travel anxiety", language: "en" }),
      {
        "x-forwarded-for": uniqueIp(),
        "content-type": "application/json; charset=utf-8",
      },
    );
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });
    expect(result.ok).toBe(true);
  });

  it("cancels streaming body reader at byte 4097 even when Content-Length is spoofed low", async () => {
    let cancelCalled = false;
    let chunksPulled = 0;
    const chunk = new Uint8Array(1024).fill(97); // "a"

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(chunk);
        if (chunksPulled >= 10) {
          controller.close();
        }
      },
      cancel() {
        cancelCalled = true;
      },
    });

    const req = makeJsonPost(stream, {
      "x-forwarded-for": uniqueIp(),
      "content-length": "10", // spoofed below 4096
    });
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(413);
    }
    expect(cancelCalled).toBe(true);
    // 5 chunks of 1024 bytes crosses 4096; never reads all 10.
    expect(chunksPulled).toBe(5);
  });

  it.each([
    { label: "malformed JSON", body: "{bad" },
    {
      label: "extra field",
      body: JSON.stringify({ query: "anxiety", language: "en", extra: 1 }),
    },
    {
      label: "invalid language",
      body: JSON.stringify({ query: "anxiety", language: "fr" }),
    },
    {
      label: "too short after normalization",
      body: JSON.stringify({ query: " a \u200B ", language: "en" }),
    },
    {
      label: "too long (> 300 code points)",
      body: JSON.stringify({ query: "a".repeat(301), language: "en" }),
    },
    {
      label: "no Unicode letter",
      body: JSON.stringify({ query: "12345 !?", language: "en" }),
    },
  ])("rejects $label with 400 invalid_input", async ({ body }) => {
    const req = makeJsonPost(body, { "x-forwarded-for": uniqueIp() });
    const result = await runPreExecutionGuards(req, {
      rateLimiter: createRateLimiter(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      const json = await result.response.json();
      expect(json.error.code).toBe("invalid_input");
    }
  });
});

// ───── POST HANDLER: 200, 503, 500 & LOG REDACTION ──────────────────────────────

describe("POST /api/dhikr-finder", () => {
  it("returns 200 JSON with no-store, zero cookies, zero CORS headers", async () => {
    mockRunDhikrFinder.mockResolvedValue({
      ok: true,
      response: OK_RESPONSE,
      logEvent: { event: "dhikr_finder_request", httpStatus: 200, totalMs: 12 },
    });

    const response = await POST(
      makeJsonPost(
        JSON.stringify({ query: "feeling anxious", language: "en" }),
        { "x-forwarded-for": uniqueIp() },
      ),
    );

    expect(response.status).toBe(200);
    assertCommonSecurityHeaders(response);
    expect(await response.json()).toEqual(OK_RESPONSE);
    expect(mockRunDhikrFinder).toHaveBeenCalledTimes(1);
  });

  it("returns 503 service_unavailable when pipeline reports DB failure", async () => {
    mockRunDhikrFinder.mockResolvedValue({
      ok: false,
      error: "service_unavailable",
      logEvent: { event: "dhikr_finder_request", httpStatus: 503, totalMs: 10 },
    });

    const response = await POST(
      makeJsonPost(
        JSON.stringify({ query: "feeling anxious", language: "en" }),
        { "x-forwarded-for": uniqueIp() },
      ),
    );

    expect(response.status).toBe(503);
    assertCommonSecurityHeaders(response);
    expect(await response.json()).toEqual({
      error: {
        code: "service_unavailable",
        message: "The dhikr database is temporarily unavailable.",
      },
    });
  });

  it("catches unexpected errors as 500 internal_error without leaking secrets or query", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const secretSentinel = "AIza" + "Z".repeat(35);
    const querySentinel = "sensitive-private-situation-query";
    const ipSentinel = "203.0.113.222";

    mockRunDhikrFinder.mockRejectedValue(
      new Error(`boom ${secretSentinel} ${querySentinel}`),
    );

    const response = await POST(
      makeJsonPost(
        JSON.stringify({ query: querySentinel, language: "en" }),
        { "x-forwarded-for": ipSentinel },
      ),
    );

    expect(response.status).toBe(500);
    assertCommonSecurityHeaders(response);
    const text = await response.text();
    expect(text).not.toContain(secretSentinel);
    expect(text).not.toContain(querySentinel);
    expect(JSON.parse(text)).toEqual({
      error: {
        code: "internal_error",
        message: "An unexpected error occurred.",
      },
    });

    const logged = infoSpy.mock.calls.flat().join(" ");
    expect(logged).not.toContain(secretSentinel);
    expect(logged).not.toContain(querySentinel);
    expect(logged).not.toContain(ipSentinel);
    expect(logged).toContain('"httpStatus":500');
  });

  it("emits metadata-only logs on rejected requests (never echoes query or IP)", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const querySentinel = "private-rejected-query-text";
    const ipSentinel = "203.0.113.199";

    const response = await POST(
      makeJsonPost(
        JSON.stringify({ query: querySentinel, language: "invalid" }),
        { "x-forwarded-for": ipSentinel },
      ),
    );

    expect(response.status).toBe(400);
    expect(mockRunDhikrFinder).not.toHaveBeenCalled();

    const logged = infoSpy.mock.calls.flat().join(" ");
    expect(logged).not.toContain(querySentinel);
    expect(logged).not.toContain(ipSentinel);
    expect(logged).toContain('"httpStatus":400');
  });
});
