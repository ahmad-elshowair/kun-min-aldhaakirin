// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DAILY_ROUTINE_CATEGORY_NAMES,
  buildSearchText,
  type ICategory,
  type ICorpusBundle,
  type IMembership,
  type ISituationalDhikr,
  type IV1Enrichment,
} from "../../scripts/lib/corpus";
import {
  runSeedPipeline,
  type ILiveCategoryRow,
  type ILiveDhikrRow,
  type ILiveMembershipRow,
  type ISeedRepository,
} from "../../scripts/lib/seed-engine";

// ───── FIXTURES ──────────────────────────────

const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const typeId = (name: string): string => `type-${name}`;

const DAILY: ICategory[] = DAILY_ROUTINE_CATEGORY_NAMES.map((name) => ({
  name,
  title_ar: `عنوان ${name}`,
  title_en: `Title ${name}`,
  is_daily_routine: true,
}));

const SITUATIONAL: ICategory[] = ["anxiety", "protection", "travel"].map(
  (name) => ({
    name,
    title_ar: `عنوان ${name}`,
    title_en: `Title ${name}`,
    is_daily_routine: false,
  }),
);

const review = { checked_by: "test", checked_on: "2026-12-20" };

const v1Enrichment = (
  n: number,
  overrides: Partial<IV1Enrichment> = {},
): IV1Enrichment => ({
  id: uuid(n),
  hisn_number: 100 + n,
  hisn_ref_number: null,
  bless_en: null,
  narrator_ar: "راوٍ",
  narrator_en: "Narrator",
  source_book_ar: "صحيح البخاري",
  source_book_en: "Sahih al-Bukhari",
  hadith_number: String(n),
  grade_ar: "صحيح",
  grade_en: "Sahih",
  source_url: `https://sunnah.com/bukhari:${n}`,
  situation_tags: ["تسبيح"],
  situational_memberships: [],
  review,
  ...overrides,
});

const situationalDhikr = (
  hisnNumber: number,
  memberships: IMembership[],
  overrides: Partial<ISituationalDhikr> = {},
): ISituationalDhikr => ({
  hisn_number: hisnNumber,
  dhikr: `ذِكْرٌ ${hisnNumber}`,
  translation: `Dhikr ${hisnNumber}`,
  transliteration: null,
  bless: null,
  bless_en: null,
  repeat: 1,
  audio: null,
  narrator_ar: "راوٍ",
  narrator_en: "Narrator",
  source_book_ar: "صحيح مسلم",
  source_book_en: "Sahih Muslim",
  hadith_number: String(hisnNumber),
  grade_ar: "حسن",
  grade_en: "Hasan",
  source_url: `https://sunnah.com/muslim:${hisnNumber}`,
  situation_tags: ["ذكر"],
  memberships,
  review,
  ...overrides,
});

/** The row numbers the fixtures single out. */
const SHARED = 1;
const DUPLICATE_TEXT = 2;
const UNCATEGORIZED = 57;
const NEW_HISN = [201, 202];

function corpus(): ICorpusBundle {
  const v1Enrichments = Array.from({ length: 57 }, (_unused, index) =>
    v1Enrichment(index + 1),
  );
  // One pair of live rows shares its text; exactly one of them carries the Hisn number.
  v1Enrichments[DUPLICATE_TEXT - 1] = v1Enrichment(DUPLICATE_TEXT, {
    hisn_number: null,
  });
  // Two v1 rows also belong to a Situational Category: one Daily-routine row and the uncategorized one.
  v1Enrichments[SHARED - 1] = v1Enrichment(SHARED, {
    situational_memberships: [{ category: "protection", order: 1 }],
  });
  v1Enrichments[UNCATEGORIZED - 1] = v1Enrichment(UNCATEGORIZED, {
    situation_tags: ["حماية"],
    situational_memberships: [{ category: "protection", order: 2 }],
  });

  return {
    categories: [...DAILY, ...SITUATIONAL],
    v1Enrichments,
    situationalAdhkar: [
      situationalDhikr(NEW_HISN[0]!, [{ category: "anxiety", order: 1 }]),
      situationalDhikr(NEW_HISN[1]!, [
        { category: "anxiety", order: 2 },
        { category: "travel", order: 1 },
      ]),
    ],
  };
}

// ───── IN-MEMORY DATABASE ──────────────────────────────

interface ILiveState {
  categories: ILiveCategoryRow[];
  adhkar: ILiveDhikrRow[];
  memberships: ILiveMembershipRow[];
}

const V1_CORE_FIELDS = [
  "dhikr",
  "translation",
  "transliteration",
  "bless",
  "repeat",
  "audio",
] as const;

