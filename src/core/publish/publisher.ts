import { silentLogger, type Logger } from '../../logger.ts';
import { errorMessage } from '../errorMessage.ts';
import { SEVERITY_RANK } from '../passFail.ts';
import type { DiscussionGateway } from '../ports.ts';
import type { Finding, ResolvedDiscussion, Severity, UnreviewedFile } from '../types.ts';
import {
  discussionAnchor,
  isFromThisTool,
  recordedSeverity,
  resolvedByThisTool,
  unreviewedNoteOf,
  type HostDiscussion,
  type UnreviewedNote,
} from './discussion.ts';
import { MARKER } from './marker.ts';
import { formatStatusBody, hasStatusToReport, isCleanRun, tooLargePaths, type ReviewStatus } from './status.ts';
import { builtinTemplates, fillTemplate, type CommentTemplates } from './template.ts';

/** Splits the findings into the ones that `publish` handles and the ones it holds back:
 * a finding that the verifier did not confirm (the verdict `uncertain` or `unverified`).
 * A finding with no verdict, from an older findings file, is not held back
 * (`hold-back-unconfirmed-findings` design, Decision 4). */
export function splitHeldBack(findings: readonly Finding[]): { publishable: Finding[]; heldBack: Finding[] } {
  const publishable: Finding[] = [];
  const heldBack: Finding[] = [];
  for (const finding of findings) {
    if (finding.verdict === 'uncertain' || finding.verdict === 'unverified') heldBack.push(finding);
    else publishable.push(finding);
  }
  return { publishable, heldBack };
}

export interface PublisherOptions {
  /** The text of a finding and of a resolved reply. Defaults to the built-in
   * templates, which give the text from before templates existed. */
  templates?: CommentTemplates;
  /** Injectable for tests; defaults to logging via `logger.error`. */
  onDiscussionError?: (finding: Finding, error: unknown) => void;
  /** Defaults to a silent logger. */
  logger?: Logger;
}

/** What `publish` does with one finding, decided before anything is posted
 * (`merge-findings-on-publish` design, Decision 2). */
/** `personResolved` marks a skip because a person resolved the discussion
 * (`skip-person-resolved-discussions` design, Decision 3). */
type FindingTarget =
  | { kind: 'skip'; discussionId: string; personResolved?: true }
  | { kind: 'reply'; discussionId: string }
  | { kind: 'new' };

/** Findings with the same target: one new discussion at one file and line,
 * or one reply in one discussion. Findings keep their findings file order. */
interface FindingGroup {
  target: Exclude<FindingTarget, { kind: 'skip' }>;
  findings: Finding[];
}

/** The existing discussions, indexed for the publish rules. `null` when they
 * could not be read: every finding then gets a new discussion. */
interface ExistingDiscussions {
  byId: Map<string, HostDiscussion>;
  /** For each anchor of an open discussion that this tool started, the ID of that discussion. */
  openOwnByAnchor: Map<string, string>;
  /** For each anchor of a resolved discussion that this tool started and
   * resolved, the ID of the last such discussion in the host's list, which is the newest. */
  resolvedOwnByAnchor: Map<string, string>;
  /** For each anchor of a discussion that this tool started and a person
   * resolved, the ID of the last such discussion. It wins over `resolvedOwnByAnchor`. */
  personResolvedOwnByAnchor: Map<string, string>;
  /** The last general comment from this tool that lists unreviewed files. */
  unreviewedNote: UnreviewedNote | null;
}

export class Publisher {
  private readonly logger: Logger;
  private readonly templates: CommentTemplates;

  constructor(
    private readonly gateway: DiscussionGateway,
    private readonly options: PublisherOptions = {},
  ) {
    this.logger = options.logger ?? silentLogger();
    this.templates = options.templates ?? builtinTemplates();
  }

