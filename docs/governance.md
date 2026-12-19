# AI governance note

Covers Ask JobTrack and JD Match. The owner of JobTrack is responsible for both.

## Purpose

Help a job seeker find facts in their own records and judge how well a job fits their CV. The assistant informs decisions. It does not apply for jobs, contact anyone, change records or write cover letters.

## Data used

| Data | Sent to OpenAI | Stored by JobTrack |
| --- | --- | --- |
| Question and recent chat | Yes, with emails and phone numbers removed | First 300 characters of the question, redacted. Not the answer |
| Application rows | Only rows a tool returns | Already stored; not copied |
| Notes and job description | Only when one application is opened, redacted | Not copied |
| CV text | For JD Match only, redacted | Not copied. Pasted CV text is used once |
| Usage | No | Tool names, outcome, time, token counts, failed checks, rating and comment |

Requests ask OpenAI not to store the response (`store: false`). OpenAI may still keep data for abuse monitoring under its own policy. Check the current terms before a wider launch.

## Risks and mitigations

| Risk | What is in place | What remains |
| --- | --- | --- |
| Invented facts | Answers must come from tools. Citation details come from the database. Unknown citations are removed and unknown dates are flagged | A false sentence with no date or citation is not detected |
| Invented experience | Every CV quote is compared with the CV. Failures are shown as unverified | A real quote can still be given as weak evidence for a requirement |
| Prompt injection | Notes and job descriptions are marked as data. No tool can write. Tested in the eval | Prompt rules reduce this risk but cannot remove it |
| Data leaking between users | The user id comes from the session. Row-level security applies to every read. Tested on the real policies | The live Supabase configuration was not tested by these tests |
| Privacy | Emails and phone numbers are removed before sending and storing. Error logs contain only the error type | Names, addresses and unusual phone formats are not detected |
| Over-reliance | Cited rows open the record. A notice says AI can make mistakes. JD Match gives no score | Users may still skip checking |
| Cost | Daily limits per user and for the whole site, reserved before each call. Input and output are capped | Limits count requests, not money. Set a budget in the OpenAI account |

## Not covered

- Fairness testing, languages other than the English, Spanish and Chinese job descriptions in the eval, and formal accessibility testing.
- Automatic deletion of saved questions. They are deleted with the account, or by hand.
- An independent security review.

## Human in the loop

- The user checks the cited rows and makes every change to a record.
- The user decides whether to apply and writes their own cover letter.
- The owner reviews thumbs-down answers and decides on prompt changes.

## Monitoring

The owner opens `/admin/ai-quality` weekly while the feature is new. It shows recent questions, thumbs-down answers, tool calls, errors, estimated cost, failed quote checks and the latest eval.

Turn the feature off (`AI_ASSISTANT_ENABLED=false`, then redeploy) if any of these happens:

- one user's data appears in another user's answer;
- an answer contains an application that does not exist;
- spending passes the monthly budget.

## Release checklist

- [ ] `npm run check` passes.
- [ ] `npm run eval` was run after any change to a prompt, model or tool. Isolation, injection and leak cases all pass, and fabricated rows are 0.
- [ ] Failures in `eval/report.md` were read and accepted.
- [ ] `prompts/CHANGELOG.md` is updated.
- [ ] `sql/ai-assistant.sql` was run in Supabase.
- [ ] A monthly budget and an alert are set in the OpenAI account.
- [ ] The feature was tried on a preview deployment with the demo account.
- [ ] The repository contains no secrets or real personal data.
