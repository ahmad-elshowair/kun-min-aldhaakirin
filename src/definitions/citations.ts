import type { TDhikrV2 } from "./adhkar";
import type { TLanguage } from "./i18n";

export type TGradeVariant = "sahih" | "hasan" | "other";

export type TDialogMode = "virtue_and_source" | "virtue" | "source";

export interface TLocalizedField {
  text: string;
  lang: TLanguage;
  dir: "rtl" | "ltr";
  isFallback: boolean;
}

export type TDhikrCitationInput = Pick<
  TDhikrV2,
  | "bless"
  | "bless_en"
  | "narrator_ar"
  | "narrator_en"
  | "source_book_ar"
  | "source_book_en"
  | "hadith_number"
  | "grade_ar"
  | "grade_en"
  | "source_url"
  | "hisn_number"
>;

export interface TResolvedGrade extends TLocalizedField {
  variant: TGradeVariant;
}

export interface TCardSource {
  book: string;
  hadithNumber: string | null;
}

export interface TResolvedDhikrCitation {
  hasDialogContent: boolean;
  dialogMode: TDialogMode | null;
  dialogTitle: string | null;
  dialogDescription: string | null;
  cardTriggerLabel: string | null;
  cardTriggerAriaLabel: string | null;
  cardSource: TCardSource | null;
  hasCardMetadataRow: boolean;
  grade: TResolvedGrade | null;
  virtue: TLocalizedField | null;
  narrator: TLocalizedField | null;
  sourceBook: TLocalizedField | null;
  hadithNumber: string | null;
  hisnNumber: string | null;
  sourceUrl: string | null;
  hasCitationSection: boolean;
}
