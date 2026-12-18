## Context

See `proposal.md` for the reason. Every agent run goes through `runAgent` in `src/core/review/engine.ts`: the review agents, the deduplication step, the verifiers, the judges, and the verify agents. The agent loop of `pi-agent-core` has no turn limit. Two limits exist today, and both count only calls that reach a tool: 60 code tool calls (`MAX_TOOL_CALLS`) and 5 `submit_review` calls (`MAX_SUBMIT_ATTEMPTS`). The loop validates the arguments of a tool call before it runs the tool, so a call with cut or invalid arguments reaches neither counter.

In the stuck run, the answer of the model stopped with the reason `length` after 15 to 16 output tokens, over and over. The cause of these short answers is not known (see Open Questions).

## Goals / Non-Goals

**Goals:**
- Every agent run ends after a fixed number of model requests, whatever the answers are.
- The failure follows the rules that exist today for a failed run.

**Non-Goals:**
- Find why the model stops with `length` after 16 tokens.
- Add a time limit for one run. The request timeout stays the only time limit; the request limit bounds the number of requests.
- Change the existing limits of 60 tool calls and 5 `submit_review` calls.

## Decisions

### Decision 1: Count the `turn_start` events of the agent

`runAgent` subscribes to the agent before it calls `prompt`. Each `turn_start` event is one model request. When the count passes the limit, the subscriber calls `agent.abort()` and sets a flag. After `prompt` returns, `runAgent` checks the flag first, and throws the failure.

Alternative: count in the stream function that already makes the `picr.model_request` span. That function sees each request too, but it cannot end the run cleanly from there. The event is the place that the loop offers for this.

### Decision 2: The limit is 80 requests, a constant

A normal run makes at most 60 tool calls, 5 submit calls, and the final answer, so about 66 requests. The limit adds a margin. In the measured runs a normal agent run made 4 to 54 requests. The constant `MAX_MODEL_REQUESTS = 80` sits next to `MAX_RUN_TRIES` in `engine.ts`. There is no setting for it, as for the other two limits.

### Decision 3: A stopped run fails and is not tried again

The run throws a `ReviewFailureError` with the category `model_failed`, as a run with the stop reason `aborted` does today. The retry loop does not catch it. A run that used 80 requests already made a large effort, and a second run would most likely loop the same way. The failure then follows the existing rules: it fails the review for a review agent, and it keeps the findings of the file with a warning for a verifier, a judge, or a verify agent.

Alternative: treat it as a failed try of the 3 tries. A looping run then costs three times the limit before the failure. The gain is a rare recovery from a one-time bad run. We do not take it.

### Decision 4: Log and span

The system writes one `warn` log line with the fields of the run (`step`, `focus`, `file`, `batch`) and the limit. The span of the agent run gets the status `error` through the thrown failure, as for other failed runs. The telemetry contract does not change.

## Risks / Trade-offs

- [A legitimate long run reaches 80 requests and fails] → The limit is above the largest normal run (about 66). A run that needs more already breaks the rule of 60 tool calls.
- [The agent loop makes requests that the event does not count] → The test of the stuck case uses the faux provider with calls that the loop rejects, so the count is checked against the real loop.
- [Failing the review for a looping review agent stops the whole review] → This is the rule for every failed review run. A hung job is worse than a failed job with a clear message.

## Migration Plan

No migration. The change goes out with the next release. To roll back, revert the change.

## Open Questions

- Why does the model stop with `length` after 16 tokens when the context is large (over 130,000 tokens)? This may be a limit of the model server. The answer does not change this design.

## Pending local documentation

- `src/core/review/SPEC.md`: the capability `ai-diff-review` (a new constant `MAX_MODEL_REQUESTS` and its use in `runAgent`). `openspec-sync-specs` updates it after the user approves.
