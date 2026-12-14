## Context

`GitWorkspace.makeCopy` fetches one ref with `--depth 1`, checks out `FETCH_HEAD`, and compares `HEAD` with `expectedSha`. `fetchError` turns the text of `git` into the cause. The host gives the ref (`refs/merge-requests/<iid>/head`) and the SHA.

## Goals / Non-Goals

**Goals:**
- Review a merged merge request whose head ref the server removed.

**Non-Goals:**
- A review of a commit that the server no longer has.
- A read of files through the API.
- A change to `verify` or `publish`.

## Decisions

### Decision 1: The head ref first, the SHA second
The system fetches the head ref as before. It fetches the SHA only when `git` reports `couldn't find remote ref`.

Alternative: always fetch the SHA. Rejected, because a server can refuse a fetch by SHA, and the head ref works for a fork.

### Decision 2: Other fetch errors do not start the second fetch
An access error, a time limit, and a network error stop the review as before. A second fetch cannot correct these errors and hides the first cause.

### Decision 3: The fix stays in `GitWorkspace`
`GitWorkspace` already has the SHA in `expectedSha`. No port and no option changes. The check of `HEAD` against `expectedSha` stays.

### Decision 4: One log line
The system writes one `info` log line that says that it fetches by SHA.

## Risks / Trade-offs

- [The server refuses a fetch by SHA] → The review stops with an error that names the ref and the SHA.
- [The commit of a merge request from a fork is not in the target project] → Same error. Not tested on the GitLab server.
- [A squash merge with a deleted branch leaves the commit reachable only from hidden refs] → Not tested on the GitLab server. The task list has a manual check with !66, which covers only its own case.

## Migration Plan

Patch release. No configuration change.

## Open Questions

None.

## Local folder guides

`src/core/workspace/SPEC.md` needs no change: no file is added, and no responsibility changes.
