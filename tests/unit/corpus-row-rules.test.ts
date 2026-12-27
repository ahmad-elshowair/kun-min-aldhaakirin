// @vitest-environment node
import { describe, expect, it } from "vitest";
import { citationOf, validateCorpusBundle } from "../../scripts/lib/corpus";
import {
  CITATION_FIELDS,
  buildValidBundle,
  expectIssue,
  expectValid,
  issuePaths,
  uncitedV1Row,
} from "./helpers/corpus-fixtures";

// ───── CORPUS VALIDATION: ROW RULES ──────────────────────────────

describe("validateCorpusBundle: row rules", () => {
  it("accepts a bundle in which every row satisfies every rule", () => {
    const result = validateCorpusBundle(buildValidBundle());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.v1Enrichments).toHaveLength(57);
      expect(result.bundle.situationalAdhkar[0]?.memberships).toEqual([
        { category: "anxiety", order: 1 },
      ]);
    }
  });

  it("collects every issue instead of stopping at the first", () => {
    const bundle = buildValidBundle();
    delete bundle.situationalAdhkar[0]?.narrator_ar;
    bundle.situationalAdhkar[1] = { ...bundle.situationalAdhkar[1], audio: "https://x.test/a.mp3" };
    bundle.v1Enrichments[2] = { ...bundle.v1Enrichments[2], review: { checked_by: "x", checked_on: "yesterday" } };

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "situational-adhkar.json[0].narrator_ar");
    expectIssue(result, "situational-adhkar.json[1].audio");
    expectIssue(result, "v1-enrichments.json[2].review.checked_on");
  });

  it.each([
    "narrator_ar",
    "narrator_en",
    "source_book_ar",
    "source_book_en",
    "hadith_number",
    "grade_ar",
    "grade_en",
    "source_url",
  ])("reports a new Adhkar whose %s is missing", (field) => {
    const bundle = buildValidBundle();
    delete bundle.situationalAdhkar[0]?.[field];

    expectIssue(validateCorpusBundle(bundle), `situational-adhkar.json[0].${field}`);
  });

  it("accepts a preserved v1 row with an empty Citation and returns it with every Citation field null", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = uncitedV1Row(1);

    const result = validateCorpusBundle(bundle);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const [row, cited] = result.bundle.v1Enrichments;
      if (!row || !cited) throw new Error("fixture rows are missing");
      expect(Object.fromEntries(CITATION_FIELDS.map((field) => [field, row[field]]))).toEqual(
        Object.fromEntries(CITATION_FIELDS.map((field) => [field, null])),
      );
      expect(citationOf(row)).toBeNull();
      expect(citationOf(cited)?.grade_en).toBe("Sahih");
    }
  });

  it.each(CITATION_FIELDS)("reports a preserved v1 row whose %s alone is empty", (field) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], [field]: null };

    expectIssue(validateCorpusBundle(bundle), `v1-enrichments.json[0].${field}`);
  });

  it("names the filled and the empty fields of a half-filled Citation", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...uncitedV1Row(1), narrator_ar: "أبو هريرة" };

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "v1-enrichments.json[0].narrator_en");
    expect(result.ok ? [] : result.issues.map((issue) => issue.message)).toContainEqual(
      expect.stringMatching(
        /incomplete: "narrator_ar" is filled while "narrator_en", "source_book_ar", "source_book_en", "hadith_number", "grade_ar", "grade_en" and "source_url" are empty/,
      ),
    );
  });

  it("accepts an English Virtue on a preserved v1 row with an empty Citation", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = {
      ...uncitedV1Row(1),
      bless_en: "It will suffice him against everything.",
    };

    expect(validateCorpusBundle(bundle).ok).toBe(true);
  });

  it("reports a missing review block on each file", () => {
    const bundle = buildValidBundle();
    delete bundle.v1Enrichments[0]?.review;
    delete bundle.situationalAdhkar[0]?.review;

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "v1-enrichments.json[0].review");
    expectIssue(result, "situational-adhkar.json[0].review");
  });

  it.each([
    { review: { checked_by: "   ", checked_on: "2026-12-20" }, path: "checked_by" },
    { review: { checked_by: "fixture", checked_on: "20-12-2026" }, path: "checked_on" },
    { review: { checked_by: "fixture", checked_on: "2026-02-30" }, path: "checked_on" },
  ])("reports the malformed review block %j", ({ review, path }) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], review };

    expectIssue(validateCorpusBundle(bundle), `situational-adhkar.json[0].review.${path}`);
  });

  it.each(["dhikr", "translation"])("reports a whitespace-only %s", (field) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], [field]: " \t " };

    expectIssue(validateCorpusBundle(bundle), `situational-adhkar.json[0].${field}`);
  });

  it.each([
    "http://sunnah.com/bukhari:6301",
    "javascript:alert(1)",
    "data:text/html,hello",
    "https://user:pass@example.com/hadith",
    "https://:@example.com/hadith",
    "/bukhari:6301",
    "not a url",
    "https://",
  ])("rejects the unsafe or malformed Source link %s", (source_url) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], source_url };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].source_url");
  });

  it("normalizes a Grade with diacritics, case, and padding on both files", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = {
      ...bundle.situationalAdhkar[0],
      grade_ar: " صَحِيحٌ ",
      grade_en: "SAHIH",
    };
    const result = validateCorpusBundle(bundle);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.situationalAdhkar[0]).toMatchObject({ grade_ar: "صحيح", grade_en: "Sahih" });
    }
  });

  it("rejects a Grade pair whose two sides disagree in authenticity class", () => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], grade_ar: "صحيح", grade_en: "Hasan" };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].grade_ar");
  });

  it.each([
    { grade_ar: "حسن صحيح", grade_en: "Hasan Sahih" },
    { grade_ar: "حسن غريب صحيح", grade_en: "Hasan Gharib Sahih" },
  ])("rejects the qualified Grade $grade_ar / $grade_en on a new Adhkar but accepts it on a preserved v1 row", (qualified) => {
    const newBundle = buildValidBundle();
    newBundle.situationalAdhkar[0] = { ...newBundle.situationalAdhkar[0], ...qualified };
    expectIssue(validateCorpusBundle(newBundle), "situational-adhkar.json[0].grade_ar");

    const v1Bundle = buildValidBundle();
    v1Bundle.v1Enrichments[0] = { ...v1Bundle.v1Enrichments[0], ...qualified };
    const result = validateCorpusBundle(v1Bundle);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.v1Enrichments[0]?.grade_en).toBe(qualified.grade_en);
    }
  });

  it.each([
    { grade_ar: "صحيح على شرط البخاري", grade_en: "Sahih according to Bukhari" },
    { grade_ar: "ضعيف", grade_en: "Da'if" },
    { grade_ar: "صحيح", grade_en: "Hasan Sahih" },
    { grade_ar: "حسن صحيح غريب", grade_en: "Hasan Sahih Gharib" },
  ])("rejects the unlisted or weak Grade %j even on a preserved v1 row", (grades) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], ...grades };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].grade_ar");
  });

  it("rejects Muttafaq Alayh unless the Source book is Sahih al-Bukhari or Sahih Muslim", () => {
    const agreedUpon = { grade_ar: "متفق عليه", grade_en: "Muttafaq Alayh" };
    const notAgreed = buildValidBundle();
    notAgreed.v1Enrichments[0] = {
      ...notAgreed.v1Enrichments[0],
      ...agreedUpon,
      source_book_ar: "سنن أبي داود",
      source_book_en: "Sunan Abi Dawud",
      source_url: "https://sunnah.com/abudawud:6001",
    };
    expectIssue(validateCorpusBundle(notAgreed), "v1-enrichments.json[0].grade_en");

    const agreed = buildValidBundle();
    agreed.v1Enrichments[0] = { ...agreed.v1Enrichments[0], ...agreedUpon };
    expectValid(validateCorpusBundle(agreed));

    const mismatchedAr = buildValidBundle();
    mismatchedAr.v1Enrichments[0] = {
      ...mismatchedAr.v1Enrichments[0],
      ...agreedUpon,
      source_book_ar: "سنن أبي داود",
      source_book_en: "Sahih al-Bukhari",
    };
    expectIssue(validateCorpusBundle(mismatchedAr), "v1-enrichments.json[0].grade_en");
  });

  it.each(["Hisn al-Muslim", "hisn al-muslim", "حصن المسلم", "حِصْنُ المُسْلِم"])(
    "rejects %s named as the Source book",
    (source_book) => {
      const bundle = buildValidBundle();
      const english = /[a-z]/i.test(source_book);
      bundle.v1Enrichments[0] = {
        ...bundle.v1Enrichments[0],
        ...(english ? { source_book_en: source_book } : { source_book_ar: source_book }),
        source_url: "https://sunnah.com/hisn:101",
      };

      const result = validateCorpusBundle(bundle);
      expectIssue(
        result,
        `v1-enrichments.json[0].source_book_${english ? "en" : "ar"}`,
      );
    },
  );

  it("rejects a sunnah.com link whose collection or number contradicts the Citation", () => {
    const wrongBook = buildValidBundle();
    wrongBook.v1Enrichments[0] = { ...wrongBook.v1Enrichments[0], source_url: "https://sunnah.com/muslim:6001" };
    expectIssue(validateCorpusBundle(wrongBook), "v1-enrichments.json[0].source_book_en");

    const wrongNumber = buildValidBundle();
    wrongNumber.v1Enrichments[0] = { ...wrongNumber.v1Enrichments[0], source_url: "https://sunnah.com/bukhari:9999" };
    expectIssue(validateCorpusBundle(wrongNumber), "v1-enrichments.json[0].hadith_number");

    const unknownCollection = buildValidBundle();
    unknownCollection.v1Enrichments[0] = { ...unknownCollection.v1Enrichments[0], source_url: "https://sunnah.com/nawawi40:5" };
    expectIssue(validateCorpusBundle(unknownCollection), "v1-enrichments.json[0].source_url");

    const withLetterSuffix = buildValidBundle();
    withLetterSuffix.v1Enrichments[0] = {
      ...withLetterSuffix.v1Enrichments[0],
      source_book_ar: "صحيح مسلم",
      source_book_en: "Sahih Muslim",
      hadith_number: "6001a",
      source_url: "https://sunnah.com/muslim:6001a",
    };
    expectValid(validateCorpusBundle(withLetterSuffix));
  });

  it("rejects bilingual Source book mismatches against a sunnah.com link", () => {
    const arMismatch = buildValidBundle();
    arMismatch.v1Enrichments[0] = {
      ...arMismatch.v1Enrichments[0],
      source_book_ar: "صحيح البخاري",
      source_book_en: "Sahih Muslim",
      source_url: "https://sunnah.com/muslim:6001",
    };
    expectIssue(validateCorpusBundle(arMismatch), "v1-enrichments.json[0].source_book_ar");

    const enMismatch = buildValidBundle();
    enMismatch.v1Enrichments[0] = {
      ...enMismatch.v1Enrichments[0],
      source_book_ar: "صحيح مسلم",
      source_book_en: "Sahih al-Bukhari",
      source_url: "https://sunnah.com/muslim:6001",
    };
    expectIssue(validateCorpusBundle(enMismatch), "v1-enrichments.json[0].source_book_en");
  });

  it.each([
    "https://www.sunnah.com/bukhari:6001",
    "https://sunnah.com/bukhari:6001?lang=en",
    "https://sunnah.com/bukhari:6001#1",
    "https://sunnah.com/bukhari:6001/",
    "https://sunnah.com/bukhari/80/1",
  ])("rejects non-canonical sunnah.com Source link %s", (source_url) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], source_url };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].source_url");
  });

  it("keeps a Hisn fallback link honest: the Hisn number must match and the hadith number must not be it", () => {
    const asHisnNumber = buildValidBundle();
    asHisnNumber.v1Enrichments[0] = {
      ...asHisnNumber.v1Enrichments[0],
      hadith_number: "101",
      source_url: "https://sunnah.com/hisn:101",
    };
    expectIssue(validateCorpusBundle(asHisnNumber), "v1-enrichments.json[0].hadith_number");

    const otherEntry = buildValidBundle();
    otherEntry.v1Enrichments[0] = { ...otherEntry.v1Enrichments[0], source_url: "https://sunnah.com/hisn:777" };
    expectIssue(validateCorpusBundle(otherEntry), "v1-enrichments.json[0].source_url");

    const honest = buildValidBundle();
    honest.v1Enrichments[0] = { ...honest.v1Enrichments[0], source_url: "https://sunnah.com/hisn:101" };
    expectValid(validateCorpusBundle(honest));
  });

  it.each([
    [["protection", "anxiety"]],
    [["anxiety", "anxiety"]],
    [["   "]],
  ])("rejects Situation tags that are unsorted, duplicated, or blank: %j", (situation_tags) => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], situation_tags };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].situation_tags");
  });

  it("rejects an empty Situation tags array on both files", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], situation_tags: [] };
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], situation_tags: [] };

    const result = validateCorpusBundle(bundle);
    expectIssue(result, "situational-adhkar.json[0].situation_tags");
    expectIssue(result, "v1-enrichments.json[0].situation_tags");
  });

  it.each(["N/A", "—", "none", "null", "…"])("rejects the placeholder Virtue %j", (bless_en) => {
    const bundle = buildValidBundle();
    bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], bless_en };

    expectIssue(validateCorpusBundle(bundle), "v1-enrichments.json[0].bless_en");
  });

  it("rejects an English Virtue on a new Adhkar that has no Arabic Virtue", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], bless_en: "Protected until evening" };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].bless_en");
  });

  it("rejects audio on a new Adhkar", () => {
    const bundle = buildValidBundle();
    bundle.situationalAdhkar[0] = { ...bundle.situationalAdhkar[0], audio: "https://x.test/a.mp3" };

    expectIssue(validateCorpusBundle(bundle), "situational-adhkar.json[0].audio");
  });

  it.each(["dhikr", "translation", "transliteration", "bless", "repeat", "audio"])(
    "rejects the v1 core field %s smuggled into an enrichment record",
    (field) => {
      const bundle = buildValidBundle();
      bundle.v1Enrichments[0] = { ...bundle.v1Enrichments[0], [field]: "edited" };

      expectIssue(validateCorpusBundle(bundle), `v1-enrichments.json[0].${field}`);
    },
  );

  it("requires a Hisn number and a positive repeat on a new Adhkar, and a valid pinned id on a v1 row", () => {
    const noHisn = buildValidBundle();
    noHisn.situationalAdhkar[0] = { ...noHisn.situationalAdhkar[0], hisn_number: null };
    expectIssue(validateCorpusBundle(noHisn), "situational-adhkar.json[0].hisn_number");

    const zeroRepeat = buildValidBundle();
    zeroRepeat.situationalAdhkar[0] = { ...zeroRepeat.situationalAdhkar[0], repeat: 0 };
    expectIssue(validateCorpusBundle(zeroRepeat), "situational-adhkar.json[0].repeat");

    const badId = buildValidBundle();
    badId.v1Enrichments[0] = { ...badId.v1Enrichments[0], id: "not-a-uuid" };
    expectIssue(validateCorpusBundle(badId), "v1-enrichments.json[0].id");
  });

  it("reports a bundle whose top-level shape is wrong", () => {
    const result = validateCorpusBundle({ categories: [], v1Enrichments: "nope" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(issuePaths(result)).toEqual([
        "v1-enrichments.json[null].",
        "situational-adhkar.json[null].",
      ]);
    }
  });
});
