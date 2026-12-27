import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dhikrV2RowSchema } from "../src/schemas/adhkar";
import {
  CORE_SITUATIONAL_CATEGORY_NAMES,
  citationOf,
  loadCorpusFromDisk,
  type ICategory,
  type ICorpusBundle,
} from "./lib/corpus";
import { parseReadOnlyEnv, parseSeedEnv, runCli } from "./lib/env";
import {
  CLI_AUTH_OPTIONS,
  DHIKR_V2_COLUMNS,
  liveCategoryRowSchema,
  liveMembershipRowSchema,
  readRows,
} from "./lib/supabase-reads";
import {
  runSeedPipeline,
  type ILiveMembershipRow,
  type ISeedRepository,
  type ISeedRunSummary,
  type ISeedSnapshot,
  type TSituationalDhikrWrite,
  type TV1EnrichmentPatch,
} from "./lib/seed-engine";

// ───── ARGUMENTS ──────────────────────────────

export type TSeedMode = "validate_only" | "dry-run" | "live";

const USAGE =
  "Usage: pnpm corpus:validate (offline) | pnpm seed:dry (read-only) | pnpm seed (writes)";

/** Rejects unknown/extra flags so typos never fall through to a live write. */
export function parseSeedArgs(args: readonly string[]): TSeedMode {
  // pnpm forwards `--` with script arguments.
  const operands = args[0] === "--" ? args.slice(1) : args;

  if (operands.length === 0) return "live";
  if (operands.length === 1 && operands[0] === "--validate-only") {
    return "validate_only";
  }
  if (operands.length === 1 && operands[0] === "--dry-run") {
    return "dry-run";
  }
  throw new Error(`${USAGE} (received: ${args.join(" ")})`);
}

// ───── SUMMARIES ──────────────────────────────

export function formatCorpusSummary(bundle: ICorpusBundle): string {
  const dailyRoutine = bundle.categories.filter(
    (category) => category.is_daily_routine,
  ).length;
  const withHisnNumber = bundle.v1Enrichments.filter(
    (row) => row.hisn_number !== null,
  ).length;
  const withEmptyCitation = bundle.v1Enrichments.filter(
    (row) => citationOf(row) === null,
  ).length;
  const newMemberships = bundle.situationalAdhkar.reduce(
    (total, row) => total + row.memberships.length,
    0,
  );
  const v1Memberships = bundle.v1Enrichments.reduce(
    (total, row) => total + row.situational_memberships.length,
    0,
  );

  const lines = [
    `Corpus valid: ${bundle.categories.length} Categories (${dailyRoutine} Daily-routine, ${bundle.categories.length - dailyRoutine} Situational)`,
    `${bundle.v1Enrichments.length} v1 enrichment records (${withHisnNumber} with a Hisn number, ${withEmptyCitation} with an empty Citation)`,
    `${bundle.situationalAdhkar.length} new Situational Adhkar`,
    `${newMemberships + v1Memberships} Situational memberships (${v1Memberships} on preserved v1 rows, ${newMemberships} on new rows)`,
  ];

  for (const name of CORE_SITUATIONAL_CATEGORY_NAMES) {
    const newlyAdded = bundle.situationalAdhkar.filter((row) =>
      row.memberships.some((membership) => membership.category === name),
    ).length;
    const linkedV1 = bundle.v1Enrichments.filter((row) =>
      row.situational_memberships.some(
        (membership) => membership.category === name,
      ),
    ).length;
    lines.push(`  ${name}: ${newlyAdded} new, ${linkedV1} linked v1 rows`);
  }

  return lines.join("\n");
}

export function formatSeedRunSummary(summary: ISeedRunSummary): string {
  const headline =
    summary.mode === "dry-run"
      ? "Seed dry-run: nothing was written. A live run would do the following."
      : "Seed live run finished.";
  return `${headline}\n${JSON.stringify(summary, null, 2)}`;
}

// ───── LIVE ROW SCHEMAS ──────────────────────────────

// Extend the RPC schema with the two table-only columns.
const liveDhikrRowSchema = dhikrV2RowSchema.extend({
  hisn_ref_number: z.number().int().nullable(),
  situation_tags: z.array(z.string()),
  search_text: z.string().nullable(),
});

const insertedRowSchema = z.object({
  id: z.uuid(),
  hisn_number: z.number().int(),
});

// ───── DATABASE ACCESS ──────────────────────────────

interface IWriteResult {
  error: { message: string; code?: string } | null;
}

async function expectNoError(
  pending: PromiseLike<IWriteResult>,
  what: string,
): Promise<void> {
  const { error } = await pending;
  if (error) {
    throw new Error(
      `${what} failed: ${error.message} (code ${error.code ?? "unknown"})`,
    );
  }
}

async function fetchSnapshot(client: SupabaseClient): Promise<ISeedSnapshot> {
  const embeddedRowSchema = z.object({ id: z.uuid() });

  const [categories, adhkar, embedded, memberships] = await Promise.all([
    readRows(
      client,
      "types",
      "id, name, title_ar, title_en, is_daily_routine",
      z.array(liveCategoryRowSchema),
    ),
    readRows(
      client,
      "adhkar",
      `${DHIKR_V2_COLUMNS}, hisn_ref_number, situation_tags, search_text`,
      z.array(liveDhikrRowSchema),
    ),
    readRows(client, "adhkar", "id", z.array(embeddedRowSchema), {
      filter: (query) => query.not("embedding", "is", null),
    }),
    readRows(
      client,
      "adhkar_types",
      "dhikr_id, type_id, order",
      z.array(liveMembershipRowSchema),
    ),
  ]);
  const embeddedIds = new Set(embedded.map((row) => row.id));

  return {
    categories,
    memberships,
    adhkar: adhkar.map((row) => ({
      ...row,
      has_embedding: embeddedIds.has(row.id),
    })),
  };
}

