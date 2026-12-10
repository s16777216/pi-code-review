import { bool, int, obj, opt, str } from '@earendil-works/pi-schema';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { CodeWorkspace } from '../types.ts';

/** At most this many lines of one file go back to the agent in one call. */
export const MAX_READ_LINES = 2_000;
/** At most this many characters of one file go back to the agent in one call,
 * about 25,000 tokens. */
export const MAX_READ_CHARS = 100_000;
/** A larger file is not read: the agent can search it with `grep`. */
export const MAX_READ_FILE_CHARS = 2_000_000;
/** The four tools share this many calls in one agent run. The agent loop has
 * no turn limit of its own, so the tools set one. */
export const MAX_TOOL_CALLS = 60;
export const MAX_GREP_MATCHES = 100;
export const MAX_GREP_LINE_CHARS = 500;
export const MAX_FIND_PATHS = 1_000;
export const MAX_LS_ENTRIES = 500;
/** The narrowest gutter of a numbered file, the same as the numbered diff. */
const MIN_LINE_NUMBER_WIDTH = 4;
const BINARY_CHECK_CHARS = 8_000;

/** Puts the file line number and `|` in front of each line, in the form of the
 * numbered diff, so the agent can name lines outside the hunks. `firstLine` is
 * the number of the first line of `lines`. */
export function numberLines(lines: readonly string[], firstLine: number, widthFrom = firstLine + lines.length): string {
  const width = Math.max(MIN_LINE_NUMBER_WIDTH, String(widthFrom).length);
  return lines
    .map((text, index) => `${String(firstLine + index).padStart(width)} | ${text.replace(/\r$/, '')}`)
    .join('\n');
}

/** The lines of a text. A final line break does not make an empty last line. */
function splitLines(content: string): string[] {
  const lines = content.split('\n');
  if (content.endsWith('\n')) lines.pop();
  return lines;
}

function failure(text: string) {
  return { content: [{ type: 'text' as const, text }], details: null, isError: true as const };
}

function success(text: string) {
  return { content: [{ type: 'text' as const, text }], details: null };
}

const ReadParams = obj(
  {
    path: str({ description: 'Path of a file, relative to the root of the repository.' }),
    offset: opt(
      int({ description: 'The line to start at (1 is the first line). Use it to read a long file in parts.' }),
    ),
    limit: opt(int({ description: 'The most lines to read.' })),
  },
  { open: true },
);

const GrepParams = obj(
  {
    pattern: str({ description: 'The text or the regular expression to search for.' }),
    path: opt(str({ description: 'A file or a directory to search in. All tracked files when you leave it out.' })),
    ignoreCase: opt(bool({ description: 'Ignore the case of letters.' })),
    literal: opt(bool({ description: 'Search for the pattern as plain text, not as a regular expression.' })),
    context: opt(int({ description: 'The number of lines to show before and after each match.' })),
  },
  { open: true },
);

const FindParams = obj(
  {
    pattern: str({ description: 'A glob pattern for the file paths, for example "**/*.test.ts".' }),
    path: opt(str({ description: 'A directory to search in. The whole repository when you leave it out.' })),
  },
  { open: true },
);

const LsParams = obj(
  {
    path: opt(
      str({ description: 'A directory, relative to the root of the repository. The root when you leave it out.' }),
    ),
  },
  { open: true },
);

/** The four read-only code tools of an agent run: `read`, `grep`, `find`, and
 * `ls`. They share one call counter (a fresh set for each agent run,
 * `clone-source-for-review` design, Decision 9). The workspace owns the
 * sandbox; the tools own the format and the limits. */
