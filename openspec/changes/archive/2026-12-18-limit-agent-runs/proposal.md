## Why

An agent run can loop and never end. On a large merge request (`2spc/backend` !89, 19 files), one review agent called `submit_review` 127 times. Every call had arguments that were cut at the token limit. The loop of `pi-agent-core` rejects such a call before the tool runs, so the existing limit of 5 `submit_review` attempts never counted them. The run made 1140 model requests, and a second run on the same merge request was still going after 45 minutes. A CI job that meets such a merge request waits until its own timeout.

## What Changes

- Limit the model requests of one agent run. After the limit, the system aborts the run and fails it with a clear message.
- Count every model request, including a request whose tool call the loop rejects before the tool runs.
- Do not retry a run that stops at this limit.
- Record the stop in the log and on the span of the agent run.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ai-diff-review`: add the requirement "Limit the model requests of one agent run". The existing requirements "Limit submit_review attempts in one run" and "Retry a model run that ends with an error" stay as they are.

## Impact

- Code: `src/core/review/engine.ts` (the run of one agent) and its tests.
- Local `SPEC.md`: `src/core/review/SPEC.md` (a new constant and a changed step in the run of an agent).
- Behavior: a run that makes more than the limit of model requests fails. The review fails for a review agent, as for any other failed run. A verifier, judge, or verify agent that hits the limit follows the existing rule for a failed file.
- Telemetry: the span of the stopped run has the status `error`. The telemetry contract has no new attribute.
- No change to the CLI, the findings file, or the publish step.
