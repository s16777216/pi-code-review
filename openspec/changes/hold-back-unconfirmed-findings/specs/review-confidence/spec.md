## MODIFIED Requirements

### Requirement: Keep severity independent of confidence
The system SHALL assign each finding a severity from its impact alone. The system MUST NOT raise, lower, or replace a finding's severity because of its confidence, its corroboration, or the number of agents that reported it. The system MUST NOT change the pass or fail result of `publish` because of the confidence or the corroboration of a finding. The rule that holds back a finding by its `verdict` is in the capability `review-output`.

#### Scenario: A finding that only one agent reports keeps its severity
- **WHEN** only one review agent reports a finding and the verifier judges its severity `high`
- **THEN** the finding's severity is `high`, and its confidence does not change that severity

#### Scenario: A finding that all agents report keeps its severity
- **WHEN** all review agents report a finding and the verifier judges its severity `low`
- **THEN** the finding's severity is `low`

#### Scenario: Confidence does not change the result of publish
- **WHEN** the findings file has one finding with severity `high`, verdict `confirmed`, and confidence `medium`, and the severity threshold is `high`
- **THEN** `publish` reports a failing outcome, as it does without confidence
