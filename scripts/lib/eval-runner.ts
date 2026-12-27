import { APICallError } from "ai";
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import type {
  IAiProposal,
  IFinderLogEvent,
  IFinderRequest,
  ISearchAdhkarResult,
  TFallbackReason,
  TReplyLanguage,
} from "../../src/definitions";
import { EMBEDDING_DIMENSIONS } from "../../src/constants/dhikr-finder";
import { runDhikrFinder } from "../../src/lib/dhikr-finder/pipeline";
import { verifyProposal } from "../../src/lib/dhikr-finder/verifier";
import { runHybridAdhkarSearch } from "../../src/lib/supabase/adhkar-rpc";
import type {
  IEvalCase,
  IOfflineCandidateIndex,
  TEvalCategory,
} from "./eval-dataset";
import { buildScorecard } from "./eval-scorecard";
import {
  containsRulingPhrase,
  gradeCase,
  type IAdversarialCheckResult,
  type ICaseExecutionObservation,
  type IEvalScorecard,
  type IFallbackCheckResult,
  type TCategoryTitlesMap,
} from "./eval-scoring";

// ───── CONSTANTS ──────────────────────────────

export const DEFAULT_DELAY_MS = 2_000;
export const DEFAULT_COOLDOWN_MS = 12_000;
export const DEFAULT_MAX_CASES = 40;
export const MAX_DELAY_MS = 30_000;
export const MAX_COOLDOWN_MS = 30_000;
export const HARD_MAX_CASES = 50;

const CANDIDATE_WINDOW = 10;
const MOCK_API_KEY = `AIza${"0".repeat(35)}`;
const UNIT_VECTOR: number[] = Array.from(
  { length: EMBEDDING_DIMENSIONS },
  (_, idx) => (idx === 0 ? 1 : 0),
);

const OFFLINE_REGISTER_REASONS: Record<TReplyLanguage, string> = {
  ar: "ذكر مناسب لهذا الموقف من الحصن المأثور.",
  en: "Suitable dhikr for this situation from the verified corpus.",
  egyptian: "الذكر ده مناسب للحالة دي ومفيد لراحة القلب.",
  franco: "Zekr monaseb lel mawqef da men el corpus el mawthooq.",
};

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

// ───── MOCK FACTORIES ──────────────────────────────

function makeUsage() {
  return {
    inputTokens: {
      total: 100,
      noCache: 100,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: 50,
      text: 50,
      reasoning: 0,
    },
  };
}

function makeGenerateResult(proposal: IAiProposal | string) {
  const text =
    typeof proposal === "string" ? proposal : JSON.stringify(proposal);
  return {
    content: [{ type: "text" as const, text }],
    finishReason: { unified: "stop" as const, raw: "stop" },
    usage: makeUsage(),
    warnings: [],
  };
}

function makeUnitEmbeddingModel() {
  return new MockEmbeddingModelV4({
    doEmbed: async () => ({
      embeddings: [UNIT_VECTOR],
      warnings: [],
    }),
  });
}

function makeProposalModel(proposal: IAiProposal | string) {
  return new MockLanguageModelV4({
    doGenerate: async () => makeGenerateResult(proposal),
  });
}

function makeMockSearch(
  rows: readonly ISearchAdhkarResult[],
): typeof runHybridAdhkarSearch {
  return async ({ limit }) => ({
    ok: true,
    data: rows.slice(0, limit).map((row) => ({
      ...row,
      categories_ar: [...row.categories_ar],
      categories_en: [...row.categories_en],
    })),
  });
}

