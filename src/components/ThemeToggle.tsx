"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguageStore } from "@/store/useLanguageStore";
import { LaptopMinimalCheckIcon, Moon, SunDim } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

// ── THEME TOGGLE ─────────────────────────────────────────────

export function ThemeToggle() {
  const { setTheme, theme } = useTheme();
  const { language, _hasHydrated } = useLanguageStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !_hasHydrated) {
    return <Skeleton className="h-11 w-11 rounded-full border border-border" />;
  }

  const dict = {
    light: { en: "Light", ar: "نهاري" },
    dark: { en: "Dark", ar: "لَيلِي" },
    system: { en: "System", ar: "زي الجهاز" },
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="relative rounded-full h-11 w-11 p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring focus-visible:ring-0 focus-visible:ring-offset-0"
        >
          <SunDim
            className={`h-[1.2rem] w-[1.2rem] transition-transform motion-reduce:transition-none ${
              theme === "light" ? "rotate-0 scale-100" : "-rotate-90 scale-0"
            }`}
            aria-hidden="true"
          />
          <Moon
            className={`absolute h-[1.2rem] w-[1.2rem] transition-transform motion-reduce:transition-none ${
              theme === "dark" ? "rotate-0 scale-100" : "rotate-90 scale-0"
            }`}
            aria-hidden="true"
          />
          <LaptopMinimalCheckIcon
            className={`absolute h-[1.2rem] w-[1.2rem] transition-transform motion-reduce:transition-none ${
              theme === "system" ? "rotate-0 scale-100" : "rotate-90 scale-0"
            }`}
            aria-hidden="true"
          />
          <span className="sr-only">Toggle theme</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onClick={() => setTheme("light")}
          className="min-h-[44px]"
        >
          <SunDim className="mr-2 h-4 w-4" aria-hidden="true" />
          <span>{language === "ar" ? dict.light.ar : dict.light.en}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => setTheme("dark")}
          className="min-h-[44px]"
        >
          <Moon className="mr-2 h-4 w-4" aria-hidden="true" />
          <span>{language === "ar" ? dict.dark.ar : dict.dark.en}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => setTheme("system")}
          className="min-h-[44px]"
        >
          <LaptopMinimalCheckIcon className="mr-2 h-4 w-4" aria-hidden="true" />
          <span>{language === "ar" ? dict.system.ar : dict.system.en}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
