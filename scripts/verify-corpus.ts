import { embed } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { IDhikrV2 } from "../src/definitions/adhkar";
import { sanitizeSourceUrl } from "../src/lib/citations";
import { dhikrV2RowSchema, searchAdhkarResultListSchema } from "../src/lib/schemas/adhkar";
import {
  CORE_SITUATIONAL_CATEGORY_NAMES,
  DAILY_ROUTINE_CATEGORY_NAMES,
  MIN_UNIQUE_ADHKAR,
  SITUATIONAL_CATEGORY_MINIMUMS,
  citationOf,
  loadCorpusFromDisk,
  normalizeGradePair,
  type ICorpusBundle,
  type TNullableCitation,
} from "./lib/corpus";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  QUERY_EMBEDDING_TASK_TYPE,
  callWithRetry,
  parsePgVector,
  validateEmbeddingBatch,
  type IRetryHooks,
} from "./lib/embedding-engine";
import { parseGoogleApiKey, parseReadOnlyEnv, runCli } from "./lib/env";
import {
  findOrphanRows,
  type ILiveCategoryRow,
  type ILiveMembershipRow,
} from "./lib/seed-engine";
import {
  CLI_AUTH_OPTIONS,
  DHIKR_V2_COLUMNS,
  liveCategoryRowSchema,
  liveMembershipRowSchema,
  readRows,
} from "./lib/supabase-reads";

// ───── ARGUMENTS ──────────────────────────────

/** The verifier takes no flag: it is one fixed, repeatable pass. Anything else is refused. */
export function parseVerifyArgs(args: readonly string[]): void {
  const operands = args[0] === "--" ? args.slice(1) : args;
  if (operands.length > 0) {
    throw new Error(`Usage: pnpm verify:corpus (received: ${args.join(" ")})`);
  }
}

// ───── CHECK RESULTS ──────────────────────────────

export interface ICheckResult {
  name: string;
  /** What was counted, written on the PASS line. */
  summary: string;
  /** Empty when the check passed. */
  problems: string[];
}

/** One live `adhkar` row with everything this pass inspects, the stored vector included. */
export type TLiveAuditRow = IDhikrV2 & {
  situation_tags: string[];
  search_text: string | null;
  embedding: string | null;
};

export interface ILiveAudit {
  rows: TLiveAuditRow[];
  categories: ILiveCategoryRow[];
  memberships: ILiveMembershipRow[];
}

/** Closes a check: its problems are the verdict, and a failed line opens with how many there are. */
function check(
  name: string,
  summary: string,
  problems: readonly string[],
): ICheckResult {
  return {
    name,
    summary:
      problems.length === 0
        ? summary
        : `${problems.length} problem${problems.length === 1 ? "" : "s"}`,
    problems: [...problems],
  };
}

/** The message an operator can act on: a schema failure names its first fault instead of dumping every issue. */
export function describeError(error: unknown): string {
  if (error instanceof z.ZodError) {
    const count = error.issues.length;
    const first = error.issues[0];
    return `${count} malformed ${count === 1 ? "value" : "values"}; the first at ${
      first ? first.path.join(".") || "(root)" : "(none)"
    }: ${first?.message ?? "invalid"}`;
  }
  return error instanceof Error ? error.message : String(error);
}

// ───── CITATIONS ──────────────────────────────

const CITATION_COLUMNS = [
  "narrator_ar",
  "narrator_en",
  "source_book_ar",
  "source_book_en",
  "hadith_number",
  "grade_ar",
  "grade_en",
  "source_url",
] as const satisfies ReadonlyArray<keyof TNullableCitation>;

type TCitationState = "complete" | "empty" | "partial";

/** Complete, empty, or half-filled. The preserved v1 rows that keep an empty Citation make the last two worth telling apart. */
export function citationState(row: TNullableCitation): TCitationState {
  const filled = CITATION_COLUMNS.filter((column) => row[column] !== null).length;
  if (filled === 0) return "empty";
  return filled === CITATION_COLUMNS.length ? "complete" : "partial";
}

