## Why

`publish` posts no comment for a finding when an open discussion from this tool has the same anchor. The pass or fail decision still counts that finding. When a later review raises the severity of the finding, for example from `medium` to `high`, the merge request still shows `medium`, but the job fails on `high`. The person who reads the merge request cannot see why the job failed.

## What Changes

- The hidden marker of each discussion and reply that `publish` creates for findings records the severity: `<!-- pi-code-review anchor=<anchor> severity=<severity> -->`. A comment with more than one finding records the highest severity.
- `publish` reads the recorded severity of each open discussion from this tool. The recorded severity is the severity in the last note from this tool that records one.
- When `publish` skips a finding because an open discussion from this tool covers it, and the severity of the finding is higher than the recorded severity, `publish` replies in that discussion. The reply records the new severity, so a later run does not reply again for the same severity.
- `publish` does not reply when the severity is the same or lower, or when the discussion has no recorded severity. Discussions from older versions have no recorded severity.
- A new template, `RAISED.md`, gives the text of the reply. It has the placeholders `${previous}`, `${severity}`, `${confidence}`, `${summary}`, `${file}`, and `${line}`. `--template-dir` can replace it, like `FINDING.md` and `RESOLVED.md`.
- The pass or fail decision does not change.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `review-output`: the marker records the severity, the anchor match accepts the new marker, `publish` replies in an open discussion when the severity of a covered finding is higher, and the template set has `RAISED.md`.

## Impact

- `src/core/publish/`: `publisher.ts` (marker, recorded severity, raised-severity reply), `discussion.ts` (read the anchor and the severity from the marker), `template.ts` (the `RAISED.md` template).
- `src/template/RAISED.md`: the new built-in template. `scripts/copy-templates.mjs` copies it to `dist/`.
- `docs/customization.md` and `README.md`: the new template.
- A pi-code-review version before this change does not read the anchor from the new marker. If a merge request gets a review from an older version after a newer one, the older version creates a new discussion for a finding that a newer discussion covers.
