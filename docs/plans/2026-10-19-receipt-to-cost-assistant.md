# Receipt-to-cost assistant — implementation plan

Date: 2026-10-19. Status: proposal, ready for review; implementation has not started.
Expands P5 of the [product roadmap](2026-09-30-product-roadmap.md).
All checkboxes below describe future work. This plan does not authorize deployment,
paid provider calls, or changes to live customer data.

## 1. Outcome and MVP boundary

An owner can start from either Documents or Budget and costs, select one receipt,
review an extracted proposal against the original, and explicitly save one normal
project cost with a durable receipt link. The saved cost contributes immediately
to the existing server-calculated summary and activity journal.

The AI extracts and suggests. The owner determines the recorded expense; existing
cost rules and database permissions remain authoritative.

MVP scope:

- Owners only; one receipt/supplier invoice, one project, one cost, one category.
- JPEG, PNG, WebP and PDF, within the existing 10 MiB upload cap. Proposed PDF cap:
  five pages, enforced before provider submission. No silent page truncation.
- FR/EN interface. Evaluate French and English receipts initially; do not claim
  support for every document language. Dutch extraction can be evaluated separately.
- EUR expenses excluding tax, with the existing positive amount, date, description
  and notes limits. Printed tax/gross figures help review; they are not accounting.
- Upload/camera capture, existing-file selection, durable analysis, editable review,
  duplicate checks, atomic cost/link creation, source preview and recovery.
- A manual-entry fallback remains available when AI is disabled, limited or fails.

Out of scope: line-item allocation, splitting across projects/categories, batches,
credit notes/refunds, foreign-exchange conversion, tax deductibility, VAT returns,
invoice issuance/payment tracking, supplier directory, email ingestion, automatic
posting, offline synchronization and HEIC conversion.

## 2. Verified integration points

| Existing component | Existing behavior | Planned change |
| --- | --- | --- |
| `src/features/files/project-files.tsx` | Paginated documents, camera/upload, previews, deletion, voice-note analysis | Receipt action, result/link status and shared receipt workflow launcher |
| `src/features/files/file-service.ts` | Reservation → upload without upsert → ready; retry, preview/signing and deletion | Scoped receipt picker reads, receipt visibility on reservation, lifecycle integration |
| `src/features/files/file-model.ts` | 10 MiB cap, explicit MIME list, HEIC rejection | Receipt-specific subset; preserve ordinary attachment types |
| `src/features/costs/project-costs.tsx` | Cost create/edit/void, independent summary and ledger queries | Add-from-receipt entry, receipt links, exact-cost focus and targeted invalidation |
| `src/features/costs/cost-dialogs.tsx` | Dirty guards, frozen edit snapshots, explicit conflict reload | Reuse fields in review; allow explicit acceptance of a valid unchanged AI proposal |
| `src/features/costs/cost-service.ts` | `saveCost`, UUID recovery, revision-safe updates, aggregate RPC | Add receipt-aware create/attach calls; retain ordinary manual create/edit behavior |
| `src/features/costs/cost-model.ts` | Exact amount parsing; description ≤200, notes ≤2,000; amount 1–999,999,999 cents | Apply the same rules to reviewed receipt input, on both client and server |
| `apps/api/src/site-note-*`, `analysis-store.ts` | Authenticated analysis, durable job state, in-process execution, polling, limits | Follow the pattern with receipt-specific contracts; share only proven low-level utilities |
| `src/features/projects/saved-project-page.tsx`, `saved-project-overview.tsx` | Persistent tabs and refreshed overview | Host one project-scoped receipt controller; refresh relevant previews without resetting editors |
| `src/features/activity` and database source triggers | Successful cost/file writes generate journal events | Preserve transactional events and hide owner-only receipt activity from members |
| `src/features/demo/demo-files.tsx`, `demo-costs.tsx` | Fictional in-memory counterparts | Simulate both routes and failure/review states without provider/storage calls |

Important differences from a simple prefilled form:

- `CostEditorDialog` currently disables submission when the draft is unchanged.
  AI proposals must be accept-able without requiring a meaningless edit. Separate
  “changed from initial fields” from “unaccepted proposal”; do not relax ordinary
  edit-dialog dirty checks. Closing an unaccepted proposal requires a discard warning.