export function citationCheck(bundle: ICorpusBundle, rows: readonly TLiveAuditRow[]): ICheckResult {
  const pinnedIds = new Set(bundle.v1Enrichments.map((row) => row.id));
  // The Corpus itself lists which v1 rows keep an empty Citation: live data must agree with it row for row.
  const expectedEmptyIds = new Set(
    bundle.v1Enrichments.filter((row) => citationOf(row) === null).map((row) => row.id),
  );
  const problems: string[] = [];
  let complete = 0;
  let empty = 0;

  for (const row of rows) {
    const state = citationState(row);

    if (state === "partial") {
      problems.push(`row ${row.id} holds a half-filled Citation`);
    } else if (state === "empty") {
      empty += 1;
      if (!expectedEmptyIds.has(row.id)) {
        problems.push(`row ${row.id} holds an empty Citation the Corpus does not`);
      }
    } else if (expectedEmptyIds.has(row.id)) {
      problems.push(`row ${row.id} holds a Citation while the Corpus keeps it empty`);
    } else {
      complete += 1;
      const blank = CITATION_COLUMNS.filter(
        (column) => column !== "source_url" && row[column]?.trim() === "",
      );
      if (blank.length > 0) {
        problems.push(`row ${row.id} has a blank ${blank.join(", ")}`);
      } else if (sanitizeSourceUrl(row.source_url) === null) {
        problems.push(`row ${row.id} has a Source link that is not a secure URL`);
      } else if (
        !normalizeGradePair(
          row.grade_ar ?? "",
          row.grade_en ?? "",
          pinnedIds.has(row.id) ? "allow_v1_qualified" : "canonical_only",
        ).ok
      ) {
        problems.push(`row ${row.id} holds a Grade pair the rules reject`);
      }
    }
  }

  return check(
    "Citation completeness",
    `${complete} complete, ${empty} empty as the Corpus holds them`,
    problems,
  );
}

// ───── SEARCH TEXT AND VECTORS ──────────────────────────────

export function searchTextCheck(rows: readonly TLiveAuditRow[]): ICheckResult {
  // A null is no search text either: `?.trim()` alone would let an untouched column pass.
  const blank = rows.filter((row) => !row.search_text?.trim());
  return check(
    "search_text coverage",
    `${rows.length} of ${rows.length} rows carry search text`,
    blank.map((row) => `row ${row.id} has no search text`),
  );
}

export function embeddingCheck(rows: readonly TLiveAuditRow[]): ICheckResult {
  const problems = rows.flatMap((row): string[] => {
    if (row.embedding === null) return [`row ${row.id} has no vector`];
    const stored = parsePgVector(row.embedding);
    try {
      validateEmbeddingBatch(stored === null ? undefined : [stored], 1);
      return [];
    } catch (error) {
      return [`row ${row.id} holds an invalid vector: ${describeError(error)}`];
    }
  });

  return check(
    "768-dimension vectors",
    `${rows.length} of ${rows.length} rows hold a valid vector`,
    problems,
  );
}

// ───── UNIQUENESS ──────────────────────────────

