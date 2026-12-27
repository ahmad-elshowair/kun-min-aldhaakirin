import ChapterHeader from "@/components/chapters/ChapterHeader";
import DhikrList from "@/components/dhikr/DhikrList";
import { DhikrSkeleton } from "@/components/skeleton/DhikrSkeleton";
import { SITUATIONAL_CATEGORY_SLUGS } from "@/constants/chapters";
import { isDailyCategorySlug } from "@/lib/chapters";
import { getCachedCategories } from "@/lib/chapters-server";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";

export function generateStaticParams() {
  return SITUATIONAL_CATEGORY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  if (isDailyCategorySlug(slug)) {
    return { title: "Kun Min Aldhaakirin" };
  }

  const result = await getCachedCategories();
  if (!result.ok) {
    return { title: "Chapters — Kun Min Aldhaakirin" };
  }

  const category = result.data.find((item) => item.name === slug);
  if (!category) {
    return { title: "Chapter Not Found — Kun Min Aldhaakirin" };
  }

  return {
    title: `${category.title_en} — Kun Min Aldhaakirin`,
    description: `Verified adhkar for ${category.title_en} (${category.title_ar}).`,
  };
}

export default async function ChapterSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  if (isDailyCategorySlug(slug)) {
    permanentRedirect(`/${slug}`);
  }

  const result = await getCachedCategories();
  if (!result.ok) {
    throw new Error("CHAPTERS_LOAD_FAILED");
  }

  const category = result.data.find((item) => item.name === slug);
  if (!category) {
    notFound();
  }

  return (
    <section className="w-full lg:w-1/2 flex flex-col items-center justify-center flex-grow mt-20 lg:mb-10 mb-20">
      <ChapterHeader category={category} />
      <Suspense
        fallback={
          <section className="w-full px-5 flex flex-col gap-5">
            {[...Array(4)].map((_, index) => (
              <DhikrSkeleton key={index} />
            ))}
          </section>
        }
      >
        <DhikrList type={slug} emptyBackHref="/chapters" />
      </Suspense>
    </section>
  );
}
