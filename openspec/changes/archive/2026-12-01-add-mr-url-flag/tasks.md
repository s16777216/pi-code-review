## 1. Parse the merge request URL

- [x] 1.1 Add `parseMergeRequestUrl(url, gitlabUrl?)` to `src/providers/gitlab/config.ts`. Verify with unit tests for each URL scenario of the `review-cli` delta.
- [x] 1.2 Change `GitlabConnectionConfig` to hold `project: { id } | { path }`, and add `mrUrl` to the overrides. Verify with tests: `--mr-url` wins over `--project-id`, `--mr`, and `CI_*`.
- [x] 1.3 Make `isMergeRequestPipeline` true when `mrUrl` is set. Verify with a test that has no `CI_MERGE_REQUEST_IID`.

## 2. Find the project ID

- [x] 2.1 Encode the project ID in the `GitLabClient` request path. Verify that the existing client tests pass unchanged.
- [x] 2.2 Find the project ID of a `projectPath` in `GitLabClient.create`, with the token header, the retry, and the span. Verify with tests for a found path and for a 404.
- [x] 2.3 Pass `projectPath` from `openChangeRequest` for a project path only. Verify with host tests: the `source` holds the numeric ID, and a flag ID makes no lookup.

## 3. Command line and docs

- [x] 3.1 Add `mr-url` to `REVIEW_FLAGS` only. Verify with CLI tests: `review` accepts it, and `publish` rejects it.
- [x] 3.2 Add `--mr-url` to `README.md`, with the sub-path note. Verify that `npm run format:check` passes.

## 4. Check

- [x] 4.1 Run `npm run build`, `npm test`, and `npm run lint`. Verify that all pass.
- [x] 4.2 Run `review` with `--mr-url` against the test merge request, and mask the secrets. Verify that the findings file `source` holds the numeric project ID.
