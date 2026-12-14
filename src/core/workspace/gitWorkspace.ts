import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { silentLogger, type Logger } from '../../logger.ts';
import { errorMessage } from '../errorMessage.ts';
import type { CodeWorkspace, GrepLine, GrepOptions, WorkspaceError } from '../types.ts';

/** The largest file `read` returns. A larger file is for `grep`. */
const MAX_FILE_BYTES = 2_000_000;
const FETCH_TIMEOUT_MS = 120_000;
const SEARCH_TIMEOUT_MS = 20_000;
const SEARCH_MAX_BUFFER = 16 * 1024 * 1024;
const REMOVE_TRIES = 4;
const REMOVE_WAIT_MS = 200;

/** A file name that holds a secret. A tool treats such a file as a file that
 * does not exist (`code-tools` spec, "Keep the tools inside the copy"). */
const SECRET_NAMES: readonly RegExp[] = [
  /^\.env$/i,
  /^\.env\..+$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
];

/** The same list as exclude pathspecs for `git grep`. */
const SECRET_PATHSPECS: readonly string[] = [
  '.env',
  '.env.*',
  '.npmrc',
  '.netrc',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
  'id_rsa*',
  'id_ed25519*',
].map((name) => `:(exclude,glob)**/${name}`);

export function isSecretName(name: string): boolean {
  return SECRET_NAMES.some((pattern) => pattern.test(name));
}

/** True for a path that holds a `.git` part or a file with a secret name. */
function isHidden(path: string): boolean {
  return path.split(/[\\/]+/).some((part) => part.toLowerCase() === '.git' || isSecretName(part));
}

/** `review` stops with this error when it cannot make the copy. The text names
 * the cause (`source-checkout` spec). */
export class WorkspaceOpenError extends Error {
  override name = 'WorkspaceOpenError';
}

export interface GitWorkspaceOptions {
  /** The address of the repository, with no user name and no token. A function
   * gives it when the host needs a request to know it. */
  cloneUrl: string | (() => Promise<string>);
  /** The ref to fetch, for example `refs/merge-requests/5/head`. */
  ref: string;
  /** The commit that the ref MUST point to. */
  expectedSha: string;
  /** The access token. It goes to `git` through the environment. */
  token: string;
  logger?: Logger;
  /** Where the temporary directory goes. The system temporary directory when absent. */
  tempRoot?: string;
  /** Ends the process after a signal. Defaults to `process.exit`; a test gives its own. */
  exit?: (code: number) => void;
}

interface GitResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

/** The code of a change at its head commit, in a temporary directory made by
 * `git` (`clone-source-for-review` design, Decisions 1 to 7). */
/** The largest number of patterns that the braces of one pattern can give. */
const MAX_BRACE_PATTERNS = 100;

/** The patterns that `{a,b}` groups stand for, or `undefined` when there are
 * more than the limit. A group with no comma stays as it is. */
export function expandBraces(pattern: string): string[] | undefined {
  const group = /\{([^{}]*,[^{}]*)\}/.exec(pattern);
  if (group === null) return [pattern];
  const head = pattern.slice(0, group.index);
  const tail = pattern.slice(group.index + group[0].length);
  const patterns: string[] = [];
  for (const choice of (group[1] as string).split(',')) {
    const expanded = expandBraces(`${head}${choice}${tail}`);
    if (expanded === undefined || patterns.length + expanded.length > MAX_BRACE_PATTERNS) return undefined;
    patterns.push(...expanded);
  }
  return patterns;
}

export class GitWorkspace implements CodeWorkspace {
  private readonly options: GitWorkspaceOptions;
  private readonly logger: Logger;
  private directory: string | undefined;
  private root: string | undefined;
  private opening: Promise<void> | undefined;
  private removeSignalHandlers: (() => void) | undefined;

  constructor(options: GitWorkspaceOptions) {
    this.options = options;
    this.logger = options.logger ?? silentLogger();
  }

  get headSha(): string {
    return this.options.expectedSha;
  }

  /** The directory of the copy while it is open, for tests. */
  get path(): string | undefined {
    return this.root;
  }

  open(): Promise<void> {
    this.opening ??= this.makeCopy().catch(async (error: unknown) => {
      await this.close();
      this.opening = undefined;
      throw error;
    });
    return this.opening;
  }

