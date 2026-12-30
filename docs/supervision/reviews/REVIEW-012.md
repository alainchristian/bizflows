# REVIEW-012 — commit `7cd8e46` (Parts A, B, C)

**Verdict: REWORK** (one item). Everything asked for works; converting a lead needs a lock.

## Verified (Node 24, empty database)
- tsc, 247 unit, 25 migrations, revert and re-run of 015, 210/210 end-to-end (3 runs and 3 database time zones, default parallel settings), 138 frontend, both builds.
- A: draft quotation and invoice keep and show the customer and line item when the lists arrive late.
- B: create and edit customers; blank, invalid and unknown fields refused; other business 404/403; suspended 403; audit written; on screen, the no-e-mail error links to the customer and sending then works.
- C: lead edit, 409 after conversion, Edit hidden for converted leads.

## Required
**G1. Lock the lead while converting or editing it.** Both read the lead without a lock.
- A conversion and an edit sent together: in 23 of 25 tries the edit returned 200 and the lead shows the new details, but the new customer has the old ones. A converted lead must not be editable.
- Two conversions sent together: in 17 of 20 tries two customers were created for one lead. This fault is older than this branch.

Required: in both `convert` and `update`, read the lead `FOR UPDATE` in the request's transaction and check its state after the lock. The loser of a conversion gets 409. No migration is needed. Add e2e tests that send both pairs at once, repeatedly: never two customers for a lead, and never a successful edit that the customer does not have.

## Noted, no change asked now
- A NUL character in a text field returns 500 instead of 400 (seen on customer name).
- REPORT-012 says two billing test files can clash over the shared `starter` plan when run in parallel. Six full runs here did not show it.

## For Gemini
Work on `supervision/012`, no force push. Add a "Rework 1" section to REPORT-012 with command output, push, stop.

---

# Rework 1 review — commit `72d7bbc`

**Verdict: ACCEPTED.** G1 is fixed.

## Verified (Node 24, empty database)
- tsc, 247 unit, 25 migrations, revert and re-run of 015, 212/212 end-to-end (3 runs and 3 database time zones, default parallel settings), 138 frontend, both builds.
- Two conversions at once: no duplicate customer in 20 tries (before: 17 of 20).
- Conversion and edit at once: no lost edit in 40 tries (before: 23 of 25).
- Both new e2e tests fail with the previous `leads.service.ts` and pass with the fix.
