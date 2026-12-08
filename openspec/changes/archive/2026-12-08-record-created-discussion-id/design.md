## Context

`trace-finding-outcomes` (design, Decision 4) kept the port `DiscussionGateway` as it was. The span of a created discussion therefore holds only the anchor and the severity. The trace server joins by the anchor, and it gets the discussion ID from the `picr.discussion.state` event of the next `review` run.

GitLab answers a successful `POST /merge_requests/:iid/discussions` with the new discussion as JSON. The field `id` holds the discussion ID. `GitLabClient.createDiscussion` ignores the answer today.

The trace server (`picr-telemetry`) stores `picr.discussion_id` of each publish span as `discussion_id` of the write. No change is needed there.

Directories: `src/core/publish`, `src/core/ports.ts`, and `src/providers/gitlab`. No file is added, so no local `SPEC.md` needs a change.

## Goals / Non-Goals

**Goals:**

- Record the ID of each new discussion on its span.

**Non-Goals:**

- Do not use the ID for the rules of `publish`.
- Do not change the trace server.

## Decisions

**Decision 1: The port returns `Promise<string | null>`.**
`createDiscussion` returns the ID, or `null` when the host gives none. The port is the only way to get the ID to the span. A host that cannot give the ID returns `null`.

Alternative: return only `string`. It was not chosen: a bad answer of the host would then turn a created discussion into an error, and `publish` would report a failure for a comment that exists.

**Decision 2: A missing or bad ID is not an error.**
`GitLabClient.createDiscussion` reads the JSON of the answer in a `try` block. When the body has no string `id`, it returns `null`. The discussion exists, so `publish` goes on.

**Decision 3: The traced gateway sets the attribute after the call.**
`traceGateway` calls `span.setAttributes({ 'picr.discussion_id': id })` when the ID is not `null`.

## Risks / Trade-offs

- All fakes of the port in the tests change their return type. The change is mechanical.
- The ID of a discussion that was created before this version is still missing in old traces. The next `review` run still adds it.
