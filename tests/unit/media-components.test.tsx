import AudioPlayer from "@/components/dhikr/AudioPlayer";
import Dhikr from "@/components/dhikr/Dhikr";
import HomeVideo from "@/components/HomeVideo";
import OfflineContent from "@/components/OfflineContent";
import { useLanguageStore } from "@/store/useLanguageStore";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fonts", () => ({
  cairo: { className: "font-cairo" },
  reemKufi: { className: "font-reem-kufi" },
  geistSans: { variable: "--font-geist-sans" },
  geistMono: { variable: "--font-geist-mono" },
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

const originalLocation = window.location;
const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  "onLine",
);

describe("Offline media & fallback UI components", () => {
  beforeEach(() => {
    localStorage.clear();
    useLanguageStore.setState({ language: "en", _hasHydrated: true });
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
    if (originalOnLineDescriptor) {
      Object.defineProperty(
        Navigator.prototype,
        "onLine",
        originalOnLineDescriptor,
      );
    }
    delete (navigator as { onLine?: boolean }).onLine;
  });

  it("Dhikr sets crossOrigin/preload, shows offline alert on play rejection, and keeps Play button state", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(
      new DOMException("Offline", "NotSupportedError"),
    );

    const { container } = render(
      <Dhikr
        id="dhikr-1"
        dhikr="سبحان الله"
        transliteration="SubhanAllah"
        translation="Glory be to Allah"
        repeat={3}
        audio="https://tbjhrsvkudeopmkhsiqh.supabase.co/storage/v1/object/public/kun-min-aldhaakirin/audios/6-.mp3"
      />,
    );

    const audio = container.querySelector("audio");
    expect(audio).toHaveAttribute("crossorigin", "anonymous");
    expect(audio).toHaveAttribute("preload", "none");

    const playButton = screen.getByRole("button", { name: "Play audio" });
    fireEvent.click(playButton);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Audio unavailable offline",
      );
    });

    expect(
      screen.queryByRole("button", { name: "Pause audio" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Play audio" }),
    ).toBeInTheDocument();
  });

  it("AudioPlayer sets crossOrigin/preload and renders offline alert on play rejection", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(
      new DOMException("Offline", "NotSupportedError"),
    );

    const { container } = render(
      <AudioPlayer
        url="https://tbjhrsvkudeopmkhsiqh.supabase.co/storage/v1/object/public/kun-min-aldhaakirin/audios/mornings/Morning%20Adhkar.mp3"
        title="Listen All"
      />,
    );

    const audio = container.querySelector("audio");
    expect(audio).toHaveAttribute("crossorigin", "anonymous");
    expect(audio).toHaveAttribute("preload", "none");

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Audio unavailable offline",
      );
    });
  });

  it("HomeVideo displays bilingual fallback card with adhkar links on video error", () => {
    const { container } = render(<HomeVideo />);
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video).toHaveAttribute("crossorigin", "anonymous");
    expect(video).toHaveAttribute("preload", "metadata");
    expect(video).toHaveAttribute("poster", "/images/home-video-poster.png");
    expect(video).toHaveAttribute("width", "3600");
    expect(video).toHaveAttribute("height", "2030");
    expect(video?.className).toContain("aspect-[3600/2030]");

    fireEvent.error(video!);

    expect(
      screen.getByRole("heading", { name: "Intro video unavailable offline" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Morning" })).toHaveAttribute(
      "href",
      "/morning",
    );
    expect(screen.getByRole("link", { name: "Evening" })).toHaveAttribute(
      "href",
      "/evening",
    );
    expect(screen.getByRole("link", { name: "Prayer" })).toHaveAttribute(
      "href",
      "/prayer",
    );
    expect(screen.getByRole("link", { name: "Sleeping" })).toHaveAttribute(
      "href",
      "/sleeping",
    );
    expect(screen.getByRole("link", { name: "Chapters" })).toHaveAttribute(
      "href",
      "/chapters",
    );
    expect(container.innerHTML).not.toContain("text-orange-500");
  });

  it("OfflineContent reloads on Try Again click and window online event, and links all offline routes with AA tokens", () => {
    const reloadSpy = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, reload: reloadSpy },
    });

    const { container } = render(<OfflineContent />);

    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("link", { name: "Morning" })).toHaveAttribute(
      "href",
      "/morning",
    );
    expect(screen.getByRole("link", { name: "Evening" })).toHaveAttribute(
      "href",
      "/evening",
    );
    expect(screen.getByRole("link", { name: "Prayer" })).toHaveAttribute(
      "href",
      "/prayer",
    );
    expect(screen.getByRole("link", { name: "Sleeping" })).toHaveAttribute(
      "href",
      "/sleeping",
    );
    expect(screen.getByRole("link", { name: "Chapters" })).toHaveAttribute(
      "href",
      "/chapters",
    );
    expect(container.innerHTML).not.toContain("text-orange-500");
    expect(container.innerHTML).not.toContain("bg-green-600");

    const retryButton = screen.getByRole("button", { name: "Try Again" });
    expect(retryButton.className).toContain("min-h-[44px]");
    expect(retryButton.className).toContain("bg-[#15803D]");
    fireEvent.click(retryButton);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("online"));
    expect(reloadSpy).toHaveBeenCalledTimes(2);
  });
});
