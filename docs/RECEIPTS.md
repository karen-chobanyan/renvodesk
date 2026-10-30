# Receipt capture and reviewed costs

Owners can turn a project receipt into a reviewed cost from Documents or Budget
and costs. Both entry points open the same project-scoped dialog. Manual entry
works without a running AI service. Extraction is implemented behind server and
company flags; this change does not activate customer companies or deploy it.

## Workflow and financial rules

Documents offers Upload receipt and Read receipt on ready JPEG, PNG, WebP and PDF
files. Budget and costs offers From receipt, with camera capture, upload and a
paginated project-document picker. Receipt uploads reserve owner-only metadata
before uploading into the existing private bucket. Selecting a shared document
requires an explicit restriction step. Existing downloads cannot be recalled;
previously signed links can work until their expiry. New receipt previews use
five-minute URLs; ordinary project-file previews retain their existing lifetime.

The review shows the source beside the existing cost fields on desktop. On phones,
Document and Cost details controls switch panels. An owner must verify the EUR net
amount, date and category, check duplicate candidates, and confirm a separate
expense. Missing amounts and dates stay blank. Gross minus explicitly printed tax
may supply net; no tax rate is assumed. Inconsistent totals clear the suggestion.
Non-EUR, credit notes, multiple receipts and unsupported document types cannot be
posted from an extracted proposal. Negative printed amounts reject extraction.

Save creates an ordinary cost and its source association in one transaction.
Editing and voiding continue through existing cost services, exact-cent validation
and revision checks. The summary RPC remains authoritative; receipt handling never
sums the paginated ledger, changes budgets or updates estimates. Attach to existing
cost requires an active, unlinked cost at its loaded revision and preserves all
financial fields. One file can have only one cost, and one cost only one receipt.
There is no unlink or repost operation, including after voiding. Deleting source
bytes preserves the cost and the association to its metadata tombstone.

Same-request retries retain both IDs and the reviewed payload. An uncertain save
freezes the form until that exact operation is retried; it cannot silently submit
changed input. A competing request for the same file resolves to the original
cost, including a voided cost. SHA-256 duplicates across different uploaded files
are best-effort warnings within the company. A linked exact-byte match skips the
paid extraction and offers the existing cost or manual separate entry. Amount/date
candidates use the whole company (within three calendar days), including voided
costs. The query returns up to 21 rows so the UI displays 20 and indicates more.
Candidates are checked again before save; a newly found candidate requires review.
A separate-expense reason is retained when candidates exist. Matching failures
require an explicit acknowledgement; different scans can evade detection.

## How the Fastify code fits together

`apps/api/src/app.ts` registers the receipt routes alongside site notes. It creates
one execution-capacity function shared by both runners, so the default maximum of
four jobs applies to their combined work. There is one API process and no new queue
service. Supabase remains the authentication, database and Storage boundary.

1. `receipt-routes.ts` uses Fastify JSON schemas for UUID parameters and request
   bodies. `authenticate` verifies the bearer identity; `ownerProject` loads the
   scoped project under the caller's permissions. Responses use `no-store`.
2. `receipt-store.ts` sends constrained RPCs and reads to Supabase using the public
   application key plus that caller's token. It never substitutes a service key.
   The database begins or recovers the durable job, checks opt-in and allowances,
   serializes starts, and returns an outcome. Only `created` is executed.
3. The runner rereads the job and source, downloads the selected immutable object,
   and bounds transferred bytes. It never accepts a browser-supplied path or URL.
   `receipt-preflight.ts` checks format headers and image dimensions (40 megapixels),
   and uses an isolated PDF.js worker for a five-page limit. The worker has a
   128 MiB V8 heap cap and a ten-second deadline. These are resource and format
   checks, not malware scanning or proof that every image can be decoded.
4. A hash is persisted before extraction. The store checks same-company linked
   hashes before the provider call. Otherwise `receipt-analyzer.ts` sends inline
   image/PDF bytes, fixed extraction instructions and a strict JSON output schema
   to the existing OpenAI provider. There are no tools for financial writes or
   external document navigation. `store: false` is set. The default model is
   `gpt-6-luna`; the prompt/schema hash versions reusable results.
5. `receipt-contract.ts` bounds the response and validates dates, categories,
   evidence pages and exact decimal strings. This module is pure shared data code;
   importing it into the browser does not import the provider adapter or secrets.
6. The store completes the job only while its lease, source and authorization
   remain valid. The browser polls after two seconds, then five, with a four-minute
   bound; closing stops polling, not the running job. Reopening discovers the link
   and latest analysis using RLS-scoped reads. Unsaved owner edits stay in memory.
7. The owner saves through `create_cost_from_receipt` or `attach_receipt_to_cost`,
   not through the model. Workspace cache invalidation refreshes costs, summary,
   Documents, overview and journal. A targeted query focuses saved costs outside
   the first loaded ledger page.

The overall execution deadline is 240 seconds; the database lease is initially
300 seconds. Queue time counts against the lease. A restart does not replay paid
calls: unfinished jobs become lease-expired and require a new explicit attempt.
Provider requests have a 90-second timeout and no automatic retry. Logs contain
bounded failure codes, analysis IDs, model and duration, never raw content or URLs.

## Database boundaries and retention

Migrations `20261019142105` and `20261019145836` add:

- `project_files.visibility`: project or owners. Owner-only records are hidden
  from members in metadata, Storage queries and historical file journal events.
  The restricted visibility cannot be reversed with a browser update.
- `receipt_analyses`: owner-read only, no direct client writes, same-project file
  FK, request uniqueness, bounded result/usage, status and lease timestamps.
