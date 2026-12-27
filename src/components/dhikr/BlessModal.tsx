"use client";

import GradeBadge from "@/components/dhikr/GradeBadge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TDhikrCitationInput } from "@/definitions";
import { CITATION_LABELS, resolveDhikrCitation } from "@/lib/citations";
import { cairo, reemKufi } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/store/useLanguageStore";
import { ExternalLink, X } from "lucide-react";
import type { RefObject } from "react";

// ───── BLESS & CITATION MODAL ──────────────────────────────

export interface BlessModalProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  citation: TDhikrCitationInput;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

const BlessModal = ({
  isOpen,
  onOpenChange,
  citation,
  triggerRef,
}: BlessModalProps) => {
  const { language, _hasHydrated } = useLanguageStore();

  if (!_hasHydrated) return null;

  const resolved = resolveDhikrCitation(citation, language);
  if (!resolved.hasDialogContent) return null;

  const isRtl = language === "ar";
  const labels = CITATION_LABELS[language];

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        hideDefaultClose
        dir={isRtl ? "rtl" : "ltr"}
        onCloseAutoFocus={(event) => {
          if (triggerRef?.current) {
            event.preventDefault();
            triggerRef.current.focus({ preventScroll: true });
          }
        }}
        className="w-[calc(100vw-2rem)] max-w-md max-h-[85vh] flex flex-col gap-0 overflow-hidden rounded-2xl sm:rounded-2xl bg-card text-card-foreground p-0"
      >
        <div className="shrink-0 relative px-6 pt-6 pb-4 pe-16">
          <DialogHeader className="text-start space-y-2">
            <DialogTitle
              className={cn(reemKufi.className, "text-lg text-dhikr-accent")}
            >
              {resolved.dialogTitle}
            </DialogTitle>
            {resolved.grade && (
              <div>
                <GradeBadge
                  variant={resolved.grade.variant}
                  text={resolved.grade.text}
                  lang={resolved.grade.lang}
                  dir={resolved.grade.dir}
                />
              </div>
            )}
            <DialogDescription className="sr-only">
              {resolved.dialogDescription}
            </DialogDescription>
          </DialogHeader>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={labels.close}
              className={cn(
                "absolute top-4 h-11 w-11 rounded-xl bg-muted/60 hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring focus-visible:ring-0",
                isRtl ? "left-4" : "right-4",
              )}
            >
              <X className="h-5 w-5 text-dhikr-accent" aria-hidden="true" />
            </Button>
          </DialogClose>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label={resolved.dialogTitle ?? undefined}
          className="flex-1 overflow-y-auto overflow-x-hidden px-6 pb-6 space-y-4 break-words focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus-ring"
        >
          {resolved.virtue && (
            <div className="rounded-xl border-s-[3px] border-dhikr-accent bg-[#9A3412]/[0.06] dark:bg-[#FDBA74]/10 px-4 py-3.5">
              <p
                lang={resolved.virtue.lang}
                dir={resolved.virtue.dir}
                className={cn(
                  cairo.className,
                  "text-sm sm:text-[15px] font-medium leading-relaxed",
                )}
              >
                {resolved.virtue.text}
              </p>
            </div>
          )}

          {resolved.hasCitationSection && (
            <dl className="grid grid-cols-2 gap-3 text-xs">
              {resolved.narrator && (
                <div className="col-span-2 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5">
                  <dt className="mb-0.5 text-muted-foreground">
                    {labels.row.narrator}
                  </dt>
                  <dd
                    lang={resolved.narrator.lang}
                    dir={resolved.narrator.dir}
                    className="text-sm font-semibold"
                  >
                    {resolved.narrator.text}
                  </dd>
                </div>
              )}

              {resolved.sourceBook && (
                <div
                  className={cn(
                    "rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5",
                    !resolved.hadithNumber && "col-span-2",
                  )}
                >
                  <dt className="mb-0.5 text-muted-foreground">
                    {labels.row.book}
                  </dt>
                  <dd
                    lang={resolved.sourceBook.lang}
                    dir={resolved.sourceBook.dir}
                    className="text-sm font-semibold"
                  >
                    {resolved.sourceBook.text}
                  </dd>
                </div>
              )}

              {resolved.hadithNumber && (
                <div
                  className={cn(
                    "rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5",
                    !resolved.sourceBook && "col-span-2",
                  )}
                >
                  <dt className="mb-0.5 text-muted-foreground">
                    {labels.row.hadithNumber}
                  </dt>
                  <dd className="text-sm font-semibold">
                    <bdi dir="ltr" className="font-mono tabular-nums">
                      {resolved.hadithNumber}
                    </bdi>
                  </dd>
                </div>
              )}

              {resolved.hisnNumber && (
                <div className="col-span-2 flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-3.5 py-2">
                  <dt className="text-muted-foreground">
                    {labels.row.hisnNumber}
                  </dt>
                  <dd className="text-sm font-semibold">
                    <bdi dir="ltr" className="font-mono tabular-nums">
                      {resolved.hisnNumber}
                    </bdi>
                  </dd>
                </div>
              )}
            </dl>
          )}

          {resolved.sourceUrl && (
            <div className="pt-1">
              <a
                href={resolved.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-semibold text-translation-accent transition-opacity hover:opacity-90 dark:border-emerald-800 dark:bg-emerald-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <span>{labels.link.viewSource}</span>
                <ExternalLink
                  className="h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span className="sr-only">{labels.link.newTabSuffix}</span>
              </a>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default BlessModal;