- `saveCost` only makes retries with the same cost UUID safe. Two tabs can generate
  different UUIDs, so receipt uniqueness needs a database invariant.
- Documents already resolve a `file` focus ID outside the first loaded page. The
  cost ledger needs equivalent targeted lookup/focus, including voided records;
  its current `getCost` deliberately rejects voided records for editing.
- Original files are currently member-readable, while financial records are
  owner-only. Owner-only extracted fields alone would not protect receipt prices.

## 3. Product decisions proposed for this milestone

These are concrete recommendations, not already approved architectural decisions.
Record the chosen behavior in a new decision record before dependent coding.

| Decision | Recommendation | Consequence |
| --- | --- | --- |
| Receipt visibility | Owner-only receipts within the existing private project-files bucket | Narrow file metadata/Storage/activity policy changes are required; review this scope before implementation |
| Existing shared document | Explicitly restrict it to owners before receipt processing | Do not silently change sharing; existing downloads cannot be recalled and issued signed URLs may remain usable until expiry |
| Cost cardinality | One receipt file may be attached to one cost for its lifetime | Edit the cost to correct it; voiding does not silently make the receipt available for a second cost |
| Missing net amount | Allow exact gross minus explicitly printed aggregate tax; otherwise require manual net entry | Never assume a tax rate or interpret gross as net |
| Analysis persistence | Keep extracted content for 30 days; purge on source deletion | Original file and accepted cost have separate lifecycles |
| Provider/model | Reuse the existing provider integration; select an allowlisted image/PDF-capable model after fixture evaluation | No model/pricing claim or extra provider adoption is implied |
| Pilot limits | Receipt-specific opt-in, initially 10 attempts/company/day and 200/month globally | Proposed conservative limits; instrument actual usage before changing them |

If owner-only receipt storage is not accepted, revise the plan explicitly to
disclose member visibility. Do not implement a UI that implies financial privacy
while leaving the source document accessible to members.

## 4. Documents journey

1. The owner uploads through the existing document workflow or chooses an existing
   JPEG/PNG/WebP/PDF. Add an “Owner-only receipt” option before new receipt uploads
   are reserved; ordinary documents retain their current default visibility.
2. A ready eligible document offers **Read receipt / Lire le justificatif** in
   its action menu. Pending/deleting files cannot start analysis. Audio retains
   its existing site-note action. File type alone never proves it is a receipt.
3. For a currently shared document, show a concrete “Restrict to owners and
   continue” step, including the prior-download/URL limitation. On confirmation,
   perform the scoped restriction first, then continue. Cancel leaves sharing intact.
4. Explain that this selected document is sent to the configured AI provider,
   results need review, and a new analysis consumes allowance. Upload alone does
   not start a paid analysis. Reopening an existing result does not consume allowance.
5. Start or resume the durable job. The file row displays Reading, Ready to review,
   Failed or Cost recorded as appropriate, independently of the file upload state.
6. On success, open the shared review. On failure, retain the uploaded file and
   offer retry or manual cost entry with the same receipt link.
7. After explicit save, stay in Documents, show **Cost recorded** and **View cost**.
   Budget totals, ledger, overview and activity become stale/refetch without forcing
   navigation. The file action now opens the existing cost rather than creating another.

Rejecting/closing a proposal does not delete the receipt or create any expense.
The saved extraction remains reopenable within retention; unsaved owner edits are
memory-only and are lost on confirmed discard/navigation.

## 5. Budget and costs journey

1. Preserve the main **Add cost** action. Add a secondary **From receipt / Depuis un
   justificatif** action in the same toolbar, including the empty state.
2. Offer **Take photo**, **Upload file**, and **Choose project document**. Reuse
   current camera track cleanup, upload progress, cancellation and retry behavior.
   New files are reserved as owner-only from the outset; there must be no temporary
   member-readable upload window.
3. The existing-file picker filters eligible MIME/state on the server before
   20-row pagination. It is scoped to the current company/project. Show attachment
   status; already linked receipts open their cost. Do not download every file.
4. New files follow reserve → upload → finalize. Only ready files enter analysis.
   If upload succeeds but analysis fails, keep the single document and retry only
   analysis. A lost upload response is verified using the original reservation ID.
