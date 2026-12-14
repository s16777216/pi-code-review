## Why

`review` cannot review a merge request when the Git server no longer has its head ref. GitLab can remove `refs/merge-requests/<iid>/head` after a merge. `2spc/backend` !66 (merged on 2026-11-27) stops with `The repository has no ref refs/merge-requests/66/head`.

Version 0.4.5 read the files through the API and did not need the ref. This is a regression of 0.5.0. On 2026-12-14, a fetch of the head commit of !66 by its SHA succeeded.

## What Changes

- When the head ref of the merge request is not found, `review` fetches the head commit by its SHA.
- `review` still checks that the copy has the head SHA that GitLab reported.
- When both fetches fail, the error names the head ref and the SHA.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `source-checkout`: the source of the copy when the head ref is not found, and the error when the copy is not possible.

## Impact

- `src/core/workspace/gitWorkspace.ts` and its tests.
- No new option, environment variable, or dependency.
- A merge request with a head ref behaves as before. A CI pipeline of an open merge request is not affected.