- `project_cost_receipts`: immutable owner-read association with same-company and
  same-project foreign keys and unique file, cost and request identifiers. It stores
  the reviewed input and acknowledgements as business records.
- `receipt_fingerprints`: owner-read SHA-256 values retained with file metadata,
  separate from transient extraction. Fingerprints never grant file access.
- Private settings, company entitlements and durable daily/monthly counters. The
  initial limits are ten started attempts per company/day and 200 globally/month,
  using Europe/Brussels calendar boundaries. Failures consume allowance; reuse does
  not. Receipt and voice counters are separate, but starts share a per-user lock
  and one combined running-job limit. Clients cannot refund usage or enable AI.

Create/attach lock the file before the cost. Deletion locks that same file before
purging analyses. A deletion race therefore either preserves an already committed
cost or rejects a new acceptance. Link uniqueness survives cost voiding and source
deletion. There is no cascade removing financial records.

Completed extraction is readable for 30 days, then RLS hides it even before the
scheduled purge. `purge-receipt-analyses` runs daily at 03:27 in the database cron
schedule, clears expired result content and closes expired leases. Source deletion
clears extracted content immediately and rejects late completion. Originals,
accepted cost notes, links and hashes have a separate business-record lifetime.
Database backup alone does not back up the source files.

`store: false` does not establish zero provider retention or EU residency. Operator
verification of provider agreements, account/model data controls and actual region
is required before any customer opt-in. FR/EN in-product disclosure and privacy
copy describe conditional receipt processing and the distinct retention lifetimes.

## Configuration and activation

- Browser: `VITE_AI_RECEIPTS_ENABLED=false` by default. Manual linking remains
  available. This flag controls presentation and cannot authorize a paid call.
- API: `AI_RECEIPTS_ENABLED=false` by default, plus server-only `OPENAI_API_KEY` and
  the existing allowlisted `OPENAI_API_ORIGIN` configuration.
- Runtime: receipt extraction requires Node 22.13 or newer supported by the pinned
  PDF.js 6.3.289 runtime (Apache-2.0). Startup rejects an enabled receipt service on
  older Node. The worker's local compatibility shim allows repository Node 20 unit
  checks; it is not a production-support claim. The web application's existing
  runtime is unchanged. Review the VPS runtime before enabling this flag.
- Database: an operator must explicitly enable the intended company's row in
  `private.ai_receipt_entitlements`. Do not add browser grants. Review the combined
  voice/receipt budget before opt-in. No company was enabled by these migrations.
- Package `prompts/` beside `dist/`, including both receipt prompt and PDF worker.
  Restart the single API process after prompt changes. Follow API deployment docs;
  no production commands are part of this implementation.

Disable new extraction with the server flag or company entitlement to roll back
activation. Keep tables, manual costs, links and the purge job. Do not drop records
or release a receipt association as an operational rollback.

## Verification and pilot gates

Deterministic tests use synthetic data and mocked providers. Receipt contract,
provider adapter, file preflight and authenticated route tests cover validation,
refusals, malformed output, bounded files, replay and no financial side effects.
Browser checks cover both entry points, unchanged proposals, missing net values,
lost-save retry, dirty-close preservation and the permanent link after voiding.
The fictional demo has no upload/provider calls and resets on reload.

Rollback SQL suites on the designated development project verify owner/member/
outsider/anonymous boundaries, historical activity and Storage row visibility,
atomic linking, changed-payload retries, voided totals, default opt-out, durable
allowances, reuse, stale attachment, expiry and deletion/late-result behavior.
Existing cost, file and voice job SQL suites provide regression coverage. The old
file test was updated to the metadata-aware upload helper introduced by quotas.

Before a customer pilot, separately verify real Storage API upload/sign/download/
delete with disposable owner/member accounts, two-connection races (accept/accept,
accept/delete, begin/begin, attach/edit and allowance contention), deployed Node/API
packaging, cron monitoring and original-file backup. SQL Storage row tests and
mocked browser requests do not prove HTTP Storage behavior. Build and independently
label at least 40 synthetic/consented documents, including blurred, rotated,
multipage, ambiguous, mixed-tax and hostile-text cases; run an authorized provider
evaluation and record accuracy, latency and cost. No paid evaluation or production
activation is implied by passing deterministic tests.

### Verification results on 2026-10-19

- `pnpm lint`, `pnpm typecheck` and `pnpm test`: passed; 134 tests in 29 files.
- `pnpm build`: web prerender and API build passed; Vite reports large chunks in
  the existing application/editor bundles. No deployment followed.
- Full mocked Playwright run: 210 passed, three skipped, one mobile sketch-restore
  timeout. A focused rerun of both sketch and receipt suites passed all 14 checks.
  The stale estimate-navigation locator discovered in the first run was corrected
  and its desktop/mobile checks passed. Receipt checks passed throughout the final
  full run, including manual fallback and attaching an existing cost.
- Development rollback SQL: `receipt_costs.sql`, `receipt_jobs.sql`,
  `cost_isolation.sql`, `file_isolation.sql` and `site_note_analyses.sql` passed.
  Receipt failures roll back the cost/link transaction; same-company wrong-project
  requests are rejected. No live Storage HTTP or concurrent-connection claim.
- API release packaging passed, including prompt and worker assets plus pinned
  production dependencies. The packaged parser successfully inspected a synthetic
  PDF under the available Node v23.1.0 runtime. This is a local packaging check,
  not validation of the VPS runtime.
- FR desktop and phone review screenshots were inspected; source/details switching,
  shared form controls and long localized text remain readable. EN mocked live
  screenshots were also inspected; source bytes there are a synthetic tiny PNG.

No model-quality percentage, provider billing result, production availability or
EU processing guarantee is established by these checks.
