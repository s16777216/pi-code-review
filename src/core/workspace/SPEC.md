# src/core/workspace

Implements capabilities `source-checkout` (central spec: `openspec/specs/source-checkout/spec.md`) and `code-tools` (`openspec/specs/code-tools/spec.md`).

## Responsibility

Lets the agents read and search the code on a copy of the head commit of the change. Nothing here names a host.

## Entry points

- `codeTools.ts`: `createCodeTools`, the tools `read`, `grep`, `find`, and `ls` of one agent run. They own the output format, the output limits, and the call limit.
- `gitWorkspace.ts`: `GitWorkspace`, which makes the copy with `git`, owns the sandbox, and deletes the copy. `WorkspaceOpenError`.
- `memoryWorkspace.ts`: a workspace that holds its files in memory, for tests.

## Interfaces and dependencies

- Implements the `CodeWorkspace` port in `src/core/types.ts`. The host gives the address, the ref, the commit, and the token.
