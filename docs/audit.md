# Phase 0 audit

State of the repository before the AI assistant was added (branch `chore/showcase-readiness`, including its uncommitted work).

## Stack

| Area | What the repo uses | Difference from the spec's assumptions |
| --- | --- | --- |
| Framework | Next.js 16 App Router, TypeScript, React 19 | React only renders the shell. The product UI is one plain script, `public/app.js` (about 2,700 lines) |
| Database | Supabase Postgres with row-level security (RLS) | As assumed |
| Auth | Supabase Auth, email and password. The browser sends a bearer token and each route calls `getUserFromRequest` | No cookies, so there is no server-side session on page loads |
| AI | OpenAI through the Vercel AI SDK 7 and Zod. Model from `OPENAI_MODEL` | An AI match feature already exists, see below |
| Tests | Vitest: 79 tests in 7 files, with PGlite (in-process Postgres) for RLS and jsdom for sync | As assumed |
| Deployment | Vercel, GitHub Actions CI, one daily cron that resets the demo account | As assumed |

## Structure

- `src/app/api/*`: route handlers. `src/lib/*`: server code. `public/*`: browser app, styles and service worker.
- `supabase-schema.sql` and `sql/*.sql`: run by hand in the Supabase SQL editor. There is no migration tool.
- `tests/*`: unit, API, database and sync tests.

## Data model

- `applications`: `id`, `user_id`, `company`, `role`, `category`, `status`, `applied_date`, `follow_up_date`, `payload` (JSON), timestamps. Source, notes, job description, cover letter, stage dates and status history exist only inside `payload`.
- `ai_daily_usage` and `ai_daily_budget`: limits for the existing match feature. Check constraints fix them at 2 per user and 20 per site per day, so they cannot be reused with other limits.
- The candidate CV is a JSON file in the private `candidate-profiles` storage bucket, not a table.

## How the app reaches the database

- Ordinary writes use the caller's token, so RLS applies. Reads in `/api/applications`, file access and admin routes use the service role and check ownership in code.
- The assistant's tools use the caller's token, so RLS applies to them as well as a `user_id` filter.

## Existing features the assistant touches

- **AI match check** (`/api/job-match`) already compares a CV with a job description. Its evidence is written by the model and is not verified as a verbatim quote, and it returns a "cover-letter angle". JD Match is added beside it, with its own route and limits. The existing feature is unchanged.
- **Demo account**: public, synthetic and reset daily. It is the demo mode for this feature, so no second account was created.
- **Follow-up rules** are in `public/app.js` (`needsAttention`, `isStaleApplication`). The assistant's follow-up tool uses the same rules so that both give the same answer.

## Baseline

`npm run check` passed before any change: lint, types, 79 tests and the production build.

## Findings to know about

1. The showcase-readiness work was not committed. It was saved at the local ref `refs/snapshots/showcase-readiness` before branching, so the two changes can be separated.
2. `.env.local` has an OpenAI key but no Supabase values. Without them the code falls back to the live Supabase project's URL and public key. Tests and evals therefore never contact Supabase; they use PGlite.
3. The existing match route logs the whole provider error object. AI SDK errors can include the request body, which would contain CV text. Not changed here, because this work must not alter existing features. The new routes log only the error name and status code.
4. `/` is prerendered, so the feature flag is read at build time for the page and at request time for the API. Changing it needs a redeploy, as any Vercel variable does.

No blocking questions: the app has real authentication, a multi-user model and RLS.
