## Context

See `proposal.md` for the motivation. The GitLab host declares the `review` flags in `src/providers/gitlab/host.ts` (`REVIEW_FLAGS`). `readReviewSettings` is synchronous and reads the flags and the `CI_*` variables through `loadGitlabConnectionConfig` in `config.ts`. `openChangeRequest` is asynchronous and creates the `GitLabClient` for one project. `GitLabClient` puts `projectId` into the request path without encoding.

## Goals / Non-Goals

**Goals:**
- Parse the merge request URL without a network call, so that a bad URL fails before any API call.
- Keep the numeric project ID in the findings file `source` and in the trace, the same as in a CI run.

**Non-Goals:**
- Merge request URLs of other hosts (GitHub and others).
- A `--mr-url` flag for `publish`. `publish` reads its target from the findings file.
- An environment variable for the URL.

## Decisions

### Decision 1: Parse the URL in a pure function in `config.ts`

- A new function `parseMergeRequestUrl(url, gitlabUrl?)` returns `{ apiUrl, projectPath, mergeRequestIid }` or throws `ConfigError`.
- It uses `URL`, accepts only `http:` and `https:`, and finds the path with the pattern `^(.*?)/-/merge_requests/(\d+)(/.*)?$`.
- It decodes the path segments, so a project path with `%20` or other escapes gives the real path.
- The GitLab server path is empty, or the `--gitlab-url` path without the `/api/v4` end. The function removes it from the start of the project path. A URL path that does not start with it is a `ConfigError` that names `--mr-url` and `--gitlab-url`.
- Alternative: parse in `host.ts`. Rejected: `config.ts` already owns the precedence rules and has the tests for them.

### Decision 2: `GitlabConnectionConfig` holds a project reference, not always an ID

- `GitlabConnectionConfig` gets `project: { id: string } | { path: string }` in place of `projectId`.
- `loadGitlabConnectionConfig` takes `mrUrl` in `GitlabConnectionOverrides`. With `mrUrl`, it ignores the `projectId` and `mergeRequestIid` overrides, and it reads no `CI_PROJECT_ID`, `CI_MERGE_REQUEST_IID`, or `CI_API_V4_URL`. The user chose this order over an error for the two flags together. It still reads `GITLAB_TOKEN`.
- `isMergeRequestPipeline` returns true when `mrUrl` is set.
- Alternative: resolve the ID in `readReviewSettings`. Rejected: it is synchronous, and it runs before the logger and the trace exist.

### Decision 3: `openChangeRequest` finds the project ID

- `GitLabClient.create` takes `projectPath` in place of `projectId`. It sends `GET /projects/<encodeURIComponent(path)>` and keeps `String(body.id)`. The `projectId` getter gives the numeric ID. The constructor comment already expected this lookup in `create`, so no separate static method is needed.
- The request uses the same `PRIVATE-TOKEN` header, the same retry of a read request, and the same `picr.host_request` span as the other requests.
- An HTTP 404 gives a `GitLabApiError` with a message that names the path and says that the project does not exist or that the token cannot read it.
- `openChangeRequest` passes `projectPath` only for `{ path }`. The `source` gets `client.projectId`.
- Alternative: use the encoded path as the project ID in every call. Rejected by the user: the same project would show two project IDs in `picr-telemetry`.

### Decision 4: Encode the project ID in the request path

- `GitLabClient` puts `encodeURIComponent(projectId)` into the request path. A numeric ID does not change.
- This is a safety step. After Decision 3, the client always gets a numeric ID.

## Risks / Trade-offs

- [A GitLab server under a sub-path needs `--gitlab-url`] → The parse error and the `README.md` say to pass `--gitlab-url` for that case.
- [One more API call per review] → It is one `GET` of a small object. It runs only with `--mr-url`.
- [A reverse proxy that decodes `%2F` breaks the lookup] → The 404 message names the path. A person can pass `--project-id` and `--mr` in place of `--mr-url`.

## Local SPEC.md updates

`openspec-sync-specs` refreshed these folder guides from the implemented code (synced, approved by the user):
- `src/providers/gitlab/SPEC.md` (`gitlab-mr-context`): the `--mr-url` review flag, and the project ID lookup in `client.ts`.
- `src/cli/SPEC.md` (`review-cli`): the `publish` sentence about flags names `--mr-url` too.
