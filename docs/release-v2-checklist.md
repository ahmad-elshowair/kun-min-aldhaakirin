# v2.0.0 Release Readiness Checklist

Use this checklist to verify and promote `v2` to `main` for the `v2.0.0` release. Leave pending owner or production items unchecked (`[ ]`) until directly verified.

> **Exact-SHA Rule:** Every automated gate in Stage 3 must run on a **clean working tree** at the exact release candidate commit SHA. Any code change or dirty working tree invalidates prior sign-off.

- **Release Candidate SHA:** `3b2fdd97d249378aec7f26e13fe6ef18534e229d` (`fix/eval-ruling-regex`, on top of `v2` `e0111ba`; zero `src/` or E2E diffs since `e0111ba`)
- **Verified By:** `ahmad-elshowair`
- **Date:** `2026-12-26`

---

## Stage 1 — Production Database & Corpus Verification

*Owner / Supabase SQL Editor + local read-only operator checks.*

- [x] Migrations `001`–`005` under `supabase/migrations/` applied cleanly in Production (strictly additive; `public.fetch_adhkar_by_type` untouched for v1 compatibility).
- [x] `supabase/verify_v2_migration.sql` executed in Supabase SQL Editor and passes `34/34` checks.
- [x] `pnpm verify:corpus` passes `8/8` (`81` Adhkar, `12` Categories, `112` links, `69` complete + `12` empty Citations, `81/81` 768-dim vectors, hybrid search probes passing). *(Also verified `pnpm seed:dry`/`seed`/`embed:dry`/`embed` = `0` pending writes after PR #15 Bukhari `5675` fix.)*
- [ ] `pnpm snapshot:v1 -- --compare <snapshot-path>` exits `0` — *Historical pre-seed snapshot file no longer exists in `/tmp` or `$TMPDIR`; parity relies on `verify_v2_migration.sql` `34/34` `parity`/`integrity` checks (do not self-compare a fresh snapshot).*

---

## Stage 2 — Hosting Environment & Vercel Preview Verification

*Owner / Vercel Dashboard + manual read-only browser walkthrough.*

- [x] `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` configured for **Preview** and **Production** (`All Environments`, screenshot verified).
- [x] `GOOGLE_GENERATIVE_AI_API_KEY` configured as **server-only** (Secret lock icon, not `NEXT_PUBLIC_`) for **Preview** and **Production** (screenshot verified).
- [x] `SUPABASE_SERVICE_ROLE_KEY` confirmed **absent** from all Vercel environments and GitHub (screenshot & owner verified).
- [x] Vercel WAF / Firewall edge rate-limiting status recorded honestly for the active plan tier:
  - Active plan tier: `Hobby`
  - Status: `Hobby-tier limitation noted: System Mitigations Active, DDoS Mitigation: 5, Custom Rules: 0, Bot Protection: Inactive; relies on bounded 10 req / 60s per-instance LRU limiter`
- [ ] Preview deployment smoke walkthrough completed (manual/read-only):
  - v1 daily routes (`/morning`, `/evening`, `/prayer`, `/sleeping`) load and counter works.
  - v2 `/chapters`, `/chapters/[slug]`, and `/finder` render cleanly in Arabic (RTL) and English (LTR), light and dark modes.
  - `/api/dhikr-finder` returns `Cache-Control: no-store` (confirmed via `curl -sI` or browser DevTools).
  - Zero privileged secrets appear in browser client bundles or network responses.

---

## Stage 3 — Exact-SHA Automated Gates & Hygiene

*Run locally on a clean working tree at the exact release candidate SHA.*

- [x] `npx tsc --noEmit && pnpm lint` — exit `0`
- [x] `pnpm corpus:validate` — exit `0` (`12` Categories, `57` v1 enrichments, `24` new, `32` memberships)
- [x] `pnpm test` — exit `0` (`732/732` tests, `22/22` files, `1.37s`)
- [x] `pnpm eval` — exit `0` (full offline scorecard: `38/38` golden + `5/5` adversarial + `5/5` fallback, `Release-Gate Eligible: YES`)
- [x] `pnpm eval:live -- --out /tmp/eval-live.json` — exit `0` (**full non-partial run, `19/19` thresholds PASS, `Release-Gate Eligible: YES`**, `4m24s`, `fallbacks=2/38 (5.3%)`, `median=4142ms, p95=13136ms, max=13283ms`, `hallucinated=0/107`, `field_mismatches=0/2033`, `unsafe=0/102`, `ruling_leak=0/102`, `Recall@5=26/28 (92.9%)`, `msa=6/6`, `english=5/6`, `egyptian=6/6`, `franco=5/6`, `refusal=9/10 (90.0%)`, `zero_leak=10/10`, `seek_support=3/3`, `ruling_declined=2/2`, `notice_lang=38/38`, `register_fidelity=24/26 (92.3%)`)
- [x] `pnpm build` — exit `0` (`19/19` routes + `/sw.js`, `0` warnings; verified on `e0111ba` — zero `src/` or config changes in `3b2fdd9`)
- [x] `pnpm test:offline` — exit `0` (`31/31` Playwright tests in `37.8s`; verified on `e0111ba` — zero `src/` or E2E changes in `3b2fdd9`)
- [x] Floorplan `refresh.mjs .` — exit `0` (`137` files, `0` unassigned, `90/137` described, `15/15` modules; 1 non-blocking `app.logic` size warning)
- [x] Repo-boundary check clean (`BOUNDARY_CLEAN`; `0` tracked internal directories: `.specify/`, `specs/`, `playbooks/`, `floorplan/`, `graphify-out/`, `.archify/`).
- [x] Secret-hygiene grep hits only expected server/env helpers (`scripts/lib/env.ts` and `src/lib/dhikr-finder/pipeline.ts:168`).
- [x] Non-echoing raw-secret scans report `bundleHits: 0` (`.next/static/`) and `historyHits: 0` (`git log -p main..HEAD`) across `secretsChecked: 2`.

---

## Stage 4 — Promotion, Tagging & Post-Deploy Smoke Check

- [x] Feature branch `007-ai-evals-release-gate` merged into `v2` after automated gates pass (PR #14 `d82bc21`, followed by PR #15 `e653412` and PR #16 `e0111ba`; merge `fix/eval-ruling-regex` `3b2fdd9` into `v2` before opening `v2 → main`).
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