  /** Decides each finding's target by these rules (`publish-into-existing-
   * discussions` Decision 1, `merge-findings-on-publish` Decision 1, and
   * `skip-person-resolved-discussions` Decision 3):
   *
   * - `relatesTo` names a discussion that no longer exists → new discussion.
   * - `relatesTo` names an open discussion → nothing.
   * - `relatesTo` names a discussion that this tool resolved → reply, then reopen it.
   * - `relatesTo` names a discussion that a person resolved → nothing.
   * - no `relatesTo`, and an open discussion from this tool has the same
   *   anchor → nothing.
   * - no `relatesTo`, and a person resolved a discussion from this tool with
   *   the same anchor → nothing.
   * - no `relatesTo`, and only resolved discussions that this tool resolved
   *   have the same anchor → reply in the last one, then reopen it.
   * - otherwise → new discussion.
   *
   * Then it merges the findings with the same target into one comment
   * (Decision 2), posts the comments, and resolves each discussion in
   * `resolved` (see `resolveDiscussion`).
   *
   * Pass/fail is not decided here; every finding still counts for it. */
  async publish(
    findings: Finding[],
    resolved: ResolvedDiscussion[] = [],
    unreviewedFiles: UnreviewedFile[] = [],
    status: ReviewStatus = { warnings: [] },
  ): Promise<void> {
    const existing = await this.loadExistingDiscussions();

    const groups = new Map<string, FindingGroup>();
    let skipped = 0;
    const covered = new Map<string, Finding>();
    for (const finding of findings) {
      const target = decideTarget(finding, existing);
      if (target.kind === 'skip') {
        skipped += 1;
        if (target.personResolved) {
          this.logger.debug(
            { file: finding.file, line: finding.line, discussionId: target.discussionId },
            'skipped a finding: a person resolved its discussion',
          );
        }
        const highest = covered.get(target.discussionId);
        if (highest === undefined || SEVERITY_RANK[finding.severity] > SEVERITY_RANK[highest.severity]) {
          covered.set(target.discussionId, finding);
        }
        continue;
      }
      const key =
        target.kind === 'reply'
          ? `reply\n${target.discussionId}`
          : `new\n${finding.file}\n${finding.line}\n${finding.endLine ?? finding.line}`;
      const group = groups.get(key);
      if (group) group.findings.push(finding);
      else groups.set(key, { target, findings: [finding] });
    }

    if (skipped > 0) {
      this.logger.info({ skipped }, 'skipped findings that existing discussions already cover');
    }
    const merged = [...groups.values()].reduce((sum, group) => sum + group.findings.length - 1, 0);
    if (merged > 0) {
      this.logger.info({ merged }, 'merged findings with the same line or discussion into one comment');
    }

    await Promise.all(
      [...groups.values()].map((group) =>
        group.target.kind === 'reply'
          ? this.replyAndReopen(group.findings, group.target.discussionId)
          : this.createDiscussion(group.findings),
      ),
    );

    await Promise.all(
      [...covered].map(([discussionId, finding]) => this.replyRaisedSeverity(discussionId, finding, existing)),
    );

    await Promise.all(resolved.map((declaration) => this.resolveDiscussion(declaration, existing)));
    await this.publishStatusNote(
      status,
      unreviewedFiles,
      findings.length,
      existing === null ? null : existing.unreviewedNote,
      existing !== null,
    );
  }

  /** The engine already checked the code. Here, only the facts that can change
   * between `review` and `publish` are checked again: the discussion still
   * exists, this tool started it, and it is still open. Then the reason goes
   * in as a reply, and the discussion is resolved. A discussion from a person
   * is never touched. If the discussions could not be read, nothing is
   * resolved: these facts cannot be checked. */
  private async resolveDiscussion(
    declaration: ResolvedDiscussion,
    existing: ExistingDiscussions | null,
  ): Promise<void> {
    const { discussionId } = declaration;
    const discussion = existing?.byId.get(discussionId);

    if (existing === null) {
      this.logger.warn({ discussionId, reason: 'discussions_unavailable' }, 'did not resolve a discussion');
      return;
    }
    if (discussion === undefined) {
      this.logger.warn({ discussionId, reason: 'discussion_not_found' }, 'did not resolve a discussion');
      return;
    }
    if (!isFromThisTool(discussion)) {
      this.logger.warn({ discussionId, reason: 'not_from_this_tool' }, 'did not resolve a discussion');
      return;
    }
    if (discussion.resolved) return;

    try {
      await this.gateway.reply(
        discussionId,
        `${MARKER}\n${fillTemplate(this.templates.resolved, { reason: declaration.reason })}`,
      );
    } catch (error) {
      this.logger.warn(
        { discussionId, error: errorMessage(error) },
        'could not reply to a discussion declared fixed; it stays open',
      );
      return;
    }

    try {
      await this.gateway.setResolved(discussionId, true);
    } catch (error) {
      this.logger.warn(
        { discussionId, error: errorMessage(error) },
        'replied to a discussion declared fixed but could not resolve it',
      );
    }
  }

  /** The discussion covers `finding` and posts nothing for it. When the
   * finding's severity is higher than the severity that the tool recorded in
   * the discussion, one reply tells the new severity, so the merge request
   * shows why the gate can fail (`reply-raised-severity` design). A discussion
   * from a person, a discussion with no recorded severity, and a same or lower
   * severity get no reply. The discussion is not reopened or resolved. A failed
   * reply is a `warn` line: the finding already has a discussion. */
  private async replyRaisedSeverity(
    discussionId: string,
    finding: Finding,
    existing: ExistingDiscussions | null,
  ): Promise<void> {
    const discussion = existing?.byId.get(discussionId);
    if (discussion === undefined || discussion.resolved || !isFromThisTool(discussion)) return;
    const previous = recordedSeverity(discussion);
    if (previous === null || SEVERITY_RANK[finding.severity] <= SEVERITY_RANK[previous]) return;

    try {
      await this.gateway.reply(discussionId, formatRaisedBody(finding, discussion, previous, this.templates.raised));
    } catch (error) {
      this.logger.warn(
        { discussionId, previous, severity: finding.severity, error: errorMessage(error) },
        'could not reply that the severity of a finding is higher',
      );
    }
  }

