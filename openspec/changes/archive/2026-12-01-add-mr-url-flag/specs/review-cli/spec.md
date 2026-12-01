## ADDED Requirements

### Requirement: Review accepts a merge request URL
The `review` command SHALL accept the `--mr-url` flag with the web URL of a GitLab merge request. The system SHALL take the API URL, the project path, and the merge request IID from that URL. The API URL is the URL origin followed by `/api/v4`. The project path is the URL path before `/-/merge_requests/`, without the path of the GitLab server. The path of the GitLab server is empty, or is the path of the `--gitlab-url` value before `/api/v4`. The merge request IID is the number after `/-/merge_requests/`. The system MUST ignore the URL parts after the IID, the query, and the fragment. The `--mr-url` flag SHALL win over the `--project-id` flag, the `--mr` flag, `CI_API_V4_URL`, `CI_PROJECT_ID`, and `CI_MERGE_REQUEST_IID`. The `--gitlab-url` flag SHALL win over the API URL from `--mr-url`. The `publish` command MUST NOT accept the `--mr-url` flag.

#### Scenario: Review reads the merge request from the URL
- **WHEN** a person passes `--mr-url http://192.168.6.15/rplb/backend/-/merge_requests/192` to the `review` command
- **THEN** the system reviews merge request `192` of project `rplb/backend` through the API URL `http://192.168.6.15/api/v4`

#### Scenario: Extra URL parts are ignored
- **WHEN** a person passes `--mr-url http://host/a/b/c/-/merge_requests/7/diffs?view=inline#note_1` to the `review` command
- **THEN** the system reviews merge request `7` of project `a/b/c`

#### Scenario: The URL wins over the merge request variables
- **WHEN** `CI_PROJECT_ID` and `CI_MERGE_REQUEST_IID` name one merge request, and `--mr-url` names another merge request
- **THEN** the system reviews the merge request in `--mr-url`

#### Scenario: The gitlab-url flag wins over the URL origin
- **WHEN** a person passes `--mr-url http://host/gitlab/team/app/-/merge_requests/3` and `--gitlab-url http://host/gitlab/api/v4` to the `review` command
- **THEN** the system reviews merge request `3` of project `team/app` through the API URL `http://host/gitlab/api/v4`

#### Scenario: The URL is not on the GitLab server of the gitlab-url flag
- **WHEN** a person passes `--mr-url http://host/team/app/-/merge_requests/3` and `--gitlab-url http://host/gitlab/api/v4` to the `review` command
- **THEN** the system stops with a configuration error that names both flags, and exits with code 2 before it calls the GitLab API

#### Scenario: The URL wins over the project and merge request flags
- **WHEN** a person passes `--project-id 5 --mr 9` and an `--mr-url` that names another merge request to the `review` command
- **THEN** the system reviews the merge request in `--mr-url`

#### Scenario: The URL is not a merge request URL
- **WHEN** a person passes a `--mr-url` value that is not an `http` or `https` URL, or that has no `/-/merge_requests/<number>` part
- **THEN** the system stops with a configuration error that shows the expected URL form, and exits with code 2 before it calls the GitLab API

#### Scenario: The URL runs the review outside a merge request pipeline
- **WHEN** `CI_MERGE_REQUEST_IID` is not set, and a person passes `--mr-url` to the `review` command
- **THEN** the system runs the review and does not skip it

#### Scenario: Publish does not accept the URL flag
- **WHEN** a person passes the `--mr-url` flag to the `publish` command
- **THEN** the system rejects the command line with a clear error
