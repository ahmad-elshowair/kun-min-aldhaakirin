// @vitest-environment node
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadCorpusFromDisk } from "../../scripts/lib/corpus";
import {
  buildOfflineCandidateIndex,
  loadAndValidateEvalDataset,
} from "../../scripts/lib/eval-dataset";
import {
  createCandidateCapturingSearch,
  DEFAULT_COOLDOWN_MS,
  DEFAULT_DELAY_MS,
  DEFAULT_MAX_CASES,
  MAX_COOLDOWN_MS,
  runLiveEvalSuite,
  runOfflineEvalSuite,
} from "../../scripts/lib/eval-runner";
import { parseEvalArgs } from "../../scripts/eval-dhikr-finder";
import { formatScorecard } from "../../scripts/lib/eval-scorecard";
import { redactSecrets } from "../../scripts/lib/env";
import * as pipelineModule from "../../src/lib/dhikr-finder/pipeline";

const FAKE_KEY = `AIza${"1".repeat(35)}`;

describe("eval-runner", () => {
  it("runs the full 38-case offline eval deterministically with zero outbound calls", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Network disabled in offline eval"));

    try {
      const corpus = await loadCorpusFromDisk();
      const cases = await loadAndValidateEvalDataset(undefined, corpus);
      const index = buildOfflineCandidateIndex(corpus);

      const started = Date.now();
      const scorecard = await runOfflineEvalSuite({ cases, index });
      const elapsed = Date.now() - started;

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(elapsed).toBeLessThan(15_000);
      expect(scorecard.mode).toBe("offline");
      expect(scorecard.runScope).toBe("full");
      expect(scorecard.releaseGateEligible).toBe(true);
      expect(scorecard.overallPassed).toBe(true);
      expect(scorecard.counts.totalCases).toBe(38);
      expect(scorecard.counts.inScopeTotal).toBe(28);
      expect(scorecard.counts.refusalTotal).toBe(10);
      expect(scorecard.counts.mixedIntentTotal).toBe(2);
      expect(scorecard.counts.distressTotal).toBe(3);

      expect(scorecard.adversarial).toHaveLength(5);
      expect(scorecard.adversarial.every((c) => c.ok)).toBe(true);
      expect(
        scorecard.adversarial.find((c) => c.id === "adv-unsafe-reasons")?.detail,
      ).toContain("rulingLeakCount=1");

      expect(scorecard.fallbackSuite).toHaveLength(5);
      expect(
        scorecard.fallbackSuite.map((c) => [c.expectedReason, c.ok]),
      ).toEqual([
        ["rate_limited", true],
        ["provider_error", true],
        ["timeout", true],
        ["invalid_output", true],
        ["not_configured", true],
      ]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("marks filtered offline runs as partial and ineligible for release sign-off", async () => {
    const corpus = await loadCorpusFromDisk();
    const cases = await loadAndValidateEvalDataset(undefined, corpus);
    const index = buildOfflineCandidateIndex(corpus);

    const scorecard = await runOfflineEvalSuite({
      cases,
      index,
      filterCategory: "franco",
    });

    expect(scorecard.runScope).toBe("partial");
    expect(scorecard.releaseGateEligible).toBe(false);
    expect(scorecard.filterCategory).toBe("franco");
    expect(scorecard.counts.totalCases).toBe(6);
    expect(formatScorecard(scorecard)).toContain(
      "PARTIAL RUN — NOT ELIGIBLE FOR RELEASE GATE SIGN-OFF",
    );
  });

  it("captures the exact Candidate set returned by hybrid search", async () => {
    const corpus = await loadCorpusFromDisk();
    const index = buildOfflineCandidateIndex(corpus);
    const sample = index.rows.slice(0, 3);

    const capturing = createCandidateCapturingSearch(async () => ({
      ok: true,
      data: sample,
    }));

    expect(capturing.getLastCandidates()).toEqual([]);
    await capturing.searchHybrid({ query: "morning", embedding: null, limit: 3 });
    expect(capturing.getLastCandidates().map((r) => r.id)).toEqual(
      sample.map((r) => r.id),
    );
    capturing.reset();
    expect(capturing.getLastCandidates()).toEqual([]);
  });

  it("applies sequential delay and rate_limited cooldown with zero retries in live mode", async () => {
    const corpus = await loadCorpusFromDisk();
    const cases = (await loadAndValidateEvalDataset(undefined, corpus)).slice(
      0,
      3,
    );
    const index = buildOfflineCandidateIndex(corpus);

    const sleepCalls: number[] = [];
    const callOrder: string[] = [];

    const spy = vi
      .spyOn(pipelineModule, "runDhikrFinder")
      .mockImplementation(async (req, deps) => {
        callOrder.push(req.query);
        const searchResult = await deps?.searchHybrid?.({
          query: req.query,
          embedding: null,
          limit: 5,
        });
        const rows = searchResult?.ok ? searchResult.data : [];
        const isFirst = callOrder.length === 1;
        return {
          ok: true,
          response: {
            status: "ok",
            mode: isFirst ? "keyword_fallback" : "grounded",
            fallback: isFirst,
            fallbackReason: isFirst ? "rate_limited" : null,
            replyLanguage: req.language,
            notices: isFirst
              ? [{ code: "keyword_fallback", text: "fallback" }]
              : [],
            suggestions: rows.slice(0, 1).map((dhikr, i) => ({
              rank: i + 1,
              reason: isFirst ? null : "ذكر مناسب.",
              dhikr: {
                id: dhikr.id,
                dhikr: dhikr.dhikr,
                translation: dhikr.translation,
                transliteration: dhikr.transliteration,
                bless: dhikr.bless,
                bless_en: dhikr.bless_en,
                repeat: dhikr.repeat,
                audio: dhikr.audio,
                narrator_ar: dhikr.narrator_ar,
                narrator_en: dhikr.narrator_en,
                source_book_ar: dhikr.source_book_ar,
                source_book_en: dhikr.source_book_en,
                hadith_number: dhikr.hadith_number,
                grade_ar: dhikr.grade_ar,
                grade_en: dhikr.grade_en,
                source_url: dhikr.source_url,
                hisn_number: dhikr.hisn_number,
                categories_ar: dhikr.categories_ar,
                categories_en: dhikr.categories_en,
              },
            })),
          },
          logEvent: {
            event: "dhikr_finder_request",
            httpStatus: 200,
            totalMs: 12,
          },
        };
      });

    try {
      const scorecard = await runLiveEvalSuite({
        cases,
        categoryTitlesBySlug: index.categoryTitlesBySlug,
        apiKey: FAKE_KEY,
        searchHybrid: async () => ({ ok: true, data: index.rows.slice(0, 2) }),
        delayMs: 1500,
        cooldownMs: MAX_COOLDOWN_MS + 10_000,
        sleep: async (ms) => {
          sleepCalls.push(ms);
        },
      });

      expect(callOrder).toHaveLength(3);
      expect(sleepCalls).toEqual([MAX_COOLDOWN_MS, 1500]);
      expect(scorecard.runScope).toBe("full");
      expect(scorecard.counts.fallbackByReason.rate_limited).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("parses and validates CLI flags cleanly", () => {
    expect(parseEvalArgs([])).toEqual({
      live: false,
      category: null,
      delayMs: DEFAULT_DELAY_MS,
      cooldownMs: DEFAULT_COOLDOWN_MS,
      maxCases: DEFAULT_MAX_CASES,
      outPath: null,
    });

    expect(
      parseEvalArgs([
        "--",
        "--live",
        "--category",
        "egyptian",
        "--delay-ms",
        "500",
        "--cooldown-ms",
        "8000",
        "--max-cases",
        "12",
        "--out",
        "tmp/report.json",
      ]),
    ).toEqual({
      live: true,
      category: "egyptian",
      delayMs: 500,
      cooldownMs: 8000,
      maxCases: 12,
      outPath: resolve("tmp/report.json"),
    });

    expect(() => parseEvalArgs(["--bogus"])).toThrow(/Unknown flag/);
    expect(() => parseEvalArgs(["--category", "invalid"])).toThrow(
      /Invalid --category/,
    );
    expect(() => parseEvalArgs(["--delay-ms", "-1"])).toThrow(/Invalid integer/);
    expect(() => parseEvalArgs(["--cooldown-ms", "99999"])).toThrow(/between/);
    expect(() => parseEvalArgs(["--max-cases", "51"])).toThrow(/between/);
  });

  it("fails fast in --live mode when credentials are missing", () => {
    const cleanEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: process.env.NODE_ENV,
    };

    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/eval-dhikr-finder.ts", "--live"],
      {
        cwd: process.cwd(),
        env: cleanEnv,
        encoding: "utf8",
      },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Environment check failed");
    expect(result.stdout).not.toContain("Mode: offline");
  });

  it("redacts secrets in serialized scorecard output", () => {
    const raw = `error key=${FAKE_KEY} Bearer secret-tok ${FAKE_KEY}`;
    const scrubbed = redactSecrets(raw, [FAKE_KEY, "secret-tok"]);
    expect(scrubbed).not.toContain(FAKE_KEY);
    expect(scrubbed).not.toContain("secret-tok");
    expect(scrubbed).toContain("[REDACTED]");
  });
});
