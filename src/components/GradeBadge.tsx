import type { TGradeVariant, TLanguage } from "@/definitions";
import { GRADE_BADGE_STYLES } from "@/lib/citations";
import { cn } from "@/lib/utils";
import { BadgeCheck, CheckCircle2, Info } from "lucide-react";
import type { FC } from "react";

// ───── GRADE BADGE ──────────────────────────────

export interface GradeBadgeProps {
  variant: TGradeVariant;
  text: string;
  lang: TLanguage;
  dir: "rtl" | "ltr";
  className?: string;
}

const GRADE_ICONS: Record<TGradeVariant, typeof CheckCircle2> = {
  sahih: CheckCircle2,
  hasan: BadgeCheck,
  other: Info,
};

const GradeBadge: FC<GradeBadgeProps> = ({
  variant,
  text,
  lang,
  dir,
  className,
}) => {
  const Icon = GRADE_ICONS[variant];

  return (
    <span
      lang={lang}
      dir={dir}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-normal select-none",
        GRADE_BADGE_STYLES[variant],
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
};

export default GradeBadge;
