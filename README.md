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
```

- **Database:** the real SQL files run on an in-process Postgres (PGlite) to test row-level security and AI limits.
- **Sync:** the shipped `public/app.js` runs in jsdom against a fake server, covering offline edits, conflicts and edits made during a save.
- **API:** authorization, file access, AI allowance and error handling.
- **Importer:** blocked addresses, redirects, oversized pages and extraction.

GitHub Actions runs the same checks on every pull request. `node scripts/verify-showcase.mjs` checks a live deployment using the demo account and sends no paid AI requests.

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