  async close(): Promise<void> {
    this.removeSignalHandlers?.();
    this.removeSignalHandlers = undefined;
    const directory = this.directory;
    this.directory = undefined;
    this.root = undefined;
    this.opening = undefined;
    if (directory === undefined) return;
    for (let attempt = 1; ; attempt += 1) {
      try {
        await rm(directory, { recursive: true, force: true, maxRetries: 0 });
        return;
      } catch (error) {
        if (attempt >= REMOVE_TRIES) {
          this.logger.warn(
            { path: directory, cause: errorMessage(error) },
            'could not delete the temporary copy of the code',
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, REMOVE_WAIT_MS * attempt));
      }
    }
  }

  private environment(): NodeJS.ProcessEnv {
    const basic = Buffer.from(`oauth2:${this.options.token}`).toString('base64');
    const settings: [string, string][] = [
      ['http.extraHeader', `Authorization: Basic ${basic}`],
      ['credential.helper', ''],
      ['core.autocrlf', 'false'],
      ['core.longpaths', 'true'],
    ];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_LFS_SKIP_SMUDGE: '1',
      GIT_CONFIG_COUNT: String(settings.length),
    };
    settings.forEach(([key, value], index) => {
      env[`GIT_CONFIG_KEY_${index}`] = key;
      env[`GIT_CONFIG_VALUE_${index}`] = value;
    });
    return env;
  }

  /** Replaces the token and its Base64 form in a text. */
  private redact(text: string): string {
    const { token } = this.options;
    if (token === '') return text;
    const basic = Buffer.from(`oauth2:${token}`).toString('base64');
    return text.split(basic).join('[REDACTED]').split(token).join('[REDACTED]');
  }

  private git(args: string[], cwd: string, timeout: number, maxBuffer = 1024 * 1024): Promise<GitResult> {
    return new Promise((resolve, reject) => {
      execFile(
        'git',
        args,
        { cwd, env: this.environment(), timeout, maxBuffer, encoding: 'utf8', windowsHide: true },
        (error, stdout, stderr) => {
          if (error === null) {
            resolve({ stdout, stderr, code: 0 });
            return;
          }
          const code = (error as NodeJS.ErrnoException & { code?: unknown }).code;
          if (code === 'ENOENT') {
            reject(
              new WorkspaceOpenError(
                'git is required, but the git command was not found. Install git, or use an image that has it.',
              ),
            );
            return;
          }
          if (typeof code === 'number') {
            resolve({ stdout, stderr, code });
            return;
          }
          reject(new Error(this.redact(`${error.message}`)));
        },
      );
    });
  }

  private async makeCopy(): Promise<void> {
    const { expectedSha } = this.options;
    await this.git(['--version'], process.cwd(), 10_000);
    const cloneUrl = typeof this.options.cloneUrl === 'string' ? this.options.cloneUrl : await this.options.cloneUrl();

    const directory = await mkdtemp(join(this.options.tempRoot ?? tmpdir(), 'picr-code-'));
    this.directory = directory;
    this.installSignalHandlers();
    const work = join(directory, 'repo');

    const init = await this.git(['init', '-q', work], directory, 30_000);
    if (init.code !== 0) throw new WorkspaceOpenError(this.redact(`git init failed: ${init.stderr.trim()}`));

    await this.fetchHead(cloneUrl, work);

    const checkout = await this.git(['checkout', '-q', '--detach', 'FETCH_HEAD'], work, FETCH_TIMEOUT_MS);
    if (checkout.code !== 0)
      throw new WorkspaceOpenError(this.redact(`git checkout failed: ${checkout.stderr.trim()}`));

    const head = (await this.git(['rev-parse', 'HEAD'], work, 10_000)).stdout.trim();
    if (head !== expectedSha) {
      throw new WorkspaceOpenError(
        `The copy has the commit ${head}, but the head of the merge request is ${expectedSha}. The branch moved while the review ran.`,
      );
    }
    this.root = await realpath(work);
  }

  /** Fetches the ref. A server can remove the head ref of a merged change, so
   * when the ref is not found, this fetches the commit by its SHA
   * (`fetch-head-commit-without-mr-ref` design, Decisions 1 and 2). */
  private async fetchHead(cloneUrl: string, work: string): Promise<void> {
    const { ref, expectedSha } = this.options;
    const fetch = (source: string) =>
      this.git(['fetch', '-q', '--depth', '1', '--no-tags', cloneUrl, source], work, FETCH_TIMEOUT_MS);
    const byRef = await fetch(ref);
    if (byRef.code === 0) return;
    if (!/couldn't find remote ref/i.test(byRef.stderr)) throw this.fetchError(byRef.stderr);

    this.logger.info({ ref, sha: expectedSha }, 'The repository has no head ref. Fetching the head commit by its SHA.');
    const bySha = await fetch(expectedSha);
    if (bySha.code !== 0) {
      throw new WorkspaceOpenError(
        `The repository has no ref ${ref}, and the commit ${expectedSha} cannot be fetched. The merge request does not exist, or the server removed its head. ${this.redact(bySha.stderr.trim())}`,
      );
    }
  }

  private fetchError(stderr: string): WorkspaceOpenError {
    const text = this.redact(stderr.trim());
    if (/not our ref|invalid refspec/i.test(text)) {
      return new WorkspaceOpenError(
        `The repository has no ref ${this.options.ref}. The merge request does not exist or has no head ref. ${text}`,
      );
    }
    if (/authentication failed|could not read (username|password)|401|403|access denied|unable to access/i.test(text)) {
      return new WorkspaceOpenError(`The token cannot read the repository. ${text}`);
    }
    return new WorkspaceOpenError(`git fetch failed. ${text}`);
  }

  /** A signal deletes the copy before the process ends. */
  private installSignalHandlers(): void {
    const handler = (signal: NodeJS.Signals) => {
      void this.close().finally(() => (this.options.exit ?? process.exit)(signal === 'SIGINT' ? 130 : 143));
    };
    process.once('SIGINT', handler);
    process.once('SIGTERM', handler);
    this.removeSignalHandlers = () => {
      process.removeListener('SIGINT', handler);
      process.removeListener('SIGTERM', handler);
    };
  }

  /** The real path of a path inside the copy, or the text of the error that
   * the agent gets. A hidden file and a missing file give the same text. */
  private async resolve(path: string | undefined): Promise<{ absolute: string; relative: string } | WorkspaceError> {
    const root = this.root;
    if (root === undefined) return { error: 'The code is not ready.' };
    const requested = path === undefined || path === '' ? '.' : path;
    const missing = { error: `"${requested}" does not exist.` };
    if (requested.includes('\0')) return missing;
    if (isAbsolute(requested) || /^[\\/]/.test(requested) || requested.split(/[\\/]+/).includes('..')) {
      return { error: `"${requested}" is outside the repository.` };
    }
    if (isHidden(requested)) return missing;
    let real: string;
    try {
      real = await realpath(join(root, requested));
    } catch {
      return missing;
    }
    const inside = relative(root, real);
    if (inside.startsWith('..') || isAbsolute(inside)) return { error: `"${requested}" is outside the repository.` };
    if (isHidden(inside)) return missing;
    return { absolute: real, relative: inside.split(sep).join('/') };
  }

  async read(path: string): Promise<string | WorkspaceError> {
    const target = await this.resolve(path);
    if ('error' in target) return target;
    const info = await stat(target.absolute).catch(() => undefined);
    if (info === undefined) return { error: `"${path}" does not exist.` };
    if (info.isDirectory()) return { error: `"${path}" is a directory. Use ls to list it.` };
    if (info.size > MAX_FILE_BYTES) return { error: `"${path}" is too large to read. Use grep to search it.` };
    try {
      return await readFile(target.absolute, 'utf8');
    } catch (error) {
      return { error: `Cannot read "${path}": ${errorMessage(error)}` };
    }
  }

  async grep(options: GrepOptions): Promise<{ lines: GrepLine[]; truncated: boolean } | WorkspaceError> {
    const root = this.root;
    if (root === undefined) return { error: 'The code is not ready.' };
    let scope: string[] = ['.'];
    if (options.path !== undefined && options.path !== '' && options.path !== '.') {
      const target = await this.resolve(options.path);
      if ('error' in target) return target;
      scope = [`:(literal)${target.relative}`];
    }
    const args = ['grep', '-n', '-I', '--null', '--no-color', options.literal === true ? '-F' : '-E'];
    if (options.ignoreCase === true) args.push('-i');
    args.push('-e', options.pattern, '--', ...scope, ...SECRET_PATHSPECS);

    let result: GitResult;
    try {
      result = await this.git(args, root, SEARCH_TIMEOUT_MS, SEARCH_MAX_BUFFER);
    } catch (error) {
      return { error: `The search failed: ${errorMessage(error)}. Narrow the pattern or the path.` };
    }
    if (result.code === 1 && result.stdout === '') return { lines: [], truncated: false };
    if (result.code !== 0 && result.code !== 1) {
      return { error: this.redact(result.stderr.trim()) || 'The search failed.' };
    }

    // With --null, `git grep` uses a NUL byte after the path and after the line
    // number, for a match and for a context line alike. So the search runs with
    // no context, and the context lines come from the file afterwards.
    const found: GrepLine[] = [];
    let truncated = false;
    for (const row of result.stdout.split('\n')) {
      if (row === '') continue;
      const [path, number, ...rest] = row.split('\0');
      if (path === undefined || number === undefined || rest.length === 0 || isHidden(path)) continue;
      if (found.length >= options.limit) {
        truncated = true;
        break;
      }
      found.push({ path, line: Number(number), text: rest.join('\0'), match: true });
    }
    const around = options.context === undefined ? 0 : Math.max(0, options.context);
    if (around === 0) return { lines: found, truncated };
    return { lines: await this.withContext(found, around), truncated };
  }

  /** Adds the lines around each match, from the file of the copy. */
  private async withContext(found: GrepLine[], around: number): Promise<GrepLine[]> {
    const byPath = new Map<string, GrepLine[]>();
    for (const line of found) byPath.set(line.path, [...(byPath.get(line.path) ?? []), line]);
    const lines: GrepLine[] = [];
    for (const [path, matches] of byPath) {
      const text = await this.read(path);
      if (typeof text !== 'string') {
        lines.push(...matches);
        continue;
      }
      const rows = text.split('\n');
      if (text.endsWith('\n')) rows.pop();
      const matchLines = new Set(matches.map((match) => match.line));
      const wanted = new Set<number>();
      for (const match of matches) {
        for (
          let number = Math.max(1, match.line - around);
          number <= Math.min(rows.length, match.line + around);
          number += 1
        ) {
          wanted.add(number);
        }
      }
      for (const number of [...wanted].sort((left, right) => left - right)) {
        lines.push({ path, line: number, text: rows[number - 1] as string, match: matchLines.has(number) });
      }
    }
    return lines;
  }

  async find(options: {
    pattern: string;
    directory?: string;
    limit: number;
  }): Promise<{ paths: string[]; truncated: boolean } | WorkspaceError> {
    const root = this.root;
    if (root === undefined) return { error: 'The code is not ready.' };
    // `git` reads braces as plain text, so each choice is one pathspec. The
    // check runs on each choice: `{..,src}` hides a `..` from a check before it.
    const patterns = expandBraces(options.pattern);
    if (patterns === undefined) return { error: 'The pattern has too many brace choices. Use fewer.' };
    if (
      patterns.some(
        (pattern) => pattern.includes('\0') || isAbsolute(pattern) || /(^|[\\/])\.\.([\\/]|$)/.test(pattern),
      )
    ) {
      return { error: 'The pattern must be a relative glob without "..".' };
    }
    let prefix = '';
    if (options.directory !== undefined && options.directory !== '' && options.directory !== '.') {
      const target = await this.resolve(options.directory);
      if ('error' in target) return target;
      // The name of a directory is text, not a glob. A one-character set escapes
      // without a backslash, which `git` on Windows reads as a separator.
      prefix = `${target.relative.replace(/[*?[]/g, '[$&]')}/`;
    }
    // A `[id]` in a pattern is a character set for `git`, and also the name of a
    // route directory in some frameworks. The search takes both meanings.
    const pathspecs = patterns
      .flatMap((pattern) => (pattern.includes('[') ? [pattern, pattern.replace(/\[/g, '[[]')] : [pattern]))
      .map((pattern) => `:(glob)${prefix}${pattern.replace(/^\.\//, '')}`);
    let result: GitResult;
    try {
      result = await this.git(['ls-files', '-z', '--', ...pathspecs], root, SEARCH_TIMEOUT_MS, SEARCH_MAX_BUFFER);
    } catch (error) {
      return { error: `The search failed: ${errorMessage(error)}.` };
    }
    if (result.code !== 0) return { error: this.redact(result.stderr.trim()) || 'The search failed.' };
    const all = result.stdout
      .split('\0')
      .filter((path) => path !== '' && !isHidden(path))
      .sort();
    return { paths: all.slice(0, options.limit), truncated: all.length > options.limit };
  }

  async ls(
    directory: string | undefined,
    limit: number,
  ): Promise<{ entries: string[]; truncated: boolean } | WorkspaceError> {
    const target = await this.resolve(directory);
    if ('error' in target) return target;
    let entries;
    try {
      entries = await readdir(target.absolute, { withFileTypes: true });
    } catch {
      return { error: `"${directory ?? '.'}" is not a directory.` };
    }
    const names = entries
      .filter((entry) => entry.name.toLowerCase() !== '.git' && !isSecretName(entry.name))
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .sort();
    return { entries: names.slice(0, limit), truncated: names.length > limit };
  }
}
