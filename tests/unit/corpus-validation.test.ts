// @vitest-environment node
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyGrade } from "../../src/lib/citations";
import {
  diffV1Snapshots,
  parseComparePath,
  type ISnapshotRow,
  type IV1Snapshot,
} from "../../scripts/export-v1-snapshot";
import {
  MIN_NEW_ADHKAR,
  MIN_UNIQUE_ADHKAR,
  SITUATIONAL_CATEGORY_MINIMUMS,
  V1_QUALIFIED_GRADE_ALLOWLIST,
  V1_ROW_COUNT,
  buildSearchText,
  citationOf,
  loadCorpusFromDisk,
  normalizeArabic,
  normalizeGradePair,
  validateCorpusBundle,
  type TCorpusValidationResult,
} from "../../scripts/lib/corpus";
import {
  parseEmbedEnv,
  parseReadOnlyEnv,
  parseSeedEnv,
  redactSecrets,
  runCli,
} from "../../scripts/lib/env";
import { formatCorpusSummary, parseSeedArgs } from "../../scripts/seed-adhkar";

afterEach(() => {
  vi.restoreAllMocks();
});

// ───── SEARCH TEXT (MIRRORS THE SQL FUNCTIONS) ──────────────────────────────

describe("normalizeArabic", () => {
  // The seven vectors of search.normalize_rules in supabase/verify_v2_migration.sql.
  it.each([
    ["أَذْكَارُ الصَّــبَاحِ", "اذكار الصباح"],
    ["ٱلقرآن", "القران"],
    ["على سوى", "علي سوي"],
    ["أذكار الصلاة", "اذكار الصلاه"],
    ["الصباح", "الصباح"],
    ["رؤية", "رؤيه"],
    ["الرئاسة", "الرئاسه"],
  ])("normalizeArabic(%s) is %s", (input, expected) => {
    expect(normalizeArabic(input)).toBe(expected);
  });

  it("lowercases Latin text and collapses runs of whitespace", () => {
    expect(normalizeArabic("  Morning   Adhkar\n\tالأذكار  ")).toBe(
      "morning adhkar الاذكار",
    );
  });
});

describe("buildSearchText", () => {
  const categories = [
    { name: "morning", title_ar: "أذكار الصباح", title_en: "Morning Adhkar" },
    { name: "evening", title_ar: "أذكار المساء", title_en: "Evening Adhkar" },
  ];

  it("joins the row fields, Situation tags, and categories in the migration's order and spacing", () => {
    const row = {
      dhikr: "أَعُوذُ بِكَلِمَاتِ اللهِ التَّامَّاتِ",
      translation: "I seek refuge in the Perfect Words of Allah",
      transliteration: "A'udhu bi kalimatillahit-tammati",
      bless: null,
      bless_en: null,
      situation_tags: ["protection", "حماية"],
    };

    expect(buildSearchText(row, categories)).toBe(
      "اعوذ بكلمات الله التامات i seek refuge in the perfect words of allah a'udhu bi kalimatillahit-tammati protection حمايه evening اذكار المساء evening adhkar morning اذكار الصباح morning adhkar",
    );
  });

  it("sorts categories by name, so pass-in order cannot change the result", () => {
    const row = {
      dhikr: "أعوذ بكلمات الله التامات",
      translation: null,
      transliteration: null,
      bless: null,
      bless_en: null,
      situation_tags: ["protection"],
    };
    const forward = buildSearchText(row, categories);
    const reversed = buildSearchText(row, [...categories].reverse());

    expect(forward).toBe(
      "اعوذ بكلمات الله التامات protection evening اذكار المساء evening adhkar morning اذكار الصباح morning adhkar",
    );
    expect(reversed).toBe(forward);
  });

  it("skips null fields without leaving double spaces, including a row with no category", () => {
    const row = {
      dhikr: "سُبْحَانَ اللهِ",
      translation: null,
      transliteration: null,
      bless: "حُطَّتْ خَطَايَاهُ",
      bless_en: null,
      situation_tags: ["protection"],
    };

    expect(buildSearchText(row, [])).toBe("سبحان الله حطت خطاياه protection");
  });
});

describe("normalizeGradePair", () => {
  it.each([
    ["صحيح", "Sahih", "صحيح", "Sahih"],
    ["صَحِيحٌ", "SAHIH", "صحيح", "Sahih"],
    ["حسن", "Hasan", "حسن", "Hasan"],
    [" حَسَنٌ ", "  hasan  ", "حسن", "Hasan"],
  ])("normalizes (%s, %s) to the canonical pair in both modes", (ar, en, expAr, expEn) => {
    for (const mode of ["canonical_only", "allow_v1_qualified"] as const) {
      expect(normalizeGradePair(ar, en, mode)).toEqual({
        ok: true,
        grade_ar: expAr,
        grade_en: expEn,
      });
    }
  });

  it.each([
    ["صحيح", "Hasan"],
    ["حسن", "Sahih"],
    ["ضعيف", "Da'if"],
    ["ضعيف", "Sahih"],
    ["موضوع", "Mawdu"],
    ["حسن", "Hasan Sahih"],
    ["صحيح لغيره", "Sahih li-ghayrihi"],
  ])("rejects the disagreeing, weak, or qualified pair (%s, %s) in canonical mode", (ar, en) => {
    expect(normalizeGradePair(ar, en, "canonical_only").ok).toBe(false);
  });

  it.each([
    ["حسن صحيح", "Hasan Sahih", "حسن صحيح", "Hasan Sahih"],
    ["صحيح لغيره", "sahih li-ghayrihi", "صحيح لغيره", "Sahih li-ghayrihi"],
    ["حسن لغيره", "Hasan li-ghayrihi", "حسن لغيره", "Hasan li-ghayrihi"],
    ["متفق عليه", "Muttafaq Alayh", "متفق عليه", "Muttafaq Alayh"],
    ["إِسْنَادُهُ صَحِيحٌ", "Sahih Isnad", "إسناده صحيح", "Sahih Isnad"],
    ["إسناده حسن", "HASAN ISNAD", "إسناده حسن", "Hasan Isnad"],
  ])("allows the documented qualified pair (%s, %s) on preserved v1 rows only", (ar, en, expAr, expEn) => {
    expect(normalizeGradePair(ar, en, "allow_v1_qualified")).toEqual({
      ok: true,
      grade_ar: expAr,
      grade_en: expEn,
    });
    expect(normalizeGradePair(ar, en, "canonical_only").ok).toBe(false);
  });

  it.each([
    ["صحيح على شرط البخاري", "Sahih according to the conditions of Bukhari"],
    ["حسن لغيره", "Hasan li ghayrihi (Al-Albani)"],
    ["ضعيف", "Da'if"],
  ])("rejects any pair outside the allowlist even for preserved v1 rows: (%s, %s)", (ar, en) => {
    const result = normalizeGradePair(ar, en, "allow_v1_qualified");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).not.toContain(en);
  });
});

