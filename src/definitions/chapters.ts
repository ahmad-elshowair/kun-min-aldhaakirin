// ───── CATEGORY & CHAPTER TYPES ──────────────────────────────

export type TDailyCategorySlug = "morning" | "evening" | "prayer" | "sleeping";

export type TSituationalCategorySlug =
  | "anxiety"
  | "travel"
  | "anger"
  | "illness"
  | "rain"
  | "mosque"
  | "waking_up"
  | "protection";

export type TCategorySlug = TDailyCategorySlug | TSituationalCategorySlug;

export interface ICategorySummary {
  name: string;
  title_ar: string;
  title_en: string;
  is_daily_routine: boolean;
  dhikr_count: number;
}

export interface IFilteredCategories {
  daily: ICategorySummary[];
  situational: ICategorySummary[];
}
