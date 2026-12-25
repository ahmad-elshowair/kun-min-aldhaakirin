import {
  CITATION_LABELS,
  GRADE_BADGE_STYLES,
  classifyGrade,
  normalizeOptionalText,
  resolveDhikrCitation,
  sanitizeSourceUrl,
  truncateVirtuePreview,
} from "@/lib/citations";
import { describe, expect, it } from "vitest";
import type { TDhikrCitationInput } from "@/definitions";

const emptyCitation: TDhikrCitationInput = {
  bless: null,
  bless_en: null,
  narrator_ar: null,
  narrator_en: null,
  source_book_ar: null,
  source_book_en: null,
  hadith_number: null,
  grade_ar: null,
  grade_en: null,
  source_url: null,
  hisn_number: null,
};

describe("normalizeOptionalText", () => {
  it("returns null for null, undefined, empty, and whitespace-only strings", () => {
    expect(normalizeOptionalText(null)).toBeNull();
    expect(normalizeOptionalText(undefined)).toBeNull();
    expect(normalizeOptionalText("")).toBeNull();
    expect(normalizeOptionalText("   \t\n  ")).toBeNull();
  });

  it("trims surrounding whitespace on non-empty strings", () => {
    expect(normalizeOptionalText("  Sahih al-Bukhari  ")).toBe(
      "Sahih al-Bukhari",
    );
  });
});

describe("sanitizeSourceUrl", () => {
  it("accepts valid https URLs with path, query, and @ inside path", () => {
    expect(sanitizeSourceUrl("https://sunnah.com/bukhari:6306")).toBe(
      "https://sunnah.com/bukhari:6306",
    );
    expect(
      sanitizeSourceUrl("  https://example.com/@scholar/hadith?id=1#top  "),
    ).toBe("https://example.com/@scholar/hadith?id=1#top");
  });

  it.each([
    null,
    undefined,
    "",
    "   ",
    "http://sunnah.com/bukhari:6306",
    "https:example.com",
    "https:foo@bar.com",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "/morning",
    "//sunnah.com/bukhari:6306",
    "not a url",
    "https://user:pass@example.com/hadith",
    "https://user@example.com/hadith",
    "https://:@example.com/hadith",
    "https://",
  ])("rejects unsafe or malformed URL: %s", (raw) => {
    expect(sanitizeSourceUrl(raw)).toBeNull();
  });
});

describe("classifyGrade", () => {
  it("classifies exact Sahih and Hasan in Arabic and English, ignoring case, spaces, and diacritics", () => {
    expect(classifyGrade(null, "Sahih")).toBe("sahih");
    expect(classifyGrade(null, "  sahih  ")).toBe("sahih");
    expect(classifyGrade("صحيح", null)).toBe("sahih");
    expect(classifyGrade(" صَحِيحٌ ", null)).toBe("sahih");
    expect(classifyGrade("صحيح", "SAHIH")).toBe("sahih");

    expect(classifyGrade(null, "Hasan")).toBe("hasan");
    expect(classifyGrade("حسن", null)).toBe("hasan");
    expect(classifyGrade("حَسَنٌ", " hasan ")).toBe("hasan");
  });

  it("classifies qualified, weak, or disagreeing grades as other", () => {
    expect(classifyGrade(null, "Hasan Sahih")).toBe("other");
    expect(classifyGrade(null, "Da'if")).toBe("other");
    expect(classifyGrade("صحيح لغيره", null)).toBe("other");
    expect(classifyGrade("حسن", "Sahih")).toBe("other");
  });

  it("returns null when both grade fields are empty or whitespace", () => {
    expect(classifyGrade(null, null)).toBeNull();
    expect(classifyGrade("   ", "\t")).toBeNull();
  });
});

