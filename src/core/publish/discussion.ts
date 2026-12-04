import { SEVERITY_RANK } from '../passFail.ts';
import type { ReviewDiscussion, Severity } from '../types.ts';
import { hasMarker, stripMarker, UNREVIEWED_MARKER } from './marker.ts';

/** One discussion on a change request, in a shape that does not depend on the
 * host. The host's adapter builds it: it leaves out notes that describe
 * events instead of opinions (GitLab's system notes), and decides
 * `resolved` by the host's own rule (`introduce-code-host` design, Decision 4). */
export interface HostDiscussion {
  id: string;
  /** `null` for a general comment. */
  position: { file: string | null; line: number | null; commit: string | null } | null;
  /** True when the host reports the discussion as resolved. A general comment
   * that cannot be resolved is not resolved. */
  resolved: boolean;
  /** The user name of the account that resolved the discussion. `null` when
   * it is not resolved, or when the host does not say who resolved it. */
  resolvedBy: string | null;
  /** The notes that a person or this tool wrote, oldest first. */
  notes: HostDiscussionNote[];
}

export interface HostDiscussionNote {
  id: number;
  author: string;
  body: string;
}

/** The marker of a comment about a finding: the anchor, and since the version
 * that records it, the severity. A marker from an older version has no severity. */
const FINDING_MARKER = /^<!-- pi-code-review anchor=([0-9a-f]{16})(?: severity=([a-z_]+))? -->/;

/** True when this tool started the discussion: its first note has the marker. */
export function isFromThisTool(discussion: HostDiscussion): boolean {
  const first = discussion.notes[0];
  return first !== undefined && hasMarker(first.body);
}

/** True when this tool resolved the discussion: the account that resolved it
 * wrote a note with this tool's marker in it. This tool posts its resolve
 * reply before it resolves (`skip-person-resolved-discussions` design,
 * Decision 2). An unknown resolver gives `false`. */
export function resolvedByThisTool(discussion: HostDiscussion): boolean {
  const { resolvedBy } = discussion;
  if (!discussion.resolved || resolvedBy === null) return false;
  return discussion.notes.some((note) => note.author === resolvedBy && hasMarker(note.body));
}

/** The anchor in the finding marker at the start of `body`, or `null`. */
export function markerAnchor(body: string): string | null {
  return FINDING_MARKER.exec(body)?.[1] ?? null;
}

/** The anchor in the marker of the discussion's first note, or `null`. */
export function discussionAnchor(discussion: HostDiscussion): string | null {
  const first = discussion.notes[0];
  return first ? markerAnchor(first.body) : null;
}

/** The severity in the marker of `body`, or `null` when the marker has none
 * or a value that is not a severity. */
export function markerSeverity(body: string): Severity | null {
  const value = FINDING_MARKER.exec(body)?.[2];
  return value !== undefined && Object.hasOwn(SEVERITY_RANK, value) ? (value as Severity) : null;
}

/** The severity that the tool recorded last in `discussion`: the severity in
 * the marker of the newest note that has one. `null` when no note has one, as
 * for a discussion that an older version started. */
export function recordedSeverity(discussion: HostDiscussion): Severity | null {
  for (const note of [...discussion.notes].reverse()) {
    const severity = markerSeverity(note.body);
    if (severity !== null) return severity;
  }
  return null;
}

/** This tool's general comment on files too large to review. */
export interface UnreviewedNote {
  id: number;
  body: string;
}

/** The comment on files too large to review, when `discussion` is one: a
 * discussion with no position whose first note starts with the marker. */
export function unreviewedNoteOf(discussion: HostDiscussion): UnreviewedNote | null {
  const first = discussion.notes[0];
  if (discussion.position !== null || first === undefined || !first.body.startsWith(UNREVIEWED_MARKER)) return null;
  return { id: first.id, body: first.body };
}

/** The discussion as the review agent sees it: the marker is stripped from
 * each note, and a discussion with no note is left out (`null`). */
export function toReviewDiscussion(discussion: HostDiscussion): ReviewDiscussion | null {
  if (discussion.notes.length === 0) return null;
  return {
    id: discussion.id,
    file: discussion.position?.file ?? null,
    line: discussion.position?.line ?? null,
    positionCommit: discussion.position?.commit ?? null,
    resolved: discussion.resolved,
    fromThisTool: isFromThisTool(discussion),
    anchor: discussionAnchor(discussion),
    notes: discussion.notes.map((note) => ({
      author: note.author,
      fromThisTool: hasMarker(note.body),
      body: stripMarker(note.body),
    })),
  };
}
