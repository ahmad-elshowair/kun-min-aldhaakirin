// @vitest-environment node
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  MIN_UNIQUE_ADHKAR,
  SITUATIONAL_CATEGORY_MINIMUMS,
  V1_QUALIFIED_GRADE_ALLOWLIST,
  loadCorpusFromDisk,
  type ICategory,
  type ICorpusBundle,
  type IMembership,
  type ISituationalDhikr,
  type IV1Enrichment,
  type TNullableCitation,
} from "../../scripts/lib/corpus";
import { EMBEDDING_DIMENSIONS } from "../../src/constants/dhikr-finder";
import type {
  ILiveCategoryRow,
  ILiveMembershipRow,
} from "../../scripts/lib/seed-engine";
import {
  categoryCheck,
  citationCheck,
  citationState,
  describeError,
  embeddingCheck,
  formatCheckTable,
  parseVerifyArgs,
  parityCheck,
  probeCheck,
  searchTextCheck,
  uniquenessCheck,
  type ICheckResult,
  type ILiveAudit,
  type THybridSearchFn,
  type TLiveAuditRow,
} from "../../scripts/lib/verify-checks";

// ───── A LIVE STATE THAT MIRRORS THE CORPUS ──────────────────────────────

const typeId = (name: string): string => `type-${name}`;

const idOf = (item: ISituationalDhikr): string => `row-${item.hisn_number}`;

const VECTOR = JSON.stringify(new Array(EMBEDDING_DIMENSIONS).fill(0.01));

const NO_CITATION: TNullableCitation = {
  narrator_ar: null,
  narrator_en: null,
  source_book_ar: null,
  source_book_en: null,
  hadith_number: null,
  grade_ar: null,
  grade_en: null,
  source_url: null,
};

/** What the checks read of a row outside its Citation. */
type IRowContent = Pick<
  TLiveAuditRow,
  | "id"
  | "dhikr"
  | "translation"
  | "transliteration"
  | "bless"
  | "bless_en"
  | "repeat"
  | "audio"
  | "hisn_number"
  | "situation_tags"
>;

const CITATION_OF = ({
  narrator_ar,
  narrator_en,
  source_book_ar,
  source_book_en,
  hadith_number,
  grade_ar,
  grade_en,
  source_url,
}: TNullableCitation): TNullableCitation => ({
  narrator_ar,
  narrator_en,
  source_book_ar,
  source_book_en,
  hadith_number,
  grade_ar,
  grade_en,
  source_url,
});

/** A live row as a finished seed and embed run leaves it: its Citation as the Corpus holds it, a vector included. */
function auditRow(source: TNullableCitation, content: IRowContent): TLiveAuditRow {
  return {
    ...content,
    ...CITATION_OF(source),
    search_text: "search text",
    embedding: VECTOR,
  };
}

const v1Row = (enrichment: IV1Enrichment): TLiveAuditRow =>
  auditRow(enrichment, {
    id: enrichment.id,
    // The v1 text is not part of the Corpus, so a stand-in is all these checks read.
    dhikr: `Dhikr of Hisn ${enrichment.hisn_number}`,
    translation: "Translation",
    transliteration: "Transliteration",
    bless: "Virtue",
    bless_en: enrichment.bless_en,
    repeat: 1,
    audio: null,
    hisn_number: enrichment.hisn_number,
    situation_tags: enrichment.situation_tags,
  });

const newRow = (item: ISituationalDhikr): TLiveAuditRow =>
  auditRow(item, {
    id: idOf(item),
    dhikr: item.dhikr,
    translation: item.translation,
    transliteration: item.transliteration,
    bless: item.bless,
    bless_en: item.bless_en,
    repeat: item.repeat,
    audio: item.audio,
    hisn_number: item.hisn_number,
    situation_tags: item.situation_tags,
  });

const link = (dhikrId: string, membership: IMembership): ILiveMembershipRow => ({
  dhikr_id: dhikrId,
  type_id: typeId(membership.category),
  order: membership.order,
});

function mustHave<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`the Corpus holds no ${what}`);
  return value;
}

