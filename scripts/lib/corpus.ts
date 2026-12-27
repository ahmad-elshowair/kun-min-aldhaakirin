import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import {
  CORE_SITUATIONAL_CATEGORY_NAMES,
  DAILY_ROUTINE_CATEGORY_NAMES,
} from "./corpus-normalization";
import {
  categorySchema,
  situationalDhikrSchema,
  v1EnrichmentSchema,
  type ICategory,
  type ICorpusBundle,
  type ICorpusIssue,
  type IMembership,
  type ISituationalDhikr,
  type IV1Enrichment,
  type TCorpusFile,
  type TCorpusValidationResult,
} from "./corpus-schemas";

export {
  CORE_SITUATIONAL_CATEGORY_NAMES,
  DAILY_ROUTINE_CATEGORY_NAMES,
  SUNNAH_SLUG_TO_BOOK,
  V1_QUALIFIED_GRADE_ALLOWLIST,
  buildSearchText,
  compareCategoryNames,
  normalizeArabic,
  normalizeGradePair,
  type ISearchTextCategory,
  type ISearchTextInput,
  type TGradeMode,
  type TNormalizedGrade,
} from "./corpus-normalization";

export {
  categorySchema,
  citationOf,
  corpusBundleSchema,
  reviewSchema,
  situationalDhikrSchema,
  v1EnrichmentSchema,
  type ICategory,
  type ICitation,
  type ICorpusBundle,
  type ICorpusIssue,
  type IMembership,
  type IReview,
  type ISituationalDhikr,
  type IV1Enrichment,
  type TCorpusFile,
  type TCorpusValidationResult,
  type TNullableCitation,
} from "./corpus-schemas";

// ───── CORPUS VALIDATION ──────────────────────────────

export const V1_ROW_COUNT = 57;

export const MIN_NEW_ADHKAR = 24;

export const MIN_UNIQUE_ADHKAR = V1_ROW_COUNT + MIN_NEW_ADHKAR;

/** Per-Category floors matching actual Hisn al-Muslim coverage with accepted Grades. */
export const SITUATIONAL_CATEGORY_MINIMUMS: Readonly<
  Record<
    (typeof CORE_SITUATIONAL_CATEGORY_NAMES)[number],
    { newAdhkar: number; linked: number }
  >
> = {
  anxiety: { newAdhkar: 3, linked: 4 },
  travel: { newAdhkar: 3, linked: 4 },
  anger: { newAdhkar: 0, linked: 1 },
  illness: { newAdhkar: 3, linked: 3 },
  rain: { newAdhkar: 3, linked: 4 },
  mosque: { newAdhkar: 3, linked: 3 },
  waking_up: { newAdhkar: 2, linked: 2 },
  protection: { newAdhkar: 1, linked: 6 },
};

// Check container shape loosely first so one malformed file does not mask errors in others.
const bundleShapeSchema = z.object({
  categories: z.array(z.unknown()),
  v1Enrichments: z.array(z.unknown()),
  situationalAdhkar: z.array(z.unknown()),
});

const FILE_BY_KEY = {
  categories: "categories.json",
  v1Enrichments: "v1-enrichments.json",
  situationalAdhkar: "situational-adhkar.json",
} as const satisfies Record<
  keyof z.infer<typeof bundleShapeSchema>,
  TCorpusFile
>;

const describeZodIssue = (issue: z.core.$ZodIssue): string =>
  issue.code === "invalid_type" && /received undefined/.test(issue.message)
    ? "Required"
    : issue.message;

interface IParsedFile<T> {
  rows: T[];
  issues: ICorpusIssue[];
}

