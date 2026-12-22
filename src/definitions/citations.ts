import type { IDhikrV2 } from "./adhkar";
import type { TLanguage } from "./i18n";

export type TGradeVariant = "sahih" | "hasan" | "other";

export type TDialogMode = "virtue_and_source" | "virtue" | "source";

export interface ILocalizedField {
  text: string;
  lang: TLanguage;
  dir: "rtl" | "ltr";
  isFallback: boolean;
}

export type TDhikrCitationInput = Pick<
  IDhikrV2,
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

export interface IResolvedGrade extends ILocalizedField {
  variant: TGradeVariant;
}

export interface ICardSource {
  book: string;
  hadithNumber: string | null;
}

export interface IResolvedDhikrCitation {
  hasDialogContent: boolean;
  dialogMode: TDialogMode | null;
  dialogTitle: string | null;
  dialogDescription: string | null;
  cardTriggerLabel: string | null;
  cardTriggerAriaLabel: string | null;
  cardSource: ICardSource | null;
  hasCardMetadataRow: boolean;
  grade: IResolvedGrade | null;
  virtue: ILocalizedField | null;
  narrator: ILocalizedField | null;
  sourceBook: ILocalizedField | null;
  hadithNumber: string | null;
  hisnNumber: string | null;
  sourceUrl: string | null;
  hasCitationSection: boolean;
}
