"use client";

import LanguageToggle from "@/components/LanguageToggle";
import NavLinks from "@/components/NavLinks";
import { ThemeToggle } from "@/components/ThemeToggle";
import { isNavLinkActive } from "@/lib/chapters";
import { reemKufi } from "@/lib/fonts";
import { useLanguageStore } from "@/store/useLanguageStore";
import { BookOpen, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

// ── NAVBAR ─────────────────────────────────────────────

const MOBILE_QUICK_LINKS = [
  { href: "/chapters", label: { en: "Chapters", ar: "الأبواب" }, icon: BookOpen },
  { href: "/finder", label: { en: "Finder", ar: "الباحث" }, icon: Sparkles },
] as const;

const Navbar = () => {
  const { language, _hasHydrated } = useLanguageStore();
  const pathname = usePathname();
  const isArabic = !_hasHydrated || language === "ar";

  const logoAriaLabel = isArabic
    ? "كن من الذاكرين — الرئيسية"
    : "Kun Min Aldhaakirin — Home";
  const primaryNavLabel = isArabic ? "التنقل الرئيسي" : "Primary";
  const quickNavLabel = isArabic ? "روابط سريعة" : "Quick links";
  const logoSrc = isArabic
    ? "/images/arabic-logo.png"
    : "/images/english-logo.png";

  return (
    <>
      {/* Mobile top bar */}
      <nav
        aria-label={quickNavLabel}
        className="w-full flex flex-row items-center justify-between gap-2 lg:hidden px-2 py-1 bg-background/95 bg-navbar backdrop-blur-sm border-b border-border fixed top-0 z-50"
      >
        <Link
          href="/"
          aria-label={logoAriaLabel}
          className="flex shrink-0 items-center min-h-[44px] min-w-[44px] rounded-full transition-transform motion-reduce:transition-none ease-in-out duration-300 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <Image
            src={logoSrc}
            alt=""
            width={44}
            height={44}
            unoptimized
            className="w-[44px] h-[44px] object-contain"
          />
        </Link>

        <div className={`${reemKufi.className} flex items-center gap-1`}>
          {MOBILE_QUICK_LINKS.map((link) => {
            const active = isNavLinkActive(pathname, link.href);
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center justify-center gap-1 px-2 min-h-[44px] min-w-[44px] shrink-0 whitespace-nowrap text-xs font-semibold rounded-full transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
                  active
                    ? "text-translation-accent bg-muted underline underline-offset-4"
                    : "text-foreground hover:text-translation-accent"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{_hasHydrated ? link.label[language] : link.label.ar}</span>
              </Link>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </nav>

      {/* Primary bar: mobile bottom pill + desktop top bar */}
      <nav
        aria-label={primaryNavLabel}
        className={`flex gap-2 sm:gap-4 justify-between py-1 px-3 sm:px-6 items-center fixed bottom-0 lg:top-0 lg:bottom-auto left-0 right-0 bg-background/95 bg-navbar backdrop-blur-sm shadow rounded-tl-3xl rounded-tr-3xl lg:rounded-none lg:shadow-none border-t border-border lg:border-0 z-40 ${
          pathname === "/"
            ? "lg:bg-transparent lg:bg-none lg:shadow-none lg:backdrop-blur-none"
            : ""
        }`}
      >
        {/* Desktop logo */}
        <section className="hidden lg:flex shrink-0">
          <Link
            href="/"
            aria-label={logoAriaLabel}
            className="flex items-center min-h-[44px] min-w-[44px] rounded-full transition-transform motion-reduce:transition-none ease-in-out duration-300 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <Image
              src={logoSrc}
              alt=""
              width={64}
              height={60}
              unoptimized
              className="w-[64px] h-[60px] object-contain"
            />
          </Link>
        </section>

        {/* Nav links */}
        <section
          className={`${reemKufi.className} flex-1 flex lg:justify-end items-center min-w-0`}
        >
          <ul className="flex gap-1 sm:gap-3 lg:gap-4 w-full justify-around lg:w-auto lg:justify-end items-center">
            <NavLinks />
          </ul>
        </section>

        {/* Desktop toggles */}
        <section className="hidden lg:flex shrink-0 items-center justify-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </section>
      </nav>
    </>
  );
};

export default Navbar;
