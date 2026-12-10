import { createHash } from 'node:crypto';
import type { TelemetrySpan } from '@earendil-works/pi-telemetry';
import { NOOP_SPAN } from '../../core/review/telemetry.ts';
import { ConfigError } from '../../settings.ts';
import { silentLogger, type Logger } from '../../logger.ts';
import { errorMessage } from '../../core/errorMessage.ts';
import type { CodeWorkspace } from '../../core/types.ts';
import { GitWorkspace } from '../../core/workspace/gitWorkspace.ts';

/** A read request (`GET`) is sent at most this many times in total
 * (`harden-run-failures` design, Decision 8). */
export const MAX_GET_TRIES = 3;
/** The wait before the second and the third try, in milliseconds. */
export const GET_RETRY_DELAYS_MS: readonly number[] = [2_000, 4_000];

/** A status that is tried again: too many requests, or a server error. */
function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export interface GitLabDiffRefs {
  baseSha: string;
  startSha: string;
  headSha: string;
}

export interface MergeRequestMetadata {
  title: string;
  description: string;
  diffRefs: GitLabDiffRefs;
}

export interface GitLabChangedFile {
  oldPath: string | null;
  newPath: string | null;
  diffHunks: string;
  deletedFile?: boolean;
  /** GitLab left the diff out because it is over its size limit. */
  tooLarge?: boolean;
  /** GitLab marks the file as generated (for example, a lock file). */
  generatedFile?: boolean;
}

export interface GitLabDiscussionNote {
  id: number;
  author: string;
  body: string;
  system: boolean;
  resolvable: boolean;
  resolved: boolean;
  /** The user name of the account that resolved the note, or `null`. */
  resolvedBy: string | null;
}

/** One merge request discussion. `position` comes from the first note, and is
 * `null` for a general (non-diff) comment. */
export interface GitLabDiscussion {
  id: string;
  position: { newPath: string | null; newLine: number | null; headSha: string | null } | null;
  notes: GitLabDiscussionNote[];
}

export class GitLabApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The project of a client: its numeric ID, or its path, which `create`
 * changes to the numeric ID (`add-mr-url-flag`). */
export type GitLabProjectOption = { projectId: string } | { projectPath: string };

export type GitLabClientOptions = GitLabProjectOption & GitLabConnectionOptions;

export interface GitLabConnectionOptions {
  apiUrl: string;
  /** A GitLab personal or project access token, sent under the `PRIVATE-TOKEN`
   * header. This tool never uses `CI_JOB_TOKEN`/`JOB-TOKEN` — see `design.md`'s
   * "Auth: always a personal/project access token" decision. */
  token: string;
  /** Logs each GitLab API call's method/URL/status under `--debug`. Defaults
   * to a silent logger, so existing call sites and tests are unaffected. */
  logger?: Logger;
  /** Waits before a retry of a read request. Defaults to a real timer; tests
   * pass one that returns at once. */
  sleep?: (ms: number) => Promise<void>;
  /** The span that each request span goes under: the root span of the run
   * (`export-review-traces` design, Decision 6). */
  telemetry?: TelemetrySpan;
}

/** The subset of the GitLab API this tool needs. Adapters depend on this
 * interface, not on `GitLabClient`, so a test can pass a fake instead of
 * mocking `fetch`. */
export interface MergeRequestProvider {
  getMergeRequest(mergeRequestIid: string): Promise<MergeRequestMetadata>;
  getMergeRequestDiff(mergeRequestIid: string): Promise<GitLabChangedFile[]>;
  /** The code of the merge request at its head commit. `expectedSha` is the head SHA of the diff. */
  codeWorkspace(mergeRequestIid: string, expectedSha: string): CodeWorkspace;
  listDiscussions(mergeRequestIid: string): Promise<GitLabDiscussion[]>;
}

