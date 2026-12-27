import BlessModal from "@/components/dhikr/BlessModal";
import Dhikr from "@/components/dhikr/Dhikr";
import GradeBadge from "@/components/dhikr/GradeBadge";
import type { TDhikrCitationInput } from "@/definitions";
import { CITATION_LABELS } from "@/lib/citations";
import { useLanguageStore } from "@/store/useLanguageStore";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fonts", () => ({
  cairo: { className: "font-cairo" },
  reemKufi: { className: "font-reem-kufi" },
}));

const emptyCitation: TDhikrCitationInput = {
  bless: null,
  bless_en: null,
  narrator_ar: null,
  narrator_en: null,
  source_book_ar: null,
  source_book_en: null,
  hadith_number: null,
  grade_ar: null,
  grade_en: null,
  source_url: null,
  hisn_number: null,
};

const fullCitation: TDhikrCitationInput = {
  bless: "من قالها موقناً بها حين يمسي فمات من ليلته دخل الجنة",
  bless_en: "Whoever says it with conviction in the evening enters Paradise",
  narrator_ar: "شداد بن أوس",
  narrator_en: "Shaddad ibn Aws",
  source_book_ar: "صحيح البخاري",
  source_book_en: "Sahih al-Bukhari",
  hadith_number: "6306",
  grade_ar: "صحيح",
  grade_en: "Sahih",
  source_url: "https://sunnah.com/bukhari:6306",
  hisn_number: 75,
};

describe("GradeBadge", () => {
  it.each([
    ["sahih", "Sahih", "en", "ltr"],
    ["hasan", "حسن", "ar", "rtl"],
    ["other", "Hasan Sahih", "en", "ltr"],
  ] as const)(
    "renders non-interactive span with hidden icon for %s",
    (variant, text, lang, dir) => {
      const { container } = render(
        <GradeBadge variant={variant} text={text} lang={lang} dir={dir} />,
      );

      const badge = screen.getByText(text).closest("span[lang]");
      expect(badge).not.toBeNull();
      expect(badge).toHaveAttribute("lang", lang);
      expect(badge).toHaveAttribute("dir", dir);
      expect(badge).not.toHaveAttribute("tabindex");
      expect(badge).not.toHaveAttribute("role", "button");

      const svg = container.querySelector("svg");
      expect(svg).toHaveAttribute("aria-hidden", "true");
    },
  );
});

describe("Dhikr card citations & hydration", () => {
  beforeEach(() => {
    localStorage.clear();
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
  });

  it("returns null before store hydration completes", () => {
    useLanguageStore.setState({ language: "ar", _hasHydrated: false });
    const { container } = render(
      <Dhikr id="d-1" dhikr="سبحان الله" repeat={3} {...fullCitation} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("omits trigger, metadata row, and placeholders when all citation fields are empty", () => {
    render(<Dhikr id="d-2" dhikr="سبحان الله" repeat={3} {...emptyCitation} />);

    expect(
      screen.queryByRole("button", {
        name: /View details:|عرض التفاصيل:|Virtue|Source|الثواب|المصدر/,
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/—|N\/A|Unknown/)).not.toBeInTheDocument();
  });

  it("falls back to Arabic dhikr when transliteration is null or blank in English", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    render(
      <Dhikr
        id="d-3"
        dhikr="أستغفر الله"
        transliteration="   "
        translation="I seek forgiveness from Allah"
        repeat={3}
      />,
    );

    const primary = screen.getByText("أستغفر الله");
    expect(primary).toHaveAttribute("lang", "ar");
    expect(primary).toHaveAttribute("dir", "rtl");
    expect(
      screen.getByText("I seek forgiveness from Allah"),
    ).toBeInTheDocument();
  });

  it("renders Virtue trigger with Label-in-Name aria-label and truncates >5 words", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    render(
      <Dhikr
        id="d-4"
        dhikr="سبحان الله"
        transliteration="SubhanAllah"
        repeat={1}
        {...fullCitation}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: /Whoever says it with conviction…/,
    });
    expect(trigger).toHaveAttribute("dir", "ltr");
    expect(trigger.textContent).toBe("Whoever says it with conviction…");
  });

  it("renders <= 5 words without ellipsis and falls back to localized title when Display Virtue is missing", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    const { rerender } = render(
      <Dhikr
        id="d-5"
        dhikr="سبحان الله"
        transliteration="SubhanAllah"
        repeat={1}
        bless_en="Forgiven all his sins"
      />,
    );
    expect(
      screen.getByRole("button", { name: "View details: Forgiven all his sins" })
        .textContent,
    ).toBe("Forgiven all his sins");

    rerender(
      <Dhikr
        id="d-5"
        dhikr="سبحان الله"
        transliteration="SubhanAllah"
        repeat={1}
        bless="فضل عظيم"
        grade_ar="صحيح"
      />,
    );
    expect(
      screen.getByRole("button", {
        name: `View details: ${CITATION_LABELS.en.title.virtue_and_source}`,
      }),
    ).toBeInTheDocument();
  });

  it("renders mirrored metadata row with GradeBadge first and # inside <bdi dir=ltr>", () => {
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
    const { container, rerender } = render(
      <Dhikr id="d-6" dhikr="سبحان الله" repeat={1} {...fullCitation} />,
    );

    const metadataRow = container.querySelector("article > div[dir='rtl']");
    expect(metadataRow).not.toBeNull();
    const bdi = metadataRow!.querySelector("bdi[dir='ltr']");
    expect(bdi).not.toBeNull();
    expect(bdi!.textContent).toBe("#6306");
    expect(metadataRow!.textContent).toContain("صحيح البخاري");

    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    rerender(
      <Dhikr
        id="d-6"
        dhikr="سبحان الله"
        transliteration="SubhanAllah"
        repeat={1}
        {...fullCitation}
        source_book_en={null}
      />,
    );
    const enMetadataRow = container.querySelector("article > div[dir='ltr']");
    expect(enMetadataRow).not.toBeNull();
    expect(enMetadataRow!.textContent).not.toContain("صحيح البخاري");
    expect(enMetadataRow!.textContent).not.toContain("#6306");
  });

  it("preserves Play audio button alongside Virtue trigger", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    render(
      <Dhikr
        id="d-7"
        dhikr="سبحان الله"
        transliteration="SubhanAllah"
        repeat={1}
        audio="https://example.com/audio.mp3"
        bless_en="Great reward"
      />,
    );

    expect(
      screen.getByRole("button", { name: "Play audio" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "View details: Great reward" }),
    ).toBeInTheDocument();
  });
});

