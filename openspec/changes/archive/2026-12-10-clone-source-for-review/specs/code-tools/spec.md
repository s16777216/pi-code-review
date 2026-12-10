## Purpose

Defines the four read-only tools that let an agent read and search the code of the copy of the head commit, and the limits that keep them safe and small.

## ADDED Requirements

### Requirement: Give four read-only code tools to the agents
The review agents, the verifier, the judge, and the verify agent SHALL each have the tools `read`, `grep`, `find`, and `ls`. These tools MUST NOT change a file. The tools SHALL read only the copy of the head commit of the merge request. The tools SHALL NOT call the GitLab API.

#### Scenario: The tools of a review agent
- **WHEN** the system builds the tools of a review agent run
- **THEN** the tools are `read`, `grep`, `find`, `ls`, and `submit_review`

#### Scenario: The tools of a judge run
- **WHEN** the system builds the tools of a judge run
- **THEN** the tools are `read`, `grep`, `find`, `ls`, and the submit tool of the judge

### Requirement: Read a file with line numbers
The `read` tool SHALL return the content of one file with the line number and the separator `|` in front of each line. The line number is the line number in the file. The tool SHALL accept an optional start line `offset` and an optional number of lines `limit`. The tool MUST return at most 2,000 lines and at most 100,000 characters in one call. When the tool cuts the result, it SHALL add a line that gives the shown range, the number of lines of the file, and the `offset` for the next call. The tool SHALL give an error result for a file that does not exist, for a directory, for a file with binary content, and for a file larger than 2 MB.

#### Scenario: The agent reads a changed file
- **WHEN** the agent calls `read` for a changed file, and line 42 of the file is an added line in the diff
- **THEN** the tool shows the text of that line after the number 42

#### Scenario: The agent reads a file that the change did not touch
- **WHEN** the agent calls `read` for a file of the repository that the change did not touch
- **THEN** the tool returns the content of that file

#### Scenario: The agent reads a part of a long file
- **WHEN** the agent calls `read` with the `offset` 500 and the `limit` 50 for a file of 3,000 lines
- **THEN** the tool returns the lines 500 to 549, and a line that gives the `offset` 550 for the next call

#### Scenario: The file is longer than the limit
- **WHEN** the agent calls `read` for a file with 5,000 lines
- **THEN** the tool returns the first 2,000 lines or the first 100,000 characters, and a line that gives the shown range, 5,000 lines in the file, and the `offset` for the next call

#### Scenario: The file has binary content
- **WHEN** the agent calls `read` for a file that has a NUL byte in its first 8,000 bytes
- **THEN** the tool returns an error result that says the file is binary

#### Scenario: The file is larger than 2 MB
- **WHEN** the agent calls `read` for a file of 3 MB
- **THEN** the tool returns an error result that says the file is too large and tells the agent to use `grep`

### Requirement: Search the code with grep
The `grep` tool SHALL search the files of the copy that the Git index tracks. It SHALL accept a pattern, an optional path to limit the search, an option for a case-insensitive search, an option for a fixed string, and an option for the number of context lines. The tool SHALL return each match as the path, the line number, and the line text. The tool MUST return at most 100 matches, and MUST cut each line at 500 characters. When the tool cuts the result, it SHALL say so. The tool MUST NOT treat a pattern or a path as a command option.

#### Scenario: A match in two files
- **WHEN** the agent calls `grep` for `parseDiff`, and two files hold that text
- **THEN** the tool returns the path, the line number, and the line text of each match

#### Scenario: No match
- **WHEN** the agent calls `grep` for a text that no file holds
- **THEN** the tool returns a result that says there are no matches, and the result is not an error

#### Scenario: Too many matches
- **WHEN** a pattern has 400 matches
- **THEN** the tool returns 100 matches and a line that says that the result was cut

#### Scenario: A pattern that looks like an option
- **WHEN** the agent calls `grep` with the pattern `--help`
- **THEN** the tool searches for the text `--help`, and does not show the help of `git`

### Requirement: Find files by name
The `find` tool SHALL list the paths of the files that the Git index tracks and that match a glob pattern. It SHALL accept an optional directory to limit the search. The tool MUST return at most 1,000 paths. When the tool cuts the result, it SHALL say so.

#### Scenario: Find by extension
- **WHEN** the agent calls `find` with the pattern `**/*.test.ts`
- **THEN** the tool returns the paths of the tracked files that have this extension

#### Scenario: Too many paths
- **WHEN** the pattern matches 3,000 files
- **THEN** the tool returns 1,000 paths and a line that says that the result was cut

### Requirement: List a directory
The `ls` tool SHALL list the entries of one directory of the copy. It SHALL mark a directory with a final `/`. It SHALL sort the entries by name. The tool MUST return at most 500 entries. When the tool cuts the result, it SHALL say so. The tool MUST NOT list the `.git` directory.

#### Scenario: List the root
- **WHEN** the agent calls `ls` with no path
- **THEN** the tool lists the entries of the root of the copy, and `.git` is not in the list

### Requirement: Keep the tools inside the copy
Every tool MUST refuse a path that leaves the copy. This holds for an absolute path, for a path with `..`, and for a symbolic link that points outside the copy. A tool MUST NOT read, list, or return a match from the `.git` directory. A tool MUST treat a file with a secret name as a file that does not exist. The secret names are `.env`, `.env.*`, `.npmrc`, `.netrc`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, and `id_ed25519*`.

#### Scenario: A path with two dots
- **WHEN** the agent calls `read` with the path `../../etc/passwd`
- **THEN** the tool returns an error result and no content

#### Scenario: An absolute path
- **WHEN** the agent calls `read` with an absolute path outside the copy
- **THEN** the tool returns an error result and no content

#### Scenario: A symbolic link that leaves the copy
- **WHEN** the repository has a symbolic link whose target is outside the copy, and the agent reads the link
- **THEN** the tool returns an error result and no content

#### Scenario: A secret file
- **WHEN** the repository has a file `.env`, and the agent calls `read` for it
- **THEN** the tool returns the same error result as for a file that does not exist

#### Scenario: A secret file in a search
- **WHEN** the text of a search is in `.env` and in `src/a.ts`
- **THEN** `grep` returns the match in `src/a.ts` only

### Requirement: Limit the tool calls of an agent run
The four tools SHALL share one call counter for each agent run. The tools MUST answer at most 60 calls in one agent run. After the 60th call, a tool SHALL return an error result that tells the agent to finish with the information it has, and SHALL NOT read the copy.

#### Scenario: The agent mixes tools
- **WHEN** the agent makes 30 calls to `read` and 31 calls to `grep` in one run
- **THEN** the 61st call returns the error result, and the copy is not read for that call