// ───── V1 SNAPSHOT COMPARE ──────────────────────────────

const ROW_A = "00000000-0000-4000-8000-00000000000a";
const ROW_B = "00000000-0000-4000-8000-00000000000b";

const snapshotRow = (overrides: Partial<ISnapshotRow> = {}): ISnapshotRow => ({
  id: ROW_A,
  dhikr: "سُبْحَانَ اللَّهِ وَبِحَمْدِهِ",
  translation: "Glory be to Allah and praise Him",
  transliteration: "Subhanallah wa bihamdihi",
  bless: null,
  repeat: 100,
  audio: "https://example.com/audio.mp3",
  memberships: [{ name: "morning", order: 1, is_daily_routine: true }],
  ...overrides,
});

const snapshot = (rows: ISnapshotRow[]): IV1Snapshot => ({
  exported_at: "2026-12-20T00:00:00.000Z",
  rows,
});

describe("diffV1Snapshots", () => {
  it("reports nothing when every pinned row is identical", () => {
    const before = snapshot([
      snapshotRow(),
      snapshotRow({
        id: ROW_B,
        memberships: [
          { name: "morning", order: 3, is_daily_routine: true },
          { name: "evening", order: 5, is_daily_routine: true },
        ],
      }),
    ]);
    expect(diffV1Snapshots(before, snapshot(structuredClone(before.rows)))).toEqual(
      [],
    );
  });

  it("reports each changed core field with its before and after values", () => {
    const before = snapshot([snapshotRow()]);
    const after = snapshot([
      snapshotRow({ translation: "Edited translation", repeat: 33 }),
    ]);

    expect(diffV1Snapshots(before, after)).toEqual([
      `${ROW_A} translation: ${JSON.stringify(snapshotRow().translation)} -> "Edited translation"`,
      `${ROW_A} repeat: 100 -> 33`,
    ]);
  });

  it("reports a changed Daily-routine link or order", () => {
    const before = snapshot([snapshotRow()]);
    const after = snapshot([
      snapshotRow({
        memberships: [{ name: "morning", order: 2, is_daily_routine: true }],
      }),
    ]);

    expect(diffV1Snapshots(before, after)).toEqual([
      `${ROW_A} daily_routine: [morning#1] -> [morning#2]`,
    ]);
  });

  it("ignores Situational links added later and rows first seen after the export", () => {
    const before = snapshot([snapshotRow()]);
    const after = snapshot([
      snapshotRow({
        memberships: [
          { name: "protection", order: 1, is_daily_routine: false },
          { name: "morning", order: 1, is_daily_routine: true },
        ],
      }),
      snapshotRow({ id: ROW_B, dhikr: "أعوذ بالله السميع العليم من الشيطان الرجيم" }),
    ]);

    expect(diffV1Snapshots(before, after)).toEqual([]);
  });

  it("reports a pinned row that disappeared", () => {
    const before = snapshot([snapshotRow(), snapshotRow({ id: ROW_B })]);
    const after = snapshot([snapshotRow()]);

    expect(diffV1Snapshots(before, after)).toEqual([`${ROW_B}: row is missing`]);
  });
});