/** The real Corpus written out live, plus the rows the tests below single out. */
async function seededState() {
  const bundle: ICorpusBundle = await loadCorpusFromDisk();

  const categories: ILiveCategoryRow[] = bundle.categories.map((category: ICategory) => ({
    id: typeId(category.name),
    ...category,
  }));
  const rows = [
    ...bundle.v1Enrichments.map(v1Row),
    ...bundle.situationalAdhkar.map(newRow),
  ];
  const memberships = [
    ...bundle.v1Enrichments.flatMap((enrichment) =>
      enrichment.situational_memberships.map((membership) =>
        link(enrichment.id, membership),
      ),
    ),
    ...bundle.situationalAdhkar.flatMap((item) =>
      item.memberships.map((membership) => link(idOf(item), membership)),
    ),
  ];
  const audit: ILiveAudit = { rows, categories, memberships };

  return {
    bundle,
    audit,
    // A preserved v1 row with a complete Citation and a Hisn number.
    filled: mustHave(
      bundle.v1Enrichments.find(
        (row) => citationState(row) === "complete" && row.hisn_number !== null,
      ),
      "v1 row with a complete Citation",
    ),
    keptEmpty: mustHave(
      bundle.v1Enrichments.find((row) => citationState(row) === "empty"),
      "v1 row with an empty Citation",
    ),
    added: mustHave(bundle.situationalAdhkar[0], "new Dhikr"),
    addedId: idOf(mustHave(bundle.situationalAdhkar[0], "new Dhikr")),
  };
}

const patchRow = (
  rows: readonly TLiveAuditRow[],
  id: string,
  patch: Partial<TLiveAuditRow>,
): TLiveAuditRow[] =>
  rows.map((row) => (row.id === id ? { ...row, ...patch } : row));

const dropRows = (
  rows: readonly TLiveAuditRow[],
  ...ids: string[]
): TLiveAuditRow[] => rows.filter((row) => !ids.includes(row.id));

const patchCategory = (
  categories: readonly ILiveCategoryRow[],
  name: string,
  patch: Partial<ILiveCategoryRow>,
): ILiveCategoryRow[] =>
  categories.map((category) => (category.name === name ? { ...category, ...patch } : category));

// ───── ARGUMENTS AND REPORT ──────────────────────────────

describe("parseVerifyArgs", () => {
  it("accepts no flag at all, with or without the end-of-options marker", () => {
    expect(parseVerifyArgs([])).toBeUndefined();
    expect(parseVerifyArgs(["--"])).toBeUndefined();
  });

  it.each([
    { args: ["--dry-run"] },
    { args: ["--", "--force"] },
    { args: ["extra"] },
  ])("refuses $args: the pass is fixed and has no mode to switch", ({ args }) => {
    expect(() => parseVerifyArgs(args)).toThrow(/Usage: pnpm verify:corpus/);
  });
});

describe("formatCheckTable", () => {
  it("lines the checks up, lists every problem under its check, and counts what passed", () => {
    const results: ICheckResult[] = [
      { name: "Citation", summary: "3 complete", problems: [] },
      {
        name: "Vectors",
        summary: "2 problems",
        problems: [
          "row a has no vector",
          "row b holds an invalid vector: 767 dimensions",
        ],
      },
    ];
    expect(formatCheckTable(results)).toBe(
      [
        " 1  Citation  PASS  3 complete",
        " 2  Vectors   FAIL  2 problems",
        "        - row a has no vector",
        "        - row b holds an invalid vector: 767 dimensions",
        "",
        "1 of 2 checks passed.",
      ].join("\n"),
    );
  });
});

describe("describeError", () => {
  it("names the first fault of a schema failure instead of dumping every issue", () => {
    const parsed = z
      .array(z.object({ hisn_number: z.number() }))
      .safeParse([{ hisn_number: 1 }, { hisn_number: null }]);
    if (parsed.success) throw new Error("the fixture must fail validation");
    expect(describeError(parsed.error)).toMatch(
      /^1 malformed value; the first at 1\.hisn_number: .+$/,
    );
  });

  it("keeps the message of any other error", () => {
    expect(describeError(new Error("hybrid search failed"))).toBe("hybrid search failed");
    expect(describeError("not an error")).toBe("not an error");
  });
});