  private async loadExistingDiscussions(): Promise<ExistingDiscussions | null> {
    let discussions: HostDiscussion[];
    try {
      discussions = await this.gateway.list();
    } catch (error) {
      this.logger.warn(
        { error: errorMessage(error) },
        'could not read existing discussions; posting every finding as a new discussion',
      );
      return null;
    }

    const openOwnByAnchor = new Map<string, string>();
    const resolvedOwnByAnchor = new Map<string, string>();
    const personResolvedOwnByAnchor = new Map<string, string>();
    let unreviewedNote: ExistingDiscussions['unreviewedNote'] = null;
    for (const discussion of discussions) {
      const note = unreviewedNoteOf(discussion);
      if (note !== null) {
        unreviewedNote = note; // the last one wins
        continue;
      }
      if (!isFromThisTool(discussion)) continue;
      const anchor = discussionAnchor(discussion);
      if (anchor === null) continue;
      // A later discussion in the list replaces an earlier one: the newest wins.
      if (!discussion.resolved) openOwnByAnchor.set(anchor, discussion.id);
      else if (resolvedByThisTool(discussion)) resolvedOwnByAnchor.set(anchor, discussion.id);
      else personResolvedOwnByAnchor.set(anchor, discussion.id);
    }
    return {
      byId: new Map(discussions.map((discussion) => [discussion.id, discussion])),
      openOwnByAnchor,
      resolvedOwnByAnchor,
      personResolvedOwnByAnchor,
      unreviewedNote,
    };
  }

  /** One discussion for a group of findings on the same file, line, and end
   * line (`report-finding-line-ranges` design, Decision 7). A
   * failure is reported once for each finding in the group. */
  private async createDiscussion(findings: Finding[]): Promise<void> {
    const first = findings[0]!;
    try {
      await this.gateway.createDiscussion(
        { file: first.file, line: first.line, ...(first.endLine === undefined ? {} : { endLine: first.endLine }) },
        formatDiscussionBody(findings, this.templates.finding),
      );
    } catch (error) {
      for (const finding of findings) this.reportFailure(finding, error, 'failed to post discussion');
    }
  }

  /** The agent still reports a problem that a resolved discussion covers, so
   * one reply with the group's findings goes into that thread, and the thread
   * is reopened once to make it visible again. If reopening fails (for
   * example, the token's role cannot resolve discussions), the reply stays. */
  private async replyAndReopen(findings: Finding[], discussionId: string): Promise<void> {
    try {
      await this.gateway.reply(discussionId, formatDiscussionBody(findings, this.templates.finding));
    } catch (error) {
      for (const finding of findings) this.reportFailure(finding, error, 'failed to reply to discussion');
      return;
    }

    try {
      await this.gateway.setResolved(discussionId, false);
    } catch (error) {
      this.logger.warn(
        { discussionId, error: errorMessage(error) },
        'replied to a resolved discussion but could not reopen it',
      );
    }
  }

  /** Keeps one general comment from this tool: the review status comment
   * (`handle-omitted-diffs` design, Decision 5, and `harden-run-failures`
   * design, Decision 6). It tells a failure, the warnings, and the files too
   * large to review:
   *
   * | Something to report | Existing comment | Action       |
   * |---------------------|------------------|--------------|
   * | yes                 | none             | create it    |
   * | yes                 | same body        | nothing      |
   * | yes                 | other body       | update it    |
   * | no                  | none             | nothing      |
   * | no                  | exists           | update it to say every file was reviewed |
   *
   * A run with no finding and nothing to report counts as something to report:
   * the comment says that the review passed. It is created only when the
   * discussions could be read, so that an unread comment gets no twin.
   *
   * Generated files are not listed. `note` is the existing comment, or `null`
   * when there is none or the discussions could not be read; then the comment
   * is created when files are too large. A failure is logged at `warn`, and
   * the caller goes on. */
  private async publishStatusNote(
    status: ReviewStatus,
    unreviewedFiles: UnreviewedFile[],
    findingCount: number,
    note: UnreviewedNote | null,
    discussionsRead: boolean,
  ): Promise<void> {
    const clean = discussionsRead && isCleanRun(status, unreviewedFiles, findingCount);
    if (!hasStatusToReport(status, unreviewedFiles) && !clean && note === null) return;

    const body = formatStatusBody(status, unreviewedFiles, findingCount);
    if (note !== null && note.body === body) return;

    try {
      if (note === null) await this.gateway.createNote(body);
      else await this.gateway.updateNote(note.id, body);
    } catch (error) {
      this.logger.warn(
        { files: tooLargePaths(unreviewedFiles), error: errorMessage(error) },
        'could not post the review status comment',
      );
    }
  }

