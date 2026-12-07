## MODIFIED Requirements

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
