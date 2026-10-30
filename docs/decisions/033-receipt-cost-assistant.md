# 033 — Receipt capture and reviewed costs

Date: 2026-10-19. Status: accepted and implemented; extraction activation pending.

The owner approved the receipt-to-cost plan, owner-only receipt visibility and
one receipt linked to one cost for its lifetime, including after voiding.

Receipts use the existing private project-files bucket with an owner-only
visibility flag. Existing shared documents require an explicit restriction step;
previous downloads and issued signed URLs cannot be recalled. Metadata, Storage
and historical activity reads all enforce the same restriction.

AI proposes fields; an owner explicitly reviews them. An atomic RPC creates the
cost and immutable receipt association. Retries reuse the request ID, and a unique
source association prevents duplicate acceptance from different tabs. Deletion
purges extraction but retains cost and link to the file tombstone. Voiding retains
the association. No VAT assumptions, currency conversion or payment status.

Receipt analysis uses the existing Fastify process and caller-token authorization,
with durable jobs, limits and 30-day content retention. It is disabled by default.
Model output is advisory, not authenticated financial evidence. Provider evaluation
and production activation require separate verification; implementation does not
imply provider quality, residency or deployment verification.

See ../plans/2026-10-19-receipt-to-cost-assistant.md for contracts and test gates.

Development migrations are applied and generated types are refreshed. See
[implementation and verification](../RECEIPTS.md) for the shared flow and release gates.
