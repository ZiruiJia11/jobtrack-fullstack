# CI/CD

GitHub Actions decides whether a change is safe. Vercel builds and deploys it. GitHub Actions then checks the live site.

```mermaid
flowchart LR
  PR["Pull request"] --> CI["CI + code scanning"]
  PR --> Preview["Vercel preview"]
  CI -->|"CI passed"| Merge["Merge to main"]
  Merge --> Deploy["Vercel production deploy"]
  Deploy --> Verify["Production check"]
  Verify -->|"fails"| Rollback["Roll back by hand"]
```

## What runs

| Workflow | When | What it does |
| --- | --- | --- |
| `ci.yml` | Pull requests, pushes to `main` | Lint, types, unit tests and build; browser tests; dependency security |
| `codeql.yml` | Pull requests, pushes to `main`, weekly | Scans the code and the workflows for security problems |
| `production-check.yml` | After each production deploy, daily, by hand | Waits for the new commit to be live, then signs in to the demo account and checks the main features |
| `ai-eval.yml` | By hand only | Runs the AI evaluation with the real model. **This costs money** |
| `dependabot.yml` | Weekly | Opens pull requests for dependency and action updates |

## Browser tests

`npm run test:e2e` builds the app and drives it in Chromium at desktop and phone sizes. It covers sign-in, adding, editing and deleting, offline changes, separation between users, and the assistant staying off.

They use a local stand-in for Supabase (`e2e/supabase.mts`) with fictional data and the real SQL files. They never contact the live project and need no secrets. Real Supabase sign-in and file storage are covered only by the production check.

First time on a new machine: `npx playwright install chromium`. The command replaces the local `.next` build with a test one, so run `npm run build` again before `npm start`.

## One-time setup on GitHub

1. **Require CI before merging.** Until this is on, a failing pull request can still be merged and will deploy. In **Settings > Rules > Rulesets**, add a branch ruleset for `main` that requires a pull request and the status check **CI passed**.
2. **Optional: AI evaluation.** Add a repository secret named `OPENAI_API_KEY`, ideally a separate key with a low budget.

The other workflows need no secrets.

## When the production check fails

1. Open the failed run to see which step failed.
2. If visitors are affected, open **Deployments** in Vercel and choose **Instant Rollback** on the last good one.
3. Revert the pull request on GitHub so `main` matches the live site.

A rollback does not undo database changes.

## Not automated

- **Database changes.** Run new files in `sql/` by hand in Supabase, before merging code that needs them. Automating this would give GitHub write access to the live database.
- **Rollback.** A person decides, because a failure can also come from Supabase or the demo data.
- **Preview deployments.** They are behind a Vercel login, so the automatic check covers production only.
- **AI evaluation scores.** The report is for reading. A low score does not block a merge.