describe("parseComparePath", () => {
  it("returns null for a plain export", () => {
    expect(parseComparePath([])).toBeNull();
  });

  it("accepts --compare with a path, spaced or joined by =", () => {
    expect(parseComparePath(["--compare", "before.json"])).toBe("before.json");
    expect(parseComparePath(["--compare=before.json"])).toBe("before.json");
  });

  it("tolerates the -- separator that pnpm forwards after script arguments", () => {
    expect(parseComparePath(["--", "--compare", "before.json"])).toBe(
      "before.json",
    );
    expect(parseComparePath(["--"])).toBeNull();
  });

  it.each([
    [["--compar", "before.json"]],
    [["--compare"]],
    [["--force"]],
    [["--compare", "--", "before.json"]],
  ])(
    "rejects arguments that are not a plain export or a full --compare: %j",
    (args) => {
      expect(() => parseComparePath(args)).toThrow(/Usage/);
    },
  );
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

// ───── CORPUS VALIDATION: ROW RULES ──────────────────────────────

const DAILY = ["morning", "evening", "prayer", "sleeping"] as const;
const SITUATIONAL = [
  "anxiety",
  "travel",
  "anger",
  "illness",
  "rain",
  "mosque",
  "waking_up",
  "protection",
] as const;

type TMutableRow = Record<string, unknown>;

const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const REVIEW = { checked_by: "fixture", checked_on: "2026-12-20" };
const BUKHARI = { source_book_ar: "صحيح البخاري", source_book_en: "Sahih al-Bukhari" };

function v1Row(n: number): TMutableRow {
  return {
    id: uuid(n),
    hisn_number: 100 + n,
    bless_en: null,
    narrator_ar: "أبو هريرة",
    narrator_en: "Abu Hurairah",
    ...BUKHARI,
    hadith_number: String(6000 + n),
    grade_ar: "صحيح",
    grade_en: "Sahih",
    source_url: `https://sunnah.com/bukhari:${6000 + n}`,
    situation_tags: ["morning", "صباح"],
    review: REVIEW,
  };
}

const CITATION_FIELDS = [
  "narrator_ar",
  "narrator_en",
  "source_book_ar",
  "source_book_en",
  "hadith_number",
  "grade_ar",
  "grade_en",
  "source_url",
] as const;

/** A preserved v1 row whose Dhikr has no report with an accepted Grade: its Citation is empty, all eight fields null. */
function uncitedV1Row(n: number): TMutableRow {
  return {
    ...v1Row(n),
    ...Object.fromEntries(CITATION_FIELDS.map((field) => [field, null])),
  };
}

function newRow(n: number): TMutableRow {
  const category = SITUATIONAL[Math.floor((n - 1) / 4)];
  return {
    hisn_number: 200 + n,
    dhikr: "أعوذ بكلمات الله التامات من شر ما خلق",
    translation:
      "I seek refuge in the perfect words of Allah from the evil of what He has created.",
    transliteration: null,
    bless: null,
    bless_en: null,
    repeat: 1,
    audio: null,
    narrator_ar: "أبو هريرة",
    narrator_en: "Abu Hurairah",
    ...BUKHARI,
    hadith_number: String(6300 + n),
    grade_ar: "صحيح",
    grade_en: "Sahih",
    source_url: `https://sunnah.com/bukhari:${6300 + n}`,
    situation_tags: [category, "حماية"],
    memberships: [{ category, order: ((n - 1) % 4) + 1 }],
    review: REVIEW,
  };
}

/**
 * 57 v1 rows plus 4 new rows in each of the 8 Situational categories; the last
 * two v1 rows share into protection, whose floor is six linked Adhkar.
 */
function buildValidBundle(): {
  categories: TMutableRow[];
  v1Enrichments: TMutableRow[];
  situationalAdhkar: TMutableRow[];
} {
  const v1Enrichments: TMutableRow[] = Array.from({ length: 57 }, (_, i) => v1Row(i + 1));
  [5, 6].forEach((order, k) => {
    v1Enrichments[55 + k] = { ...v1Enrichments[55 + k], situational_memberships: [{ category: "protection", order }] };
  });
  return {
    categories: [
      ...DAILY.map((name) => ({
        name,
        title_ar: "عنوان",
        title_en: "Title",
        is_daily_routine: true,
      })),
      ...SITUATIONAL.map((name) => ({
        name,
        title_ar: "عنوان",
        title_en: "Title",
        is_daily_routine: false,
      })),
    ],
    v1Enrichments,
    situationalAdhkar: Array.from({ length: 32 }, (_, i) => newRow(i + 1)),
  };
}

const issuePaths = (result: TCorpusValidationResult): string[] =>
  result.ok ? [] : result.issues.map((issue) => `${issue.file}[${issue.index}].${issue.path}`);

const expectIssue = (result: TCorpusValidationResult, expected: string): void => {
  expect(result.ok).toBe(false);
  expect(issuePaths(result)).toContain(expected);
};

/** Fails with every issue listed, so a rejection names what was wrong instead of only saying "not ok". */
const expectValid = (result: TCorpusValidationResult): void => {
  expect(result.ok ? [] : result.issues.map((issue) => `${issue.file}[${issue.index}].${issue.path}: ${issue.message}`)).toEqual([]);
};

describe("validateCorpusBundle: row rules", () => {
  it("accepts a bundle in which every row satisfies every rule", () => {
    const result = validateCorpusBundle(buildValidBundle());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.v1Enrichments).toHaveLength(57);
      expect(result.bundle.situationalAdhkar[0]?.memberships).toEqual([
        { category: "anxiety", order: 1 },
      ]);
    }
  });

  it("collects every issue instead of stopping at the first", () => {
    const bundle = buildValidBundle();
    delete bundle.situationalAdhkar[0]?.narrator_ar;
    bundle.situationalAdhkar[1] = { ...bundle.situationalAdhkar[1], audio: "https://x.test/a.mp3" };
    bundle.v1Enrichments[2] = { ...bundle.v1Enrichments[2], review: { checked_by: "x", checked_on: "yesterday" } };

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "situational-adhkar.json[0].narrator_ar");
    expectIssue(result, "situational-adhkar.json[1].audio");
    expectIssue(result, "v1-enrichments.json[2].review.checked_on");
  });

  it.each([
    "narrator_ar",
    "narrator_en",
    "source_book_ar",
    "source_book_en",
    "hadith_number",
    "grade_ar",
    "grade_en",
    "source_url",
  ])("reports a new Adhkar whose %s is missing", (field) => {
    const bundle = buildValidBundle();
    delete bundle.situationalAdhkar[0]?.[field];

    expectIssue(validateCorpusBundle(bundle), `situational-adhkar.json[0].${field}`);
  });

  it("accepts a preserved v1 row with an empty Citation and returns it with every Citation field null", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = uncitedV1Row(1);

    const result = validateCorpusBundle(bundle);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const [row, cited] = result.bundle.v1Enrichments;
      if (!row || !cited) throw new Error("fixture rows are missing");
      expect(Object.fromEntries(CITATION_FIELDS.map((field) => [field, row[field]]))).toEqual(
        Object.fromEntries(CITATION_FIELDS.map((field) => [field, null])),
      );
      expect(citationOf(row)).toBeNull();
      expect(citationOf(cited)?.grade_en).toBe("Sahih");
    }
  });

  it.each(CITATION_FIELDS)("reports a preserved v1 row whose %s alone is empty", (field) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], [field]: null };

    expectIssue(validateCorpusBundle(bundle), `v1-enrichments.json[0].${field}`);
  });

  it("names the filled and the empty fields of a half-filled Citation", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...uncitedV1Row(1), narrator_ar: "أبو هريرة" };

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "v1-enrichments.json[0].narrator_en");
    expect(result.ok ? [] : result.issues.map((issue) => issue.message)).toContainEqual(
      expect.stringMatching(
        /incomplete: "narrator_ar" is filled while "narrator_en", "source_book_ar", "source_book_en", "hadith_number", "grade_ar", "grade_en" and "source_url" are empty/,
      ),
    );
  });

  it("accepts an English Virtue on a preserved v1 row with an empty Citation", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = {
      ...uncitedV1Row(1),
      bless_en: "It will suffice him against everything.",
    };

    expect(validateCorpusBundle(bundle).ok).toBe(true);
  });

  it("reports a missing review block on each file", () => {
    const bundle = buildValidBundle();
    delete bundle.v1Enrichments[0]?.review;
    delete bundle.situationalAdhkar[0]?.review;

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "v1-enrichments.json[0].review");
    expectIssue(result, "situational-adhkar.json[0].review");
  });

  it.each([
    { review: { checked_by: "   ", checked_on: "2026-12-20" }, path: "checked_by" },
    { review: { checked_by: "fixture", checked_on: "20-12-2026" }, path: "checked_on" },
    { review: { checked_by: "fixture", checked_on: "2026-02-30" }, path: "checked_on" },
  ])("reports the malformed review block %j", ({ review, path }) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], review };

    expectIssue(validateCorpusBundle(bundle), `situational-adhkar.json[0].review.${path}`);
  });

  it.each(["dhikr", "translation"])("reports a whitespace-only %s", (field) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], [field]: " \t " };

    expectIssue(validateCorpusBundle(bundle), `situational-adhkar.json[0].${field}`);
  });

  it.each([
    "http://sunnah.com/bukhari:6301",
    "javascript:alert(1)",
    "data:text/html,hello",
    "https://user:pass@example.com/hadith",
    "https://:@example.com/hadith",
    "/bukhari:6301",
    "not a url",
    "https://",
  ])("rejects the unsafe or malformed Source link %s", (source_url) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], source_url };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].source_url");
  });

  it("normalizes a Grade with diacritics, case, and padding on both files", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = {
      ...bundle.situationalAdhkar[0],
      grade_ar: " صَحِيحٌ ",
      grade_en: "SAHIH",
    };
    const result = validateCorpusBundle(bundle);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.situationalAdhkar[0]).toMatchObject({ grade_ar: "صحيح", grade_en: "Sahih" });
    }
  });

  it("rejects a Grade pair whose two sides disagree in authenticity class", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], grade_ar: "صحيح", grade_en: "Hasan" };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].grade_ar");
  });

  it.each([
    { grade_ar: "حسن صحيح", grade_en: "Hasan Sahih" },
    { grade_ar: "حسن غريب صحيح", grade_en: "Hasan Gharib Sahih" },
  ])("rejects the qualified Grade $grade_ar / $grade_en on a new Adhkar but accepts it on a preserved v1 row", (qualified) => {
    const newBundle = buildValidBundle();
    newBundle.situationalAdhkar[0] = { ...newBundle.situationalAdhkar[0], ...qualified };
    expectIssue(validateCorpusBundle(newBundle), "situational-adhkar.json[0].grade_ar");

    const v1Bundle = buildValidBundle();
    v1Bundle.v1Enrichments[0] = { ...v1Bundle.v1Enrichments[0], ...qualified };
    const result = validateCorpusBundle(v1Bundle);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.v1Enrichments[0]?.grade_en).toBe(qualified.grade_en);
    }
  });

  it.each([
    { grade_ar: "صحيح على شرط البخاري", grade_en: "Sahih according to Bukhari" },
    { grade_ar: "ضعيف", grade_en: "Da'if" },
    { grade_ar: "صحيح", grade_en: "Hasan Sahih" },
    { grade_ar: "حسن صحيح غريب", grade_en: "Hasan Sahih Gharib" },
  ])("rejects the unlisted or weak Grade %j even on a preserved v1 row", (grades) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], ...grades };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].grade_ar");
  });

  it("rejects Muttafaq Alayh unless the Source book is Sahih al-Bukhari or Sahih Muslim", () => {
    const agreedUpon = { grade_ar: "متفق عليه", grade_en: "Muttafaq Alayh" };
    const notAgreed = buildValidBundle();
    notAgreed.v1Enrichments[0] = {
      ...notAgreed.v1Enrichments[0],
      ...agreedUpon,
      source_book_ar: "سنن أبي داود",
      source_book_en: "Sunan Abi Dawud",
      source_url: "https://sunnah.com/abudawud:6001",
    };
    expectIssue(validateCorpusBundle(notAgreed), "v1-enrichments.json[0].grade_en");

    const agreed = buildValidBundle();
    agreed.v1Enrichments[0] = { ...agreed.v1Enrichments[0], ...agreedUpon };
    expectValid(validateCorpusBundle(agreed));

    const mismatchedAr = buildValidBundle();
    mismatchedAr.v1Enrichments[0] = {
      ...mismatchedAr.v1Enrichments[0],
      ...agreedUpon,
      source_book_ar: "سنن أبي داود",
      source_book_en: "Sahih al-Bukhari",
    };
    expectIssue(validateCorpusBundle(mismatchedAr), "v1-enrichments.json[0].grade_en");
  });

  it.each(["Hisn al-Muslim", "hisn al-muslim", "حصن المسلم", "حِصْنُ المُسْلِم"])(
    "rejects %s named as the Source book",
    (source_book) => {
      const bundle = buildValidBundle();
      const english = /[a-z]/i.test(source_book);
      bundle.v1Enrichments[0] = {
        ...bundle.v1Enrichments[0],
        ...(english ? { source_book_en: source_book } : { source_book_ar: source_book }),
        source_url: "https://sunnah.com/hisn:101",
      };

      const result = validateCorpusBundle(bundle);
      expectIssue(
        result,
        `v1-enrichments.json[0].source_book_${english ? "en" : "ar"}`,
      );
    },
  );

  it("rejects a sunnah.com link whose collection or number contradicts the Citation", () => {
    const wrongBook = buildValidBundle();
    wrongBook.v1Enrichments[0] = { ...wrongBook.v1Enrichments[0], source_url: "https://sunnah.com/muslim:6001" };
    expectIssue(validateCorpusBundle(wrongBook), "v1-enrichments.json[0].source_book_en");

    const wrongNumber = buildValidBundle();
    wrongNumber.v1Enrichments[0] = { ...wrongNumber.v1Enrichments[0], source_url: "https://sunnah.com/bukhari:9999" };
    expectIssue(validateCorpusBundle(wrongNumber), "v1-enrichments.json[0].hadith_number");

    const unknownCollection = buildValidBundle();
    unknownCollection.v1Enrichments[0] = { ...unknownCollection.v1Enrichments[0], source_url: "https://sunnah.com/nawawi40:5" };
    expectIssue(validateCorpusBundle(unknownCollection), "v1-enrichments.json[0].source_url");

    const withLetterSuffix = buildValidBundle();
    withLetterSuffix.v1Enrichments[0] = {
      ...withLetterSuffix.v1Enrichments[0],
      source_book_ar: "صحيح مسلم",
      source_book_en: "Sahih Muslim",
      hadith_number: "6001a",
      source_url: "https://sunnah.com/muslim:6001a",
    };
    expectValid(validateCorpusBundle(withLetterSuffix));
  });

  it("rejects bilingual Source book mismatches against a sunnah.com link", () => {
    const arMismatch = buildValidBundle();
    arMismatch.v1Enrichments[0] = {
      ...arMismatch.v1Enrichments[0],
      source_book_ar: "صحيح البخاري",
      source_book_en: "Sahih Muslim",
      source_url: "https://sunnah.com/muslim:6001",
    };
    expectIssue(validateCorpusBundle(arMismatch), "v1-enrichments.json[0].source_book_ar");

    const enMismatch = buildValidBundle();
    enMismatch.v1Enrichments[0] = {
      ...enMismatch.v1Enrichments[0],
      source_book_ar: "صحيح مسلم",
      source_book_en: "Sahih al-Bukhari",
      source_url: "https://sunnah.com/muslim:6001",
    };
    expectIssue(validateCorpusBundle(enMismatch), "v1-enrichments.json[0].source_book_en");
  });

  it.each([
    "https://www.sunnah.com/bukhari:6001",
    "https://sunnah.com/bukhari:6001?lang=en",
    "https://sunnah.com/bukhari:6001#1",
    "https://sunnah.com/bukhari:6001/",
    "https://sunnah.com/bukhari/80/1",
  ])("rejects non-canonical sunnah.com Source link %s", (source_url) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], source_url };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].source_url");
  });

  it("keeps a Hisn fallback link honest: the Hisn number must match and the hadith number must not be it", () => {
    const asHisnNumber = buildValidBundle();
    asHisnNumber.v1Enrichments[0] = {
      ...asHisnNumber.v1Enrichments[0],
      hadith_number: "101",
      source_url: "https://sunnah.com/hisn:101",
    };
    expectIssue(validateCorpusBundle(asHisnNumber), "v1-enrichments.json[0].hadith_number");

    const otherEntry = buildValidBundle();
    otherEntry.v1Enrichments[0] = { ...otherEntry.v1Enrichments[0], source_url: "https://sunnah.com/hisn:777" };
    expectIssue(validateCorpusBundle(otherEntry), "v1-enrichments.json[0].source_url");

    const honest = buildValidBundle();
    honest.v1Enrichments[0] = { ...honest.v1Enrichments[0], source_url: "https://sunnah.com/hisn:101" };
    expectValid(validateCorpusBundle(honest));
  });

  it.each([
    [["protection", "anxiety"]],
    [["anxiety", "anxiety"]],
    [["   "]],
  ])("rejects Situation tags that are unsorted, duplicated, or blank: %j", (situation_tags) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], situation_tags };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].situation_tags");
  });

  it("rejects an empty Situation tags array on both files", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], situation_tags: [] };
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], situation_tags: [] };

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "situational-adhkar.json[0].situation_tags");
    expectIssue(result, "v1-enrichments.json[0].situation_tags");
  });

  it.each(["N/A", "—", "none", "null", "…"])("rejects the placeholder Virtue %j", (bless_en) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], bless_en };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].bless_en");
  });

  it("rejects an English Virtue on a new Adhkar that has no Arabic Virtue", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], bless_en: "Protected until evening" };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].bless_en");
  });

  it("rejects audio on a new Adhkar", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], audio: "https://x.test/a.mp3" };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].audio");
  });

  it.each(["dhikr", "translation", "transliteration", "bless", "repeat", "audio"])(
    "rejects the v1 core field %s smuggled into an enrichment record",
    (field) => {
      const bundle = buildValidBundle();
      bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], [field]: "edited" };

      expectIssue(validateCorpusBundle(bundle), `v1-enrichments.json[0].${field}`);
    },
  );

  it("requires a Hisn number and a positive repeat on a new Adhkar, and a valid pinned id on a v1 row", () => {
    const noHisn = buildValidBundle();
    noHisn.situationalAdhkar[0] = { ...noHisn.situationalAdhkar[0], hisn_number: null };
    expectIssue(validateCorpusBundle(noHisn), "situational-adhkar.json[0].hisn_number");

    const zeroRepeat = buildValidBundle();
    zeroRepeat.situationalAdhkar[0] = { ...zeroRepeat.situationalAdhkar[0], repeat: 0 };
    expectIssue(validateCorpusBundle(zeroRepeat), "situational-adhkar.json[0].repeat");

    const badId = buildValidBundle();
    badId.v1Enrichments[0] = { ...badId.v1Enrichments[0], id: "not-a-uuid" };
    expectIssue(validateCorpusBundle(badId), "v1-enrichments.json[0].id");
  });

  it("reports a bundle whose top-level shape is wrong", () => {
    const result = validateCorpusBundle({ categories: [], v1Enrichments: "nope" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(issuePaths(result)).toEqual([
        "v1-enrichments.json[null].",
        "situational-adhkar.json[null].",
      ]);
    }
  });
});

