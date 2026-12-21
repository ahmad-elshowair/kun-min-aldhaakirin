import { pathToFileURL } from "node:url";
import { embedMany } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dhikrV2RowSchema } from "../src/lib/schemas/adhkar";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EMBEDDING_TASK_TYPE,
  resolveBatchSize,
  resolveDelayMs,
  runEmbeddingPipeline,
  type IEmbeddingRepository,
  type IEmbeddingRunOptions,
  type IEmbeddingRunSummary,
  type IEmbeddingTargetRow,
} from "./lib/embedding-engine";
import { parseEmbedEnv, parseReadOnlyEnv, runCli } from "./lib/env";
import { CLI_AUTH_OPTIONS, readRows } from "./lib/supabase-reads";

// ───── ARGUMENTS ──────────────────────────────

export interface IEmbedCliArgs {
  dryRun: boolean;
  force: boolean;
  batchSize?: number;
  delayMs?: number;
}

const USAGE =
  "Usage: pnpm embed (incremental) | pnpm embed:dry (read-only) | [--force] [--batch-size=<10..15>] [--delay-ms=<ms>]";

type TNumericArg = "batchSize" | "delayMs";

const NUMERIC_ARGS: Record<
  TNumericArg,
  { flag: string; resolve: (value: number | undefined, received: string) => number }
> = {
  batchSize: { flag: "--batch-size", resolve: resolveBatchSize },
  delayMs: { flag: "--delay-ms", resolve: resolveDelayMs },
};

/**
 * Reads the command line. No flag means a live incremental run, so every
 * setting must be spelled exactly; a mistyped flag fails here instead of
 * quietly turning into a paid run. Each value is checked with the rule the
 * pipeline applies, so a bad one fails before any credential is read.
 */
export function parseEmbedArgs(args: readonly string[]): IEmbedCliArgs {
  // pnpm forwards the end-of-options marker along with the arguments.
  const operands = args[0] === "--" ? args.slice(1) : args;
  const parsed: IEmbedCliArgs = { dryRun: false, force: false };
  const given = new Set<string>();

  const usageError = (): Error => new Error(`${USAGE} (received: ${args.join(" ")})`);

  const readNumber = (name: TNumericArg, raw: string | undefined): void => {
    if (given.has(name) || raw === undefined) throw usageError();
    given.add(name);
    // Only digits are a number as typed; "12.5", "-1" or " 12" go to the rule as what they are.
    const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
    parsed[name] = NUMERIC_ARGS[name].resolve(value, raw);
  };

  for (let index = 0; index < operands.length; index += 1) {
    const operand = operands[index] ?? "";
    const numericArg = (Object.keys(NUMERIC_ARGS) as TNumericArg[]).find((name) => {
      const flag = NUMERIC_ARGS[name].flag;
      return operand === flag || operand.startsWith(`${flag}=`);
    });

    if (operand === "--dry-run" || operand === "--force") {
      if (given.has(operand)) throw usageError();
      given.add(operand);
      if (operand === "--dry-run") parsed.dryRun = true;
      else parsed.force = true;
    } else if (numericArg && operand.includes("=")) {
      readNumber(numericArg, operand.slice(NUMERIC_ARGS[numericArg].flag.length + 1));
    } else if (numericArg) {
      readNumber(numericArg, operands[index + 1]);
      index += 1;
    } else {
      throw usageError();
    }
  }

  return parsed;
}

// ───── SUMMARY ──────────────────────────────

/** A headline that says what the run did, then every count of the run. */
export function formatEmbeddingRunSummary(summary: IEmbeddingRunSummary): string {
  const lines = [
    summary.mode === "dry-run"
      ? "Embedding dry-run: nothing was sent to the provider and nothing was written. A live run would do the following."
      : `Embedding live run finished: ${summary.saved} of ${summary.targetRows} rows saved.`,
    JSON.stringify(summary, null, 2),
  ];
  if (summary.skippedStale > 0) {
    lines.push(
      `${summary.skippedStale} row${summary.skippedStale === 1 ? "" : "s"} changed while the run was in progress and kept its old state; run the command again to embed ${summary.skippedStale === 1 ? "it" : "them"}.`,
    );
  }
  return lines.join("\n");
}

// ───── LIVE ROW SCHEMAS ──────────────────────────────

// The row contract the app already validates RPC answers against, narrowed to
// what the embedding input is built from.
const liveTargetRowSchema = dhikrV2RowSchema
  .pick({ id: true, dhikr: true, translation: true, bless: true, bless_en: true })
  .extend({
    situation_tags: z.array(z.string()),
    // A row without search text has no value to guard its write against a
    // concurrent change, so the run stops here instead of embedding it.
    search_text: z.string(),
    adhkar_types: z.array(
      z.object({
        types: z.object({
          name: z.string().min(1),
          title_ar: z.string(),
          title_en: z.string(),
        }),
      }),
    ),
  });

