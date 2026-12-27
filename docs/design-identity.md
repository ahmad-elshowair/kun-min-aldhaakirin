# Kun Min Aldhaakirin (كن من الذاكرين) — Design Identity & v2 Product Foundations

> **Version:** `1.0` · **Status:** Working specification (`Extracted` v1 baseline + `Proposed` v2 extensions) · **Date:** `2026-12-13`
> **PDF Edition:** [design-identity.pdf](./design-identity.pdf)
> **Applies to:** `kun-min-aldhaakirin` Web PWA (Daily Adhkar, Hadith Citations, *Hisn al-Muslim* Chapters, and Grounded AI Situational Dhikr Finder)

---

## 1. Source & Authority

This document is the single visual and interaction source of truth for **Kun Min Aldhaakirin (كن من الذاكرين)** across `v2` UI specifications (`SPEC-003` and `SPEC-006`).

- **Extracted Baseline:** Inspected directly from the `v1.0.0` codebase on `2026-12-13`:
  - [src/app/globals.css](../src/app/globals.css) — CSS custom properties (`--background`, `--neumorphic-*`, `--card`, `--muted-foreground`, `--radius`), `.bg-gradient`, `.bg-navbar`, `.neumorphic`
  - [tailwind.config.ts](../tailwind.config.ts) — HSL token mapping, `darkMode: ["class"]`, `borderRadius` scale
  - [src/lib/fonts.ts](../src/lib/fonts.ts) — `Geist`, `Geist_Mono`, `Reem_Kufi`, `Cairo`
  - [src/components/Navbar.tsx](../src/components/Navbar.tsx), [src/components/Dhikr.tsx](../src/components/Dhikr.tsx), [src/components/BlessModal.tsx](../src/components/BlessModal.tsx) — layout, hydration guards, Radix Dialog, RTL/LTR patterns
  - [public/site.webmanifest](../public/site.webmanifest) & `public/images/` — PWA manifest, `theme_color`, localized brand marks
- **Authority Rule:** Values labeled **Extracted** reflect shipped `v1.0.0` code. Values labeled **Proposed (`v2`)** extend the system for Hadith citations, *Hisn al-Muslim* chapters, and the Grounded AI Dhikr Finder while fixing measured WCAG contrast gaps in light mode.

---

## 2. Identity Principles

The visual identity pairs **serene mint-emerald neutrals** (`#F1F8F5`) and **soft tactile neumorphic cards** in light mode with **deep slate-charcoal** (`#1C1C22`) in dark mode, warmed by **amber/gold remembrance accents** and **emerald growth tones**.

1. **Make Arabic dhikr reading effortless first.** Never sacrifice line height, diacritic (*tashkeel*) legibility, or RTL alignment for decorative clutter.
2. **Respect strict RTL (`ar`) / LTR (`en`) parity.** Every layout, directional margin, modal close button, and badge alignment mirrors cleanly without hydration flicker (`_hasHydrated` guard).
3. **Separate AI guidance from verified scripture.** In the Situational Dhikr Finder, AI-generated summaries/explanations MUST be visually distinct from verbatim retrieved Hadith/dhikr cards and their source citations.
4. **Never rely on color alone for trust or status.** Authenticity grades (*Sahih*, *Hasan*), offline states, and keyword-fallback notices always pair semantic color with an icon and explicit bilingual text label.
5. **Preserve calm, offline-first reliability.** Keep decorative motion restrained, honor `prefers-reduced-motion`, and ensure cached chapters remain readable even when AI search is offline.

---

## 3. Logo & Brand Assets

### Extracted Assets

| Asset Path | Treatment | Usage |
| :--- | :--- | :--- |
| `public/images/arabic-logo.png` | Arabic calligraphic wordmark (*كن من الذاكرين*) | Default / `language === "ar"` header logo (mobile & desktop) |
| `public/images/english-logo.png` | English wordmark (*Kun Min Aldhaakirin*) | `language === "en"` header logo (mobile & desktop) |
| `public/icons/icon-192.png` | 192×192 maskable PWA app icon | `site.webmanifest` & install prompt |
| `public/icons/icon-512.png` | 512×512 maskable PWA app icon | `site.webmanifest` & splash screen |

### Usage & Sizing Rules
- **Explicit Dimensions Required:** Always render Next.js `<Image unoptimized>` logos with explicit bounded classes — **never** `w-full h-full` inside an unsized `<Link>`:
  - Mobile navbar: `width={50} height={50}` with `className="w-[50px] h-[50px] object-contain"`
  - Desktop navbar: `width={75} height={70}` with `className="w-[75px] h-[70px] object-contain"`