/** The database as it is before the first seed: v2 columns empty, text stale, a third of the rows embedded. */
function liveBaseline(bundle: ICorpusBundle): ILiveState {
  const categories: ILiveCategoryRow[] = DAILY.map((category) => ({
    id: typeId(category.name),
    ...category,
  }));

  const adhkar: ILiveDhikrRow[] = bundle.v1Enrichments.map(
    (enrichment, index) => ({
      id: enrichment.id,
      dhikr: index === DUPLICATE_TEXT - 1 ? "ذِكْرٌ 1" : `ذِكْرٌ ${index + 1}`,
      translation: `Translation ${index + 1}`,
      transliteration: `Transliteration ${index + 1}`,
      bless: index % 4 === 0 ? "ثَوَابٌ" : null,
      bless_en: null,
      repeat: index + 1,
      audio: index % 2 === 0 ? `https://example.test/${index + 1}.mp3` : null,
      narrator_ar: null,
      narrator_en: null,
      source_book_ar: null,
      source_book_en: null,
      hadith_number: null,
      grade_ar: null,
      grade_en: null,
      source_url: null,
      hisn_number: null,
      situation_tags: [],
      search_text: `stale search text ${index + 1}`,
      has_embedding: index % 3 === 0,
    }),
  );

  // 56 rows are linked across the four Daily-routine Categories; the last row is linked to none.
  const linked = adhkar.filter((row) => row.id !== uuid(UNCATEGORIZED));
  const memberships: ILiveMembershipRow[] = linked.flatMap((row, index) => {
    const links = [
      {
        dhikr_id: row.id,
        type_id: typeId(DAILY[index % DAILY.length]!.name),
        order: index + 1,
      },
    ];
    // A fifth of the linked rows sits in a second Daily-routine Category.
    if (index % 5 === 0) {
      links.push({
        dhikr_id: row.id,
        type_id: typeId(DAILY[(index + 2) % DAILY.length]!.name),
        order: index + 1,
      });
    }
    return links;
  });

  return { categories, adhkar, memberships };
}

/**
 * An in-memory public schema that enforces what the real one does: the two
 * unique indexes, the v1 core fields no seed may write, and the Daily-routine
 * links no seed may touch. Every call is logged so a plan's order can be read.
 */
function fakeSeedRepository(state: ILiveState) {
  const calls: string[] = [];
  const searchTexts = new Map<string, string>();
  let nextId = 1;

  const isDailyCategory = (typeId: string): boolean =>
    state.categories.some(
      (category) => category.id === typeId && category.is_daily_routine,
    ) ?? false;

  const assertHisnUnique = (): void => {
    const owners = new Map<number, string>();
    for (const row of state.adhkar) {
      if (row.hisn_number === null) continue;
      const owner = owners.get(row.hisn_number);
      if (owner !== undefined) {
        throw new Error(
          `duplicate key value violates unique constraint "adhkar_hisn_number_unique_idx"`,
        );
      }
      owners.set(row.hisn_number, row.id);
    }
  };

  const linkKey = (row: { dhikr_id: string; type_id: string }): string =>
    `${row.dhikr_id}@${row.type_id}`;

  const repo: ISeedRepository = {
    async fetchSnapshot() {
      calls.push("fetchSnapshot");
      return structuredClone(state);
    },

    async upsertSituationalCategories(rows) {
      calls.push(
        `upsertSituationalCategories:${rows.map((row) => row.name).join(",")}`,
      );
      for (const row of rows) {
        if (row.is_daily_routine) {
          throw new Error("a Daily-routine Category must never be upserted");
        }
        const existing = state.categories.find(
          (category) => category.name === row.name,
        );
        if (existing) Object.assign(existing, row);
        else state.categories.push({ id: typeId(row.name), ...row });
      }
      return rows.map(
        (row) =>
          state.categories.find((category) => category.name === row.name)!,
      );
    },

    async clearHisnNumbers(ids) {
      calls.push(`clearHisnNumbers:${ids.join(",")}`);
      for (const id of ids) {
        state.adhkar.find((row) => row.id === id)!.hisn_number = null;
      }
    },

    async updateV1Dhikr(id, patch) {
      calls.push(`updateV1Dhikr:${id}`);
      if (V1_CORE_FIELDS.some((field) => field in patch)) {
        throw new Error("a v1 core field must never be written");
      }
      Object.assign(state.adhkar.find((row) => row.id === id)!, patch);
      assertHisnUnique();
    },

    async updateSituationalDhikr(id, patch) {
      calls.push(`updateSituationalDhikr:${id}`);
      Object.assign(state.adhkar.find((row) => row.id === id)!, patch);
      assertHisnUnique();
    },

    async insertSituationalDhikr(row) {
      const id = uuid(9000 + nextId);
      nextId += 1;
      calls.push(`insertSituationalDhikr:${row.hisn_number}:${id}`);
      state.adhkar.push({
        ...structuredClone(row),
        id,
        search_text: null,
        has_embedding: false,
      });
      assertHisnUnique();
      return { id, hisn_number: row.hisn_number };
    },

    async upsertMemberships(rows) {
      calls.push(`upsertMemberships:${rows.map(linkKey).join(",")}`);
      for (const row of rows) {
        if (isDailyCategory(row.type_id)) {
          throw new Error("a Daily-routine link must never be upserted");
        }
        const existing = state.memberships.find(
          (link) => linkKey(link) === linkKey(row),
        );
        if (existing) existing.order = row.order;
        else state.memberships.push({ ...row });
      }
    },

    async deleteMemberships(rows) {
      calls.push(`deleteMemberships:${rows.map(linkKey).join(",")}`);
      for (const row of rows) {
        if (isDailyCategory(row.type_id)) {
          throw new Error("a Daily-routine link must never be deleted");
        }
        state.memberships = state.memberships.filter(
          (link) => linkKey(link) !== linkKey(row),
        );
      }
    },

    async updateSearchText(id, searchText, invalidateEmbedding) {
      calls.push(`updateSearchText:${id}:${invalidateEmbedding}`);
      searchTexts.set(id, searchText);
      const row = state.adhkar.find((candidate) => candidate.id === id)!;
      row.search_text = searchText;
      if (invalidateEmbedding) row.has_embedding = false;
    },
  };

  return { repo, calls, searchTexts };
}