// A left join, so a row linked to no Category is still embedded.
const TARGET_SELECT =
  "id, dhikr, translation, bless, bless_en, situation_tags, search_text, " +
  "adhkar_types!left(types(name, title_ar, title_en))";

// ───── DATABASE ACCESS ──────────────────────────────

function supabaseEmbeddingRepository(client: SupabaseClient): IEmbeddingRepository {
  return {
    async fetchTargetRows({ force }) {
      const rows = await readRows(client, "adhkar", TARGET_SELECT, z.array(liveTargetRowSchema), {
        order: "id",
        // Incremental mode is the default: only rows that still have no vector are read.
        filter: force ? undefined : (query) => query.is("embedding", null),
      });
      return rows.map(
        (row): IEmbeddingTargetRow => ({
          id: row.id,
          dhikr: row.dhikr,
          translation: row.translation,
          bless: row.bless,
          bless_en: row.bless_en,
          situation_tags: row.situation_tags,
          search_text: row.search_text,
          categories: row.adhkar_types.map((link) => link.types),
        }),
      );
    },

    async saveBatch(items) {
      let saved = 0;
      let skippedStale = 0;

      for (const item of items) {
        // pgvector reads its text form, `[0.1,0.2,...]`, which is what JSON.stringify writes.
        const { data, error } = await client
          .from("adhkar")
          .update({ embedding: JSON.stringify(item.vector) })
          .eq("id", item.id)
          // The vector belongs to this exact search text. A row re-seeded meanwhile no longer matches and is left for the next run.
          .eq("search_text", item.search_text)
          .select("id");

        if (error) {
          throw new Error(
            `Saving the vector of row ${item.id} failed: ${error.message} (code ${error.code ?? "unknown"})`,
          );
        }
        if (data.length === 0) skippedStale += 1;
        else saved += 1;
      }

      return { saved, skippedStale };
    },
  };
}

// ───── PROVIDER ──────────────────────────────

function googleEmbedBatch(
  apiKey: string,
): (texts: string[]) => Promise<unknown> {
  const google = createGoogleGenerativeAI({ apiKey });
  const model = google.embedding(EMBEDDING_MODEL);

  return async (texts) => {
    const { embeddings } = await embedMany({
      model,
      values: texts,
      // The SDK's own retries are off: this pipeline owns every retry, so a rate limit is never retried twice.
      maxRetries: 0,
      maxParallelCalls: 1,
      providerOptions: {
        google: {
          outputDimensionality: EMBEDDING_DIMENSIONS,
          taskType: EMBEDDING_TASK_TYPE,
        },
      },
    });
    return embeddings;
  };
}

// ───── ENTRY ──────────────────────────────

/**
 * Reports what an embedding run would do (`--dry-run`: public anon key, no
 * provider key, no request) or embeds the target rows with the service-role
 * credential and the Gemini key.
 */
async function main(args: readonly string[], secrets: string[]): Promise<void> {
  const cliArgs = parseEmbedArgs(args);

  let client: SupabaseClient;
  let embedBatch: IEmbeddingRunOptions["embedBatch"];
  if (cliArgs.dryRun) {
    // The public key is all a dry run holds: the database's grants make it read-only by construction.
    const env = parseReadOnlyEnv(process.env);
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, CLI_AUTH_OPTIONS);
    embedBatch = async () => {
      throw new Error("A dry run must never call the embedding provider");
    };
  } else {
    const env = parseEmbedEnv(process.env);
    secrets.push(env.supabaseServiceRoleKey, env.googleApiKey);
    client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, CLI_AUTH_OPTIONS);
    embedBatch = googleEmbedBatch(env.googleApiKey);
  }

  const summary = await runEmbeddingPipeline(supabaseEmbeddingRepository(client), {
    dryRun: cliArgs.dryRun,
    force: cliArgs.force,
    batchSize: cliArgs.batchSize,
    delayMs: cliArgs.delayMs,
    embedBatch,
    onBatchProgress: (info) => {
      const stale =
        info.skippedStale > 0 ? `, ${info.skippedStale} skipped as stale` : "";
      process.stdout.write(
        `batch ${info.batchIndex + 1} of ${info.totalBatches}: ${info.saved} saved${stale}\n`,
      );
    },
  });
  process.stdout.write(`${formatEmbeddingRunSummary(summary)}\n`);
}

// Only act as a CLI when executed directly, so tests can import the pure helpers.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Filled in as credentials are parsed, so an error is redacted with exactly the secrets this process has read.
  const secrets: string[] = [];
  void runCli(() => main(process.argv.slice(2), secrets), () => secrets);
}
