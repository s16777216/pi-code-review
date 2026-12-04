## Why

`publish` reopens every resolved discussion that a finding relates to, also when a person resolved it. A person resolves a discussion to close a decision, for example "暫不處理" (not in this merge request). When the tool reopens that discussion, it overrules the decision of the person. A real run on frontend MR !225 replied to two such discussions and tried to reopen them. GitLab answered `403 Forbidden` because another account started the discussions.

## What Changes

- The GitLab adapter reads who resolved each discussion (`resolved_by` of the notes) and gives it to the publisher.
- `publish` replies in a resolved discussion and reopens it only when this tool resolved the discussion. The tool resolved a discussion when the account that resolved it is the author of a note with the marker of this tool in that discussion.
- `publish` skips a finding when the discussion that the finding relates to was resolved by a person, or by an account that the tool cannot identify. The tool does not reply and does not reopen. This is the same as for a finding that relates to an open discussion.
- A finding with no `relatesTo` is skipped when a resolved discussion from this tool with the same anchor was resolved by a person.
- A skipped finding still counts for pass/fail, as the other skipped findings do.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `review-output`: the requirement "Publish findings as inline merge request comments" reopens only the discussions that this tool resolved, and skips the discussions that a person resolved.

## Impact

- `src/providers/gitlab/client.ts`, `src/providers/gitlab/discussions.ts`: read `resolved_by` of the notes.
- `src/core/publish/discussion.ts`: `HostDiscussion` gets the account that resolved the discussion.
- `src/core/publish/publisher.ts`: the target rules for a resolved discussion.
- Tests of the GitLab adapter and of the publisher.
- No change to the review engine, the verify agent, the findings file, or the trace format.
