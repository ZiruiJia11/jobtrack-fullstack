# Design notes

Why JobTrack works the way it does, what each choice costs, and what is still weak.

## Offline sync

**Problem.** The first version merged the browser cache with the cloud rows on every load. A record deleted on one device was uploaded again by another device that still had it cached. Saves made while a sync was running were skipped without warning.

**Design.** The cloud is the source of truth. Each browser keeps a small persisted queue per user: the ids it edited, with the edit time, and the ids it deleted. On load, cloud rows win unless a queued local edit is at least as new. Only queued records are uploaded. After a save, an id leaves the queue only if its edit time has not changed, so an edit made during the request is sent in another pass.

**Trade-off.** Conflicts are resolved per record, and the latest edit wins. If two devices change different fields of one application, the older edit is lost. That is acceptable for one person using several devices. Shared editing would need field-level merging or server-side versions. Edit times also come from device clocks, so a wrong clock can pick the wrong winner.

**Opening offline.** The app had a service worker, but it was registered in a `load` handler that was added after the page had loaded, so it never ran in production. Fixing that exposed two more problems: the sign-in library came from a CDN that was not cached, and an expired token sent offline users back to the sign-in page. The library is now served from this site. While a saved session exists, the app shows that device's own records, and every server request still needs a valid token. The cost is that anyone who can use an unlocked, signed-in device can see its cached records, so signing out offline also removes the saved session.

Code: the sync queue section of [`public/app.js`](../public/app.js). Tests: [`tests/sync.test.ts`](../tests/sync.test.ts).

## Evidence-based AI matching

**Problem.** Asked to compare a CV with a job ad, a model can claim skills the CV does not contain.

**Design.** The agent runs at most four steps. The first two are forced tool calls: one retrieves matching CV excerpts, the other labels each requirement as matched, partial or missing. The final report must match a Zod schema. CV text is marked as untrusted evidence, so instructions hidden in a CV should not be followed.

**What went wrong.** Retrieval first used plain substring matching. "Java" matched "JavaScript" and "AI" matched "email", so the evidence step itself produced false evidence. Short terms now need to match a whole word.

**Trade-off.** Keyword retrieval is free, predictable and easy to test, but it misses synonyms outside a small alias list. Embeddings would find more, at the cost of another service and results that are harder to explain. A CV is short enough that keywords are a reasonable start. The prompt rules reduce invented claims but cannot guarantee there are none, which is why the report shows its evidence.

Code: [`src/lib/agent`](../src/lib/agent). Tests: [`tests/candidate-profile.test.ts`](../tests/candidate-profile.test.ts).

## AI cost limits

**Problem.** The demo is public, and each live analysis costs money.

**Design.** A Postgres function reserves an attempt before the provider is called. It locks the site-wide row, then the user's row, always in that order, so concurrent requests cannot pass the limit or deadlock. If the reservation fails, no AI request is sent. Failed provider calls still count because they can still cost money. There are no automatic retries.

**Trade-off.** A user can lose an attempt to a provider outage. The limits cap the number of requests, not the spend, so a billing limit at the provider is still needed.

Code: [`sql/ai-usage-limits.sql`](../sql/ai-usage-limits.sql). Tests: [`tests/database.test.ts`](../tests/database.test.ts).

## Access control

**Design.** Ordinary writes use the caller's own token, so Postgres row-level security applies even if a route has a bug. Reads, file access and administration use the service role, which bypasses those rules, so their routes check ownership themselves.

**What went wrong.** Both bugs below were in service-role code, where the database could not help:

- An admin save with an existing id could move a record to another user. The route now checks the current owner and returns 409.
- CV downloads checked only that the path started with the user's id. A path such as `my-id/../other-id/cv.pdf` passed the check, and URL parsing then resolved it to the other user's file. Every path segment is now validated.

A third bug was in the browser. Some saved fields were placed in the page without escaping, so a crafted record could add HTML for whoever viewed it next: an admin, or another visitor in the shared demo. Every saved value is now escaped, and only web addresses become links. A content security policy would add a second layer, but needs nonces for the inline scripts first.

**Next step.** Move reads and file access to the caller's token too, so the service role is left only for administration.

Code: [`src/lib/storage-path.ts`](../src/lib/storage-path.ts), [`src/app/api`](../src/app/api). Tests: [`tests/api.test.ts`](../tests/api.test.ts).

## Importing job ads

**Problem.** A server that fetches any URL can be used to reach internal services.

**Design.** Only standard HTTP(S) ports are allowed. Hostnames are resolved and rejected if any address is private, and every redirect is checked again. Responses are limited to 2 MB, five redirects and 15 seconds per request. Extraction prefers the page's structured `JobPosting` data and falls back to common page markup. Nothing is saved until the user submits the form.

**Trade-off.** The address is checked before the request, and the request then resolves the name again. A hostile DNS server could change its answer in between. Closing that gap means connecting to the address that was checked.

Code: [`src/lib/job-import.ts`](../src/lib/job-import.ts). Tests: [`tests/job-import.test.ts`](../tests/job-import.test.ts).

## Known limitations

- The frontend is one plain JavaScript file of about 2,500 lines. It has no build step, but it is hard to navigate and has no type checking. Splitting out the sync queue would be the first step.
- The "success probability" is a simple rule based on stage, timing and past outcomes. It is not a trained model.
- The admin user list reads only the first 100 accounts.
- The database tests use one connection, so they cover the limit rules but not simultaneous requests.
- There is no end-to-end browser test in CI.
