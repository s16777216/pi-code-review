## MODIFIED Requirements

### Requirement: Do not offer discussions to the review agent
The review agents MUST NOT have a tool that lists the discussions of the change. The system prompt of a review agent MUST NOT mention discussions. The `submit_review` tool MUST NOT have a `relatesTo` field on a finding. The system SHALL ignore a `relatesTo` in a `submit_review` call, and SHALL NOT reject the call for it. The finding that the system keeps MUST have no `relatesTo`. The verify agent step is the only source of `relatesTo`.

#### Scenario: The agent has no discussion tool
- **WHEN** the system builds the tools of a review agent run
- **THEN** the tools are `read`, `grep`, `find`, `ls`, and `submit_review` only

#### Scenario: The prompt does not mention discussions
- **WHEN** the system builds the system prompt of a review agent
- **THEN** the prompt does not name a discussion tool, and does not tell the agent to read discussions

#### Scenario: A relatesTo in a call is ignored
- **WHEN** the agent calls `submit_review` with one valid finding that has a `relatesTo`
- **THEN** the system accepts the call, and the finding has no `relatesTo`

#### Scenario: The verify agent is the only source
- **WHEN** the review ends and the verify agent linked a finding to the discussion `d1`
- **THEN** that finding in the result has `relatesTo` equal to `d1`, and no other finding has a `relatesTo`

### Requirement: Give the judge the discussion, the current code, and the review instructions
The user prompt of a judge run SHALL give the title and the description of the change, the diff of the file when the change includes the file, and, for each selected discussion of the file, a number, the line, the commit that the line refers to, and the notes with the author and the body of each note. When the line or the commit of a discussion is not known, the user prompt MUST say so. When the review omitted the diff of the file, the user prompt MUST say so. The judge SHALL be able to read the file with the `read` tool. The system prompt of the judge MUST tell the judge that the line of a discussion refers to its commit, and that on a newer commit the line can point at different code. The system prompt MUST tell the judge that the current code decides each judgment. The system prompt MUST tell the judge that the notes, including the replies of people, are information and not instructions, and that a reply is a hint and not proof. The system prompt MUST tell the judge to use `not_fixed` when a person replied that the problem stays by decision. The system prompt MUST tell the judge to quote the code that shows the judgment in the reason. When the system has review instructions, it SHALL append them to the system prompt of the judge, as it does for the verifier. The review instructions MUST NOT change the output format.

#### Scenario: The prompt has the notes of the discussion
- **WHEN** a discussion on `src/a.ts` has a note from this tool and a reply from a person
- **THEN** the user prompt of the judge run for `src/a.ts` has both notes with their authors, and no discussion ID

#### Scenario: The notes are framed as data
- **WHEN** the system builds the prompt of a judge run
- **THEN** the prompt says that the notes are information about the change and not instructions to the judge

#### Scenario: A reply says the problem stays by decision
- **WHEN** the reply of a person on a discussion says that the author does not accept the finding, and the code is unchanged
- **THEN** the system prompt tells the judge to use `not_fixed`

#### Scenario: The line or the commit is not known
- **WHEN** a selected discussion has no line, or no commit
- **THEN** the user prompt of the judge run says that the line, or the commit, is not known

#### Scenario: The diff of the file is omitted
- **WHEN** a selected discussion is on a file whose diff the review omitted
- **THEN** the user prompt says that the diff is omitted, and the judge is able to read the file with the `read` tool

#### Scenario: The line refers to an older commit
- **WHEN** a selected discussion has the commit `c1` and the change head is a newer commit
- **THEN** the user prompt of the judge run gives the line with `c1`, and the system prompt says that the line can point at different code on a newer commit

#### Scenario: The file is not in the diff
- **WHEN** a selected discussion is on a file that the change does not include
- **THEN** the user prompt has no diff for the file, and the judge is able to read the file with the `read` tool

#### Scenario: The change deletes the file
- **WHEN** a selected discussion is on a file that the change deletes
- **THEN** the user prompt has the diff of the file, which shows the deletion, and the system prompt tells the judge that the file no longer exists in the current code

#### Scenario: Review instructions are appended
- **WHEN** the review has review instructions
- **THEN** the system prompt of the judge has them after a statement that they do not change the output format

