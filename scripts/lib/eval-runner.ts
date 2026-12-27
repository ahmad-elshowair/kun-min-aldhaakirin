import type {
  IFinderLogEvent,
  ISearchAdhkarResult,
} from "../../src/definitions";
import { runDhikrFinder } from "../../src/lib/dhikr-finder/pipeline";
import { runHybridAdhkarSearch } from "../../src/lib/supabase/adhkar-rpc";
import type {
  IEvalCase,
  IOfflineCandidateIndex,
  TEvalCategory,
} from "./eval-dataset";
import {
  MOCK_API_KEY,
  buildOfflineProposal,
  makeMockSearch,
  makeProposalModel,
  makeUnitEmbeddingModel,
  runAdversarialSuite,
  runFallbackSuite,
  selectOfflineCandidates,
} from "./eval-offline-suites";
import { buildScorecard } from "./eval-scorecard";
import type {
  ICaseExecutionObservation,
  IEvalScorecard,
  TCategoryTitlesMap,
} from "./eval-scoring";

// ───── CONSTANTS ──────────────────────────────

export const DEFAULT_DELAY_MS = 2_000;
export const DEFAULT_COOLDOWN_MS = 12_000;
export const DEFAULT_MAX_CASES = 40;
export const MAX_DELAY_MS = 30_000;
export const MAX_COOLDOWN_MS = 30_000;
export const HARD_MAX_CASES = 50;

// ───── CANDIDATE CAPTURE SEAM ──────────────────────────────

export interface ICandidateCapturingSearch {
  searchHybrid: typeof runHybridAdhkarSearch;
  getLastCandidates: () => readonly ISearchAdhkarResult[];
  reset: () => void;
}

/** Wraps hybrid search to capture the exact Candidate set returned to the pipeline. */
export function createCandidateCapturingSearch(
  baseSearch: typeof runHybridAdhkarSearch = runHybridAdhkarSearch,
): ICandidateCapturingSearch {
  let lastCandidates: readonly ISearchAdhkarResult[] = [];

  const searchHybrid: typeof runHybridAdhkarSearch = async (params) => {
    const result = await baseSearch(params);
    if (result.ok) {
      lastCandidates = result.data;
    }
    return result;
  };

  return {
    searchHybrid,
    getLastCandidates: () => lastCandidates,
    reset: () => {
      lastCandidates = [];
    },
  };
}

// ───── RUNNERS ──────────────────────────────

function filterAndCapCases(
  cases: readonly IEvalCase[],
  filterCategory: TEvalCategory | null,
  maxCases: number,
): { selected: IEvalCase[]; runScope: "full" | "partial" } {
  const filtered = filterCategory
    ? cases.filter((c) => c.category === filterCategory)
    : [...cases];
  const selected = filtered.slice(0, maxCases);
  const isPartial = filterCategory !== null || selected.length < cases.length;
  return { selected, runScope: isPartial ? "partial" : "full" };
}

export interface IOfflineEvalOptions {
  cases: readonly IEvalCase[];
  index: IOfflineCandidateIndex;
  filterCategory?: TEvalCategory | null;
  maxCases?: number;
  now?: () => number;
}

