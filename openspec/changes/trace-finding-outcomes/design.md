## Context

See proposal.md for the problem. The engine computes the anchor of each finding after the diff check, in `runChecks` (`src/core/review/checks.ts`). Every later step sees findings with anchors. A discussion of this tool has the anchor of its first finding in its marker, and `ReviewDiscussion.anchor` holds it. The judge selects only discussions with an anchor.

Today the trace records the number of findings before and after each step. The discussion judgment step writes an `info` log line for each `fixed` judgment, and this line becomes a `picr.log` event on the root span. The other judgments, the verdicts, and the decisions of the verify agent are only in `debug` log lines, which do not reach the trace. `tracedGateway.ts` gives each written discussion a span with the file and the line, but not the anchor.

## Goals / Non-Goals

**Goals:**

- Record each decision about a finding or a discussion as one structured event, with the anchor as the join key.
- Keep the findings file, the comments, the prompts, and the exit code the same.

**Non-Goals:**

- Store or join the events. picr-telemetry does that in a separate change.
- Add a `declined` judgment or change the output of an agent. The reason of the verify agent and the notes of the discussion already show it.
- Return the discussion ID from `createDiscussion`. The anchor joins the traces without it.
- Record what people do after the last `review` run of a merge request. Only a scan of the host by the server can see it.
- Decide in `picr` who resolved a discussion. The server decides it from the events (Decision 6).

## Decisions

### Decision 1: The anchor is the join key, not the discussion ID

The anchor exists before the discussion: the `review` trace has it for each finding, and `publish` writes it to the marker. The discussion ID exists only after `publish` creates the discussion, and the port `createDiscussion` returns nothing. With the anchor, the server joins a `picr.finding` event of one run to the `picr.discussion.judgment` and `picr.verify_agent.*` events of a later run on the same merge request. The events of a discussion also hold its ID, so a join by ID is possible when the server needs it.

Alternative: change `createDiscussion` to return the ID, and record it on the span. It was not chosen: it changes the port and the GitLab client for data that the anchor already gives.

### Decision 2: One event for each item, on the span of the step

Each step adds its events to its own span: the verification step to its span, the judgment step to its span, the verify agent step to its span. The final findings go on the root span, because the result belongs to the run. The event names are `picr.finding`, `picr.finding.verdict`, `picr.discussion.judgment`, `picr.verify_agent.finding`, and `picr.verify_agent.declaration`. The attribute names reuse the names that exist: `picr.file`, `picr.line`, `picr.end_line`, `picr.discussion_id`. New names are `picr.anchor`, `picr.summary`, `picr.severity`, `picr.confidence`, `picr.verdict`, `picr.judgment`, `picr.decision`, `picr.relates_to`, and `picr.reason`.

Alternative: write each decision as an `info` log line, which becomes a `picr.log` event. It was not chosen: log events are all on the root span, and their fields are not a stable contract for a server.

### Decision 3: The reason and the summary go through `textAttributes`

A reason and a summary are model text. The event puts it through `textAttributes`, so a long reason is cut at 100,000 characters with the cut mark. The span code of `src/tracing.ts` scrubs the secrets from each string attribute, so the events need no extra redaction.

### Decision 7: The finding events hold the summary

The anchor is computed from the first diff line of the range of a finding. Two or more findings on one range have the same anchor. A real run on one merge request gave five findings on lines 63 to 67 with one anchor. Without more data, the server cannot tell which verdict and which decision of the verify agent belong to which finding. The order of the events does not help: the verification step runs after the deduplication step, and the verify agent groups the findings by file.

So `picr.finding`, `picr.finding.verdict`, and `picr.verify_agent.finding` hold `picr.summary`. The anchor and the summary together join the events of one finding within one run. Across runs, the server uses the anchor and the discussion ID: the model writes a new summary for the same problem in each run.

Alternative: a hash of the anchor and the summary. It was not chosen: a person who reads the trace needs the text, and the hash gives no more than the text.

### Decision 4: `publish` reads the anchor from the body

`tracedGateway.ts` sees only the position and the body. It reads the anchor and the severity from the finding marker at the start of the body with the existing helpers of `discussion.ts`. The body of a reply about a finding (a new finding in an open discussion, or a raised severity) starts with a marker. The body of the resolve reply has no anchor, so its span has only the discussion ID.

Alternative: pass the finding to the gateway. It was not chosen: it changes the port `DiscussionGateway`.

### Decision 5: The final findings event is written by the engine

`AgentReviewEngine.review()` writes the `picr.finding` events on its telemetry root span after `runChecks` returns. A review that fails writes no `picr.finding` event, because it has no result.

### Decision 6: A snapshot of the discussions at the start of the run

At the start of `review()`, the engine calls `context.listDiscussions()` and writes one `picr.discussion.state` event on the root span for each discussion with `fromThisTool` and an anchor. The call is cached for the run, and the discussion judgment step makes the same call at the start of every run, so the snapshot makes no extra request. When the result is an error, the engine writes no event and does nothing else: the later steps handle the error as today.

`ReviewDiscussion` strips the marker from each note, so the engine cannot tell the notes of this tool from the notes of a person. `ReviewDiscussionNote` gets a field `fromThisTool`, which `toReviewDiscussion` sets from the marker. The prompts of the judge and the verify agent copy only `author` and `body`, so they do not change.

The event does not say who resolved a discussion. This tool resolves a discussion only after a `resolve` decision of the verify agent, and the trace of that run has the `picr.verify_agent.declaration` event. A resolved discussion with no such event in an earlier trace was resolved by a person. The server makes this join.

Alternative: detect the resolve reply of this tool from its marker. It was not chosen: the resolve reply has the plain marker, which other notes also use, and the join by the events is exact.

Alternative: record the text of the notes. It was not chosen: the counts are enough to find the discussions to read, and the trace keeps no extra copy of the text of a person.

## Risks / Trade-offs

- [The snapshot needs the list of discussions] → The discussion judgment step lists them at the start of every run, and the list is cached. The snapshot adds no host request.

- [A trace gets more events] → At most one event for each finding or discussion of each step. A merge request has tens of findings at most. The reasons are one sentence.
- [The anchor of a discussion is the anchor of its first finding] → A discussion that merges findings on one range has one anchor. The other findings of that range have their own anchors in `picr.finding`, and `publish` records only the first. The server joins by the first anchor and by the file and the range.
- [An anchor changes when the line text changes] → A changed line gives a new anchor and a new finding. The verify agent records `picr.relates_to` with the discussion ID when it links the new finding to the old discussion, so the server can follow the link.

## Local SPEC.md updates

- `src/core/review/SPEC.md`: the `telemetry.ts` entry names the new event helpers. Pending for `openspec-sync-specs`.
- `src/core/publish/SPEC.md`: the `tracedGateway.ts` entry says the spans hold the anchor and the severity, and `discussion.ts` has `markerAnchor`. Pending for `openspec-sync-specs`.
- `src/core/SPEC.md` (if it lists `types.ts`): no change expected; check it during sync.