const options = { dryRun: false, now: () => 0 };

const dailyRoutineLinks = (state: ILiveState): string[] =>
  state.memberships
    .filter((link) =>
      state.categories.some(
        (category) => category.id === link.type_id && category.is_daily_routine,
      ),
    )
    .map((link) => `${link.dhikr_id}@${link.type_id}#${link.order}`)
    .sort();

const rowOf = (state: ILiveState, id: string): ILiveDhikrRow =>
  state.adhkar.find((row) => row.id === id)!;

/** The search text a row must end with: its own text, tags and every Category it is linked to. */
const expectedSearchText = (
  row: Parameters<typeof buildSearchText>[0],
  categoryNames: string[],
  bundle: ICorpusBundle,
): string =>
  buildSearchText(
    row,
    categoryNames.map(
      (name) => bundle.categories.find((category) => category.name === name)!,
    ),
  );

const FIRST_RUN = {
  mode: "live",
  categoriesUpserted: 3,
  v1Updated: 57,
  v1Unchanged: 0,
  situationalInserted: 2,
  situationalUpdated: 0,
  situationalUnchanged: 0,
  orphanLiveRows: 0,
  membershipsUpserted: 5,
  situationalMembershipsPruned: 0,
  searchTextRefreshed: 59,
};

// ───── DRY RUN ──────────────────────────────

describe("runSeedPipeline dry run", () => {
  it("plans the first live run without a single write", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const before = structuredClone(state);
    const fake = fakeSeedRepository(state);

    const summary = await runSeedPipeline(bundle, fake.repo, {
      dryRun: true,
      now: () => 0,
    });

    expect(summary).toEqual({
      ...FIRST_RUN,
      mode: "dry-run",
      embeddingsInvalidated: before.adhkar.filter((row) => row.has_embedding)
        .length,
      elapsedMs: 0,
    });
    expect(fake.calls).toEqual(["fetchSnapshot"]);
    expect(state).toEqual(before);
  });

  it("plans no change once the Corpus is live", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);
    await runSeedPipeline(bundle, fake.repo, options);
    const before = structuredClone(state);
    fake.calls.length = 0;

    const summary = await runSeedPipeline(bundle, fake.repo, { dryRun: true });

    expect(summary).toMatchObject({
      mode: "dry-run",
      categoriesUpserted: 0,
      v1Updated: 0,
      v1Unchanged: 57,
      situationalInserted: 0,
      situationalUpdated: 0,
      situationalUnchanged: 2,
      membershipsUpserted: 0,
      situationalMembershipsPruned: 0,
      searchTextRefreshed: 0,
      embeddingsInvalidated: 0,
    });
    expect(fake.calls).toEqual(["fetchSnapshot"]);
    expect(state).toEqual(before);
  });
});

// ───── FIRST LIVE RUN ──────────────────────────────

