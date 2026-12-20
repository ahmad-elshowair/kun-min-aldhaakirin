import { pathToFileURL } from "node:url";
import {
  CORE_SITUATIONAL_CATEGORY_NAMES,
  citationOf,
  loadCorpusFromDisk,
  type ICorpusBundle,
} from "./lib/corpus";
import { runCli } from "./lib/env";

// ───── ARGUMENTS ──────────────────────────────

export type TSeedMode = "validate_only";

/**
 * Reads the command line. Only Corpus validation exists so far, so every
 * other flag fails loudly instead of falling back to a mode that could
 * touch the database.
 */
export function parseSeedArgs(args: readonly string[]): TSeedMode {
  // pnpm forwards the end-of-options marker along with the arguments.
  const operands = args[0] === "--" ? args.slice(1) : args;

  if (operands.length === 1 && operands[0] === "--validate-only") {
    return "validate_only";
  }
  if (operands.length === 1 && operands[0] === "--dry-run") {
    throw new Error(
      "--dry-run is not available yet: this command can only validate the Corpus",
    );
  }
  throw new Error(`Usage: pnpm corpus:validate (received: ${args.join(" ")})`);
}

// ───── SUMMARY ──────────────────────────────

/** The counts a Corpus review starts from, one line per kind of content and then one per Situational Category. */
export function formatCorpusSummary(bundle: ICorpusBundle): string {
  const dailyRoutine = bundle.categories.filter(
    (category) => category.is_daily_routine,
  ).length;
  const withHisnNumber = bundle.v1Enrichments.filter(
    (row) => row.hisn_number !== null,
  ).length;
  // Stated in every review, so the rows waiting for a verified report are counted, never assumed away.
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

// ───── ENTRY ──────────────────────────────

/** Validates the Corpus and prints its counts; reads no environment variable and makes no database call. */
async function main(args: readonly string[]): Promise<void> {
  const mode = parseSeedArgs(args);
  if (mode !== "validate_only") return;

  const bundle = await loadCorpusFromDisk();
  process.stdout.write(`${formatCorpusSummary(bundle)}\n`);
}

// Only act as a CLI when executed directly, so tests can import the pure helpers.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void runCli(() => main(process.argv.slice(2)));
}