function parseRows<T>(
  file: TCorpusFile,
  rawRows: readonly unknown[],
  schema: z.ZodType<T>,
): IParsedFile<T> {
  const rows: T[] = [];
  const issues: ICorpusIssue[] = [];

  rawRows.forEach((rawRow, index) => {
    const parsed = schema.safeParse(rawRow);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        // Split unrecognized_keys so every unknown field is reported individually.
        if (issue.code === "unrecognized_keys") {
          issues.push(
            ...issue.keys.map((key) => ({
              file,
              index,
              path: key,
              message: `Unknown field "${key}"`,
            })),
          );
          continue;
        }
        issues.push({
          file,
          index,
          path: issue.path.map(String).join("."),
          message: describeZodIssue(issue),
        });
      }
      return;
    }
    rows.push(parsed.data);
  });

  return { rows, issues };
}

function shapeIssues(error: z.ZodError): ICorpusIssue[] {
  const perKey = error.issues.filter((issue) => issue.path.length === 1);
  if (perKey.length === 0) {
    const message = describeZodIssue(
      error.issues[0] ?? {
        code: "custom",
        path: [],
        message: "Corpus must be an object holding three arrays",
      },
    );
    return Object.values(FILE_BY_KEY).map((file) => ({
      file,
      index: null,
      path: "",
      message,
    }));
  }
  return perKey.map((issue) => ({
    file: FILE_BY_KEY[issue.path[0] as keyof typeof FILE_BY_KEY],
    index: null,
    path: "",
    message: describeZodIssue(issue),
  }));
}

function categoryIssues(categories: readonly ICategory[]): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  const categoriesByName = new Map<
    string,
    { category: ICategory; index: number }
  >();

  categories.forEach((category, index) => {
    if (categoriesByName.has(category.name)) {
      issues.push({
        file: "categories.json",
        index,
        path: "name",
        message: `Category "${category.name}" is declared more than once`,
      });
      return;
    }
    categoriesByName.set(category.name, { category, index });
  });

  const canonicalNames: string[] = [
    ...DAILY_ROUTINE_CATEGORY_NAMES,
    ...CORE_SITUATIONAL_CATEGORY_NAMES,
  ];
  for (const [name, entry] of categoriesByName) {
    if (canonicalNames.includes(name)) continue;
    issues.push({
      file: "categories.json",
      index: entry.index,
      path: "name",
      message: `Category "${name}" is not part of the canonical twelve`,
    });
  }

  const checkFlag = (name: string, expected: boolean, kind: string): void => {
    const declared = categoriesByName.get(name);
    if (!declared) {
      issues.push({
        file: "categories.json",
        index: null,
        path: "name",
        message: `${kind} Category "${name}" is missing`,
      });
    } else if (declared.category.is_daily_routine !== expected) {
      issues.push({
        file: "categories.json",
        index: declared.index,
        path: "is_daily_routine",
        message: `Category "${name}" is a ${kind} Category, so is_daily_routine must be ${expected}`,
      });
    }
  };
  for (const name of DAILY_ROUTINE_CATEGORY_NAMES) {
    checkFlag(name, true, "Daily-routine");
  }
  for (const name of CORE_SITUATIONAL_CATEGORY_NAMES) {
    checkFlag(name, false, "Situational");
  }

  return issues;
}

function v1IdentityIssues(
  v1Enrichments: readonly IV1Enrichment[],
): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  if (v1Enrichments.length !== V1_ROW_COUNT) {
    issues.push({
      file: "v1-enrichments.json",
      index: null,
      path: "",
      message: `Expected exactly ${V1_ROW_COUNT} enrichment records, one per live v1 row (found ${v1Enrichments.length})`,
    });
  }

  const seenIds = new Set<string>();
  v1Enrichments.forEach((row, index) => {
    if (seenIds.has(row.id)) {
      issues.push({
        file: "v1-enrichments.json",
        index,
        path: "id",
        message: "This live row is enriched more than once",
      });
      return;
    }
    seenIds.add(row.id);
  });

  return issues;
}

