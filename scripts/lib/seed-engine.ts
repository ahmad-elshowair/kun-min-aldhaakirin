import type { IDhikrV2 } from "../../src/definitions/adhkar";
import {
  DAILY_ROUTINE_CATEGORY_NAMES,
  buildSearchText,
  type ICategory,
  type ICorpusBundle,
  type ISearchTextInput,
  type ISearchTextCategory,
  type ISituationalDhikr,
  type IV1Enrichment,
  type TNullableCitation,
} from "./corpus";

// ───── LIVE ROWS ──────────────────────────────

export interface ILiveCategoryRow {
  id: string;
  name: string;
  title_ar: string | null;
  title_en: string | null;
  is_daily_routine: boolean;
}

export interface ILiveDhikrRow extends IDhikrV2 {
  situation_tags: string[];
  search_text: string | null;
  has_embedding: boolean;
}

export interface ILiveMembershipRow {
  dhikr_id: string;
  type_id: string;
  order: number;
}

export interface ISeedSnapshot {
  categories: ILiveCategoryRow[];
  adhkar: ILiveDhikrRow[];
  memberships: ILiveMembershipRow[];
}

// ───── WRITES ──────────────────────────────

/** Additive v2 columns only; v1 core fields are excluded by type. */
export type TV1EnrichmentPatch = Pick<
  IV1Enrichment,
  "hisn_number" | "hisn_ref_number" | "bless_en" | "situation_tags"
> &
  TNullableCitation;

export type TSituationalDhikrWrite = Omit<
  ISituationalDhikr,
  "memberships" | "review"
>;

export interface ISeedRepository {
  fetchSnapshot(): Promise<ISeedSnapshot>;
  /** Daily-routine Categories are never passed here. */
  upsertSituationalCategories(
    rows: readonly ICategory[],
  ): Promise<ILiveCategoryRow[]>;
  clearHisnNumbers(ids: readonly string[]): Promise<void>;
  updateV1Dhikr(id: string, patch: TV1EnrichmentPatch): Promise<void>;
  updateSituationalDhikr(
    id: string,
    patch: TSituationalDhikrWrite,
  ): Promise<void>;
  insertSituationalDhikr(
    row: TSituationalDhikrWrite,
  ): Promise<{ id: string; hisn_number: number }>;
  upsertMemberships(rows: readonly ILiveMembershipRow[]): Promise<void>;
  deleteMemberships(
    rows: ReadonlyArray<{ dhikr_id: string; type_id: string }>,
  ): Promise<void>;
  /** Writes `search_text` and clears `embedding` when `invalidateEmbedding` is true. */
  updateSearchText(
    id: string,
    searchText: string,
    invalidateEmbedding: boolean,
  ): Promise<void>;
}

export interface ISeedRunSummary {
  mode: "dry-run" | "live";
  categoriesUpserted: number;
  v1Updated: number;
  v1Unchanged: number;
  situationalInserted: number;
  situationalUpdated: number;
  situationalUnchanged: number;
  orphanLiveRows: number;
  membershipsUpserted: number;
  situationalMembershipsPruned: number;
  searchTextRefreshed: number;
  embeddingsInvalidated: number;
  elapsedMs: number;
}

// ───── CHANGE DETECTION ──────────────────────────────

const sameValue = (live: unknown, next: unknown): boolean =>
  Array.isArray(next)
    ? Array.isArray(live) &&
      live.length === next.length &&
      next.every((value, index) => value === live[index])
    : live === next;

function hasChanges(live: object, next: object): boolean {
  const liveRow = live as Record<string, unknown>;
  return Object.entries(next).some(
    ([column, nextValue]) => !sameValue(liveRow[column], nextValue),
  );
}

