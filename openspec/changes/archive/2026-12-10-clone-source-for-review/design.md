## Context

See `proposal.md` - Why. Today the agent reads one changed file at a time through `ReviewContext.getFileContent`, which calls `GET /repository/files/:path/raw` at the head SHA. The tool `get_file_content` limits the agent to the changed files and to 30 calls. `agent.ts` builds the tool. `engine.ts` adds it in four places: the review agents, the verifier, the judge, and the verify agent.

`ChangeRequest.load()` returns `{ context, snapshot }`. An error from `load()` is thrown, so `review` writes no findings file in that case. The same rule applies to a failed copy.

The `node:22` image of the `picr-ci` job has `git`. The runner needs `git` to check out the project, so `git` is on every runner. The package has no `git` library and adds none.

Directories that change: `src/core` (new `workspace/` directory, `ports.ts`, `types.ts`, `review/agent.ts`, `review/engine.ts`, `review/prompt.ts`), `src/providers/gitlab`, `src/cli`, and `src/template/system`.

## Goals / Non-Goals

**Goals:**

- Give every agent read access to the whole repository at the head commit.
- Give the agents `read`, `grep`, `find`, and `ls`, with one set of limits.
- Keep one source of code. There is no fallback.
- Keep the token and the files outside the copy safe.

**Non-Goals:**

- No code index, symbol search, or language server. The `CodeWorkspace` port is the place for them later.
- No archive download in place of `git`.
- No write tool and no shell tool for the agent.
- No change to the diff. The system still reads the diff from the GitLab API.

## Decisions

**Decision 1: Copy the head ref of the merge request, not the source branch.**
The system runs `git fetch --depth 1 <project clone address> refs/merge-requests/<iid>/head` in a new empty repository, and then checks out `FETCH_HEAD`. GitLab keeps this ref in the target project. It exists for a merge request from a fork, and it points to the head SHA that the diff uses. Then `git rev-parse HEAD` MUST equal `diff_refs.head_sha`, or `review` stops with the cause `sha mismatch`.

Alternative: clone the source branch of the source project. It needs the source project and the access to a fork. A push between the diff request and the copy can also move the branch. The head ref has none of these problems.

**Decision 2: The clone address comes from the API address and the project path.**
The client asks `GET /projects/:id` one time for `path_with_namespace`. The clone address is the address of the GitLab site (the API address without `/api/v4`), then `/`, then the path, then `.git`. The system does not use `http_url_to_repo`, because it can hold a different host name than the one that the runner uses to call the API.

**Decision 3: The token goes in the environment, as a Basic header.**
The system sets `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.extraHeader`, and `GIT_CONFIG_VALUE_0=Authorization: Basic <base64 of oauth2:token>` for the `git` process. GitLab accepts a personal or project access token as the password of Basic authentication with the user name `oauth2`. The environment is not part of the command line, so `ps` does not show the token. The clone address has no user name. The system also sets `GIT_TERMINAL_PROMPT=0`, `GIT_LFS_SKIP_SMUDGE=1`, `credential.helper` to empty, `core.autocrlf=false`, and `core.longpaths=true`. The system replaces the token and its Base64 form with `[REDACTED]` in the text of a `git` error.

Alternative: `-c http.extraHeader=...` on the command line. It was not chosen: the command line is visible in the process list.

**Decision 4: `CodeWorkspace` is a port with structured results.**
`ReviewContext.getFileContent` becomes `ReviewContext.workspace: CodeWorkspace`. The port has `open()`, `close()`, `read(path, { offset, limit })`, `grep(options)`, `find(options)`, and `ls(path)`. The implementation `GitWorkspace` is in `src/core/workspace/`. It owns the sandbox: the path check, the `.git` rule, and the secret names. The four tools in `src/core/workspace/codeTools.ts` own the format, the limits, the line numbers, and the shared call counter. The tests of the engine use an in-memory `CodeWorkspace`, so they need no `git`. The tests of `GitWorkspace` use a real `git`.

Alternative: the tools get a directory path and read it. It was not chosen: every engine test would need a real repository, and a later code index could not replace the source.

