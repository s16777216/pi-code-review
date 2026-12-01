## Why

A person who runs `review` by hand must copy three values out of a merge request URL: the API URL, the project ID, and the merge request IID. The project ID is a number that the merge request page does not show. One `--mr-url` flag lets the person paste the URL from the browser.

## What Changes

- `review` accepts a new GitLab flag `--mr-url`, for example `http://192.168.6.15/rplb/backend/-/merge_requests/192`.
- The system takes the API URL (`<origin>/api/v4`), the project path, and the merge request IID from the URL.
- The system gets the numeric project ID of the project path from GitLab before the review starts. The findings file `source` and the trace keep the numeric project ID.
- `--mr-url` wins over `--project-id`, `--mr`, `CI_API_V4_URL`, `CI_PROJECT_ID`, and `CI_MERGE_REQUEST_IID`. A `--gitlab-url` flag wins over the API URL from `--mr-url`, for a GitLab server under a sub-path.
- A URL without `/-/merge_requests/<number>` is a configuration error with a clear message.
- `publish` does not change. It does not accept `--mr-url`.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `review-cli`: the `review` command accepts the merge request URL, and `publish` rejects it.
- `gitlab-mr-context`: the system finds the numeric project ID from a project path.

## Impact

- Code: `src/providers/gitlab/config.ts`, `src/providers/gitlab/host.ts`, `src/providers/gitlab/client.ts`, and their tests. A new parser for the URL in `src/providers/gitlab/`.
- Docs: `README.md` (the flag table and the local examples).
- No new dependency. No change to the findings file format or to the trace attributes.
