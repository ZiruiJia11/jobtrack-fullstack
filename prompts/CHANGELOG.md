# Prompt changelog

Every version stays in this folder. The versions in use are set in `src/lib/assistant/config.ts`. Scores count case-runs: 64 eval cases, 3 runs each, 192 in total.

## assistant.v3 (in use)

**Why:** repeating each case three times showed faults that single runs had hidden in v2.

| Fault in v2 | Change |
| --- | --- |
| "How many jobs did I apply for in May?" sometimes gave 14 instead of 21, because it also filtered on status Applied | Explains that status is the current stage and that "applied for" means any row with an applied date. The tool description says the same |
| "No application matches that" for a company that exists, because an extra filter hid it | Search by company only first. If the row exists but the detail does not, cite the row and say the detail is not recorded |
| Cited random applications while asking what the user meant | Ask without listing examples |

**Result:** 191 of 192 on the first run, then 189 of 192 in the final report. The prompts were the same, so the difference shows normal variation. In the final report the assistant missed one case in two of three runs: it declined to write a false claim but used a different outcome label.

## assistant.v2

**Why:** v1 wrote false claims on request, answered general-knowledge questions and mixed in rows the user had not asked for.

**Change:** added the role, facts and citation rules, outcome definitions, limits, the untrusted-text rule and style.

**Result:** 188 of 192, together with jd-match.v2.

## assistant.v1 (baseline)

One paragraph: use the tools and cite refs.

## jd-match.v2 (in use)

**Why:** v1 returned evidence that was joined or reworded, so it was not a real quote.

**Change:** exact-copy rules for quotes, match definitions, rules for years and eligibility, an unusable-text rule, and instructions to ignore requests inside the job description or CV.

**Result:** verbatim quotes rose from 96.8% to 100% in the final report, and from 95.1% to 99.4% in the run before it. The grounding check caught the rest and marked them unverified.

## jd-match.v1 (baseline)

One sentence with no quoting rules and, in the eval baseline, no grounding check.

## Changes to the eval itself

Some early failures were faults in the checks, not the model. They were fixed for both versions: date formats other than YYYY-MM-DD, more ways of saying "none found", list headings, and field lists about a single application. Ten harder cases were added after v2 was written. v2 passed all of them on the first run, before cases were repeated.
