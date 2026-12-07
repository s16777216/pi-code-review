## Context

`toHostDiscussion` in `src/providers/gitlab/discussions.ts` sets `HostDiscussion.resolvedBy` from the last resolvable note that has `resolved_by`. The design of `skip-person-resolved-discussions` (Decision 1) chose the last note. It did not check what GitLab does with a note that is posted in a resolved discussion.

The data of frontend MR !225 shows the rule. A person resolved a discussion (note 11184, resolved by `leo.chang`). A run of an older version then posted a reply (note 11479). GitLab set that reply to resolved, and its `resolved_by` is the account of this tool. The last note names this tool, and the note carries the marker, so `resolvedByThisTool` returns true.

Directories: `src/providers/gitlab` implements the capability. The `SPEC.md` of that directory lists only files, so no `SPEC.md` needs a change.

## Goals / Non-Goals

**Goals:**

- Read the person as the resolver when a person resolved a discussion and a later note of this tool is resolved too.

**Non-Goals:**

- Do not delete or edit the replies that older versions posted.
- Do not change `resolvedByThisTool` or the target rules of the publisher.

## Decisions

**Decision 1: Use the earliest resolvable note that has `resolved_by`.**
GitLab does not change `resolved_by` of a note that is already resolved. The earliest note keeps the account that first resolved the discussion. A note that someone posts later is resolved by its author.

Alternative: ignore notes that have the marker of this tool. This does not work when this tool resolved the discussion and its marked notes are the right answer.

Alternative: use the author of the last note that is not from this tool. This gives a wrong result when the person resolved the discussion first and another person replied later.

**Decision 2: Reopen then resolve.**
When someone reopens a discussion and another account resolves it, GitLab resolves all notes with the new account. The earliest note then names the new account, which is correct.

## Risks / Trade-offs

- The data of one real discussion confirms the GitLab behavior. A GitLab version that changes the resolver of notes that are already resolved would break Decision 1. The failure is safe: the tool replies in a discussion that it should skip, as it does today.
- The replies from older versions stay in the merge requests where they exist.
