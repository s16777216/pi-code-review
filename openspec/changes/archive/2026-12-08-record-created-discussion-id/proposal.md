## Why

The span of a created discussion holds the anchor and the severity, but not the ID of the new discussion. The port `DiscussionGateway.createDiscussion` returns nothing, so `publish` does not know the ID.

The trace server joins a finding to its discussion with the ID. A new discussion has no ID until the next `review` run reads it. Until then, the page of the merge request shows the finding with no discussion ID. A real run on frontend MR !225 showed this.

## What Changes

- `DiscussionGateway.createDiscussion` returns the ID of the new discussion, or `null` when the host gives no ID.
- The GitLab client reads the ID from the answer of the host.
- The span of a created discussion holds the ID as `picr.discussion_id`.
- A missing ID does not change the result. The discussion is still created.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `review-tracing`: the requirement "Trace a publish run" says that the span of a created discussion holds the discussion ID when the host gives it.

## Impact

- `src/core/ports.ts`: the return type of `createDiscussion`.
- `src/providers/gitlab/client.ts`, `src/providers/gitlab/mergeRequest.ts`: return the ID.
- `src/core/publish/tracedGateway.ts`: set the attribute on the span.
- The fakes of `DiscussionGateway` and `GitLabApi` in the tests return `null` or an ID.
- No change to the findings file, to the comments that `publish` posts, or to the trace server. The trace server already reads `picr.discussion_id` of the span.
