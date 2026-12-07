## 1. Read the earliest resolver

- [x] 1.1 In `toHostDiscussion`, take `resolvedBy` from the earliest resolvable note that has it. Update the doc comment.
- [x] 1.2 Change the test "takes the resolver from the last resolvable note" in `discussions.test.ts` to the earliest note.
- [x] 1.3 Add a test for a discussion that a person resolved and this tool replied to later. The result is the person.
- [x] 1.4 In the same file, add a test that `resolvedByThisTool` is false for that discussion, and true for a discussion that this tool resolved after a person.

## 2. Check

- [x] 2.1 Run `npm run build`, `npm test`, `npm run lint`, and `npm run format:check` for the changed files.
- [x] 2.2 Run `openspec-sync-specs` for `review-output`.
