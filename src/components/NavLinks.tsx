"use client";

import { isNavLinkActive } from "@/lib/chapters";
import { useLanguageStore } from "@/store/useLanguageStore";
import { BookOpen, Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BsFillSunriseFill, BsFillSunsetFill } from "react-icons/bs";
import { FaPersonPraying } from "react-icons/fa6";
import { GiNightSleep } from "react-icons/gi";
import { IoMdHome } from "react-icons/io";

// ── LINKS ─────────────────────────────────────────────

const NAV_LINKS = [
  {
    href: "/",
    label: { en: "Home", ar: "الرئيسية" },
    icon: IoMdHome,
    desktopOnly: false,
  },
  {
    href: "/morning",
    label: { en: "Morning", ar: "الصباح" },
    icon: BsFillSunriseFill,
    desktopOnly: false,
  },
  {
    href: "/evening",
    label: { en: "Evening", ar: "المساء" },
    icon: BsFillSunsetFill,
    desktopOnly: false,
  },
  {
    href: "/prayer",
    label: { en: "Prayer", ar: "الصلاة" },
    icon: FaPersonPraying,
    desktopOnly: false,
  },
  {
    href: "/sleeping",
    label: { en: "Sleeping", ar: "النوم" },
    icon: GiNightSleep,
    desktopOnly: false,
  },
  {
    href: "/chapters",
    label: { en: "Chapters", ar: "الأبواب" },
    icon: BookOpen,
    desktopOnly: true,
  },
  {
    href: "/finder",
    label: { en: "Finder", ar: "الباحث" },
    icon: Sparkles,
    desktopOnly: true,
  },
] as const;

// ── NAV LINKS ─────────────────────────────────────────────

const NavLinks = () => {
  const pathname = usePathname();
  const { language, _hasHydrated } = useLanguageStore();

  if (!_hasHydrated) return null;

  return (
    <>
      {NAV_LINKS.map((link) => {
        const active = isNavLinkActive(pathname, link.href);
        const Icon = link.icon;
        return (
          <li
            key={link.href}
            className={link.desktopOnly ? "hidden lg:block" : "block"}
          >
            <Link
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col lg:flex-row gap-1 lg:gap-1.5 items-center justify-center min-h-[44px] min-w-[44px] px-1.5 py-1 lg:w-auto lg:min-w-[44px] lg:px-2 lg:whitespace-nowrap rounded-lg transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
                active
                  ? "text-translation-accent font-bold border-b-2 border-translation-accent"
                  : "text-foreground hover:text-translation-accent font-medium border-b-2 border-transparent"
              }`}
            >
              <Icon
                className="h-5 w-5 lg:h-4 lg:w-4 shrink-0"
                aria-hidden="true"
              />
              <span className="text-[11px] sm:text-xs lg:text-sm leading-tight whitespace-nowrap">
                {link.label[language]}
              </span>
            </Link>
          </li>
        );
      })}
    </>
  );
};

export default NavLinks;