5. Continue through the same sharing check, provider disclosure, job and review
   used by Documents. Both routes target the same file/analysis/link records.
6. On save, remain in Budget and costs, focus the saved ledger row and show its
   receipt link. In Documents the file already exists and reads **Cost recorded**.

For a cost previously entered manually, let the owner choose **Attach to existing
cost** during duplicate review. Use a scoped paginated picker, show the existing
amount/date/description, and confirm attachment separately. Attachment does not
overwrite financial fields. Amount/date discrepancies require explicit acknowledgement.

Suggested navigation: retain the existing project route; use
`?tab=budget&cost=<id>` and the existing `?tab=documents&file=<id>`. A proposed
`receipt=<fileId>` parameter may reopen the review, but it must never start paid
processing merely by opening a link. Fetch jobs and links by scope on reload.

## 6. One shared review experience

Desktop: original image/PDF on the left, editable cost fields on the right. Mobile:
switch between Document and Cost details while retaining the draft. Avoid stacked
modal dialogs; the receipt workflow owns one dialog with explicit steps. Reuse
the PDF/image viewer engines, loading behavior and signed-URL expiry handling.

| Information | Review behavior | Permanent destination |
| --- | --- | --- |
| Description | Suggested from visible content, editable, ≤200 characters | `project_costs.description` |
| Category | Suggested materials/labor/subcontractors/other; explicit owner choice if unresolved | Existing category column |
| Expense date | Printed transaction/invoice date; missing/ambiguous remains empty, never defaults to today | Existing calendar-date column |
| Net amount | Printed or deterministically derived, clearly labelled EUR excluding tax | Existing integer-cent amount |
| Supplier/reference | Display if present; owner may edit/retain in bounded cost notes | Notes only in MVP; no new supplier domain |
| Printed gross and tax | Read-only source context and consistency warning | Temporary analysis, not tax/accounting columns |
| Field evidence | Short excerpt and page number when available; link to that page | Temporary analysis |
| Source | Original filename, visibility and preview | Durable file/cost relationship |

Use “Not found”, “Ambiguous”, “Calculated from printed totals”, and “Check against
document” instead of uncalibrated confidence percentages. Model-provided quotations
are suggestions to inspect, not independently verified OCR evidence. Validate page
bounds; do not claim pixel highlighting without reliable coordinates.

Primary action: **Save cost / Enregistrer le coût**. It is enabled when required
fields are valid, the owner confirms the net amount/date, blocking issues are
resolved and no linked cost already exists. Submission is an explicit acceptance
even if no field was edited. Manual mode uses the same validation and link transaction.

Re-analysis never replaces dirty inputs. Offer a separate proposed result and
explicit replace/discard choice. Failed saves retain inputs and request ID. An
expired preview can be refreshed without losing the form; avoid putting signed
URLs in route parameters, persistence, logs or analytics.

## 7. Extraction and financial validation contract

The provider returns one bounded structured object, not executable instructions:

- `documentKind`: receipt, supplier_invoice, credit_note, other, unknown.
- `documentCount`: one, multiple, unknown; merged receipts are not automatically summed.
- Nullable currency, supplier, document reference and expense date.
- Nullable net, gross and aggregate-tax **decimal strings**, normalized with a dot;
  optionally a bounded list of printed tax amounts to explain a total.
- Suggested description/category, per-field evidence with optional page, warnings.
- Explicit missing/ambiguous fields. Do not infer project IDs, company IDs, paid
  status, bank information, tax eligibility or customer approval.

The server parses the object against a strict schema and applies these rules:

1. Convert bounded decimal strings to exact integer cents. Reject exponents,
   NaN, excessive precision, overflow and malformed locale conversion. Never
   trust floating-point arithmetic or the provider's calculated net amount.
2. If net/gross/tax are all printed, require net + tax = gross exactly. A mismatch
   requires owner correction and acknowledgement; do not silently tolerate rounding
   differences or choose whichever total looks plausible.
3. If only gross and aggregate tax are printed, derive net deterministically and
   label the derivation. If aggregate tax is unavailable or its breakdown is
   incomplete/ambiguous, leave net blank. No rate assumptions, including zero tax.
