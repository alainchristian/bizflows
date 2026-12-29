# BizFlow supervision protocol

## Roles
| Who | Does |
|---|---|
| Alain (Product Owner) | Approves each instruction, decides open questions, carries messages between agents |
| Claude (Director / Reviewer) | Writes instructions, reads reports, re-runs tests, probes the app, accepts or rejects, proposes the next step |
| Gemini (Implementer) | Implements exactly one instruction at a time and reports on it |

## Where files go (inside the repository)
    docs/supervision/
      README.md                      this protocol
      ARCHITECTURE-CHECKPOINT.md     reference architecture
      instructions/INSTRUCTION-NNN.md
      reports/REPORT-NNN.md          written by Gemini
      reviews/REVIEW-NNN.md          written by Claude

## The loop
1. Alain saves the instruction in `instructions/` and tells Gemini to carry it out.
2. Gemini works on branch `supervision/NNN`, never directly on `main`.
3. Gemini writes `reports/REPORT-NNN.md`, commits, pushes the branch and stops.
4. Alain asks Claude: "Review 001".
5. Claude pulls the branch, re-runs everything, and writes ACCEPTED or REWORK.
6. Only an ACCEPTED branch is merged into `main`.

## Rules for Gemini
- One instruction at a time. No work outside its scope; list other ideas under "Observations".
- Never weaken, skip or delete a test to make it pass. Never disable RLS.
- No new dependency unless the instruction names it.
- Never edit a migration that already exists; add a new one.
- If something is unclear or contradicts the code, stop and write it in the report.
- Paste real command output. "All tests pass" without output is rejected.

## Report template
    # REPORT-NNN
    Branch / base commit / head commit:
    ## Per task
    Status (done | partly | not done), files changed, how verified
    ## Command output
    backend: lint, tsc --noEmit, test, test:e2e, build
    frontend: lint, test, build
    ## Migrations added
    ## Deviations from the instruction
    ## Observations and open questions
