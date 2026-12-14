## 1. Fetch

- [x] 1.1 Fetch the head commit by `expectedSha` when `git` reports `couldn't find remote ref` for the head ref.
- [x] 1.2 Write one `info` log line before the second fetch.
- [x] 1.3 When the second fetch fails, return an error that names the head ref and the SHA.

## 2. Tests

- [x] 2.1 Test that a missing ref with an existing commit gives a copy of that commit.
- [x] 2.2 Change the test "open stops when the ref does not exist" to use a missing commit too, and check the ref and the SHA in the error.
- [x] 2.3 Test that an access error does not start the second fetch.

## 3. Check

- [x] 3.1 Run `npm run build` and `npm test`.
- [x] 3.2 Run `review` on `2spc/backend` !66 with an unreachable model address, and confirm that the copy succeeds.
