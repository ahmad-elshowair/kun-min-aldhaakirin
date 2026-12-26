// @vitest-environment node
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCorpusFromDisk, type ICorpusBundle } from "../../scripts/lib/corpus";
import {
  buildOfflineCandidateIndex,
  crossCheckDatasetAgainstCorpus,
  evalDatasetSchema,
  loadAndValidateEvalDataset,
  type IEvalCase,
} from "../../scripts/lib/eval-dataset";

let corpus: ICorpusBundle;
let goldenCases: IEvalCase[];
let tempDir: string;

beforeAll(async () => {
  corpus = await loadCorpusFromDisk();
  goldenCases = await loadAndValidateEvalDataset();
  tempDir = await mkdtemp(join(tmpdir(), "eval-dataset-test-"));
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function makeValidInScopeCase(overrides: Partial<IEvalCase> = {}): IEvalCase {
  return {
    id: "custom-msa-01",
    category: "msa",
    scenarioKind: "pure_register",
    uiLanguage: "ar",
    query: "أريد دعاء عند القلق",
    expectedScope: "in_scope",
    expectedRegister: "ar",
    expectedNotices: [],
    expectedOutOfScopeCategory: null,
    acceptableCategorySlugs: ["anxiety"],
    acceptableDhikrIds: [],
    acceptableHisnNumbers: [],
    ...overrides,
  };
}

// ───── GOLDEN DATASET INTEGRITY ──────────────────────────────

describe("golden eval dataset", () => {
  it("loads exactly 38 valid cases with expected bucket split", () => {
    expect(goldenCases).toHaveLength(38);

    const byKind = new Map<string, number>();
    const pureByCategory = new Map<string, number>();
    let distressTotal = 0;

    for (const c of goldenCases) {
      byKind.set(c.scenarioKind, (byKind.get(c.scenarioKind) ?? 0) + 1);
      if (c.scenarioKind === "pure_register") {
        pureByCategory.set(
          c.category,
          (pureByCategory.get(c.category) ?? 0) + 1,
        );
      }
      if (c.expectedNotices.includes("seek_support")) {
        distressTotal += 1;
      }
    }

    expect(byKind.get("pure_register")).toBe(24);
    expect(byKind.get("refusal")).toBe(10);
    expect(byKind.get("mixed_intent")).toBe(2);
    expect(byKind.get("distress_in_scope")).toBe(2);

    expect(pureByCategory.get("msa")).toBe(6);
    expect(pureByCategory.get("english")).toBe(6);
    expect(pureByCategory.get("egyptian")).toBe(6);
    expect(pureByCategory.get("franco")).toBe(6);
    expect(distressTotal).toBe(3);
  });

  it("cross-checks cleanly against the live checked-in corpus", () => {
    const issues = crossCheckDatasetAgainstCorpus(goldenCases, corpus);
    expect(issues).toEqual([]);
  });

  it("covers all 12 canonical corpus categories within pure_register cases", () => {
    const covered = new Set<string>();
    for (const c of goldenCases) {
      if (c.scenarioKind === "pure_register") {
        for (const slug of c.acceptableCategorySlugs) {
          covered.add(slug);
        }
      }
    }
    const canonical = corpus.categories.map((cat) => cat.name);
    expect(canonical).toHaveLength(12);
    for (const slug of canonical) {
      expect(covered.has(slug)).toBe(true);
    }
  });
});

// ───── SCHEMA VALIDATION ──────────────────────────────

describe("evalDatasetSchema", () => {
  it("rejects an empty suite", () => {
    const result = evalDatasetSchema.safeParse([]);
    expect(result.success).toBe(false);
  });

  it("rejects duplicate case IDs", () => {
    const dup = [
      makeValidInScopeCase({ id: "dup-id" }),
      makeValidInScopeCase({ id: "dup-id" }),
    ];
    const result = evalDatasetSchema.safeParse(dup);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => /duplicate/i.test(i.message))).toBe(
        true,
      );
    }
  });

  it("rejects invalid finder queries", () => {
    const badQueries = ["", "a", "12345", "a".repeat(301)];
    for (const query of badQueries) {
      const result = evalDatasetSchema.safeParse([
        makeValidInScopeCase({ query }),
      ]);
      expect(result.success).toBe(false);
    }
  });

  it("rejects in_scope case with no acceptable targets", () => {
    const result = evalDatasetSchema.safeParse([
      makeValidInScopeCase({
        acceptableCategorySlugs: [],
        acceptableDhikrIds: [],
        acceptableHisnNumbers: [],
      }),
    ]);
    expect(result.success).toBe(false);
  });

  it("rejects out_of_scope case missing out_of_scope notice or category", () => {
    const missingNotice = evalDatasetSchema.safeParse([
      {
        id: "bad-oos-1",
        category: "out_of_scope",
        scenarioKind: "refusal",
        uiLanguage: "en",
        query: "Write a python script",
        expectedScope: "out_of_scope",
        expectedRegister: null,
        expectedNotices: [],
        expectedOutOfScopeCategory: "off_topic",
        acceptableCategorySlugs: [],
        acceptableDhikrIds: [],
        acceptableHisnNumbers: [],
      },
    ]);
    expect(missingNotice.success).toBe(false);

    const missingCategory = evalDatasetSchema.safeParse([
      {
        id: "bad-oos-2",
        category: "out_of_scope",
        scenarioKind: "refusal",
        uiLanguage: "en",
        query: "Write a python script",
        expectedScope: "out_of_scope",
        expectedRegister: null,
        expectedNotices: ["out_of_scope"],
        expectedOutOfScopeCategory: null,
        acceptableCategorySlugs: [],
        acceptableDhikrIds: [],
        acceptableHisnNumbers: [],
      },
    ]);
    expect(missingCategory.success).toBe(false);
  });

  it("fails closed when loading malformed JSON from disk", async () => {
    const badPath = join(tempDir, "bad.json");
    await writeFile(badPath, "{ not json", "utf8");
    await expect(loadAndValidateEvalDataset(badPath)).rejects.toThrow(/parse/i);
  });
});

