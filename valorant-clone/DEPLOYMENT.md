# Deployments

## Live URLs

| Target | URL | Notes |
| --- | --- | --- |
| Vercel (production) | https://valorant-clone-ace-53cb.vercel.app/ | Base path `/`, COOP/COEP + CSP from `vercel.json`, SPA fallback to `index.html`, immutable hashed assets. |
| GitHub Pages | https://azan8033.github.io/valorant-clone/ | Built with `VITE_BASE_PATH=/valorant-clone/`; `404.html` SPA fallback; no COOP/COEP headers on Pages, so `SharedArrayBuffer` is unavailable and the game falls back to plain worker/main-thread mode. |
| GitHub repository | https://github.com/azan8033/valorant-clone | CI (`.github/workflows/ci.yml`) and Pages deploy (`.github/workflows/deploy.yml`). |

## Vercel project

- Project: `valorant-clone` (team `ace-53cb`), root directory `valorant-clone`, framework Vite.
- Build: `npm install` -> `npm run build` -> output `dist`.
- Environment variables (Production, Preview, Development): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_BASE_PATH=/`.
- Vercel Authentication protection: preview deployments only (production is public).

## GitHub repository variables

`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_BASE_PATH=/valorant-clone/`.

## Supabase

- Project ref: `qdppyhfbdionwddmwbie`.
- Schema: `supabase/migrations/20261231000001_initial_schema.sql` (7 tables, RLS policies, rate-limit + match validation triggers).
- Seed: `supabase/seed.sql` (8 achievements).
- Edge Functions (`verify_jwt = true`, ACTIVE): `submit-match`, `profile-sync`, `claim-achievement`, `leaderboard-page`.
- Anonymous sign-in enabled. Auth `site_url` is `https://valorant-clone-ace-53cb.vercel.app/`; redirect allow list includes the Vercel URLs, `https://azan8033.github.io/valorant-clone/`, `http://localhost:5173/` and `http://localhost:4173/`.