export interface DiscussionPosition {
  baseSha: string;
  startSha: string;
  headSha: string;
  oldPath: string | null;
  newPath: string | null;
  /** Only new-file lines are supported (see the diff line-mapping design decision). */
  newLine: number;
  /** The old-file line, when `newLine` is unchanged context rather than an
   * added line. GitLab needs both to position a comment on a context line;
   * omitting it can make GitLab reject the position with a 400. */
  oldLine?: number | null;
  /** The first and the last line of a multi-line comment. `newLine` and
   * `oldLine` are then the position of the last line
   * (`report-finding-line-ranges` design, Decision 7). */
  lineRange?: { start: DiscussionLineRangeEnd; end: DiscussionLineRangeEnd };
}

/** One end of a multi-line comment. For an added line, `oldLine` is the
 * old-file line counter at that point, which only the line code uses. */
export interface DiscussionLineRangeEnd {
  newLine: number;
  oldLine: number;
  added: boolean;
}

/** GitLab's `line_range` end: the line code is the SHA-1 of the path, the old
 * line, and the new line. An unchanged line has no `type`. */
function lineRangeEnd(path: string, end: DiscussionLineRangeEnd): Record<string, unknown> {
  return {
    line_code: `${createHash('sha1').update(path).digest('hex')}_${end.oldLine}_${end.newLine}`,
    ...(end.added ? { type: 'new' } : {}),
    old_line: end.added ? null : end.oldLine,
    new_line: end.newLine,
  };
}

/** The write side of the GitLab API, kept separate from `MergeRequestProvider`
 * (read-only) since only the sink adapter needs it. */
export interface MergeRequestWriter {
  /** Returns the ID of the new discussion, or `null` when the answer has none. */
  createDiscussion(mergeRequestIid: string, body: string, position: DiscussionPosition): Promise<string | null>;
  /** The sink reads the existing discussions to decide what to post. */
  listDiscussions(mergeRequestIid: string): Promise<GitLabDiscussion[]>;
  addDiscussionNote(mergeRequestIid: string, discussionId: string, body: string): Promise<void>;
  setDiscussionResolved(mergeRequestIid: string, discussionId: string, resolved: boolean): Promise<void>;
  /** Creates a general (non-diff) comment on the merge request. */
  createNote(mergeRequestIid: string, body: string): Promise<void>;
  /** Replaces the body of a comment on the merge request. */
  updateNote(mergeRequestIid: string, noteId: number, body: string): Promise<void>;
}

export class GitLabClient implements MergeRequestProvider, MergeRequestWriter {
  private readonly apiUrl: string;
  private projectIdValue: string;
  private readonly token: string;
  private readonly logger: Logger;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly telemetry: TelemetrySpan;

  /** Private: construction goes through `GitLabClient.create()`, so the
   * returned instance is always fully set up, even once setup needs to
   * `await` something (for example, resolving a project path to its numeric
   * ID). Today's setup happens to be synchronous, but callers should not
   * depend on that. */
  private constructor(options: GitLabClientOptions) {
    this.apiUrl = options.apiUrl.replace(/\/+$/, '');
    this.projectIdValue = 'projectId' in options ? options.projectId : '';
    this.token = options.token;
    this.logger = options.logger ?? silentLogger();
    this.sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    this.telemetry = options.telemetry ?? NOOP_SPAN;
  }

  static async create(options: GitLabClientOptions): Promise<GitLabClient> {
    if (!options.token) {
      throw new ConfigError('GitLabClient requires a non-empty token; refusing to call the GitLab API without one.');
    }
    const client = new GitLabClient(options);
    if ('projectPath' in options) client.projectIdValue = await client.findProjectId(options.projectPath);
    return client;
  }

  /** The numeric project ID, or the ID that the caller gave. */
  get projectId(): string {
    return this.projectIdValue;
  }