const v1PatchOf = (enrichment: IV1Enrichment): TV1EnrichmentPatch => {
  const patch: TV1EnrichmentPatch = {
    hisn_number: enrichment.hisn_number,
    hisn_ref_number: enrichment.hisn_ref_number,
    bless_en: enrichment.bless_en,
    narrator_ar: enrichment.narrator_ar,
    narrator_en: enrichment.narrator_en,
    source_book_ar: enrichment.source_book_ar,
    source_book_en: enrichment.source_book_en,
    hadith_number: enrichment.hadith_number,
    grade_ar: enrichment.grade_ar,
    grade_en: enrichment.grade_en,
    source_url: enrichment.source_url,
    situation_tags: enrichment.situation_tags,
  };
  return patch;
};

const situationalWriteOf = (
  item: ISituationalDhikr,
): TSituationalDhikrWrite => ({
  hisn_number: item.hisn_number,
  dhikr: item.dhikr,
  translation: item.translation,
  transliteration: item.transliteration,
  bless: item.bless,
  bless_en: item.bless_en,
  repeat: item.repeat,
  audio: item.audio,
  narrator_ar: item.narrator_ar,
  narrator_en: item.narrator_en,
  source_book_ar: item.source_book_ar,
  source_book_en: item.source_book_en,
  hadith_number: item.hadith_number,
  grade_ar: item.grade_ar,
  grade_en: item.grade_en,
  source_url: item.source_url,
  situation_tags: item.situation_tags,
});

// ───── ORPHANS ──────────────────────────────

/** Live rows neither pinned by id nor matched by a Situational `hisn_number`. */
export function findOrphanRows<
  Row extends { id: string; hisn_number: number | null },
>(bundle: ICorpusBundle, adhkar: readonly Row[]): Row[] {
  const pinnedIds = new Set(bundle.v1Enrichments.map((row) => row.id));
  const situationalHisnNumbers = new Set(
    bundle.situationalAdhkar.map((row) => row.hisn_number),
  );
  return adhkar.filter(
    (row) =>
      !pinnedIds.has(row.id) &&
      (row.hisn_number === null ||
        !situationalHisnNumbers.has(row.hisn_number)),
  );
}

// ───── PREFLIGHT ──────────────────────────────

const DAILY_ROUTINE_GUARDED_COLUMNS = [
  "title_ar",
  "title_en",
  "is_daily_routine",
] as const;

const list = (values: readonly (string | number)[]): string =>
  values.join(", ");

// Collect all preflight faults before the first write so nothing ends up half-seeded.
function preflightProblems(
  bundle: ICorpusBundle,
  snapshot: ISeedSnapshot,
): string[] {
  const problems: string[] = [];
  const liveById = new Map(snapshot.adhkar.map((row) => [row.id, row]));
  const pinnedIds = new Set(bundle.v1Enrichments.map((row) => row.id));
  const situationalHisnNumbers = new Set(
    bundle.situationalAdhkar.map((row) => row.hisn_number),
  );

  const missing = bundle.v1Enrichments.filter((row) => !liveById.has(row.id));
  if (missing.length > 0) {
    problems.push(
      `pinned v1 row ${list(missing.map((row) => row.id))} is missing live`,
    );
  }

  const orphans = findOrphanRows(bundle, snapshot.adhkar);
  if (orphans.length > 0) {
    problems.push(
      `live row ${list(orphans.map((row) => row.id))} is neither a pinned v1 row nor matched by a Situational Hisn number`,
    );
  }

  // Pinned rows are updated by id, so claiming a Situational number would collide on insert.
  const collisions = snapshot.adhkar.filter(
    (row) =>
      row.hisn_number !== null &&
      pinnedIds.has(row.id) &&
      situationalHisnNumbers.has(row.hisn_number),
  );
  if (collisions.length > 0) {
    problems.push(
      `Hisn number ${list(collisions.map((row) => row.hisn_number ?? 0))} of a new Situational Dhikr is held live by pinned v1 row ${list(collisions.map((row) => row.id))}`,
    );
  }

  for (const name of DAILY_ROUTINE_CATEGORY_NAMES) {
    const live = snapshot.categories.find((category) => category.name === name);
    const expected = bundle.categories.find(
      (category) => category.name === name,
    );
    if (!live || !expected) {
      problems.push(`Daily-routine Category "${name}" is missing live`);
      continue;
    }
    const drifted = DAILY_ROUTINE_GUARDED_COLUMNS.filter(
      (column) => live[column] !== expected[column],
    );
    if (drifted.length > 0) {
      const detail = drifted
        .map(
          (column) =>
            `${column}: ${JSON.stringify(live[column])} live, ${JSON.stringify(expected[column])} in the Corpus`,
        )
        .join("; ");
      problems.push(
        `Daily-routine Category "${name}" must keep the Corpus's values, but differs live in ${detail}`,
      );
    }
  }

  return problems;
}

