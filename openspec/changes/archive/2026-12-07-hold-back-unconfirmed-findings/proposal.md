## Why

`publish` posts every finding in the findings file, also when the verifier did not confirm it. A finding with the verdict `uncertain` has weak evidence. A real run on frontend MR !225 posted such a finding. The verifier said that the file it refers to is not in the diff. The comment sends a developer to a problem that may not exist.

The same finding can also make the job fail, with a comment that the developer can read. A held back finding must not fail the job, because the merge request shows no comment for it.

## What Changes

- `publish` holds back a finding whose `verdict` is `uncertain` or `unverified`. It creates no discussion and no reply for the finding, and it does not reopen a discussion for it.
- A held back finding does not count for the pass or fail result of `publish`.
- A finding with the verdict `confirmed`, or with no `verdict` (an older findings file), is published as before.
- The findings file keeps the held back finding and its `verdict`. `review` does not change.
- `publish` writes one `info` log line with the number of held back findings.
- The scenario "Confidence does not change the result of publish" uses a finding with the verdict `confirmed`. A finding with confidence `low` always has the verdict `uncertain` or `unverified`, and `publish` now holds it back.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `review-output`: the requirement "Publish findings as inline merge request comments" holds back the findings that the verifier did not confirm, and does not count them for pass or fail.
- `review-confidence`: the requirement "Keep severity independent of confidence" names the capability that holds back a finding by its verdict. One scenario changes its example.

## Impact

- `src/core/publish/publisher.ts`: a function that splits the findings into the findings to publish and the held back findings.
- `src/cli/index.ts`: `runPublish` publishes and judges only the findings that are not held back.
- Tests of the publisher and of `runPublish`.
- No change to the review engine, the verifier, the findings file, or the trace format.
