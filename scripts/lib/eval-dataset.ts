import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import type {
  ISearchAdhkarResult,
  TLanguage,
  TNoticeCode,
  TOutOfScopeCategory,
  TReplyLanguage,
} from "../../src/definitions";
import {
  finderLanguageSchema,
  finderRequestSchema,
  noticeCodeSchema,
  outOfScopeCategorySchema,
  replyLanguageSchema,
} from "../../src/schemas/dhikr-finder";
import {
  DAILY_ROUTINE_CATEGORY_NAMES,
  loadCorpusFromDisk,
  type ICorpusBundle,
} from "./corpus";

// ───── TYPES ──────────────────────────────

export type TEvalCategory =
  | "msa"
  | "english"
  | "egyptian"
  | "franco"
  | "out_of_scope";

export type TEvalScenarioKind =
  | "pure_register"
  | "refusal"
  | "mixed_intent"
  | "distress_in_scope";

export interface IEvalCase {
  id: string;
  category: TEvalCategory;
  scenarioKind: TEvalScenarioKind;
  uiLanguage: TLanguage;
  query: string;
  expectedScope: "in_scope" | "out_of_scope";
  expectedRegister: TReplyLanguage | null;
  expectedNotices: TNoticeCode[];
  expectedOutOfScopeCategory: TOutOfScopeCategory | null;
  acceptableCategorySlugs: string[];
  acceptableDhikrIds: string[];
  acceptableHisnNumbers: number[];
  notes?: string;
}

export interface IOfflineCandidateIndex {
  rows: readonly ISearchAdhkarResult[];
  byId: ReadonlyMap<string, ISearchAdhkarResult>;
  byCategorySlug: ReadonlyMap<string, readonly ISearchAdhkarResult[]>;
  byHisnNumber: ReadonlyMap<number, readonly ISearchAdhkarResult[]>;
  categoryTitlesBySlug: ReadonlyMap<
    string,
    { title_ar: string; title_en: string }
  >;
}

// ───── ZOD SCHEMAS ──────────────────────────────

const EVAL_ID_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const evalCategorySchema = z.enum([
  "msa",
  "english",
  "egyptian",
  "franco",
  "out_of_scope",
]) satisfies z.ZodType<TEvalCategory>;

export const evalScenarioKindSchema = z.enum([
  "pure_register",
  "refusal",
  "mixed_intent",
  "distress_in_scope",
]) satisfies z.ZodType<TEvalScenarioKind>;

export const evalCaseSchema = z
  .object({
    id: z.string().regex(EVAL_ID_REGEX, "Case ID must be kebab-case"),
    category: evalCategorySchema,
    scenarioKind: evalScenarioKindSchema,
    uiLanguage: finderLanguageSchema,
    query: z.string().min(1),
    expectedScope: z.enum(["in_scope", "out_of_scope"]),
    expectedRegister: replyLanguageSchema.nullable(),
    expectedNotices: z.array(noticeCodeSchema),
    expectedOutOfScopeCategory: outOfScopeCategorySchema.nullable(),
    acceptableCategorySlugs: z.array(z.string().min(1)),
    acceptableDhikrIds: z.array(z.uuid()),
    acceptableHisnNumbers: z.array(z.number().int().positive()),
    notes: z.string().optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const queryCheck = finderRequestSchema.safeParse({
      query: c.query,
      language: c.uiLanguage,
    });
    if (!queryCheck.success) {
      ctx.addIssue({
        code: "custom",
        path: ["query"],
        message:
          queryCheck.error.issues[0]?.message ?? "Query failed request schema",
      });
    }

    if (c.expectedScope === "in_scope") {
      if (c.expectedRegister === null) {
        ctx.addIssue({
          code: "custom",
          path: ["expectedRegister"],
          message: "in_scope case requires expectedRegister",
        });
      }
      if (c.expectedOutOfScopeCategory !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["expectedOutOfScopeCategory"],
          message: "in_scope case must have null expectedOutOfScopeCategory",
        });
      }
      const targetCount =
        c.acceptableCategorySlugs.length +
        c.acceptableDhikrIds.length +
        c.acceptableHisnNumbers.length;
      if (targetCount === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["acceptableCategorySlugs"],
          message:
            "in_scope case requires at least one acceptable category, dhikr ID, or Hisn number",
        });
      }
    } else {
      if (c.expectedRegister !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["expectedRegister"],
          message: "out_of_scope case must have null expectedRegister",
        });
      }
      if (c.expectedOutOfScopeCategory === null) {
        ctx.addIssue({
          code: "custom",
          path: ["expectedOutOfScopeCategory"],
          message: "out_of_scope case requires expectedOutOfScopeCategory",
        });
      }
      if (!c.expectedNotices.includes("out_of_scope")) {
        ctx.addIssue({
          code: "custom",
          path: ["expectedNotices"],
          message: 'out_of_scope case must expect "out_of_scope" notice',
        });
      }
    }
  }) satisfies z.ZodType<IEvalCase>;