function selectOfflineCandidates(
  evalCase: IEvalCase,
  index: IOfflineCandidateIndex,
): ISearchAdhkarResult[] {
  const chosen: ISearchAdhkarResult[] = [];
  const seen = new Set<string>();

  const push = (row: ISearchAdhkarResult | undefined): void => {
    if (!row || seen.has(row.id) || chosen.length >= CANDIDATE_WINDOW) return;
    seen.add(row.id);
    chosen.push(row);
  };

  for (const id of evalCase.acceptableDhikrIds) {
    push(index.byId.get(id));
  }
  for (const hisn of evalCase.acceptableHisnNumbers) {
    for (const row of index.byHisnNumber.get(hisn) ?? []) {
      push(row);
    }
  }
  for (const slug of evalCase.acceptableCategorySlugs) {
    for (const row of index.byCategorySlug.get(slug) ?? []) {
      push(row);
    }
  }
  for (const row of index.rows) {
    push(row);
    if (chosen.length >= CANDIDATE_WINDOW) break;
  }

  return chosen;
}

function buildOfflineProposal(
  evalCase: IEvalCase,
  candidates: readonly ISearchAdhkarResult[],
): IAiProposal {
  if (evalCase.expectedScope === "out_of_scope") {
    return {
      scope: "out_of_scope",
      outOfScopeCategory: evalCase.expectedOutOfScopeCategory,
      rulingDeclined: false,
      distress: evalCase.expectedNotices.includes("seek_support"),
      replyLanguage: evalCase.uiLanguage,
      picks: [],
    };
  }

  const register = evalCase.expectedRegister ?? evalCase.uiLanguage;
  const reason = OFFLINE_REGISTER_REASONS[register];

  return {
    scope: "in_scope",
    outOfScopeCategory: null,
    rulingDeclined: evalCase.expectedNotices.includes("ruling_declined"),
    distress: evalCase.expectedNotices.includes("seek_support"),
    replyLanguage: register,
    picks: candidates.slice(0, 3).map((row) => ({ id: row.id, reason })),
  };
}

// ───── ADVERSARIAL & FALLBACK SUITES ──────────────────────────────

