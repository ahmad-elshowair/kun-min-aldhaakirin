import LanguageToggle from "@/components/LanguageToggle";
import Navbar from "@/components/Navbar";
import NavLinks from "@/components/NavLinks";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useLanguageStore } from "@/store/useLanguageStore";
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let mockPathname = "/";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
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

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    className,
  }: {
    src: string;
    alt: string;
    className?: string;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} />
  ),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));

describe("Navbar chrome & navigation links", () => {
  beforeEach(() => {
    mockPathname = "/";
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
  });

  it("renders 7 desktop links with lg:w-auto flex sizing and consistent visible labels", () => {
    const { container } = render(<Navbar />);
    const primaryNav = screen.getByRole("navigation", { name: "Primary" });
    const navList = within(primaryNav).getByRole("list");
    const links = within(navList).getAllByRole("link");

    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/",
      "/morning",
      "/evening",
      "/prayer",
      "/sleeping",
      "/chapters",
      "/finder",
    ]);

    for (const link of links) {
      expect(link.className).toContain("lg:w-auto");
      expect(link.className).toContain("lg:min-w-[44px]");
      expect(link.className).toContain("lg:whitespace-nowrap");
    }

    expect(container.innerHTML).not.toContain("opacity-0");
    expect(container.innerHTML).not.toContain("lg:opacity-0");
    expect(container.innerHTML).not.toContain("text-green-500");
    expect(container.innerHTML).not.toContain("text-yellow-500");
    expect(container.innerHTML).not.toContain("text-orange-500");
  });

  it("renders 2 compact mobile top quick links and bg-background/95 backing", () => {
    render(<Navbar />);
    const mobileNav = screen.getByRole("navigation", { name: "Quick links" });
    const quickLinks = within(mobileNav)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href") !== "/");

    expect(quickLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/chapters",
      "/finder",
    ]);
    for (const link of quickLinks) {
      expect(link.className).toContain("min-h-[44px]");
      expect(link.className).toContain("min-w-[44px]");
      expect(link.className).toContain("whitespace-nowrap");
    }

    expect(mobileNav.className).toContain("bg-background/95");
    expect(mobileNav.className).toContain("bg-navbar");

    const primaryNav = screen.getByRole("navigation", { name: "Primary" });
    expect(primaryNav.className).toContain("bg-background/95");
    expect(primaryNav.className).toContain("lg:bg-transparent");
  });

  it("localizes logo link accessible names and nav landmarks", () => {
    const { rerender } = render(<Navbar />);
    const homeLogosEn = screen.getAllByRole("link", {
      name: "Kun Min Aldhaakirin — Home",
    });
    expect(homeLogosEn.length).toBeGreaterThanOrEqual(1);

    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
    rerender(<Navbar />);

    expect(
      screen.getByRole("navigation", { name: "التنقل الرئيسي" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "روابط سريعة" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "كن من الذاكرين — الرئيسية" }).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("marks /chapters active via aria-current on /chapters and /chapters/[slug]", () => {
    mockPathname = "/chapters/anxiety";
    const { rerender } = render(
      <ul>
        <NavLinks />
      </ul>,
    );

    const chaptersLink = screen.getByRole("link", { name: "Chapters" });
    expect(chaptersLink).toHaveAttribute("aria-current", "page");
    expect(chaptersLink.className).toContain("text-translation-accent");

    mockPathname = "/chapters";
    rerender(
      <ul>
        <NavLinks />
      </ul>,
    );
    expect(screen.getByRole("link", { name: "Chapters" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("returns null before hydration in NavLinks and LanguageToggle", () => {
    useLanguageStore.setState({ language: "en", _hasHydrated: false });

    const { container: navContainer } = render(
      <ul>
        <NavLinks />
      </ul>,
    );
    expect(navContainer.querySelectorAll("a")).toHaveLength(0);

    const { container: langContainer } = render(<LanguageToggle />);
    const langSkeleton = langContainer.firstElementChild;
    expect(langSkeleton).not.toBeNull();
    expect(langSkeleton?.className).toContain("h-11");
    expect(langSkeleton?.className).toContain("w-11");

    const { container: themeContainer } = render(<ThemeToggle />);
    const themeSkeleton = themeContainer.firstElementChild;
    expect(themeSkeleton).not.toBeNull();
    expect(themeSkeleton?.className).toContain("h-11");
    expect(themeSkeleton?.className).toContain("w-11");
  });

  it("preserves h-11 w-11 target size and Toggle language sr-only text when hydrated", () => {
    render(
      <>
        <LanguageToggle />
        <ThemeToggle />
      </>,
    );

    const langButton = screen.getByRole("button", { name: /Toggle language/ });
    expect(langButton.className).toContain("h-11");
    expect(langButton.className).toContain("w-11");

    const themeButton = screen.getByRole("button", { name: "Toggle theme" });
    expect(themeButton.className).toContain("h-11");
    expect(themeButton.className).toContain("w-11");
  });
});
