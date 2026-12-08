## 1. Return the ID

- [x] 1.1 Change `DiscussionGateway.createDiscussion` to return `Promise<string | null>`. Update the doc comment.
- [x] 1.2 In `GitLabClient.createDiscussion`, return the string `id` of the answer, or `null` when there is none. Add tests: an answer with an ID, and an answer with no body.
- [x] 1.3 In `GitLabMergeRequest.createDiscussion`, return the ID from both calls of the client. Add a test for a range and for a single line.
- [x] 1.4 In `traceGateway`, set `picr.discussion_id` on the span when the ID is not `null`. Add tests: an ID, and `null`.
- [x] 1.5 Update the fakes of `DiscussionGateway` and `GitLabApi` in the tests.

## 2. Check

- [x] 2.1 Run `npm run build`, `npm test`, and `npm run lint`. Run Prettier on the changed files.
- [x] 2.2 Run `openspec-sync-specs` for `review-tracing`.
