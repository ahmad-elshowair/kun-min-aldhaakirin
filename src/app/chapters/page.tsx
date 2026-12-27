import ChaptersDirectory from "@/components/chapters/ChaptersDirectory";
import { getCachedCategories } from "@/lib/chapters-server";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Chapters — Kun Min Aldhaakirin",
  description:
    "Browse daily routines and situational adhkar chapters in Arabic and English.",
};

export default async function ChaptersPage() {
  const result = await getCachedCategories();

  if (!result.ok) {
    throw new Error("CHAPTERS_LOAD_FAILED");
  }

  return <ChaptersDirectory categories={result.data} />;
}