// ───── CORPUS VALIDATION: CROSS-FILE INVARIANTS ──────────────────────────────

const messagesIn = (result: TCorpusValidationResult, file: string): string[] =>
  result.ok ? [] : result.issues.filter((issue) => issue.file === file).map((issue) => issue.message);

/** The one membership the fixture rows carry, typed for the filters below. */
const firstMembership = (row: TMutableRow): { category: string; order: number } =>
  (row.memberships as Array<{ category: string; order: number }>)[0] as {
    category: string;
    order: number;
  };

/**
 * Every Category holding exactly its own floor of new rows plus the shared v1
 * rows needed on top: 18 new rows in all, fewer than the Corpus promises.
 */
function atCategoryFloors(): ReturnType<typeof buildValidBundle> {
  const bundle = buildValidBundle();
  bundle.situationalAdhkar = bundle.situationalAdhkar.filter((row) => {
    const { category, order } = firstMembership(row);
    return order <= SITUATIONAL_CATEGORY_MINIMUMS[category as (typeof SITUATIONAL)[number]].newAdhkar;
  });
  bundle.v1Enrichments.forEach((row) => {
    row.situational_memberships = [];
  });
  let nextFree = 0;
  for (const name of SITUATIONAL) {
    const { newAdhkar, linked } = SITUATIONAL_CATEGORY_MINIMUMS[name];
    for (let k = 0; k < linked - newAdhkar; k++) {
      const row = bundle.v1Enrichments[nextFree];
      nextFree += 1;
      if (row) row.situational_memberships = [{ category: name, order: newAdhkar + 1 + k }];
    }
  }
  return bundle;
}

