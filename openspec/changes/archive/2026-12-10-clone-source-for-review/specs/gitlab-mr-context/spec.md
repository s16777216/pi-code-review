## REMOVED Requirements

### Requirement: Fetch full content of a changed file on demand
**Reason**: The agents read the code from a local copy of the head commit. The system no longer fetches the content of a file from the GitLab API.
**Migration**: Use the requirements of `source-checkout` and `code-tools`.
