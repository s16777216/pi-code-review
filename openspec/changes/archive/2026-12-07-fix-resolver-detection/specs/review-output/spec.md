## ADDED Requirements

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