describe("runSeedPipeline first live run", () => {
  it("reports the planned counts and updates every v1 row before any new row is inserted", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const embedded = state.adhkar.filter((row) => row.has_embedding).length;
    const fake = fakeSeedRepository(state);

    const summary = await runSeedPipeline(bundle, fake.repo, options);

    expect(summary).toEqual({
      ...FIRST_RUN,
      embeddingsInvalidated: embedded,
      elapsedMs: 0,
    });

    const lastV1Update = fake.calls.lastIndexOf(`updateV1Dhikr:${uuid(57)}`);
    const firstInsert = fake.calls.findIndex((call) =>
      call.startsWith("insertSituationalDhikr:"),
    );
    const firstMembershipWrite = fake.calls.findIndex((call) =>
      call.startsWith("upsertMemberships:"),
    );
    const firstSearchText = fake.calls.findIndex((call) =>
      call.startsWith("updateSearchText:"),
    );

    // The uncategorized row has no Daily-routine link to find it by, so its update proves matching by id alone.
    expect(fake.calls).toContain(`updateV1Dhikr:${uuid(UNCATEGORIZED)}`);
    expect(lastV1Update).toBeGreaterThan(0);
    expect(firstInsert).toBeGreaterThan(lastV1Update);
    expect(firstMembershipWrite).toBeGreaterThan(firstInsert);
    expect(firstSearchText).toBeGreaterThan(firstMembershipWrite);
    expect(fake.calls).not.toContain(`clearHisnNumbers:${uuid(1)}`);
    expect(
      fake.calls.filter((call) => call.startsWith("clearHisnNumbers:")),
    ).toEqual([]);
  });

  it("keeps every v1 core field, audio link, and Hisn number as it was or as the Corpus says", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const before = structuredClone(state);
    const fake = fakeSeedRepository(state);

    await runSeedPipeline(bundle, fake.repo, options);

    for (const live of before.adhkar) {
      const after = rowOf(state, live.id);
      for (const field of V1_CORE_FIELDS) {
        expect(after[field], `${live.id} ${field}`).toBe(live[field]);
      }
    }
    const duplicate = bundle.v1Enrichments[DUPLICATE_TEXT - 1]!;
    expect(rowOf(state, duplicate.id).dhikr).toBe(
      rowOf(state, uuid(SHARED)).dhikr,
    );
    expect(rowOf(state, duplicate.id).hisn_number).toBeNull();
    expect(rowOf(state, uuid(SHARED)).hisn_number).toBe(101);
    expect(state.adhkar).toHaveLength(59);
  });

  it("fills the v2 columns of a v1 row from the Corpus, the empty Citation included", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);
    const empty = v1Enrichment(40, {
      narrator_ar: null,
      narrator_en: null,
      source_book_ar: null,
      source_book_en: null,
      hadith_number: null,
      grade_ar: null,
      grade_en: null,
      source_url: null,
    });
    bundle.v1Enrichments[39] = empty;

    await runSeedPipeline(bundle, fake.repo, options);

    expect(rowOf(state, empty.id)).toMatchObject({
      hisn_number: 140,
      bless_en: null,
      narrator_ar: null,
      source_url: null,
      situation_tags: ["تسبيح"],
    });
    expect(rowOf(state, uuid(3))).toMatchObject({
      hisn_number: 103,
      narrator_en: "Narrator",
      source_url: "https://sunnah.com/bukhari:3",
      situation_tags: ["تسبيح"],
    });
  });

  it("stores each new Dhikr once, with its Citation, no audio, and links shared v1 rows instead of copying them", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const before = structuredClone(state);
    const fake = fakeSeedRepository(state);

    await runSeedPipeline(bundle, fake.repo, options);

    for (const item of bundle.situationalAdhkar) {
      const rows = state.adhkar.filter(
        (row) => row.hisn_number === item.hisn_number,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        dhikr: item.dhikr,
        translation: item.translation,
        repeat: 1,
        audio: null,
        narrator_en: "Narrator",
        source_book_en: "Sahih Muslim",
        hadith_number: item.hadith_number,
        grade_ar: "حسن",
        source_url: `https://sunnah.com/muslim:${item.hisn_number}`,
        situation_tags: ["ذكر"],
      });
    }

    // No second row was created for a v1 Dhikr that also belongs to a Situational Category.
    const shared = rowOf(state, uuid(SHARED));
    expect(
      state.adhkar.filter((row) => row.dhikr === shared.dhikr),
    ).toHaveLength(2);
    expect(state.adhkar.filter((row) => row.id === uuid(SHARED))).toHaveLength(
      1,
    );
    expect(
      state.memberships.some(
        (link) =>
          link.dhikr_id === uuid(SHARED) &&
          link.type_id === typeId("protection") &&
          link.order === 1,
      ),
    ).toBe(true);
    // The uncategorized v1 row gains its Situational link and still no Daily-routine one.
    expect(
      state.memberships.filter((link) => link.dhikr_id === uuid(UNCATEGORIZED)),
    ).toEqual([
      {
        dhikr_id: uuid(UNCATEGORIZED),
        type_id: typeId("protection"),
        order: 2,
      },
    ]);
    expect(before.memberships).toEqual(
      before.memberships.filter(
        (link) => link.dhikr_id !== uuid(UNCATEGORIZED),
      ),
    );
  });

  it("leaves every Daily-routine link and its order exactly as it was", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const before = structuredClone(state);
    const fake = fakeSeedRepository(state);

    await runSeedPipeline(bundle, fake.repo, options);

    expect(dailyRoutineLinks(state)).toEqual(dailyRoutineLinks(before));
    expect(state.memberships).toHaveLength(before.memberships.length + 5);
  });

  it("rewrites search_text for every Dhikr from its final text, tags, and Categories", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);

    await runSeedPipeline(bundle, fake.repo, options);

    const linkedCategories = (dhikrId: string): string[] =>
      state.memberships
        .filter((link) => link.dhikr_id === dhikrId)
        .map(
          (link) =>
            state.categories.find((category) => category.id === link.type_id)!
              .name,
        );

    for (const enrichment of bundle.v1Enrichments) {
      const row = rowOf(state, enrichment.id);
      const text = expectedSearchText(
        {
          dhikr: row.dhikr,
          translation: row.translation,
          transliteration: row.transliteration,
          bless: row.bless,
          bless_en: enrichment.bless_en,
          situation_tags: enrichment.situation_tags,
        },
        linkedCategories(enrichment.id),
        bundle,
      );
      expect(row.search_text, enrichment.id).toBe(text);
    }

    for (const item of bundle.situationalAdhkar) {
      const row = state.adhkar.find(
        (candidate) => candidate.hisn_number === item.hisn_number,
      )!;
      expect(row.search_text).toBe(
        expectedSearchText(item, linkedCategories(row.id), bundle),
      );
    }
  });

  it("clears the vector exactly on the refreshed rows that held one", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);

    const summary = await runSeedPipeline(bundle, fake.repo, options);

    const invalidated = fake.calls.filter((call) =>
      call.endsWith(":true"),
    ).length;
    const kept = fake.calls.filter(
      (call) => call.startsWith("updateSearchText:") && call.endsWith(":false"),
    );
    expect(invalidated).toBe(summary.embeddingsInvalidated);
    expect(invalidated + kept.length).toBe(59);
    expect(state.adhkar.filter((row) => row.has_embedding)).toHaveLength(0);
  });
});

