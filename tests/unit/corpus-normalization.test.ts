// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildSearchText,
  normalizeArabic,
  normalizeGradePair,
} from "../../scripts/lib/corpus-normalization";

// ───── SEARCH TEXT (MIRRORS THE SQL FUNCTIONS) ──────────────────────────────

describe("normalizeArabic", () => {
  // The seven vectors of search.normalize_rules in supabase/verify_v2_migration.sql.
  it.each([
    ["أَذْكَارُ الصَّــبَاحِ", "اذكار الصباح"],
    ["ٱلقرآن", "القران"],
    ["على سوى", "علي سوي"],
    ["أذكار الصلاة", "اذكار الصلاه"],
    ["الصباح", "الصباح"],
    ["رؤية", "رؤيه"],
    ["الرئاسة", "الرئاسه"],
  ])("normalizeArabic(%s) is %s", (input, expected) => {
    expect(normalizeArabic(input)).toBe(expected);
  });

  it("lowercases Latin text and collapses runs of whitespace", () => {
    expect(normalizeArabic("  Morning   Adhkar\n\tالأذكار  ")).toBe(
      "morning adhkar الاذكار",
    );
  });
});

describe("buildSearchText", () => {
  const categories = [
    { name: "morning", title_ar: "أذكار الصباح", title_en: "Morning Adhkar" },
    { name: "evening", title_ar: "أذكار المساء", title_en: "Evening Adhkar" },
  ];

  it("joins the row fields, Situation tags, and categories in the migration's order and spacing", () => {
    const row = {
      dhikr: "أَعُوذُ بِكَلِمَاتِ اللهِ التَّامَّاتِ",
      translation: "I seek refuge in the Perfect Words of Allah",
      transliteration: "A'udhu bi kalimatillahit-tammati",
      bless: null,
      bless_en: null,
      situation_tags: ["protection", "حماية"],
    };

    expect(buildSearchText(row, categories)).toBe(
      "اعوذ بكلمات الله التامات i seek refuge in the perfect words of allah a'udhu bi kalimatillahit-tammati protection حمايه evening اذكار المساء evening adhkar morning اذكار الصباح morning adhkar",
    );
  });

  it("sorts categories by name, so pass-in order cannot change the result", () => {
    const row = {
      dhikr: "أعوذ بكلمات الله التامات",
      translation: null,
      transliteration: null,
      bless: null,
      bless_en: null,
      situation_tags: ["protection"],
    };
    const forward = buildSearchText(row, categories);
    const reversed = buildSearchText(row, [...categories].reverse());

    expect(forward).toBe(
      "اعوذ بكلمات الله التامات protection evening اذكار المساء evening adhkar morning اذكار الصباح morning adhkar",
    );
    expect(reversed).toBe(forward);
  });

  it("skips null fields without leaving double spaces, including a row with no category", () => {
    const row = {
      dhikr: "سُبْحَانَ اللهِ",
      translation: null,
      transliteration: null,
      bless: "حُطَّتْ خَطَايَاهُ",
      bless_en: null,
      situation_tags: ["protection"],
    };

    expect(buildSearchText(row, [])).toBe("سبحان الله حطت خطاياه protection");
  });
});

describe("normalizeGradePair", () => {
  it.each([
    ["صحيح", "Sahih", "صحيح", "Sahih"],
    ["صَحِيحٌ", "SAHIH", "صحيح", "Sahih"],
    ["حسن", "Hasan", "حسن", "Hasan"],
    [" حَسَنٌ ", "  hasan  ", "حسن", "Hasan"],
  ])("normalizes (%s, %s) to the canonical pair in both modes", (ar, en, expAr, expEn) => {
    for (const mode of ["canonical_only", "allow_v1_qualified"] as const) {
      expect(normalizeGradePair(ar, en, mode)).toEqual({
        ok: true,
        grade_ar: expAr,
        grade_en: expEn,
      });
    }
  });

  it.each([
    ["صحيح", "Hasan"],
    ["حسن", "Sahih"],
    ["ضعيف", "Da'if"],
    ["ضعيف", "Sahih"],
    ["موضوع", "Mawdu"],
    ["حسن", "Hasan Sahih"],
    ["صحيح لغيره", "Sahih li-ghayrihi"],
  ])("rejects the disagreeing, weak, or qualified pair (%s, %s) in canonical mode", (ar, en) => {
    expect(normalizeGradePair(ar, en, "canonical_only").ok).toBe(false);
  });

  it.each([
    ["حسن صحيح", "Hasan Sahih", "حسن صحيح", "Hasan Sahih"],
    ["صحيح لغيره", "sahih li-ghayrihi", "صحيح لغيره", "Sahih li-ghayrihi"],
    ["حسن لغيره", "Hasan li-ghayrihi", "حسن لغيره", "Hasan li-ghayrihi"],
    ["متفق عليه", "Muttafaq Alayh", "متفق عليه", "Muttafaq Alayh"],
    ["إِسْنَادُهُ صَحِيحٌ", "Sahih Isnad", "إسناده صحيح", "Sahih Isnad"],
    ["إسناده حسن", "HASAN ISNAD", "إسناده حسن", "Hasan Isnad"],
  ])("allows the documented qualified pair (%s, %s) on preserved v1 rows only", (ar, en, expAr, expEn) => {
    expect(normalizeGradePair(ar, en, "allow_v1_qualified")).toEqual({
      ok: true,
      grade_ar: expAr,
      grade_en: expEn,
    });
    expect(normalizeGradePair(ar, en, "canonical_only").ok).toBe(false);
  });

  it.each([
    ["صحيح على شرط البخاري", "Sahih according to the conditions of Bukhari"],
    ["حسن لغيره", "Hasan li ghayrihi (Al-Albani)"],
    ["ضعيف", "Da'if"],
  ])("rejects any pair outside the allowlist even for preserved v1 rows: (%s, %s)", (ar, en) => {
    const result = normalizeGradePair(ar, en, "allow_v1_qualified");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).not.toContain(en);
  });
});