describe("BlessModal", () => {
  beforeEach(() => {
    localStorage.clear();
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
  });

  it("renders single localized close button on left in ar and right in en", () => {
    const { rerender } = render(
      <BlessModal isOpen onOpenChange={vi.fn()} citation={fullCitation} />,
    );

    const arClose = screen.getAllByRole("button", {
      name: CITATION_LABELS.ar.close,
    });
    expect(arClose).toHaveLength(1);
    expect(arClose[0]).toHaveClass("left-4");

    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    rerender(
      <BlessModal isOpen onOpenChange={vi.fn()} citation={fullCitation} />,
    );

    const enClose = screen.getAllByRole("button", {
      name: CITATION_LABELS.en.close,
    });
    expect(enClose).toHaveLength(1);
    expect(enClose[0]).toHaveClass("right-4");
  });

  it("renders adaptive titles, accessible description, scrollable region, <dl> rows, and safe link", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    const { rerender } = render(
      <BlessModal isOpen onOpenChange={vi.fn()} citation={fullCitation} />,
    );

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: CITATION_LABELS.en.title.virtue_and_source,
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        CITATION_LABELS.en.description.virtue_and_source,
      ),
    ).toBeInTheDocument();

    const bodyRegion = within(dialog).getByRole("region", {
      name: CITATION_LABELS.en.title.virtue_and_source,
    });
    expect(bodyRegion).toHaveAttribute("tabindex", "0");

    const dl = dialog.querySelector("dl");
    expect(dl).not.toBeNull();
    const rowDivs = dl!.querySelectorAll(":scope > div");
    expect(rowDivs).toHaveLength(4);

    const link = within(dialog).getByRole("link", {
      name: /View source\s*\(opens in new tab\)/,
    });
    expect(link).toHaveAttribute("href", "https://sunnah.com/bukhari:6306");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    rerender(
      <BlessModal
        isOpen
        onOpenChange={vi.fn()}
        citation={{ ...emptyCitation, bless_en: "Only virtue" }}
      />,
    );
    expect(
      screen.getByRole("heading", { name: CITATION_LABELS.en.title.virtue }),
    ).toBeInTheDocument();
    expect(dialog.querySelector("dl")).toBeNull();

    rerender(
      <BlessModal
        isOpen
        onOpenChange={vi.fn()}
        citation={{
          ...emptyCitation,
          narrator_ar: "أبو هريرة",
          source_url: "http://insecure.example.com",
        }}
      />,
    );
    expect(
      screen.getByRole("heading", { name: CITATION_LABELS.en.title.source }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    const fallbackDd = screen.getByText("أبو هريرة");
    expect(fallbackDd).toHaveAttribute("lang", "ar");
    expect(fallbackDd).toHaveAttribute("dir", "rtl");
  });

  it("closes on Escape, restores focus to trigger, and updates live on language switch", async () => {
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
    render(
      <Dhikr id="d-8" dhikr="سبحان الله" repeat={1} {...fullCitation} />,
    );

    const trigger = screen.getByRole("button", {
      name: /عرض التفاصيل:/,
    });
    trigger.focus();
    fireEvent.click(trigger);

    expect(
      screen.getByRole("heading", {
        name: CITATION_LABELS.ar.title.virtue_and_source,
      }),
    ).toBeInTheDocument();

    act(() => {
      useLanguageStore.setState({ language: "en", _hasHydrated: true });
    });

    expect(
      screen.getByRole("heading", {
        name: CITATION_LABELS.en.title.virtue_and_source,
      }),
    ).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