describe("truncateVirtuePreview", () => {
  it("returns full text without ellipsis when 5 words or fewer", () => {
    expect(truncateVirtuePreview("Forgiven all his sins")).toBe(
      "Forgiven all his sins",
    );
    expect(truncateVirtuePreview("One two three four five")).toBe(
      "One two three four five",
    );
    expect(truncateVirtuePreview("من قالها حين يصبح أُجير")).toBe(
      "من قالها حين يصبح أُجير",
    );
  });

  it("truncates to 5 words with trailing ellipsis and collapses whitespace", () => {
    expect(
      truncateVirtuePreview("Whoever   says this in the morning is protected"),
    ).toBe("Whoever says this in the…");
    expect(
      truncateVirtuePreview("من قالها حين يصبح أُجير من الجن حتى يمسي"),
    ).toBe("من قالها حين يصبح أُجير…");
  });
});

describe("resolveDhikrCitation", () => {
  it("returns empty resolution when all fields are null or whitespace", () => {
    const resolved = resolveDhikrCitation(
      {
        ...emptyCitation,
        bless: "   ",
        grade_en: "\n",
        source_url: "  ",
      },
      "en",
    );

    expect(resolved.hasDialogContent).toBe(false);
    expect(resolved.dialogMode).toBeNull();
    expect(resolved.dialogTitle).toBeNull();
    expect(resolved.dialogDescription).toBeNull();
    expect(resolved.cardTriggerLabel).toBeNull();
    expect(resolved.cardTriggerAriaLabel).toBeNull();
    expect(resolved.cardSource).toBeNull();
    expect(resolved.hasCardMetadataRow).toBe(false);
    expect(resolved.hasCitationSection).toBe(false);
  });

  it("treats rejected source_url as empty before dialog visibility and mode checks", () => {
    const onlyBadUrl = resolveDhikrCitation(
      { ...emptyCitation, source_url: "http://sunnah.com/1" },
      "en",
    );
    expect(onlyBadUrl.hasDialogContent).toBe(false);
    expect(onlyBadUrl.sourceUrl).toBeNull();

    const badUrlWithVirtue = resolveDhikrCitation(
      {
        ...emptyCitation,
        bless_en: "Protected until evening",
        source_url: "javascript:alert(1)",
      },
      "en",
    );
    expect(badUrlWithVirtue.hasDialogContent).toBe(true);
    expect(badUrlWithVirtue.dialogMode).toBe("virtue");
    expect(badUrlWithVirtue.dialogTitle).toBe(CITATION_LABELS.en.title.virtue);
    expect(badUrlWithVirtue.hasCitationSection).toBe(false);
  });

  it("supports each single-field citation independently", () => {
    expect(
      resolveDhikrCitation(
        { ...emptyCitation, narrator_en: "Abu Hurairah" },
        "en",
      ).dialogMode,
    ).toBe("source");
    expect(
      resolveDhikrCitation({ ...emptyCitation, source_book_en: "Muslim" }, "en")
        .cardSource,
    ).toEqual({ book: "Muslim", hadithNumber: null });
    expect(
      resolveDhikrCitation({ ...emptyCitation, hadith_number: "2691" }, "en")
        .hasDialogContent,
    ).toBe(true);
    expect(
      resolveDhikrCitation({ ...emptyCitation, hadith_number: "2691" }, "en")
        .cardSource,
    ).toBeNull();
    expect(
      resolveDhikrCitation({ ...emptyCitation, hisn_number: 75 }, "en")
        .hisnNumber,
    ).toBe("75");
    expect(
      resolveDhikrCitation(
        { ...emptyCitation, source_url: "https://sunnah.com/muslim:2691" },
        "en",
      ).dialogMode,
    ).toBe("source");
  });

  it("ignores non-finite hisn_number values", () => {
    expect(
      resolveDhikrCitation({ ...emptyCitation, hisn_number: Number.NaN }, "en")
        .hisnNumber,
    ).toBeNull();
    expect(
      resolveDhikrCitation(
        { ...emptyCitation, hisn_number: Number.POSITIVE_INFINITY },
        "en",
      ).hisnNumber,
    ).toBeNull();
  });

  it("derives sunnah.com/hisn URL only when hisn_number is the sole source", () => {
    const hisnOnly = resolveDhikrCitation(
      { ...emptyCitation, hisn_number: 89 },
      "en",
    );
    expect(hisnOnly.sourceUrl).toBe("https://sunnah.com/hisn:89");
    expect(hisnOnly.hasCitationSection).toBe(true);
    expect(hisnOnly.dialogMode).toBe("source");

    expect(
      resolveDhikrCitation(
        {
          ...emptyCitation,
          hisn_number: 89,
          source_url: "https://sunnah.com/bukhari:6306",
        },
        "en",
      ).sourceUrl,
    ).toBe("https://sunnah.com/bukhari:6306");

    expect(
      resolveDhikrCitation(
        { ...emptyCitation, hisn_number: 89, narrator_en: "Abu Hurairah" },
        "en",
      ).sourceUrl,
    ).toBeNull();

    expect(
      resolveDhikrCitation({ ...emptyCitation, hisn_number: 0 }, "en")
        .sourceUrl,
    ).toBeNull();

    expect(
      resolveDhikrCitation({ ...emptyCitation, hisn_number: 1.5 }, "en")
        .sourceUrl,
    ).toBeNull();

    expect(resolveDhikrCitation(emptyCitation, "en").sourceUrl).toBeNull();
  });

  it("uses dialog-only cross-language fallback without mixing other-language Virtue or Source onto the card", () => {
    const resolved = resolveDhikrCitation(
      {
        ...emptyCitation,
        bless: "من قالها موقناً بها دخل الجنة",
        narrator_ar: "شداد بن أوس",
        source_book_ar: "صحيح البخاري",
        hadith_number: "6306",
        grade_ar: "صحيح",
      },
      "en",
    );

    expect(resolved.dialogMode).toBe("virtue_and_source");
    expect(resolved.dialogTitle).toBe(
      CITATION_LABELS.en.title.virtue_and_source,
    );
    expect(resolved.cardTriggerLabel).toBe(
      CITATION_LABELS.en.title.virtue_and_source,
    );
    expect(resolved.cardTriggerAriaLabel).toBe(
      `${CITATION_LABELS.en.trigger.openPrefix}${CITATION_LABELS.en.title.virtue_and_source}`,
    );
    expect(resolved.cardSource).toBeNull();
    expect(resolved.grade).toEqual({
      variant: "sahih",
      text: "صحيح",
      lang: "ar",
      dir: "rtl",
      isFallback: true,
    });
    expect(resolved.hasCardMetadataRow).toBe(true);
    expect(resolved.virtue).toEqual({
      text: "من قالها موقناً بها دخل الجنة",
      lang: "ar",
      dir: "rtl",
      isFallback: true,
    });
    expect(resolved.sourceBook).toEqual({
      text: "صحيح البخاري",
      lang: "ar",
      dir: "rtl",
      isFallback: true,
    });
  });

  it("builds Label-in-Name cardTriggerAriaLabel containing visible trigger text", () => {
    const resolved = resolveDhikrCitation(
      {
        ...emptyCitation,
        bless_en: "Whoever says this in the morning is protected",
      },
      "en",
    );

    expect(resolved.cardTriggerLabel).toBe("Whoever says this in the…");
    expect(resolved.cardTriggerAriaLabel).toBe(
      "View details: Whoever says this in the…",
    );
    expect(resolved.cardTriggerAriaLabel).toContain(resolved.cardTriggerLabel!);
  });

  it("exposes styling classes for all three grade variants", () => {
    expect(GRADE_BADGE_STYLES.sahih).toContain("bg-[#DCFCE7]");
    expect(GRADE_BADGE_STYLES.hasan).toContain("bg-[#DBEAFE]");
    expect(GRADE_BADGE_STYLES.other).toContain("bg-[#F4F4F5]");
  });
});