function duplicateValues(values: readonly (string | number)[]): Array<string | number> {
  const seen = new Set<string | number>();
  const repeated = new Set<string | number>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

export function uniquenessCheck(
  rows: readonly TLiveAuditRow[],
  memberships: readonly ILiveMembershipRow[],
): ICheckResult {
  const hisnNumbers = rows.flatMap((row) => (row.hisn_number === null ? [] : [row.hisn_number]));
  const repeatedHisn = duplicateValues(hisnNumbers);
  const repeatedLinks = duplicateValues(
    memberships.map((link) => `${link.dhikr_id}|${link.type_id}`),
  );
  const problems = [
    ...repeatedHisn.map((hisnNumber) => `Hisn number ${hisnNumber} is on more than one row`),
    ...repeatedLinks.map(
      (key) => `the membership ${String(key).replace("|", " in ")} exists more than once`,
    ),
  ];

  return check(
    "Uniqueness",
    `${hisnNumbers.length} Hisn numbers and ${memberships.length} memberships, none repeated`,
    problems,
  );
}

// ───── CATEGORIES AND VOLUME ──────────────────────────────

export function categoryCheck(
  bundle: ICorpusBundle,
  audit: ILiveAudit,
): ICheckResult {
  const { rows, categories, memberships } = audit;
  const problems: string[] = [];
  const categoryByName = new Map(categories.map((category) => [category.name, category]));
  const pinnedIds = new Set(bundle.v1Enrichments.map((row) => row.id));
  const liveIds = new Set(rows.map((row) => row.id));

  for (const id of pinnedIds) {
    if (!liveIds.has(id)) problems.push(`pinned v1 row ${id} is missing`);
  }

  for (const name of DAILY_ROUTINE_CATEGORY_NAMES) {
    const expected = bundle.categories.find((category) => category.name === name);
    const live = categoryByName.get(name);
    if (!expected || !live) {
      problems.push(`Daily-routine Category "${name}" is missing`);
    } else if (
      !live.is_daily_routine ||
      live.title_ar !== expected.title_ar ||
      live.title_en !== expected.title_en
    ) {
      problems.push(`Daily-routine Category "${name}" differs from the Corpus`);
    }
  }

  for (const name of CORE_SITUATIONAL_CATEGORY_NAMES) {
    const live = categoryByName.get(name);
    if (!live) {
      problems.push(`Situational Category "${name}" is missing`);
      continue;
    }
    if (live.is_daily_routine || !live.title_ar?.trim() || !live.title_en?.trim()) {
      problems.push(`Situational Category "${name}" lacks its bilingual titles or its flag`);
      continue;
    }
    // Each Category is measured against the floor the book can fill, not one floor for all eight.
    const floor = SITUATIONAL_CATEGORY_MINIMUMS[name];
    const linkedIds = new Set(
      memberships
        .filter((link) => link.type_id === live.id)
        .map((link) => link.dhikr_id),
    );
    const newlyAdded = [...linkedIds].filter((id) => !pinnedIds.has(id)).length;
    if (linkedIds.size < floor.linked) {
      problems.push(
        `Situational Category "${name}" links ${linkedIds.size} Adhkar, fewer than ${floor.linked}`,
      );
    }
    if (newlyAdded < floor.newAdhkar) {
      problems.push(
        `Situational Category "${name}" holds ${newlyAdded} newly added Adhkar, fewer than ${floor.newAdhkar}`,
      );
    }
  }

  if (rows.length < MIN_UNIQUE_ADHKAR) {
    problems.push(`${rows.length} Adhkar live, fewer than ${MIN_UNIQUE_ADHKAR}`);
  }

  const dailyRoutine = categories.filter((category) => category.is_daily_routine).length;
  return check(
    "Categories and volume",
    `${dailyRoutine} Daily-routine and ${categories.length - dailyRoutine} Situational Categories, ${rows.length} Adhkar`,
    problems,
  );
}

// ───── PARITY ──────────────────────────────

export function parityCheck(bundle: ICorpusBundle, rows: readonly TLiveAuditRow[]): ICheckResult {
  const expected = bundle.v1Enrichments.length + bundle.situationalAdhkar.length;
  const liveIds = new Set(rows.map((row) => row.id));
  const liveHisnNumbers = new Set(
    rows.flatMap((row) => (row.hisn_number === null ? [] : [row.hisn_number])),
  );
  const problems = [
    ...(rows.length === expected
      ? []
      : [`${rows.length} rows live while the Corpus holds ${expected}`]),
    ...findOrphanRows(bundle, rows).map((row) => `row ${row.id} is in no Corpus file`),
    ...bundle.v1Enrichments
      .filter((enrichment) => !liveIds.has(enrichment.id))
      .map((enrichment) => `pinned v1 row ${enrichment.id} is missing`),
    ...bundle.situationalAdhkar
      .filter((item) => !liveHisnNumbers.has(item.hisn_number))
      .map((item) => `the Dhikr with Hisn number ${item.hisn_number} is missing`),
  ];

  return check("Row-count parity", `${rows.length} live rows equal the Corpus`, problems);
}

// ───── HYBRID SEARCH PROBES ──────────────────────────────

interface ISearchProbe {
  name: string;
  query: string;
  category: (typeof CORE_SITUATIONAL_CATEGORY_NAMES)[number];
}

// One situation per probe, in each language, and one control: each must surface
// a member of its own Category among the best results.
const SEARCH_PROBES: readonly ISearchProbe[] = [
  { name: "Arabic worry", query: "أشعر بالقلق والهم والحزن", category: "anxiety" },
  { name: "English worry", query: "feeling anxious, worried, and distressed", category: "anxiety" },
  { name: "control, the mosque", query: "entering the mosque for prayer", category: "mosque" },
];

const PROBE_RESULT_COUNT = 5;

export type THybridSearchFn = (params: {
  query_text: string;
  query_embedding: string;
  match_count: number;
}) => Promise<unknown>;

function supabaseHybridSearch(client: SupabaseClient): THybridSearchFn {
  return async (params) => {
    const { data, error } = await client.rpc("search_adhkar_hybrid", params);
    if (error) throw new Error(`hybrid search failed: ${error.message}`);
    return data;
  };
}

export async function probeCheck(
  bundle: ICorpusBundle,
  searchHybrid: THybridSearchFn,
  embedQuery: (text: string) => Promise<unknown>,
  retryHooks?: IRetryHooks,
): Promise<ICheckResult> {
  const problems: string[] = [];

  for (const probe of SEARCH_PROBES) {
    const category = bundle.categories.find((entry) => entry.name === probe.category);
    if (!category) {
      problems.push(`${probe.name}: Category "${probe.category}" is not in the Corpus`);
      continue;
    }

    try {
      // The same retries the embedding pipeline uses, so a rate-limited probe waits as a batch would.
      const { value } = await callWithRetry(
        () => embedQuery(probe.query),
        `The ${probe.name} probe`,
        retryHooks,
      );
      const vector = validateEmbeddingBatch(value, 1)[0] ?? [];
      const data = await searchHybrid({
        query_text: probe.query,
        query_embedding: JSON.stringify(vector),
        match_count: PROBE_RESULT_COUNT,
      });

      const results = searchAdhkarResultListSchema.parse(data);
      if (results.length === 0) throw new Error("hybrid search returned no rows");

      // A row found by keywords alone has no similarity; the best semantic match is what proves meaning search works.
      const similarities = results.flatMap((result) =>
        result.semantic_similarity === null ? [] : [result.semantic_similarity],
      );
      const best = Math.max(...similarities);
      if (!(best > 0 && best <= 1)) {
        throw new Error("no result carries a semantic similarity inside (0, 1]");
      }

      const member = results.find(
        (result) =>
          result.categories_ar.includes(category.title_ar) ||
          result.categories_en.includes(category.title_en),
      );
      if (!member) {
        throw new Error(`none of the ${results.length} results belongs to "${category.title_en}"`);
      }
      if (member.categories_ar.length === 0 || member.categories_en.length === 0) {
        throw new Error("the matched row does not carry bilingual Categories");
      }
      if (citationState(member) === "partial") {
        throw new Error("the matched row holds a half-filled Citation");
      }
    } catch (error) {
      problems.push(`${probe.name}: ${describeError(error)}`);
    }
  }

  return check(
    "Meaning-based Hybrid search",
    `${SEARCH_PROBES.length} probes each found a member of their own Category`,
    problems,
  );
}

// ───── LIVE READ ──────────────────────────────

// The row contract the app already validates RPC answers against, plus the
// three columns only the table exposes.
const liveAuditRowSchema = dhikrV2RowSchema.extend({
  situation_tags: z.array(z.string()),
  search_text: z.string().nullable(),
  embedding: z.string().nullable(),
});

async function readAudit(client: SupabaseClient): Promise<ILiveAudit> {
  const [rows, categories, memberships] = await Promise.all([
    readRows(client, "adhkar", `${DHIKR_V2_COLUMNS}, situation_tags, search_text, embedding`, z.array(liveAuditRowSchema), { order: "id" }),
    readRows(client, "types", "id, name, title_ar, title_en, is_daily_routine", z.array(liveCategoryRowSchema)),
    readRows(client, "adhkar_types", "dhikr_id, type_id, order", z.array(liveMembershipRowSchema)),
  ]);
  return { rows, categories, memberships };
}

function googleQueryEmbedder(apiKey: string): (text: string) => Promise<unknown> {
  const google = createGoogleGenerativeAI({ apiKey });
  const model = google.embedding(EMBEDDING_MODEL);

  return async (text) => {
    const { embedding } = await embed({
      model,
      value: text,
      // The SDK's own retries are off here too: the retry loop above owns them.
      maxRetries: 0,
      providerOptions: {
        google: {
          outputDimensionality: EMBEDDING_DIMENSIONS,
          taskType: QUERY_EMBEDDING_TASK_TYPE,
        },
      },
    });
    return [embedding];
  };
}

// ───── REPORT ──────────────────────────────

export function formatCheckTable(results: readonly ICheckResult[]): string {
  const nameWidth = Math.max(...results.map((result) => result.name.length));
  const passed = results.filter((result) => result.problems.length === 0).length;
  const lines = results.flatMap((result, index) => [
    ` ${index + 1}  ${result.name.padEnd(nameWidth)}  ${
      result.problems.length === 0 ? "PASS" : "FAIL"
    }  ${result.summary}`,
    ...result.problems.map((problem) => `        - ${problem}`),
  ]);
  lines.push("", `${passed} of ${results.length} checks passed.`);
  return lines.join("\n");
}

// ───── ENTRY ──────────────────────────────

/** Prints the table and fails the process when any check did, so a run is never green by leaving a check out. */
function report(results: readonly ICheckResult[]): void {
  process.stdout.write(
    `Corpus verification (read-only, public key)\n${formatCheckTable(results)}\n`,
  );
  if (results.some((result) => result.problems.length > 0)) {
    process.exitCode = 1;
  }
}

/** One fixed read-only pass: every check that can run reports, and the exit code is 1 when any of them failed. */
async function main(args: readonly string[], secrets: string[]): Promise<void> {
  parseVerifyArgs(args);

  // A Corpus that does not validate leaves nothing to verify against, so the pass ends here.
  let bundle: ICorpusBundle;
  try {
    bundle = await loadCorpusFromDisk();
  } catch (error) {
    report([check("Corpus validates offline", "", [describeError(error)])]);
    return;
  }
  const dailyRoutine = bundle.categories.filter((category) => category.is_daily_routine).length;
  const results: ICheckResult[] = [
    check(
      "Corpus validates offline",
      `${bundle.categories.length} Categories (${dailyRoutine} Daily-routine), ${bundle.v1Enrichments.length} v1 rows, ${bundle.situationalAdhkar.length} new Adhkar`,
      [],
    ),
  ];

  // The public key is all this verifier holds for the database; its grants make every read read-only.
  let client: SupabaseClient;
  let audit: ILiveAudit;
  try {
    const env = parseReadOnlyEnv(process.env);
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, CLI_AUTH_OPTIONS);
    audit = await readAudit(client);
  } catch (error) {
    // Named for what failed: the Corpus did validate, and saying otherwise would send the operator to the wrong file.
    report([...results, check("Live read", "", [describeError(error)])]);
    return;
  }

  results.push(
    citationCheck(bundle, audit.rows),
    searchTextCheck(audit.rows),
    embeddingCheck(audit.rows),
    uniquenessCheck(audit.rows, audit.memberships),
    categoryCheck(bundle, audit),
  );

  // Only the search probes call the provider, so only they need its key; without it the other checks still report.
  try {
    const googleApiKey = parseGoogleApiKey(process.env);
    secrets.push(googleApiKey);
    results.push(
      await probeCheck(bundle, supabaseHybridSearch(client), googleQueryEmbedder(googleApiKey)),
    );
  } catch (error) {
    results.push(check("Meaning-based Hybrid search", "", [describeError(error)]));
  }

  results.push(parityCheck(bundle, audit.rows));
  report(results);
}

// Only act as a CLI when executed directly, so tests can import the pure checks.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Filled in as credentials are parsed, so an error is redacted with exactly the secrets this process has read.
  const secrets: string[] = [];
  void runCli(() => main(process.argv.slice(2), secrets), () => secrets);
}
