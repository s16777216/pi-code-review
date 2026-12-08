## Purpose

The GitLab sink adapter for the `ReviewEngine`. Publishes the engine's findings where a human will see them: inline merge request comments.

## Requirements

### Requirement: Publish findings as inline merge request comments
The system SHALL create one GitLab merge request discussion per valid finding, at the finding's file and line, except in the cases below. For a finding with an end line, the discussion SHALL cover the range from the line to the end line, and its position SHALL be on the end line. The system SHALL create a range discussion also when lines of the range are not in the diff. A finding whose `relatesTo` names an open discussion MUST NOT create a discussion. A finding whose `relatesTo` names a resolved discussion that this tool resolved SHALL become a reply in that discussion, and the system SHALL reopen it. This tool resolved a discussion when the account that resolved it wrote a note with the marker of this tool in that discussion. A finding whose `relatesTo` names a resolved discussion that this tool did not resolve MUST NOT create a discussion or a reply, and the system MUST NOT reopen that discussion. A finding with no `relatesTo` SHALL be handled in the same way when a discussion from this tool has the same anchor. A finding that the system skips because of an existing discussion SHALL still count for the pass/fail result. The system SHALL hold back a finding whose `verdict` is `uncertain` or `unverified`: the system MUST NOT create a discussion or a reply for it, and it MUST NOT count for the pass/fail result. A finding that has no `verdict` MUST NOT be held back.

#### Scenario: Valid finding becomes an inline comment
- **WHEN** the system has a valid finding for a changed file and line
- **THEN** the system creates a merge request discussion at that file and line, with the finding's severity and summary in the comment body

#### Scenario: Finding with an end line becomes a range comment
- **WHEN** the system has a valid finding with the line 562 and the end line 600
- **THEN** the system creates a merge request discussion that covers the lines 562 to 600, with its position on the line 600

#### Scenario: Discussion creation fails for one finding
- **WHEN** the GitLab API rejects one finding's discussion
- **THEN** the system logs the failure and continues publishing the remaining findings

#### Scenario: Finding relates to an open discussion
- **WHEN** a finding's `relatesTo` names a discussion that is not resolved
- **THEN** the system does not create a discussion or a reply for that finding

#### Scenario: Finding relates to a resolved discussion
- **WHEN** a finding's `relatesTo` names a resolved discussion, and the account that resolved it wrote a note with the marker of this tool in that discussion
- **THEN** the system adds a reply with the finding's severity and summary to that discussion, and marks the discussion as not resolved

#### Scenario: Finding relates to a discussion that a person resolved
- **WHEN** a finding's `relatesTo` names a resolved discussion, and the account that resolved it wrote no note with the marker of this tool in that discussion
- **THEN** the system does not create a discussion or a reply for that finding, and does not change the discussion

#### Scenario: The account that resolved a discussion is not known
- **WHEN** a finding's `relatesTo` names a resolved discussion, and the GitLab API does not give the account that resolved it
- **THEN** the system does not create a discussion or a reply for that finding, and does not change the discussion

#### Scenario: A skipped finding still fails the run
- **WHEN** the only finding has the severity `high`, the threshold is `high`, and its `relatesTo` names a discussion that a person resolved
- **THEN** the system posts no comment for that finding, and the result is `fail`

#### Scenario: Reopening a discussion fails
- **WHEN** the system adds the reply, and the GitLab API rejects the request to reopen the discussion
- **THEN** the system keeps the reply, writes one `warn` log line, and continues

#### Scenario: Finding relates to a discussion that no longer exists
- **WHEN** a finding's `relatesTo` names an ID that is not in the merge request's discussions
- **THEN** the system creates a new discussion for that finding

#### Scenario: Finding matches an open discussion from this tool by anchor
- **WHEN** a finding has no `relatesTo`, and an open discussion from this tool has the same anchor
- **THEN** the system does not create a discussion for that finding

#### Scenario: Finding matches a resolved discussion from this tool by anchor
- **WHEN** a finding has no `relatesTo`, and only a resolved discussion from this tool has the same anchor, and this tool resolved it
- **THEN** the system adds a reply with the finding's severity and summary to that discussion, and marks the discussion as not resolved