4. Validate a real YYYY-MM-DD calendar date in 1900–2100. Missing or ambiguous
   dates require input. Never substitute a due date for an expense date silently.
5. Enforce current cost limits: 1–999,999,999 cents, allowed category, required
   description ≤200, notes ≤2,000. Do not truncate data without review.
6. Foreign currency, credit notes, multiple documents, zero/negative totals and
   non-receipts cannot be posted by this flow. Explain the unsupported case.
   Unknown currency requires owner verification; never silently default to EUR.
7. Invalid extraction fields may yield a partially usable review with blank
   required fields. Malformed output, refusal and truncated responses have explicit
   outcomes. A valid JSON schema does not establish factual correctness.

MVP records the whole document in one category. If allocation is necessary, leave
the assisted flow; do not implement silent partial costing. This is expense
capture, not proof that a supplier invoice was paid or an accounting/tax treatment.

## 8. Database, visibility and lifecycle design

Use migrations and generated types. Proposed names below are contracts to finalize
before coding, not existing schema.

**File visibility.** Add a constrained `visibility` field to `project_files`, with
`project` as the backfill/default and `owners` for receipts. Owner-only reservation
sets it atomically on insert. Grant only the necessary insert column; restrict
existing files through a narrow owner-authorized RPC with expected current state.
Do not introduce arbitrary browser updates to metadata or object paths.

Update metadata RLS and audit every Storage SELECT/list/sign/download policy so
owners see both classes and members see only project-visible files. Keep all
upload/delete/quota invariants, including immutable keys and account-first quota
locking. No new bucket or duplicate byte copy is required.

Receipt upload/deletion events must also be owner-only. Activity reads must
consult current file visibility for historical events after restriction; avoid
leaking filenames or stale event payloads through the journal/overview. Existing
shared downloads and signed URLs cannot be retroactively made secret. Newly issued
receipt preview URLs should have a short explicit lifetime (proposed five minutes).
Invalidate visible caches on restriction, without claiming to erase another device.

**`receipt_analyses`.** Include organization/project/file IDs, analysis/request IDs,
requester, status, model/prompt/schema versions, timestamps, lease, usage,
failure code, nullable validated extraction, expiry and purge metadata. Use
composite same-company/project foreign keys to the file; add the required composite
unique target keys. Retain operational metadata after purging extracted content.

Statuses: queued → extracting → ready | failed. Content expiry/deletion is a
separate purged condition. Add owner-only reads with expiry filtering; no direct
browser INSERT/UPDATE grants. Follow constrained invoker-wrapper/private-function
patterns for begin/advance/complete/fail, with fixed search paths and revoked default
PUBLIC execution. Store result content only at successful completion.

The existing owner-token model permits an owner to fabricate advisory analysis in
their own company. That is acceptable only because output is owner-only, non-authoritative
and never authorizes a write. Validate the accepted cost independently. Do not
describe the analysis as certified evidence or use it for billing authorization.

**`project_cost_receipts`.** Add an owner-only relationship containing organization,
project, file and cost IDs; optional analysis ID; accepted-by/at; and bounded review
acknowledgements. Same-project composite foreign keys apply to every referenced
record, including the analysis's source file. Unique file association for the
company prevents reuse; unique cost association gives the MVP one receipt per cost.
No direct insert/update/delete grants. Accepted acknowledgements record the user's
review, not guaranteed extraction accuracy. Do not copy the entire model response here.

**Create/attach RPCs.** Add `create_cost_from_receipt` and `attach_receipt_to_cost`
using the caller token. These functions must:

1. Validate owner membership and all company/project/source relationships.
2. Lock the file, then the association/existing cost in a documented consistent
   order; recheck ready state and owners visibility. Reuse that order in both RPCs.
3. Resolve replay before inserting: return the existing linked cost for the same
   operation, or a typed already-linked/conflict outcome for a competing operation.
   Keep a stable cost/request UUID across uncertain responses. A reused UUID with
   different input cannot overwrite or falsely acknowledge a new edit.
4. Validate reviewed cost fields at the trusted boundary. For attach, match the
   expected cost revision and require an active, unlinked cost. Do not edit its fields.
