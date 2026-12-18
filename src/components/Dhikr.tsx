"use client";
import BlessModal from "@/components/BlessModal";
import DhikrCounter from "@/components/DhikrCounter";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/store/useLanguageStore";
import { cairo } from "@/lib/fonts";
import { getOfflineAudioErrorMessage } from "@/lib/utils";
import { FC, useRef, useState } from "react";
import { FaPause, FaPlay } from "react-icons/fa6";
import { TDhikrCitationInput, TDhikrV2 } from "@/definitions";

type TDhikrProps = Pick<TDhikrV2, "id" | "dhikr" | "repeat"> & {
  translation?: string | null;
  transliteration?: string | null;
  audio?: string | null;
} & Partial<TDhikrCitationInput>;

// ── DHIKR ─────────────────────────────────────────────
const Dhikr: FC<TDhikrProps> = ({
  id,
  dhikr,
  translation,
  transliteration,
  repeat,
  bless,
  audio,
}) => {
  const { language, _hasHydrated } = useLanguageStore();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  if (!_hasHydrated) return null;

  const handleAudioToggle = async () => {
    const audioEl = audioRef.current;
    if (!audioEl) return;

    if (!audioEl.paused) {
      audioEl.pause();
      return;
    }

    setAudioError(null);
    try {
      await audioEl.play();
    } catch {
      setIsPlaying(false);
      setAudioError(getOfflineAudioErrorMessage(language));
    }
  };

  const truncateBless = (text: string) => {
    if (!text) return "";
    const words = text.split(" ");
    if (words.length <= 5) return text;
    if (language === "ar") return `... ${words.slice(0, 5).join(" ")}`;
    else return `${words.slice(0, 5).join(" ")} ...`;
  };

  return (
    <article className="p-4 neumorphic rounded-[33px] flex flex-col gap-5 flex-grow">
      <p
        className={`${cairo.className} font-bold text-orange-400 ${
          language === "ar" && "text-right"
        }`}
      >
        {language === "ar" ? dhikr : transliteration}
      </p>
      {language === "en" && (
        <p
          className={`${cairo.className} text-sm text-green-500 font-semibold`}
        >
          {translation}
        </p>
      )}
      <div className="flex items-center justify-between">
        {audio && (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={isPlaying ? "Pause audio" : "Play audio"}
              className="w-10 h-10 rounded-lg hover:bg-orange-100"
              onClick={handleAudioToggle}
            >
              {isPlaying ? (
                <FaPause
                  style={{ width: "32px", height: "32px" }}
                  className="text-orange-400"
                />
              ) : (
                <FaPlay
                  style={{ width: "32px", height: "32px" }}
                  className="text-orange-400"
                />
              )}
            </Button>
            <audio
              ref={audioRef}
              src={audio}
              crossOrigin="anonymous"
              preload="none"
              onPlay={() => {
                setIsPlaying(true);
                setAudioError(null);
              }}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              onError={() => {
                setIsPlaying(false);
                setAudioError(getOfflineAudioErrorMessage(language));
              }}
            />
          </>
        )}
        {bless && language === "ar" && (
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            aria-label="View full blessing"
            className={`${cairo.className} text-xs text-right text-muted-foreground cursor-pointer hover:text-orange-400`}
          >
            {truncateBless(bless)}
          </button>
        )}
      </div>
      {audioError && (
        <p role="alert" className="text-xs text-destructive">
          {audioError}
        </p>
      )}
      <DhikrCounter dhikrId={id} maxCount={repeat} />

      <BlessModal
        isOpen={isModalOpen}
        onOpenChange={setIsModalOpen}
        bless={bless || ""}
      />
    </article>
  );
};

export default Dhikr;
