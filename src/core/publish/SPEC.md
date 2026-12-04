# src/core/publish

## Purpose

Publishes findings as discussions through the host-neutral
`DiscussionGateway`, and builds the text of the comments from
templates.

## Contents

- `publisher.ts`: `Publisher`. Decides what to create, reply to,
  reopen, or resolve, and posts it. Reopens only discussions that this
  tool resolved, and skips those that a person resolved. Merges findings on the same file
  and range into one comment. Keeps the review status comment. Replies in
  an open discussion when a covered finding has a higher severity than the
  discussion recorded.
- `status.ts`: the fixed texts and the body of the review status comment
  (a failure, warnings, files too large to review, and a clean review with no finding).
- `template.ts`: loads and checks the comment templates (`FINDING.md`,
  `RESOLVED.md`, `RAISED.md`). It fills and reads them with the shared module
  `src/core/template.ts`.
- `marker.ts`: the hidden markers that identify this tool's comments.
- `discussion.ts`: host-neutral discussion types and helpers for
  recognizing this tool's own comments and the discussions it resolved, and
  for reading the anchor and the recorded severity from their markers.
- `tracedGateway.ts`: wraps a `DiscussionGateway` with one span for
  each written discussion and for the status comment. The span of a
  written discussion holds the anchor and the severity from the marker
  of its body.

## Capabilities

- `review-output`: `openspec/specs/review-output/spec.md`