// ───── PLAN HELPERS ──────────────────────────────

interface IDesiredMembership {
  dhikr_id: string;
  category: string;
  order: number;
}

const hisnKeyOf = (hisnNumber: number): string => `hisn:${hisnNumber}`;

const membershipKey = (dhikrId: string, category: string): string =>
  `${dhikrId}|${category}`;

function mustHave<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is missing from the plan`);
  return value;
}

// ───── PIPELINE ──────────────────────────────

/**
 * Syncs the Corpus in place without duplicating or displacing live rows; throws before any
 * write on preflight failure. Dry runs execute the same planning path without mutating.
 */
export async function runSeedPipeline(
  bundle: ICorpusBundle,
  repo: ISeedRepository,
  options: { dryRun: boolean; now?: () => number },
): Promise<ISeedRunSummary> {
  const { dryRun } = options;
  const now = options.now ?? Date.now;
  const startedMs = now();

  // ── Snapshot and preflight ──
  const snapshot = await repo.fetchSnapshot();
  const problems = preflightProblems(bundle, snapshot);
  if (problems.length > 0) {
    throw new Error(
      `Seed aborted before any write:\n${problems.map((problem) => `- ${problem}`).join("\n")}`,
    );
  }

  const liveById = new Map(snapshot.adhkar.map((row) => [row.id, row]));
  const pinnedIds = new Set(bundle.v1Enrichments.map((row) => row.id));
  // Pinned rows match by id alone; only non-pinned rows match by Hisn number.
  const liveSituationalByHisn = new Map<number, ILiveDhikrRow>();
  for (const row of snapshot.adhkar) {
    if (row.hisn_number !== null && !pinnedIds.has(row.id)) {
      liveSituationalByHisn.set(row.hisn_number, row);
    }
  }

  const summary: ISeedRunSummary = {
    mode: dryRun ? "dry-run" : "live",
    categoriesUpserted: 0,
    v1Updated: 0,
    v1Unchanged: 0,
    situationalInserted: 0,
    situationalUpdated: 0,
    situationalUnchanged: 0,
    orphanLiveRows: 0,
    membershipsUpserted: 0,
    situationalMembershipsPruned: 0,
    searchTextRefreshed: 0,
    embeddingsInvalidated: 0,
    elapsedMs: 0,
  };
  const finish = (): ISeedRunSummary => ({
    ...summary,
    elapsedMs: Math.max(0, Math.round(now() - startedMs)),
  });

  // Dry-run placeholders keep uncreated rows linkable in memory and never reach the repo.
  const placeholderFor = (what: string): string => {
    if (!dryRun) throw new Error(`${what} is not live, so it cannot be linked`);
    return what;
  };

  // ── Categories: guard the four Daily-routine ones, upsert the Situational ones ──
  const categoryById = new Map(snapshot.categories.map((row) => [row.id, row]));
  const liveCategoryByName = new Map(
    snapshot.categories.map((row) => [row.name, row]),
  );
  // Skip unchanged Categories so re-runs stay true no-ops.
  const categoriesToWrite = bundle.categories.filter((category) => {
    if (category.is_daily_routine) return false;
    const live = liveCategoryByName.get(category.name);
    return (
      live === undefined ||
      live.title_ar !== category.title_ar ||
      live.title_en !== category.title_en ||
      live.is_daily_routine !== category.is_daily_routine
    );
  });
  summary.categoriesUpserted = categoriesToWrite.length;
  if (!dryRun && categoriesToWrite.length > 0) {
    for (const row of await repo.upsertSituationalCategories(
      categoriesToWrite,
    )) {
      categoryById.set(row.id, row);
      liveCategoryByName.set(row.name, row);
    }
  }
  const typeIdOf = (name: string): string =>
    liveCategoryByName.get(name)?.id ?? placeholderFor(`Category "${name}"`);

  // ── v1 rows: release changing Hisn numbers, then update in place ──
  const v1Changes: Array<{ id: string; patch: TV1EnrichmentPatch }> = [];
  for (const enrichment of bundle.v1Enrichments) {
    const patch = v1PatchOf(enrichment);
    const live = liveById.get(enrichment.id);
    if (live === undefined || hasChanges(live, patch)) {
      v1Changes.push({ id: enrichment.id, patch });
    }
  }

  // Pass 1 clears changing numbers so swaps and releases never trip the partial unique index (NULLs ignored).
  const toClear = v1Changes.filter(({ id, patch }) => {
    const liveHisnNumber = liveById.get(id)?.hisn_number ?? null;
    return liveHisnNumber !== null && patch.hisn_number !== liveHisnNumber;
  });
  if (!dryRun && toClear.length > 0) {
    await repo.clearHisnNumbers(toClear.map(({ id }) => id));
  }

  for (const { id, patch } of v1Changes) {
    if (!dryRun) await repo.updateV1Dhikr(id, patch);
  }
  summary.v1Updated = v1Changes.length;
  summary.v1Unchanged = bundle.v1Enrichments.length - v1Changes.length;

  // ── New Dhikr: read, then update or insert by Hisn number ──
  const dhikrIdOf = new Map<string, string>();
  for (const enrichment of bundle.v1Enrichments) {
    dhikrIdOf.set(enrichment.id, enrichment.id);
  }
  for (const item of bundle.situationalAdhkar) {
    const existing = liveSituationalByHisn.get(item.hisn_number);
    const write = situationalWriteOf(item);

    if (existing) {
      dhikrIdOf.set(hisnKeyOf(item.hisn_number), existing.id);
      if (hasChanges(existing, write)) {
        if (!dryRun) await repo.updateSituationalDhikr(existing.id, write);
        summary.situationalUpdated += 1;
      } else {
        summary.situationalUnchanged += 1;
      }
      continue;
    }

    const inserted = dryRun
      ? { id: placeholderFor(`Hisn ${item.hisn_number}`) }
      : await repo.insertSituationalDhikr(write);
    dhikrIdOf.set(hisnKeyOf(item.hisn_number), inserted.id);
    summary.situationalInserted += 1;
  }

  // ── Situational memberships ──
  const desiredMemberships = new Map<string, IDesiredMembership>();
  const desireMembership = (
    dhikrId: string,
    membership: { category: string; order: number },
  ): void => {
    desiredMemberships.set(membershipKey(dhikrId, membership.category), {
      dhikr_id: dhikrId,
      category: membership.category,
      order: membership.order,
    });
  };
  for (const enrichment of bundle.v1Enrichments) {
    for (const membership of enrichment.situational_memberships) {
      desireMembership(enrichment.id, membership);
    }
  }
  for (const item of bundle.situationalAdhkar) {
    const dhikrId = mustHave(
      dhikrIdOf.get(hisnKeyOf(item.hisn_number)),
      `The live id of Hisn ${item.hisn_number}`,
    );
    for (const membership of item.memberships) {
      desireMembership(dhikrId, membership);
    }
  }

  const toMembershipRow = (wanted: IDesiredMembership): ILiveMembershipRow => ({
    dhikr_id: wanted.dhikr_id,
    type_id: typeIdOf(wanted.category),
    order: wanted.order,
  });

  const linksToUpsert: ILiveMembershipRow[] = [];
  const linksToDelete: Array<{ dhikr_id: string; type_id: string }> = [];
  const liveSituationalKeys = new Set<string>();
  // Daily-routine links are never touched.
  for (const link of snapshot.memberships) {
    const category = categoryById.get(link.type_id);
    if (category?.is_daily_routine !== false) continue;
    const key = membershipKey(link.dhikr_id, category.name);
    liveSituationalKeys.add(key);

    const wanted = desiredMemberships.get(key);
    if (!wanted) {
      linksToDelete.push({ dhikr_id: link.dhikr_id, type_id: link.type_id });
    } else if (wanted.order !== link.order) {
      linksToUpsert.push(toMembershipRow(wanted));
    }
  }
  for (const wanted of desiredMemberships.values()) {
    if (
      !liveSituationalKeys.has(membershipKey(wanted.dhikr_id, wanted.category))
    ) {
      linksToUpsert.push(toMembershipRow(wanted));
    }
  }

  if (!dryRun && linksToUpsert.length > 0)
    await repo.upsertMemberships(linksToUpsert);
  if (!dryRun && linksToDelete.length > 0)
    await repo.deleteMemberships(linksToDelete);
  summary.membershipsUpserted = linksToUpsert.length;
  summary.situationalMembershipsPruned = linksToDelete.length;

  // ── search_text ──
  const dailyRoutineCategoryNames = new Map<string, string[]>();
  for (const link of snapshot.memberships) {
    const category = categoryById.get(link.type_id);
    if (category?.is_daily_routine !== true) continue;
    dailyRoutineCategoryNames.set(link.dhikr_id, [
      ...(dailyRoutineCategoryNames.get(link.dhikr_id) ?? []),
      category.name,
    ]);
  }
  const situationalCategoryNames = new Map<string, string[]>();
  for (const wanted of desiredMemberships.values()) {
    situationalCategoryNames.set(wanted.dhikr_id, [
      ...(situationalCategoryNames.get(wanted.dhikr_id) ?? []),
      wanted.category,
    ]);
  }

  const corpusCategoryByName = new Map(
    bundle.categories.map((category) => [category.name, category]),
  );
  const searchTextCategoryOf = (name: string): ISearchTextCategory => {
    const declared = corpusCategoryByName.get(name);
    if (declared) return declared;
    const live = liveCategoryByName.get(name);
    return {
      name,
      title_ar: live?.title_ar ?? "",
      title_en: live?.title_en ?? "",
    };
  };

  const finalCategoryNames = (dhikrId: string): string[] => [
    ...(dailyRoutineCategoryNames.get(dhikrId) ?? []),
    ...(situationalCategoryNames.get(dhikrId) ?? []),
  ];
  const refreshSearchText = async (
    id: string,
    content: ISearchTextInput,
    categoryNames: readonly string[],
  ): Promise<void> => {
    const live = liveById.get(id);
    const next = buildSearchText(
      content,
      categoryNames.map(searchTextCategoryOf),
    );
    // Leave unchanged search_text untouched to preserve the row's vector.
    if (live?.search_text === next) return;

    const hadEmbedding = live?.has_embedding === true;
    if (!dryRun) await repo.updateSearchText(id, next, hadEmbedding);
    summary.searchTextRefreshed += 1;
    if (hadEmbedding) summary.embeddingsInvalidated += 1;
  };

  for (const enrichment of bundle.v1Enrichments) {
    const live = mustHave(
      liveById.get(enrichment.id),
      `Live v1 row ${enrichment.id}`,
    );
    await refreshSearchText(
      enrichment.id,
      {
        dhikr: live.dhikr,
        translation: live.translation,
        transliteration: live.transliteration,
        bless: live.bless,
        bless_en: enrichment.bless_en,
        situation_tags: enrichment.situation_tags,
      },
      finalCategoryNames(enrichment.id),
    );
  }
  for (const item of bundle.situationalAdhkar) {
    const id = mustHave(
      dhikrIdOf.get(hisnKeyOf(item.hisn_number)),
      `The live id of Hisn ${item.hisn_number}`,
    );
    await refreshSearchText(
      id,
      {
        dhikr: item.dhikr,
        translation: item.translation,
        transliteration: item.transliteration,
        bless: item.bless,
        bless_en: item.bless_en,
        situation_tags: item.situation_tags,
      },
      finalCategoryNames(id),
    );
  }

  return finish();
}