#### Scenario: Finding matches a discussion from this tool that a person resolved
- **WHEN** a finding has no `relatesTo`, and a resolved discussion from this tool has the same anchor, and a person resolved it
- **THEN** the system does not create a discussion or a reply for that finding, and does not change the discussion

#### Scenario: Finding matches an open and a resolved discussion by anchor
- **WHEN** a finding has no `relatesTo`, and both an open and a resolved discussion from this tool have the same anchor
- **THEN** the system does not create a discussion or a reply for that finding

#### Scenario: Finding matches two resolved discussions by anchor
- **WHEN** a finding has no `relatesTo`, and two resolved discussions from this tool have the same anchor, and this tool resolved both
- **THEN** the system replies in, and reopens, the one that comes last in the merge request's list of discussions

#### Scenario: Finding is on the same line as a person's discussion
- **WHEN** a finding has no `relatesTo`, and a discussion from a person is on the same line
- **THEN** the system creates a new discussion for that finding

#### Scenario: Existing discussions cannot be read
- **WHEN** the GitLab API returns an error for the request that lists the discussions
- **THEN** the system writes one `warn` log line and creates a new discussion for every finding

#### Scenario: An uncertain finding is held back
- **WHEN** a finding has the verdict `uncertain` and no existing discussion covers it
- **THEN** the system does not create a discussion for it

#### Scenario: A finding that was not verified is held back
- **WHEN** a finding has the verdict `unverified`
- **THEN** the system does not create a discussion for it

#### Scenario: A held back finding does not reopen a discussion
- **WHEN** a finding has the verdict `uncertain`, and its `relatesTo` names a resolved discussion that this tool resolved
- **THEN** the system adds no reply to that discussion and does not reopen it

#### Scenario: A held back finding does not fail the run
- **WHEN** the only finding has the severity `high` and the verdict `uncertain`, and the threshold is `high`
- **THEN** `publish` reports a passing outcome

#### Scenario: A finding that has no verdict is not held back
- **WHEN** a finding from an older findings file has no `verdict`
- **THEN** the system publishes it as before

#### Scenario: A confirmed finding is published
- **WHEN** a finding has the verdict `confirmed`
- **THEN** the system publishes it as before

### Requirement: Find the account that resolved a discussion
The system SHALL take the account that resolved a discussion from the earliest resolvable note of the discussion that names a resolver. The system MUST NOT take it from a later note. GitLab marks a note that is posted in a resolved discussion as resolved by the account that posts it, so a later note can name an account that did not resolve the discussion. A discussion that is not resolved SHALL have no resolver.

#### Scenario: A person resolved and this tool replied later
- **WHEN** a person resolved a discussion, this tool then posted a reply in it, and a finding relates to that discussion
- **THEN** the system reads the person as the resolver, and does not create a discussion or a reply, and does not reopen the discussion

#### Scenario: This tool resolved a discussion that a person had resolved before
- **WHEN** a person resolved a discussion, someone reopened it, and then this tool resolved it
- **THEN** the system reads this tool as the resolver

#### Scenario: A discussion is open
- **WHEN** at least one resolvable note of a discussion is not resolved
- **THEN** the system gives no resolver for that discussion

### Requirement: Mark comments posted by this tool
The system SHALL start the body of each discussion that it creates with the marker `<!-- pi-code-review -->`. The marker is an HTML comment, so GitLab does not show it in the rendered comment.

#### Scenario: A posted comment carries the marker
- **WHEN** the system creates a discussion for a finding
- **THEN** the discussion body starts with `<!-- pi-code-review -->`, followed by the severity and the summary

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

### Requirement: Count skipped findings toward pass or fail
The system SHALL decide pass or fail from every finding in the findings file. A finding for which the system creates no discussion MUST count toward the decision.

#### Scenario: Every finding relates to an open discussion
- **WHEN** every finding relates to an open discussion, one finding has severity `high`, and the threshold is `high`
- **THEN** the system creates no discussion, and the `publish` command exits with a non-zero code

### Requirement: Resolve discussions declared fixed
For each fixed declaration in the findings file, the system SHALL add a reply with the reason to the discussion, and then resolve the discussion. The text of the reply SHALL come from the resolved template. The system MUST NOT resolve a discussion that this tool did not start. A failure for one declaration MUST NOT stop the others.

#### Scenario: Declared discussion is resolved
- **WHEN** the findings file declares an open discussion from this tool as fixed
- **THEN** the system adds a reply that starts with the marker and contains the reason, and then resolves the discussion

