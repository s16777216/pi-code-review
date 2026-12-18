## Purpose

Sends a trace of each `review` and `publish` run with OTLP over HTTP, so a separate server can show what the run did: the steps, the agent runs, the model requests, the tool calls, the content, and the findings that the checks drop. Tracing is off until an endpoint is set, it never sends a secret, and it never changes a result.

## Requirements

### Requirement: Send traces only when an endpoint is set
The `review` and `publish` commands SHALL send one trace for each run with OTLP over HTTP when the environment variable `OTEL_EXPORTER_OTLP_ENDPOINT` or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` is set. The commands MUST NOT send any trace data when neither variable is set, or when `OTEL_SDK_DISABLED` is `true`. The commands SHALL read the other standard OpenTelemetry exporter variables, for example `OTEL_EXPORTER_OTLP_HEADERS`. The commands MUST NOT send logs or metrics with OTLP.

#### Scenario: No endpoint is set
- **WHEN** a `review` run starts and neither OTLP endpoint variable is set
- **THEN** the run sends no data to any OTLP endpoint

#### Scenario: An endpoint is set
- **WHEN** a `review` run starts and `OTEL_EXPORTER_OTLP_ENDPOINT` is `http://collector:4318`
- **THEN** the run sends its trace to `http://collector:4318/v1/traces`

#### Scenario: The SDK is disabled
- **WHEN** `OTEL_EXPORTER_OTLP_ENDPOINT` is set and `OTEL_SDK_DISABLED` is `true`
- **THEN** the run sends no data to any OTLP endpoint

#### Scenario: Only traces are sent
- **WHEN** a run sends its data to an OTLP endpoint
- **THEN** the run sends requests only to the traces path, and no request to the logs path or the metrics path

### Requirement: Identify the tool in each trace
Each trace SHALL have the resource attribute `service.name` with the value `pi-code-review`, and `service.version` with the version of the package.

#### Scenario: A trace names the tool
- **WHEN** a run sends its trace
- **THEN** the resource of each span has `service.name` `pi-code-review` and the package version in `service.version`

### Requirement: Trace the parts of a review run
The trace of a `review` run SHALL have one root span for the run. The root span SHALL hold the host, the project, the merge request, the head commit, the model, and the review language when one is set. The trace SHALL have one child span for each step of the review: reading the change, the review agents, the deduplication step, the verification step, the discussion judgment step, and the verify agent step. A step that does not run MUST NOT have a span. Each agent run SHALL have its own span under its step, with its kind, its review focus or its file, its batch when it has one, and its try number.

#### Scenario: A review with every step
- **WHEN** a `review` run uses the deduplication step, the verification step, the discussion judgment step, and the verify agent step
- **THEN** the trace has one root span, one span for each of these steps, one span for reading the change, and one span for the review agents

#### Scenario: A step that does not run
- **WHEN** a `review` run has no file with two or more findings, so the deduplication step makes no model call
- **THEN** the trace has no span for the deduplication step

#### Scenario: Three review agents
- **WHEN** a `review` run reviews the whole change in one run scope
- **THEN** the span of the review agents has three agent run spans, one for each review focus, each with the name of its review focus

#### Scenario: An agent run is tried again
- **WHEN** the first try of an agent run fails and the second try succeeds
- **THEN** the trace has one agent run span for each try, with the try numbers 1 and 2, and the first span has the status `error`

### Requirement: Trace each model request
Each model request of an agent run SHALL have one span under the span of its agent run. The span SHALL hold the provider, the model, the input tokens, the output tokens, the cache tokens, the cost, the stop reason, and the duration of the request. A request that ends with an error SHALL have the status `error`.

#### Scenario: An agent run with two model requests
- **WHEN** an agent run makes two model requests, the first one with a tool call and the second one with the `submit_review` call
- **THEN** the span of the agent run has two model request spans, each with its token counts and its stop reason

### Requirement: Trace each tool call
Each tool call of an agent run SHALL have one span under the span of its agent run. The span SHALL hold the tool name, the file path for `read`, and whether the tool returned an error. A `submit_review` call or another submit call that the system rejects SHALL have the status `error` and the rejection message.

#### Scenario: The agent reads a file
- **WHEN** an agent run calls `read` for `src/a.ts`
- **THEN** the trace has a tool call span with the tool name `read` and the path `src/a.ts`

