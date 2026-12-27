"use client";

import BlessModal from "@/components/dhikr/BlessModal";
import DhikrCounter from "@/components/dhikr/DhikrCounter";
import GradeBadge from "@/components/dhikr/GradeBadge";
import { Button } from "@/components/ui/button";
import { IDhikrV2, type TDhikrCitationInput } from "@/definitions";
import { normalizeOptionalText, resolveDhikrCitation } from "@/lib/citations";
import { cairo } from "@/lib/fonts";
import { cn, getOfflineAudioErrorMessage } from "@/lib/utils";
import { useLanguageStore } from "@/store/useLanguageStore";
import { BookOpen } from "lucide-react";
import { FC, useRef, useState } from "react";
import { FaPause, FaPlay } from "react-icons/fa6";

// ───── DHIKR CARD ──────────────────────────────

type TDhikrProps = Pick<IDhikrV2, "id" | "dhikr" | "repeat"> & {
  translation?: string | null;
  transliteration?: string | null;
  audio?: string | null;
} & Partial<TDhikrCitationInput>;

const Dhikr: FC<TDhikrProps> = ({
  id,
  dhikr,
  translation,
  transliteration,
  repeat,
  bless,
  bless_en,
  audio,
  narrator_ar,
  narrator_en,
  source_book_ar,
  source_book_en,
  hadith_number,
  grade_ar,
  grade_en,
  source_url,
  hisn_number,
}) => {
  const { language, _hasHydrated } = useLanguageStore();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  if (!_hasHydrated) return null;

  const isRtl = language === "ar";

  const citationInput: TDhikrCitationInput = {
    bless: bless ?? null,
    bless_en: bless_en ?? null,
    narrator_ar: narrator_ar ?? null,
    narrator_en: narrator_en ?? null,
    source_book_ar: source_book_ar ?? null,
    source_book_en: source_book_en ?? null,
    hadith_number: hadith_number ?? null,
    grade_ar: grade_ar ?? null,
    grade_en: grade_en ?? null,
    source_url: source_url ?? null,
    hisn_number: hisn_number ?? null,
  };

  const citation = resolveDhikrCitation(citationInput, language);
  const normalizedTransliteration = normalizeOptionalText(transliteration);
  const normalizedTranslation = normalizeOptionalText(translation);
  const showArabicPrimary = isRtl || !normalizedTransliteration;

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

  return (
    <article className="p-4 neumorphic rounded-[33px] flex flex-col gap-5 flex-grow">
      <p
        lang={showArabicPrimary ? "ar" : undefined}
        dir={showArabicPrimary ? "rtl" : "ltr"}
        className={cn(
          cairo.className,
          "font-bold text-dhikr-accent leading-[1.9]",
          showArabicPrimary && "text-right",
        )}
      >
        {showArabicPrimary ? dhikr : normalizedTransliteration}
      </p>

      {language === "en" && normalizedTranslation && (
        <p
          className={cn(
            cairo.className,
            "text-sm text-translation-accent font-semibold leading-relaxed",
          )}
        >
          {normalizedTranslation}
        </p>
      )}

      {(audio || citation.hasDialogContent) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {audio && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={isPlaying ? "Pause audio" : "Play audio"}
                className="min-h-[44px] min-w-[44px] rounded-lg hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring focus-visible:ring-0"
                onClick={handleAudioToggle}
              >
                {isPlaying ? (
                  <FaPause
                    aria-hidden="true"
                    style={{ width: "32px", height: "32px" }}
                    className="text-dhikr-accent"
                  />
                ) : (
                  <FaPlay
                    aria-hidden="true"
                    style={{ width: "32px", height: "32px" }}
                    className="text-dhikr-accent"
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

          {citation.hasDialogContent && citation.cardTriggerLabel && (
            <button
              ref={triggerRef}
              type="button"
              dir={isRtl ? "rtl" : "ltr"}
              onClick={() => setIsModalOpen(true)}
              aria-label={citation.cardTriggerAriaLabel ?? undefined}
              className={cn(
                cairo.className,
                isRtl ? "mr-auto" : "ml-auto",
                "whitespace-normal text-start max-w-full break-words min-h-[44px] min-w-[44px] inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-dhikr-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
              )}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{citation.cardTriggerLabel}</span>
            </button>
          )}
        </div>
      )}

      {citation.hasCardMetadataRow && (
        <div
          dir={isRtl ? "rtl" : "ltr"}
          className="flex flex-wrap items-center gap-2"
        >
          {citation.grade && (
            <GradeBadge
              variant={citation.grade.variant}
              text={citation.grade.text}
              lang={citation.grade.lang}
              dir={citation.grade.dir}
            />
          )}
          {citation.cardSource && (
            <span className="text-xs font-medium text-muted-foreground">
              {citation.cardSource.book}
              {citation.cardSource.hadithNumber && (
                <>
                  {" "}
                  <bdi dir="ltr" className="font-mono tabular-nums">
                    #{citation.cardSource.hadithNumber}
                  </bdi>
                </>
              )}
            </span>
          )}
        </div>
      )}

      {audioError && (
        <p role="alert" className="text-xs text-[#991B1B] dark:text-[#FCA5A5]">
          {audioError}
        </p>
      )}

      <DhikrCounter dhikrId={id} maxCount={repeat} />

      {citation.hasDialogContent && (
        <BlessModal
          isOpen={isModalOpen}
          onOpenChange={setIsModalOpen}
          citation={citationInput}
          triggerRef={triggerRef}
        />
      )}
    </article>
  );
};

export default Dhikr;
