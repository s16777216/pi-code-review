## ADDED Requirements

### Requirement: Find the project ID of a project path
When the `review` command gets a project path from a merge request URL, the system SHALL get the numeric project ID of that path from the GitLab API before it fetches the merge request. The system SHALL use the numeric project ID for all later API calls, for the findings file `source`, and for the trace. The system SHALL find the project ID one time per review.

#### Scenario: The project path is found
- **WHEN** GitLab returns project `123` for the project path `rplb/backend`
- **THEN** the findings file `source` holds the project ID `123`, and the system fetches the merge request of project `123`

#### Scenario: The project path is not found
- **WHEN** GitLab returns HTTP 404 for the project path
- **THEN** the system stops with an error that names the project path, and the error says that the project does not exist or that the token cannot read it

#### Scenario: The project ID comes from a flag or a variable
- **WHEN** the project ID comes from `--project-id` or `CI_PROJECT_ID`
- **THEN** the system does not call the GitLab API to find the project ID
