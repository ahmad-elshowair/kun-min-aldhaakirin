# v2.0.0 Release Readiness Checklist

Use this checklist to verify and promote `v2` to `main` for the `v2.0.0` release. Leave pending owner or production items unchecked (`[ ]`) until directly verified.

> **Exact-SHA Rule:** Every automated gate in Stage 3 must run on a **clean working tree** at the exact release candidate commit SHA. Any code change or dirty working tree invalidates prior sign-off.

- **Release Candidate SHA:** `<fill-in-before-promotion>`
- **Verified By:** `<owner>`
- **Date:** `<YYYY-MM-DD>`

---

## Stage 1 — Production Database & Corpus Verification

*Owner / Supabase SQL Editor + local read-only operator checks.*

- [ ] Migrations `001`–`005` under `supabase/migrations/` applied cleanly in Production (strictly additive; `public.fetch_adhkar_by_type` untouched for v1 compatibility).
- [ ] `supabase/verify_v2_migration.sql` executed in Supabase SQL Editor and passes `34/34` checks.
- [ ] `pnpm verify:corpus` passes `8/8` (`81` Adhkar, `12` Categories, `112` links, `69` complete + `12` empty Citations, `81/81` 768-dim vectors, hybrid search probes passing).
- [ ] `pnpm snapshot:v1 -- --compare <snapshot-path>` exits `0` (57 v1 core fields, daily memberships, and order intact).

---

## Stage 2 — Hosting Environment & Vercel Preview Verification

*Owner / Vercel Dashboard + manual read-only browser walkthrough.*

- [ ] `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` configured for **Preview** and **Production**.
- [ ] `GOOGLE_GENERATIVE_AI_API_KEY` configured as **server-only** (not `NEXT_PUBLIC_`) for **Preview** and **Production**.
- [ ] `SUPABASE_SERVICE_ROLE_KEY` confirmed **absent** from all Vercel environments.
- [ ] Vercel WAF / Firewall edge rate-limiting status recorded honestly for the active plan tier:
  - Active plan tier: `<Hobby | Pro | Enterprise>`
  - Status: `<active edge rule verified | Hobby-tier limitation noted: relies on bounded 10 req / 60s per-instance LRU limiter>`
- [ ] Preview deployment smoke walkthrough completed (manual/read-only):
  - v1 daily routes (`/morning`, `/evening`, `/prayer`, `/sleeping`) load and counter works.
  - v2 `/chapters`, `/chapters/[slug]`, and `/finder` render cleanly in Arabic (RTL) and English (LTR), light and dark modes.
  - `/api/dhikr-finder` returns `Cache-Control: no-store` (confirmed via `curl -sI` or browser DevTools).
  - Zero privileged secrets appear in browser client bundles or network responses.

---

## Stage 3 — Exact-SHA Automated Gates & Hygiene

*Run locally on a clean working tree at the exact release candidate SHA.*

- [ ] `npx tsc --noEmit && pnpm lint` — exit `0`
- [ ] `pnpm corpus:validate` — exit `0`
- [ ] `pnpm test` — exit `0` (record: `<passed>/<total>` tests, `<files>` files)
- [ ] `pnpm eval` — exit `0` (full offline scorecard: `38/38` golden + `5/5` adversarial + `5/5` fallback)
- [ ] `pnpm eval:live -- --out /tmp/eval-live.json` — exit `0` (**mandatory release blocker before `v2 → main`**; must be a full non-partial run, never `--category`, meeting all thresholds with `releaseGateEligible: true`)
- [ ] `pnpm build` — exit `0` (`19/19` routes + `/sw.js`)
- [ ] `pnpm test:offline` — exit `0` (record: `<passed>/<total>` Playwright tests)
- [ ] Floorplan `refresh.mjs .` — exit `0`
- [ ] Repo-boundary check clean (`0` tracked internal directories: `.specify/`, `specs/`, `playbooks/`, `floorplan/`, `graphify-out/`, `.archify/`).
- [ ] Secret-hygiene grep hits only expected server/env helpers (`scripts/lib/env.ts` and `src/lib/dhikr-finder/pipeline.ts`).
- [ ] Non-echoing raw-secret scans report `bundleHits: 0` (`.next/static/`) and `historyHits: 0` (`git log -p main..HEAD`).

---

## Stage 4 — Promotion, Tagging & Post-Deploy Smoke Check

- [ ] Feature branch `007-ai-evals-release-gate` merged into `v2` after automated gates pass.
- [ ] `v2 → main` pull request opened with separated evidence buckets:
  - **SOURCE:** diff scope, additive migrations, zero runtime changes where expected
  - **LOCAL:** Stage 3 exact-SHA gate outputs and counts
  - **PREVIEW:** Stage 2 manual walkthrough, headers, and WAF tier note
  - **PRODUCTION:** Stage 1 DB/corpus results (and post-deploy smoke below)
  - **ACCEPTANCE:** owner sign-off
- [ ] Human approval recorded and `v2 → main` PR merged to `main`.
- [ ] Post-deploy Production smoke check passed:
  - v1 daily routes (`/morning`, `/evening`, `/prayer`, `/sleeping`) & counters
  - v2 `/chapters` directory & sample `/chapters/[slug]` pages
  - Live `/finder` query returns grounded results with accurate citation modals
  - Offline fallback verified after service worker registration
- [ ] Annotated release tag created and pushed **only after** Production smoke check passes:

```bash
git checkout main && git pull origin main
git tag -a v2.0.0 -m "Release v2.0.0: Grounded AI Dhikr Finder, Citations & Chapters"
git push origin v2.0.0
```

### Rollback Procedures

- **Instant Vercel rollback** *(note: pauses production auto-assignment until restored via `vercel promote`)*:
  ```bash
  vercel rollback <previous-production-deployment-url>
  ```
- **Git rollback** *(safe because migrations `001`–`005` are strictly additive and leave `public.fetch_adhkar_by_type` untouched)*:
  ```bash
  git checkout main && git pull origin main
  git revert -m 1 <merge-commit-sha>
  git push origin main
  ```