5. Insert the cost and association in one transaction, or attach atomically. Existing
   cost triggers validate rows and generate exactly one financial journal event.
   A failure anywhere rolls back both records. Attachment may have a bounded
   owner-only source-triggered event; never append activity from the browser.

Manual create remains on `saveCost`; manual create **with a receipt** uses this
transaction without requiring a successful analysis. Edits and voids continue to
use existing revision checks and cannot change the immutable receipt association.

Source deletion uses Storage API → verified absence → metadata finalization as
today. Moving to deleting immediately clears extraction content and rejects late
job completion/new acceptance. Accepted cost/link rows remain, pointing to the
file tombstone with “Receipt deleted”. Do not cascade-delete or void a cost. The
deletion confirmation explains that the financial entry remains. A deletion racing
acceptance must serialize: either acceptance commits first and survives deletion,
or the create is rejected. Quota is never freed by analysis expiry.

Voiding excludes the cost from totals as today, retains its receipt association,
and displays “Linked to voided cost”. Reposting/repairing an incorrectly associated
receipt is explicitly deferred; do not bypass this restriction by a hidden retry.

## 9. Duplicate detection and recovery

Distinguish three problems:

| Situation | Required behavior |
| --- | --- |
| Same request submitted twice | Same durable job/result or same cost/link; no second execution or financial event |
| Same file accepted from two tabs or two analyses | Database unique association allows one cost only; losing tab opens the existing record and preserves its unsaved input for inspection |
| Same physical receipt uploaded as another file | Best-effort duplicate warning, not an unsupported exactly-once promise |

For the last case, compute SHA-256 from server-downloaded bytes and compare within
the company only. Keep this fingerprint in owner-only receipt metadata, separate
from transient extraction, with a documented retention lifetime matching the
receipt association. It must never authorize access or bypass quotas. Before a
paid extraction, check for an already linked exact-byte match and offer its cost.
Recheck candidates before save, including concurrent completions. An owner can
acknowledge an exact-byte candidate when genuinely separate, with a recorded reason;
same-file association itself cannot be overridden.

Add a bounded, server-side candidate query for existing costs with the reviewed
amount and date (proposed ±3 calendar days), including other projects in the same
company. Match descriptions only as a hint; suppliers/references are not structured
in existing costs. Return candidate links and whether more results exist. No global
customer search and no inference from the first ledger page. Different scans may
escape detection; say so. If the duplicate check fails, retain the draft and require
an explicit retry or acknowledgement that duplicate checking was unavailable.

An unknown save outcome offers Verify/retry with the same ID. Do not generate a new
cost ID on every click, after polling, or when reopening an already-linked receipt.
An analysis retry after a known terminal failure uses a new request ID and may
consume allowance again; a network retry of an unknown POST outcome reuses its ID.

## 10. Fastify/API execution

Fastify handles HTTP validation and authentication; a gateway loads authorized
file bytes; an analyzer calls the provider and validates its response; a job runner
controls deadlines/concurrency; a store persists state through constrained RPCs.
This separates HTTP failures, extraction errors and database outcomes so each can
be tested without making provider calls. The analyzer has no cost-write tool.

Proposed API routes:

| Route | Purpose |
| --- | --- |
| `POST /api/v1/organizations/:organizationId/projects/:projectId/files/:fileId/receipt-analysis` | Body `{requestId}`; 202 queued/existing, 200 reusable ready result, or typed refusal |
| `GET /api/v1/organizations/:organizationId/projects/:projectId/receipt-analyses/:analysisId` | Poll running/ready/failed/purged state |
| `GET /api/v1/organizations/:organizationId/projects/:projectId/files/:fileId/receipt-status` | Discover linked cost/latest usable result/active job after reload |
| `GET /api/v1/organizations/:organizationId/receipt-ai-status` | Configuration, company opt-in and remaining allowance |

Review acceptance uses the cost-service RPC calls above; it does not call the
model. Responses use `Cache-Control: no-store`. Return stable error codes for
disabled, limit reached, forbidden/unavailable, unsupported file, malformed file,
too many pages, provider refusal, timeout, lease expiry and source deleted.

Server sequence:

1. Verify bearer identity and owner membership, validate IDs, and reread the scoped
   ready owner-only file. Never accept client object paths, URLs or bytes as trusted.
