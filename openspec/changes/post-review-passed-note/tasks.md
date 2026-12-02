## 1. Status text and decision

- [ ] 1.1 Add `findingCount` to `formatStatusBody` in `src/core/publish/status.ts`. Write the clean-run paragraph when there is no failure, warning, file too large, or finding. Verify with a test that the body has no closing sentence.
- [ ] 1.2 Add `isCleanRun` in `src/core/publish/status.ts`. Verify with tests: true for no problem and no finding, false for a finding, a failure, a warning, or a file too large.

## 2. Publisher

- [ ] 2.1 Pass the number of findings to `publishStatusNote` in `src/core/publish/publisher.ts`. Create the comment when `isCleanRun` is true and the merge request has no comment. Verify with a publisher test for each new scenario.
- [ ] 2.2 Keep the update path: no call for an equal body, and one update for a different body. Verify with tests for a second clean run, a clean run after a failure, and a finding after a clean run.
- [ ] 2.3 Check that a run with findings and no problem still creates no comment. Verify with the existing tests, and add a test for generated files and a finding.

## 3. Docs

- [ ] 3.1 Update the paragraph about the review status comment in `docs/how-it-works.md`: a clean run with no finding creates it. Verify that `prettier --check` passes on the file.

## 4. Check

- [ ] 4.1 Run `npm run build`, `npm test`, and `npm run lint`. Verify that all pass, and update a golden file only when its text changes by this change.
- [ ] 4.2 Run `publish` three times against a test merge request: first with no finding, then again with no finding, then with one finding. Verify one comment that changes from the clean text to the closing sentence, and no second comment.
