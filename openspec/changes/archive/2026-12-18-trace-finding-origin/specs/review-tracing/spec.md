## ADDED Requirements

### Requirement: Record the origin of each finding
The trace of a `review` run SHALL record which review focus proposed each finding and what the deduplication step did with it. The trace SHALL hold no text that is not already in the trace.

- Each `picr.finding.dropped` event of a finding that has a review focus SHALL hold the name of that review focus as `picr.focus`. A finding that has no review focus gets no `picr.focus`.
- The deduplication step SHALL write one `picr.finding.deduplicated` event for each finding that enters the step, also for a finding of a file that has only one finding. The event SHALL hold the anchor, the file, the line, the end line when the finding has one, and the summary. The event SHALL also hold the review focus of the finding as `picr.focus`, and the outcome as `picr.dedup.outcome`.
- The outcome SHALL be `single` for a finding that is in no group of two or more findings, `kept` for the finding that the step keeps from a group, and `merged` for each other finding of the group. The event of a finding in a group of two or more findings SHALL hold the number of the group as `picr.dedup.group`. The numbers start at 1 and are in the order of the first finding of each group.
- The event of a `kept` finding SHALL hold the number of distinct review focuses in its group as `picr.corroboration`.
- When the step makes no model call, or the call fails, each event SHALL have the outcome `single` and no group number.
- The events MUST NOT change the findings, the findings file, the comments, or the exit code.

#### Scenario: A finding that a check drops
- **WHEN** the diff check drops a finding of the review focus `security` on line 99 of `src/a.ts`
- **THEN** the `picr.finding.dropped` event holds the file `src/a.ts`, the line 99, and `picr.focus` with the value `security`

#### Scenario: Two review focuses report one problem
- **WHEN** the deduplication step groups a finding of the focus `logic` and a finding of the focus `security`, and keeps the finding of `security`
- **THEN** the two `picr.finding.deduplicated` events hold the same `picr.dedup.group`, the event of the `security` finding has the outcome `kept` and `picr.corroboration` 2, and the event of the `logic` finding has the outcome `merged`

#### Scenario: A file has one finding
- **WHEN** a file has one finding when the deduplication step starts
- **THEN** the step has a `picr.finding.deduplicated` event for it with the outcome `single`, its review focus, and no group number

#### Scenario: The deduplication model call fails
- **WHEN** the model call of the deduplication step fails on its last try
- **THEN** every finding of the step has a `picr.finding.deduplicated` event with the outcome `single` and no group number
