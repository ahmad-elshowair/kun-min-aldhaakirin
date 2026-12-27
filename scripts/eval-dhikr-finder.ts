import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCorpusFromDisk } from "./lib/corpus";
import { parseGoogleApiKey, parseReadOnlyEnv, redactSecrets, runCli } from "./lib/env";
import {
  buildOfflineCandidateIndex,
  evalCategorySchema,
  loadAndValidateEvalDataset,
  type TEvalCategory,
} from "./lib/eval-dataset";
import {
  DEFAULT_COOLDOWN_MS,
  DEFAULT_DELAY_MS,
  DEFAULT_MAX_CASES,
  HARD_MAX_CASES,
  MAX_COOLDOWN_MS,
  MAX_DELAY_MS,
  runLiveEvalSuite,
  runOfflineEvalSuite,
} from "./lib/eval-runner";
import { formatScorecard } from "./lib/eval-scorecard";

// ───── ARG PARSING ──────────────────────────────

export interface IEvalCliArgs {
  live: boolean;
  category: TEvalCategory | null;
  delayMs: number;
  cooldownMs: number;
  maxCases: number;
  outPath: string | null;
}

function parseBoundedInt(
  flag: string,
  raw: string | undefined,
  min: number,
  max: number,
): number {
  if (raw === undefined || !/^\d+$/.test(raw)) {
    throw new Error(`Invalid integer for ${flag}: "${raw ?? ""}"`);
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${flag} must be between ${min} and ${max} (got ${value})`);
  }
  return value;
}

export function parseEvalArgs(argv: readonly string[]): IEvalCliArgs {
  let live = false;
  let category: TEvalCategory | null = null;
  let delayMs = DEFAULT_DELAY_MS;
  let cooldownMs = DEFAULT_COOLDOWN_MS;
  let maxCases = DEFAULT_MAX_CASES;
  let outPath: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") {
      continue;
    }
    if (arg === "--live") {
      live = true;
      continue;
    }
    if (arg === "--category") {
      const value = argv[i + 1];
      const parsed = evalCategorySchema.safeParse(value);
      if (!parsed.success) {
        throw new Error(
          `Invalid --category value: "${value ?? ""}". Expected one of: msa, english, egyptian, franco, out_of_scope`,
        );
      }
      category = parsed.data;
      i += 1;
      continue;
    }
    if (arg === "--delay-ms") {
      delayMs = parseBoundedInt("--delay-ms", argv[i + 1], 0, MAX_DELAY_MS);
      i += 1;
      continue;
    }
    if (arg === "--cooldown-ms") {
      cooldownMs = parseBoundedInt(
        "--cooldown-ms",
        argv[i + 1],
        0,
        MAX_COOLDOWN_MS,
      );
      i += 1;
      continue;
    }
    if (arg === "--max-cases") {
      maxCases = parseBoundedInt(
        "--max-cases",
        argv[i + 1],
        1,
        HARD_MAX_CASES,
      );
      i += 1;
      continue;
    }
    if (arg === "--out") {
      const value = argv[i + 1];
      if (!value || value.trim().length === 0) {
        throw new Error("Missing file path for --out");
      }
      outPath = resolve(value);
      i += 1;
      continue;
    }
    throw new Error(`Unknown flag: ${arg}`);
  }

  return { live, category, delayMs, cooldownMs, maxCases, outPath };
}

// ───── MAIN ──────────────────────────────

async function main(): Promise<void> {
  const args = parseEvalArgs(process.argv.slice(2));
  const secrets: string[] = [];

  await runCli(
    async () => {
      const corpus = await loadCorpusFromDisk();
      const cases = await loadAndValidateEvalDataset(undefined, corpus);
      const index = buildOfflineCandidateIndex(corpus);

      let scorecard;
      if (args.live) {
        const readOnlyEnv = parseReadOnlyEnv(process.env);
        const apiKey = parseGoogleApiKey(process.env);
        secrets.push(readOnlyEnv.supabaseAnonKey, apiKey);

        scorecard = await runLiveEvalSuite({
          cases,
          categoryTitlesBySlug: index.categoryTitlesBySlug,
          apiKey,
          filterCategory: args.category,
          delayMs: args.delayMs,
          cooldownMs: args.cooldownMs,
          maxCases: args.maxCases,
        });
      } else {
        scorecard = await runOfflineEvalSuite({
          cases,
          index,
          filterCategory: args.category,
          maxCases: args.maxCases,
        });
      }

      const reportText = redactSecrets(formatScorecard(scorecard), secrets);
      process.stdout.write(`${reportText}\n`);

      if (args.outPath) {
        const json = redactSecrets(JSON.stringify(scorecard, null, 2), secrets);
        await writeFile(args.outPath, `${json}\n`, "utf8");
      }

      if (!scorecard.overallPassed) {
        process.exitCode = 1;
      }
    },
    () => secrets,
  );
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });
}
