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

/** One live `adhkar` row as the seed reads it: the v2 Dhikr plus the columns the migrations added around it. */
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

/** What a preserved v1 row may receive: the v2 columns only. No v1 core field is part of the type, so none can be sent. */
export type TV1EnrichmentPatch = Pick<
  IV1Enrichment,
  "hisn_number" | "bless_en" | "situation_tags"
> &
  TNullableCitation;

/** A new Situational Dhikr's columns in `adhkar`; the database assigns its id. */
export type TSituationalDhikrWrite = Omit<ISituationalDhikr, "memberships" | "review">;

export interface ISeedRepository {
  fetchSnapshot(): Promise<ISeedSnapshot>;
  /** Inserts or updates Categories keyed by name. Daily-routine Categories are never passed here. */
  upsertSituationalCategories(rows: readonly ICategory[]): Promise<ILiveCategoryRow[]>;
  /** Sets `hisn_number` to null on the given rows, releasing the numbers for reassignment. */
  clearHisnNumbers(ids: readonly string[]): Promise<void>;
  updateV1Dhikr(id: string, patch: TV1EnrichmentPatch): Promise<void>;
  updateSituationalDhikr(id: string, patch: TSituationalDhikrWrite): Promise<void>;
  insertSituationalDhikr(row: TSituationalDhikrWrite): Promise<{ id: string; hisn_number: number }>;
  upsertMemberships(rows: readonly ILiveMembershipRow[]): Promise<void>;
  deleteMemberships(rows: ReadonlyArray<{ dhikr_id: string; type_id: string }>): Promise<void>;
  /** Writes `search_text`; with `invalidateEmbedding` the row's vector is cleared so the next embedding run refreshes it. */
  updateSearchText(id: string, searchText: string, invalidateEmbedding: boolean): Promise<void>;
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

/** Whether any column in `next` holds a different value on the live row. */
function hasChanges(live: object, next: object): boolean {
  const liveRow = live as Record<string, unknown>;
  return Object.entries(next).some(
    ([column, nextValue]) => !sameValue(liveRow[column], nextValue),
  );
}

const v1PatchOf = (enrichment: IV1Enrichment): TV1EnrichmentPatch => {
  const patch: TV1EnrichmentPatch = {
    hisn_number: enrichment.hisn_number,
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

const situationalWriteOf = (item: ISituationalDhikr): TSituationalDhikrWrite => ({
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

/**
 * Live rows no part of the Corpus claims: neither pinned by id, nor carrying a
 * Hisn number the Corpus gives a Situational Dhikr. Such a row would live on in
 * search unnoticed, so a seed refuses to start while any exists.
 */
export function findOrphanRows<Row extends { id: string; hisn_number: number | null }>(
  bundle: ICorpusBundle,
  adhkar: readonly Row[],
): Row[] {
  const pinnedIds = new Set(bundle.v1Enrichments.map((row) => row.id));
  const situationalHisnNumbers = new Set(
    bundle.situationalAdhkar.map((row) => row.hisn_number),
  );
  return adhkar.filter(
    (row) =>
      !pinnedIds.has(row.id) &&
      (row.hisn_number === null || !situationalHisnNumbers.has(row.hisn_number)),
  );
}

// ───── PREFLIGHT ──────────────────────────────

/** What a Daily-routine Category must keep exactly as the Corpus holds it: one drifted character would be rewritten onto live data. */
const DAILY_ROUTINE_GUARDED_COLUMNS = [
  "title_ar",
  "title_en",
  "is_daily_routine",
] as const;

const list = (values: readonly (string | number)[]): string => values.join(", ");

/**
 * Every reason the Corpus must not be written to this database. All of them are
 * found before the first write, because each one would otherwise leave the
 * live data half-seeded or let a stale row live on in search.
 */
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
    problems.push(`pinned v1 row ${list(missing.map((row) => row.id))} is missing live`);
  }

  const orphans = findOrphanRows(bundle, snapshot.adhkar);
  if (orphans.length > 0) {
    problems.push(
      `live row ${list(orphans.map((row) => row.id))} is neither a pinned v1 row nor matched by a Situational Hisn number`,
    );
  }

  // A pinned row is updated by id, so it could not receive the new Dhikr's text; the insert that follows would then collide with the unique index.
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
    const expected = bundle.categories.find((category) => category.name === name);
    if (!live || !expected) {
      problems.push(`Daily-routine Category "${name}" is missing live`);
      continue;
    }
    const drifted = DAILY_ROUTINE_GUARDED_COLUMNS.filter(
      (column) => live[column] !== expected[column],
    );
    if (drifted.length > 0) {
      const detail = drifted
        .map((column) => `${column}: ${JSON.stringify(live[column])} live, ${JSON.stringify(expected[column])} in the Corpus`)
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

const membershipKey = (dhikrId: string, category: string): string => `${dhikrId}|${category}`;

/** The one value a step cannot continue without; its absence is a fault of the plan, never of the data. */
function mustHave<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is missing from the plan`);
  return value;
}

// ───── PIPELINE ──────────────────────────────

/**
 * Writes the Corpus to the database without ever duplicating or displacing a
 * live row: the 57 v1 rows are matched by their pinned ids and updated in
 * place, new Dhikr are matched by Hisn number, and nothing is written until
 * the whole plan is known to be safe. A dry run follows the same path and only
 * counts, so its summary is exactly what a live run would do next.
 *
 * Throws before the first write when the live data disagrees with the Corpus.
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
  // Only rows outside the pinned set are matched by Hisn number; a pinned row is matched by id alone.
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

  // A dry run names rows and Categories that do not exist yet. The names stand in
  // for their ids inside the plan and never reach the repository.
  const placeholderFor = (what: string): string => {
    if (!dryRun) throw new Error(`${what} is not live, so it cannot be linked`);
    return what;
  };

  // ── Categories: guard the four Daily-routine ones, upsert the Situational ones ──
  const categoryById = new Map(snapshot.categories.map((row) => [row.id, row]));
  const liveCategoryByName = new Map(
    snapshot.categories.map((row) => [row.name, row]),
  );
  // Only a Category that is missing or has drifted is written, so a re-run on an unchanged Corpus is a true no-op.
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
    for (const row of await repo.upsertSituationalCategories(categoriesToWrite)) {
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

  // Pass one clears every Hisn number that is about to move. The unique index
  // ignores null, so two rows can then exchange numbers, or a number can move
  // along a chain, without either update crossing the other.
  const toClear = v1Changes.filter(({ id, patch }) => {
    const liveHisnNumber = liveById.get(id)?.hisn_number ?? null;
    return (
      liveHisnNumber !== null &&
      patch.hisn_number !== null &&
      patch.hisn_number !== liveHisnNumber
    );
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

  // ── Situational memberships: upsert what the Corpus wants, prune what it no longer holds ──
  // The plan speaks in Category names, which exist in a dry run before their rows do.
  const desiredMemberships = new Map<string, IDesiredMembership>();
  const desireMembership = (dhikrId: string, membership: { category: string; order: number }): void => {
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
  // Daily-routine links are never visited, so the plan can neither add nor remove one.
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
    // A wanted link absent above has no live row yet.
    if (!liveSituationalKeys.has(membershipKey(wanted.dhikr_id, wanted.category))) {
      linksToUpsert.push(toMembershipRow(wanted));
    }
  }

  if (!dryRun && linksToUpsert.length > 0) await repo.upsertMemberships(linksToUpsert);
  if (!dryRun && linksToDelete.length > 0) await repo.deleteMemberships(linksToDelete);
  summary.membershipsUpserted = linksToUpsert.length;
  summary.situationalMembershipsPruned = linksToDelete.length;

  // ── search_text: rebuild from the final row and its final Categories ──
  // The Daily-routine links a row keeps, and the Situational links the Corpus leaves it with.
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

  // The Corpus holds the canonical titles; a live Category it does not declare keeps its own.
  const corpusCategoryByName = new Map(bundle.categories.map((category) => [category.name, category]));
  const searchTextCategoryOf = (name: string): ISearchTextCategory => {
    const declared = corpusCategoryByName.get(name);
    if (declared) return declared;
    const live = liveCategoryByName.get(name);
    return { name, title_ar: live?.title_ar ?? "", title_en: live?.title_en ?? "" };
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
    const next = buildSearchText(content, categoryNames.map(searchTextCategoryOf));
    // An identical value is left alone, which also keeps the row's vector intact.
    if (live?.search_text === next) return;

    const hadEmbedding = live?.has_embedding === true;
    if (!dryRun) await repo.updateSearchText(id, next, hadEmbedding);
    summary.searchTextRefreshed += 1;
    if (hadEmbedding) summary.embeddingsInvalidated += 1;
  };

  for (const enrichment of bundle.v1Enrichments) {
    const live = mustHave(liveById.get(enrichment.id), `Live v1 row ${enrichment.id}`);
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
