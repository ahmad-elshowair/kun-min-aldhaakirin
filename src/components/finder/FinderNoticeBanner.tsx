"use client";

import { cn } from "@/lib/utils";
import {
  HeartHandshake,
  Search,
  SearchX,
  ShieldAlert,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import type { ReactNode } from "react";

// ───── FINDER NOTICE BANNER ──────────────────────────────

export type TFinderNoticeVariant = "danger" | "warning" | "neutral";
export type TFinderNoticeIcon =
  | "support"
  | "refusal"
  | "warning"
  | "keyword_fallback"
  | "offline"
  | "empty";

export interface IFinderNoticeBannerProps {
  variant: TFinderNoticeVariant;
  icon: TFinderNoticeIcon;
  text: string;
  children?: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Readonly<Record<TFinderNoticeVariant, string>> = {
  danger:
    "border border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FCA5A5]",
  warning:
    "border border-[#FCD34D] bg-[#FEF3C7] text-[#92400E] dark:border-[#92400E] dark:bg-[#451A03] dark:text-[#FDE68A]",
  neutral: "neumorphic text-foreground",
};

const ICON_COMPONENTS = {
  support: HeartHandshake,
  refusal: ShieldAlert,
  warning: TriangleAlert,
  keyword_fallback: Search,
  offline: WifiOff,
  empty: SearchX,
} as const;

export default function FinderNoticeBanner({
  variant,
  icon,
  text,
  children,
  className,
}: IFinderNoticeBannerProps) {
  const Icon = ICON_COMPONENTS[icon];

  return (
    <div
      className={cn(
        "rounded-xl p-4 flex flex-col gap-3",
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <Icon
          className="h-5 w-5 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <p className="text-sm sm:text-base font-medium leading-relaxed">
          {text}
        </p>
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-3 ps-8">{children}</div>
      ) : null}
    </div>
  );
}
