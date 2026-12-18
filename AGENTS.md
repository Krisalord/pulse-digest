# AGENTS.md

## Project Purpose
Personal full-stack health analytics app that pulls Fitbit Air data via the Google Health, stores normalized daily metrics in PostgreSQL, generates AI insights with Gemini, and sends automated daily/weekly email summaries. Deployed as a single Docker container accessible on desktop and mobile.

## Tech Stack
- **Runtime & Language:** Node.js 26 LTS, TypeScript
- **Backend:** Express 5, Drizzle ORM, PostgreSQL 17 (or Neon in production)
- **AI & External APIs:** Google Health API (`https://health.googleapis.com/v4`), Google Gen AI SDK (`@google/genai`, model `gemini-3.8-flash`), Resend
- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS
- **Testing & Infra:** Vitest, Supertest, Docker, Docker Compose

## Strict Code & Architecture Rules
1. **No Redundant Comments:** Never add comments explaining what code does. Only write comments when documenting non-obvious domain or API constraints (such as Google Health API filter).
2. **Separation of Concerns:**
    - Keep `backend/src/app.ts` free of `app.listen()` and cron startup so Supertest can import `app` cleanly.
    - Keep data transformation in `backend/src/services/normalizer.ts` as pure functions with zero database or HTTP calls.
3. **Database & Migrations:**
    - Never modify database tables manually or use `drizzle-kit push` for production changes.
    - Edit `backend/src/db/schema.ts`, run `npm run db:generate`, and commit the generated SQL migration in `backend/drizzle/`.
    - All metric writes must be idempotent upserts keyed by `(user_email, metric_date)`.
4. **Security & Auth:**
    - Validate all incoming `process.env` variables at startup in `backend/src/config/env.ts` using Zod.
    - Reject any Google OAuth callback whose verified email does not match `ALLOWED_EMAIL`.
    - Never expose Google OAuth tokens or raw API credentials to the frontend.
5. **Mobile-First UI:** Keep the React frontend minimal (3 primary components) and responsive down to `375px` viewport width.

## Google Health API v4 Domain Constraints
- **Scopes:**
    - `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
    - `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
    - `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
- **Filter Syntax Gotchas:**
    - `sleep` queries MUST filter by `sleep.interval.civil_end_time` (or `sleep.interval.end_time`) using `>=` and `<` with `AND`, and enforce a maximum `pageSize` of `25` (paginate via `nextPageToken`). Never filter sleep by `start_time`.
    - `steps` and `exercise` filter by `steps.interval.civil_start_time` and `exercise.interval.civil_start_time`.
    - Daily summary types (`daily-resting-heart-rate`, `daily-heart-rate-variability`) filter by `.date`.

## Verification Checklist Before Completing Tasks
1. Run `npm run typecheck` across backend and frontend.
2. Run `npm test` (Vitest) and ensure all unit and route tests pass.
3. Verify `docker compose build` succeeds without warnings when dependencies or Dockerfiles change.