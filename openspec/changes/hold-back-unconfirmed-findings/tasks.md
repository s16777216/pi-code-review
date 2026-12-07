## 1. Hold back the findings

- [x] 1.1 Add `splitHeldBack(findings)` to `publisher.ts`. It holds back the verdicts `uncertain` and `unverified`. A finding with no `verdict` is not held back. Add tests for each verdict and for no verdict.
- [x] 1.2 In `runPublish`, publish and judge only the findings that are not held back. Write one `info` log line with the number of held back findings when it is more than 0.
- [x] 1.3 Add `runPublish` tests: an `uncertain` finding creates nothing and a `high` threshold passes; an `uncertain` finding for a resolved discussion that this tool resolved adds no reply and no reopen; a `confirmed` finding is still published; a finding with no verdict is still published.

## 2. Check

- [x] 2.1 Run `npm run build`, `npm test`, and `npm run lint`. Run Prettier on the changed files.
- [ ] 2.2 Run `openspec-sync-specs` for `review-output` and `review-confidence`.
