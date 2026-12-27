import ErrorBoundary from "@/app/error";
import DhikrList from "@/components/dhikr/DhikrList";
import { CITATION_LABELS } from "@/lib/citations";
import { useLanguageStore } from "@/store/useLanguageStore";
import type { IDhikrV2 } from "@/definitions";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFetchAdhkarByTypeV2 = vi.fn();
const mockFetchAzkarByType = vi.fn();
const mockRefresh = vi.fn();

vi.mock("@/actions", () => ({
  fetchAdhkarByTypeV2: (...args: unknown[]) => mockFetchAdhkarByTypeV2(...args),
  fetchAzkarByType: (...args: unknown[]) => mockFetchAzkarByType(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}));

vi.mock("@/lib/fonts", () => ({
  cairo: { className: "font-cairo" },
  reemKufi: { className: "font-reem-kufi" },
}));

vi.mock("@/components/dhikr/Dhikr", () => ({
  default: ({ id, dhikr }: { id: string; dhikr: string }) => (
    <div data-testid="dhikr-item" data-id={id}>
      {dhikr}
    </div>
  ),
}));

const sampleRows: IDhikrV2[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    dhikr: "أصبحنا وأصبح الملك لله",
    translation: "We have reached the morning...",
    transliteration: "Asbahna wa asbahal-mulku lillah",
    bless: "فضل الذكر",
    bless_en: "Virtue of dhikr",
    repeat: 1,
    audio: null,
    narrator_ar: "أبو هريرة",
    narrator_en: "Abu Hurairah",
    source_book_ar: "صحيح مسلم",
    source_book_en: "Sahih Muslim",
    hadith_number: "2723",
    grade_ar: "صحيح",
    grade_en: "Sahih",
    source_url: "https://sunnah.com/muslim:2723",
    hisn_number: 75,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    dhikr: "اللهم بك أصبحنا",
    translation: null,
    transliteration: null,
    bless: null,
    bless_en: null,
    repeat: 1,
    audio: null,
    narrator_ar: null,
    narrator_en: null,
    source_book_ar: null,
    source_book_en: null,
    hadith_number: null,
    grade_ar: null,
    grade_en: null,
    source_url: null,
    hisn_number: null,
  },
];

describe("DhikrList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
  });

  it("calls fetchAdhkarByTypeV2 (not v1) for morning, evening, prayer, and sleep -> sleeping", async () => {
    mockFetchAdhkarByTypeV2.mockResolvedValue({ ok: true, data: sampleRows });

    await DhikrList({ type: "morning" });
    await DhikrList({ type: "evening" });
    await DhikrList({ type: "prayer" });
    await DhikrList({ type: "sleep" });

    expect(mockFetchAzkarByType).not.toHaveBeenCalled();
    expect(mockFetchAdhkarByTypeV2).toHaveBeenNthCalledWith(1, "morning");
    expect(mockFetchAdhkarByTypeV2).toHaveBeenNthCalledWith(2, "evening");
    expect(mockFetchAdhkarByTypeV2).toHaveBeenNthCalledWith(3, "prayer");
    expect(mockFetchAdhkarByTypeV2).toHaveBeenNthCalledWith(4, "sleeping");
  });

  it("preserves exact row order and id keys", async () => {
    mockFetchAdhkarByTypeV2.mockResolvedValue({ ok: true, data: sampleRows });

    const element = await DhikrList({ type: "morning" });
    render(element);

    const items = screen.getAllByTestId("dhikr-item");
    expect(items.map((el) => el.getAttribute("data-id"))).toEqual([
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ]);
  });

  it("throws sanitized ADHKAR_LOAD_FAILED without leaking raw error details", async () => {
    mockFetchAdhkarByTypeV2.mockResolvedValue({
      ok: false,
      error: {
        kind: "data_source_failure",
        operation: "fetchAdhkarByTypeV2",
        message: "SECRET_SUPABASE_INTERNAL_ERROR",
      },
    });

    await expect(DhikrList({ type: "morning" })).rejects.toThrow(
      "ADHKAR_LOAD_FAILED",
    );
  });

  it("passes situational slugs directly through and preserves emptyBackHref link", async () => {
    mockFetchAdhkarByTypeV2.mockResolvedValue({ ok: true, data: [] });

    const element = await DhikrList({
      type: "anxiety",
      emptyBackHref: "/chapters",
    });
    expect(mockFetchAdhkarByTypeV2).toHaveBeenCalledWith("anxiety");

    render(element);
    expect(
      screen.getByRole("link", { name: CITATION_LABELS.ar.empty.backToChapters }),
    ).toHaveAttribute("href", "/chapters");
  });

  it("renders localized DhikrEmptyState when data is empty", async () => {
    mockFetchAdhkarByTypeV2.mockResolvedValue({ ok: true, data: [] });

    const arElement = await DhikrList({ type: "morning" });
    const { rerender } = render(arElement);
    expect(screen.getByText(CITATION_LABELS.ar.empty.adhkar)).toBeInTheDocument();

    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    rerender(await DhikrList({ type: "morning" }));
    expect(screen.getByText(CITATION_LABELS.en.empty.adhkar)).toBeInTheDocument();
  });
});

describe("app/error.tsx", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders calm Arabic recovery UI without leaking error.message and retries via router.refresh + reset", () => {
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
    const reset = vi.fn();

    render(
      <ErrorBoundary
        error={new Error("RAW_POSTGRES_CREDENTIALS_LEAK")}
        reset={reset}
      />,
    );

    expect(
      screen.getByRole("heading", { name: CITATION_LABELS.ar.error.heading }),
    ).toBeInTheDocument();
    expect(screen.getByText(CITATION_LABELS.ar.error.body)).toBeInTheDocument();
    expect(
      screen.queryByText(/RAW_POSTGRES_CREDENTIALS_LEAK/),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: CITATION_LABELS.ar.error.retry }),
    );
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("renders calm English recovery UI when language is en", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    const reset = vi.fn();

    render(<ErrorBoundary error={new Error("RAW_ERROR")} reset={reset} />);

    expect(
      screen.getByRole("heading", { name: CITATION_LABELS.en.error.heading }),
    ).toBeInTheDocument();
    expect(screen.getByText(CITATION_LABELS.en.error.body)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: CITATION_LABELS.en.error.retry }),
    ).toBeInTheDocument();
  });
});