describe("citationState", () => {
  it("tells a complete, an empty, and a half-filled Citation apart", async () => {
    const { filled } = await seededState();
    expect(citationState(filled)).toBe("complete");
    expect(citationState(NO_CITATION)).toBe("empty");
    expect(citationState({ ...filled, hadith_number: null })).toBe("partial");
  });
});

// ───── THE OFFLINE CHECKS ──────────────────────────────

describe("verify-corpus offline checks", () => {
  it("pass without a problem on a live state that mirrors the Corpus", async () => {
    const { bundle, audit } = await seededState();
    expect(citationCheck(bundle, audit.rows).problems).toEqual([]);
    expect(searchTextCheck(audit.rows).problems).toEqual([]);
    expect(embeddingCheck(audit.rows).problems).toEqual([]);
    expect(uniquenessCheck(audit.rows, audit.memberships).problems).toEqual([]);
    expect(categoryCheck(bundle, audit).problems).toEqual([]);
    expect(parityCheck(bundle, audit.rows).problems).toEqual([]);
  });

  describe("citationCheck", () => {
    it("counts the empty Citations exactly as the Corpus lists them", async () => {
      const { bundle, audit } = await seededState();
      const keptEmpty = bundle.v1Enrichments.filter(
        (row) => citationState(row) === "empty",
      ).length;
      expect(keptEmpty).toBeGreaterThan(0);
      expect(citationCheck(bundle, audit.rows).summary).toBe(
        `${audit.rows.length - keptEmpty} complete, ${keptEmpty} empty as the Corpus holds them`,
      );
    });

    it("refuses a half-filled Citation", async () => {
      const { bundle, audit, filled } = await seededState();
      expect(
        citationCheck(bundle, patchRow(audit.rows, filled.id, { narrator_en: null }))
          .problems,
      ).toEqual([`row ${filled.id} holds a half-filled Citation`]);
    });

    it("refuses an empty Citation on a row the Corpus fills", async () => {
      // A new row must always carry its Citation: an empty one is a gap, never a pinned exception.
      const { bundle, audit, addedId } = await seededState();
      expect(
        citationCheck(bundle, patchRow(audit.rows, addedId, NO_CITATION)).problems,
      ).toEqual([`row ${addedId} holds an empty Citation the Corpus does not`]);
    });

    it("refuses a Citation on a row the Corpus keeps empty", async () => {
      const { bundle, audit, filled, keptEmpty } = await seededState();
      expect(
        citationCheck(
          bundle,
          patchRow(audit.rows, keptEmpty.id, CITATION_OF(filled)),
        ).problems,
      ).toEqual([
        `row ${keptEmpty.id} holds a Citation while the Corpus keeps it empty`,
      ]);
    });

    it("refuses a blank field and an insecure Source link", async () => {
      const { bundle, audit, filled } = await seededState();
      expect(
        citationCheck(bundle, patchRow(audit.rows, filled.id, { narrator_en: "  " }))
          .problems,
      ).toEqual([`row ${filled.id} has a blank narrator_en`]);
      expect(
        citationCheck(
          bundle,
          patchRow(audit.rows, filled.id, { source_url: "http://sunnah.com/bukhari:1" }),
        ).problems,
      ).toEqual([`row ${filled.id} has a Source link that is not a secure URL`]);
    });

    it("accepts a documented qualified Grade on a preserved v1 row and nowhere else", async () => {
      const { bundle, audit, filled, addedId } = await seededState();
      const qualified = V1_QUALIFIED_GRADE_ALLOWLIST[0];
      if (!qualified) throw new Error("the qualified allowlist is empty");
      const pair = { grade_ar: qualified.ar, grade_en: qualified.en };
      expect(
        citationCheck(bundle, patchRow(audit.rows, filled.id, pair)).problems,
      ).toEqual([]);
      expect(
        citationCheck(bundle, patchRow(audit.rows, addedId, pair)).problems,
      ).toEqual([`row ${addedId} holds a Grade pair the rules reject`]);
    });
  });

  describe("searchTextCheck", () => {
    it("refuses a row whose search text is null and one whose is blank", async () => {
      const { audit, filled, addedId } = await seededState();
      const rows = patchRow(audit.rows, filled.id, { search_text: null });
      expect(
        searchTextCheck(patchRow(rows, addedId, { search_text: "   " })).problems,
      ).toEqual([
        `row ${filled.id} has no search text`,
        `row ${addedId} has no search text`,
      ]);
    });
  });

  describe("embeddingCheck", () => {
    it("names a row that holds no vector", async () => {
      const { audit, filled } = await seededState();
      expect(
        embeddingCheck(patchRow(audit.rows, filled.id, { embedding: null })).problems,
      ).toEqual([`row ${filled.id} has no vector`]);
    });

    it.each([
      {
        what: "pgvector's own text form, which is not JSON",
        embedding: "0.1,0.2,0.3",
      },
      {
        what: "a vector one dimension short",
        embedding: JSON.stringify(new Array(EMBEDDING_DIMENSIONS - 1).fill(0.01)),
      },
      {
        what: "a zero vector, whose similarity is undefined",
        embedding: JSON.stringify(new Array(EMBEDDING_DIMENSIONS).fill(0)),
      },
    ])("refuses $what", async ({ embedding }) => {
      const { audit, addedId } = await seededState();
      const problems = embeddingCheck(
        patchRow(audit.rows, addedId, { embedding }),
      ).problems;
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^row row-\d+ holds an invalid vector: .+\.$/);
    });
  });

  describe("uniquenessCheck", () => {
    it("refuses a Hisn number that sits on two rows", async () => {
      const { audit, filled, addedId } = await seededState();
      const hisnNumber = filled.hisn_number;
      if (hisnNumber === null) throw new Error("the filled row carries no Hisn number");
      expect(
        uniquenessCheck(
          patchRow(audit.rows, addedId, { hisn_number: hisnNumber }),
          audit.memberships,
        ).problems,
      ).toEqual([`Hisn number ${hisnNumber} is on more than one row`]);
    });

    it("refuses a membership that exists twice", async () => {
      const { audit } = await seededState();
      const first = mustHave(audit.memberships[0], "membership");
      expect(
        uniquenessCheck(audit.rows, [...audit.memberships, first]).problems,
      ).toEqual([
        `the membership ${first.dhikr_id} in ${first.type_id} exists more than once`,
      ]);
    });
  });

  describe("categoryCheck", () => {
    it("refuses a Daily-routine Category that changed its title or lost its flag", async () => {
      const { bundle, audit } = await seededState();
      const morning = mustHave(
        audit.categories.find((category) => category.is_daily_routine),
        "Daily-routine Category",
      );
      const differs = [
        `Daily-routine Category "${morning.name}" differs from the Corpus`,
      ];
      expect(
        categoryCheck(bundle, {
          ...audit,
          categories: patchCategory(audit.categories, morning.name, {
            title_en: "Another title",
          }),
        }).problems,
      ).toEqual(differs);
      expect(
        categoryCheck(bundle, {
          ...audit,
          categories: patchCategory(audit.categories, morning.name, {
            is_daily_routine: false,
          }),
        }).problems,
      ).toEqual(differs);
    });

    it("refuses a Situational Category that is missing", async () => {
      const { bundle, audit } = await seededState();
      expect(
        categoryCheck(bundle, {
          ...audit,
          categories: audit.categories.filter((category) => category.name !== "anxiety"),
        }).problems,
      ).toEqual([`Situational Category "anxiety" is missing`]);
    });

    it("measures each Situational Category against its own floor", async () => {
      const { bundle, audit } = await seededState();
      const floor = SITUATIONAL_CATEGORY_MINIMUMS.illness;
      const withoutIllness = audit.memberships.filter(
        (membership) => membership.type_id !== typeId("illness"),
      );
      expect(
        categoryCheck(bundle, { ...audit, memberships: withoutIllness }).problems,
      ).toEqual([
        `Situational Category "illness" links 0 Adhkar, fewer than ${floor.linked}`,
        `Situational Category "illness" holds 0 newly added Adhkar, fewer than ${floor.newAdhkar}`,
      ]);
    });

    it("refuses fewer Adhkar live than the Corpus can hold", async () => {
      const { bundle, audit } = await seededState();
      const problems = categoryCheck(bundle, {
        ...audit,
        rows: audit.rows.slice(0, MIN_UNIQUE_ADHKAR - 1),
      }).problems;
      expect(problems).toContain(
        `${MIN_UNIQUE_ADHKAR - 1} Adhkar live, fewer than ${MIN_UNIQUE_ADHKAR}`,
      );
    });

    it("names a pinned v1 row that is missing", async () => {
      const { bundle, audit, filled } = await seededState();
      expect(
        categoryCheck(bundle, {
          ...audit,
          rows: dropRows(audit.rows, filled.id),
        }).problems,
      ).toContain(`pinned v1 row ${filled.id} is missing`);
    });

    it("deduplicates repeated memberships before checking category floors", async () => {
      const { bundle, audit } = await seededState();
      const illnessId = typeId("illness");
      const firstIllness = mustHave(
        audit.memberships.find((link) => link.type_id === illnessId),
        "illness membership",
      );
      const duplicated = [
        ...audit.memberships.filter((link) => link.type_id !== illnessId),
        firstIllness,
        firstIllness,
        firstIllness,
        firstIllness,
      ];
      const floor = SITUATIONAL_CATEGORY_MINIMUMS.illness;
      expect(
        categoryCheck(bundle, { ...audit, memberships: duplicated }).problems,
      ).toEqual([
        `Situational Category "illness" links 1 Adhkar, fewer than ${floor.linked}`,
        `Situational Category "illness" holds 1 newly added Adhkar, fewer than ${floor.newAdhkar}`,
      ]);
    });
  });

  describe("probeCheck", () => {
    const unitVector = [new Array(EMBEDDING_DIMENSIONS).fill(0.01)];
    const embedStub = async () => unitVector;
    const retryHooks = { sleep: async () => undefined, random: () => 0 };

    const resultRow = (
      category: { title_ar: string; title_en: string },
      overrides: Record<string, unknown> = {},
    ) => ({
      id: "00000000-0000-4000-8000-000000000001",
      dhikr: "ذِكْرٌ",
      translation: "Dhikr",
      transliteration: "Dhikr",
      bless: "فضل",
      bless_en: "Virtue",
      repeat: 1,
      audio: null,
      narrator_ar: "راوٍ",
      narrator_en: "Narrator",
      source_book_ar: "صحيح البخاري",
      source_book_en: "Sahih al-Bukhari",
      hadith_number: "1",
      grade_ar: "صحيح",
      grade_en: "Sahih",
      source_url: "https://sunnah.com/bukhari:1",
      hisn_number: 1,
      categories_ar: [category.title_ar],
      categories_en: [category.title_en],
      rrf_score: 0.03,
      semantic_similarity: 0.85,
      ...overrides,
    });

    const categoryFor = (bundle: ICorpusBundle, name: string) =>
      mustHave(
        bundle.categories.find((entry) => entry.name === name),
        `category "${name}"`,
      );

    it("passes all three probes with valid similarity, matching bilingual categories, and complete citations", async () => {
      const { bundle } = await seededState();
      const anxiety = categoryFor(bundle, "anxiety");
      const mosque = categoryFor(bundle, "mosque");
      const searchHybrid: THybridSearchFn = async ({ query_text }) => [
        resultRow(query_text.includes("mosque") ? mosque : anxiety),
      ];

      const result = await probeCheck(bundle, searchHybrid, embedStub, retryHooks);
      expect(result.problems).toEqual([]);
      expect(result.summary).toBe("3 probes each found a member of their own Category");
    });

    it.each([
      { label: "null", similarity: null },
      { label: "zero", similarity: 0 },
      { label: "above 1", similarity: 1.1 },
    ])("rejects semantic similarity that is $label", async ({ similarity }) => {
      const { bundle } = await seededState();
      const anxiety = categoryFor(bundle, "anxiety");
      const searchHybrid: THybridSearchFn = async () => [
        resultRow(anxiety, { semantic_similarity: similarity }),
      ];

      const result = await probeCheck(bundle, searchHybrid, embedStub, retryHooks);
      expect(result.problems).toHaveLength(3);
      for (const problem of result.problems) {
        expect(problem).toContain("no result carries a semantic similarity inside (0, 1]");
      }
    });

    it("rejects when no result belongs to the probe category", async () => {
      const { bundle } = await seededState();
      const travel = categoryFor(bundle, "travel");
      const searchHybrid: THybridSearchFn = async () => [resultRow(travel)];

      const result = await probeCheck(bundle, searchHybrid, embedStub, retryHooks);
      expect(result.problems).toHaveLength(3);
      expect(result.problems[0]).toContain('none of the 1 results belongs to "');
    });

    it("rejects a matched row with a partial citation or missing bilingual categories", async () => {
      const { bundle } = await seededState();
      const anxiety = categoryFor(bundle, "anxiety");
      const mosque = categoryFor(bundle, "mosque");

      const partialCitation = await probeCheck(
        bundle,
        async ({ query_text }) => [
          resultRow(query_text.includes("mosque") ? mosque : anxiety, {
            narrator_en: null,
          }),
        ],
        embedStub,
        retryHooks,
      );
      expect(partialCitation.problems).toHaveLength(3);
      expect(partialCitation.problems[0]).toContain("half-filled Citation");

      const missingEn = await probeCheck(
        bundle,
        async ({ query_text }) => [
          resultRow(query_text.includes("mosque") ? mosque : anxiety, {
            categories_en: [],
          }),
        ],
        embedStub,
        retryHooks,
      );
      expect(missingEn.problems).toHaveLength(3);
      expect(missingEn.problems[0]).toContain("bilingual Categories");
    });

    it("reports an RPC error or malformed payload under the probe name", async () => {
      const { bundle } = await seededState();

      const rpcFail = await probeCheck(
        bundle,
        async () => {
          throw new Error("hybrid search failed: boom");
        },
        embedStub,
        retryHooks,
      );
      expect(rpcFail.problems).toEqual([
        "Arabic worry: hybrid search failed: boom",
        "English worry: hybrid search failed: boom",
        "control, the mosque: hybrid search failed: boom",
      ]);

      const malformed = await probeCheck(
        bundle,
        async () => [{ unexpected: true }],
        embedStub,
        retryHooks,
      );
      expect(malformed.problems).toHaveLength(3);
      expect(malformed.problems[0]).toMatch(/^Arabic worry: \d+ malformed values; /);
    });
  });

  describe("parityCheck", () => {
    it("refuses a live row that is in no Corpus file", async () => {
      const { bundle, audit } = await seededState();
      const taken = audit.rows.flatMap((row) =>
        row.hisn_number === null ? [] : [row.hisn_number],
      );
      const stray = {
        ...mustHave(audit.rows[0], "live row"),
        id: "stray-row",
        hisn_number: Math.max(...taken) + 1,
      };
      expect(parityCheck(bundle, [...audit.rows, stray]).problems).toEqual([
        `${audit.rows.length + 1} rows live while the Corpus holds ${audit.rows.length}`,
        "row stray-row is in no Corpus file",
      ]);
    });

    it("names a pinned v1 row and a new Dhikr that are missing", async () => {
      const { bundle, audit, filled, added } = await seededState();
      expect(
        parityCheck(bundle, dropRows(audit.rows, filled.id, idOf(added))).problems,
      ).toEqual([
        `${audit.rows.length - 2} rows live while the Corpus holds ${audit.rows.length}`,
        `pinned v1 row ${filled.id} is missing`,
        `the Dhikr with Hisn number ${added.hisn_number} is missing`,
      ]);
    });
  });
});