export const evalDatasetSchema = z
  .array(evalCaseSchema)
  .min(1, "Eval dataset must contain at least one case")
  .superRefine((cases, ctx) => {
    const seenIds = new Set<string>();
    cases.forEach((c, index) => {
      if (seenIds.has(c.id)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "id"],
          message: `Duplicate eval case ID "${c.id}"`,
        });
        return;
      }
      seenIds.add(c.id);
    });
  }) satisfies z.ZodType<IEvalCase[]>;

// ───── CORPUS CROSS-CHECK ──────────────────────────────

export function crossCheckDatasetAgainstCorpus(
  cases: readonly IEvalCase[],
  corpus: ICorpusBundle,
): string[] {
  const issues: string[] = [];
  const validSlugs = new Set(corpus.categories.map((cat) => cat.name));
  const validIds = new Set(corpus.v1Enrichments.map((row) => row.id));
  const validHisn = new Set<number>();

  for (const row of corpus.v1Enrichments) {
    if (row.hisn_number !== null) validHisn.add(row.hisn_number);
    if (row.hisn_ref_number !== null) validHisn.add(row.hisn_ref_number);
  }
  for (const row of corpus.situationalAdhkar) {
    validHisn.add(row.hisn_number);
  }

  for (const c of cases) {
    for (const slug of c.acceptableCategorySlugs) {
      if (!validSlugs.has(slug)) {
        issues.push(`${c.id}: unknown category slug "${slug}"`);
      }
    }
    for (const id of c.acceptableDhikrIds) {
      if (!validIds.has(id)) {
        issues.push(`${c.id}: unknown dhikr UUID "${id}"`);
      }
    }
    for (const hisn of c.acceptableHisnNumbers) {
      if (!validHisn.has(hisn)) {
        issues.push(`${c.id}: unknown Hisn number ${hisn}`);
      }
    }
  }

  return issues;
}

// ───── LOADING ──────────────────────────────

export const DEFAULT_GOLDEN_DATASET_PATH = resolve(
  process.cwd(),
  "data",
  "evals",
  "dhikr-finder-golden.json",
);