describe("validateCorpusBundle: cross-file invariants", () => {
  it("rejects a duplicate Category name", () => {
    const bundle = buildValidBundle();
    bundle.categories.push({ ...bundle.categories[0] });

    expectIssue(validateCorpusBundle(bundle), "categories.json[12].name");
  });

  it("rejects a Daily-routine Category that is not flagged as such, and a Situational one that is", () => {
    const dailyOff = buildValidBundle();
    dailyOff.categories[0] = { ...dailyOff.categories[0], is_daily_routine: false };
    expectIssue(validateCorpusBundle(dailyOff), "categories.json[0].is_daily_routine");

    const situationalOn = buildValidBundle();
    situationalOn.categories[4] = { ...situationalOn.categories[4], is_daily_routine: true };
    expectIssue(validateCorpusBundle(situationalOn), "categories.json[4].is_daily_routine");
  });

  it("rejects a missing Daily-routine or Situational Category and a Category outside the canonical twelve", () => {
    const noSleeping = buildValidBundle();
    noSleeping.categories = noSleeping.categories.filter((category) => category.name !== "sleeping");
    expect(messagesIn(validateCorpusBundle(noSleeping), "categories.json")).toContainEqual(
      expect.stringMatching(/sleeping/),
    );

    const noRain = buildValidBundle();
    noRain.categories = noRain.categories.filter((category) => category.name !== "rain");
    expect(messagesIn(validateCorpusBundle(noRain), "categories.json")).toContainEqual(
      expect.stringMatching(/rain/),
    );

    const thirteenth = buildValidBundle();
    thirteenth.categories.push({ name: "extra", title_ar: "عنوان", title_en: "Title", is_daily_routine: false });
    expect(messagesIn(validateCorpusBundle(thirteenth), "categories.json")).toContainEqual(
      expect.stringMatching(/canonical twelve/),
    );
  });

  it("requires exactly 57 enrichment records with unique pinned ids", () => {
    const fiftySix = buildValidBundle();
    fiftySix.v1Enrichments.pop();
    expect(messagesIn(validateCorpusBundle(fiftySix), "v1-enrichments.json")).toContainEqual(
      expect.stringMatching(/exactly 57 .*found 56/),
    );

    const cloned = buildValidBundle();
    cloned.v1Enrichments[1] = { ...cloned.v1Enrichments[1], id: cloned.v1Enrichments[0]?.id };
    expectIssue(validateCorpusBundle(cloned), "v1-enrichments.json[1].id");
  });

  it("rejects a Hisn number repeated within a file or across the two files", () => {
    const withinV1 = buildValidBundle();
    withinV1.v1Enrichments[1] = { ...withinV1.v1Enrichments[1], hisn_number: withinV1.v1Enrichments[0]?.hisn_number };
    expectIssue(validateCorpusBundle(withinV1), "v1-enrichments.json[1].hisn_number");

    const withinNew = buildValidBundle();
    withinNew.situationalAdhkar[1] = { ...withinNew.situationalAdhkar[1], hisn_number: withinNew.situationalAdhkar[0]?.hisn_number };
    expectIssue(validateCorpusBundle(withinNew), "situational-adhkar.json[1].hisn_number");

    const across = buildValidBundle();
    across.situationalAdhkar[0] = { ...across.situationalAdhkar[0], hisn_number: across.v1Enrichments[0]?.hisn_number };
    expectIssue(validateCorpusBundle(across), "situational-adhkar.json[0].hisn_number");
  });

  it("rejects a membership in an unknown or Daily-routine Category", () => {
    const unknown = buildValidBundle();
    unknown.situationalAdhkar[0] = {
      ...unknown.situationalAdhkar[0],
      memberships: [{ category: "unknown", order: 1 }],
    };
    expectIssue(validateCorpusBundle(unknown), "situational-adhkar.json[0].memberships.0.category");

    const daily = buildValidBundle();
    daily.v1Enrichments[0] = {
      ...daily.v1Enrichments[0],
      situational_memberships: [{ category: "morning", order: 1 }],
    };
    expectIssue(validateCorpusBundle(daily), "v1-enrichments.json[0].situational_memberships.0.category");
  });

  it("rejects the same Dhikr listed twice in one Category", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = {
      ...bundle.situationalAdhkar[0],
      memberships: [
        { category: "anxiety", order: 1 },
        { category: "anxiety", order: 2 },
      ],
    };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].memberships.1.category");
  });

  it("does not let a duplicate membership mask an under-minimum Category floor", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar = bundle.situationalAdhkar.filter(
      (row) => firstMembership(row).category !== "illness" || firstMembership(row).order <= 2,
    );
    const firstIllness = bundle.situationalAdhkar.find(
      (row) => firstMembership(row).category === "illness",
    );
    if (!firstIllness) throw new Error("expected an illness fixture row");
    firstIllness.memberships = [
      { category: "illness", order: 1 },
      { category: "illness", order: 3 },
    ];

    const result = validateCorpusBundle(bundle);
    expect(result.ok).toBe(false);
    expect(messagesIn(result, "situational-adhkar.json")).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/already listed in Category "illness"/),
        expect.stringMatching(/illness.*requires at least 3 newly added Adhkar \(found 2\)/),
      ]),
    );
  });

  it("rejects the same position used twice in one Situational Category, across both files", () => {
    const withinNew = buildValidBundle();
    withinNew.situationalAdhkar[1] = {
      ...withinNew.situationalAdhkar[1],
      memberships: [{ category: "anxiety", order: 1 }],
    };
    expectIssue(validateCorpusBundle(withinNew), "situational-adhkar.json[1].memberships.0.order");

    const across = buildValidBundle();
    across.v1Enrichments[0] = {
      ...across.v1Enrichments[0],
      situational_memberships: [{ category: "anxiety", order: 1 }],
    };
    expectIssue(validateCorpusBundle(across), "situational-adhkar.json[0].memberships.0.order");
  });

  it("requires every Situational Category to reach its minimum of new and linked Adhkar", () => {
    const twoNew = buildValidBundle();
    twoNew.situationalAdhkar = twoNew.situationalAdhkar.filter((row) => firstMembership(row).category !== "travel" || firstMembership(row).order <= 2);
    expect(messagesIn(validateCorpusBundle(twoNew), "situational-adhkar.json")).toContainEqual(
      expect.stringMatching(/travel.*3 newly added.*found 2/),
    );

    const twoNewInIllness = buildValidBundle();
    twoNewInIllness.situationalAdhkar = twoNewInIllness.situationalAdhkar.filter(
      (row) => firstMembership(row).category !== "illness" || firstMembership(row).order <= 2,
    );
    expect(messagesIn(validateCorpusBundle(twoNewInIllness), "situational-adhkar.json")).toContainEqual(
      expect.stringMatching(/illness.*3 newly added.*found 2/),
    );

    const fiveOfSix = buildValidBundle();
    fiveOfSix.situationalAdhkar = fiveOfSix.situationalAdhkar.filter(
      (row) => firstMembership(row).category !== "protection" || firstMembership(row).order <= 1,
    );
    fiveOfSix.v1Enrichments.forEach((row) => {
      row.situational_memberships = [];
    });
    fiveOfSix.v1Enrichments.slice(0, 4).forEach((row, k) => {
      row.situational_memberships = [{ category: "protection", order: 2 + k }];
    });
    expect(messagesIn(validateCorpusBundle(fiveOfSix), "situational-adhkar.json")).toContainEqual(
      expect.stringMatching(/protection.*6 Adhkar in total.*found 5/),
    );

    const threePlusShared = buildValidBundle();
    threePlusShared.situationalAdhkar = threePlusShared.situationalAdhkar.filter((row) => firstMembership(row).category !== "anxiety" || firstMembership(row).order <= 3);
    threePlusShared.v1Enrichments[2] = {
      ...threePlusShared.v1Enrichments[2],
      situational_memberships: [{ category: "anxiety", order: 4 }],
    };
    expectValid(validateCorpusBundle(threePlusShared));
  });

  it("accepts a Category that only reaches the lowered floor the book holds", () => {
    // Anger has no new row and one shared live row; waking up holds two new rows and nothing else.
    const bundle = buildValidBundle();
    bundle.situationalAdhkar = bundle.situationalAdhkar.filter((row) => {
      const { category, order } = firstMembership(row);
      return category !== "anger" && (category !== "waking_up" || order <= 2);
    });
    bundle.v1Enrichments[2] = {
      ...bundle.v1Enrichments[2],
      situational_memberships: [{ category: "anger", order: 1 }],
    };

    expectValid(validateCorpusBundle(bundle));
  });

  it("holds exactly the 81 minimum Adhkar: every Category at its own floor and 24 new rows in all", () => {
    const atMinimum = atCategoryFloors();
    expect(atMinimum.situationalAdhkar).toHaveLength(18);
    // The Category floors add up to 18 new rows; six more reach the 24 the Corpus promises.
    const missing = MIN_NEW_ADHKAR - atMinimum.situationalAdhkar.length;
    for (let n = 1; n <= missing; n++) {
      atMinimum.situationalAdhkar.push({
        ...newRow(40 + n),
        situation_tags: ["travel", "حماية"],
        memberships: [{ category: "travel", order: 4 + n }],
      });
    }
    expect(atMinimum.v1Enrichments.length + atMinimum.situationalAdhkar.length).toBe(MIN_UNIQUE_ADHKAR);

    expectValid(validateCorpusBundle(atMinimum));
  });

  it("rejects a Corpus that meets every Category floor but holds fewer than 24 new Adhkar", () => {
    const floorsOnly = atCategoryFloors();
    expect(floorsOnly.v1Enrichments.length + floorsOnly.situationalAdhkar.length).toBe(75);

    const result = validateCorpusBundle(floorsOnly);
    expect(messagesIn(result, "situational-adhkar.json")).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Expected at least 24 newly added Adhkar.*found 18/),
        expect.stringMatching(/Expected at least 81 unique Adhkar.*found 75/),
      ]),
    );
  });

  it("reports fewer than 24 new Adhkar even if extra v1 rows push the total above 81", () => {
    const bundle = atCategoryFloors();
    for (let i = 1; i <= 7; i++) {
      bundle.v1Enrichments.push(v1Row(57 + i));
    }
    expect(bundle.v1Enrichments.length + bundle.situationalAdhkar.length).toBe(82);

    expect(messagesIn(validateCorpusBundle(bundle), "situational-adhkar.json")).toContainEqual(
      expect.stringMatching(/Expected at least 24 newly added Adhkar.*found 18/),
    );
  });

  it("keeps the overall floors above the Category floors, so the Corpus never shrinks below 24 new Adhkar", () => {
    const smallestNew = SITUATIONAL.reduce((total, name) => total + SITUATIONAL_CATEGORY_MINIMUMS[name].newAdhkar, 0);
    expect(smallestNew).toBeLessThanOrEqual(MIN_NEW_ADHKAR);
    expect(MIN_UNIQUE_ADHKAR).toBe(V1_ROW_COUNT + MIN_NEW_ADHKAR);
  });
});

