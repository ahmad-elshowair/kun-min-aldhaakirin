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