  /** Gets the numeric ID of a project path, for example `group/app`. */
  private async findProjectId(projectPath: string): Promise<string> {
    const response = await this.request(`/projects/${encodeURIComponent(projectPath)}`, undefined, undefined, true);
    if (!response.ok) {
      const reason =
        response.status === 404
          ? 'the project does not exist, or the token cannot read it'
          : `${response.status} ${response.statusText}`;
      throw new GitLabApiError(`Failed to find the GitLab project ${projectPath}: ${reason}`, response.status);
    }
    const body = (await response.json()) as { id: number };
    return String(body.id);
  }

  /** One request in a `picr.host_request` span with the method, the URL path,
   * and the response status. The span never holds a header, the query, or the
   * body (`export-review-traces`, "Trace the requests to the host"). */
  private request(
    path: string,
    searchParams?: URLSearchParams,
    init?: { method?: string; body?: string },
    fromApiRoot = false,
  ): Promise<Response> {
    const method = init?.method ?? 'GET';
    const urlPath = new URL(this.urlOf(path, fromApiRoot)).pathname;
    return this.telemetry.startSpan(
      { name: 'picr.host_request', attributes: { 'http.request.method': method, 'url.path': urlPath } },
      async (span) => {
        const response = await this.send(path, searchParams, init, fromApiRoot);
        span.setAttributes({ 'http.response.status_code': response.status });
        if (!response.ok) {
          span.setStatus({ status: 'error', error: { name: 'HttpError', message: `status ${response.status}` } });
        }
        return response;
      },
    );
  }

  /** The URL of a project path, or of a path from the API root. The project ID
   * is encoded, so that a project path also works. */
  private urlOf(path: string, fromApiRoot: boolean): string {
    return fromApiRoot
      ? `${this.apiUrl}${path}`
      : `${this.apiUrl}/projects/${encodeURIComponent(this.projectIdValue)}${path}`;
  }

  private async send(
    path: string,
    searchParams?: URLSearchParams,
    init?: { method?: string; body?: string },
    fromApiRoot = false,
  ): Promise<Response> {
    const url = new URL(this.urlOf(path, fromApiRoot));
    if (searchParams) {
      for (const [key, value] of searchParams) url.searchParams.set(key, value);
    }
    const method = init?.method ?? 'GET';
    // Only a read request is tried again. A write request is not safe to send
    // twice: it can post a comment two times.
    const tries = method === 'GET' ? MAX_GET_TRIES : 1;
    for (let attempt = 1; ; attempt += 1) {
      let cause: string;
      try {
        const response = await fetch(url, {
          method: init?.method,
          body: init?.body,
          headers: {
            'PRIVATE-TOKEN': this.token,
            ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          },
        });
        this.logger.debug({ method, url: url.toString(), status: response.status }, 'gitlab request');
        if (attempt >= tries || !isRetryableStatus(response.status)) return response;
        // Free the connection. Do not wait for it: the body is not needed.
        void response.body?.cancel().catch(() => undefined);
        cause = `status ${response.status}`;
      } catch (error) {
        if (attempt >= tries) throw error;
        cause = errorMessage(error);
      }
      // The log line has the path without the query, and never the headers.
      this.logger.warn({ method, path, attempt: attempt + 1, cause }, 'retrying a GitLab request');
      await this.sleep(GET_RETRY_DELAYS_MS[attempt - 1] ?? 0);
    }
  }

  async getMergeRequest(mergeRequestIid: string): Promise<MergeRequestMetadata> {
    const response = await this.request(`/merge_requests/${mergeRequestIid}`);
    if (!response.ok) {
      throw new GitLabApiError(
        `Failed to fetch merge request ${mergeRequestIid}: ${response.status} ${response.statusText}`,
        response.status,
      );
    }
    const body = (await response.json()) as {
      title: string;
      description: string | null;
      diff_refs: { base_sha: string; start_sha: string; head_sha: string };
    };
    return {
      title: body.title,
      description: body.description ?? '',
      diffRefs: {
        baseSha: body.diff_refs.base_sha,
        startSha: body.diff_refs.start_sha,
        headSha: body.diff_refs.head_sha,
      },
    };
  }

