## ADDED Requirements

### Requirement: Reply when the severity of a covered finding is higher
When the system creates no discussion for a finding because an open discussion that this tool started covers it, the system SHALL compare the severity of the finding with the recorded severity of that discussion. The recorded severity is the severity in the marker of the last note from this tool in that discussion that has a severity. The order of the severities from low to high is `pre_existing`, `low`, `medium`, `high`, `critical`.

When the severity of the finding is higher than the recorded severity, the system SHALL reply in that discussion with the text from `RAISED.md`. The marker of the reply SHALL hold the anchor of the discussion and the severity of the finding. The system MUST NOT reopen or resolve the discussion for this reply. When more than one finding is covered by one discussion, the system SHALL reply one time, for the finding with the highest severity.

The system MUST NOT reply when the severity of the finding is the same as or lower than the recorded severity. The system MUST NOT reply when the discussion has no recorded severity. When the reply fails, the system SHALL write one `warn` log line and continue. The reply does not change the pass or fail decision.

#### Scenario: The severity is higher
- **WHEN** an open discussion from this tool has the recorded severity `medium`, and a finding with the same anchor has severity `high`
- **THEN** the system replies in that discussion with `medium` as `${previous}` and `high` as `${severity}`, and the marker of the reply holds `severity=high`

#### Scenario: The severity is the same
- **WHEN** an open discussion from this tool has the recorded severity `high`, and a finding with the same anchor has severity `high`
- **THEN** the system does not reply in that discussion

#### Scenario: The severity is lower
- **WHEN** an open discussion from this tool has the recorded severity `high`, and a finding with the same anchor has severity `medium`
- **THEN** the system does not reply in that discussion

#### Scenario: A later run with the same severity
- **WHEN** a discussion has a first note with `severity=medium` and a later reply from this tool with `severity=high`, and a finding with the same anchor has severity `high`
- **THEN** the system does not reply in that discussion

#### Scenario: The discussion has no recorded severity
- **WHEN** an open discussion from this tool has a marker without a severity, and a finding with the same anchor has severity `critical`
- **THEN** the system does not reply in that discussion

#### Scenario: Two findings are covered by one discussion
- **WHEN** an open discussion from this tool has the recorded severity `low`, and two findings that it covers have the severities `medium` and `high`
- **THEN** the system replies one time in that discussion, with `high` as `${severity}`

#### Scenario: The finding relates to an open discussion
- **WHEN** a finding has severity `high` and a `relatesTo` that names an open discussion from this tool with the recorded severity `low`
- **THEN** the system replies in that discussion

#### Scenario: The reply fails
- **WHEN** the GitLab API returns an error for the raised-severity reply
- **THEN** the system writes one `warn` log line and continues with the other findings

#### Scenario: The decision does not change
- **WHEN** the system replies in a discussion because a covered finding has severity `high`, and the threshold is `high`
- **THEN** the `publish` command exits with code `1`

## MODIFIED Requirements

### Requirement: Record the anchor in each posted comment
The system SHALL write the finding's anchor and severity into the hidden marker of each discussion and reply that it creates for findings, as `<!-- pi-code-review anchor=<anchor> severity=<severity> -->`. For a comment with more than one finding, the marker holds the anchor of the first finding and the highest severity of the findings. When the system reads the anchor of an existing discussion, it SHALL accept a marker with a severity and a marker without a severity.

#### Scenario: A posted comment carries the anchor
- **WHEN** the system creates a discussion for a finding with the anchor `3f9a1c0b2d4e5f60` and the severity `medium`
- **THEN** the discussion body starts with `<!-- pi-code-review anchor=3f9a1c0b2d4e5f60 severity=medium -->`

#### Scenario: A merged comment records the highest severity
- **WHEN** the system creates one discussion for two findings on the same line, with the severities `low` and `high`
- **THEN** the marker of the discussion holds `severity=high`

#### Scenario: A marker from an older version still matches
- **WHEN** an open discussion from this tool starts with `<!-- pi-code-review anchor=3f9a1c0b2d4e5f60 -->`, and a finding has the anchor `3f9a1c0b2d4e5f60`
- **THEN** the system creates no new discussion for that finding

