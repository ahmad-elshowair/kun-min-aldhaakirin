import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const ROUTES = ["/morning", "/evening", "/prayer", "/sleeping"] as const;

async function setLanguageAndTheme(
  page: Page,
  language: "ar" | "en",
  theme: "light" | "dark",
) {
  await page.addInitScript(
    ({ lang, mode }) => {
      localStorage.setItem(
        "kun-min-aldhaakirin-language",
        JSON.stringify({ state: { language: lang }, version: 0 }),
      );
      localStorage.setItem("theme", mode);
    },
    { lang: language, mode: theme },
  );
}

test.describe("Hadith citations UI, RTL/LTR & WCAG 2.2 AA", () => {
  test("zero hydration warnings and zero horizontal overflow at 375px and 200% zoom across all 4 routes", async ({
    page,
  }) => {
    const hydrationErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") {
        const text = msg.text();
        if (/hydration|did not match/i.test(text)) {
          hydrationErrors.push(text);
        }
      }
    });
    page.on("pageerror", (err) => {
      if (/hydration|did not match/i.test(err.message)) {
        hydrationErrors.push(err.message);
      }
    });

    for (const lang of ["ar", "en"] as const) {
      await setLanguageAndTheme(page, lang, "light");

      for (const viewport of [
        { width: 375, height: 812 },
        { width: 640, height: 480 },
      ]) {
        await page.setViewportSize(viewport);
        for (const route of ROUTES) {
          await page.goto(route);
          await expect(page.locator("article").first()).toBeVisible();

          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(
            overflow.scrollWidth,
            `Horizontal overflow on ${route} (${lang}, ${viewport.width}px)`,
          ).toBeLessThanOrEqual(overflow.innerWidth);
        }
      }
    }

    expect(hydrationErrors).toEqual([]);
  });

  test("interactive citation controls meet 44x44px minimum and keyboard dialog traps focus & restores on Escape", async ({
    page,
  }) => {
    await setLanguageAndTheme(page, "ar", "light");
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/morning");

    const trigger = page
      .locator(
        'button[aria-label^="عرض التفاصيل:"], button[aria-label^="View details:"]',
      )
      .first();
    await expect(trigger).toBeVisible();

    const triggerBox = await trigger.boundingBox();
    expect(triggerBox).not.toBeNull();
    expect(triggerBox!.width).toBeGreaterThanOrEqual(44);
    expect(triggerBox!.height).toBeGreaterThanOrEqual(44);

    await trigger.focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const closeBtn = dialog.getByRole("button", { name: /إغلاق|Close/ });
    await expect(closeBtn).toBeVisible();
    await expect
      .poll(async () => {
        const box = await closeBtn.boundingBox();
        return box ? Math.min(box.width, box.height) : 0;
      })
      .toBeGreaterThanOrEqual(44);

    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      const activeInsideDialog = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return Boolean(dlg && dlg.contains(document.activeElement));
      });
      expect(activeInsideDialog).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("disables dialog animations under prefers-reduced-motion: reduce", async ({
    page,
  }) => {
    await setLanguageAndTheme(page, "en", "light");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/morning");

    const trigger = page.locator('button[aria-label^="View details:"]').first();
    await expect(trigger).toBeVisible();
    await trigger.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const animations = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]');
      const overlay = document.querySelector(
        '[data-state="open"].fixed.inset-0',
      );
      return {
        dialogAnimation: dlg ? getComputedStyle(dlg).animationName : null,
        overlayAnimation: overlay
          ? getComputedStyle(overlay).animationName
          : null,
      };
    });

    expect(animations.dialogAnimation).toBe("none");
    expect(animations.overlayAnimation).toBe("none");
  });

  for (const lang of ["ar", "en"] as const) {
    for (const theme of ["light", "dark"] as const) {
      test(`passes scoped WCAG 2.2 AA axe audit on /morning (${lang}, ${theme})`, async ({
        page,
      }) => {
        await setLanguageAndTheme(page, lang, theme);
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto("/morning");

        const trigger = page
          .locator(
            'button[aria-label^="عرض التفاصيل:"], button[aria-label^="View details:"]',
          )
          .first();
        await expect(trigger).toBeVisible();
        await trigger.click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await dialog.evaluate(async (el) => {
          const animations = el.getAnimations({ subtree: true });
          return Promise.all(animations.map((a) => a.finished));
        });

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .include("article")
          .include('[role="dialog"]')
          .exclude('[aria-label^="Dhikr counter:"]')
          .analyze();

        expect(results.violations).toEqual([]);
      });
    }
  }
});
