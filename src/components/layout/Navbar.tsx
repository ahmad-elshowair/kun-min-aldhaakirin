"use client";

import LanguageToggle from "@/components/layout/LanguageToggle";
import NavLinks from "@/components/layout/NavLinks";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { reemKufi } from "@/lib/fonts";
import { useLanguageStore } from "@/store/useLanguageStore";
import { Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

// ── NAVBAR ─────────────────────────────────────────────

const Navbar = () => {
  const { language, _hasHydrated } = useLanguageStore();
  const pathname = usePathname();
  const isArabic = !_hasHydrated || language === "ar";

  const logoAriaLabel = isArabic
    ? "كن من الذاكرين — الرئيسية"
    : "Kun Min Aldhaakirin — Home";
  const primaryNavLabel = isArabic ? "التنقل الرئيسي" : "Primary";
  const quickNavLabel = isArabic ? "شريط علوي" : "Top bar";
  const finderLabel = isArabic ? "باحث الأذكار" : "Dhikr Finder";
  const logoSrc = isArabic
    ? "/images/arabic-logo.png"
    : "/images/english-logo.png";

  return (
    <>
      {/* Mobile top bar */}
      <header
        aria-label={quickNavLabel}
        className="w-full flex flex-row items-center justify-between gap-2 lg:hidden px-3 py-1 bg-background/95 bg-navbar backdrop-blur-sm border-b border-border fixed top-0 z-50"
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

        <div className="flex shrink-0 items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </header>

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
          <ul className="flex gap-2 sm:gap-5 lg:gap-10 w-full min-h-12 sm:min-h-14 justify-around lg:w-auto lg:justify-end items-center">
            <NavLinks />
          </ul>
        </section>

        {/* Desktop toggles */}
        <section className="hidden lg:flex shrink-0 items-center justify-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </section>
      </nav>

      {/* Floating AI Dhikr Finder button */}
      {pathname !== "/finder" ? (
        <Link
          href="/finder"
          aria-label={finderLabel}
          title={finderLabel}
          className={`fixed bottom-24 lg:bottom-20 z-40 flex h-14 w-14 lg:w-auto lg:px-5 lg:gap-2.5 items-center justify-center rounded-full bg-[#15803D] hover:bg-[#166534] text-white shadow-lg transition-transform motion-reduce:transition-none duration-200 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
            isArabic ? "left-5 lg:left-8" : "right-5 lg:right-8"
          }`}
        >
          <Sparkles className="h-6 w-6 shrink-0" aria-hidden="true" />
          <span className="hidden lg:inline text-sm font-semibold whitespace-nowrap">
            {finderLabel}
          </span>
        </Link>
      ) : null}
    </>
  );
};

export default Navbar;
