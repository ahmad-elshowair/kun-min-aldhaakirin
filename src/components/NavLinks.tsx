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
            className={`relative group ${
              link.desktopOnly ? "hidden lg:block" : "block"
            }`}
          >
            <Link
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col gap-1 items-center justify-center h-12 w-12 sm:h-14 sm:w-14 lg:w-auto lg:min-w-[56px] lg:whitespace-nowrap transition-all motion-reduce:transition-none group focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring rounded-lg ${
                active ? "text-green-500" : "text-yellow-500"
              } ${language === "ar" ? "text-right sm:gap-4" : "text-left sm:gap-3"}`}
            >
              <Icon
                aria-hidden="true"
                className={`text-base sm:text-lg w-full h-full lg:h-7 lg:w-7 shrink-0 transition-transform motion-reduce:transition-none duration-500 relative rounded-full p-1 ${
                  active
                    ? "-translate-y-[35px] bg-background border-4 border-background lg:border-0 lg:translate-y-2 lg:bg-transparent lg:p-0 lg:opacity-100"
                    : "lg:-translate-y-10 lg:opacity-0 group-hover:-translate-y-[35px] group-hover:bg-background group-hover:lg:translate-y-2 group-hover:lg:bg-transparent group-hover:lg:p-0 group-hover:lg:opacity-100"
                }`}
              />
              <span
                className={`text-xs sm:text-sm font-semibold mt-1 lg:mt-0 absolute lg:static bottom-1 whitespace-nowrap transition-all motion-reduce:transition-none duration-300 ${
                  active
                    ? "opacity-100 translate-y-0 lg:-translate-y-2 lg:scale-110"
                    : "opacity-0 translate-y-1 lg:opacity-100 lg:-translate-y-5 group-hover:translate-y-2 group-hover:lg:-translate-y-2 group-hover:lg:scale-110 group-hover:opacity-100"
                }`}
              >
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
