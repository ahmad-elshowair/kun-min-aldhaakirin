import DhikrFinder from "@/components/finder/DhikrFinder";
import {
  FINDER_ERROR_MESSAGES,
  FINDER_UI_LABELS,
  QUICK_SITUATION_CHIPS,
} from "@/constants/dhikr-finder-ui";
import type { IFinderResponse, ISuggestionDhikr } from "@/definitions";
import { getNotice } from "@/lib/dhikr-finder/notices";
import { useLanguageStore } from "@/store/useLanguageStore";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetSearchParam = vi.fn<(name: string) => string | null>();
const mockDhikrProps = vi.fn<(props: ISuggestionDhikr) => void>();

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: mockGetSearchParam,
  }),
}));

vi.mock("@/lib/fonts", () => ({
  cairo: { className: "font-cairo" },
  reemKufi: { className: "font-reem-kufi" },
  geistMono: { className: "font-geist-mono" },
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

vi.mock("@/components/dhikr/Dhikr", () => ({
  default: (props: ISuggestionDhikr) => {
    mockDhikrProps(props);
    return (
      <article data-testid="dhikr-card" data-dhikr-id={props.id}>
        <span>{props.dhikr}</span>
      </article>
    );
  },
}));

const sampleDhikr: ISuggestionDhikr = {
  id: "0f3e8b2c-5c1d-4e7a-9b60-2d4c6a8e1f03",
  dhikr: "اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ",
  translation: "O Allah, I seek refuge in You from anxiety and sorrow.",
  transliteration: "Allahumma inni a'udhu bika minal-hammi wal-hazan",
  bless: "دعاء عند الهم والحزن",
  bless_en: "Supplication for anxiety and grief",
  repeat: 1,
  audio: null,
  hisn_number: 120,
  narrator_ar: "أنس بن مالك",
  narrator_en: "Anas ibn Malik",
  source_book_ar: "صحيح البخاري",
  source_book_en: "Sahih al-Bukhari",
  hadith_number: "6369",
  grade_ar: "صحيح",
  grade_en: "Sahih",
  source_url: "https://sunnah.com/bukhari:6369",
  categories_ar: ["أذكار الهم والحزن"],
  categories_en: ["Anxiety & Distress"],
};

const groundedResponse: IFinderResponse = {
  status: "ok",
  mode: "grounded",
  fallback: false,
  fallbackReason: null,
  replyLanguage: "en",
  notices: [],
  suggestions: [
    {
      rank: 1,
      reason: "Directly seeks refuge from anxiety and sorrow.",
      dhikr: sampleDhikr,
    },
  ],
};

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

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

describe("DhikrFinder UI", () => {
  const fetchSpy = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    fetchSpy.mockReset();
    mockGetSearchParam.mockReturnValue(null);
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    setOnline(true);
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalOnLineDescriptor) {
      Object.defineProperty(
        Navigator.prototype,
        "onLine",
        originalOnLineDescriptor,
      );
    }
    delete (navigator as { onLine?: boolean }).onLine;
  });

  it("renders neutral skeleton before hydration with no h1 flash", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: false });
    const { container } = render(<DhikrFinder />);

    expect(container.querySelector("h1")).toBeNull();
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
  });

  it("pre-fills ?q= once on mount without auto-submit and does not repopulate on Clear or language toggle", () => {
    mockGetSearchParam.mockReturnValue("I feel stressed");
    render(<DhikrFinder />);

    const input = screen.getByRole("searchbox");
    expect(input).toHaveValue("I feel stressed");
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: FINDER_UI_LABELS.en.clearLabel }),
    );
    expect(input).toHaveValue("");
    expect(document.activeElement).toBe(input);

    act(() => {
      useLanguageStore.setState({ language: "ar" });
    });
    expect(input).toHaveValue("");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps ?q= pre-fill safe when offline with no network call", () => {
    setOnline(false);
    mockGetSearchParam.mockReturnValue("travel dua");
    render(<DhikrFinder />);

    expect(screen.getByRole("searchbox")).toHaveValue("travel dua");
    expect(
      screen.getByText(FINDER_UI_LABELS.en.offlineNotice),
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("validates inline input with aria-invalid, description, and Unicode code-point counter", () => {
    render(<DhikrFinder />);

    const input = screen.getByRole("searchbox");
    const submit = screen.getByRole("button", {
      name: FINDER_UI_LABELS.en.submitLabel,
    });

    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.click(submit);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText(FINDER_UI_LABELS.en.validationEmptyOrShort),
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "12345" } });
    fireEvent.click(submit);
    expect(
      screen.getByText(FINDER_UI_LABELS.en.validationNoLetter),
    ).toBeInTheDocument();

    const emojiBoundary = "a" + "🤲".repeat(299);
    expect(Array.from(emojiBoundary).length).toBe(300);
    fireEvent.change(input, { target: { value: emojiBoundary } });
    expect(screen.getByText("300 / 300")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: emojiBoundary + "x" } });
    expect(screen.getByText("301 / 300")).toBeInTheDocument();
    fireEvent.click(submit);
    expect(
      screen.getByText(FINDER_UI_LABELS.en.validationTooLong),
    ).toBeInTheDocument();
  });

  it("submits grounded query, locks duplicate submissions, shows skeleton replacing stale results, and spreads dhikr verbatim", async () => {
    let resolveFirst!: (value: Response) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    render(<DhikrFinder />);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "I feel anxious" } });
    fireEvent.submit(input.closest("form")!);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const submitBtn = screen.getByRole("button", {
      name: FINDER_UI_LABELS.en.submittingLabel,
    });
    expect(submitBtn).toBeDisabled();
    expect(
      screen.getAllByText(FINDER_UI_LABELS.en.loadingLabel).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      FINDER_UI_LABELS.en.loadingLabel,
    );

    fireEvent.submit(input.closest("form")!);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst(mockJsonResponse(groundedResponse));
    });

    await waitFor(() => {
      expect(screen.getByTestId("dhikr-card")).toBeInTheDocument();
    });
    expect(
      screen.getByText(FINDER_UI_LABELS.en.groundingHeader),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Directly seeks refuge from anxiety and sorrow."),
    ).toHaveAttribute("dir", "ltr");
    expect(
      screen.getByText("Directly seeks refuge from anxiety and sorrow."),
    ).toHaveAttribute("lang", "en");
    expect(mockDhikrProps).toHaveBeenCalledWith(
      expect.objectContaining({
        id: sampleDhikr.id,
        dhikr: sampleDhikr.dhikr,
        hadith_number: "6369",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Showing 1 suggested dhikr based on your situation.",
    );

    // Second search replaces stale results with skeleton while loading
    let resolveSecond!: (value: Response) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[1].label.en }),
    );
    expect(screen.queryByTestId("dhikr-card")).not.toBeInTheDocument();
    expect(
      screen.getAllByText(FINDER_UI_LABELS.en.loadingLabel).length,
    ).toBeGreaterThanOrEqual(1);

    await act(async () => {
      resolveSecond(
        mockJsonResponse({
          ...groundedResponse,
          replyLanguage: "ar",
          suggestions: [
            {
              rank: 1,
              reason: "دعاء مناسب للسفر والحفظ",
              dhikr: sampleDhikr,
            },
          ],
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText("دعاء مناسب للسفر والحفظ")).toHaveAttribute(
        "dir",
        "rtl",
      );
    });
    expect(screen.getByText("دعاء مناسب للسفر والحفظ")).toHaveAttribute(
      "lang",
      "ar",
    );
  });

  it("renders all 6 quick-situation chips and auto-submits when tapped", async () => {
    fetchSpy.mockResolvedValueOnce(mockJsonResponse(groundedResponse));
    render(<DhikrFinder />);

    for (const chip of QUICK_SITUATION_CHIPS) {
      expect(
        screen.getByRole("button", { name: chip.label.en }),
      ).toBeInTheDocument();
    }

    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[0].label.en }),
    );
    expect(screen.getByRole("searchbox")).toHaveValue(
      QUICK_SITUATION_CHIPS[0].query.en,
    );
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("sorts notices deterministically, omits Reason on keyword_fallback, and re-renders notices on live language toggle", async () => {
    const mixedResponse: IFinderResponse = {
      status: "ok",
      mode: "keyword_fallback",
      fallback: true,
      fallbackReason: "timeout",
      replyLanguage: "en",
      notices: [
        getNotice("no_match", "en"),
        getNotice("keyword_fallback", "en"),
        getNotice("ruling_declined", "en"),
        getNotice("out_of_scope", "en"),
        getNotice("seek_support", "en"),
      ],
      suggestions: [
        {
          rank: 1,
          reason: null,
          dhikr: sampleDhikr,
        },
      ],
    };
    fetchSpy.mockResolvedValueOnce(mockJsonResponse(mixedResponse));

    render(<DhikrFinder />);
    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[0].label.en }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("dhikr-card")).toBeInTheDocument();
    });

    const expectedOrder = [
      getNotice("seek_support", "en").text,
      getNotice("out_of_scope", "en").text,
      getNotice("ruling_declined", "en").text,
      getNotice("keyword_fallback", "en").text,
      getNotice("no_match", "en").text,
    ];
    const bodyText = document.body.textContent ?? "";
    let prevIndex = -1;
    for (const noticeText of expectedOrder) {
      const idx = bodyText.indexOf(noticeText);
      expect(idx).toBeGreaterThan(prevIndex);
      prevIndex = idx;
    }

    expect(
      screen.queryByText(FINDER_UI_LABELS.en.reasonLabel),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(FINDER_UI_LABELS.en.groundingHeader),
    ).not.toBeInTheDocument();

    act(() => {
      useLanguageStore.setState({ language: "ar" });
    });

    expect(
      screen.getByText(getNotice("seek_support", "ar").text),
    ).toBeInTheDocument();
    expect(
      screen.getByText(getNotice("keyword_fallback", "ar").text),
    ).toBeInTheDocument();
    expect(
      screen.getByText(getNotice("ruling_declined", "ar").text),
    ).toBeInTheDocument();
    expect(
      screen.getByText(getNotice("out_of_scope", "ar").text),
    ).toBeInTheDocument();
    expect(
      screen.getByText(getNotice("no_match", "ar").text),
    ).toBeInTheDocument();
  });

  it("announces combined keyword_fallback + no_match cleanly", async () => {
    fetchSpy.mockResolvedValueOnce(
      mockJsonResponse({
        status: "no_match",
        mode: "keyword_fallback",
        fallback: true,
        fallbackReason: "provider_error",
        replyLanguage: "en",
        notices: [
          getNotice("keyword_fallback", "en"),
          getNotice("no_match", "en"),
        ],
        suggestions: [],
      } satisfies IFinderResponse),
    );

    render(<DhikrFinder />);
    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[0].label.en }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(getNotice("keyword_fallback", "en").text),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(getNotice("no_match", "en").text),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Smart matching is unavailable. No matching adhkar found. Try different words or browse chapters.",
    );
  });

  it.each([
    {
      code: "invalid_input",
      status: 400,
      expected: FINDER_ERROR_MESSAGES.invalid_input.en,
    },
    {
      code: "payload_too_large",
      status: 413,
      expected: FINDER_ERROR_MESSAGES.payload_too_large.en,
    },
    {
      code: "rate_limited",
      status: 429,
      expected: FINDER_ERROR_MESSAGES.rate_limited.en,
    },
    {
      code: "service_unavailable",
      status: 503,
      expected: FINDER_ERROR_MESSAGES.service_unavailable.en,
    },
    {
      code: "forbidden_origin",
      status: 403,
      expected: FINDER_ERROR_MESSAGES.retryable_error.en,
    },
    {
      code: "method_not_allowed",
      status: 405,
      expected: FINDER_ERROR_MESSAGES.retryable_error.en,
    },
    {
      code: "unsupported_media_type",
      status: 415,
      expected: FINDER_ERROR_MESSAGES.retryable_error.en,
    },
    {
      code: "internal_error",
      status: 500,
      expected: FINDER_ERROR_MESSAGES.retryable_error.en,
    },
  ])(
    "renders calm plain-language recovery for $code without leaking raw error text",
    async ({ code, status, expected }) => {
      fetchSpy.mockResolvedValueOnce(
        mockJsonResponse(
          { error: { code, message: "SECRET_INTERNAL_STACK_TRACE" } },
          status,
        ),
      );

      render(<DhikrFinder />);
      fireEvent.click(
        screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[0].label.en }),
      );

      await waitFor(() => {
        expect(screen.getAllByText(expected).length).toBeGreaterThanOrEqual(1);
      });
      expect(
        screen.queryByText(/SECRET_INTERNAL_STACK_TRACE/),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(new RegExp(String(status)))).not.toBeInTheDocument();
    },
  );

  it("preserves prior Suggestions when a subsequent request fails offline and clears offline notice on reconnect keeping input", async () => {
    fetchSpy.mockResolvedValueOnce(mockJsonResponse(groundedResponse));
    render(<DhikrFinder />);

    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[0].label.en }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("dhikr-card")).toBeInTheDocument();
    });

    fetchSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[1].label.en }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(FINDER_UI_LABELS.en.offlineNotice),
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("dhikr-card")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue(
      QUICK_SITUATION_CHIPS[1].query.en,
    );

    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => {
      expect(
        screen.queryByText(FINDER_UI_LABELS.en.offlineNotice),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole("searchbox")).toHaveValue(
      QUICK_SITUATION_CHIPS[1].query.en,
    );
    expect(screen.getByTestId("dhikr-card")).toBeInTheDocument();
  });

  it("shows idle guidance with a Browse Chapters link before searching", () => {
    render(<DhikrFinder />);

    expect(screen.getByText(FINDER_UI_LABELS.en.idleHint)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: FINDER_UI_LABELS.en.browseChapters }),
    ).toHaveAttribute("href", "/chapters");
  });

  it("renders visible rank indicator for grounded and keyword_fallback suggestions", async () => {
    fetchSpy.mockResolvedValueOnce(mockJsonResponse(groundedResponse));
    const { rerender } = render(<DhikrFinder />);

    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[0].label.en }),
    );
    await waitFor(() => {
      expect(screen.getByText("#1")).toBeInTheDocument();
    });

    fetchSpy.mockResolvedValueOnce(
      mockJsonResponse({
        status: "ok",
        mode: "keyword_fallback",
        fallback: true,
        fallbackReason: "provider_error",
        replyLanguage: "en",
        notices: [getNotice("keyword_fallback", "en")],
        suggestions: [{ rank: 1, reason: null, dhikr: sampleDhikr }],
      } satisfies IFinderResponse),
    );
    rerender(<DhikrFinder />);
    fireEvent.click(
      screen.getByRole("button", { name: QUICK_SITUATION_CHIPS[1].label.en }),
    );
    await waitFor(() => {
      expect(
        screen.getByText(getNotice("keyword_fallback", "en").text),
      ).toBeInTheDocument();
    });
    expect(screen.getByText("#1")).toBeInTheDocument();
    expect(
      screen.queryByText(FINDER_UI_LABELS.en.reasonLabel),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(FINDER_UI_LABELS.en.groundingHeader),
    ).not.toBeInTheDocument();
  });

  it.each([
    {
      status: "out_of_scope" as const,
      noticeCode: "out_of_scope" as const,
    },
    {
      status: "no_match" as const,
      noticeCode: "no_match" as const,
    },
  ])(
    "renders rephrase and Browse Chapters actions on $status banners",
    async ({ status, noticeCode }) => {
      fetchSpy.mockResolvedValueOnce(
        mockJsonResponse({
          status,
          mode: "grounded",
          fallback: false,
          fallbackReason: null,
          replyLanguage: "en",
          notices: [getNotice(noticeCode, "en")],
          suggestions: [],
        } satisfies IFinderResponse),
      );

      render(<DhikrFinder />);
      const input = screen.getByRole("searchbox");
      fireEvent.change(input, { target: { value: "test situation" } });
      fireEvent.submit(input.closest("form")!);

      await waitFor(() => {
        expect(
          screen.getByRole("button", {
            name: FINDER_UI_LABELS.en.rephraseLabel,
          }),
        ).toBeInTheDocument();
      });
      expect(
        screen.getByRole("link", { name: FINDER_UI_LABELS.en.browseChapters }),
      ).toHaveAttribute("href", "/chapters");

      fireEvent.click(
        screen.getByRole("button", {
          name: FINDER_UI_LABELS.en.rephraseLabel,
        }),
      );
      expect(input).toHaveValue("");
      expect(document.activeElement).toBe(input);
    },
  );

  it("links /chapters and all 4 daily-routine routes in the offline notice", () => {
    setOnline(false);
    render(<DhikrFinder />);

    for (const href of [
      "/chapters",
      "/morning",
      "/evening",
      "/prayer",
      "/sleeping",
    ]) {
      expect(
        document.querySelector(`a[href="${href}"]`),
        `Missing offline link: ${href}`,
      ).not.toBeNull();
    }
  });

  it("renders bottom-anchored composer with grounding disclaimer and displays submitted prompt bubble", async () => {
    fetchSpy.mockResolvedValueOnce(mockJsonResponse(groundedResponse));
    const { container } = render(<DhikrFinder />);

    const searchLandmark = container.querySelector("search");
    expect(searchLandmark).not.toBeNull();
    const composerDock = searchLandmark!.closest("div.fixed");
    expect(composerDock).not.toBeNull();
    expect(composerDock).toHaveClass("bottom-[68px]", "lg:bottom-0");
    expect(
      screen.getByText(FINDER_UI_LABELS.en.groundingDisclaimer),
    ).toBeInTheDocument();

    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "I feel anxious today" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByTestId("dhikr-card")).toBeInTheDocument();
    });
    expect(screen.getByText("I feel anxious today")).toBeInTheDocument();

    act(() => {
      useLanguageStore.setState({ language: "ar" });
    });
    expect(
      screen.getByText(FINDER_UI_LABELS.ar.groundingDisclaimer),
    ).toBeInTheDocument();

    const resetBtn = screen.getByRole("button", {
      name: FINDER_UI_LABELS.ar.newSearchLabel,
    });
    fireEvent.click(resetBtn);

    expect(screen.queryByTestId("dhikr-card")).not.toBeInTheDocument();
    expect(
      screen.queryByText("I feel anxious today"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(
      screen.queryByRole("button", {
        name: FINDER_UI_LABELS.ar.newSearchLabel,
      }),
    ).not.toBeInTheDocument();
  });
});
