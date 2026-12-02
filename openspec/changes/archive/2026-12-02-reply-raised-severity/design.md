## Context

See proposal.md for the problem. `Publisher.publish` decides a target for each finding with `decideTarget`. The target `skip` means that an open discussion from this tool covers the finding: the anchor matches, or `relatesTo` names the discussion. The publisher counts the skipped findings in one log line and posts nothing for them.

The marker of a discussion that this tool creates is `<!-- pi-code-review anchor=<anchor> -->`. `discussionAnchor` reads the anchor with a regular expression that requires ` -->` right after the anchor. The body text after the marker comes from `FINDING.md`, which a person can replace. So the body text is not a reliable source for the severity.

## Goals / Non-Goals

**Goals:**

- Record the severity in the marker, and read it back without the body text.
- Reply at most one time for each raised severity, also over many runs.

**Non-Goals:**

- Edit or delete an earlier comment.
- Reply when the severity goes down. The gate does not fail on a lower severity, so the merge request needs no explanation.
- Read the severity of a discussion from a version before this change.
- Change the pass or fail decision.

## Decisions

### Decision 1: The severity goes in the marker, after the anchor

The marker becomes `<!-- pi-code-review anchor=<anchor> severity=<severity> -->`. This applies to a new discussion, to a reply that reopens a resolved discussion, and to a raised-severity reply. A comment with more than one finding records the highest severity of the group.

`discussion.ts` reads the marker with one pattern for the anchor and an optional `severity=` field: `^<!-- pi-code-review anchor=([0-9a-f]{16})(?: severity=(\w+))? -->`. A value that is not a known severity counts as no severity.

Alternative: a second hidden line for the severity, so the first line stays the same. An older version would then still match the anchor. It was not chosen: the person chose the marker, `marker.ts` already says that a later version can add data inside the marker, and two hidden lines make the comment format harder to read.

### Decision 2: The recorded severity is the last one from this tool

`ExistingDiscussions` gets a map from the ID of each open discussion from this tool to its recorded severity. To find it, the publisher reads the notes of the discussion from the newest to the oldest. It takes the severity of the first note that has this tool's marker and a valid `severity=` field. A discussion without such a note has no recorded severity, and it is not in the map.

The raised-severity reply records the new severity. So the next run finds the new severity as the recorded one, and it does not reply again for the same severity.

### Decision 3: The skip path collects the covered findings

`decideTarget` returns `{ kind: 'skip', discussionId }` with the ID of the open discussion that covers the finding. Both skip cases know the discussion: `relatesTo` gives the ID, and the anchor match looks the ID up in a new map from anchor to open discussion ID. The publisher groups the skipped findings by discussion ID. For each group, it takes the finding with the highest severity. When that severity ranks higher than the recorded severity, it posts one reply.

A `relatesTo` can name a discussion from a person. That discussion has no recorded severity, so it gets no reply (Decision 2).

The severity order comes from `passFail.ts`. `SEVERITY_RANK` becomes an export, so the gate and the publisher use one order.

### Decision 4: `RAISED.md` is a third comment template

`template.ts` gets a third kind: `raised: { file: 'RAISED.md', names: ['previous', 'severity', 'confidence', 'summary', 'file', 'line'], main: 'severity' }`. The checks, the `--template-dir` lookup, and the warn line for an unknown `${name}` work as they do for the other two files. `${confidence}` is `unknown` for a finding without a confidence, as in `FINDING.md`.

The default `src/template/RAISED.md` is:

```
**Severity raised**: ${previous} → ${severity}
  
**Reason**: ${summary}
```

The main field is `${severity}`, because the reply exists to show the new severity. `scripts/copy-templates.mjs` copies the file to `dist/template`.

### Decision 5: A failed reply is a warn line

The raised-severity reply only explains the decision. When the reply fails, the publisher writes one `warn` line with the discussion ID and the error, and continues. It does not call `onDiscussionError`, because that callback is for a finding that did not reach the merge request, and this finding already has a discussion.

## Risks / Trade-offs

- [A version before this change does not match the new marker, and creates a duplicate discussion] → This happens only when an older version reviews a merge request after a newer one. The README and the changelog say that the comment format changed.
- [Discussions from an older version never get a raised-severity reply] → The first run of the new version records no severity for them. The gate still counts the finding. A person sees the severity in the job log.
- [A person edits the marker] → An unknown severity counts as no severity, so the publisher does not reply.

## Migration Plan

No migration step. New comments get the new marker. Old comments keep the old marker, and the anchor match still accepts it.

## Local SPEC.md updates

`openspec-sync-specs` refreshed these folder guides from the implemented code (synced, approved by the user):

- `src/core/publish/SPEC.md` (`review-output`): `publisher.ts` replies when the severity of a covered finding is higher. `marker.ts` and `discussion.ts` hold the severity in the marker.
- `src/template/SPEC.md` (`review-output`): the new `RAISED.md`.