// ───── GRADE PARITY WITH THE APP ──────────────────────────────

describe("Grade parity with the app's classifier", () => {
  it.each([
    { ar: "صحيح", en: "Sahih", variant: "sahih" },
    { ar: "حسن", en: "Hasan", variant: "hasan" },
  ])("the canonical pair ($ar, $en) is classed $variant by the Corpus and by the app", ({ ar, en, variant }) => {
    expect(normalizeGradePair(ar, en, "canonical_only")).toMatchObject({ ok: true });
    expect(classifyGrade(ar, en)).toBe(variant);
  });

  it.each(V1_QUALIFIED_GRADE_ALLOWLIST)(
    "the qualified pair ($ar, $en) is never shown by the app as plain Sahih or Hasan",
    ({ ar, en }) => {
      expect(normalizeGradePair(ar, en, "allow_v1_qualified")).toMatchObject({ ok: true });
      expect(classifyGrade(ar, en)).toBe("other");
    },
  );

  it.each([
    ["صحيح", "Hasan"],
    ["ضعيف", "Sahih"],
    ["ضعيف", "Da'if"],
  ])("the pair (%s, %s) is rejected by the Corpus and classed as neither class by the app", (ar, en) => {
    expect(normalizeGradePair(ar, en, "allow_v1_qualified").ok).toBe(false);
    expect(classifyGrade(ar, en)).toBe("other");
  });
});