### Requirement: Render comments from templates
The system SHALL build the text of a finding, the text of a resolved reply, and the text of a raised-severity reply from a template. A template is a plain-text file in the template directory: `FINDING.md` for one finding, `RESOLVED.md` for a resolved reply, and `RAISED.md` for a raised-severity reply. The built-in templates are the files `FINDING.md`, `RESOLVED.md`, and `RAISED.md` that the package ships. A file with the same name in the template directory replaces the built-in file. When a built-in file is missing or not valid, the system MUST stop with an error that names the file, and MUST NOT use other text.

A template SHALL fill these placeholders: `${severity}`, `${confidence}`, `${summary}`, `${file}`, and `${line}` in `FINDING.md`, `${reason}` in `RESOLVED.md`, and `${previous}`, `${severity}`, `${confidence}`, `${summary}`, `${file}`, and `${line}` in `RAISED.md`. In `RAISED.md`, `${previous}` is the recorded severity of the discussion, and the other placeholders read the finding. The text `\${` stands for a literal `${`. All other text is plain text and the system MUST NOT change it. This includes any other `${name}`, `$name`, a lone `$`, `{`, `}`, and a backslash that is not followed by `${`. A placeholder reads only the value of the finding, of the fixed declaration, or of the discussion, and MUST NOT read an environment variable. The system SHALL read a template file as UTF-8 text, convert each CRLF line break to LF, and remove the line breaks at its end.

#### Scenario: No template directory
- **WHEN** no template directory is set, and a finding has severity `high`, confidence `medium`, and summary `Null check missing`
- **THEN** the paragraph for that finding is `**Severity**: high`, a line break, a line with two spaces, a line break, `**Confidence**: medium`, a line break, a line with two spaces, a line break, `**Reason**: Null check missing`, a line break, an empty line, a line break, and `---`

#### Scenario: Custom template with the confidence
- **WHEN** `FINDING.md` contains `${confidence}: ${summary}`, and a finding has confidence `low` and summary `Null check missing`
- **THEN** the paragraph for that finding is `low: Null check missing`

#### Scenario: Finding with no confidence
- **WHEN** `FINDING.md` contains `${confidence}: ${summary}`, and a finding from an older findings file has no confidence and summary `Null check missing`
- **THEN** the paragraph for that finding is `unknown: Null check missing`

#### Scenario: Default resolved reply
- **WHEN** no template directory is set, and a fixed declaration has the reason `The check was added`
- **THEN** the reply text after the marker line is `**Resolved**: The check was added`

#### Scenario: Default raised-severity reply
- **WHEN** no template directory is set, a discussion has the recorded severity `medium`, and a finding has severity `high` and summary `The key goes over HTTP`
- **THEN** the reply text after the marker line is `**Severity raised**: medium → high`, a line break, a line with two spaces, a line break, and `**Reason**: The key goes over HTTP`

#### Scenario: Built-in file is missing
- **WHEN** a built-in template file is missing from the package
- **THEN** the system stops before it calls the host API, and reports an error that names the file

#### Scenario: Template file has CRLF line breaks
- **WHEN** a template file uses CRLF line breaks
- **THEN** the filled text uses LF line breaks only

#### Scenario: Custom finding template
- **WHEN** `FINDING.md` contains `${severity}: ${summary} (${file}:${line})`, and a finding has severity `high`, summary `Null check missing`, file `src/a.ts`, and line `12`
- **THEN** the paragraph for that finding is `high: Null check missing (src/a.ts:12)`

#### Scenario: Custom resolved template
- **WHEN** `RESOLVED.md` contains `已修正:${reason}`, and a fixed declaration has the reason `The check was added`
- **THEN** the reply text after the marker line is `已修正:The check was added`

#### Scenario: Template file is missing
- **WHEN** the template directory has `FINDING.md` but no `RESOLVED.md`
- **THEN** the system uses the file from the directory for findings, and the built-in file for resolved replies