  async getMergeRequestDiff(mergeRequestIid: string): Promise<GitLabChangedFile[]> {
    const files: GitLabChangedFile[] = [];
    let page = 1;
    for (;;) {
      const response = await this.request(
        `/merge_requests/${mergeRequestIid}/diffs`,
        new URLSearchParams({ page: String(page), per_page: '100' }),
      );
      if (!response.ok) {
        throw new GitLabApiError(
          `Failed to fetch diff for merge request ${mergeRequestIid}: ${response.status} ${response.statusText}`,
          response.status,
        );
      }
      const batch = (await response.json()) as Array<{
        old_path: string | null;
        new_path: string | null;
        diff: string;
        deleted_file?: boolean;
        too_large?: boolean;
        generated_file?: boolean;
      }>;
      for (const entry of batch) {
        files.push({
          oldPath: entry.old_path,
          newPath: entry.new_path,
          diffHunks: entry.diff,
          ...(entry.deleted_file ? { deletedFile: true } : {}),
          ...(entry.too_large ? { tooLarge: true } : {}),
          ...(entry.generated_file ? { generatedFile: true } : {}),
        });
      }
      const nextPage = response.headers.get('x-next-page');
      if (!nextPage) break;
      page = Number(nextPage);
    }
    return files;
  }

  /** The code of the merge request at its head commit, in a temporary copy
   * that `git` makes from the head ref of the merge request
   * (`clone-source-for-review` design, Decisions 1 and 2). */
  codeWorkspace(mergeRequestIid: string, expectedSha: string): CodeWorkspace {
    return new GitWorkspace({
      cloneUrl: () => this.cloneUrl(),
      ref: `refs/merge-requests/${mergeRequestIid}/head`,
      expectedSha,
      token: this.token,
      logger: this.logger,
    });
  }

  /** The address of the repository: the address of the GitLab site, then the
   * project path. It has no user name and no token. It does not use
   * `http_url_to_repo`, because that can name another host than the one that
   * the runner uses for the API. */
  async cloneUrl(): Promise<string> {
    const response = await this.request('');
    if (!response.ok) {
      throw new GitLabApiError(
        `Failed to read the project: ${response.status} ${response.statusText}`,
        response.status,
      );
    }
    const body = (await response.json()) as { path_with_namespace?: unknown };
    if (typeof body.path_with_namespace !== 'string' || body.path_with_namespace === '') {
      throw new GitLabApiError('GitLab gave no path for the project.', response.status);
    }
    const site = this.apiUrl.replace(/\/api\/v\d+$/, '');
    return `${site}/${body.path_with_namespace}.git`;
  }

  async listDiscussions(mergeRequestIid: string): Promise<GitLabDiscussion[]> {
    const discussions: GitLabDiscussion[] = [];
    let page = 1;
    for (;;) {
      const response = await this.request(
        `/merge_requests/${mergeRequestIid}/discussions`,
        new URLSearchParams({ page: String(page), per_page: '100' }),
      );
      if (!response.ok) {
        throw new GitLabApiError(
          `Failed to list discussions on merge request ${mergeRequestIid}: ${response.status} ${response.statusText}`,
          response.status,
        );
      }
      const batch = (await response.json()) as Array<{
        id: string;
        notes: Array<{
          id: number;
          body: string;
          author?: { username?: string } | null;
          system?: boolean;
          resolvable?: boolean;
          resolved?: boolean;
          resolved_by?: { username?: string } | null;
          position?: { new_path?: string | null; new_line?: number | null; head_sha?: string | null } | null;
        }>;
      }>;
      for (const entry of batch) {
        const position = entry.notes[0]?.position ?? null;
        discussions.push({
          id: entry.id,
          position: position
            ? {
                newPath: position.new_path ?? null,
                newLine: position.new_line ?? null,
                headSha: position.head_sha ?? null,
              }
            : null,
          notes: entry.notes.map((note) => ({
            id: note.id,
            author: note.author?.username ?? 'unknown',
            body: note.body,
            system: note.system ?? false,
            resolvable: note.resolvable ?? false,
            resolved: note.resolved ?? false,
            resolvedBy: note.resolved_by?.username ?? null,
          })),
        });
      }
      const nextPage = response.headers.get('x-next-page');
      if (!nextPage) break;
      page = Number(nextPage);
    }
    return discussions;
  }

