## Why

The agent of a review reads code with one tool, `get_file_content`. The tool gets one changed file at a time from the GitLab API. The agent cannot search the code, list a directory, or read a file that the change did not touch. A change to a function signature can break a caller that is outside the diff, and the agent cannot find that caller.

A local copy of the source code at the head of the merge request removes this limit. It also gives a base for code search tools.

## What Changes

- `review` makes a shallow copy of the head commit of the merge request in a temporary directory, before the agents start. `review` always deletes the directory when it ends.
- Four read-only tools replace `get_file_content`: `read`, `grep`, `find`, and `ls`. All four tools read only inside the copy.
- The tools hide the `.git` directory and the files with a secret name, such as `.env` and key files.
- The four tools share one call limit and have a limit on the size of each result.
- The prompts of the review agents, the verifier, the judge, and the verify agent tell the agent that it can search the code.
- `review` stops with a clear error when `git` is missing or the copy fails. There is no fallback to the GitLab API.
- **BREAKING**: `review` needs `git` and read access to the repository over HTTP. The tool name `get_file_content` no longer exists.
- The GitLab client no longer fetches the content of a file from the API.
- The agent can read any file of the repository, not only the changed files.

## Capabilities

### New Capabilities

- `source-checkout`: The copy of the head commit of the merge request. It covers the source of the copy, the access token, the delete step, and the failure cases.
- `code-tools`: The four read-only tools of the agent. They cover the read limits, the file filter, and the call limit.

### Modified Capabilities

- `ai-diff-review`: Remove the requirement for the file-content tool. Change the requirements that name this tool: the discussion tool list of the review agent, the judge input, and the verify agent input.
- `gitlab-mr-context`: Remove the requirement that fetches the content of a changed file from the API.
- `review-tracing`: Change the tool call span and the record of tool results for the new tool names.

## Impact

- Code: `src/core/review/agent.ts`, `src/core/types.ts`, `src/core/ports.ts`, `src/providers/gitlab/` (client and merge request), a new directory for the git copy and the tools, and `src/cli/index.ts`.
- Prompts: `src/template/system/REVIEW.md`, `JUDGE.md`, `VERIFY.md`, `VERIFY_AGENT.md`, and the sentences in `src/core/review/prompt.ts`.
- Tests: all fake `ReviewContext` objects in the tests use `getFileContent`. They change to a fake code workspace. New tests use a real `git` in a temporary repository.
- Specs: the capabilities above.
- Documentation: `README.md` and the `picr-ci` notes. The image of the job MUST have `git`. The image `node:22` has it.
- Dependencies: none added. The tools use `@earendil-works/pi-agent-core` and `@earendil-works/pi-schema`.
- Runtime: one more `git` fetch at the start of `review`, and more tool calls by the agents. The trace and the token use grow.
