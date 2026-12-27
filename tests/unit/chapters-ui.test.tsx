import ChapterNotFound from "@/app/chapters/[slug]/not-found";
import ErrorBoundary from "@/app/error";
import ChapterHeader from "@/components/chapters/ChapterHeader";
import ChaptersDirectory from "@/components/chapters/ChaptersDirectory";
import type { ICategorySummary } from "@/definitions";
import { CITATION_LABELS } from "@/lib/citations";
import { useLanguageStore } from "@/store/useLanguageStore";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}));

vi.mock("@/lib/fonts", () => ({
  cairo: { className: "font-cairo" },
  reemKufi: { className: "font-reem-kufi" },
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const sampleCategories: ICategorySummary[] = [
  {
    name: "morning",
    title_ar: "أذكار الصباح",
    title_en: "Morning Adhkar",
    is_daily_routine: true,
    dhikr_count: 29,
  },
  {
    name: "evening",
    title_ar: "أذكار المساء",
    title_en: "Evening Adhkar",
    is_daily_routine: true,
    dhikr_count: 28,
  },
  {
    name: "prayer",
    title_ar: "أذكار الصلاة",
    title_en: "Prayer Adhkar",
    is_daily_routine: true,
    dhikr_count: 12,
  },
  {
    name: "sleeping",
    title_ar: "أذكار النوم",
    title_en: "Sleeping Adhkar",
    is_daily_routine: true,
    dhikr_count: 11,
  },
  {
    name: "anxiety",
    title_ar: "أذكار الهم والحزن",
    title_en: "Anxiety & Distress",
    is_daily_routine: false,
    dhikr_count: 5,
  },
  {
    name: "travel",
    title_ar: "أذكار السفر",
    title_en: "Travel",
    is_daily_routine: false,
    dhikr_count: 4,
  },
  {
    name: "anger",
    title_ar: "أذكار الغضب",
    title_en: "Anger",
    is_daily_routine: false,
    dhikr_count: 4,
  },
  {
    name: "illness",
    title_ar: "أذكار المرض والعيادة",
    title_en: "Illness & Healing",
    is_daily_routine: false,
    dhikr_count: 4,
  },
  {
    name: "rain",
    title_ar: "أذكار المطر",
    title_en: "Rain & Weather",
    is_daily_routine: false,
    dhikr_count: 4,
  },
  {
    name: "mosque",
    title_ar: "أذكار المسجد",
    title_en: "Entering & Leaving Mosque",
    is_daily_routine: false,
    dhikr_count: 4,
  },
  {
    name: "waking_up",
    title_ar: "أذكار الاستيقاظ",
    title_en: "Waking Up",
    is_daily_routine: false,
    dhikr_count: 4,
  },
  {
    name: "protection",
    title_ar: "أذكار الحماية والاستعاذة",
    title_en: "Protection & Refuge",
    is_daily_routine: false,
    dhikr_count: 4,
  },
];

const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  "onLine",
);

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => value,
  });
}

