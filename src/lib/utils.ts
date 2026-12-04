import { TLanguage } from "@/definitions"
import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Return a localized audio playback error message tailored to offline state.
 */
export function getOfflineAudioErrorMessage(language: TLanguage): string {
  const isOffline =
    typeof navigator !== "undefined" && navigator.onLine === false

  if (language === "ar") {
    return isOffline
      ? "الصوت غير متاح دون اتصال — شغّله مرة أثناء الاتصال لحفظه"
      : "تعذّر تشغيل الصوت"
  }

  return isOffline
    ? "Audio unavailable offline — play it once while online to save it"
    : "Unable to play audio"
}
