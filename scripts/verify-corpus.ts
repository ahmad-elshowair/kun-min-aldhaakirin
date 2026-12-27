import { embed } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dhikrV2RowSchema } from "../src/schemas/adhkar";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  QUERY_EMBEDDING_TASK_TYPE,
} from "../src/constants/dhikr-finder";
import {
  loadCorpusFromDisk,
  type ICorpusBundle,
} from "./lib/corpus";
import { parseGoogleApiKey, parseReadOnlyEnv, runCli } from "./lib/env";
import {
  CLI_AUTH_OPTIONS,
  DHIKR_V2_COLUMNS,
  liveCategoryRowSchema,
  liveMembershipRowSchema,
  readRows,
} from "./lib/supabase-reads";
import {
  categoryCheck,
  check,
  citationCheck,
  describeError,
  embeddingCheck,
  formatCheckTable,
  parityCheck,
  parseVerifyArgs,
  probeCheck,
  searchTextCheck,
  supabaseHybridSearch,
  uniquenessCheck,
  type ICheckResult,
  type ILiveAudit,
} from "./lib/verify-checks";


// ───── LIVE READ ──────────────────────────────

// Extend the RPC schema with the three table-only columns.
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
      // Shared retry loop owns retries here too.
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

// ───── ENTRY ──────────────────────────────

function report(results: readonly ICheckResult[]): void {
  process.stdout.write(
    `Corpus verification (read-only, public key)\n${formatCheckTable(results)}\n`,
  );
  if (results.some((result) => result.problems.length > 0)) {
    process.exitCode = 1;
  }
}

async function main(args: readonly string[], secrets: string[]): Promise<void> {
  parseVerifyArgs(args);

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

  // Anon key keeps all database reads read-only by DB grants.
  let client: SupabaseClient;
  let audit: ILiveAudit;
  try {
    const env = parseReadOnlyEnv(process.env);
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, CLI_AUTH_OPTIONS);
    audit = await readAudit(client);
  } catch (error) {
    // Report under its own label so a live-read failure is not blamed on the Corpus.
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

  // Provider key is read only here so Checks 1–6 and 8 still run without it.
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

// Guard CLI entry so tests can import pure checks.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const secrets: string[] = [];
  void runCli(() => main(process.argv.slice(2), secrets), () => secrets);
}
