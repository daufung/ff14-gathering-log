---
name: bug-hunt
description: >-
  Use this skill when the user asks to find bugs, audit code for defects,
  review changes for regressions, or run iterative bug-finding passes. Enforces
  strict scope/token budgets, prior-finding deduplication, evidence-based
  verification gates, and early stopping so the agent never invents fake bugs,
  repeats old findings, or wastes turns.
---

# Disciplined Bug Hunt

Find real, verifiable defects in the requested scope—then stop cleanly.
Reporting **"No verified bugs found"** is a successful outcome; inventing a
weak or speculative bug to fill a report is a failure.

## 1. Lock Scope & Budget First (Prevent Token/Time Burn)

Before reading files:

1. **Bound the surface**: Inspect only the user's named files, `git diff`, or
   direct call path. Never sweep an entire repository unless explicitly asked.
2. **Search before reading**: Use targeted symbol/text searches to locate
   suspect lines instead of reading whole unrelated files. Read callers or
   callees *only* to confirm or falsify a specific candidate bug.
3. **Pass limit**: Default to **1 focused pass** (at most 2 when the user
   explicitly requests iterative passes).
4. **Hard stop rules**:
   - Stop as soon as the scoped surface has been reviewed.
   - In multi-pass runs, stop immediately when a pass yields **0 new verified
     bugs**—do not keep digging to justify another pass.
   - Never spend turns debating style, naming, comments, or hypothetical
     future refactors unless the user explicitly asks for them.

## 2. Build a Seen-Findings Ledger (Prevent Repeats)

Before inspecting or writing your report, list (mentally or in working notes)
every finding already mentioned in:

- Earlier turns of this conversation
- Existing PR/review comments, issue descriptions, or prior audit reports

Track each seen issue by `(root cause, file/symbol, failure mode)` and enforce:

- **No restatements**: Never re-report an already-surfaced issue using new
  wording or from a secondary call site of the same root cause.
- **Collapse shared root causes**: If one root cause affects N locations,
  report it **once** with all affected locations listed—not as N separate bugs.
- **Drop resolved items**: If a previously reported bug is already fixed in the
  current code, do not report it again.

## 3. Target High-Signal Defect Classes

Focus inspection on concrete failures:

- Logic/correctness bugs (inverted conditions, off-by-one, stale state, wrong
  variable/unit, broken invariants)
- Crashes on reachable null/undefined/empty/boundary inputs and swallowed or
  mishandled errors
- Concurrency/async defects (race conditions, missing awaits, stale closures,
  resource/subscription leaks)
- Data loss, corruption, or serialization/schema mismatches
- Security flaws (injection, auth/authz bypass, path traversal, secret leaks)

## 4. Mandatory 4-Gate Verification (Prevent Fake Bugs)

Every candidate finding **must pass all 4 gates** before appearing in your
response. Silently drop any candidate that fails even one gate:

1. **Directly Observed**: You read the exact lines in this session. Never
   report bugs based on assumed or unread code.
2. **Reachable Trigger**: A concrete, realistic input or execution path from an
   actual caller/entry point reaches the buggy line—and you checked upstream
   guards, types, validators, and invariants to confirm they do **not** already
   block it.
3. **Concrete Failure**: The bug causes an observable defect (crash, wrong
   result, data corruption, leak, security break)—not a stylistic nit, minor
   perf hunch, or "what if someone misuses this internal helper later."
4. **Verified**: Trace the exact control/data flow line by line (and run a
   targeted test or repro command when cheap and available). If confirming
   requires checking another file, check it before reporting; if it remains
   unverified, **do not report it as a bug**.

## 5. Output Format & Pre-Output Check

For each verified bug (sorted highest severity first; omit `Low`/nits unless
requested):

- **Severity**: `Critical` | `High` | `Medium`
- **Location**: clickable file path + line range + symbol
- **Trigger**: exact reachable input/condition
- **Impact**: concrete failure outcome
- **Evidence**: brief trace/reference proving upstream guards don't prevent it
- **Fix**: minimal targeted fix direction

If **0 candidates** pass all 4 gates, reply concisely:
`No verified bugs found in <scope>.` (do not pad with speculative "potential
concerns" or unsolicited refactor ideas).

### Pre-Output Verification Checklist

- [ ] Every reported bug passed all 4 gates (observed, reachable, concrete
      failure, verified against upstream guards).
- [ ] Zero items duplicate or rephrase an earlier finding or split one root
      cause into multiple entries.
- [ ] Inspection stayed within scope and stopped without low-yield sweeps.
