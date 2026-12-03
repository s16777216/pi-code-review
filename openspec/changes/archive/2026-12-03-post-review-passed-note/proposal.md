## Why

A run with no finding and no problem leaves no sign on the merge request. The author cannot tell a clean review from a review that did not run. The status comment already reports a failure, a warning, and a file too large. A clean result is the missing case.

## What Changes

- `publish` creates the review status comment when the findings file has no finding, no `failed` object, no warning, and no file too large. Before this change, `publish` posted nothing in this case.
- The body of this comment is the marker line, then `**Review passed:** No finding in the latest review. Every changed file was reviewed.`
- Later runs update this comment. They never create a second one.
- A first clean run and a clean run after a problem write the same body.
- A failure, a warning, and a file too large keep their texts. The discussions of findings do not change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review-output`: the requirement "Keep one review status comment" gets a new case for a clean run with no finding.

## Impact

- `src/core/publish/status.ts` and `src/core/publish/publisher.ts`: the condition to create the comment, and the body of a clean run.
- `publish` passes the number of findings to the status code.
- Tests in `status.test.ts` and `publisher.test.ts`.
- `docs/how-it-works.md`: the paragraph about the review status comment.
- A merge request that never had a problem gets one general comment. The comment is not a discussion, so it does not block the merge.
