import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseReadOnlyEnv, runCli } from "./lib/env";

// ───── TYPES & SCHEMAS ──────────────────────────────

export interface ISnapshotMembership {
  name: string;
  order: number;
  is_daily_routine: boolean;
}

export interface ISnapshotRow {
  id: string;
  dhikr: string;
  translation: string | null;
  transliteration: string | null;
  bless: string | null;
  repeat: number;
  audio: string | null;
  memberships: ISnapshotMembership[];
}

export interface IV1Snapshot {
  exported_at: string;
  rows: ISnapshotRow[];
}

const v1CoreFieldsShape = {
  id: z.uuid(),
  dhikr: z.string().min(1),
  translation: z.string().nullable(),
  transliteration: z.string().nullable(),
  bless: z.string().nullable(),
  repeat: z.number().int(),
  audio: z.string().nullable(),
} satisfies z.ZodRawShape;

const snapshotSchema = z.object({
  exported_at: z.string(),
  rows: z.array(
    z.object({
      ...v1CoreFieldsShape,
      memberships: z.array(
        z.object({
          name: z.string().min(1),
          order: z.number().int(),
          is_daily_routine: z.boolean(),
        }),
      ),
    }),
  ),
}) satisfies z.ZodType<IV1Snapshot>;

// LEFT JOIN keeps uncategorized live rows in the snapshot.
const SELECT =
  "id, dhikr, translation, transliteration, bless, repeat, audio, " +
  "adhkar_types(order, types(name, is_daily_routine))";

const liveRowSchema = z.object({
  ...v1CoreFieldsShape,
  adhkar_types: z.array(
    z.object({
      order: z.number().int(),
      types: z.object({
        name: z.string().min(1),
        is_daily_routine: z.boolean(),
      }),
    }),
  ),
});

// ───── COMPARISON ──────────────────────────────

const V1_CORE_FIELDS = [
  "dhikr",
  "translation",
  "transliteration",
  "bless",
  "repeat",
  "audio",
] as const;

// Sort `name#order` strings so DB row order cannot cause false diffs.
const dailyRoutineLinks = (row: ISnapshotRow): string[] =>
  row.memberships
    .filter((membership) => membership.is_daily_routine)
    .map((membership) => `${membership.name}#${membership.order}`)
    .sort();

/** Diffs pinned `before` rows against `after` on core v1 fields and Daily-routine links/order. */
export function diffV1Snapshots(
  before: IV1Snapshot,
  after: IV1Snapshot,
): string[] {
  const afterById = new Map(after.rows.map((row) => [row.id, row]));
  const diffs: string[] = [];

  for (const expected of [...before.rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const actual = afterById.get(expected.id);
    if (!actual) {
      diffs.push(`${expected.id}: row is missing`);
      continue;
    }

    for (const field of V1_CORE_FIELDS) {
      if (expected[field] !== actual[field]) {
        diffs.push(
          `${expected.id} ${field}: ${JSON.stringify(expected[field])} -> ${JSON.stringify(actual[field])}`,
        );
      }
    }

    const expectedLinks = dailyRoutineLinks(expected);
    const actualLinks = dailyRoutineLinks(actual);
    if (expectedLinks.join(" | ") !== actualLinks.join(" | ")) {
      diffs.push(
        `${expected.id} daily_routine: [${expectedLinks.join(", ")}] -> [${actualLinks.join(", ")}]`,
      );
    }
  }

  return diffs;
}

/** Parses `--compare <path>` (or null for plain export); rejects typos. */
export function parseComparePath(args: readonly string[]): string | null {
  // pnpm forwards `--` with script arguments.
  const operands = args[0] === "--" ? args.slice(1) : args;
  if (operands.length === 0) return null;
  if (operands.length === 2 && operands[0] === "--compare" && operands[1]) {
    return operands[1];
  }
  if (operands.length === 1 && operands[0].startsWith("--compare=")) {
    const path = operands[0].slice("--compare=".length);
    if (path) return path;
  }
  throw new Error(
    `Usage: pnpm snapshot:v1 -- --compare <before.json> (received: ${args.join(" ")})`,
  );
}

// ───── LIVE READ ──────────────────────────────

// PostgREST caps responses at 1000 rows; refuse hitting the cap to avoid silent truncation.
const MAX_ROWS = 1000;

async function fetchSnapshot(client: SupabaseClient): Promise<IV1Snapshot> {
  const { data, error } = await client
    .from("adhkar")
    .select(SELECT)
    .order("id")
    .limit(MAX_ROWS);

  if (error) throw new Error(`Could not read public.adhkar: ${error.message}`);

  const liveRows = z.array(liveRowSchema).parse(data);
  if (liveRows.length >= MAX_ROWS) {
    throw new Error(
      `public.adhkar returned ${liveRows.length} rows; the snapshot may be truncated`,
    );
  }

  return {
    exported_at: new Date().toISOString(),
    rows: liveRows.map((row) => ({
      id: row.id,
      dhikr: row.dhikr,
      translation: row.translation,
      transliteration: row.transliteration,
      bless: row.bless,
      repeat: row.repeat,
      audio: row.audio,
      memberships: row.adhkar_types.map((link) => ({
        name: link.types.name,
        order: link.order,
        is_daily_routine: link.types.is_daily_routine,
      })),
    })),
  };
}

async function main(args: readonly string[]): Promise<void> {
  const comparePath = parseComparePath(args);
  const before =
    comparePath === null
      ? null
      : snapshotSchema.parse(JSON.parse(await readFile(comparePath, "utf8")));

  const env = parseReadOnlyEnv(process.env);
  const client: SupabaseClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const live = await fetchSnapshot(client);

  if (before === null) {
    process.stdout.write(`${JSON.stringify(live, null, 2)}\n`);
    return;
  }

  const diffs = diffV1Snapshots(before, live);
  if (diffs.length > 0) {
    throw new Error(
      `v1 snapshot changed (${diffs.length} difference${diffs.length === 1 ? "" : "s"}):\n${diffs.join("\n")}`,
    );
  }
  process.stdout.write(
    `v1 snapshot unchanged: ${before.rows.length} pinned rows keep their core fields, Daily-routine links and order.\n`,
  );
}

// Guard CLI entry so tests can import pure helpers.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void runCli(() => main(process.argv.slice(2)));
}