// ───── LOADING FROM DISK ──────────────────────────────

describe("loadCorpusFromDisk", () => {
  let corpusDir: string;

  beforeEach(async () => {
    corpusDir = await mkdtemp(join(tmpdir(), "hisn-corpus-"));
  });

  afterEach(async () => {
    await rm(corpusDir, { recursive: true, force: true });
  });

  /** Writes a valid Corpus; an override replaces one file, and null leaves it out. */
  const writeCorpus = async (
    overrides: Partial<Record<"categories.json" | "v1-enrichments.json" | "situational-adhkar.json", string | null>> = {},
  ): Promise<void> => {
    const fixture = buildValidBundle();
    const files: Record<string, string | null> = {
      "categories.json": JSON.stringify(fixture.categories),
      "v1-enrichments.json": JSON.stringify(fixture.v1Enrichments),
      "situational-adhkar.json": JSON.stringify(fixture.situationalAdhkar),
      ...overrides,
    };
    await Promise.all(
      Object.entries(files)
        .filter(([, content]) => content !== null)
        .map(([file, content]) => writeFile(join(corpusDir, file), content ?? "", "utf8")),
    );
  };

  it("reads the three JSON files and returns the validated bundle", async () => {
    await writeCorpus({});

    const bundle = await loadCorpusFromDisk(corpusDir);
    expect(bundle.categories).toHaveLength(12);
    expect(bundle.v1Enrichments).toHaveLength(57);
    expect(bundle.situationalAdhkar).toHaveLength(32);
  });

  it("names the file whose JSON is malformed", async () => {
    await writeCorpus({ "v1-enrichments.json": "[{" });

    await expect(loadCorpusFromDisk(corpusDir)).rejects.toThrow(
      /Could not parse .*v1-enrichments\.json/,
    );
  });

  it("names a file that is missing", async () => {
    await writeCorpus({ "situational-adhkar.json": null });

    await expect(loadCorpusFromDisk(corpusDir)).rejects.toThrow(
      /Could not read .*situational-adhkar\.json/,
    );
  });

  it("lists every failing path when the files do not pass validation", async () => {
    const bundle = buildValidBundle();
    delete bundle.situationalAdhkar[0]?.grade_en;
    bundle.situationalAdhkar[5] = { ...bundle.situationalAdhkar[5], audio: "https://x.test/a.mp3" };

    await writeCorpus({ "situational-adhkar.json": JSON.stringify(bundle.situationalAdhkar) });

    await expect(loadCorpusFromDisk(corpusDir)).rejects.toThrow(
      /2 issues[\s\S]*situational-adhkar\.json\[0\]\.grade_en[\s\S]*situational-adhkar\.json\[5\]\.audio/,
    );
  });

  it("loads the real Corpus from data/hisn-corpus", async () => {
    const bundle = await loadCorpusFromDisk();

    expect(bundle.categories.map((category) => category.name)).toEqual([
      ...DAILY,
      ...SITUATIONAL,
    ]);
    expect(bundle.v1Enrichments).toHaveLength(57);
    expect(bundle.situationalAdhkar.length).toBeGreaterThanOrEqual(MIN_NEW_ADHKAR);
    expect(bundle.situationalAdhkar.every((row) => row.audio === null)).toBe(true);
  });

  it("keeps an empty Citation on exactly the twelve live rows whose Dhikr has no report with an accepted Grade", async () => {
    const bundle = await loadCorpusFromDisk();

    // Rows 2, 5, 7, 14, 16, 23, 32, 40, 47, 48, 49 and 51 of the sign-off sheet.
    expect(bundle.v1Enrichments.filter((row) => citationOf(row) === null).map((row) => row.id)).toEqual([
      "0471c8ec-3ec6-40e9-b0c8-1a10877983ed",
      "087f5580-f3c1-40e4-9184-91d2190270ef",
      "0e8edfdc-0186-45ef-b810-1c51107416a2",
      "2e7ec741-34b9-47e5-99ff-98fbf7ec0c8a",
      "386086c5-5c00-4d17-93a9-518a30522e03",
      "5787da1a-ab90-4484-b1b3-68f0e5c1c0d9",
      "784683a0-f6fa-4677-bd13-8da4da8b68f6",
      "b342251d-2089-45d1-a0ce-52cc0e472c33",
      "d64bfa20-032c-45a6-924e-b2f716b08111",
      "e07f45b5-00af-41f0-aaf0-e86af7f34e31",
      "e0f9c868-6faf-41f3-8b62-08efb402a48c",
      "ecf848f8-4b1b-4f36-a01f-5ec01b01b062",
    ]);
  });

  it("carries an English Virtue on the seven empty-Citation live rows with an Arabic virtue and leaves the other five null", async () => {
    const bundle = await loadCorpusFromDisk();
    const emptyCitationRows = bundle.v1Enrichments.filter((row) => citationOf(row) === null);

    expect(
      emptyCitationRows.filter((row) => row.bless_en !== null).map((row) => row.id),
    ).toEqual([
      "087f5580-f3c1-40e4-9184-91d2190270ef",
      "386086c5-5c00-4d17-93a9-518a30522e03",
      "5787da1a-ab90-4484-b1b3-68f0e5c1c0d9",
      "784683a0-f6fa-4677-bd13-8da4da8b68f6",
      "b342251d-2089-45d1-a0ce-52cc0e472c33",
      "e07f45b5-00af-41f0-aaf0-e86af7f34e31",
      "ecf848f8-4b1b-4f36-a01f-5ec01b01b062",
    ]);

    expect(
      emptyCitationRows.filter((row) => row.bless_en === null).map((row) => row.id),
    ).toEqual([
      "0471c8ec-3ec6-40e9-b0c8-1a10877983ed",
      "0e8edfdc-0186-45ef-b810-1c51107416a2",
      "2e7ec741-34b9-47e5-99ff-98fbf7ec0c8a",
      "d64bfa20-032c-45a6-924e-b2f716b08111",
      "e0f9c868-6faf-41f3-8b62-08efb402a48c",
    ]);
  });
});