- **Clear Space:** Maintain at least `8px` (`0.5rem`) padding around header logos and avoid overlaying text or badges on top of the mark.
- **Do Not:** Stretch, skew, apply drop shadows/filters over the PNG wordmark, or omit the `alt="logo"` / localized label.

---

## 4. Color System — Extracted Baseline & Proposed `v2` Tokens

### A. Surface & Text Tokens (Light & Dark)

| Semantic Token | Light (Hex / HSL) | Dark (Hex / HSL) | Status | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--background` (Canvas) | `#F1F8F5` (`150 30% 96%`) | `#1C1C22` (`240 10% 12%`) | Extracted | Main page canvas |
| `--card` / `--popover` | `#FFFFFF` (`0 0% 100%`) | `#1C1C22` (`240 10% 12%`) | Extracted | Dialogs, popovers, dropdowns |
| `--neumorphic-light` | `#FFFFFF` (`0 0% 100%`) | `#25252D` (`240 10% 16%`) | Extracted | Top-left neumorphic highlight |
| `--neumorphic-dark` | `#D4D4D4` (`0 0% 83%`) | `#121217` (`240 10% 8%`) | Extracted | Bottom-right neumorphic shadow |
| `--secondary` / `--muted` | `#F4F4F5` (`240 4.8% 95.9%`) | `#27272A` (`240 3.7% 15.9%`) | Extracted | Subtle containers, chip rests |
| `--border` / `--input` | `#E4E4E7` (`240 5.9% 90%`) | `#27272A` (`240 3.7% 15.9%`) | Extracted | Hairline dividers & control borders |
| `--foreground` (Primary Text) | `#09090B` (`240 10% 3.9%`) | `#FAFAFA` (`0 0% 98%`) | Extracted | Primary headings & body copy |
| `--muted-foreground` (Accessible) | `#52525B` (`240 5% 34%`) *(was `#71717A`)* | `#A1A1AA` (`240 5% 64.9%`) | Proposed / Extracted | Metadata, narrator subtitles, labels |
| `--dhikr-accent` (Primary Reading Accent) | `#9A3412` | `#FDBA74` | Proposed (`v2`) | Arabic dhikr text & warm accent icons *(replaces `#FB923C` on light)* |
| `--translation-accent` (Emerald Reading) | `#166534` | `#4ADE80` | Proposed (`v2`) | English translation & virtue emphasis *(replaces `#22C55E` on light)* |
| `--brand-primary` (Action Fill) | `#15803D` (`#16A34A` manifest) | `#16A34A` | Proposed / Extracted | Primary CTA buttons (`#FFFFFF` text) |
| `--focus-ring` | `#15803D` | `#4ADE80` | Proposed (`v2`) | `2px` visible keyboard focus outline |

### B. Semantic Status & Hadith Grade Pairs (`v2` Proposed)

Every status or Hadith grade badge MUST combine its surface tint, accessible text, border, icon, and explicit bilingual text.

| Semantic Role | Light (Text / Fill / Border) | Dark (Text / Fill / Border) | Usage |
| :--- | :--- | :--- | :--- |
| **Sahih (Authentic)** | `#166534` on `#DCFCE7` · `#86EFAC` | `#86EFAC` on `#052E16` · `#166534` | Verified *Sahih* Hadith grade badge |
| **Hasan (Good)** | `#1E40AF` on `#DBEAFE` · `#93C5FD` | `#93C5FD` on `#172554` · `#1E40AF` | Verified *Hasan* Hadith grade badge |
| **Warning / Offline / Fallback** | `#92400E` on `#FEF3C7` · `#FCD34D` | `#FDE68A` on `#451A03` · `#92400E` | Offline notice & keyword-only AI fallback banner |
| **Danger / Refusal / Error** | `#991B1B` on `#FEE2E2` · `#FCA5A5` | `#FCA5A5` on `#450A0A` · `#991B1B` | Audio playback error, out-of-scope AI refusal |

### C. Ambient Gradients (`Extracted`)
- **`.bg-gradient` / `.bg-navbar`:** Soft translucent emerald-to-amber wash (`from-green-500/10 via-yellow-500/10 to-green-500/10`, dark `300/10` & `200/10`). Reserve for navigation chrome and atmospheric page backdrops — never inside dense reading blocks.

---

## 5. Accessibility & Contrast Evidence (WCAG 2.2 AA)

Target **WCAG 2.2 AA** across all `v2` components (`>= 4.5:1` normal text, `>= 3:1` large text and essential UI boundaries).