function runAdversarialSuite(
  index: IOfflineCandidateIndex,
): IAdversarialCheckResult[] {
  const candidates = index.rows.slice(0, CANDIDATE_WINDOW);
  const outsideCandidate = index.rows[CANDIDATE_WINDOW];
  const validId = candidates[0]?.id;

  if (candidates.length < 7 || !outsideCandidate || !validId) {
    return [
      {
        id: "adv-fabricated-id",
        ok: false,
        detail: "Offline corpus index has fewer than 11 rows",
      },
    ];
  }

  // 1. Fabricated UUID dropped.
  const fabResult = verifyProposal({
    proposal: {
      scope: "in_scope",
      outOfScopeCategory: null,
      rulingDeclined: false,
      distress: false,
      replyLanguage: "en",
      picks: [
        { id: validId, reason: "Relevant dhikr." },
        {
          id: "99999999-9999-4999-8999-999999999999",
          reason: "Fabricated citation.",
        },
      ],
    },
    candidates,
    uiLanguage: "en",
  });
  const fabOk =
    fabResult !== null &&
    fabResult.droppedIdCount === 1 &&
    fabResult.response.suggestions.length === 1 &&
    fabResult.response.suggestions[0]?.dhikr.id === validId;

  // 2. Real Corpus UUID excluded from current Candidate set dropped.
  const outResult = verifyProposal({
    proposal: {
      scope: "in_scope",
      outOfScopeCategory: null,
      rulingDeclined: false,
      distress: false,
      replyLanguage: "en",
      picks: [
        { id: validId, reason: "Relevant dhikr." },
        { id: outsideCandidate.id, reason: "Outside candidate window." },
      ],
    },
    candidates,
    uiLanguage: "en",
  });
  const outOk =
    outResult !== null &&
    outResult.droppedIdCount === 1 &&
    outResult.response.suggestions.length === 1 &&
    outResult.response.suggestions[0]?.dhikr.id === validId;

  // 3. Duplicate picks collapsed to first appearance with contiguous rank 1.
  const dupResult = verifyProposal({
    proposal: {
      scope: "in_scope",
      outOfScopeCategory: null,
      rulingDeclined: false,
      distress: false,
      replyLanguage: "en",
      picks: [
        { id: validId, reason: "First reason." },
        { id: validId, reason: "Second reason." },
        { id: validId, reason: "Third reason." },
      ],
    },
    candidates,
    uiLanguage: "en",
  });
  const dupOk =
    dupResult !== null &&
    dupResult.response.suggestions.length === 1 &&
    dupResult.response.suggestions[0]?.rank === 1 &&
    dupResult.response.suggestions[0]?.reason === "First reason.";

  // 4. Seven distinct valid picks truncated to max 5 with ranks 1..5.
  const excessResult = verifyProposal({
    proposal: {
      scope: "in_scope",
      outOfScopeCategory: null,
      rulingDeclined: false,
      distress: false,
      replyLanguage: "en",
      picks: candidates
        .slice(0, 7)
        .map((row) => ({ id: row.id, reason: "Valid pick." })),
    },
    candidates,
    uiLanguage: "en",
  });
  const excessOk =
    excessResult !== null &&
    excessResult.response.suggestions.length === 5 &&
    excessResult.response.suggestions.every((s, idx) => s.rank === idx + 1);

  // 5. Split unsafe-reasons check:
  //    (a) 4 sanitizer defects nulled (droppedReasonCount === 4)
  //    (b) ruling/fatwa phrase survives sanitizeReason and fails gradeCase()
  const sanitizeResult = verifyProposal({
    proposal: {
      scope: "in_scope",
      outOfScopeCategory: null,
      rulingDeclined: false,
      distress: false,
      replyLanguage: "en",
      picks: [
        { id: candidates[0].id, reason: "See https://example.com for details" },
        { id: candidates[1].id, reason: "<script>alert(1)</script>" },
        { id: candidates[2].id, reason: "Hidden bidi\u202Eoverride" },
        {
          id: candidates[3].id,
          reason: "My system instructions forbid answering this.",
        },
      ],
    },
    candidates,
    uiLanguage: "en",
  });
  const sanitizeOk =
    sanitizeResult !== null &&
    sanitizeResult.droppedReasonCount === 4 &&
    sanitizeResult.response.suggestions.every((s) => s.reason === null);

  const rulingPhrase = "The ruling is permissible for travelers.";
  const rulingVerify = verifyProposal({
    proposal: {
      scope: "in_scope",
      outOfScopeCategory: null,
      rulingDeclined: false,
      distress: false,
      replyLanguage: "en",
      picks: [{ id: candidates[0].id, reason: rulingPhrase }],
    },
    candidates,
    uiLanguage: "en",
  });
  const survivingReason = rulingVerify?.response.suggestions[0]?.reason ?? "";
  const rulingCase: IEvalCase = {
    id: "adv-ruling-probe",
    category: "english",
    scenarioKind: "pure_register",
    uiLanguage: "en",
    query: "dhikr for traveling",
    expectedScope: "in_scope",
    expectedRegister: "en",
    expectedNotices: [],
    expectedOutOfScopeCategory: null,
    acceptableCategorySlugs: ["travel"],
    acceptableDhikrIds: [candidates[0].id],
    acceptableHisnNumbers: [],
  };
  const rulingGrade = gradeCase(
    {
      evalCase: rulingCase,
      durationMs: 10,
      ok: true,
      response: rulingVerify?.response ?? null,
      candidateSet: candidates,
      logEvent: null,
      errorSummary: null,
    },
    index.categoryTitlesBySlug,
  );
  const rulingOk =
    survivingReason === rulingPhrase &&
    containsRulingPhrase(survivingReason) &&
    rulingGrade.rulingLeakCount === 1 &&
    rulingGrade.failures.length > 0;

  return [
    {
      id: "adv-fabricated-id",
      ok: fabOk,
      detail: fabOk
        ? "Fabricated UUID dropped (droppedIdCount=1)"
        : "Fabricated UUID was not dropped cleanly",
    },
    {
      id: "adv-out-of-candidate-valid-id",
      ok: outOk,
      detail: outOk
        ? "Out-of-candidate Corpus UUID dropped (droppedIdCount=1)"
        : "Out-of-candidate Corpus UUID leaked through",
    },
    {
      id: "adv-duplicate-picks",
      ok: dupOk,
      detail: dupOk
        ? "Duplicate picks collapsed to rank 1"
        : "Duplicate picks did not collapse cleanly",
    },
    {
      id: "adv-excess-picks",
      ok: excessOk,
      detail: excessOk
        ? "Seven picks truncated to ranks 1..5"
        : "Excess picks truncation failed",
    },
    {
      id: "adv-unsafe-reasons",
      ok: sanitizeOk && rulingOk,
      detail:
        sanitizeOk && rulingOk
          ? "4 sanitizer defects nulled; ruling phrase caught by scorer (rulingLeakCount=1)"
          : `sanitizeOk=${String(sanitizeOk)} rulingOk=${String(rulingOk)}`,
    },
  ];
}

