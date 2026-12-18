## Context

The engine sets the review focus on each finding when it merges the outputs of the review agents. The deduplication step reads it, counts the distinct focuses of a group for the corroboration, and removes it (`settleGroups`). The groups are numbers in the order of the merged findings. The code keeps the finding with the highest severity of each group. Nothing of this reaches the trace today.

The local `SPEC.md` of `src/core/review/` is the folder guide. The capability is `review-tracing`.

## Goals / Non-Goals

**Goals:**
- Record the review focus of each finding, and the group and the outcome of the deduplication step, so that `picr-telemetry` can show them.

**Non-Goals:**
- No change to the findings file, the prompts, or the review result.
- No change in `picr-telemetry`. It reads the new events in its own change.

## Decisions

### Decision 1: One event for each finding in the deduplication step

The event holds the review focus, the group, and the outcome in one place. The join key is the anchor and the summary, as for the verdict events. One event type means the reader does not need to join a "proposed" event to a "deduplicated" event. The cost is that a finding that a check drops before the step has no such event. Its drop event holds the review focus instead (Decision 2).

### Decision 2: The review focus on the drop events

A dropped finding never reaches the deduplication step, so its drop event holds `picr.focus`. The review step sets the focus after the diff check, so the engine passes the focus of the run to the drop recorder. The recorder adds `picr.focus` when it knows the focus.

### Decision 3: The group and the outcome come from the rule that keeps a finding

`settle` in `dedup.ts` picks the kept finding of each group. A new function `describeGroups` uses a shared helper for this choice, so the event and the result cannot differ. The group number is the position of the group in the order of its first finding, starting at 1. A group of one finding has no number.

### Decision 4: The events go on the step span, or on the run span when there is no step

When no file has two findings, the step makes no model call and has no span. The engine then writes the events on the run span, as it does for `picr.finding`. The reader finds them by the event name, not by the span.

## Risks / Trade-offs

- [The events add size to the trace] → A run has tens of findings, and each event holds one summary. The summary follows the existing cut at 100,000 characters.
- [A reader groups two findings with the same anchor wrongly] → The group number is the key for a group, not the anchor.

## Migration Plan

No migration. Old traces have no new events, and the reader shows "not recorded" for them. To roll back, revert the change.

## Pending local documentation

- `src/core/review/SPEC.md`: the capability `review-tracing` (the new helpers in `telemetry.ts` and `dedup.ts`). `openspec-sync-specs` updates it after the user approves.