const V1_WRITABLE_COLUMNS: ReadonlySet<string> = new Set([
  "hisn_number",
  "hisn_ref_number",
  "bless_en",
  "narrator_ar",
  "narrator_en",
  "source_book_ar",
  "source_book_en",
  "hadith_number",
  "grade_ar",
  "grade_en",
  "source_url",
  "situation_tags",
]);

function v1PatchRow(patch: TV1EnrichmentPatch): TV1EnrichmentPatch {
  const forbidden = Object.keys(patch).filter(
    (column) => !V1_WRITABLE_COLUMNS.has(column),
  );
  if (forbidden.length > 0) {
    throw new Error(
      `Refusing to write v1 row columns outside the v2 set: ${forbidden.join(", ")}`,
    );
  }
  return patch;
}

function supabaseSeedRepository(client: SupabaseClient): ISeedRepository {
  return {
    fetchSnapshot: () => fetchSnapshot(client),

    async upsertSituationalCategories(rows: readonly ICategory[]) {
      const { data, error } = await client
        .from("types")
        .upsert(
          rows.map((category) => ({
            name: category.name,
            title_ar: category.title_ar,
            title_en: category.title_en,
            is_daily_routine: category.is_daily_routine,
          })),
          { onConflict: "name" },
        )
        .select("id, name, title_ar, title_en, is_daily_routine");
      if (error) {
        throw new Error(
          `Upserting Situational Categories failed: ${error.message}`,
        );
      }
      return z.array(liveCategoryRowSchema).parse(data);
    },

    async clearHisnNumbers(ids) {
      await expectNoError(
        client
          .from("adhkar")
          .update({ hisn_number: null })
          .in("id", [...ids]),
        "Clearing Hisn numbers",
      );
    },

    async updateV1Dhikr(id, patch) {
      // Match by pinned id; the partial unique index makes hisn_number unsafe for v1 rows.
      await expectNoError(
        client.from("adhkar").update(v1PatchRow(patch)).eq("id", id),
        `Updating v1 row ${id}`,
      );
    },

    async updateSituationalDhikr(id, patch) {
      await expectNoError(
        client.from("adhkar").update(patch).eq("id", id),
        `Updating Situational row ${id}`,
      );
    },

    async insertSituationalDhikr(row: TSituationalDhikrWrite) {
      // Supply id client-side so inserts do not depend on a column default.
      const { data, error } = await client
        .from("adhkar")
        .insert({ id: randomUUID(), ...row })
        .select("id, hisn_number")
        .single();
      if (error) {
        throw new Error(
          `Inserting the Dhikr with Hisn number ${row.hisn_number} failed: ${error.message} (code ${error.code ?? "unknown"})`,
        );
      }
      return insertedRowSchema.parse(data);
    },

    async upsertMemberships(rows: readonly ILiveMembershipRow[]) {
      await expectNoError(
        client.from("adhkar_types").upsert(
          // Client UUID avoids assuming a default; PostgREST overwrites sent columns on conflict
          // (unlike `types`, `adhkar_types.id` is an unreferenced surrogate).
          rows.map((row) => ({ id: randomUUID(), ...row })),
          { onConflict: "dhikr_id,type_id" },
        ),
        "Upserting Situational memberships",
      );
    },

    async deleteMemberships(rows) {
      for (const row of rows) {
        await expectNoError(
          client
            .from("adhkar_types")
            .delete()
            .eq("dhikr_id", row.dhikr_id)
            .eq("type_id", row.type_id),
          `Deleting the stale membership of row ${row.dhikr_id}`,
        );
      }
    },

    async updateSearchText(id, searchText, invalidateEmbedding) {
      await expectNoError(
        client
          .from("adhkar")
          .update({
            search_text: searchText,
            ...(invalidateEmbedding ? { embedding: null } : {}),
          })
          .eq("id", id),
        `Refreshing search_text of row ${id}`,
      );
    },
  };
}

// ───── ENTRY ──────────────────────────────

function createCliClient(supabaseUrl: string, apiKey: string): SupabaseClient {
  return createClient(supabaseUrl, apiKey, CLI_AUTH_OPTIONS);
}

// Dry runs use the anon key, which DB grants keep read-only.
function clientCredentials(
  mode: TSeedMode,
  secrets: string[],
): { supabaseUrl: string; apiKey: string } {
  if (mode === "dry-run") {
    const env = parseReadOnlyEnv(process.env);
    return { supabaseUrl: env.supabaseUrl, apiKey: env.supabaseAnonKey };
  }
  const env = parseSeedEnv(process.env);
  secrets.push(env.supabaseServiceRoleKey);
  return { supabaseUrl: env.supabaseUrl, apiKey: env.supabaseServiceRoleKey };
}

async function main(args: readonly string[], secrets: string[]): Promise<void> {
  const mode = parseSeedArgs(args);

  // Validate Corpus before reading credentials or contacting the database.
  const bundle = await loadCorpusFromDisk();

  if (mode === "validate_only") {
    process.stdout.write(`${formatCorpusSummary(bundle)}\n`);
    return;
  }

  const credentials = clientCredentials(mode, secrets);
  const client = createCliClient(credentials.supabaseUrl, credentials.apiKey);

  const summary = await runSeedPipeline(
    bundle,
    supabaseSeedRepository(client),
    {
      dryRun: mode === "dry-run",
    },
  );
  process.stdout.write(`${formatSeedRunSummary(summary)}\n`);
}

// Guard CLI entry so tests can import pure helpers.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const secrets: string[] = [];
  void runCli(
    () => main(process.argv.slice(2), secrets),
    () => secrets,
  );
}
