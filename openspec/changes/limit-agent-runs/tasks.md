## 1. Limit the requests of one run

- [x] 1.1 Add the constant `MAX_MODEL_REQUESTS = 80` in `src/core/review/engine.ts`, next to `MAX_RUN_TRIES`, with a comment that names the reason.
- [x] 1.2 In `runAgent`, subscribe to the agent events before `prompt`. Count each `turn_start`. When the count passes the limit, set a flag and call `agent.abort()`.
- [x] 1.3 After `prompt` returns, check the flag before the stop reason. Throw a `ReviewFailureError` with the category `model_failed` that names the limit. Make sure `runWithRetries` does not retry it.
- [x] 1.4 Write one `warn` log line with the fields of the run and the limit when the run stops.

## 2. Tests

- [x] 2.1 Add a test with the faux provider: an agent answers with a `submit_review` call whose arguments the loop rejects, on every request. Check that the run fails at the 81st request, with the message that names the limit.
- [x] 2.2 Add a test that a run with exactly 80 requests and an accepted `submit_review` call passes.
- [x] 2.3 Add a test that a stopped run gets no second try.
- [x] 2.4 Add a test that a verifier run that reaches the limit keeps the findings of its file and records a warning.
- [x] 2.5 Add a test that a review agent that reaches the limit fails the review with the review focus in the message.

## 3. Check

- [x] 3.1 Run `npm run build`, `npm test`, `npm run lint`, and `npm run format:check` as `openspec/VERIFY.md` says.
- [x] 3.2 Run the review on `2spc/backend` !89 with the internal model. The run must end with a result or a clear failure, not hang. Run only `review`, with no write to GitLab.