function hisnNumberIssues(
  v1Enrichments: readonly IV1Enrichment[],
  situationalAdhkar: readonly ISituationalDhikr[],
): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  const seenHisnNumbers = new Set<number>();

  const check = (
    file: TCorpusFile,
    index: number,
    hisnNumber: number | null,
  ): void => {
    if (hisnNumber === null) return;
    if (seenHisnNumbers.has(hisnNumber)) {
      issues.push({
        file,
        index,
        path: "hisn_number",
        message: `Hisn number ${hisnNumber} is already used by another row`,
      });
      return;
    }
    seenHisnNumbers.add(hisnNumber);
  };

  v1Enrichments.forEach((row, index) =>
    check("v1-enrichments.json", index, row.hisn_number),
  );
  situationalAdhkar.forEach((row, index) =>
    check("situational-adhkar.json", index, row.hisn_number),
  );

  return issues;
}

function membershipAndFloorIssues(bundle: ICorpusBundle): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  const situationalCategoryNames = new Set(
    bundle.categories
      .filter((category) => !category.is_daily_routine)
      .map((category) => category.name),
  );

  interface ICategoryUsage {
    dhikr: Set<string>;
    orders: Set<number>;
    newAdhkar: number;
    linkedV1: number;
  }
  const usageByCategory = new Map<string, ICategoryUsage>();
  const usageOf = (category: string): ICategoryUsage => {
    const existing = usageByCategory.get(category);
    if (existing) return existing;
    const created: ICategoryUsage = {
      dhikr: new Set(),
      orders: new Set(),
      newAdhkar: 0,
      linkedV1: 0,
    };
    usageByCategory.set(category, created);
    return created;
  };

  const visitMemberships = (
    file: TCorpusFile,
    index: number,
    field: "situational_memberships" | "memberships",
    dhikrKey: string,
    memberships: readonly IMembership[],
    isNew: boolean,
  ): void => {
    memberships.forEach((membership, position) => {
      if (!situationalCategoryNames.has(membership.category)) {
        issues.push({
          file,
          index,
          path: `${field}.${position}.category`,
          message: `Category "${membership.category}" is not a declared Situational Category`,
        });
        return;
      }
      const usage = usageOf(membership.category);
      const isDuplicateDhikr = usage.dhikr.has(dhikrKey);
      if (isDuplicateDhikr) {
        issues.push({
          file,
          index,
          path: `${field}.${position}.category`,
          message: `This Dhikr is already listed in Category "${membership.category}"`,
        });
      }
      usage.dhikr.add(dhikrKey);
      if (usage.orders.has(membership.order)) {
        issues.push({
          file,
          index,
          path: `${field}.${position}.order`,
          message: `Position ${membership.order} in Category "${membership.category}" is already taken`,
        });
      }
      usage.orders.add(membership.order);
      if (!isDuplicateDhikr) {
        if (isNew) usage.newAdhkar += 1;
        else usage.linkedV1 += 1;
      }
    });
  };

  bundle.v1Enrichments.forEach((row, index) =>
    visitMemberships(
      "v1-enrichments.json",
      index,
      "situational_memberships",
      row.id,
      row.situational_memberships,
      false,
    ),
  );
  bundle.situationalAdhkar.forEach((row, index) =>
    visitMemberships(
      "situational-adhkar.json",
      index,
      "memberships",
      `new:${index}`,
      row.memberships,
      true,
    ),
  );

  for (const name of CORE_SITUATIONAL_CATEGORY_NAMES) {
    const minimum = SITUATIONAL_CATEGORY_MINIMUMS[name];
    const usage = usageOf(name);
    if (usage.newAdhkar < minimum.newAdhkar) {
      issues.push({
        file: "situational-adhkar.json",
        index: null,
        path: "",
        message: `Category "${name}" requires at least ${minimum.newAdhkar} newly added Adhkar (found ${usage.newAdhkar})`,
      });
    }
    const linked = usage.newAdhkar + usage.linkedV1;
    if (linked < minimum.linked) {
      issues.push({
        file: "situational-adhkar.json",
        index: null,
        path: "",
        message: `Category "${name}" requires at least ${minimum.linked} Adhkar in total, new plus linked v1 rows (found ${linked})`,
      });
    }
  }

  if (bundle.situationalAdhkar.length < MIN_NEW_ADHKAR) {
    issues.push({
      file: "situational-adhkar.json",
      index: null,
      path: "",
      message: `Expected at least ${MIN_NEW_ADHKAR} newly added Adhkar (found ${bundle.situationalAdhkar.length})`,
    });
  }

  const uniqueAdhkar =
    bundle.v1Enrichments.length + bundle.situationalAdhkar.length;
  if (uniqueAdhkar < MIN_UNIQUE_ADHKAR) {
    issues.push({
      file: "situational-adhkar.json",
      index: null,
      path: "",
      message: `Expected at least ${MIN_UNIQUE_ADHKAR} unique Adhkar across both files (found ${uniqueAdhkar})`,
    });
  }

  return issues;
}