2. Begin/recover the job with durable idempotency and allowance checks. Reuse only
   unexpired results for the same file, prompt, schema and model versions. Prevent
   duplicate active analyses for a file even across owners; begin serializes checks.
3. Download through authenticated Storage with the caller token. Enforce byte/MIME
   checks, inspect actual format, compute hash and validate PDF pages/image bounds.
   Reject corrupt/encrypted/oversized inputs; never fetch external document links.
4. Send only the selected bytes and extraction instructions. No team roster,
   customer directory, project finances or signed Storage URL is required.
5. Parse/validate the response and persist the result only if the lease, current
   authorization and file state still permit completion.

Use direct image/PDF input on the existing provider, with a strict output schema
and `store: false`; prefer inline bytes over creating persistent provider Files.
OpenAI documents base64 PDF input, but the selected model must support the actual
modalities. Structured output can still be factually wrong, hence validation and
review. [File inputs](https://developers.openai.com/api/docs/guides/file-inputs),
[structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs).

Investigate the already installed `pdfjs-dist` for bounded Node-side PDF inspection
before adding a parser. Its browser presence does not establish API runtime
compatibility. Prototype timeout/memory/page-count handling, review licensing and
Node compatibility, and explicitly declare any API runtime dependency. Proposed
image limit: 40 megapixels; determine dimensions safely without unbounded decode.
No malware-scanning claim follows from format validation.

Keep jobs in the existing single Fastify process. Share one process-wide capacity
limit with voice analyses (initially the current four), avoiding four voice plus
four receipt calls accidentally running together. Keep typed domain-specific jobs,
not a new workflow engine. Bound download/parse/provider operations with abortable
timeouts and memory limits. A parser that cannot be interrupted needs an isolated
worker-thread deadline, not an ineffective Promise timeout.

Use the current 240-second execution deadline/300-second lease as initial bounds,
with bounded queued lifetime and browser polling backoff. Queue time counts toward
lease handling; start must revalidate expiry and never resurrect a purged job.
Process restarts eventually surface lease_expired; no unattended replay of paid
calls. Closing the dialog stops polling, not the server job. JWT expiry/revocation
can prevent persistence; fail clearly or let the lease expire, never add a broad
service-role fallback.

The proposed receipt allowances are separate from voice counters and off by default;
count all started attempts, including failures. Reused results are free. Combine
the two configured budgets in the rollout cost review, add a bounded shared
per-user running limit across the two domains, and preserve site-note behavior in
regression tests. No client-callable refunds or automatic provider retry loops.

## 11. Frontend state, retention and operational behavior

- Introduce `src/features/receipts` for typed extraction models, FR/EN copy, service
  client, polling hook, source picker and shared review. Keep file transfer in files
  and cost persistence/calculations in costs. Extract cost fields for reuse instead
  of duplicating the entire cost editor.
- A project-scoped controller prevents two receipt dialogs from being open across
  persistent tabs. Query keys include user, organization, project and file/analysis.
  Unmount on identity/company/project change and clear sensitive draft state.
- After save/attach, invalidate the actual `project-costs` ledger/summary keys,
  receipt status/link queries, project files, overview and relevant activity keys.
  Insert/fetch the saved cost for focus if outside the loaded page. Never calculate
  totals from visible rows or optimistically add an amount twice.
- Derive “Cost recorded” from the relationship, not an analysis flag. Derive
  “Ready to review” from the newest usable extraction. Batch status reads for
  displayed files to avoid one API call per row. No global count from loaded pages.
- Preserve dirty cost, budget and project editors during invalidation. Background
  reads do not advance frozen edit revisions or replace review inputs.
- Persist analyses for 30 days after completion, enforce expiry on reads, and run
  a database purge. Purge all extracted supplier/reference/evidence/amount fields,
  not just a summary. Accepted cost notes and its source association are ordinary
  business records and are not deleted by analysis expiry.
- Do not use localStorage for receipt content. Pending edits are memory-only; a
  reopened saved extraction is not recovery of the owner's unsaved edits.
- Log IDs, stage durations, model/prompt versions, usage and bounded failure codes.
  Do not log filenames, suppliers, receipt text, amounts, document bytes or tokens.
  Product telemetry contains only coarse events/counts and follows existing consent.

App retention and provider retention are different. `store: false` is not a
zero-retention or EU-residency guarantee. Verify account eligibility, model-specific
data controls and privacy disclosures before any enabled customer pilot.
[OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data).

## 12. Implementation sequence and checkable deliverables

| Phase | Work | Exit condition |
| --- | --- | --- |
| 0 — decisions and fixtures | Confirm section 3, document state/contracts, create synthetic receipt corpus, choose limits and model evaluation approach | Decision record and expected outputs reviewed; no paid calls needed for schema/UI design |
| 1 — private source and atomic linking | Visibility policies, activity filtering, associations, create/attach RPCs, manual receipt entry and deletion handling | Owner/member/cross-tenant SQL and concurrency tests pass; manual receipt → cost works without AI |
| 2 — extraction backend | Receipt contracts/store/routes/analyzer, bounded preflight, durable jobs, shared execution capacity, quotas and purge | Inject/unit tests pass with mocked provider; malformed and unsupported files cannot post costs |
| 3 — Documents integration | Eligibility action, sharing step, status discovery, shared review, linked-cost navigation | Documents → reviewed cost flow works through real domain call sites under browser mocks |
| 4 — Budget integration | Secondary action, capture/upload/picker, attach-existing, duplicate review, exact ledger focus, cache refresh | Both entry points converge on the same receipt and cannot double-post across tabs |
| 5 — demo and regression | Fictional flow/state fixtures, FR/EN copy, design-system reference and accessible responsive QA | Desktop/mobile demo and live mocked flows match; manual costs, uploads and voice notes regressions pass |
| 6 — controlled verification/rollout | Development migration/type regeneration, SQL/Storage checks, authorized synthetic model evaluation, API deployment/monitoring | Evidence gates below satisfied before company opt-in; deployment is separately authorized |

Checkable work items:

- [x] Write decision record covering privacy, one-to-one linking, amount policy,
  retention, duplicate behavior and provider limits.
- [x] Add additive migration(s), explicit grants/RLS, scoped unique/FK constraints,
  constrained RPCs, source-trigger activity changes and purge/lease maintenance.
- [x] Preserve migration history; target development project `oripsywzngftarbprlgk`
  only. Create filenames through the installed CLI's documented migration command;
  inspect `--help` before use. No reset or changes to another project.
- [x] Regenerate `src/lib/supabase/database.types.ts` before typechecking; never
  manually edit generated types.
- [x] Add receipt model/copy/service/controller/review and integrate both screens.
- [x] Add provider adapter, prompt version hashing and explicit packaging of its
  prompt alongside the built API.
- [x] Update `.env.example` files with public UI flag and server-only configuration;
  keep keys off the client. Backend opt-in remains authoritative if the UI flag is on.
- [x] Update README, AGENTS, DESIGN, API/privacy/retention documentation and P5 roadmap
  status only to reflect verified implementation; retain deployment limitations.

## 13. Verification matrix and release gates

| Layer | Required evidence |
| --- | --- |
| Model/amount unit tests | Exact cents; comma/dot source ambiguities; missing net/tax; mixed printed tax totals; inconsistent sums; zero/negative/overflow; date ambiguity/leap days; unknown currency; field lengths; invalid evidence pages |
| API tests | Anonymous/member/cross-company denial; forged file paths ignored; wrong-project file/analysis; no provider call on disabled or invalid source; byte/page bounds; refusals/truncated JSON; timeouts; token expiry; no sensitive logs |
| SQL rollback tests | Explicit grants; owners-only files/analyses/links/activity; direct write denial; same-company but wrong-project FKs; cost validation; link uniqueness; replay payload mismatch; atomic rollback if journal fails; no cascade cost deletion |
| Two-connection tests | Two tabs accepting one file; two owners beginning analysis; accept versus source deletion; attach versus cost edit/void; quota contention; no deadlocks or double financial events |
| Retention tests | Immediate purge on deleting, expiry hidden before cron, no late completion after purge, ready result reuse before expiry only, accepted cost survives purge, source tombstone keeps link |
| Storage verification | Synthetic owner upload/download/sign/delete; member direct/list/sign/download denial; newly restricted document denial; explicitly verify/document outstanding signed URL behavior; existing quota and no-upsert guarantees |
| Browser tests | Both complete journeys; unchanged proposal can save; missing net blocks; dirty-close guard; unchanged invalid form cannot save; upload and POST lost-response recovery; reopen after navigation; duplicate attach; linked voided cost; source deleted mid-review |
| Cache/UI tests | Documents/budget/overview/activity refresh; beyond-first-page cost and file links; unrelated dirty editors survive; independent summary/list error states; switching company/user clears review |
| Accessibility/localization | Keyboard order, focus return, Escape/discard, labelled errors, status announcements; FR/EN long text and amounts; phone preview/form switching; reduced motion and touch targets |
| Regression | Existing voice-note quota/jobs, file preview/capture/deletion, manual costs, edit conflicts, voiding and demo isolation |

Use synthetic files, not customer documents. Include clean, blurred, rotated,
cropped and long receipts; multipage and scanned PDFs; mixed taxes; tip/change/due
amounts; duplicate scans; pro forma documents; and prompt-injection text inside a
receipt. Distinguish deterministic mock tests from actual extraction evaluation.

Before a pilot, build a held-out set of at least 40 synthetic/consented documents
with independently labelled net/date/currency and unsupported cases. Proposed
quality gate: ≥95% exact net/date/currency on the clearly legible supported subset,
with every known ambiguous/unsupported test case blocking or requiring review.
Report coverage and sample size; this is not a guarantee on arbitrary receipts.
Evaluate selected model/version with authorized provider calls, record cost per
analysis, latency and field correction rates, and retain no raw documents in logs.

Run existing repository checks after implementation:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```

Install Chromium with the documented command if required. Add receipt-specific
tests and run focused suites during development, then the required regression
checks. Browser mocks do not establish database/Storage isolation or provider
quality. Record SQL, live synthetic Storage and provider checks separately.

Production gates: API process and proxy actually deployed/verified; company opt-in
and budgets configured; privacy disclosure current; retention job monitored; all
isolation/concurrency gates passed; original file backup included. Rollback is an
operator flag disabling new analyses while preserving manual costs, source links,
existing results and purging. Do not drop populated tables or delete costs to roll
back the feature. Previously accepted expenses remain editable/voidable normally.

## 14. Planning evidence and limitations

Inspected current file/cost services, dialogs/layouts, persistent project tabs,
site-note job/store implementation, migration patterns, repository guidelines and
the September 30 roadmap. Older prose in API/README contains superseded synchronous
AI descriptions; the implemented job code and decision 030 take precedence here.

Supabase policies must enforce both metadata and Storage access; UI hiding is not
authorization. Explicit grants and RLS are separate controls.
[Storage access control](https://supabase.com/docs/guides/storage/security/access-control),
[row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

Official documentation was checked on 2026-10-19. The Supabase markdown changelog
could not be retrieved in this planning environment (web content-type rejection;
shell DNS unavailable); recheck relevant changes before implementation. No code,
schema, provider call, deployment or application test was performed for this plan.

## Implementation record on 2026-10-19

The user approved implementation with owner-only receipt visibility and a lifetime
one-to-one receipt/cost link, including after voiding. Decision 033 records these
choices. The shared Documents/Budget flow, manual fallback, extraction adapter,
durable jobs, quotas, privacy policies, exact-cent review, atomic linking, source
purge and fictional demo are implemented. The two additive migrations were applied
to development project `oripsywzngftarbprlgk`; types were regenerated with the CLI.

The original planning evidence above describes the pre-implementation state.
Current code behavior, verification and rollout boundaries are documented in
[RECEIPTS.md](../RECEIPTS.md). The schema implementation uses strict structured
JSON output and a separate immutable association table; no new workflow engine
or service credentials were introduced. PDF.js is reused as a pinned API dependency
and requires Node >=22.13 for enabled extraction. Exact-byte duplicate attempts
offer the existing cost or manual separate entry; they do not trigger a second
paid extraction. Company opt-in and server extraction stay off by default.

Pending customer-pilot gates are live HTTP Storage testing, two-connection race
verification, independently labelled provider evaluation (at least 40 documents),
provider/account region and retention review, and production activation. These
are not substitutes for the passing deterministic and rollback SQL checks.
