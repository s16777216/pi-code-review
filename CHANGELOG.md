# Changelog

All notable changes to this project will be documented in this file. See [commit-and-tag-version](https://github.com/absolute-version/commit-and-tag-version) for commit guidelines.

## [0.5.1](https://github.com/s16777216/pi-code-review/compare/v0.5.0...v0.5.1) (2026-12-14)

### Bug Fixes

* fetch the head commit by SHA when the merge request has no head ref ([396a1e3](https://github.com/s16777216/pi-code-review/commit/396a1e3e14dbe0d2ab5f3ae523c34feb5f68a62c))

## [0.5.0](https://github.com/s16777216/pi-code-review/compare/v0.4.5...v0.5.0) (2026-12-11)

### ⚠ BREAKING CHANGES

* `review` needs `git` and read access to the repository over HTTP. It
  stops with an error when it cannot copy the head commit. The smaller
  Node.js images, such as `alpine` and `slim`, can lack `git`.
* The agents read the code with `read`, `grep`, `find`, and `ls`. The tool
  `get_file_content` no longer exists.

### Features

* **review:** read the code from a local copy of the head commit ([c234919](https://github.com/s16777216/pi-code-review/commit/c234919299b624ce50cbc72ad982c0bf3801d853))

### Bug Fixes

* **review:** find files with brace patterns and bracket directory names ([db03713](https://github.com/s16777216/pi-code-review/commit/db037132022f75a3b33f0b23aa51584162662200))

## [0.4.5](https://github.com/s16777216/pi-code-review/compare/v0.4.4...v0.4.5) (2026-12-08)

### Features

* hold back findings that the verifier did not confirm ([584e1c3](https://github.com/s16777216/pi-code-review/commit/584e1c3b1b0caf3215f311c051630ca1f9aab875))
* **publish:** record the new discussion ID on the create_discussion span ([947d168](https://github.com/s16777216/pi-code-review/commit/947d1689f65f6321100eab0f6b22c3a7b6ba7fb7))

## [0.4.4](https://github.com/s16777216/pi-code-review/compare/v0.4.3...v0.4.4) (2026-12-07)

### Bug Fixes

* read the earliest resolver of a discussion ([0fdabe7](https://github.com/s16777216/pi-code-review/commit/0fdabe73efa3d99d3629156dd2285f20953a3c80))

## [0.4.3](https://github.com/s16777216/pi-code-review/compare/v0.4.2...v0.4.3) (2026-12-04)

### Features

* do not reopen discussions that a person resolved ([0d56fb8](https://github.com/s16777216/pi-code-review/commit/0d56fb88935c947cdecf00c8431c74c07ee5ddcb))
* trace the outcome of each finding and discussion ([00d560f](https://github.com/s16777216/pi-code-review/commit/00d560f17ea46975142f105980c09d91ba7d10ca))

## [0.4.2](https://github.com/s16777216/pi-code-review/compare/v0.4.0...v0.4.2) (2026-12-03)

### Features

* post a passed status comment when a review has no finding ([30c5401](https://github.com/s16777216/pi-code-review/commit/30c54018423479821823f7918bbb8ac7cf400ecc))

## [0.4.0](https://github.com/s16777216/pi-code-review/compare/v0.3.1...v0.4.0) (2026-12-02)

### Features

* reply in the discussion when the severity of a covered finding is higher ([878ce20](https://github.com/s16777216/pi-code-review/commit/878ce2064e850f9b0ec227e6371e919c2252a413))

## [0.3.1](https://github.com/s16777216/pi-code-review/compare/v0.3.0...v0.3.1) (2026-12-01)

### ⚠ BREAKING CHANGES

* pi-code-review needs Node.js 22.19 or later. The pi packages
  1.7 and the OpenTelemetry exporter need it.

### Bug Fixes

* build the tool schemas with pi-schema and upgrade the pi packages to 1.7 ([1113f24](https://github.com/s16777216/pi-code-review/commit/1113f247d4a12e8126acf61c931b506a3bbcfcd3))

## [0.3.0](https://github.com/s16777216/pi-code-review/compare/v0.2.0...v0.3.0) (2026-12-01)

### Features

* accept a judge fixed declaration by its evidence line ([20fce77](https://github.com/s16777216/pi-code-review/commit/20fce774a500a5cfd3082cd8d5d7d23557875e30))
* add the verify agent that decides the final findings and resolved discussions ([b6891a5](https://github.com/s16777216/pi-code-review/commit/b6891a5fe51d31430eacc6fa4309a230179a5440))
* carry the review focus to deduplication and record corroboration ([d5fbc76](https://github.com/s16777216/pi-code-review/commit/d5fbc76474fa752abb3008c35a3483bfb7f7c7ab))
* derive the confidence of a finding and write it to the findings file ([96512f0](https://github.com/s16777216/pi-code-review/commit/96512f0261ee7a15ebef9134adcfd11207e83010))
* judge open discussions with the discussion judgment step ([8907073](https://github.com/s16777216/pi-code-review/commit/8907073de91caffc7e718ba3c14ba8cf15f49411))
* keep a declined discussion open in the verify agent ([48e6ff0](https://github.com/s16777216/pi-code-review/commit/48e6ff07d49f88fbf3376bd5f28ab0ce49e45c70))
* keep a declined or deferred discussion open by the last statement of a person ([2cadf3b](https://github.com/s16777216/pi-code-review/commit/2cadf3bd162bebe5c2875fb091c120666bdc38eb))
* keep a declined or deferred discussion open in the judge prompt ([9d67d7b](https://github.com/s16777216/pi-code-review/commit/9d67d7b218de72e9444509d9c0aecfdde5600ec2))
* keep a deferred discussion open in the verify agent prompt ([9ccc744](https://github.com/s16777216/pi-code-review/commit/9ccc744874ea09114c59d4af477992919385bd4f))
* make the judge the only source of fixed declarations ([a4d587e](https://github.com/s16777216/pi-code-review/commit/a4d587e0c9d5d0b8f87fc9b272f8f060b8058a90))
* mark a finding that was not verified with the verdict unverified ([3df891d](https://github.com/s16777216/pi-code-review/commit/3df891da93af62c3e706cda5765657d8cbe804aa))
* put a blank line between the severity and the reason in the finding template ([759eaef](https://github.com/s16777216/pi-code-review/commit/759eaefe0e028ffb8643cc02d8bdcce210504076))
* remove the discussions from the review agents ([84214d1](https://github.com/s16777216/pi-code-review/commit/84214d1a6a4d0ed5277b4bb837a55a0667678da9))
* remove the evidence line and the code check of a resolve ([4eb83f2](https://github.com/s16777216/pi-code-review/commit/4eb83f2dabe14bfd541aa386c1ab7b0e85738679))
* report a finding on a range of lines ([b8b2e7d](https://github.com/s16777216/pi-code-review/commit/b8b2e7d097130a70701df417c4dde21868dd2739))
* review a merge request from its web URL with --mr-url ([bd68f8d](https://github.com/s16777216/pi-code-review/commit/bd68f8d0054e63171b1ca659db7518ebe7d3403c))
* run the judge with the review agents ([488f942](https://github.com/s16777216/pi-code-review/commit/488f942365ae6350770d481f4fa8703218425852))
* run the judge with the review agents under one shared limit ([44784aa](https://github.com/s16777216/pi-code-review/commit/44784aa46cb1c74f182d5e71103aca371edc486c))
* select the open discussions for the judge without reading the findings ([4e3afff](https://github.com/s16777216/pi-code-review/commit/4e3afffd89eaa00bc96970d1917db4e377ffc388))
* send a trace of each review and publish run with OTLP ([963930a](https://github.com/s16777216/pi-code-review/commit/963930af042bddb72645ae9ccaebecafbbd6deb3))
* show the confidence of a finding in the comment ([806143c](https://github.com/s16777216/pi-code-review/commit/806143cbf37b35727cf25f8791dbd34e0e4014c1))

### Bug Fixes

* send the trace to the endpoint of the given env ([111d19f](https://github.com/s16777216/pi-code-review/commit/111d19f734a402c144cc18ce91c45e4ea5ca885a))

## 0.2.0 (2026-11-13)

### ⚠ BREAKING CHANGES

* `review` makes about three times more model calls than before (three review agents), plus at most one call for the deduplication step, and one verification call for each file.
* `review` now exits with code 2 when the review engine fails after it loads the merge request. It writes a findings file with a `failed` field, and `publish` posts only a status comment for such a file and exits with code 1.
* remove Code Quality report ([#2](https://github.com/s16777216/pi-code-review/issues/2))

### Features

* add --debug logging via pino, fix maxTokens truncation ([#1](https://github.com/s16777216/pi-code-review/issues/1)) ([03b7066](https://github.com/s16777216/pi-code-review/commit/03b706672d626f4217d7694e2be3f9dffbd67428))
* add a configurable review output language ([53fb3ed](https://github.com/s16777216/pi-code-review/commit/53fb3ed0a6aec0a2032cc872df9d50d01d6dfd8e))
* exit with code 2 for errors ([00719c5](https://github.com/s16777216/pi-code-review/commit/00719c5a00d4f501696ddffac786e285b447e683))
* guide the line of a finding and the evidence of a verdict ([040f898](https://github.com/s16777216/pi-code-review/commit/040f89848e36418f243337bccdf45ad350af0994))
* harden review engine output ([#6](https://github.com/s16777216/pi-code-review/issues/6)) ([3e6a079](https://github.com/s16777216/pi-code-review/commit/3e6a07944095f43967a04c236dd3c2698f19b300))
* let review append review instructions to the system prompt ([#54](https://github.com/s16777216/pi-code-review/issues/54)) ([4f3d7e8](https://github.com/s16777216/pi-code-review/commit/4f3d7e8c1e4c6ba3b2e33599f976764f5684a5d1))
* let the review agent read MR discussions ([9b5a611](https://github.com/s16777216/pi-code-review/commit/9b5a611cace5d8a3abf4392da1a38a7882f307a7))
* limit review input size ([26b7b2f](https://github.com/s16777216/pi-code-review/commit/26b7b2f74a87d31c4b8e59af9c0abe87a9c0a59c))
* log the system prompt under debug ([34bc3d5](https://github.com/s16777216/pi-code-review/commit/34bc3d5a7be196b2dc2b92771b2f36eb70672fc3))
* make review failures visible and retry more ([135841d](https://github.com/s16777216/pi-code-review/commit/135841d445498a5eaf101e50f80b9b0ab91393ea))
* merge findings on publish and match resolved anchors ([e47744a](https://github.com/s16777216/pi-code-review/commit/e47744a05d2689a73da84158d2cdc6d39422eef8))
* publish fills comment text from templates ([0ab89c0](https://github.com/s16777216/pi-code-review/commit/0ab89c00b209a565b422639d3d1253f4be92999c))
* publish into existing MR discussions ([fc130b1](https://github.com/s16777216/pi-code-review/commit/fc130b1964f8e2a3bd4383fdde2b74cd248bd821))
* publish reads its target merge request from the findings file ([361a3e0](https://github.com/s16777216/pi-code-review/commit/361a3e0ece359296454e2d8d2659a1eb9143d214))
* redesign severity into critical/high/medium/low, keep pre_existing ([2e2c194](https://github.com/s16777216/pi-code-review/commit/2e2c1941b1692e0d88f7c9f0ab420a2af7e06295))
* remove Code Quality report ([#2](https://github.com/s16777216/pi-code-review/issues/2)) ([890c854](https://github.com/s16777216/pi-code-review/commit/890c854fc89225a13b3f43cc6c9ddac3403d859c))
* rename CLI binary to picr ([2b2a3ab](https://github.com/s16777216/pi-code-review/commit/2b2a3abb2adfa6154060e200ea72cc5564919ad3))
* report changed files whose diff is not reviewed ([1db4a89](https://github.com/s16777216/pi-code-review/commit/1db4a898352b35220867baffea454fd79bea49d0))
* report review findings via submit_review tool call ([858a780](https://github.com/s16777216/pi-code-review/commit/858a780b7ecdf424c14b1f31eed41e279f54ea8a))
* resolve discussions the agent declares fixed ([5090249](https://github.com/s16777216/pi-code-review/commit/50902498b6f18a9c1531e2b444e04aa5a9b5014f))
* review large merge requests in batches ([e3eb8e0](https://github.com/s16777216/pi-code-review/commit/e3eb8e00f9f594007b01e1866269f32d94f88372))
* review with three agents that each have a review focus ([f1163e2](https://github.com/s16777216/pi-code-review/commit/f1163e291e8913416267d97412ac83f9ca084890))
* ship default publish templates as files ([7271707](https://github.com/s16777216/pi-code-review/commit/7271707448edeb51f7000c2ca5c7b20df45fbf3b))
* split CLI into review/publish commands, simplify GitLab auth ([642cb8e](https://github.com/s16777216/pi-code-review/commit/642cb8e2a4740d4d4325344bb9a7686d1dee8a4d))
* validate the findings file before publish ([f7e61e4](https://github.com/s16777216/pi-code-review/commit/f7e61e461d1725dc40c6917ed21682dda178c492))
* verify the findings of each file with a verifier agent ([72bcc8e](https://github.com/s16777216/pi-code-review/commit/72bcc8e3072eb5cce9228fe09a75fa8b7faf1b9b))

### Bug Fixes

* add shebang to CLI entrypoint, normalize repository URL ([4cb1e28](https://github.com/s16777216/pi-code-review/commit/4cb1e28618709c670bc904d3e34c3d6d5744c5e6))
* drop leading ./ from bin path ([602be45](https://github.com/s16777216/pi-code-review/commit/602be4594a1c8dcec983e84b114b1ab58b86b6e1))
* estimate the real first request in the input-size guard ([e0b2893](https://github.com/s16777216/pi-code-review/commit/e0b2893f4ebe5b002177f6ff12a7408c453f0698))
* ignore the line break at the end of a diff's text ([12d99cd](https://github.com/s16777216/pi-code-review/commit/12d99cd771ff0fb6b1083ca8ca80ad8fef35a2f1))
* keep golden review-output fixture as LF ([e980298](https://github.com/s16777216/pi-code-review/commit/e980298243984a1319804b903f5846de6cbbc25c))
* resolve symlinks before comparing the CLI entrypoint URL ([ad2dc8c](https://github.com/s16777216/pi-code-review/commit/ad2dc8c88a93e8533b5ebbac98b84b4c2a9a9980))
* send old_line when a discussion position is a context line ([6d6592a](https://github.com/s16777216/pi-code-review/commit/6d6592aab4aacd791131f671f214c8e59a600bc4))
