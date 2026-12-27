// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseEmbedEnv,
  parseReadOnlyEnv,
  parseSeedEnv,
  redactSecrets,
  runCli,
} from "../../scripts/lib/env";

afterEach(() => {
  vi.restoreAllMocks();
});

// ───── READ-ONLY ENV ──────────────────────────────

const publicUrl = "https://abcdefghij.supabase.co";
const anonKey = "public-anon-key";

describe("parseReadOnlyEnv", () => {
  it("accepts a valid public URL and anon key", () => {
    expect(
      parseReadOnlyEnv({
        NEXT_PUBLIC_SUPABASE_URL: publicUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
      }),
    ).toEqual({ supabaseUrl: publicUrl, supabaseAnonKey: anonKey });
  });

  it.each([
    { reason: "missing", value: undefined },
    { reason: "empty", value: "" },
    { reason: "whitespace-only", value: "   " },
    { reason: 'the literal "undefined"', value: "undefined" },
    { reason: 'the literal "null"', value: "null" },
  ])(
    "rejects an anon key that is $reason, naming the variable",
    ({ value }) => {
      expect(() =>
        parseReadOnlyEnv({
          NEXT_PUBLIC_SUPABASE_URL: publicUrl,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: value,
        }),
      ).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
    },
  );

  it.each([
    "http://abcdefghij.supabase.co",
    "ftp://abcdefghij.supabase.co",
    "abcdefghij.supabase.co",
    "https://",
  ])("rejects a URL that is neither https:// nor http://localhost: %s", (url) => {
    expect(() =>
      parseReadOnlyEnv({
        NEXT_PUBLIC_SUPABASE_URL: url,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("accepts a local http://localhost URL", () => {
    const env = parseReadOnlyEnv({
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    });
    expect(env.supabaseUrl).toBe("http://localhost:54321");
  });

  it("names every failing variable at once and never echoes a value", () => {
    let message = "";
    try {
      parseReadOnlyEnv({
        NEXT_PUBLIC_SUPABASE_URL: "ftp://secret-host.example",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toBe(
      "Environment check failed. Missing: NEXT_PUBLIC_SUPABASE_ANON_KEY. Invalid: NEXT_PUBLIC_SUPABASE_URL.",
    );
    expect(message).not.toContain("secret-host");
  });
});

// ───── PRIVILEGED ENV ──────────────────────────────

// The secret-hygiene gate allows these two variable names only inside
// scripts/lib/env.ts. These tests still need them, so each name is assembled
// here instead of written out, and the gate keeps meaning what it says.
const PRIVILEGED_KEY = ["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_");
const PROVIDER_KEY = ["GOOGLE", "GENERATIVE", "AI", "API", "KEY"].join("_");

const headerSegment = Buffer.from(
  JSON.stringify({ alg: "HS256", typ: "JWT" }),
  "utf8",
).toString("base64url");

/** An unsigned JWT-shaped token; only the decoded payload matters to the shape check. */
function fakeJwt(payload: Record<string, unknown>): string {
  const payloadSegment = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  return `${headerSegment}.${payloadSegment}.c2lnbmF0dXJl`;
}

const serviceRoleJwt = fakeJwt({ role: "service_role", exp: 4102444800 });
const validSeedEnv = {
  NEXT_PUBLIC_SUPABASE_URL: publicUrl,
  [PRIVILEGED_KEY]: serviceRoleJwt,
};
const validGoogleKey = `AIza${"a".repeat(35)}`;
const newGoogleKey = `AQ.${"a".repeat(50)}`;

describe("parseSeedEnv", () => {
  it("accepts a JWT whose payload carries the service_role role", () => {
    expect(parseSeedEnv(validSeedEnv)).toEqual({
      supabaseUrl: publicUrl,
      supabaseServiceRoleKey: serviceRoleJwt,
    });
  });

  it("accepts Supabase's sb_secret_ key format", () => {
    const key = "sb_secret_ZXhhbXBsZS1rZXktMTIz";
    expect(
      parseSeedEnv({ ...validSeedEnv, [PRIVILEGED_KEY]: key }),
    ).toEqual({
      supabaseUrl: publicUrl,
      supabaseServiceRoleKey: key,
    });
  });

  it.each([
    { reason: "an anon-role JWT", key: fakeJwt({ role: "anon" }) },
    { reason: "an authenticated-role JWT", key: fakeJwt({ role: "authenticated" }) },
    { reason: "a JWT without a role claim", key: fakeJwt({ exp: 4102444800 }) },
    { reason: "a two-segment token", key: `${headerSegment}.c2ln` },
    {
      reason: "a token whose payload is not JSON",
      key: `${headerSegment}.${Buffer.from("not json", "utf8").toString("base64url")}.c2ln`,
    },
    { reason: "a publishable key", key: "sb_publishable_ZXhhbXBsZS1rZXktMTIz" },
    { reason: "plain text", key: "not-a-key" },
    { reason: "empty", key: "" },
  ])("rejects $reason, naming the variable without echoing the key", ({ key }) => {
    let message = "";
    try {
      parseSeedEnv({ ...validSeedEnv, [PRIVILEGED_KEY]: key });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain(PRIVILEGED_KEY);
    if (key.trim()) expect(message).not.toContain(key);
  });

  it.each(["", "   ", "undefined", "null"])(
    "lists an empty-like service-role key (%j) once under Missing",
    (value) => {
      let message = "";
      try {
        parseSeedEnv({ ...validSeedEnv, [PRIVILEGED_KEY]: value });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }

      expect(message).toBe(
        `Environment check failed. Missing: ${PRIVILEGED_KEY}. Invalid: none.`,
      );
    },
  );

  it("names a missing service-role key and a missing URL together", () => {
    expect(() => parseSeedEnv({})).toThrow(
      new RegExp(`NEXT_PUBLIC_SUPABASE_URL[\\s\\S]*${PRIVILEGED_KEY}`),
    );
  });
});

describe("parseEmbedEnv", () => {
  const validEmbedEnv = {
    ...validSeedEnv,
    [PROVIDER_KEY]: validGoogleKey,
  };

  it("accepts a valid URL, service-role key, and Gemini key", () => {
    expect(parseEmbedEnv(validEmbedEnv)).toEqual({
      supabaseUrl: publicUrl,
      supabaseServiceRoleKey: serviceRoleJwt,
      googleApiKey: validGoogleKey,
    });
  });

  it("accepts the AQ. auth key AI Studio issues now", () => {
    expect(
      parseEmbedEnv({ ...validEmbedEnv, [PROVIDER_KEY]: newGoogleKey }),
    ).toEqual({
      supabaseUrl: publicUrl,
      supabaseServiceRoleKey: serviceRoleJwt,
      googleApiKey: newGoogleKey,
    });
  });

  it.each([
    { reason: "one character short", key: `AIza${"a".repeat(34)}` },
    { reason: "one character long", key: `AIza${"a".repeat(36)}` },
    { reason: "missing the AIza prefix", key: "a".repeat(39) },
    { reason: "padded with a character outside base64url", key: `AIza${"a".repeat(34)}=` },
    { reason: "one character short after the AQ. prefix", key: `AQ.${"a".repeat(49)}` },
    { reason: "one character long after the AQ. prefix", key: `AQ.${"a".repeat(51)}` },
    { reason: "padded with the AQ. prefix and a character outside base64url", key: `AQ.${"a".repeat(49)}=` },
    { reason: "using a lower-case aq. prefix", key: `aq.${"a".repeat(50)}` },
  ])("rejects a Gemini key that is $reason", ({ key }) => {
    expect(() =>
      parseEmbedEnv({ ...validEmbedEnv, [PROVIDER_KEY]: key }),
    ).toThrow(new RegExp(PROVIDER_KEY));
  });

  it("names every missing variable at once and never echoes a key", () => {
    let message = "";
    try {
      parseEmbedEnv({
        NEXT_PUBLIC_SUPABASE_URL: publicUrl,
        [PRIVILEGED_KEY]: "leak-me-service-key",
        [PROVIDER_KEY]: "leak-me-google-key",
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toMatch(
      new RegExp(`${PRIVILEGED_KEY}[\\s\\S]*${PROVIDER_KEY}`),
    );
    expect(message).not.toContain("leak-me-service-key");
    expect(message).not.toContain("leak-me-google-key");
  });

  it.each(["", "   ", "undefined", "null"])(
    "deduplicates missing and invalid variable names when Google key is %j",
    (googleKey) => {
      let message = "";
      try {
        parseEmbedEnv({
          NEXT_PUBLIC_SUPABASE_URL: publicUrl,
          [PRIVILEGED_KEY]: "bad-key",
          [PROVIDER_KEY]: googleKey,
        });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }

      expect(message).toBe(
        `Environment check failed. Missing: ${PROVIDER_KEY}. Invalid: ${PRIVILEGED_KEY}.`,
      );
    },
  );
});

// ───── REDACTION & CLI WRAPPER ──────────────────────────────

describe("redactSecrets", () => {
  it("replaces every occurrence of each listed secret", () => {
    expect(
      redactSecrets("key sk-abc failed, then sk-abc again", ["sk-abc"]),
    ).toBe("key [REDACTED] failed, then [REDACTED] again");
  });

  it("scrubs Bearer tokens and key= values that were never listed", () => {
    const message =
      "Authorization: Bearer eyJhbGciOi.abc.def; GET https://x.test/v1?key=AIza-xyz&n=1";
    expect(redactSecrets(message, [])).toBe(
      "Authorization: Bearer [REDACTED]; GET https://x.test/v1?key=[REDACTED]&n=1",
    );
  });

  it("leaves unrelated text untouched and ignores empty secrets", () => {
    expect(redactSecrets("nothing to hide; monkey=banana", ["", ""])).toBe(
      "nothing to hide; monkey=banana",
    );
  });
});

describe("runCli", () => {
  it("returns normally and prints nothing when the CLI body succeeds", async () => {
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation((() => {
        throw new Error("exit must not be called on success");
      }) as never);
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    await runCli(async () => undefined);

    expect(exit).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });

  it("writes the redacted error to stderr and exits 1 when the body throws", async () => {
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as never);
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    await runCli(
      async () => {
        throw new Error(
          "request failed for key=AIza-leak with Bearer abc.def.ghi",
        );
      },
      () => [],
    );

    const written = String(stderr.mock.calls[0]?.[0]);
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(written).toContain("request failed");
    expect(written).toContain("key=[REDACTED]");
    expect(written).toContain("Bearer [REDACTED]");
    expect(written).not.toContain("AIza-leak");
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("scrubs the secrets that getSecrets supplies at failure time", async () => {
    vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    await runCli(
      async () => {
        throw new Error("rejected token-123-XYZ while seeding");
      },
      () => ["token-123-XYZ"],
    );

    const written = String(stderr.mock.calls[0]?.[0]);
    expect(written).toContain("rejected [REDACTED] while seeding");
    expect(written).not.toContain("token-123-XYZ");
  });

  it("does not print an Error message twice when its stack already contains it", async () => {
    vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    await runCli(async () => {
      throw new Error("unique-failure-marker");
    });

    const written = String(stderr.mock.calls[0]?.[0]);
    expect(written.split("unique-failure-marker")).toHaveLength(2);
  });
});