export async function runOfflineEvalSuite(
  options: IOfflineEvalOptions,
): Promise<IEvalScorecard> {
  const filterCategory = options.filterCategory ?? null;
  const maxCases = options.maxCases ?? DEFAULT_MAX_CASES;
  const now = options.now ?? (() => Date.now());
  const startedAt = new Date(now()).toISOString();

  const { selected, runScope } = filterAndCapCases(
    options.cases,
    filterCategory,
    maxCases,
  );
  const observations: ICaseExecutionObservation[] = [];

  for (const evalCase of selected) {
    const candidates = selectOfflineCandidates(evalCase, options.index);
    const capturing = createCandidateCapturingSearch(makeMockSearch(candidates));
    const proposal = buildOfflineProposal(evalCase, candidates);

    const caseStart = now();
    const result = await runDhikrFinder(
      { query: evalCase.query, language: evalCase.uiLanguage },
      {
        apiKey: MOCK_API_KEY,
        embeddingModel: makeUnitEmbeddingModel(),
        generationModel: makeProposalModel(proposal),
        searchHybrid: capturing.searchHybrid,
        now,
        logEvent: () => {},
      },
    );
    const durationMs = Math.max(0, now() - caseStart);

    observations.push({
      evalCase,
      durationMs,
      ok: result.ok,
      response: result.ok ? result.response : null,
      candidateSet: capturing.getLastCandidates(),
      logEvent: result.logEvent,
      errorSummary: result.ok ? null : result.error,
    });
  }

  const adversarial = runAdversarialSuite(options.index);
  const fallbackSuite = await runFallbackSuite(options.index);
  const finishedAt = new Date(now()).toISOString();

  return buildScorecard({
    mode: "offline",
    runScope,
    filterCategory,
    startedAt,
    finishedAt,
    pacing: { delayMs: 0, cooldownMs: 0, maxCases },
    observations,
    categoryTitlesBySlug: options.index.categoryTitlesBySlug,
    adversarial,
    fallbackSuite,
  });
}

export interface ILiveEvalOptions {
  cases: readonly IEvalCase[];
  categoryTitlesBySlug: TCategoryTitlesMap;
  apiKey: string;
  searchHybrid?: typeof runHybridAdhkarSearch;
  filterCategory?: TEvalCategory | null;
  delayMs?: number;
  cooldownMs?: number;
  maxCases?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  logEvent?: (event: IFinderLogEvent) => void;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Runs eval cases sequentially against live Gemini + Supabase with zero retries. */
export async function runLiveEvalSuite(
  options: ILiveEvalOptions,
): Promise<IEvalScorecard> {
  const filterCategory = options.filterCategory ?? null;
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const cooldownMs = Math.min(
    MAX_COOLDOWN_MS,
    options.cooldownMs ?? DEFAULT_COOLDOWN_MS,
  );
  const maxCases = options.maxCases ?? DEFAULT_MAX_CASES;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? (() => Date.now());
  const logEvent = options.logEvent ?? (() => {});
  const baseSearch = options.searchHybrid ?? runHybridAdhkarSearch;
  const startedAt = new Date(now()).toISOString();

  const { selected, runScope } = filterAndCapCases(
    options.cases,
    filterCategory,
    maxCases,
  );
  const observations: ICaseExecutionObservation[] = [];

  for (let i = 0; i < selected.length; i += 1) {
    const evalCase = selected[i];
    const capturing = createCandidateCapturingSearch(baseSearch);
    const caseStart = now();
    const result = await runDhikrFinder(
      { query: evalCase.query, language: evalCase.uiLanguage },
      {
        apiKey: options.apiKey,
        searchHybrid: capturing.searchHybrid,
        now,
        logEvent,
      },
    );
    const durationMs = Math.max(0, now() - caseStart);

    const obs: ICaseExecutionObservation = {
      evalCase,
      durationMs,
      ok: result.ok,
      response: result.ok ? result.response : null,
      candidateSet: capturing.getLastCandidates(),
      logEvent: result.logEvent,
      errorSummary: result.ok ? null : result.error,
    };
    observations.push(obs);

    if (i < selected.length - 1) {
      if (obs.response?.fallbackReason === "rate_limited") {
        await sleep(cooldownMs);
      } else if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }

  const finishedAt = new Date(now()).toISOString();

  return buildScorecard({
    mode: "live",
    runScope,
    filterCategory,
    startedAt,
    finishedAt,
    pacing: { delayMs, cooldownMs, maxCases },
    observations,
    categoryTitlesBySlug: options.categoryTitlesBySlug,
    adversarial: [],
    fallbackSuite: [],
  });
}
