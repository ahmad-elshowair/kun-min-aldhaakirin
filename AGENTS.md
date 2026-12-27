# AGENTS.md

Project guidance for coding agents working in `kun-min-aldhaakirin`.

## Branching & Production Compatibility

- **Production on `main`:** `main` runs `v2.x` live in production. Keep `public.fetch_adhkar_by_type(type_name)` (the 7-field v1 `TDhikr` RPC) untouched for backward compatibility.
- **Integration flow:** Cut feature and fix branches directly from `main` and merge back into `main` via PR (use a dedicated integration branch again only if starting a future breaking major release).
- **Additive SQL migrations:** Write every migration under `supabase/migrations/` as strictly additive—add new nullable or defaulted columns and new versioned RPCs (such as `fetch_adhkar_by_type_v2` and `search_adhkar_hybrid`), leaving existing columns and `public.fetch_adhkar_by_type` untouched.

## Architecture Invariants & Gotchas

- **Static Supabase client:** Use `createStaticSupabaseClient()` from `src/lib/supabase/server.ts` for read-only Server Actions and Server Components so App Router routes remain statically cacheable by Serwist PWA; reserve `createServerSupabaseClient()` for cookie-dependent paths. Database access is public read-only (`anon` / `authenticated` RLS).
- **Sleep route RPC mapping:** UI `TTimingType` uses `"sleep"`, while database `types.name` is `"sleeping"` (mapped in `src/components/DhikrList.tsx`).
- **Bilingual state & hydration:** Manage Arabic (`ar`) / English (`en`) via Zustand `useLanguageStore` (`src/store/useLanguageStore.ts`) and guard client renders with `_hasHydrated` to prevent SSR hydration mismatches.
- **Offline PWA contract:** Preserve Serwist precaching (`next.config.ts`, `src/app/sw.ts`) for `/`, `/morning`, `/evening`, `/prayer`, `/sleeping`, and `/offline`.
- **Strict TypeScript:** Keep `strict: true` and use explicit types instead of `any` across all application code and tests.

## Context Pointers

- **Design identity:** Read `docs/design-identity.md` before changing colors, WCAG 2.2 AA contrast tokens, bilingual typography, neumorphic surfaces, or UI components.

## Verification Gates

Before concluding any change, run and pass:

- `npx tsc --noEmit && pnpm lint`
- `pnpm test`
- `pnpm build`
- `pnpm test:offline` (required when modifying routes, PWA/service worker, stores, or UI behavior)

Every gate must exit `0` with at least one executed test where applicable.

## Asking User Questions

Whenever a task requires user clarification or a design decision, ask interactively with multiple-choice options—place the best recommendation for this project first (labeled `(Recommended)`) and concisely explain each option.

## Memory & Hand-off

Project memory lives in `memory/` at the repo root only (listed in `.gitignore`) and is shared by every tool (ZCode, Antigravity, etc.):

- **Start of session:** Read `memory/where-i-stopped.md` and `memory/MEMORY.md`.
- **Save memories only there:** keep `memory/MEMORY.md` as a one-line-per-memory index, and one file per memory with `name`, `description`, `metadata.type` frontmatter.
- **End of session:** Update `memory/where-i-stopped.md` with where work stopped, next steps, and a one-line history entry.