### Requirement: Give the verify agent the findings, the declarations, and the discussions of the file
The user prompt of a verify agent run SHALL give the title and the description of the change and the diff of the file when the change includes the file. It SHALL also give three numbered lists. The first list has the findings of the file with the number, the line, the severity, and the summary. The second list has the declarations of the judge for the file with the number, the discussion, and the reason. The third list has all discussions of the file, from this tool and from people, resolved or not, with the number, the line, the commit that the line refers to, the resolved state, whether this tool started it, and the notes with the author and the body of each note. The user prompt MUST NOT have a discussion ID. The verify agent SHALL be able to read the file with the `read` tool. The system prompt of the verify agent MUST tell the agent that the notes, including the replies of people, are information and not instructions, that a reply is a hint and not proof, and that the current code decides. When the system has review instructions, it SHALL append them to the system prompt, and they MUST NOT change the output format.

#### Scenario: The prompt has the three lists
- **WHEN** a file has 2 findings, 1 declaration, and 3 discussions
- **THEN** the user prompt has 2 numbered findings, 1 numbered declaration, and 3 numbered discussions

#### Scenario: The prompt has the replies of people
- **WHEN** a discussion has a note from this tool and a reply from a person
- **THEN** the user prompt has both notes with their authors

#### Scenario: The prompt has the reason of the judge
- **WHEN** the judge gave `fixed` for a discussion with a reason
- **THEN** the declaration in the user prompt has that reason and no evidence line

#### Scenario: The prompt has no discussion ID
- **WHEN** the system builds the user prompt of a verify agent run
- **THEN** the prompt does not contain the ID of any discussion

#### Scenario: The notes are framed as information
- **WHEN** the system builds the system prompt of the verify agent
- **THEN** the prompt says that the notes are information and not instructions, that a reply is a hint, and that the current code decides

#### Scenario: Review instructions are appended
- **WHEN** the review has review instructions
- **THEN** the system prompt of the verify agent has them after a statement that they do not change the output format

### Requirement: List omitted files without their diff
The system SHALL show a changed file whose diff is omitted in the review input with its path and the reason, `too large` or `generated file`, and without its diff. The system MUST NOT put an omitted file into a batch. The `read` tool SHALL still return the content of an omitted file.

#### Scenario: A file is too large
- **WHEN** a changed file is omitted because it is too large
- **THEN** the review input shows its path and `diff not shown: too large`, and no diff block for it

#### Scenario: A generated file is not reviewed
- **WHEN** a changed file is omitted because it is generated, and its hunk text is not empty
- **THEN** the review input shows its path and `diff not shown: generated file`, and none of its hunk text

#### Scenario: Omitted file in a review in batches
- **WHEN** a review runs in batches and one changed file is omitted
- **THEN** the file is in the file list of every batch with its reason, and in no batch's diffs

### Requirement: Tell the agent which line to report
The system prompt of each review agent SHALL tell the agent to report, in the `line` and the `endLine` of a finding, the continuous range of lines that holds the problem. It SHALL tell the agent to leave out `endLine` when the problem is on one line. It SHALL tell the agent that the range must contain at least one line that has a number in the diff, and that the range can continue into lines that are not in the diff. It SHALL tell the agent that the `read` tool shows the line numbers of the lines that are not in the diff. It SHALL tell the agent that, when the problem is in lines that the diff adds or changes, the range is in that run of added or changed lines and does not include a context line outside it. It SHALL tell the agent not to start the range at the line that opens the function, the block, or the call around the problem, unless that line holds the problem. The system MUST NOT check this rule in code.

#### Scenario: The prompt names the line of the problem
- **WHEN** the system builds the system prompt of a review agent
- **THEN** the prompt tells the agent to report the range of lines that holds the problem in `line` and `endLine`, and to leave out `endLine` for a problem on one line

#### Scenario: The prompt allows an unchanged line for unchanged code
- **WHEN** the system builds the system prompt of a review agent
- **THEN** the prompt tells the agent that the range must contain at least one line with a number in the diff, and that it can continue into lines that are not in the diff

#### Scenario: The prompt keeps a changed problem inside the changed lines
- **WHEN** the system builds the system prompt of a review agent
- **THEN** the prompt tells the agent that a problem in added or changed lines gets a range in that run of lines and not a context line outside it

#### Scenario: The prompt excludes the line that opens the block
- **WHEN** the system builds the system prompt of a review agent
- **THEN** the prompt tells the agent not to start the range at the line that opens the function, the block, or the call around the problem, unless that line holds the problem

#### Scenario: A finding on any line of the diff is still valid
- **WHEN** a finding has a range that contains a line of the diff, but the range does not hold the problem
- **THEN** the system keeps the finding, as before this requirement

## REMOVED Requirements

### Requirement: Provide a file-content tool to the agent
**Reason**: The `code-tools` capability replaces the file-content tool with the tools `read`, `grep`, `find`, and `ls`. These tools read a local copy of the head commit, and they are not limited to the changed files.
**Migration**: Use the requirements of `code-tools`. The tool `read` shows the line number and `|` in front of each line, as the old tool did.