// ───── SECOND RUN ──────────────────────────────

describe("runSeedPipeline second run", () => {
  it("writes nothing, inserts nothing, and invalidates nothing", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);
    await runSeedPipeline(bundle, fake.repo, options);
    // An embedding run has filled every vector since.
    for (const row of state.adhkar) row.has_embedding = true;
    const before = structuredClone(state);
    fake.calls.length = 0;

    const summary = await runSeedPipeline(bundle, fake.repo, options);

    expect(summary).toEqual({
      ...FIRST_RUN,
      categoriesUpserted: 0,
      v1Updated: 0,
      v1Unchanged: 57,
      situationalInserted: 0,
      situationalUnchanged: 2,
      membershipsUpserted: 0,
      searchTextRefreshed: 0,
      embeddingsInvalidated: 0,
      elapsedMs: 0,
    });
    expect(fake.calls).toEqual(["fetchSnapshot"]);
    expect(state).toEqual(before);
    expect(state.adhkar).toHaveLength(59);
  });

  it("updates a corrected new Dhikr in place, found by its Hisn number", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);
    await runSeedPipeline(bundle, fake.repo, options);
    const corrected = bundle.situationalAdhkar[0]!;
    bundle.situationalAdhkar[0] = {
      ...corrected,
      translation: "A corrected translation",
    };
    const insertedId = state.adhkar.find(
      (row) => row.hisn_number === corrected.hisn_number,
    )!.id;
    fake.calls.length = 0;

    const summary = await runSeedPipeline(bundle, fake.repo, options);

    expect(summary).toMatchObject({
      situationalInserted: 0,
      situationalUpdated: 1,
      situationalUnchanged: 1,
      searchTextRefreshed: 1,
    });
    expect(fake.calls).toContain(`updateSituationalDhikr:${insertedId}`);
    expect(
      fake.calls.filter((call) => call.startsWith("insertSituationalDhikr:")),
    ).toEqual([]);
    expect(state.adhkar).toHaveLength(59);
    expect(rowOf(state, insertedId).translation).toBe(
      "A corrected translation",
    );
    expect(rowOf(state, insertedId).search_text).toContain(
      "a corrected translation",
    );
  });
});

// ───── HISN NUMBER CHANGES ──────────────────────────────

