## MODIFIED Requirements

### Requirement: Copy the head commit before the agents start
The `review` command SHALL make a shallow copy of the head commit of the merge request in a new temporary directory before the first agent starts. The copy MUST hold the files of the head commit, with the head SHA that GitLab reports for the merge request. The copy MUST come from the project of the merge request URL. The system MUST take the copy from the head ref of the merge request, so that a merge request from a fork works. When the Git server has no head ref for the merge request, the system SHALL fetch the head commit by its SHA from the same project. The system SHALL make the copy one time per review.

#### Scenario: The copy has the head commit
- **WHEN** `review` starts for a merge request with the head SHA `abc123`
- **THEN** the agents read files from a copy whose commit is `abc123`

#### Scenario: A merge request from a fork
- **WHEN** the source branch of the merge request is in a fork of the project
- **THEN** the copy holds the files of the head commit of the merge request

#### Scenario: The head ref is removed but the commit remains
- **WHEN** the Git server has no head ref for the merge request, and it gives the head commit by its SHA
- **THEN** the agents read files from a copy of the head commit

#### Scenario: The head moved after the diff was read
- **WHEN** the copy has a commit that is not the head SHA that GitLab reported for the diff
- **THEN** `review` stops with an error that gives both SHAs, and no agent runs

### Requirement: Stop with a clear error when the copy is not possible
The `review` command MUST stop with a non-zero exit code and an error that names the cause when it cannot make the copy. It MUST NOT go on with a different source of code, and MUST NOT write a findings file as if the review had run. The causes are: `git` is not installed, the access check failed, the head commit is not available, and the commit is not the head SHA. The head commit is not available when the head ref of the merge request is not found and the fetch by SHA also fails. The system SHALL check that `git` is installed before it starts the review.

#### Scenario: Git is not installed
- **WHEN** `review` starts on a host where the `git` command is not found
- **THEN** `review` stops before it calls the model, with an error that says that `git` is required

#### Scenario: The access check fails
- **WHEN** the Git server answers the copy with an authentication error
- **THEN** `review` stops with an error that says that the token cannot read the repository, and does not fetch by SHA

#### Scenario: The head ref is not found
- **WHEN** the Git server has no head ref for the merge request, and the fetch by SHA fails
- **THEN** `review` stops with an error that names the head ref and the head SHA
