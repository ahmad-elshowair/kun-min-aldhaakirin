import DhikrFinder, { FinderShellFallback } from "@/components/finder/DhikrFinder";
import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: "Dhikr Finder — Kun Min Aldhaakirin",
  description:
    "Describe your situation to find verified adhkar and supplications in Arabic and English.",
};

export default function FinderPage() {
  return (
    <Suspense fallback={<FinderShellFallback />}>
      <DhikrFinder />
    </Suspense>
  );
}