| Token Pair | Foreground / Background | Calculated sRGB Ratio | Status |
| :--- | :--- | :---: | :--- |
| Light primary text on canvas | `#09090B` / `#F1F8F5` | **18.46:1** | ✅ Pass (AAA) |
| Light muted text *(Proposed fix)* | `#52525B` / `#F1F8F5` | **7.17:1** *(up from 4.48:1)* | ✅ Pass (AAA) |
| Light Dhikr accent *(Proposed fix)* | `#9A3412` / `#F1F8F5` | **6.78:1** *(up from 2.10:1 `#FB923C`)* | ✅ Pass (AA/AAA) |
| Light Emerald translation *(Proposed fix)* | `#166534` / `#F1F8F5` | **6.62:1** *(up from 2.11:1 `#22C55E`)* | ✅ Pass (AA/AAA) |
| Light Primary CTA button | `#FFFFFF` / `#15803D` | **5.02:1** | ✅ Pass (AA) |
| Dark primary text on canvas | `#FAFAFA` / `#1C1C22` | **16.24:1** | ✅ Pass (AAA) |
| Dark muted text on canvas | `#A1A1AA` / `#1C1C22` | **6.62:1** | ✅ Pass (AA) |
| Dark Dhikr accent on canvas | `#FDBA74` / `#1C1C22` | **10.05:1** | ✅ Pass (AAA) |
| Dark Emerald translation on canvas | `#4ADE80` / `#1C1C22` | **9.73:1** | ✅ Pass (AAA) |
| *Sahih* badge (Light / Dark) | `#166534`/`#DCFCE7` · `#86EFAC`/`#052E16` | **6.49:1** / **10.62:1** | ✅ Pass |
| *Hasan* badge (Light / Dark) | `#1E40AF`/`#DBEAFE` · `#93C5FD`/`#172554` | **7.15:1** / **8.15:1** | ✅ Pass |
| Offline / Fallback (Light / Dark) | `#92400E`/`#FEF3C7` · `#FDE68A`/`#451A03` | **6.37:1** / **12.03:1** | ✅ Pass |
| Error / Refusal (Light / Dark) | `#991B1B`/`#FEE2E2` · `#FCA5A5`/`#450A0A` | **6.80:1** / **8.51:1** | ✅ Pass |

### Non-Color Accessibility Rules
- **375px Minimum Width Floor:** Test every page, card, modal, and search bar at `375px` width with zero horizontal overflow.
- **Touch Targets:** Minimum `44 × 44px` (`h-11` / `min-h-[44px]`) for mobile controls, counter taps, chip filters, and modal close triggers.
- **Keyboard & Focus:** Visible `focus-visible` ring (`outline: 2px solid var(--focus-ring); outline-offset: 2px`); Esc closes Radix Dialogs with focus restored to trigger; ARIA live regions (`role="status"` / `aria-live="polite"`) announce AI search results and fallback states.

---

## 6. Bilingual Typography Scale

### Font Families (`Extracted` from [src/lib/fonts.ts](../src/lib/fonts.ts))
- **`Cairo` (`--font-cairo`):** Primary Arabic & bilingual UI/dhikr font (`subsets: ["latin", "arabic"]`).
- **`Reem Kufi` (`--font-reem-kufi`):** Display headings, navigation links, and modal/chapter titles.
- **`Geist` (`--font-geist-sans`):** English UI copy, AI summaries, and form labels.
- **`Geist Mono` (`--font-geist-mono`):** Tabular counters (`33 / 33`), Hadith numbers, and *Hisn* references.

### Type Scale (`Proposed` Standard for `v2`)

| Role | Font Family | Size / Line-Height | Weight | Notes |
| :--- | :--- | :--- | :---: | :--- |
| **Page Title** | `Reem Kufi` / `Cairo` | `28–32px` / `1.3` | `700` | Chapter & Finder headings |
| **Arabic Dhikr Body** | `Cairo` | `18–20px` / `1.9` | `700` | Generous line-height prevents *tashkeel* clipping |
| **English Translation / Transliteration** | `Cairo` / `Geist` | `15–16px` / `1.65` | `500–600` | Left-aligned in LTR; max `65ch` measure |
| **AI Guidance Summary** | `Cairo` / `Geist` | `15–16px` / `1.65` | `400` | Distinct from bold Arabic dhikr text |
| **UI Control / Input** | `Geist` / `Cairo` | `16px` / `1.5` | `500` | `>= 16px` prevents iOS Safari input zoom |
| **Citation / Grade / Metadata** | `Geist` / `Geist Mono` | `12–13px` / `1.5` | `500` | `tabular-nums` for Hadith & *Hisn* numbers |

---

## 7. Spacing, Shape, Neumorphic Surfaces & Motion

- **Spacing Foundation (4px grid):** `4, 8, 12, 16, 20, 24, 32, 40, 48, 64px`.
  - Card internal padding: `16px` (`p-4`) compact mobile / `20–24px` desktop.
  - Stack gap between dhikr cards: `20px` (`gap-5`).
  - Navbar clearance on content pages: `mt-20` top, `mb-20 lg:mb-10` bottom.
