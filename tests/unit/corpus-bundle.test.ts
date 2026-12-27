// @vitest-environment node
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { classifyGrade } from "../../src/lib/citations";
import {
  MIN_NEW_ADHKAR,
  MIN_UNIQUE_ADHKAR,
  SITUATIONAL_CATEGORY_MINIMUMS,
  V1_QUALIFIED_GRADE_ALLOWLIST,
  V1_ROW_COUNT,
  citationOf,
  loadCorpusFromDisk,
  normalizeGradePair,
  validateCorpusBundle,
  type TCorpusValidationResult,
} from "../../scripts/lib/corpus";
import { formatCorpusSummary, parseSeedArgs } from "../../scripts/seed-adhkar";
import {
  DAILY,
  SITUATIONAL,
  buildValidBundle,
  expectIssue,
  expectValid,
  newRow,
  uncitedV1Row,
  v1Row,
  type TMutableRow,
} from "./helpers/corpus-fixtures";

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