**Decision 5: The workspace opens in the `review` command, after `load()`.**
`GitLabMergeRequest.load()` builds the workspace and does not open it. The `review` command calls `workspace.open()` in a trace span, and calls `workspace.close()` in a `finally` block. A failed `open()` is thrown, as an error of `load()` is. `open()` deletes its own directory when it fails. The command also registers a handler for `SIGINT` and `SIGTERM` that closes the workspace and then ends the process. The check `git --version` runs at the start of `open()`, before any model call.

**Decision 6: `grep` and `find` use `git grep` and `git ls-files`.**
`grep` runs `git grep -n -I --no-color -e <pattern>`, with `-i`, `-F`, and `-C <n>` when the agent asks, then `--`, then the path as a literal pathspec. The system passes all values as an argument array to `execFile`. A shell never reads them. `find` runs `git ls-files -z -- :(glob)<pattern>`. `git grep` removes the secret names with exclude pathspecs. The system also removes them from the output of `grep` and `find`. `git grep` gives no mark for a context line when it uses NUL separators, so the system reads the context lines from the files of the copy. Each `git` call has a timeout of 20 seconds and a limit on the output size. The tools cut the lines and the count after that.

Alternative: ripgrep as `@earendil-works/pi-coding-agent` does. It needs a binary on the runner, or a download at run time. The runner can have no access to GitHub.

**Decision 7: `read` and `ls` check the real path.**
`GitWorkspace` resolves the path to the copy, calls `realpath`, and checks that the result is the root or inside it. A symbolic link to a path outside the root fails this check. The system returns the same error text for a secret file as for a file that does not exist. `read` refuses a file larger than 2 MB. The agent can use `grep` for it.

**Decision 8: The tool names are `read`, `grep`, `find`, and `ls`.**
The names are the same as the tools of `@earendil-works/pi-coding-agent`. The system writes its own code and does not install that package, which is large. The MIT license of the package allows reference. A function that comes from the package keeps its license note. The prompts in `src/template/system` and `prompt.ts` change to the new names.

**Decision 9: One call counter for each agent run.**
`createCodeTools(workspace)` returns four tools that share one counter. The limit is 60. The old limit was 30 calls for one tool. The new tools make more calls for a normal review, and a search call is cheaper than a long file.

**Decision 10: The trace has a copy span.**
The span `picr.step.checkout` holds the head SHA, and its duration is the time of the copy. A tool call span holds the tool name, and the file path for `read`.

## Risks / Trade-offs

- [A runner has no `git`] → The check at the start of `open()` gives a clear error. `README.md` and the notes of `picr-ci` say that the image must have `git`.
- [The token has no access to `refs/merge-requests`] → A real merge request test is a task. The error text names the cause.
- [GitLab does not accept the Basic header with `oauth2` for this token type] → The real merge request test shows it. The fallback is the user name that GitLab documents for the token type.
- [The agent reads a secret that has a name that the list does not have] → The list is short and fixed. The agent already sees the diff of the same repository. A later change can add a configurable list.
- [The agent makes more calls, and the token use and the trace grow] → The call limit and the result limits cap them. The telemetry shows the change.
- [A large repository takes long to copy] → The copy is shallow, with depth 1. The fetch has a timeout of 120 seconds.
- [The head moves after `load()` read the diff] → The check of the head SHA stops `review` with a clear error. The next pipeline runs on the new head.
- [Windows cannot delete the `.git` files] → The delete step tries again 3 times with a short wait, and then writes a `warn` line.
- [The tests that use `git` are slower] → Only the tests of `GitWorkspace` use `git`. They use a small repository.

## Migration Plan

1. Release the new version of the package. The users of `picr-ci` get it when the component moves to that version.
2. Check that the image of each job has `git`.
3. Roll back by use of the previous package version in the component.

## Pending local documentation

The sync step MUST ask for approval before it changes a `SPEC.md` file. Expected updates, from the code:

- `src/SPEC.md`: add the new `core/workspace/` directory.
- `src/core/review/SPEC.md`: `agent.ts` no longer holds the file-content tool.
- `src/providers/gitlab/SPEC.md`: the client no longer reads file content, and it reads the project path.
- `src/cli/SPEC.md`: the `review` command opens and closes the workspace.
- A new `SPEC.md` for `src/core/workspace/`: it has a separate responsibility.
- Edit the Purpose of `openspec/specs/gitlab-mr-context/spec.md` by hand. It still says "file content".

## Open Questions

- None that change the specs or the tasks. The real merge request test (task 6.1) can change the header form in Decision 3.