describe("runSeedPipeline hisn_number changes", () => {
  /** Seeds once, then swaps or moves Hisn numbers between two v1 rows and runs again. */
  async function reseedingWith(change: (b: ICorpusBundle) => void): Promise<{
    summary: Awaited<ReturnType<typeof runSeedPipeline>>;
    fake: ReturnType<typeof fakeSeedRepository>;
    state: ILiveState;
  }> {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);
    await runSeedPipeline(bundle, fake.repo, options);
    change(bundle);
    fake.calls.length = 0;
    const summary = await runSeedPipeline(bundle, fake.repo, options);
    return { summary, fake, state };
  }

  it("swaps two v1 rows' Hisn numbers in two passes, so the unique index is never crossed", async () => {
    const { summary, fake, state } = await reseedingWith((bundle) => {
      const first = bundle.v1Enrichments[2]!;
      const second = bundle.v1Enrichments[3]!;
      bundle.v1Enrichments[2] = { ...first, hisn_number: second.hisn_number };
      bundle.v1Enrichments[3] = { ...second, hisn_number: first.hisn_number };
    });

    expect(summary).toMatchObject({
      v1Updated: 2,
      v1Unchanged: 55,
      searchTextRefreshed: 0,
    });
    const clearAt = fake.calls.indexOf(
      `clearHisnNumbers:${uuid(3)},${uuid(4)}`,
    );
    expect(clearAt).toBeGreaterThan(0);
    expect(fake.calls.indexOf(`updateV1Dhikr:${uuid(3)}`)).toBeGreaterThan(
      clearAt,
    );
    expect(fake.calls.indexOf(`updateV1Dhikr:${uuid(4)}`)).toBeGreaterThan(
      clearAt,
    );
    expect(rowOf(state, uuid(3)).hisn_number).toBe(104);
    expect(rowOf(state, uuid(4)).hisn_number).toBe(103);
  });

  it("clears the old number only on rows whose number changes", async () => {
    const { fake, state } = await reseedingWith((bundle) => {
      bundle.v1Enrichments[5] = {
        ...bundle.v1Enrichments[5]!,
        hisn_number: 999,
      };
    });

    expect(
      fake.calls.filter((call) => call.startsWith("clearHisnNumbers:")),
    ).toEqual([`clearHisnNumbers:${uuid(6)}`]);
    expect(rowOf(state, uuid(6)).hisn_number).toBe(999);
  });

  it("clears a Hisn number that drops to null", async () => {
    const { fake, state } = await reseedingWith((bundle) => {
      bundle.v1Enrichments[7] = {
        ...bundle.v1Enrichments[7]!,
        hisn_number: null,
      };
    });

    expect(
      fake.calls.filter((call) => call.startsWith("clearHisnNumbers:")),
    ).toEqual([`clearHisnNumbers:${uuid(8)}`]);
    expect(rowOf(state, uuid(8)).hisn_number).toBeNull();
  });

  it("releases a Hisn number dropped to null before an earlier v1 row claims it", async () => {
    const { summary, fake, state } = await reseedingWith((bundle) => {
      const released = bundle.v1Enrichments[7]!;
      const claimer = bundle.v1Enrichments[DUPLICATE_TEXT - 1]!;
      bundle.v1Enrichments[DUPLICATE_TEXT - 1] = {
        ...claimer,
        hisn_number: released.hisn_number,
      };
      bundle.v1Enrichments[7] = { ...released, hisn_number: null };
    });

    expect(summary).toMatchObject({ v1Updated: 2, v1Unchanged: 55 });
    const clearAt = fake.calls.indexOf(`clearHisnNumbers:${uuid(8)}`);
    expect(clearAt).toBeGreaterThanOrEqual(0);
    expect(
      fake.calls.indexOf(`updateV1Dhikr:${uuid(DUPLICATE_TEXT)}`),
    ).toBeGreaterThan(clearAt);
    expect(rowOf(state, uuid(DUPLICATE_TEXT)).hisn_number).toBe(108);
    expect(rowOf(state, uuid(8)).hisn_number).toBeNull();
  });
});

// ───── CONTENT EDITS ──────────────────────────────

