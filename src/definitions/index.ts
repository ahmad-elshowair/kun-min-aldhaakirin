export type TLanguage = "en" | "ar";

export interface IDhikrCounterProps {
  dhikrId?: string;
  maxCount?: number;
}

export type TTimingType = "morning" | "evening" | "prayer" | "sleep";

export interface ITimingProps {
  type: TTimingType;
}

export type TDhikr = {
  id?: string;
  dhikr?: string;
  translation?: string;
  transliteration?: string;
  bless?: string;
  repeat?: number;
  audio?: string;
};

export type TDhikrProps = TDhikr;

export interface IDhikrListProps {
  type?: TTimingType;
}

export interface BlessModalProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  bless?: string;
}
