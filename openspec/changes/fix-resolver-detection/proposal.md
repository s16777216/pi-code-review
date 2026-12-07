## Why

`publish` finds the account that resolved a discussion from the last resolvable note that names one. GitLab marks a reply in a resolved discussion as resolved by the account that posts it. When this tool replies in a discussion that a person resolved, the reply hides the person. The tool then reads itself as the resolver. The tool replies again on every run. A real run on frontend MR !225 posted a second reply in two discussions that a person resolved. The earlier reply came from a version before `skip-person-resolved-discussions`.

## What Changes

- The GitLab adapter takes the resolver from the earliest resolvable note that names one, not the last.
- GitLab does not change the resolver of a note that is already resolved. The earliest note therefore keeps the account that resolved the discussion first.
- A discussion that a person resolved, and that this tool replied to later, counts as resolved by the person. `publish` skips the finding and does not reply.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `review-output`: adds the requirement "Find the account that resolved a discussion". It defines which note gives the resolver.

## Impact

- `src/providers/gitlab/discussions.ts`: one line, and its doc comment.
- `src/providers/gitlab/discussions.test.ts`: the resolver test changes. A new test covers a reply from this tool in a discussion that a person resolved.
- `src/core/publish/publisher.test.ts` gets no change. The publisher reads `HostDiscussion.resolvedBy` as before.
- No change to the publisher rules, the findings file, or the trace format.
