## Context

`runPublish` in `src/cli/index.ts` gives all findings of the findings file to `Publisher.publish`. It then calls `decidePassFail` on the same findings. The `Publisher` skips a finding only when an existing discussion covers it. A skipped finding still counts for pass or fail (`skip-person-resolved-discussions`).

Each finding can hold a `verdict`: `confirmed`, `uncertain`, or `unverified` (`review-confidence`). A finding with the verdict `rejected` is already dropped by `review`. `unverified` means that verification failed, or was skipped, for the file.

The confidence is derived from the verdict and the corroboration. A finding with the confidence `low` has the verdict `uncertain` or `unverified`.

Directories: `src/core/publish` and `src/cli`. Neither adds a file, so no local `SPEC.md` needs a change.

## Goals / Non-Goals

**Goals:**

- Post no comment for a finding that the verifier did not confirm.
- Keep the data in the findings file and in the trace.

**Non-Goals:**

- Do not change how `review` computes the verdict or the confidence.
- Do not change the verifier prompt.

## Decisions

**Decision 1: Hold back in `publish`, not in `review`.**
The findings file keeps the finding and its `verdict`. The trace of `review` still records the finding. A person can read the held back findings in the file. To undo the rule, change one function.

Alternative: drop the finding in `review`, as for `rejected`. It was not chosen: it loses the data, and it makes the `uncertain` column of the confidence table useless.

**Decision 2: A held back finding does not count for pass or fail.**
A job that fails with no comment on the merge request confuses the developer. This differs from a finding that an existing discussion covers: that finding has a comment on the merge request.

**Decision 3: Hold back `unverified` too.**
The user chose this. It matches `uncertain`.

**Decision 4: Split the findings in `runPublish`.**
A function `splitHeldBack(findings)` in `publisher.ts` returns the findings to publish and the held back findings. `runPublish` gives only the first list to `Publisher.publish` and to `decidePassFail`. The `Publisher` does not change, so its rules and tests stay the same.

The status comment counts only the findings that `publish` handles. When every finding is held back, and the review did not fail, the comment says that the review passed. The log line tells how many findings were held back.

## Risks / Trade-offs

- When verification fails for a file, `publish` posts no finding for that file. A broken verifier hides real problems. The `review` run still writes the `verification_failed` warning in the findings file. Mitigation: the log line with the number of held back findings.
- A verifier that answers `uncertain` too often hides real problems. The data of the held back findings stays in the findings file and in the trace, so the rate can be measured.
- The status comment can say that the review passed while the file holds held back findings.