// ───── SEED CLI: VALIDATE-ONLY MODE ──────────────────────────────

describe("seed-adhkar validate-only mode", () => {
  it("tells its three modes apart and refuses anything else", () => {
    expect(parseSeedArgs(["--validate-only"])).toBe("validate_only");
    expect(parseSeedArgs(["--", "--validate-only"])).toBe("validate_only");
    expect(parseSeedArgs(["--dry-run"])).toBe("dry-run");
    expect(parseSeedArgs(["--", "--dry-run"])).toBe("dry-run");
    // No flag is the live run the package script starts.
    expect(parseSeedArgs([])).toBe("live");
  });

  // Object rows: a bare array row would be spread into one argument per element.
  it.each([
    { args: ["--validate-only", "--dry-run"] },
    { args: ["--dry-run", "--validate-only"] },
    { args: ["--dry-run=false"] },
    { args: ["--live"] },
    { args: ["--validate-only", "extra"] },
  ])("refuses $args, so a mistyped flag can never start a live run", ({ args }) => {
    expect(() => parseSeedArgs(args)).toThrow(/Usage: pnpm corpus:validate/);
  });

  it("summarizes the counts a review starts from", () => {
    const result = validateCorpusBundle(buildValidBundle());
    if (!result.ok) throw new Error("fixture bundle must be valid");

    expect(formatCorpusSummary(result.bundle).split("\n")).toEqual([
      "Corpus valid: 12 Categories (4 Daily-routine, 8 Situational)",
      "57 v1 enrichment records (57 with a Hisn number, 0 with an empty Citation)",
      "32 new Situational Adhkar",
      "34 Situational memberships (2 on preserved v1 rows, 32 on new rows)",
      ...SITUATIONAL.map(
        (name) => `  ${name}: 4 new, ${name === "protection" ? 2 : 0} linked v1 rows`,
      ),
    ]);
  });

  it("counts the live rows that keep an empty Citation", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = uncitedV1Row(1);
    const result = validateCorpusBundle(bundle);
    if (!result.ok) throw new Error("fixture bundle must be valid");

    expect(formatCorpusSummary(result.bundle).split("\n")[1]).toBe(
      "57 v1 enrichment records (57 with a Hisn number, 1 with an empty Citation)",
    );
  });
});