- **Border Radius Scale:**
  - **`.neumorphic` Dhikr Card (`Extracted`):** `rounded-[33px]` (signature soft card silhouette).
  - **Controls / Inputs / Alerts (`Proposed`):** `8px` (`--radius`: `0.5rem`) to `12px` (`0.75rem`).
  - **Modals (`BlessModal`):** `16px–20px` (`rounded-2xl`).
  - **Grade Badges & Situation Chips:** `9999px` (`rounded-full`) for compact pill tags only.
- **Elevation:** `.neumorphic` uses subtle dual shadows (`5px 5px 5px hsl(var(--neumorphic-dark)), -5px -5px 5px hsl(var(--neumorphic-light))`) + `1px` muted border. Avoid stacking heavy shadows inside modals or dense lists.
- **Motion:** Keep interaction transitions fast (`120ms` feedback, `180ms` hover/controls, `240ms` dialog/panel); wrap any non-trivial transitions with `motion-reduce:transition-none` (`prefers-reduced-motion`).

---

## 8. Core `v2` Component Contracts

1. **Dhikr Card (`Dhikr.tsx`):**
   - *Anatomy:* Arabic dhikr (or transliteration + translation in `en`) → audio play/pause button + blessing trigger + optional compact citation pill → interactive `DhikrCounter`.
   - *States:* Audio loading/playing/paused/offline-error (`role="alert"`); counter active vs completed (`33/33`); graceful omission when optional `v2` citation fields are `null`.
2. **Hadith Grade & Source Badge (`SPEC-003`):**
   - *Anatomy:* Semantic pill (`Sahih` / `Hasan` / scholarly grade) + compact source label (e.g., *Al-Bukhari #6306*).
   - *Contract:* Static `<span>` (never looks like a clickable button); maps unknown/ungraded strings to a neutral border badge rather than crashing.
3. **`BlessModal` Citation Dialog (`SPEC-003`):**
   - *Anatomy:* Radix `Dialog` (`max-w-md`, `p-6`, `16px` mobile clearance) → Header (`الثواب والمصدر` / `Virtue & Source`) + RTL/LTR-flipped Close button (`left-4` in `ar`, `right-4` in `en`) → Virtue (`bless` / `bless_en`) → Structured Metadata Grid (Narrator, Source Book, Hadith #, Grade Badge, *Hisn* #) → Verified `https://` external source link (`target="_blank" rel="noopener noreferrer"`).
   - *Fallback:* When citation columns are `null`, cleanly render only the virtue section without empty placeholder rows.
4. **AI Situational Search Bar & Situation Chips (`SPEC-006`):**
   - *Anatomy:* `<search>` landmark with visible label, `16px` input (`type="search"`), Clear button (`×`), Submit button (`min-h-[44px]`), and horizontal wrap of bilingual quick-situation chips (e.g., *Anxiety & Worry / الهم والحزن*, *Travel / السفر*, *Anger / الغضب*).
   - *States:* Idle → Loading (labeled skeleton, submit locked with `aria-busy`) → Grounded Result (`role="status"` announcement + brief AI note visually framed above cited DB `Dhikr` cards) → Out-of-Scope Refusal banner → Keyword-Fallback notice (`Warning` style) → Offline notice (disables live AI request while keeping cached chapters clickable).
5. **Chapter Card (`Hisn al-Muslim` Directory — `SPEC-006`):**
   - *Anatomy:* Bilingual title (`title_ar` / `title_en`), category tag (`Daily Routine` vs `Situational`), and dhikr count badge linking natively via Next.js `<Link>`.

---

## 9. Writing, Grounding & Content Patterns

- **Language & Tone:** Calm, respectful, direct, and concise in both Arabic and English; use sentence case for English UI labels and headings.
- **Strict Grounding Disclosure:**
  - AI explanation card header: *"Suggested remembrance based on your situation"* / *"أذكار مقترحة بناءً على سؤالك"* — never claim to issue a religious ruling (*fatwa*).
  - Fallback notice: *"AI summary unavailable right now — showing verified keyword matches from the database."* / *"المساعد الذكي غير متاح حالياً — يتم عرض نتائج البحث النصي الموثقة."*
  - Out-of-scope refusal: *"This assistant only recommends authentic adhkar and duas from the verified collection."* / *"هذا المساعد مخصص لاقتراح الأذكار والأدعية الموثقة فقط."*
- **Empty & Offline States:** Always explain why results are unavailable and offer a concrete next action (e.g., try another phrase, clear filter, or browse cached Daily Adhkar).