  async createDiscussion(mergeRequestIid: string, body: string, position: DiscussionPosition): Promise<string | null> {
    const response = await this.request(`/merge_requests/${mergeRequestIid}/discussions`, undefined, {
      method: 'POST',
      body: JSON.stringify({
        body,
        position: {
          position_type: 'text',
          base_sha: position.baseSha,
          start_sha: position.startSha,
          head_sha: position.headSha,
          old_path: position.oldPath,
          new_path: position.newPath,
          new_line: position.newLine,
          old_line: position.oldLine ?? null,
          ...(position.lineRange === undefined
            ? {}
            : {
                line_range: {
                  start: lineRangeEnd(position.newPath ?? position.oldPath ?? '', position.lineRange.start),
                  end: lineRangeEnd(position.newPath ?? position.oldPath ?? '', position.lineRange.end),
                },
              }),
        },
      }),
    });
    if (!response.ok) {
      throw new GitLabApiError(
        `Failed to create discussion on merge request ${mergeRequestIid}: ${response.status} ${response.statusText}`,
        response.status,
      );
    }
    // The discussion exists now. An answer without an ID is not an error (`record-created-discussion-id` design, Decision 2).
    try {
      const created = (await response.json()) as { id?: unknown };
      return typeof created.id === 'string' && created.id !== '' ? created.id : null;
    } catch {
      return null;
    }
  }

  async addDiscussionNote(mergeRequestIid: string, discussionId: string, body: string): Promise<void> {
    const response = await this.request(
      `/merge_requests/${mergeRequestIid}/discussions/${encodeURIComponent(discussionId)}/notes`,
      undefined,
      { method: 'POST', body: JSON.stringify({ body }) },
    );
    if (!response.ok) {
      throw new GitLabApiError(
        `Failed to reply to discussion ${discussionId} on merge request ${mergeRequestIid}: ${response.status} ${response.statusText}`,
        response.status,
      );
    }
  }

  async setDiscussionResolved(mergeRequestIid: string, discussionId: string, resolved: boolean): Promise<void> {
    const response = await this.request(
      `/merge_requests/${mergeRequestIid}/discussions/${encodeURIComponent(discussionId)}`,
      new URLSearchParams({ resolved: String(resolved) }),
      { method: 'PUT' },
    );
    if (!response.ok) {
      throw new GitLabApiError(
        `Failed to set discussion ${discussionId} on merge request ${mergeRequestIid} to resolved=${resolved}: ${response.status} ${response.statusText}`,
        response.status,
      );
    }
  }

  async createNote(mergeRequestIid: string, body: string): Promise<void> {
    const response = await this.request(`/merge_requests/${mergeRequestIid}/notes`, undefined, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
    if (!response.ok) {
      throw new GitLabApiError(
        `Failed to create a comment on merge request ${mergeRequestIid}: ${response.status} ${response.statusText}`,
        response.status,
      );
    }
  }

  async updateNote(mergeRequestIid: string, noteId: number, body: string): Promise<void> {
    const response = await this.request(`/merge_requests/${mergeRequestIid}/notes/${noteId}`, undefined, {
      method: 'PUT',
      body: JSON.stringify({ body }),
    });
    if (!response.ok) {
      throw new GitLabApiError(
        `Failed to update comment ${noteId} on merge request ${mergeRequestIid}: ${response.status} ${response.statusText}`,
        response.status,
      );
    }
  }
}
