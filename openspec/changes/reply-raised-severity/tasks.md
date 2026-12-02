## 1. Severity in the marker

- [x] 1.1 Read the anchor and an optional `severity=` field from the marker in `src/core/publish/discussion.ts`. Verify with tests: an old marker gives the anchor and no severity, and an unknown severity counts as none.
- [x] 1.2 Write `severity=<highest of the group>` in the marker of a new discussion and of a reply that reopens a discussion. Verify with publisher tests for one finding and for a merged comment.
- [x] 1.3 Export `SEVERITY_RANK` from `src/core/passFail.ts`. Verify that the pass or fail tests pass unchanged.

## 2. The RAISED.md template

- [x] 2.1 Add `src/template/RAISED.md` and add it to `scripts/copy-templates.mjs`. Verify that `npm run build` copies it to `dist/template`.
- [x] 2.2 Add the `raised` template kind to `src/core/publish/template.ts`, with `${severity}` as the main field. Verify with template tests: the default text, a missing main field, and an escaped main field.

## 3. The raised-severity reply

- [x] 3.1 Find the recorded severity of each open discussion from this tool, from the newest note with a valid severity. Verify with a test where a later reply records a higher severity.
- [x] 3.2 Return the covering discussion ID from `decideTarget` for both skip cases. Verify that the existing skip tests pass.
- [x] 3.3 Reply one time for each covering discussion when the highest covered severity is higher than the recorded one. Verify with publisher tests for each scenario of the new requirement.
- [x] 3.4 Write one `warn` line when the reply fails, and continue. Verify with a test where the gateway rejects the reply.

## 4. Docs

- [x] 4.1 Add `RAISED.md` and the severity in the marker to `docs/customization.md` and `docs/how-it-works.md`. Verify that `prettier --check` passes on both files.

## 5. Check

- [x] 5.1 Run `npm run build`, `npm test`, and `npm run lint`. Verify that all pass, and update the golden file only for the marker change.
- [x] 5.2 Run `publish` twice against a test merge request: first with a `medium` finding, then with the same finding at `high`. Verify one raised-severity reply, and no reply on a third run.