#### Scenario: Escaped placeholder
- **WHEN** a template contains `\${summary}` and `${summary}`, and a finding has the summary `Fix it`
- **THEN** the filled text is `${summary}` and `Fix it`

#### Scenario: Backslash elsewhere
- **WHEN** a template contains `C:\dir\${summary}`, and a finding has the summary `Fix it`
- **THEN** the filled text is `C:\dir${summary}`

#### Scenario: Other backslashes are plain text
- **WHEN** a template contains `C:\dir\file and \d+ and ${summary}`, and a finding has the summary `Fix it`
- **THEN** the filled text is `C:\dir\file and \d+ and Fix it`

#### Scenario: Dollar signs and braces are plain text
- **WHEN** `FINDING.md` contains `costs $5 { "text": "${summary}" } $`, and a finding has the summary `Fix it`
- **THEN** the filled text is `costs $5 { "text": "Fix it" } $`

#### Scenario: Other names are plain text
- **WHEN** a template contains `uses $HOME and ${HOME} and ${summary}`, and the environment has a variable `HOME`
- **THEN** the filled text keeps `$HOME` and `${HOME}` as they are, and fills only `${summary}`

#### Scenario: Placeholder of the other file
- **WHEN** `RESOLVED.md` contains `${summary} ${reason}`
- **THEN** the filled text keeps `${summary}` as it is, and fills only `${reason}`

#### Scenario: Text of a finding contains a placeholder
- **WHEN** a finding's summary contains the text `${severity}`
- **THEN** the filled text contains that text without change, and the system does not fill it a second time

### Requirement: Check templates before publishing
The system SHALL check each template that it reads before it creates, replies to, or updates anything on the host. A template is not valid when `FINDING.md` has no `${summary}`, when `RESOLVED.md` has no `${reason}`, when `RAISED.md` has no `${severity}`, or when the file cannot be read as UTF-8 text. The template directory is not valid when it does not exist. The system SHALL check the built-in template files in the same way. An escaped `\${summary}`, `\${reason}`, or `\${severity}` in `RAISED.md` MUST NOT count as the main field. The system MUST stop when a template or the template directory is not valid, and MUST report an error that names the file or the directory and the cause.

When a template has a text of the form `${name}` that is not an escape and is not a placeholder of that file, the system SHALL write one `warn` log line for the file that names the file and the text, and SHALL continue. In this check, `name` is a sequence of letters, digits, and underscores that starts with a letter or an underscore.

#### Scenario: Template without the main field
- **WHEN** `FINDING.md` has no `${summary}`
- **THEN** the system stops before it calls the host API, and reports an error that names `FINDING.md` and `${summary}`

#### Scenario: Resolved template without the main field
- **WHEN** `RESOLVED.md` has no `${reason}`
- **THEN** the system stops before it calls the host API, and reports an error that names `RESOLVED.md` and `${reason}`

#### Scenario: Raised-severity template without the main field
- **WHEN** `RAISED.md` has no `${severity}`
- **THEN** the system stops before it calls the host API, and reports an error that names `RAISED.md` and `${severity}`

#### Scenario: Main field is only escaped
- **WHEN** `FINDING.md` contains `\${summary}` and no other `${summary}`
- **THEN** the system stops before it calls the host API, and reports an error that names `FINDING.md` and `${summary}`

#### Scenario: Misspelled placeholder
- **WHEN** `FINDING.md` contains `${summary} ${severty}`
- **THEN** the system writes one `warn` log line that names `FINDING.md` and `${severty}`, and publishes with the template

#### Scenario: Escaped text raises no warning
- **WHEN** `FINDING.md` contains `${summary} \${HOME}`
- **THEN** the system writes no `warn` log line for the template

#### Scenario: Template directory is missing
- **WHEN** the template directory does not exist
- **THEN** the system stops before it calls the host API, and reports an error that names the directory

#### Scenario: Template file cannot be read
- **WHEN** `FINDING.md` exists but the system cannot read it
- **THEN** the system stops before it calls the host API, and reports an error that names `FINDING.md`

#### Scenario: Valid templates
- **WHEN** every template in the directory is valid
- **THEN** the system publishes with those templates
