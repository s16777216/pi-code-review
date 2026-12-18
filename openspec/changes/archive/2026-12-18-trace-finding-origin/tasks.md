## 1. Helpers

- [x] 1.1 In `dedup.ts`, move the choice of the kept finding of a group to a helper that `settle` and a new `describeGroups` both use.
- [x] 1.2 Add `describeGroups(findings, groups)`: for each finding, its group number or none, its outcome (`single`, `kept`, `merged`), and the corroboration of a kept finding.
- [x] 1.3 In `telemetry.ts`, add `picr.focus` to the attributes of `dropRecorder` when the finding has a focus.
- [x] 1.4 In `telemetry.ts`, add `recordDeduplication(span, findings, descriptions)`: one `picr.finding.deduplicated` event for each finding.

## 2. Engine

- [x] 2.1 In the review step, give each run's drop recorder the review focus of the run.
- [x] 2.2 In `deduplicate`, write the events on the step span after the groups are valid, and on the run span when the step makes no call or the call fails.

## 3. Tests

- [x] 3.1 Test `describeGroups`: two groups, a group of one, an empty group list, and the choice of the kept finding by severity.
- [x] 3.2 Test the attributes of both events, and that a cut summary follows the existing rule.
- [x] 3.3 In `engine.telemetry.test.ts`, test the four scenarios of the delta spec.
- [x] 3.4 Test that the findings file and the golden output do not change.

## 4. Check

- [x] 4.1 Run the commands of `openspec/VERIFY.md` (build, test, lint, format check).
- [x] 4.2 Record the pending `src/core/review/SPEC.md` update for `openspec-sync-specs`.