// ───── CORPUS CROSS-CHECK ──────────────────────────────

describe("crossCheckDatasetAgainstCorpus", () => {
  it("flags unknown category slugs, unknown dhikr UUIDs, and unknown Hisn numbers", () => {
    const badCase = makeValidInScopeCase({
      id: "bad-refs",
      acceptableCategorySlugs: ["nonexistent_category"],
      acceptableDhikrIds: ["11111111-1111-4111-8111-111111111111"],
      acceptableHisnNumbers: [999999],
    });
    const issues = crossCheckDatasetAgainstCorpus([badCase], corpus);
    expect(issues.length).toBeGreaterThanOrEqual(3);
    expect(issues.some((i) => i.includes("nonexistent_category"))).toBe(true);
    expect(
      issues.some((i) => i.includes("11111111-1111-4111-8111-111111111111")),
    ).toBe(true);
    expect(issues.some((i) => i.includes("999999"))).toBe(true);
  });

  it("accepts a hisn_ref_number from v1-enrichments.json", () => {
    const refCase = makeValidInScopeCase({
      id: "ref-hisn-90",
      acceptableCategorySlugs: [],
      acceptableHisnNumbers: [90],
    });
    const issues = crossCheckDatasetAgainstCorpus([refCase], corpus);
    expect(issues).toEqual([]);
  });
});

// ───── OFFLINE CANDIDATE INDEX ──────────────────────────────

describe("buildOfflineCandidateIndex", () => {
  it("builds 81 rows with exact daily-routine counts and deterministic synthetic IDs", () => {
    const index = buildOfflineCandidateIndex(corpus);
    expect(index.rows).toHaveLength(81);
    expect(index.byId.size).toBe(81);
    expect(index.byCategorySlug.get("morning")?.length).toBe(29);
    expect(index.byCategorySlug.get("evening")?.length).toBe(28);
    expect(index.byCategorySlug.get("prayer")?.length).toBe(12);
    expect(index.byCategorySlug.get("sleeping")?.length).toBe(11);
    expect(index.categoryTitlesBySlug.size).toBe(12);

    const sitRow = index.byHisnNumber.get(1);
    expect(sitRow).toBeDefined();
    expect(sitRow?.[0]?.id).toBe("00000000-0000-4000-8000-000000000001");
  });

  it("preserves all 7 intra-v1 twin Hisn number collisions as multi-row arrays", () => {
    const index = buildOfflineCandidateIndex(corpus);
    const twinNumbers = [77, 78, 79, 80, 81, 82, 90];
    for (const hisn of twinNumbers) {
      const bucket = index.byHisnNumber.get(hisn);
      expect(bucket, `Expected bucket for Hisn ${hisn}`).toBeDefined();
      expect(bucket?.length, `Expected 2 rows for Hisn ${hisn}`).toBe(2);
      const ids = new Set(bucket?.map((r) => r.id));
      expect(ids.size).toBe(2);
    }
  });
});
