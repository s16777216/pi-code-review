## MODIFIED Requirements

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
- **WHEN** a `read` call returns a text of 150,000 characters
- **THEN** the tool call span holds the first 100,000 characters of the result, a mark that the text was cut, and the full length 150,000
