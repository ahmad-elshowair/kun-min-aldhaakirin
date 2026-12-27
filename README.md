# Kun Min Aldhaakirin (كن من الذاكرين)

**Kun Min Aldhaakirin** is a bilingual, offline-first Progressive Web App for authentic daily and situational Adhkar (remembrances), sourced from *Hisn al-Muslim* with verified hadith citations and a grounded AI situational finder.

## Features (v2.0.0)

- **Daily Adhkar Routines**: Dedicated pages for **Morning** (`/morning`), **Evening** (`/evening`), **After Prayer** (`/prayer`), and **Before Sleeping** (`/sleeping`).
- **Interactive Dhikr Counter**: Track repetitions per remembrance with progress persistence across Arabic/English toggles and one-tap completion/reset.
- **Verified Hadith Citations & Grade Badges**: Open the Virtue & Source modal on cited Adhkar to inspect narrator, source book, hadith number, grade badge, and safe external `https://` reference links.
- **Hisn al-Muslim Chapters Directory (`/chapters`)**: Browse 12 categories (4 daily + 8 situational) covering 81 Adhkar, with bilingual Arabic/English filtering and dedicated static routes under `/chapters/[slug]`.
- **Grounded AI Situational Dhikr Finder (`/finder`)**: Describe a situation in Modern Standard Arabic, English, Egyptian Arabic, or Franco-Arabic (or tap a quick-situation chip) to retrieve verified Adhkar from the database with transparent fallback notices.
- **Bilingual & Theme Support**: Seamless Arabic (`ar`, RTL) and English (`en`, LTR) switching, plus dark/light theme support.
- **Offline-First PWA**: Installable app powered by Serwist with 16 precached routes for reliable offline reading and an `/offline` fallback page.

## Tech Stack

- **Framework**: Next.js 16 (App Router) & React 19
- **Language**: TypeScript (`strict: true`)
- **Styling & UI**: Tailwind CSS v3, Radix UI, Lucide Icons
- **State & PWA**: Zustand, Serwist (`@serwist/next`)
- **Database & Search**: Supabase PostgreSQL with `pgvector` (768-dim hybrid vector + full-text search)
- **AI & Validation**: Vercel AI SDK (`ai` + `@ai-sdk/google`), Zod
- **Testing & QA**: Vitest, Playwright, `@axe-core/playwright`

## Getting Started

### Prerequisites

- Node.js 24+ (native `--env-file-if-exists` support)
- `pnpm`

### Installation

```bash
git clone https://github.com/ahmad-elshowair/kun-min-aldhaakirin.git
cd kun-min-aldhaakirin
pnpm install
```

### Environment Variables

Configure variables in `.env.local` locally and in your hosting dashboard according to their security tier:

| Variable | Tier | Where It Belongs | Notes |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public (browser-safe) | Local `.env.local`, Vercel Preview & Production | Supabase project URL for public read-only queries |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public (browser-safe) | Local `.env.local`, Vercel Preview & Production | Public `anon` key governed by read-only RLS policies |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Server-only secret | Local `.env.local`, Vercel Preview & Production | Gemini API key for `/api/dhikr-finder` and `pnpm eval:live`. **Never** prefix with `NEXT_PUBLIC_`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Local operator-only secret | Local `.env.local` only (for `seed` / `embed`) | Bypasses RLS. **Never** deploy to Vercel or expose to client bundles. |

Start the local development server:

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Commands & Verification

| Command | Purpose | Credentials / Network |
| :--- | :--- | :--- |
| `pnpm dev` | Start Next.js dev server (`--webpack`) | Public Supabase env; Gemini key only for live `/finder` |
| `pnpm build` | Production build (`--webpack`) + Serwist service worker | Public Supabase env + network for SSG routes |
| `pnpm start` | Serve production build locally | Same as built app |
| `npx tsc --noEmit` | Strict TypeScript type-check | None (offline) |
| `pnpm lint` | Run ESLint across repository | None (offline) |
| `pnpm test` | Run Vitest unit/integration suite | None (offline, zero live AI calls) |
| `pnpm test:offline` | Run Playwright E2E, a11y, and offline PWA tests | Built app via `pnpm start`; zero live AI calls |
| `pnpm corpus:validate` | Validate `data/hisn-corpus/*.json` offline | None (offline) |
| `pnpm eval` | Run deterministic offline AI eval suite (`38` golden + `5` adversarial + `5` fallback checks) | None (offline, zero AI keys) |
| `pnpm eval:live` | Run opt-in sequential live Gemini + Supabase eval suite (`~2–3 min`, `2s` default delay) | `NEXT_PUBLIC_SUPABASE_*` + `GOOGLE_GENERATIVE_AI_API_KEY` + network |
| `pnpm snapshot:v1` | Export or `--compare` v1 public RPC snapshot | `NEXT_PUBLIC_SUPABASE_*` + network |
| `pnpm seed:dry` / `pnpm seed` | Preview / apply corpus seed to Supabase | `seed:dry`: public/read-only; `seed`: `SUPABASE_SERVICE_ROLE_KEY` + network |
| `pnpm embed:dry` / `pnpm embed` | Preview / generate 768-dim embeddings | `embed:dry`: public/read-only; `embed`: `SUPABASE_SERVICE_ROLE_KEY` + `GOOGLE_GENERATIVE_AI_API_KEY` + network |
| `pnpm verify:corpus` | Verify live corpus counts, citations, vectors & hybrid search | `NEXT_PUBLIC_SUPABASE_*` + `GOOGLE_GENERATIVE_AI_API_KEY` + network |

## Offline PWA & Grounded AI Safety

- **Offline precaching**: Serwist precaches 16 core routes (`/`, `/morning`, `/evening`, `/prayer`, `/sleeping`, `/chapters`, 8 `/chapters/[slug]` pages, `/finder`, and `/offline`).
- **Live search isolation**: `/api/dhikr-finder` uses `NetworkOnly` caching and `Cache-Control: no-store`. When offline, `/finder` pauses live search and provides direct links to cached `/chapters` and `/morning`.
- **Grounded AI guardrails**: The finder returns only verbatim database rows (zero invented hadiths, citations, or religious rulings), enforces strict server-side post-verification on every candidate field, pairs outcomes with fixed bilingual notices (`seek_support`, `ruling_declined`, fallback/refusal), and degrades safely to keyword fallback when AI stages time out or rate-limit.
- **Reproducible evaluation**: `pnpm eval` runs deterministically in CI with mocked models and zero network calls; `pnpm eval:live` runs sequentially against live Supabase and Gemini with zero per-case retries and bounded cooldowns on rate limits.

## Design & Release Docs

- Design identity & WCAG 2.2 AA tokens: [docs/design-identity.md](docs/design-identity.md)
- `v2.0.0` release gate checklist: [docs/release-v2-checklist.md](docs/release-v2-checklist.md)

## License

This project is open-source. Please check the LICENSE file (if available) for more details.

---

*Join the ranks of those who remember Allah throughout their day.*
