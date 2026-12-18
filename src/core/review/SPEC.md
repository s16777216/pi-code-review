# src/core/review

Implements capabilities `ai-diff-review` (central spec: `openspec/specs/ai-diff-review/spec.md`) and `review-confidence` (`openspec/specs/review-confidence/spec.md`).

## Responsibility

A platform-agnostic review engine. It takes a `ReviewContext`, runs three AI agents over the change, one for each review focus (the whole change, or batches when it does not fit the context window), removes duplicate findings, has a verifier agent check the findings of each file, has a judge agent check the open discussions from this tool, has a verify agent make the final decisions on the findings and the declarations, and returns validated findings, resolved discussions, unreviewed files, and warnings. A deduplication or verification step that fails keeps the findings and records a warning. A judgment step or a verify agent step that fails only writes a `warn` log line and resolves nothing. A review run that fails fails the review.

## Entry points

- `engine.ts`: `AgentReviewEngine.review()`, `buildSystemPrompt()`. Plans the run scopes, runs three agents on each (one for each review focus) in one pool (`MAX_PARALLEL_RUNS`) with retries (`MAX_RUN_TRIES`), a cap on the model requests of one run (`MAX_MODEL_REQUESTS`, a run over the cap fails and is not tried again), and one more try with a larger output limit when a run stops at the token limit, merges results, and runs the deduplication step, the verification step, the discussion judgment step, and the verify agent step. The runs of the three steps for one file share one method.
- `runPool.ts`: `RunLimit`, `runPool`, `MAX_PARALLEL_RUNS`, and the two priorities. The one limit of active agent runs for a review, and the pool that runs jobs under it.
- `focus.ts`: `REVIEW_FOCUSES`, the three built-in review focuses and their system prompt paragraphs.
- `dedup.ts`: the deduplication step: `selectForDedup`, `buildDedupPrompt`, `validateGroups`, `keepOnePerGroup`, `settleGroups` (it gives each kept finding its corroboration and removes the review focus), `describeGroups` (the group and the outcome of each finding, for the trace), and the `submit_groups` tool.
- `verify.ts`: the verification step: the verifier prompts, `groupByFile`, the `submit_verdicts` tool, `validateVerdicts`, and `applyVerdicts` (it sets the verdict and the confidence of each kept finding).
- `confidence.ts`: `deriveConfidence`, the confidence of a finding from its corroboration and its verdict.
- `judge.ts`: the discussion judgment step: the judge prompts, `selectDiscussions`, `groupDiscussionsByFile`, `buildJudgePrompt`, the `submit_judgments` tool, and `validateJudgments` (it removes an `evidence` field that a model sends).
- `verifyAgent.ts`: the verify agent step: the prompts, `groupForVerifyAgent`, the `submit_decisions` tool, `validateDecisions`, and `applyDecisions`.
- `agent.ts`: `createSubmitReviewTool` (the only way the agent reports findings, each on a line or a range of lines). The tools that read and search the code are in `../workspace/`.
- `changedFile.ts`: `ChangedFile` and `ChangeSet`, the changed files of a review: line and range checks, the anchor line of a range, and the old-file position of a new-file line. `diff.ts`: diff parsing and numbering.
- `findings.ts`: `validateFinding`, `validateStoredFinding` (for the findings file), `validateResolvedDiscussion`, `ReviewFailureError` (it has a failure `category`). Also used by `src/findingsFile.ts`. `Severity` values are `critical`, `high`, `medium`, `low`, `pre_existing`.
- `scope.ts`: `RunScope`, `WholeChange`, `Batch` (what one agent run sees and which findings it may report).
- `batch.ts`: `planBatches`, `MAX_BATCHES`. `prompt.ts`: the user prompt builders. They fill the templates `src/template/BATCH_PROMPT.md` and `WHOLE_PROMPT.md`, which `promptTemplates()` reads. `systemPrompts()` reads the system prompts from `src/template/system/`. `checks.ts`: `runChecks` (the diff check of a finding's line or range and the anchor, then the optional steps: deduplication, judge, and verify agent), `listUnreviewedFiles`. `anchor.ts`: `computeAnchor`.
- `telemetry.ts`: the spans and the content of a review run on the `pi-telemetry` contract: `traceTools`, `recordResponses`, `recordModelRequest`, `dropRecorder`, `textAttributes`, and `NOOP_SPAN`, and the events of the outcome of each finding and discussion (`recordDiscussionStates`, `recordFindings`, `recordVerdict`, `recordJudgment`, `recordFindingDecision`, `recordDeclarationDecision`, `recordDeduplication`). The drop events hold the review focus of the finding. The engine starts a span for each step, agent run, model request, and tool call under the run span.
- `fauxFocus.ts`: test helpers that route faux provider responses by review focus, and answer the deduplication, verification, and judgment steps.

## Interfaces and dependencies

- Consumes `ReviewContext` and produces `ReviewResult` (`src/core/types.ts`). Nothing here names a host.
- Pass/fail is decided outside the engine by `src/core/passFail.ts` (`decidePassFail`).
- `__golden__/review-output.txt` pins the prompts and output; regenerate it with `UPDATE_GOLDEN=1` when they change on purpose. It must stay LF.