describe("runSeedPipeline content edits", () => {
  /** Seeds once, gives every row a vector, lets `prepare` change that, then applies one Corpus edit and runs again. */
  async function reseedingWith(
    change: (b: ICorpusBundle) => void,
    prepare: (state: ILiveState) => () => undefined = () => () => undefined,
  ): Promise<{
    summary: Awaited<ReturnType<typeof runSeedPipeline>>;
    fake: ReturnType<typeof fakeSeedRepository>;
  }> {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);
    await runSeedPipeline(bundle, fake.repo, options);
    for (const row of state.adhkar) row.has_embedding = true;
    prepare(state)();
    change(bundle);
    fake.calls.length = 0;
    const summary = await runSeedPipeline(bundle, fake.repo, options);
    return { summary, fake };
  }

  const searchTextCalls = (calls: readonly string[]): string[] =>
    calls.filter((call) => call.startsWith("updateSearchText:"));

  it("refreshes search_text and resets the vector only on the row whose tags changed", async () => {
    const edited = uuid(10);
    const { summary, fake } = await reseedingWith((bundle) => {
      bundle.v1Enrichments[9] = {
        ...bundle.v1Enrichments[9]!,
        situation_tags: ["تسبيح", "حمد"],
      };
    });

    expect(summary).toMatchObject({
      v1Updated: 1,
      searchTextRefreshed: 1,
      embeddingsInvalidated: 1,
    });
    expect(searchTextCalls(fake.calls)).toEqual([
      `updateSearchText:${edited}:true`,
    ]);
    expect(fake.searchTexts.get(edited)).toContain("تسبيح حمد");
  });

  it("refreshes a row that had no vector without counting an invalidation", async () => {
    const edited = uuid(11);
    const { summary, fake } = await reseedingWith(
      (bundle) => {
        bundle.v1Enrichments[10] = {
          ...bundle.v1Enrichments[10]!,
          situation_tags: ["ذكر"],
        };
      },
      (state) => () => {
        rowOf(state, edited).has_embedding = false;
      },
    );

    expect(summary).toMatchObject({
      searchTextRefreshed: 1,
      embeddingsInvalidated: 0,
    });
    expect(searchTextCalls(fake.calls)).toEqual([
      `updateSearchText:${edited}:false`,
    ]);
  });

  it("refreshes every member of a Category whose title changed", async () => {
    const { summary, fake } = await reseedingWith((bundle) => {
      bundle.categories = bundle.categories.map((category) =>
        category.name === "anxiety"
          ? { ...category, title_en: "Worry & Grief" }
          : category,
      );
    });

    const anxietyIds = fake.calls
      .filter((call) => call.startsWith("updateSearchText:"))
      .map((call) => call.split(":")[1]);
    expect(summary).toMatchObject({
      categoriesUpserted: 1,
      searchTextRefreshed: 2,
      embeddingsInvalidated: 2,
    });
    expect([...anxietyIds].sort()).toEqual([uuid(9001), uuid(9002)]);
    for (const id of anxietyIds) {
      expect(fake.searchTexts.get(id)).toContain("worry & grief");
    }
  });

  it("counts an English Virtue as searchable text", async () => {
    const edited = uuid(12);
    const { summary, fake } = await reseedingWith((bundle) => {
      bundle.v1Enrichments[11] = {
        ...bundle.v1Enrichments[11]!,
        bless_en: "Whoever says it is rewarded",
      };
    });

    expect(summary).toMatchObject({ v1Updated: 1, searchTextRefreshed: 1 });
    expect(searchTextCalls(fake.calls)).toEqual([
      `updateSearchText:${edited}:true`,
    ]);
    expect(fake.searchTexts.get(edited)).toContain(
      "whoever says it is rewarded",
    );
  });
});

// ───── MEMBERSHIP SYNC ──────────────────────────────

describe("runSeedPipeline membership sync", () => {
  async function reseedingWith(change: (b: ICorpusBundle) => void): Promise<{
    summary: Awaited<ReturnType<typeof runSeedPipeline>>;
    fake: ReturnType<typeof fakeSeedRepository>;
    state: ILiveState;
  }> {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    const fake = fakeSeedRepository(state);
    await runSeedPipeline(bundle, fake.repo, options);
    change(bundle);
    fake.calls.length = 0;
    const summary = await runSeedPipeline(bundle, fake.repo, options);
    return { summary, fake, state };
  }

  it("prunes a Situational link removed from the Corpus and refreshes that row's search text", async () => {
    const { summary, fake, state } = await reseedingWith((bundle) => {
      bundle.v1Enrichments[SHARED - 1] = {
        ...bundle.v1Enrichments[SHARED - 1]!,
        situational_memberships: [],
      };
    });

    expect(summary).toMatchObject({
      situationalMembershipsPruned: 1,
      searchTextRefreshed: 1,
    });
    expect(fake.calls).toContain(
      `deleteMemberships:${uuid(SHARED)}@${typeId("protection")}`,
    );
    // Its two Daily-routine links (it sits in two Categories) are all that is left.
    expect(
      state.memberships.filter((link) => link.dhikr_id === uuid(SHARED)),
    ).toHaveLength(2);
    expect(fake.searchTexts.get(uuid(SHARED))).not.toContain(
      "title protection",
    );
  });

  it("moves a Situational link's order without touching its row's search text", async () => {
    const { summary, state } = await reseedingWith((bundle) => {
      bundle.v1Enrichments[UNCATEGORIZED - 1] = {
        ...bundle.v1Enrichments[UNCATEGORIZED - 1]!,
        situational_memberships: [{ category: "protection", order: 5 }],
      };
    });

    expect(summary).toMatchObject({
      membershipsUpserted: 1,
      searchTextRefreshed: 0,
    });
    expect(
      state.memberships.find((link) => link.dhikr_id === uuid(UNCATEGORIZED))!
        .order,
    ).toBe(5);
  });

  it("links a new Category for a row that had none there", async () => {
    const { summary, fake } = await reseedingWith((bundle) => {
      bundle.v1Enrichments[20] = {
        ...bundle.v1Enrichments[20]!,
        situational_memberships: [{ category: "travel", order: 9 }],
      };
    });

    expect(summary).toMatchObject({
      membershipsUpserted: 1,
      searchTextRefreshed: 1,
    });
    expect(fake.calls).toContain(
      `upsertMemberships:${uuid(21)}@${typeId("travel")}`,
    );
  });
});

