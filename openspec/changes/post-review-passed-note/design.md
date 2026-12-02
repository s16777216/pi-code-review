## Context

See proposal.md for the problem. `Publisher.publish` ends with `publishStatusNote`. It returns without a call to the gateway when `hasStatusToReport` is false and the merge request has no status comment. `formatStatusBody` builds the body from the `ReviewStatus` and the unreviewed files. It does not know the findings.

A status comment from an earlier run is updated to the sentence "Every changed file was reviewed in the latest review." when the new run is clean. So a clean run with a comment already says something, and a clean run without a comment says nothing.

## Goals / Non-Goals

**Goals:**

- Show a sign on the merge request when the review ran and found nothing.
- Use the same comment for all results, so a merge request never has two status comments.
- Keep a first clean run and a clean run after a problem equal.

**Non-Goals:**

- Create the comment when the review has findings and no problem. The discussions of the findings show that the review ran.
- Turn the status comment into a discussion. A note cannot be resolved, so it does not block the merge.
- Change the texts of a failure, a warning, or a file too large.
- Change the pass or fail decision, or the exit code of `publish`.

## Decisions

### Decision 1: The status code receives the number of findings

`formatStatusBody` and `hasStatusToReport` get a second input: `findingCount`, the length of the findings list that `publish` receives. The count includes findings that an open discussion already covers, because the review still found them. A finding that `publish` skips does not make a clean run.

`hasStatusToReport` stays the test for a problem: a failure, a warning, or a file too large. A new function `isCleanRun` is true when there is no problem and `findingCount` is 0. `publishStatusNote` creates the comment when there is a problem, or when `isCleanRun` is true, or when a comment exists.

Alternative: pass the findings list. It was not chosen: the status code needs the count only, and the findings carry text that must not reach the comment.

### Decision 2: The body of a clean run replaces the closing sentence

When there is no failure, no warning, no file too large, and no finding, the body is the marker line and the paragraph `**Review passed:** No finding in the latest review. Every changed file was reviewed.` The paragraph replaces the sentence "Every changed file was reviewed in the latest review." in that case. The body does not hold both.

A run with findings and no problem keeps the old body: the marker line and the closing sentence. A comment for such a run is only an update of an existing comment.

Alternative: one body for every clean run, with a count of findings. It was not chosen: the person chose to create the comment only for a run with no finding.

### Decision 3: Generated files do not stop the comment

A findings file with only generated files and no finding is a clean run. The old rule created no comment for generated files, because that comment would only list files that are not reviewed. The clean text does not list files, so it is correct.

### Decision 4: A clean run creates the comment only when the discussions were read

`existing` is `null` when the gateway could not list the discussions. Then `publish` does not know whether the comment exists. A clean run in this state creates no comment, so it cannot add a second one. A failure, a warning, and a file too large keep their old rule: they create the comment in this state.

## Risks / Trade-offs

- Every merge request with a clean review gets one more general comment. The comment is one note and later runs update it, so the cost is one note for each merge request.
- A merge request with a finding gets the comment only after a clean run. So the comment can appear late, and later change to the closing sentence. The scenarios define both bodies.
- A person who replaced the comment text with a hand-written text loses it on the next update. This is the same as for the other status texts.

## Local SPEC.md sync notes

- `src/core/publish/SPEC.md`: update the line for `status.ts`. It now also decides a clean run. Capability: `review-output`.
- `openspec/specs/review-output/spec.md`: apply the delta of this change.