#### Scenario: A rejected submit call
- **WHEN** the system rejects a `submit_review` call because one finding is invalid
- **THEN** the tool call span has the status `error` and holds the rejection message

### Requirement: Record the content of agent runs
The trace SHALL hold the system prompt and the user prompt of each agent run, the text of each model response, and the result of each tool call. The system SHALL cut each text at 100,000 characters. When the system cuts a text, the trace SHALL record that the text was cut and its full length in characters.

#### Scenario: The prompts of an agent run
- **WHEN** a review agent run starts
- **THEN** its span holds the system prompt and the user prompt of the run

#### Scenario: A long tool result
- **WHEN** a tool call returns a text of 150,000 characters
- **THEN** the tool call span holds the first 100,000 characters of the result, a mark that the text was cut, and the full length 150,000

### Requirement: Record the findings of each step
The span of each step that changes the findings SHALL hold the number of findings before the step and after the step. The trace SHALL have one event for each finding that a check drops. The event SHALL hold the file, the line, the end line when the finding has one, and the reason. The root span SHALL hold the number of findings, of fixed declarations, of unreviewed files, and of warnings in the result.

#### Scenario: A finding outside the diff
- **WHEN** the diff check drops a finding on line 99 of `src/a.ts` with the reason `line_not_in_diff`
- **THEN** the trace has an event with the file `src/a.ts`, the line 99, and the reason `line_not_in_diff`

#### Scenario: The verification step rejects a finding
- **WHEN** the verification step gets 4 findings and rejects 1 of them
- **THEN** the span of the verification step holds 4 findings before the step and 3 after the step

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

### Requirement: Record log lines in the trace
Each log line at the level `info` or `warn` that a run writes SHALL also become an event on the root span of that run. The event SHALL hold the message and the fields of the log line, after the logger removes the secrets.

#### Scenario: A warning of a run
- **WHEN** a `review` run writes the `warn` log line for a discarded finding
- **THEN** the root span of the run has an event with that message and its fields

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

### Requirement: Trace the requests to the host
Each request to the host API SHALL have one span under the root span of its run. The span SHALL hold the HTTP method, the URL path, and the response status. The span MUST NOT hold a request header, a response header, or a request body.

#### Scenario: A GitLab request
- **WHEN** a run reads the diff of a merge request from the GitLab API
- **THEN** the trace has a span with the method `GET`, the URL path of the request, and the response status

### Requirement: Link the trace of publish to the trace of review
The `review` command SHALL write the trace context of its root span to the findings file when it sends a trace. The `publish` command SHALL add a link from its root span to that trace context. A findings file without a trace context, or with a trace context that is not valid, MUST be valid for `publish`, and the root span of `publish` then has no link.

#### Scenario: Publish reads a file with a trace context
- **WHEN** `publish` reads a findings file that `review` wrote while it sent a trace
- **THEN** the root span of `publish` has a link to the root span of that `review` run

#### Scenario: Publish reads an older findings file
- **WHEN** `publish` reads a findings file with no trace context
- **THEN** `publish` runs as before, and its root span has no link

### Requirement: Never send a secret in a trace
The trace MUST NOT hold the value of `GITLAB_TOKEN`/`--token`, `OPENAI_API_KEY`/`--openai-api-key`, or the `PRIVATE-TOKEN` request header. When one of these values is part of a text that the trace holds, the system SHALL replace the value with `[REDACTED]` before it sends the text.

#### Scenario: A prompt holds a secret
- **WHEN** the text of a changed file that the agent reads holds the value of the GitLab token
- **THEN** the tool call span holds `[REDACTED]` in place of that value

#### Scenario: A host request is traced
- **WHEN** a run sends the span of a GitLab request
- **THEN** no attribute or event of the trace holds the value of the GitLab token

### Requirement: The export never changes a result
A failure to send a trace MUST NOT change the exit code of a command, the findings file, or the comments that `publish` posts. When the export fails, the command SHALL write one `warn` log line for the run. At the end of a run, the command SHALL wait at most 5 seconds for the export to finish.

#### Scenario: The endpoint cannot be reached
- **WHEN** `OTEL_EXPORTER_OTLP_ENDPOINT` names a host that refuses connections, and a `review` run completes
- **THEN** the command writes the same findings file and exits with the same code as without an endpoint, and writes one `warn` log line about the export

#### Scenario: The endpoint does not answer
- **WHEN** the OTLP endpoint accepts the connection but does not answer
- **THEN** the command exits at most 5 seconds after the end of the run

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
