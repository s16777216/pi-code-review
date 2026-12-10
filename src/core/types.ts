export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'pre_existing';

/** The severity threshold for pass or fail; `none` always passes. */
export type FailOnSeverity = Severity | 'none';

export type DiffLineType = 'added' | 'removed' | 'context';

export interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLine: number | null;
  newLine: number | null;
}

/** One changed file's diff, in the shape the `ReviewEngine` consumes. */
export interface ChangedFileDiff {
  oldPath: string | null;
  newPath: string | null;
  hunks: string;
  /** `true` when the change deletes this file. */
  deleted?: boolean;
  /** Set when the host gives no diff to review for this file: `too_large`
   * when the host left the diff out for its size, `generated` when the host
   * marks the file as generated. The review does not show an omitted file's
   * diff (`handle-omitted-diffs` design, Decision 1). */
  omitted?: OmittedReason;
}

/** Why a changed file's diff is not reviewed. */
export type OmittedReason = 'too_large' | 'generated';

/** A changed file that the review did not review. */
export interface UnreviewedFile {
  /** The new path, or the old path of a deleted file. */
  path: string;
  reason: OmittedReason;
}

/** One note in a `ReviewDiscussion`. */
export interface ReviewDiscussionNote {
  author: string;
  /** `true` when the note starts with this tool's marker. The prompts never show it: the trace counts
   * the notes of a person with it (`trace-finding-outcomes` design, Decision 6). */
  fromThisTool: boolean;
  body: string;
}

/** An existing discussion on the change under review, from a person or from an
 * earlier run of this tool. Platform-agnostic: a GitHub review thread fits the
 * same shape as a GitLab merge request discussion. */
export interface ReviewDiscussion {
  id: string;
  /** The file a diff discussion is on, or `null` for a general comment. */
  file: string | null;
  /** The new-file line of the discussion's position, or `null`. */
  line: number | null;
  /** The head commit `line` refers to. On an older commit, the line can point
   * at different code than today. */
  positionCommit: string | null;
  /** `false` for a discussion that cannot be resolved. */
  resolved: boolean;
  /** `true` when an earlier run of this tool started the discussion. */
  fromThisTool: boolean;
  /** The anchor this tool recorded when it started the discussion, or `null`
   * (a person's discussion, or one from a version without anchors). */
  anchor: string | null;
  notes: ReviewDiscussionNote[];
}

/** A tool result that failed: the text goes back to the agent. */
export interface WorkspaceError {
  error: string;
}

/** One line of a `grep` result. A context line has `match: false`. */
export interface GrepLine {
  path: string;
  line: number;
  text: string;
  match: boolean;
}

export interface GrepOptions {
  pattern: string;
  /** A file or a directory to search in. All tracked files when absent. */
  path?: string;
  ignoreCase?: boolean;
  /** Search for the text as it is, not as a regular expression. */
  literal?: boolean;
  /** The number of lines before and after a match. */
  context?: number;
  /** The most matching lines that the caller wants. */
  limit: number;
}

/** The code of the change at its head commit, as the four read-only code
 * tools see it (`clone-source-for-review` design, Decision 4). An
 * implementation owns the sandbox: no path outside the code, no `.git`, and no
 * file with a secret name. The tools own the format and the limits. */
export interface CodeWorkspace {
  /** The commit that the code is at. */
  readonly headSha: string;
  /** Makes the code ready. Throws when it cannot. Does nothing the second time. */
  open(): Promise<void>;
  /** Deletes what `open` made. Does nothing when nothing is open. */
  close(): Promise<void>;
  /** The whole text of one file. */
  read(path: string): Promise<string | WorkspaceError>;
  grep(options: GrepOptions): Promise<{ lines: GrepLine[]; truncated: boolean } | WorkspaceError>;
  /** The tracked files that match a glob, inside `directory` when it is set. */
  find(options: {
    pattern: string;
    directory?: string;
    limit: number;
  }): Promise<{ paths: string[]; truncated: boolean } | WorkspaceError>;
  /** The entries of one directory, sorted by name. A directory name ends with `/`. */
  ls(directory: string | undefined, limit: number): Promise<{ entries: string[]; truncated: boolean } | WorkspaceError>;
}

/** The engine's input. Platform-agnostic: nothing here names GitLab, GitHub,
 * or any other host. */
export interface ReviewContext {
  title: string;
  description: string;
  changedFiles: ChangedFileDiff[];
  workspace: CodeWorkspace;
  /** The change's existing discussions. Fetched at most once per review. */
  listDiscussions(): Promise<ReviewDiscussion[] | { error: string }>;
}

/** One problem the review reports, on a new-file line of a changed file. */
export interface Finding {
  file: string;
  /** The first line of the problem. */
  line: number;
  /** The last line of the problem, when it covers more than one line: the
   * finding covers the continuous range `line` to `endLine`, with
   * `endLine >= line`. Absent for a problem on one line
   * (`report-finding-line-ranges` design, Decision 1). */
  endLine?: number;
  severity: Severity;
  summary: string;
  /** The ID of an existing discussion that covers the same problem. */
  relatesTo?: string;
  /** Set by the engine, never by the agent: a hash of the file and the text of
   * the finding's line (see `core/review/anchor.ts`). */
  anchor?: string;
  /** The name of the review focus that reported the finding. Set by the engine when it merges the
   * outputs, read by the deduplication step, and removed there. It never reaches a prompt or the
   * findings file (`record-review-confidence` design, Decision 1). */
  focus?: string;
  /** How many distinct review focuses reported this problem (the deduplication group of the kept finding). */
  corroboration?: number;
  /** What the verification step knew about the finding. The engine always sets it. A findings file of an
   * older version has none. */
  verdict?: StoredVerdict;
  /** How sure the tool is that the problem is real, from `corroboration` and `verdict`. It never changes the severity. */
  confidence?: Confidence;
}

/** The verdicts that stay on a finding: a `rejected` finding is dropped. `unverified` is set by the program,
 * never by a model: the verification of the file of the finding failed or was skipped
 * (`record-review-confidence` design, Decision 7). */
export type StoredVerdict = 'confirmed' | 'uncertain' | 'unverified';

export type Confidence = 'high' | 'medium' | 'low';

/** The agent's claim that an existing discussion from this tool is fixed. */
export interface ResolvedDiscussion {
  discussionId: string;
  /** One sentence; it becomes the reply that explains the resolve. */
  reason: string;
}

/** Why a review failed (`harden-run-failures` design, Decision 4). The
 * category never holds the text of the error. */
export type FailureCategory = 'model_failed' | 'output_cut' | 'too_large' | 'other';

/** The codes of a warning: a step ran with less checking. */
export type WarningCode = 'deduplication_failed' | 'verification_failed' | 'verification_skipped';

/** A step of the review ran with less checking than normal. `file` is set for
 * the two verification codes. */
export interface ReviewWarning {
  code: WarningCode;
  file?: string;
}

/** What one review produces. */
export interface ReviewResult {
  findings: Finding[];
  /** Fixed declarations that passed every check (see `resolve-fixed-discussions`). */
  resolved: ResolvedDiscussion[];
  /** Every omitted changed file, in path order (see `handle-omitted-diffs`). */
  unreviewedFiles: UnreviewedFile[];
  /** The steps that ran with less checking. Empty when no step was degraded. */
  warnings: ReviewWarning[];
}
