## ADDED Requirements

### Requirement: Limit the model requests of one agent run
The system SHALL allow at most 80 model requests in one agent run. A request counts when the agent starts it, including a request whose answer has a tool call that the agent loop rejects before the tool runs. The system MUST end a run that starts an 81st request. The system SHALL fail that run with a message that names the limit, and MUST NOT retry it. The rule applies to every kind of agent run: a review agent, the deduplication step, a verifier, a judge, and a verify agent. The system SHALL write one `warn` log line when it stops a run, with the batch number when the run has one, the review focus or the file, and the limit.

#### Scenario: Calls with invalid arguments never reach the tool
- **WHEN** an agent answers 81 times with a `submit_review` call whose arguments the agent loop rejects before the tool runs
- **THEN** the system ends the run at the 81st request, and the run fails with a message that names the limit of 80 requests

#### Scenario: A run stays inside the limit
- **WHEN** an agent makes 80 model requests and the last one is an accepted `submit_review` call
- **THEN** the system uses the findings of that call, and does not stop the run

#### Scenario: A stopped run is not tried again
- **WHEN** a run stops because it started an 81st request
- **THEN** the system does not start a second try, and does not use one of the 3 tries of the requirement "Retry a model run that ends with an error"

#### Scenario: A review agent reaches the limit
- **WHEN** a review agent reaches the limit
- **THEN** the review fails with the review focus and the cause, as the requirement "Fail the review when a batch fails" says

#### Scenario: A verifier reaches the limit
- **WHEN** the run of a verifier for one file reaches the limit
- **THEN** the system keeps the findings of that file and records a warning, as the requirement "Keep the findings of a file when its verification fails" says