#### Scenario: Discussion was resolved after the review
- **WHEN** the findings file declares a discussion as fixed, and the discussion is already resolved at publish time
- **THEN** the system adds no reply and makes no change

#### Scenario: Discussion no longer exists
- **WHEN** the findings file declares a discussion as fixed, and the discussion is not in the merge request at publish time
- **THEN** the system writes one `warn` log line and continues

#### Scenario: Discussion was not started by this tool
- **WHEN** the findings file declares a discussion that has no marker at publish time
- **THEN** the system does not reply to or resolve that discussion, and writes one `warn` log line

#### Scenario: Resolve request fails
- **WHEN** the system adds the reply, and the GitLab API rejects the resolve request
- **THEN** the system keeps the reply, writes one `warn` log line, and continues with the other declarations

#### Scenario: Pass or fail ignores declarations
- **WHEN** the findings file has declarations and findings
- **THEN** the system decides pass or fail from the findings only

#### Scenario: Reply uses the resolved template
- **WHEN** a resolved template is set, and the findings file declares an open discussion from this tool as fixed
- **THEN** the reply starts with the marker line, and then has the text that the resolved template gives

### Requirement: Merge findings on the same line into one comment
After the system decides what to do with each finding, it SHALL create one discussion for all findings that would each create a discussion on the same file, line, and end line, and one reply for all findings that would each reply to the same discussion. The comment MUST start with one marker line, followed by one paragraph for each finding, in findings file order. The finding template SHALL give the text of each paragraph. The system MUST join the paragraphs with one blank line, and a template MUST NOT change how the system joins them.

#### Scenario: Two findings on the same line
- **WHEN** two findings without `relatesTo` are on the same file and line, and no discussion from this tool has their anchor
- **THEN** the system creates one discussion at that position, whose body has the marker line and then both findings, each with its own severity

#### Scenario: Two findings on the same line with different end lines
- **WHEN** two findings without `relatesTo` are on the same file and line, one has the end line 40, and the other has no end line
- **THEN** the system creates one discussion for each finding

#### Scenario: Two findings on different lines with the same text
- **WHEN** two findings are on different lines of the same file, and the two lines have the same text
- **THEN** the system creates one discussion for each finding

#### Scenario: Two findings reply to the same discussion
- **WHEN** two findings would each reply to the same resolved discussion
- **THEN** the system adds one reply with both findings, and reopens the discussion once

#### Scenario: One finding in a group
- **WHEN** only one finding would create a discussion at a file and line
- **THEN** the discussion body is the marker line followed by that finding's paragraph

#### Scenario: Merged findings use the finding template
- **WHEN** `FINDING.md` contains `- ${summary}`, and two findings are on the same file and line
- **THEN** the discussion body is the marker line, then `- ` and the first summary, then a blank line, then `- ` and the second summary

#### Scenario: Template cannot change the marker
- **WHEN** `FINDING.md` contains the text `<!-- pi-code-review anchor=0000000000000000 -->`
- **THEN** the first line of the discussion body is still the marker line that the system writes, with the anchor of the finding

### Requirement: Keep one review status comment
The system SHALL keep one general merge request comment from this tool that starts with `<!-- pi-code-review unreviewed -->`. This comment is the review status comment. The system SHALL create it when the merge request has no such comment and the findings file has one of these: a `failed` object, a warning, an unreviewed file with the reason `too_large`, or no finding. The system SHALL update that comment instead of creating a second one. The body is the marker line, then these parts in this order, each as a separate paragraph: the failure text, one warning text for each warning code that the file has, and the list of files too large to review. Files with the reason `generated` MUST NOT be listed. The failure text, the warning texts, and the paths MUST be the only content that the system takes from the findings file. The text of an error MUST NOT be in the comment. A failure MUST NOT stop `publish`.

The failure text is `**Review failed:**`, then one sentence for the category, then `No finding was posted.` The sentences are: for `model_failed`, "A model call failed after 3 tries."; for `output_cut`, "The model output was cut at the token limit, also after one retry with a larger limit."; for `too_large`, "The change is too large for the context window of the model."; for `other`, "The review stopped because of an error. See the job log."