function crossFileIssues(bundle: ICorpusBundle): ICorpusIssue[] {
  return [
    ...categoryIssues(bundle.categories),
    ...v1IdentityIssues(bundle.v1Enrichments),
    ...hisnNumberIssues(bundle.v1Enrichments, bundle.situationalAdhkar),
    ...membershipAndFloorIssues(bundle),
  ];
}

/** Validates shape, row schemas, and cross-file rules; skips cross-file checks when row rules fail. */
export function validateCorpusBundle(raw: unknown): TCorpusValidationResult {
  const shape = bundleShapeSchema.safeParse(raw);
  if (!shape.success) {
    return { ok: false, issues: shapeIssues(shape.error) };
  }

  const categories = parseRows(
    "categories.json",
    shape.data.categories,
    categorySchema,
  );
  const v1Enrichments = parseRows(
    "v1-enrichments.json",
    shape.data.v1Enrichments,
    v1EnrichmentSchema,
  );
  const situationalAdhkar = parseRows(
    "situational-adhkar.json",
    shape.data.situationalAdhkar,
    situationalDhikrSchema,
  );

  const rowIssues = [
    ...categories.issues,
    ...v1Enrichments.issues,
    ...situationalAdhkar.issues,
  ];
  if (rowIssues.length > 0) {
    return { ok: false, issues: rowIssues };
  }

  const bundle: ICorpusBundle = {
    categories: categories.rows,
    v1Enrichments: v1Enrichments.rows,
    situationalAdhkar: situationalAdhkar.rows,
  };
  const issues = crossFileIssues(bundle);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, bundle };
}

export function formatCorpusIssue(issue: ICorpusIssue): string {
  const row = issue.index === null ? "-" : String(issue.index);
  const field = issue.path === "" ? "" : `.${issue.path}`;
  return `${issue.file}[${row}]${field}: ${issue.message}`;
}

// ───── LOADING FROM DISK ──────────────────────────────

const CORPUS_FILES = [
  "categories.json",
  "v1-enrichments.json",
  "situational-adhkar.json",
] as const;

async function readJsonFile(filePath: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    throw new Error(
      `Could not read ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Could not parse ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Loads and validates all three Corpus JSON files; throws listing every issue on failure. */
export async function loadCorpusFromDisk(
  corpusDir: string = resolve(process.cwd(), "data", "hisn-corpus"),
): Promise<ICorpusBundle> {
  const [categories, v1Enrichments, situationalAdhkar] = await Promise.all(
    CORPUS_FILES.map((file) => readJsonFile(join(corpusDir, file))),
  );

  const result = validateCorpusBundle({
    categories,
    v1Enrichments,
    situationalAdhkar,
  });
  if (result.ok) return result.bundle;

  throw new Error(
    `Corpus validation failed with ${result.issues.length} issue${result.issues.length === 1 ? "" : "s"}:\n` +
      result.issues.map(formatCorpusIssue).join("\n"),
  );
}
