# JobTrack

[![CI](https://github.com/ZiruiJia11/jobtrack-fullstack/actions/workflows/ci.yml/badge.svg)](https://github.com/ZiruiJia11/jobtrack-fullstack/actions/workflows/ci.yml)

A multi-user job application tracker that works offline, imports job ads from a URL, and checks each role against your real CV using an AI agent that has to show its evidence.

**[Open the live site](https://jobtrack-fullstack-ashy.vercel.app/)** and choose **Try the demo**. No sign-up is needed.

![JobTrack applications view with the demo data](docs/images/applications.png)

## What it does

- **Track applications** in a table or a drag-and-drop board, with status history, follow-up dates and undo.
- **Import a job ad** from a public URL. Company, role, description and category are filled in for review.
- **Check your fit** against a saved CV. The report lists strengths, gaps and next steps, with CV excerpts as evidence.
- **Keep working offline.** Changes queue in the browser and sync when the connection returns.
- **Store CVs and cover letters** privately, with short-lived download links.
- **See patterns** in your status mix and application pace.

![Sample match report: strengths with CV evidence beside the gaps](docs/images/match-report.png)

## AI assistant (optional)

Off by default, behind `AI_ASSISTANT_ENABLED`. It can read your records but cannot change them.

- **Ask JobTrack** answers questions such as "Which follow-ups are overdue?" or "Have I applied here before?". It uses four read-only tools and links to the rows it used. If nothing matches, it says so.
- **JD Match** lists a job's requirements, your matching CV quotes, honest gaps and skills you should not claim. Code checks that every quote is an exact copy of the source and marks the rest as unverified.

Results on 64 synthetic cases, run three times each with the real model:

| Metric | Simple prompt | Current version |
| --- | --- | --- |
| Case-runs passed | 92.7% | 98.4% |
| Answers matching the database | 98.7% | 100% |
| Fabricated rows found | 0 | 0 |
| Correct refusals | 62.5% | 91.7% |
| Ungrounded CV or job quotes shown without a warning | 12 | 0 |

The prompts were improved on these same cases, so expect lower scores on new questions. The [full report](eval/report.md) includes every failure.

**To turn it on:**

1. Run `sql/ai-assistant.sql` in the Supabase SQL editor. It only adds tables and a function.
2. Set `AI_ASSISTANT_ENABLED=true` and `OPENAI_API_KEY`, then restart or redeploy. Other settings are in `.env.example`.
3. Set a monthly budget and an alert in your OpenAI account. The app limits requests per day (by default 30 questions and 5 JD matches per user), not spending.

**To run the evaluation:** `npm run eval`. It needs `OPENAI_API_KEY` in `.env.local`, makes several hundred paid model requests, and cost about US$0.24 at the prices in `.env.example`. It uses only synthetic data and never contacts Supabase.

**Limitations:** search uses keywords, so synonyms and misspelled companies can be missed. The checks cover citations, dates and quotes, not every sentence. Emails and phone numbers are removed before text is sent to OpenAI, but names are not. It has not been measured with real users.

**What I would do next:** suggested updates that need your confirmation, new eval cases taken from thumbs-down answers, and a single feature to replace JD Match and the older match check.

More detail: [design](docs/ai-feature-design.md), [governance](docs/governance.md), [process map](docs/process-map.md), [prompt changelog](prompts/CHANGELOG.md) and [project summary](docs/PROJECT_SUMMARY.md).

## How it fits together

```mermaid
flowchart LR
  UI["Browser app<br/>local cache + change queue"] -->|session token| API["Next.js route handlers"]
  API -->|"writes as the user"| DB[("Supabase Postgres<br/>row-level security")]
  API -->|"signed links"| Files[("Private file storage")]
  API -->|"checked public URLs"| Jobs["Job sites"]
  API -->|"after allowance is reserved"| Agent["AI match agent"]
  Agent -->|"2 evidence tools"| CV["Saved CV text"]
  Ext["Browser extension<br/>(optional)"] -->|"SEEK / LinkedIn fallback"| UI
```

Built with Next.js 16, TypeScript, Supabase (Postgres, Auth, Storage), the Vercel AI SDK and Zod. Hosted on Vercel.

## Engineering decisions

The four below are the most interesting. [docs/DESIGN.md](docs/DESIGN.md) explains each one, its trade-offs and the known limitations.

| Problem | Approach |
| --- | --- |
| A record deleted on one device came back from another device's cache | The cloud is the source of truth. Each browser uploads only its own queued changes |
| AI tools tend to invent experience | The agent must call two evidence tools first, and its output must match a schema |
| Public AI features can run up a bill | Postgres reserves an attempt before each call: 2 per user and 20 site-wide per day |
| Importing any URL can expose internal networks | DNS results and every redirect are checked, with limits on size, time and ports |

## Tests

```bash
npm test         # all tests, no accounts or network needed
npm run check    # lint, types, tests and production build
npm run test:e2e # browser tests (first run: npx playwright install chromium)
```

- **Database:** the real SQL files run on an in-process Postgres (PGlite) to test row-level security and AI limits.
- **Sync:** the shipped `public/app.js` runs in jsdom against a fake server, covering offline edits, conflicts and edits made during a save.
- **API:** authorization, file access, AI allowance and error handling.
- **Importer:** blocked addresses, redirects, oversized pages and extraction.
- **Browser:** sign-in, editing, offline changes and user separation in Chromium, at desktop and phone sizes.

GitHub Actions runs all of these on every pull request, with dependency and code scanning. After each production deploy it checks the live site using the demo account, with no paid AI requests. See [CI/CD](docs/ci-cd.md).

## Run it locally

You need Node.js 24 and a Supabase project.

1. Install dependencies and create your settings file:

   ```bash
   npm install
   cp .env.example .env.local
   ```

2. Fill in `.env.local`. `OPENAI_API_KEY` is only needed for live AI matching.
3. Run `supabase-schema.sql`, then `sql/ai-usage-limits.sql`, in the Supabase SQL editor.
4. Run `npm run dev`, open `http://localhost:3000` and create an account.

The private storage buckets are created on first use. To deploy, import the repository in Vercel and add the same environment variables.

### Optional extras

- **Browser helper:** SEEK blocks server requests, so [browser-extension](browser-extension/README.md) can read a SEEK or LinkedIn page from your own browser session instead.
- **Demo account:** set `CRON_SECRET` in Vercel and the demo account is created, then reset to current dates every day. To run it now: `curl -H "Authorization: Bearer $CRON_SECRET" https://your-site/api/cron/reset-demo`.
- **Password reset:** add your site URL under **Authentication > URL Configuration** in Supabase, and set up an SMTP provider so emails reach real users.
- **Install as an app:** choose **Install JobTrack on this device** on the sign-in page, or **Install app** in the account menu. On iPhone and iPad it shows the Safari steps. After one online visit, the app opens offline with the records saved on that device.

## About the demo

The demo account is shared and resets every day, so please do not add personal information. Its jobs and CV are fictional. **View sample match** shows a fixed example report that is labelled as such; it is not a live AI result.
