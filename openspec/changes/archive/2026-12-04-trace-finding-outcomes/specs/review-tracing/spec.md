## ADDED Requirements

### Requirement: Record the outcome of each finding and discussion
The trace of a `review` run SHALL record, with the anchor, what each step decided about each finding and each discussion of this tool. The anchor is the key that joins a finding to its discussion and to the later decisions about that discussion, also in the traces of later runs.

- The root span SHALL have one `picr.discussion.state` event for each discussion of this tool that has an anchor, open or resolved, as the host returns it at the start of the run. The event SHALL hold the discussion ID, the anchor, the file, the line when it is known, whether the discussion is resolved, the number of notes that a person wrote, and whether the last note is from this tool. The event MUST NOT hold the text of a note. When the host cannot list the discussions, the run SHALL add no `picr.discussion.state` event and SHALL continue as before.
- The root span SHALL have one `picr.finding` event for each finding in the result. The event SHALL hold the anchor, the file, the line, the end line when the finding has one, the summary, the severity, the confidence when the finding has one, and the ID of the discussion that the finding relates to when it has one.
- The span of the verification step SHALL have one `picr.finding.verdict` event for each verdict. The event SHALL hold the anchor, the file, the line, the summary, the verdict, and the reason.
- The span of the discussion judgment step SHALL have one `picr.discussion.judgment` event for each judgment. The event SHALL hold the discussion ID, the anchor of the discussion, the file, the line when it is known, the judgment, and the reason.
- The span of the verify agent step SHALL have one `picr.verify_agent.finding` event for each decision on a finding. The event SHALL hold the anchor, the file, the line, the summary, the decision, the ID of the discussion that a kept finding relates to, and the reason.
- The span of the verify agent step SHALL have one `picr.verify_agent.declaration` event for each decision on a declaration. The event SHALL hold the discussion ID, the anchor of the discussion, the decision, and the reason.

Two or more findings on one range have the same anchor, so the summary tells them apart within one run. Each summary and each reason SHALL follow the rules for the content of agent runs: the system cuts it at 100,000 characters and replaces each secret with `[REDACTED]`. A step that does not run, or a file whose run fails, MUST NOT add events for that step or that file. The events MUST NOT change the findings file, the comments, or the exit code.

#### Scenario: A person resolved a discussion and replied
- **WHEN** a `review` run starts on a merge request with the resolved discussion `d1` of this tool, which has the anchor `0123456789abcdef` and one note that a person wrote last
- **THEN** the root span has a `picr.discussion.state` event with the discussion ID `d1`, that anchor, resolved `true`, one note of a person, last note from this tool `false`, and no note text

#### Scenario: The host cannot list the discussions
- **WHEN** the request that lists the discussions fails at the start of a `review` run
- **THEN** the trace has no `picr.discussion.state` event, and the run gives the same result as without the trace

#### Scenario: A finding in the result
- **WHEN** a `review` run returns a finding on line 12 of `src/a.ts` with the severity `high`, the confidence `high`, and the anchor `0123456789abcdef`
- **THEN** the root span has a `picr.finding` event with that anchor, the file `src/a.ts`, the line 12, the summary of the finding, the severity `high`, and the confidence `high`

#### Scenario: Two findings on one range
- **WHEN** the verification step gives verdicts to two findings on lines 63 to 67 of `.gitlab-ci.yml`, which have the same anchor
- **THEN** the two `picr.finding.verdict` events have the same anchor and each holds the summary of its own finding

#### Scenario: The verification step rejects a finding
- **WHEN** the verifier gives the verdict `rejected` to the finding with the anchor `0123456789abcdef`
- **THEN** the span of the verification step has a `picr.finding.verdict` event with that anchor and the verdict `rejected`

#### Scenario: The judge finds a discussion not fixed
- **WHEN** the judge gives the judgment `not_fixed` to the discussion `d1` with the anchor `0123456789abcdef`
- **THEN** the span of the discussion judgment step has a `picr.discussion.judgment` event with the discussion ID `d1`, that anchor, the judgment `not_fixed`, and the reason of the judge

#### Scenario: The verify agent drops a finding that a person declined
- **WHEN** the verify agent drops the finding with the anchor `0123456789abcdef` because a person explained in a discussion that the code is correct
- **THEN** the span of the verify agent step has a `picr.verify_agent.finding` event with that anchor, the decision `drop`, and the reason of the verify agent

#### Scenario: The verify agent resolves a declaration
- **WHEN** the verify agent gives the decision `resolve` to the declaration of the discussion `d1`
- **THEN** the span of the verify agent step has a `picr.verify_agent.declaration` event with the discussion ID `d1`, the anchor of `d1`, the decision `resolve`, and the reason

#### Scenario: The run of a file fails
- **WHEN** the verify agent run of `src/a.ts` fails
- **THEN** the trace has no `picr.verify_agent.finding` event and no `picr.verify_agent.declaration` event for `src/a.ts`

#### Scenario: A reason holds a secret
- **WHEN** the reason of a judgment holds the value of the GitLab token
- **THEN** the `picr.discussion.judgment` event holds `[REDACTED]` in place of that value

## MODIFIED Requirements

### Requirement: Trace a publish run
The trace of a `publish` run SHALL have one root span for the run, with the host, the project, and the merge request of the findings file source. The trace SHALL have one span for each discussion that the run creates, replies to, resolves, or reopens, and for the status comment. The span of a created discussion SHALL hold the anchor and the severity from the marker of its body. The span of a reply SHALL hold the anchor when the body of the reply has a marker with an anchor. The root span SHALL hold the number of findings, the number of posted discussions, and the pass or fail outcome.

#### Scenario: Publish creates two discussions
- **WHEN** a `publish` run creates two discussions and updates the status comment
- **THEN** the trace has one root span, two spans for the created discussions, and one span for the status comment

#### Scenario: A created discussion has an anchor
- **WHEN** a `publish` run creates a discussion for a finding with the anchor `0123456789abcdef` and the severity `high`
- **THEN** the span of the created discussion holds the anchor `0123456789abcdef` and the severity `high`

#### Scenario: A reply without a marker
- **WHEN** a `publish` run replies in a discussion with a body that has no marker with an anchor
- **THEN** the span of the reply holds the discussion ID and no anchor