describe("ChaptersDirectory, ChapterHeader, not-found, and CHAPTERS_LOAD_FAILED", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    setOnline(true);
  });

  afterEach(() => {
    if (originalOnLineDescriptor) {
      Object.defineProperty(
        Navigator.prototype,
        "onLine",
        originalOnLineDescriptor,
      );
    }
    delete (navigator as { onLine?: boolean }).onLine;
  });

  it("renders 4 Daily + 8 Situational stacked sections with a single h1 and no tabs", () => {
    render(<ChaptersDirectory categories={sampleCategories} />);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();

    const dailyRegion = screen.getByRole("region", { name: "Daily Routines" });
    const situationalRegion = screen.getByRole("region", {
      name: "Situational Chapters",
    });

    expect(within(dailyRegion).getAllByRole("link")).toHaveLength(4);
    expect(within(situationalRegion).getAllByRole("link")).toHaveLength(8);
    expect(
      within(dailyRegion).getByRole("link", { name: /Morning Adhkar/ }),
    ).toHaveAttribute("href", "/morning");
    expect(
      within(situationalRegion).getByRole("link", {
        name: /Anxiety & Distress/,
      }),
    ).toHaveAttribute("href", "/chapters/anxiety");
  });

  it("filters instantly with normalized bilingual queries and shows 0-match Clear + online Finder bridge", () => {
    render(<ChaptersDirectory categories={sampleCategories} />);
    const input = screen.getByRole("searchbox");

    fireEvent.change(input, { target: { value: "سفر" } });
    expect(screen.getByRole("link", { name: /Travel/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Morning Adhkar/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Showing 1 chapter.");

    fireEvent.change(input, { target: { value: "xyznotfound" } });
    expect(screen.getByRole("status")).toHaveTextContent(
      "No chapters match your filter.",
    );
    expect(
      screen.getByRole("link", { name: /Try Dhikr Finder/ }),
    ).toHaveAttribute("href", "/finder?q=xyznotfound");

    fireEvent.click(screen.getAllByRole("button", { name: "Clear filter" })[1]!);
    expect(input).toHaveValue("");
    expect(document.activeElement).toBe(input);
  });

  it("hides the /finder?q= bridge when offline", () => {
    setOnline(false);
    render(<ChaptersDirectory categories={sampleCategories} />);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "xyznotfound" },
    });

    expect(
      screen.queryByRole("link", { name: /Try Dhikr Finder/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Clear filter" }),
    ).toHaveLength(2);
  });

  it("returns neutral loading skeleton before hydration in ChaptersDirectory, ChapterHeader, and not-found", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: false });

    const { container: dirContainer } = render(
      <ChaptersDirectory categories={sampleCategories} />,
    );
    expect(dirContainer.querySelector("h1")).toBeNull();

    const { container: headerContainer } = render(
      <ChapterHeader category={sampleCategories[4]} />,
    );
    expect(headerContainer.querySelector("h1")).toBeNull();

    const { container: notFoundContainer } = render(<ChapterNotFound />);
    expect(notFoundContainer.querySelector("h1")).toBeNull();
  });

  it("renders ChapterHeader with single h1, back link, count, and situational tag", () => {
    render(<ChapterHeader category={sampleCategories[4]} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Anxiety & Distress" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Back to Chapters/ }),
    ).toHaveAttribute("href", "/chapters");
    expect(screen.getByText(/5 adhkar/)).toHaveAttribute("dir", "ltr");
    expect(screen.getByText("Situational")).toBeInTheDocument();
  });

  it("sets dir=rtl on Arabic adhkar count labels so the number precedes the word", () => {
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
    render(<ChaptersDirectory categories={[sampleCategories[0]]} />);
    expect(screen.getByText("29 ذكراً")).toHaveAttribute("dir", "rtl");
    expect(screen.queryByText("Morning Adhkar")).not.toBeInTheDocument();

    render(<ChapterHeader category={sampleCategories[0]} />);
    for (const el of screen.getAllByText("29 ذكراً")) {
      expect(el).toHaveAttribute("dir", "rtl");
    }
  });

  it("shows only the active language title on chapter cards", () => {
    render(<ChaptersDirectory categories={[sampleCategories[0]]} />);
    expect(screen.getByText("Morning Adhkar")).toBeInTheDocument();
    expect(screen.queryByText("أذكار الصباح")).not.toBeInTheDocument();
  });

  it("renders bilingual not-found recovery card with >= 44px links and focus ring", () => {
    render(<ChapterNotFound />);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const chaptersLink = screen.getByRole("link", { name: "Chapters" });
    const finderLink = screen.getByRole("link", { name: "Dhikr Finder" });
    const homeLink = screen.getByRole("link", { name: "Home" });

    expect(chaptersLink).toHaveAttribute("href", "/chapters");
    expect(finderLink).toHaveAttribute("href", "/finder");
    expect(homeLink).toHaveAttribute("href", "/");

    for (const link of [chaptersLink, finderLink, homeLink]) {
      expect(link.className).toContain("min-h-[44px]");
      expect(link.className).toContain("focus-visible:outline-focus-ring");
    }
  });

  it("renders localized chaptersError copy when error.message is CHAPTERS_LOAD_FAILED", () => {
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
    render(
      <ErrorBoundary
        error={new Error("CHAPTERS_LOAD_FAILED")}
        reset={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", {
        name: CITATION_LABELS.ar.chaptersError.heading,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(CITATION_LABELS.ar.chaptersError.body),
    ).toBeInTheDocument();
  });
});