// Each tool has its own parameter schema, as in the `tools` list of `pi-agent-core`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createCodeTools(workspace: CodeWorkspace): AgentTool<any>[] {
  let calls = 0;

  /** Counts the call. Gives the error result for the call after the limit. */
  const overLimit = (tool: string) => {
    calls += 1;
    return calls > MAX_TOOL_CALLS
      ? failure(
          `The code tools can be called at most ${MAX_TOOL_CALLS} times in one review step (this was ${tool}). Finish the review with the information you already have.`,
        )
      : undefined;
  };

  const read: AgentTool<typeof ReadParams> = {
    name: 'read',
    label: 'Read a file',
    description:
      'Reads a file of the repository at the head commit of the change, with the line number in front of each line. Use offset and limit to read a long file in parts. Use it when the diff hunks alone are not enough context.',
    parameters: ReadParams,
    async execute(_toolCallId, params) {
      const limited = overLimit('read');
      if (limited !== undefined) return limited;

      const content = await workspace.read(params.path);
      if (typeof content !== 'string') return failure(content.error);
      if (content.length > MAX_READ_FILE_CHARS) {
        return failure(`"${params.path}" is too large to read. Use grep to search it.`);
      }
      if (content.slice(0, BINARY_CHECK_CHARS).includes('\0')) {
        return failure(`"${params.path}" is a binary file.`);
      }

      const lines = splitLines(content);
      const first = Math.max(1, params.offset ?? 1);
      if (first > Math.max(lines.length, 1)) {
        return failure(`The file has ${lines.length} line(s). The offset ${first} is after the last line.`);
      }
      const wanted = lines.slice(
        first - 1,
        params.limit === undefined ? undefined : first - 1 + Math.max(0, params.limit),
      );
      const shown: string[] = [];
      let characters = 0;
      for (const line of wanted) {
        if (shown.length >= MAX_READ_LINES || characters + line.length + 10 > MAX_READ_CHARS) break;
        shown.push(line);
        characters += line.length + 10;
      }
      const last = first + shown.length - 1;
      const text = numberLines(shown, first, lines.length);
      const requestedEnd =
        params.limit === undefined ? lines.length : Math.min(lines.length, first - 1 + Math.max(0, params.limit));
      if (shown.length < wanted.length) {
        return success(
          `${text}\n[cut: showing lines ${first}-${last} of ${lines.length}. Use offset=${last + 1} to continue.]`,
        );
      }
      if (params.limit !== undefined && requestedEnd < lines.length) {
        return success(
          `${text}\n[showing lines ${first}-${last} of ${lines.length}. Use offset=${last + 1} to continue.]`,
        );
      }
      return success(text);
    },
  };

  const grep: AgentTool<typeof GrepParams> = {
    name: 'grep',
    label: 'Search the code',
    description:
      'Searches the tracked files of the repository for a pattern, and returns the path, the line number, and the text of each match. Use it to find the callers of a function or the uses of a name.',
    parameters: GrepParams,
    async execute(_toolCallId, params) {
      const limited = overLimit('grep');
      if (limited !== undefined) return limited;

      const result = await workspace.grep({
        pattern: params.pattern,
        ...(params.path === undefined ? {} : { path: params.path }),
        ...(params.ignoreCase === undefined ? {} : { ignoreCase: params.ignoreCase }),
        ...(params.literal === undefined ? {} : { literal: params.literal }),
        ...(params.context === undefined ? {} : { context: Math.max(0, Math.min(params.context, 10)) }),
        limit: MAX_GREP_MATCHES,
      });
      if ('error' in result) return failure(result.error);
      if (result.lines.length === 0) return success('No matches.');

      const rows = result.lines.map((line) => {
        const text =
          line.text.length > MAX_GREP_LINE_CHARS ? `${line.text.slice(0, MAX_GREP_LINE_CHARS)}...` : line.text;
        const mark = line.match ? ':' : '-';
        return `${line.path}${mark}${line.line}${mark} ${text.replace(/\r$/, '')}`;
      });
      const matches = result.lines.filter((line) => line.match).length;
      return success(
        result.truncated
          ? `${rows.join('\n')}\n[cut: showing the first ${matches} matches. Narrow the pattern or the path.]`
          : rows.join('\n'),
      );
    },
  };

  const find: AgentTool<typeof FindParams> = {
    name: 'find',
    label: 'Find files',
    description:
      'Lists the tracked files of the repository whose path matches a glob pattern, for example "**/*.test.ts" or "src/**/*.{ts,vue}".',
    parameters: FindParams,
    async execute(_toolCallId, params) {
      const limited = overLimit('find');
      if (limited !== undefined) return limited;

      const result = await workspace.find({
        pattern: params.pattern,
        ...(params.path === undefined ? {} : { directory: params.path }),
        limit: MAX_FIND_PATHS,
      });
      if ('error' in result) return failure(result.error);
      if (result.paths.length === 0) return success('No files match.');
      return success(
        result.truncated
          ? `${result.paths.join('\n')}\n[cut: showing the first ${result.paths.length} paths. Narrow the pattern or the path.]`
          : result.paths.join('\n'),
      );
    },
  };

  const ls: AgentTool<typeof LsParams> = {
    name: 'ls',
    label: 'List a directory',
    description: 'Lists the entries of one directory of the repository. A directory name ends with "/".',
    parameters: LsParams,
    async execute(_toolCallId, params) {
      const limited = overLimit('ls');
      if (limited !== undefined) return limited;

      const result = await workspace.ls(params.path, MAX_LS_ENTRIES);
      if ('error' in result) return failure(result.error);
      if (result.entries.length === 0) return success('The directory is empty.');
      return success(
        result.truncated
          ? `${result.entries.join('\n')}\n[cut: showing the first ${result.entries.length} entries.]`
          : result.entries.join('\n'),
      );
    },
  };

  return [read, grep, find, ls];
}
