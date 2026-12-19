# AI assistant design

The assistant has two features. **Ask JobTrack** answers questions about your own applications. **JD Match** compares a job description with your CV. Both are off unless `AI_ASSISTANT_ENABLED=true`.

## Architecture

```mermaid
flowchart TD
  Panel["Assistant panel<br/>public/assistant.js"] -->|"session token"| Routes["/api/assistant/*"]
  Routes --> Gate["Flag, session, input size,<br/>daily limit"]
  Gate --> Ask["Ask JobTrack"]
  Gate --> JD["JD Match"]
  Ask <-->|"tool calls and results"| Model["OpenAI model"]
  Ask --> Tools["4 read-only tools"]
  Tools -->|"caller's token"| DB[("applications<br/>row-level security")]
  JD <-->|"CV and JD in, JSON out"| Model
  Ask --> Check["Checks in code:<br/>citations, dates, quotes"]
  JD --> Check
  Check --> Panel
  Check -->|"metadata only"| Events[("ai_assistant_events")]
  Events --> Quality["/admin/ai-quality"]
```

## Ask JobTrack: data flow

1. The route checks the flag, the session and the question length, then reserves one request in Postgres. If that fails, the model is not called.
2. The model receives the system prompt, today's date, the question and up to six earlier messages. It receives no application data yet.
3. The model calls tools. The server reads the user's rows with the user's own token, filters them in code, and returns only the matching rows (25 at most per list).
4. The model returns an outcome and an answer that cites rows as `[A1]`.
5. Code checks the answer. Unknown citations are removed, and dates that are not in the tool results produce a warning. Company, role and date in each citation come from the database row, not from the model.

### Tools

| Tool | Input | Returns |
| --- | --- | --- |
| `search_applications` | `query`, `status`, `company`, `source`, `date_from`, `date_to` (each may be null) | Total, and up to 25 rows |
| `get_application` | `id`: a ref such as `A3` from an earlier tool call | Stage dates, history, notes and job description, with emails and phone numbers removed |
| `list_followups` | `within_days` | Overdue, due today, upcoming, and quiet for 30+ days |
| `get_stats` | `group_by`: status, source, category or month | Counts and total |

No tool accepts a user id or a database id. The follow-up rules match the ones in `public/app.js`, so the assistant and the app agree.

### Answer schema

```json
{
  "outcome": "answered | no_match | needs_clarification | out_of_scope | refused",
  "answer": "Plain text with refs such as [A1]"
}
```

## JD Match: data flow

1. The route accepts 80 to 20,000 characters and uses pasted CV text or the saved CV profile.
2. Emails and phone numbers are removed. Each text goes inside its own tag, and tags inside the pasted text are stripped so it cannot close its own.
3. One model call returns JSON that must match the schema.
4. Code checks every quote. It must be an exact substring of the source after whitespace is normalised, and may not cut a word, so "Java" is not found in "JavaScript".
5. A strong or partial match with no verified CV quote is shown as **Unverified**. The gaps list is built in code from requirements marked `none`.

### Output schema

```json
{
  "usable": true,
  "unusableReason": null,
  "requirements": [
    {
      "requirement": "React",
      "priority": "must_have | nice_to_have",
      "jdQuote": "exact text from the job description",
      "match": "strong | partial | none",
      "evidence": ["exact text from the CV"]
    }
  ],
  "doNotClaim": ["Kubernetes"],
  "talkingPoints": [{ "point": "...", "evidence": "exact text from the CV" }]
}
```

## Decisions

| Decision | Reason | Cost |
| --- | --- | --- |
| Read-only in v1 | A wrong answer can be checked and ignored. A wrong write damages records, and text injected into a job description could trigger it | Users make changes themselves |
| Failed quotes are marked, not retried | One call keeps cost and time predictable, and the user sees the problem | Some reports contain an unverified item |
| Keyword filters, not embeddings | Free, predictable and easy to compare with SQL | Misses synonyms and misspelled names |
| All of a user's rows are read on the server, then filtered in code | Source and notes exist only inside a JSON column, and a personal tracker is small | Would need SQL filters for many thousands of rows |
| A separate script and stylesheet | With the flag off, the page loads nothing new | Uses globals from `app.js` |
| JD Match is added beside the existing AI match check | The spec requires existing features to stay unchanged | Two similar features until one is retired |

## Settings

Model, reasoning effort, temperature, token limits and daily limits come from environment variables, listed in `.env.example`. Temperature is sent only when it is set. Prompts are files in `prompts/`, and `src/lib/assistant/config.ts` selects the version.

## Tests

- `tests/assistant.test.ts`: tools, isolation, citation and quote checks, and what is sent to the model.
- `tests/assistant-database.test.ts`: limits and table access.
- `tests/assistant-api.test.ts`: flag, sign-in, limits, stored data and error messages.
- `npm run eval`: behaviour of the real model. See [the report](../eval/report.md).
