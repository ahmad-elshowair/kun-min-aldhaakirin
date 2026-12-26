"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { TLanguage } from "@/definitions";
import { useLanguageStore } from "@/store/useLanguageStore";
import Image from "next/image";
import { useEffect, useState } from "react";

// ── LANGUAGE OPTIONS ────────────────────────────────────────────

interface ILanguageOption {
  flag: string;
  label: string;
  value: TLanguage;
}

const languageOptions: ILanguageOption[] = [
  {
    flag: "/images/united-states.png",
    label: "English",
    value: "en",
  },
  {
    flag: "/images/egypt.png",
    label: "عربى",
    value: "ar",
  },
];

// ── LANGUAGE TOGGLE ─────────────────────────────────────────────

export default function LanguageToggle() {
  const { language, setLanguage, _hasHydrated } = useLanguageStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !_hasHydrated) {
    return <Skeleton className="h-11 w-11 rounded-full border border-border" />;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="relative h-11 w-11 border-0 p-0 overflow-hidden rounded-full flex gap-0 items-center justify-center hover:bg-transparent focus:bg-transparent bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring focus-visible:ring-0 focus-visible:ring-offset-0"
        >
          {languageOptions.map((option) => (
            <div
              key={option.value}
              className={`w-full h-full absolute inset-0 transition-transform motion-reduce:transition-none flex items-center justify-center ${
                language === option.value
                  ? "rotate-0 scale-100"
                  : "rotate-90 scale-0"
              }`}
            >
              <Image
                src={option.flag}
                alt={option.label}
                fill
                sizes="44px"
                unoptimized
                className="object-cover w-full h-full"
              />
            </div>
          ))}
          <span className="sr-only">Toggle language</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rounded-sm">
        {languageOptions.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onClick={() => setLanguage(option.value)}
            className="min-h-[44px]"
          >
            <span className="mr-2">
              <Image
                src={option.flag}
                alt={option.label}
                height={20}
                width={20}
                unoptimized
              />
            </span>
            <span>{option.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