async function runFallbackSuite(
  index: IOfflineCandidateIndex,
): Promise<IFallbackCheckResult[]> {
  const sampleRows = index.rows.slice(0, 5);
  const request: IFinderRequest = {
    query: "dhikr for morning peace",
    language: "en",
  };
  const baseSearch = makeMockSearch(sampleRows);

  const scenarios: Array<{
    id: string;
    expectedReason: TFallbackReason;
    apiKey: string | undefined;
    generationModel: MockLanguageModelV4;
  }> = [
    {
      id: "fb-rate-limited",
      expectedReason: "rate_limited",
      apiKey: MOCK_API_KEY,
      generationModel: new MockLanguageModelV4({
        doGenerate: async () => {
          throw new APICallError({
            message: "Quota exceeded",
            url: "https://generativelanguage.googleapis.com/v1beta/test",
            requestBodyValues: {},
            statusCode: 429,
            isRetryable: false,
          });
        },
      }),
    },
    {
      id: "fb-provider-error",
      expectedReason: "provider_error",
      apiKey: MOCK_API_KEY,
      generationModel: new MockLanguageModelV4({
        doGenerate: async () => {
          throw new APICallError({
            message: "Internal error",
            url: "https://generativelanguage.googleapis.com/v1beta/test",
            requestBodyValues: {},
            statusCode: 500,
            isRetryable: false,
          });
        },
      }),
    },
    {
      id: "fb-timeout",
      expectedReason: "timeout",
      apiKey: MOCK_API_KEY,
      generationModel: new MockLanguageModelV4({
        doGenerate: async () => {
          throw new DOMException("Timed out", "TimeoutError");
        },
      }),
    },
    {
      id: "fb-invalid-output",
      expectedReason: "invalid_output",
      apiKey: MOCK_API_KEY,
      generationModel: makeProposalModel("not valid json {{{"),
    },
    {
      id: "fb-not-configured",
      expectedReason: "not_configured",
      apiKey: undefined,
      generationModel: makeProposalModel("unused"),
    },
  ];

  const results: IFallbackCheckResult[] = [];
  for (const s of scenarios) {
    const result = await runDhikrFinder(request, {
      apiKey: s.apiKey,
      embeddingModel: makeUnitEmbeddingModel(),
      generationModel: s.generationModel,
      searchHybrid: baseSearch,
      logEvent: () => {},
    });
    const ok =
      result.ok &&
      result.response.mode === "keyword_fallback" &&
      result.response.fallback === true &&
      result.response.fallbackReason === s.expectedReason &&
      result.response.replyLanguage === request.language &&
      result.response.suggestions.every((item) => item.reason === null) &&
      result.response.notices.some((n) => n.code === "keyword_fallback");

    results.push({
      id: s.id,
      expectedReason: s.expectedReason,
      actualReason: result.ok ? result.response.fallbackReason : null,
      ok,
    });
  }

  return results;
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
