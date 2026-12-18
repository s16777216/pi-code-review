## Why

The orchestration view of `picr-telemetry` has two columns that it cannot fill: which review focus proposed a finding, and which deduplication group the finding belongs to. The trace does not record them. The engine knows both, but it removes the review focus and the groups at the end of the deduplication step.

## What Changes

- Add the review focus to each `picr.finding.dropped` event of the review step and the checks, when the finding has one.
- Add one `picr.finding.deduplicated` event for each finding that enters the deduplication step. The event holds the place and the summary of the finding, the review focus that proposed it, its deduplication group, and what the step did with it.
- The findings file, the comments, the prompts, and the exit code do not change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review-tracing`: the events of the review step and the deduplication step hold the origin of each finding.

## Impact

- `src/core/review/telemetry.ts`: the drop recorder and a new `recordDeduplication` helper.
- `src/core/review/dedup.ts`: a function that gives the group and the outcome of each finding, from the same rule that keeps one finding of a group.
- `src/core/review/engine.ts`: pass the review focus to the drop recorder, and write the new events.
- The trace has more events. A run has tens of findings, so the size grows by a few kilobytes.
- `picr-telemetry` shows the new data in a separate change.