The warning texts are `**Warning:**` and: for `deduplication_failed`, "The step that removes duplicate findings failed. Some comments may repeat."; for `verification_failed`, "The check of the findings failed for these files. Their findings are not verified:" and the list of paths; for `verification_skipped`, "These files are too large for the check of the findings. Their findings are not verified:" and the list of paths.

The body ends with the sentence "Every changed file was reviewed in the latest review." when the review did not fail and no file is too large. When the findings file also has no warning and no finding, the body is the marker line and the one paragraph `**Review passed:** No finding in the latest review. Every changed file was reviewed.` In that case the system MUST NOT write the sentence "Every changed file was reviewed in the latest review."

#### Scenario: First run with a file too large
- **WHEN** the findings file has one file with the reason `too_large`, and the merge request has no such comment from this tool
- **THEN** the system creates one general comment that starts with the marker and names that file

#### Scenario: Same files on a later run
- **WHEN** the merge request already has the comment, and its body is the body that the system would write
- **THEN** the system does not create or update a comment

#### Scenario: Different files on a later run
- **WHEN** the merge request already has the comment, and the files too large are different
- **THEN** the system updates that comment to list the current files, and creates no other comment

#### Scenario: No file is too large any more
- **WHEN** the merge request has the comment, and the findings file has no file with the reason `too_large`, no warning, no `failed` object, and at least one finding
- **THEN** the system updates the comment to say that every changed file was reviewed in the latest review

#### Scenario: Only generated files
- **WHEN** the findings file has only files with the reason `generated`, it has at least one finding, and the merge request has no such comment
- **THEN** the system creates no comment

#### Scenario: Creating the comment fails
- **WHEN** the GitLab API rejects the request to create or update the comment
- **THEN** the system writes one `warn` log line and continues

#### Scenario: The review failed
- **WHEN** the findings file has `failed` with the category `output_cut`
- **THEN** the system creates or updates the comment with the marker line and the failure text for `output_cut`, and the body does not say that every changed file was reviewed

#### Scenario: The review has a warning
- **WHEN** the findings file has one warning with the code `deduplication_failed`, and no file is too large
- **THEN** the system creates or updates the comment with the marker line, the warning text for `deduplication_failed`, and the sentence that every changed file was reviewed

#### Scenario: A verification warning lists the files
- **WHEN** the findings file has two warnings with the code `verification_failed` for `src/a.ts` and `src/b.ts`
- **THEN** the body holds one warning text for `verification_failed` that lists both paths

#### Scenario: The comment from an earlier run is updated
- **WHEN** the merge request has a comment that lists a file too large from an earlier run, and the new findings file has a `failed` object
- **THEN** the system updates that comment and creates no second comment

#### Scenario: The failure comment becomes a clean status
- **WHEN** the merge request has a comment with a failure text, and the new findings file has no `failed` object, no warning, no file too large, and at least one finding
- **THEN** the system updates the comment to say that every changed file was reviewed in the latest review

#### Scenario: The comment has no error text
- **WHEN** the review failed with an error whose text names an internal host name
- **THEN** the body of the comment does not hold that text

#### Scenario: A clean run with no finding
- **WHEN** the findings file has no finding, no warning, no `failed` object, and no file with the reason `too_large`, and the merge request has no such comment
- **THEN** the system creates one general comment that starts with the marker, and the body has the text "**Review passed:** No finding in the latest review. Every changed file was reviewed."

#### Scenario: A second clean run with no finding
- **WHEN** the merge request has the comment with the text of a clean run, and the new findings file has no finding, no warning, no `failed` object, and no file too large
- **THEN** the system does not create or update a comment

#### Scenario: A clean run after a failure
- **WHEN** the merge request has a comment with a failure text, and the new findings file has no finding, no warning, no `failed` object, and no file too large
- **THEN** the system updates that comment to the text of a clean run, and creates no second comment

#### Scenario: A finding after a clean run
- **WHEN** the merge request has the comment with the text of a clean run, and the new findings file has a finding, no warning, no `failed` object, and no file too large
- **THEN** the system updates that comment to the sentence that every changed file was reviewed in the latest review, and the body does not say that there is no finding

#### Scenario: Only generated files and no finding
- **WHEN** the findings file has only files with the reason `generated`, it has no finding, and the merge request has no such comment
- **THEN** the system creates the comment with the text of a clean run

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
