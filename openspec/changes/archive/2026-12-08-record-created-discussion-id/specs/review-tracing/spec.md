## MODIFIED Requirements

### Requirement: Trace a publish run
The trace of a `publish` run SHALL have one root span for the run, with the host, the project, and the merge request of the findings file source. The trace SHALL have one span for each discussion that the run creates, replies to, resolves, or reopens, and for the status comment. The span of a created discussion SHALL hold the anchor and the severity from the marker of its body. It SHALL also hold the ID of the new discussion when the host gives it. The span of a reply SHALL hold the anchor when the body of the reply has a marker with an anchor. The root span SHALL hold the number of findings, the number of posted discussions, and the pass or fail outcome.

#### Scenario: Publish creates two discussions
- **WHEN** a `publish` run creates two discussions and updates the status comment
- **THEN** the trace has one root span, two spans for the created discussions, and one span for the status comment

#### Scenario: A created discussion has an anchor
- **WHEN** a `publish` run creates a discussion for a finding with the anchor `0123456789abcdef` and the severity `high`
- **THEN** the span of the created discussion holds the anchor `0123456789abcdef` and the severity `high`

#### Scenario: A reply without a marker
- **WHEN** a `publish` run replies in a discussion with a body that has no marker with an anchor
- **THEN** the span of the reply holds the discussion ID and no anchor

#### Scenario: A created discussion has the ID that the host gave
- **WHEN** a `publish` run creates a discussion and the host answers with the discussion ID `d9`
- **THEN** the span of the created discussion holds the discussion ID `d9`

#### Scenario: The host gives no discussion ID
- **WHEN** a `publish` run creates a discussion and the answer of the host has no discussion ID
- **THEN** the discussion is still created, and the span of the created discussion holds no discussion ID
