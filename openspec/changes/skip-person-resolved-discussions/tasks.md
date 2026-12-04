## 1. Read who resolved a discussion

- [x] 1.1 Read `resolved_by.username` of each note in `GitLabClient.listDiscussions` into `GitLabDiscussionNote.resolvedBy`. Add a test in `client.test.ts`.
- [x] 1.2 Add `resolvedBy: string | null` to `HostDiscussion`. Set it in `toHostDiscussion` from the last resolvable note that has it, only for a resolved discussion. Add tests in `discussions.test.ts`.
- [x] 1.3 Add `resolvedByThisTool(discussion)` to `discussion.ts` (design Decision 2). Test: resolved by the author of a marked note, by a person, and with an unknown resolver.

## 2. Change the target rules

- [x] 2.1 In `decideTarget`, skip a finding whose `relatesTo` names a resolved discussion that this tool did not resolve.
- [x] 2.2 In the anchor map, skip a finding when a resolved discussion from this tool with its anchor was resolved by a person (design Decision 3).
- [x] 2.3 Write one `debug` log line with the discussion ID for each finding skipped for this reason.
- [x] 2.4 Update the publisher tests: a reply and a reopen for a discussion this tool resolved, and no reply and no reopen for a discussion a person resolved or with an unknown resolver, by `relatesTo` and by anchor.
- [x] 2.5 Add a test that a skipped finding with the severity `high` still gives the result `fail` at the threshold `high`.

## 3. Check

- [x] 3.1 Run `npm run build`, `npm test`, `npm run lint`, and `npm run format:check`.
- [ ] 3.2 Run `openspec-sync-specs` for `review-output` and `src/core/publish/SPEC.md`. Ask the user to approve each `SPEC.md` change first.