  private reportFailure(finding: Finding, error: unknown, message: string): void {
    if (this.options.onDiscussionError) {
      this.options.onDiscussionError(finding, error);
    } else {
      this.logger.error({ file: finding.file, line: finding.line, error: errorMessage(error) }, message);
    }
  }
}

/** The publish rules for one finding (see `Publisher.publish`).
 * Without the existing discussions, every finding gets a new discussion. */
function decideTarget(finding: Finding, existing: ExistingDiscussions | null): FindingTarget {
  if (existing === null) return { kind: 'new' };
  if (finding.relatesTo !== undefined) {
    const related = existing.byId.get(finding.relatesTo);
    if (related === undefined) return { kind: 'new' };
    if (!related.resolved) return { kind: 'skip', discussionId: related.id };
    // Only a discussion that this tool resolved is reopened: a person's resolve is a decision.
    return resolvedByThisTool(related)
      ? { kind: 'reply', discussionId: related.id }
      : { kind: 'skip', discussionId: related.id, personResolved: true };
  }
  if (finding.anchor !== undefined) {
    const openId = existing.openOwnByAnchor.get(finding.anchor);
    if (openId !== undefined) return { kind: 'skip', discussionId: openId };
    const personResolvedId = existing.personResolvedOwnByAnchor.get(finding.anchor);
    if (personResolvedId !== undefined) return { kind: 'skip', discussionId: personResolvedId, personResolved: true };
    const resolvedId = existing.resolvedOwnByAnchor.get(finding.anchor);
    if (resolvedId !== undefined) return { kind: 'reply', discussionId: resolvedId };
  }
  return { kind: 'new' };
}

/** The marker line comes first so a later run can recognize this comment and
 * match its anchor (see `marker.ts`). The host does not render it. It carries
 * the first finding's anchor: the findings of a new discussion are all on one
 * line, so they share it. Then one paragraph follows for each finding, filled
 * from the finding template (`merge-findings-on-publish` design, Decision 3).
 * The marker and the blank-line join belong to the program: a template only
 * gives the text of one paragraph (`publish-output-templates` design,
 * Decision 4). */
function formatDiscussionBody(findings: Finding[], findingTemplate: string): string {
  const anchor = findings[0]?.anchor;
  const marker = anchor === undefined ? MARKER : findingMarker(anchor, highestSeverity(findings));
  const paragraphs = findings.map((finding) =>
    fillTemplate(findingTemplate, {
      severity: finding.severity,
      // A finding from an older findings file has no confidence (`record-review-confidence` design, Decision 4).
      confidence: finding.confidence ?? 'unknown',
      summary: finding.summary,
      file: finding.file,
      line: String(finding.line),
    }),
  );
  return `${marker}\n${paragraphs.join('\n\n')}`;
}

/** The marker of a comment about a finding: the anchor, and the severity that
 * a later run compares with (`reply-raised-severity` design, Decision 1). */
function findingMarker(anchor: string, severity: Severity): string {
  return `<!-- pi-code-review anchor=${anchor} severity=${severity} -->`;
}

/** The highest severity of `findings`, which is not empty. */
function highestSeverity(findings: Finding[]): Severity {
  return findings.reduce(
    (highest, finding) => (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[highest] ? finding.severity : highest),
    findings[0]!.severity,
  );
}

/** The reply that tells the severity is higher. Its marker holds the anchor of
 * the discussion and the new severity, so the next run does not reply again
 * for it. The anchor comes from the discussion, not from the finding: a finding
 * that only has `relatesTo` has no anchor. */
function formatRaisedBody(
  finding: Finding,
  discussion: HostDiscussion,
  previous: Severity,
  raisedTemplate: string,
): string {
  // The discussion has a recorded severity, so its first note has an anchor.
  const anchor = discussionAnchor(discussion);
  const marker = anchor === null ? MARKER : findingMarker(anchor, finding.severity);
  const text = fillTemplate(raisedTemplate, {
    previous,
    severity: finding.severity,
    confidence: finding.confidence ?? 'unknown',
    summary: finding.summary,
    file: finding.file,
    line: String(finding.line),
  });
  return `${marker}\n${text}`;
}
