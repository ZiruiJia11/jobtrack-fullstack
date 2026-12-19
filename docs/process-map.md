# Process map: screen a new job and track it

No time savings are claimed here, because none were measured.

## Before

```mermaid
flowchart TD
  A["Find a job posting"] --> B["Scan the table for<br/>earlier applications"]
  B --> C["Read the full job description"]
  C --> D["Compare it with the CV from memory"]
  D --> E{"Apply?"}
  E -->|No| F["Stop, or save for later"]
  E -->|Yes| G["Write the cover letter and apply"]
  G --> H["Add the application<br/>and a follow-up date"]
  H --> I["Scan the table for<br/>follow-ups that are due"]
```

## After

```mermaid
flowchart TD
  A["Find a job posting"] --> B["AI: have I applied here before?"]
  B --> B2["Person: open the cited rows"]
  B2 --> C["AI: JD Match lists requirements,<br/>CV quotes and gaps"]
  C --> C2["Code: check every quote"]
  C2 --> D["Person: read the gaps and<br/>any unverified items"]
  D --> E{"Person: apply?"}
  E -->|No| F["Stop, or save for later"]
  E -->|Yes| G["Person: write the cover letter,<br/>avoiding the do-not-claim list"]
  G --> H["Person: add the application<br/>and a follow-up date"]
  H --> I["AI: which follow-ups are due?"]
  I --> J["Person: contact the employer"]
```

## What changes

| Step | Before | After |
| --- | --- | --- |
| Check for earlier applications | Scan or filter the table | Ask, then open the cited rows |
| Compare the job with the CV | From memory | A list of requirements with quotes from both texts |
| Find follow-ups | Scan the table | Ask. The app's own "Needs attention" card also still works |

## Where AI should not be used

- **Deciding whether to apply.** The report does not know the person's goals, pay needs or circumstances.
- **Confirming work rights, licences or qualifications.** Check the original documents.
- **Writing claims about experience.** The assistant refuses to invent them, and the person is responsible for what they send.
- **Changing records or contacting employers.** The assistant cannot do either.
- **Exact counts for something important.** Use the app's filters, which do not involve a model.
