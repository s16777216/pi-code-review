## Context

`Publisher.decideTarget` in `src/core/publish/publisher.ts` decides the target of each finding. A finding whose `relatesTo` names a resolved discussion becomes a reply, and the publisher then reopens the discussion. A finding with no `relatesTo` does the same with the last resolved discussion from this tool that has its anchor (`resolvedOwnByAnchor`). The publisher does not know who resolved a discussion: `HostDiscussion` has only `resolved`.

The GitLab API gives `resolved_by` (with `username`) on each resolvable note of a discussion. `GitLabClient.listDiscussions` does not read it today.

This tool posts with the account of its token. Each note that this tool writes starts with a marker (`marker.ts`), so the authors of the marked notes of a discussion are the accounts of this tool.

The verify agent links a finding to a discussion with `relatesTo` also when a person resolved the discussion with a decision such as "暫不處理". The verify agent prompt does not change in this change.

## Goals / Non-Goals

**Goals:**

- Reopen a resolved discussion only when this tool resolved it.
- Skip a finding whose discussion a person resolved: no reply, no reopen.
- Keep the pass/fail result: a skipped finding still counts.

**Non-Goals:**

- No change to the review engine, the verify agent, the judge, or their prompts.
- No change to the findings file or the trace format. A skipped finding has no span, as a finding that relates to an open discussion has none today.
- No new API request: the account of this tool comes from the notes, not from `GET /user`.

## Decisions

### Decision 1: `HostDiscussion` holds the account that resolved it

`HostDiscussion` gets `resolvedBy: string | null`: the user name of the account that resolved the discussion. It is `null` when the discussion is not resolved, or when the host does not say who resolved it.

`GitLabClient.listDiscussions` reads `resolved_by.username` of each note into `GitLabDiscussionNote.resolvedBy`. `toHostDiscussion` takes `resolvedBy` from the last resolvable note that has it, when the discussion is resolved. GitLab sets the same account on all the notes of a discussion that one action resolved.

Alternative: add only a boolean `resolvedByThisTool` in the adapter. Rejected: the adapter must then know the marker, and the marker belongs to `core/publish`.

### Decision 2: This tool resolved a discussion when the resolver wrote a marked note in it

A new helper `resolvedByThisTool(discussion)` in `discussion.ts` returns `true` when `resolvedBy` is not `null` and a note of the discussion has the marker of this tool and the author `resolvedBy`. Before this tool resolves a discussion, it posts the resolve reply (`RESOLVED.md`) with a marker in that discussion, so a discussion that this tool resolved always has such a note.

`resolveDiscussion` resolves only discussions from this tool (`not_from_this_tool` otherwise). So a resolved discussion from a person was always resolved by a person, and the helper returns `false` for it: the authors of the marked notes in it (replies of this tool) are not the account that resolved it.

When `resolvedBy` is `null`, the helper returns `false`. The publisher then skips the finding: a missing reopen is safer than a reopen against a decision of a person.

Alternative: ask GitLab for the account of the token (`GET /user`). Rejected: one more request and one more permission, for a value that the notes already give.

### Decision 3: The target rules

- `relatesTo` names a resolved discussion that this tool resolved → reply, then reopen (no change).
- `relatesTo` names a resolved discussion that this tool did not resolve → skip, with the discussion ID, as for an open discussion.
- No `relatesTo`, and an open discussion from this tool has the anchor → skip (no change).
- No `relatesTo`, and a resolved discussion from this tool with the anchor was resolved by a person → skip. A decision of a person on that place wins over the other resolved discussions with the same anchor.
- No `relatesTo`, and only discussions that this tool resolved have the anchor → reply in the last one, then reopen (no change).
- Otherwise → new discussion (no change).

The publisher writes one `debug` log line for each finding that it skips because a person resolved the discussion, with the discussion ID. A skipped finding stays in the list for pass/fail, as today.

## Risks / Trade-offs

- [The token of this tool changes to another account] → A discussion that the old account resolved counts as resolved by a person, so the tool does not reopen it. The problem stays in the trace and in pass/fail. A person can reopen it.
- [The token of this tool is the token of a person, and that person resolves a discussion of this tool by hand] → The rule counts it as resolved by this tool, so the tool can reopen it. The project setup uses a bot account for the token, so this case needs a personal token.
- [A person resolved a discussion by mistake] → The tool does not reopen it. The finding still fails the run when its severity meets the threshold, so the problem is not hidden.
- [The finding is new but `relatesTo` points to a person-resolved discussion by a wrong link of the verify agent] → The tool does not post the finding. This was also true for an open discussion before this change. The trace records the `relatesTo` of each finding.

## Local SPEC.md updates

- `src/core/publish/SPEC.md` (`review-output`): the `publisher.ts` entry says that it reopens only the discussions that this tool resolved. Done (synced, approved by the user).
- `src/providers/gitlab/SPEC.md` (`review-output`): no change expected; the adapter still reads discussions. Checked at sync: unchanged.
