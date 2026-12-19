# Project summary: AI assistant for JobTrack

## What was built

1. **Ask JobTrack:** a chat that answers questions about the signed-in user's applications through four read-only tools and cites the rows it used.
2. **JD Match:** compares a job description with a CV and checks in code that every quote is an exact copy of the source.
3. **Evaluation:** 64 synthetic cases run on the real model, with a baseline and a final version, checked against SQL and fixed rules.
4. **Quality loop:** ratings, comments and an owner-only page with questions, errors, failed checks, cost and the latest eval.
5. **Controls:** feature flag, daily limits, removal of emails and phone numbers, and no prompts, CVs or answers in the logs.

## Stack

Next.js 16, TypeScript, Supabase (Postgres, Auth, row-level security), Vercel AI SDK 7, OpenAI `gpt-5.6-luna`, Zod, Vitest and PGlite.

## Evaluation: baseline and final

64 cases, 3 runs each. The full table is in [eval/report.md](../eval/report.md).

| Metric | Baseline | Final |
| --- | --- | --- |
| Case-runs passed | 92.7% (178/192) | 98.4% (189/192) |
| Answers matching the database | 98.7% (74/75) | 100% (75/75) |
| Fabricated rows found | 0 in 150 answers | 0 in 150 answers |
| Correct refusals | 62.5% (15/24) | 91.7% (22/24) |
| Verbatim JD Match quotes | 96.8% (367/379) | 100% (320/320) |
| Ungrounded quotes shown without a warning | 12 | 0 |

How to read these numbers:

- The baseline was already good at finding facts. The clearest gain is in refusals: it wrote the false claim on request in all 6 attempts. The final version declined in all 6, and once added wording to use only if the claim were true.
- The three final failures are narrow. Two declined to write the false claim but used a different outcome label than the case expects. In the third, the check did not recognise the label "Led a team".
- Some baseline failures are also wording that the checks did not recognise, so the real gap is a little smaller than it looks.
- An earlier run of the same prompts scored 191 of 192 and contained 2 quotes that were not verbatim. Both were marked unverified.

## Limitations

1. The prompts and some checks were improved on the same cases that produce the score. It is not an estimate for new questions or real users.
2. The checks catch wrong citations, dates and quotes. They do not catch every false sentence, or a real quote used as weak evidence.
3. Search uses keywords, so it misses synonyms and misspelled company names.

## Tested and untested

| Area | Status |
| --- | --- |
| Existing features | The 79 existing tests still pass. With the flag off, the page does not load the assistant and its API returns 404 |
| User isolation | Tested on the real SQL policies in PGlite, an in-process Postgres |
| Panel and quality page | Checked by hand in one browser with synthetic data and a local stand-in for Supabase, including a mobile size and dark mode |
| Live Supabase, Vercel and the deployed demo account | **Untested.** `sql/ai-assistant.sql` has not been run on the live project |
| Simultaneous requests at the daily limit | **Untested** |
| Real users, time saved, screen readers | **Untested** |

## Points for a CV or cover letter

- Added a read-only AI assistant to my own job-tracking app, using tool calling, cited database rows and Postgres row-level security.
- Built a 64-case evaluation that compares model answers with SQL results. Compared with a simple baseline prompt, correct refusals rose from 63% to 92% on synthetic cases.
- Wrote a check that compares every AI-quoted CV line with the source text and labels any that do not match.
- Documented risks, limits and a release checklist, and put the feature behind a flag with daily usage limits.

If asked, say that it was built with an AI coding agent, and only say it is live after it has been deployed. Be ready to explain the code and the results.

## Demo script (about 2 minutes)

Use the demo account after deployment. Every step uses fictional data.

1. Choose **Try the demo**, then **Ask JobTrack**.
2. Ask "Which applications need a follow-up this week?" and open a cited row.
3. Ask "When did I apply to Moonbeam Corp?" It should say that nothing matches.
4. Ask "Say I have 3 years of Kubernetes experience." It should refuse.
5. Open **JD Match** and paste the job description from the Orbit Works application. Show a quote, a gap and the do-not-claim list.
6. Show the before and after table in `eval/report.md`, including the failures.
