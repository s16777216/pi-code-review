## 1. Event helpers

- [x] 1.1 Add helpers in `src/core/review/telemetry.ts` that build the attributes of the five events, with the reason through `textAttributes`. Verify with unit tests for the attribute names and for a cut reason.

## 2. Review trace

- [x] 2.1 Add `fromThisTool` to `ReviewDiscussionNote` and set it in `toReviewDiscussion` from the marker. Write one `picr.discussion.state` event on the root span for each discussion of this tool with an anchor, at the start of `review()`. Verify an open and a resolved discussion, the counts of notes of a person, no note text, a list error with no event, and one host request for the run.
- [x] 2.2 Write one `picr.finding` event on the root span for each finding of the result, after `runChecks` returns. Verify in `engine.telemetry.test.ts` that a run with two findings has two events with their anchors, and that a failed review has none.
- [x] 2.3 Write one `picr.finding.verdict` event on the span of the verification step for each verdict. Verify that a `rejected` verdict gives an event with the anchor and `rejected`, and that a failed file gives no event.
- [x] 2.4 Write one `picr.discussion.judgment` event on the span of the discussion judgment step for each judgment. Verify that `fixed`, `not_fixed`, and `uncertain` each give an event with the discussion ID, the anchor, and the reason.
- [x] 2.5 Write one `picr.verify_agent.finding` event and one `picr.verify_agent.declaration` event for each decision of the verify agent. Verify a `drop`, a `keep` with `picr.relates_to`, a `resolve`, and a `keep_open`, and that a failed file gives no event.
- [x] 2.6 Verify that a secret in a reason becomes `[REDACTED]` in the exported event, with the in-memory exporter of the tracing tests.

## 3. Publish trace

- [x] 3.1 In `src/core/publish/tracedGateway.ts`, read the anchor and the severity from the marker of the body. Add them to the span of a created discussion, and the anchor to the span of a reply with a marker. Verify with tests for a created discussion, a reply with a marker, and a resolve reply without one.

## 4. Summary of a finding

- [x] 4.1 Add `picr.summary` to `picr.finding`, `picr.finding.verdict`, and `picr.verify_agent.finding`, through `textAttributes`. Verify that the event tests hold the summary of each finding.

## 5. Checks

- [x] 5.1 Verify that the findings file and the golden output do not change: `npm test` passes without `UPDATE_GOLDEN`.
- [x] 5.2 Run the commands of `openspec/VERIFY.md` (build, test, lint, format check) and verify that they pass, apart from the known lint errors in `wait-review.mjs`.
- [x] 5.3 Record the pending local `SPEC.md` updates of `src/core/review/` and `src/core/publish/` in `design.md` for `openspec-sync-specs`.