export async function loadAndValidateEvalDataset(
  datasetPath: string = DEFAULT_GOLDEN_DATASET_PATH,
  corpus?: ICorpusBundle,
): Promise<IEvalCase[]> {
  let rawText: string;
  try {
    rawText = await readFile(datasetPath, "utf8");
  } catch (error) {
    throw new Error(
      `Could not read eval dataset at ${datasetPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (error) {
    throw new Error(
      `Could not parse eval dataset at ${datasetPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const parsed = evalDatasetSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Eval dataset validation failed:\n${details}`);
  }

  const bundle = corpus ?? (await loadCorpusFromDisk());
  const crossIssues = crossCheckDatasetAgainstCorpus(parsed.data, bundle);
  if (crossIssues.length > 0) {
    throw new Error(
      `Eval dataset corpus cross-check failed:\n${crossIssues.join("\n")}`,
    );
  }

  return parsed.data;
}

// ───── OFFLINE CANDIDATE INDEX ──────────────────────────────

const DAILY_ROUTINE_SET: ReadonlySet<string> = new Set(
  DAILY_ROUTINE_CATEGORY_NAMES,
);

function syntheticSituationalId(hisnNumber: number): string {
  return `00000000-0000-4000-8000-${String(hisnNumber).padStart(12, "0")}`;
}

/** Synthesizes deterministic ISearchAdhkarResult rows from checked-in Corpus JSONs. */
export function buildOfflineCandidateIndex(
  corpus: ICorpusBundle,
): IOfflineCandidateIndex {
  const categoryTitlesBySlug = new Map<
    string,
    { title_ar: string; title_en: string }
  >();
  for (const cat of corpus.categories) {
    categoryTitlesBySlug.set(cat.name, {
      title_ar: cat.title_ar,
      title_en: cat.title_en,
    });
  }

  const rows: ISearchAdhkarResult[] = [];
  const byId = new Map<string, ISearchAdhkarResult>();
  const byCategorySlug = new Map<string, ISearchAdhkarResult[]>();
  const byHisnNumber = new Map<number, ISearchAdhkarResult[]>();

  const pushCategory = (slug: string, row: ISearchAdhkarResult): void => {
    const existing = byCategorySlug.get(slug);
    if (existing) {
      existing.push(row);
    } else {
      byCategorySlug.set(slug, [row]);
    }
  };

  const pushHisn = (hisn: number | null, row: ISearchAdhkarResult): void => {
    if (hisn === null) return;
    const existing = byHisnNumber.get(hisn);
    if (existing) {
      existing.push(row);
    } else {
      byHisnNumber.set(hisn, [row]);
    }
  };

  const titlesForSlugs = (
    slugs: readonly string[],
  ): { ar: string[]; en: string[] } => {
    const ar: string[] = [];
    const en: string[] = [];
    for (const slug of slugs) {
      const titles = categoryTitlesBySlug.get(slug);
      if (titles) {
        ar.push(titles.title_ar);
        en.push(titles.title_en);
      }
    }
    return { ar, en };
  };

  for (const row of corpus.v1Enrichments) {
    const slugs = new Set<string>();
    for (const tag of row.situation_tags) {
      if (DAILY_ROUTINE_SET.has(tag)) slugs.add(tag);
    }
    for (const m of row.situational_memberships) {
      slugs.add(m.category);
    }
    const slugList = [...slugs];
    const titles = titlesForSlugs(slugList);
    const hisnNumber = row.hisn_number ?? row.hisn_ref_number;

    const candidate: ISearchAdhkarResult = {
      id: row.id,
      dhikr: `offline-dhikr-${row.id}`,
      translation: `offline-translation-${row.id}`,
      transliteration: null,
      bless: null,
      bless_en: row.bless_en,
      repeat: 1,
      audio: null,
      narrator_ar: row.narrator_ar,
      narrator_en: row.narrator_en,
      source_book_ar: row.source_book_ar,
      source_book_en: row.source_book_en,
      hadith_number: row.hadith_number,
      grade_ar: row.grade_ar,
      grade_en: row.grade_en,
      source_url: row.source_url,
      hisn_number: hisnNumber,
      categories_ar: titles.ar,
      categories_en: titles.en,
      rrf_score: 0.5,
      semantic_similarity: 0.85,
    };

    rows.push(candidate);
    byId.set(candidate.id, candidate);
    for (const slug of slugList) pushCategory(slug, candidate);
    pushHisn(hisnNumber, candidate);
  }

  for (const row of corpus.situationalAdhkar) {
    const slugList = [...new Set(row.memberships.map((m) => m.category))];
    const titles = titlesForSlugs(slugList);
    const id = syntheticSituationalId(row.hisn_number);

    const candidate: ISearchAdhkarResult = {
      id,
      dhikr: row.dhikr,
      translation: row.translation,
      transliteration: row.transliteration,
      bless: row.bless,
      bless_en: row.bless_en,
      repeat: row.repeat,
      audio: row.audio,
      narrator_ar: row.narrator_ar,
      narrator_en: row.narrator_en,
      source_book_ar: row.source_book_ar,
      source_book_en: row.source_book_en,
      hadith_number: row.hadith_number,
      grade_ar: row.grade_ar,
      grade_en: row.grade_en,
      source_url: row.source_url,
      hisn_number: row.hisn_number,
      categories_ar: titles.ar,
      categories_en: titles.en,
      rrf_score: 0.5,
      semantic_similarity: 0.85,
    };

    rows.push(candidate);
    byId.set(candidate.id, candidate);
    for (const slug of slugList) pushCategory(slug, candidate);
    pushHisn(row.hisn_number, candidate);
  }

  return {
    rows,
    byId,
    byCategorySlug,
    byHisnNumber,
    categoryTitlesBySlug,
  };
}
