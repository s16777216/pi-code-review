## Why

The trace of a `review` run holds the number of findings and of resolved discussions, but not which finding had which outcome. A server cannot tell if a finding was confirmed, dropped, fixed later, or kept open after a person declined it. Without this link, the traces can show the speed and the cost of a review, but not its precision.

## What Changes

- At the start of a `review` run, the trace records the state of each discussion of this tool, open or resolved, as the host returns it: the anchor, the discussion ID, whether it is resolved, the number of notes of a person, and whether the last note is from this tool. This state shows what people did after the last run, for example a discussion that a person resolved or answered.
- The trace of a `review` run records one event for each finding in the result. The event holds the anchor, the file, the line, the severity, the confidence, and the discussion that the finding relates to.
- The verification step records one event for each verdict, with the anchor of the finding.
- The discussion judgment step records one event for each judgment, with the discussion ID, the anchor of the discussion, the judgment, and the reason. Today only `fixed` is in the trace, as a log line without the anchor.
- The verify agent step records one event for each decision on a finding and on a declaration, with the anchor, the discussion ID, the decision, and the reason. A `drop` of a finding that relates to a discussion with a person's note is the signal that a person declined the problem.
- The trace of a `publish` run records the anchor and the severity on the span of each discussion that it creates, and the anchor on the span of each reply that has a finding marker.
- The anchor is the key that joins a finding to its discussion and to the later judgments of that discussion, in the traces of later runs.

## Capabilities

### New Capabilities

### Modified Capabilities
- `review-tracing`: a new requirement "Record the outcome of each finding and discussion" adds the events for the state of each discussion at the start of the run, each finding, each verdict, each judgment, and each decision of the verify agent. "Trace a publish run" adds the anchor and the severity to the spans of written discussions.

## Impact

- Code: `src/core/review/engine.ts`, `src/core/review/telemetry.ts`, `src/core/publish/tracedGateway.ts`, `src/core/publish/discussion.ts`, `src/core/types.ts`, and their tests.
- The `review` run lists the discussions at the start, also when no later step needs them. This adds at most one host request to a run. The later steps use the same result.
- No change to the findings file, the comments, the exit code, or the prompts.
- The trace of a run gets more events: at most one for each finding and for each discussion of each step.
- picr-telemetry drops the traces of `publish` today. A separate change in picr-telemetry keeps the spans that it needs and joins the outcomes by the anchor. This change does not need it: the events of the `review` trace are useful alone.
- Out of scope: what people do after the last `review` run of a merge request, for example a resolve just before the merge. No later run records it.
