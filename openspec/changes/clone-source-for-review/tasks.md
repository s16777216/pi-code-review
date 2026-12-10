## 1. The workspace port and the code tools

- [x] 1.1 Add the port `CodeWorkspace` (`open`, `close`, `read`, `grep`, `find`, `ls`) in `src/core/types.ts`, and replace `ReviewContext.getFileContent` with `ReviewContext.workspace`. Verify with `npm run build` after task 1.3.
- [x] 1.2 Add an in-memory `CodeWorkspace` for tests in `src/core/workspace/`. Verify that its own unit test passes.
- [x] 1.3 Add `src/core/workspace/codeTools.ts` with `read`, `grep`, `find`, and `ls`, the result limits, the line numbers, and one call counter of 60. Verify with unit tests for each scenario of `code-tools` that does not need `git`.
- [x] 1.4 Replace `createGetFileContentTool` in the four places of `engine.ts` with the code tools. Verify that the engine tests pass with the in-memory workspace.

## 2. The git workspace

- [x] 2.1 Add `src/core/workspace/gitWorkspace.ts`: the `git` check, the shallow copy of a ref, the head SHA check, the environment header for the token, and the delete step with retry. Verify with tests on a real `git` repository in a temporary directory: success, a missing ref, and a head SHA mismatch.
- [x] 2.2 Add the redaction of the token and its Base64 form in the `git` error text. Verify that a test with a failing `git` shows `[REDACTED]` and that `.git/config` of the copy has no token.
- [x] 2.3 Add the sandbox: `realpath` check, the `.git` rule, the secret names, and the 2 MB limit. Verify with tests for `..`, an absolute path, a symbolic link that leaves the copy, `.env`, and a large file. Skip the symbolic link test on a host that cannot create one.
- [x] 2.4 Add `grep`, `find`, and `ls` on `git grep`, `git ls-files`, and the directory read. Verify with tests for a match in two files, no match, a pattern `--help`, a glob, the cut counts, and a secret file that is not in a result.
- [x] 2.5 Delete the directory on `SIGINT` and `SIGTERM` and in a `finally` block. Verify with a test that the directory does not exist after success, after an error, and after a signal.

## 3. GitLab and the command

- [x] 3.1 Add `GitLabClient.getProject` for `path_with_namespace`, and build the clone address from the API address. Verify with a client test that the address has no user name and no token.
- [x] 3.2 Make `GitLabMergeRequest.load()` return the workspace that opens `refs/merge-requests/<iid>/head`. Verify with a test of the ref and the head SHA that it passes.
- [x] 3.3 In `runReview`, open the workspace in the span `picr.step.checkout`, and close it in a `finally` block. Verify with a test that a failed copy throws, writes no findings file, and calls no model.
- [x] 3.4 Remove `GitLabClient.getFileContent`, `FileContentResult`, and the related port types and tests. Verify with `npm run build` and a search for `getFileContent` that finds nothing in `src`.

## 4. Prompts and trace

- [x] 4.1 Change `REVIEW.md`, `JUDGE.md`, `VERIFY.md`, `VERIFY_AGENT.md`, and `prompt.ts` to the tool names `read`, `grep`, `find`, and `ls`, and tell the agent that it can search the code. Verify that the prompt tests and the golden file match the new text.
- [x] 4.2 Change the tool call span and the tool result record for the new tool names. Verify with the tracing tests for `read` and `grep`.
- [x] 4.3 Replace the fake `getFileContent` in all tests with the in-memory workspace. Verify that the full suite passes.

## 5. Documentation

- [x] 5.1 Update `README.md` and add a note for `picr-ci`: `git` is required, and the clone uses the token. Verify that the text names the cause of each stop.
- [ ] 5.2 Run `openspec-sync-specs` for `ai-diff-review`, `gitlab-mr-context`, `review-tracing`, `source-checkout`, and `code-tools`, and the pending `SPEC.md` files.

## 6. Check on a real merge request

- [x] 6.1 Run `review` on a real merge request of the test project, with the token, and check the copy, the header form, the head SHA, and the delete step. Verify that the findings file has findings and that no temporary directory stays.
- [ ] 6.2 Run the same merge request from a fork, if one exists. Verify that the copy works. Report it as not checked if no fork exists.
- [x] 6.3 Compare the telemetry of the run with a run of the previous version: the number of tool calls, the tokens, and the findings. Report the difference.
