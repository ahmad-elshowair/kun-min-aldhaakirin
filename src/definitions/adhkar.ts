export type TTimingType = "morning" | "evening" | "prayer" | "sleep";

export type TDhikr = {
  id?: string;
  dhikr?: string;
  translation?: string;
  transliteration?: string;
  bless?: string;
  repeat?: number;
  audio?: string;
};

export interface TDhikrV2 {
  id: string;
  dhikr: string;
  translation: string | null;
  transliteration: string | null;
  bless: string | null;
  bless_en: string | null;
  repeat: number;
  audio: string | null;
  narrator_ar: string | null;
  narrator_en: string | null;
  source_book_ar: string | null;
  source_book_en: string | null;
  hadith_number: string | null;
  grade_ar: string | null;
  grade_en: string | null;
  source_url: string | null;
  hisn_number: number | null;
}

export interface TSearchAdhkarResult extends TDhikrV2 {
  categories_ar: string[];
  categories_en: string[];
  rrf_score: number;
  semantic_similarity: number | null;
}

export interface TSearchAdhkarOptions {
  limit?: number;
}