// ───── PREFLIGHT ──────────────────────────────

describe("runSeedPipeline preflight", () => {
  async function expectRefused(
    corrupt: (state: ILiveState, bundle: ICorpusBundle) => void,
    expected: RegExp,
  ): Promise<void> {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    corrupt(state, bundle);
    const before = structuredClone(state);
    const fake = fakeSeedRepository(state);

    await expect(runSeedPipeline(bundle, fake.repo, options)).rejects.toThrow(
      expected,
    );

    expect(fake.calls).toEqual(["fetchSnapshot"]);
    expect(state).toEqual(before);
  }

  it("refuses a pinned v1 row that is missing live", async () => {
    await expectRefused(
      (state) => {
        state.adhkar = state.adhkar.filter((row) => row.id !== uuid(30));
      },
      new RegExp(`pinned v1 row[\\s\\S]*${uuid(30)}`),
    );
  });

  it.each([
    { label: "without a Hisn number", hisnNumber: null },
    { label: "with a Hisn number the Corpus no longer holds", hisnNumber: 777 },
  ])(
    "refuses a live row $label that is neither pinned nor matched",
    async ({ hisnNumber }) => {
      await expectRefused(
        (state) => {
          state.adhkar.push({
            ...structuredClone(state.adhkar[0]!),
            id: uuid(500),
            hisn_number: hisnNumber,
          });
        },
        new RegExp(`${uuid(500)}[\\s\\S]*neither a pinned v1 row`),
      );
    },
  );

  it("refuses a Daily-routine Category whose title drifted, naming both titles", async () => {
    await expectRefused((state) => {
      state.categories.find(
        (category) => category.name === "morning",
      )!.title_en = "Morning";
    }, /Daily-routine Category "morning"[\s\S]*title_en[\s\S]*"Morning"[\s\S]*"Title morning"/);
  });

  it("refuses a Daily-routine Category no longer flagged as daily", async () => {
    await expectRefused((state) => {
      state.categories.find(
        (category) => category.name === "sleeping",
      )!.is_daily_routine = false;
    }, /Daily-routine Category "sleeping"[\s\S]*is_daily_routine/);
  });

  it("refuses a Daily-routine Category that is missing live", async () => {
    await expectRefused((state) => {
      state.categories = state.categories.filter(
        (category) => category.name !== "prayer",
      );
    }, /Daily-routine Category "prayer"[\s\S]*missing/);
  });

  it("refuses a Hisn number the Corpus gives a new Dhikr while a pinned v1 row holds it live", async () => {
    await expectRefused(
      (state) => {
        rowOf(state, uuid(4)).hisn_number = NEW_HISN[0]!;
      },
      new RegExp(`Hisn number ${NEW_HISN[0]}[\\s\\S]*${uuid(4)}`),
    );
  });

  it("refuses a dry run the same way, so a problem is found before any live attempt", async () => {
    const bundle = corpus();
    const state = liveBaseline(bundle);
    rowOf(state, uuid(4)).hisn_number = NEW_HISN[0]!;
    const fake = fakeSeedRepository(state);

    await expect(
      runSeedPipeline(bundle, fake.repo, { dryRun: true }),
    ).rejects.toThrow(/Hisn number 201/);
    expect(fake.calls).toEqual(["fetchSnapshot"]);
  });

  it("reports every problem at once", async () => {
    await expectRefused(
      (state) => {
        state.adhkar = state.adhkar.filter((row) => row.id !== uuid(30));
        state.categories.find(
          (category) => category.name === "morning",
        )!.title_en = "Morning";
        state.adhkar.push({
          ...structuredClone(state.adhkar[0]!),
          id: uuid(501),
        });
      },
      new RegExp(
        `${uuid(30)}[\\s\\S]*${uuid(501)}[\\s\\S]*Daily-routine Category "morning"`,
      ),
    );
  });
});
