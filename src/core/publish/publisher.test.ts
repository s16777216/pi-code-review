import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Finding } from '../types.ts';
import type { DiscussionGateway } from '../ports.ts';
import type { HostDiscussion } from './discussion.ts';
import { UNREVIEWED_MARKER } from './marker.ts';
import { Publisher, splitHeldBack } from './publisher.ts';

type Position = { file: string; line: number; endLine?: number };

class FakeGateway implements DiscussionGateway {
  calls: { body: string; position: Position }[] = [];
  replies: { discussionId: string; body: string }[] = [];
  resolvedChanges: { discussionId: string; resolved: boolean }[] = [];
  /** What `list` returns, or an error it throws. */
  existing: HostDiscussion[] | Error = [];
  failReopen = false;
  failReply = false;
  createdNotes: string[] = [];
  updatedNotes: { noteId: number; body: string }[] = [];
  failNote = false;

  constructor(private readonly failFor?: (position: Position) => boolean) {}

  async list(): Promise<HostDiscussion[]> {
    if (this.existing instanceof Error) throw this.existing;
    return this.existing;
  }

  async reply(discussionId: string, body: string): Promise<void> {
    if (this.failReply) throw new Error('500 reply failed');
    this.replies.push({ discussionId, body });
  }

  async setResolved(discussionId: string, resolved: boolean): Promise<void> {
    if (this.failReopen) throw new Error('403 Forbidden');
    this.resolvedChanges.push({ discussionId, resolved });
  }

  async createNote(body: string): Promise<void> {
    if (this.failNote) throw new Error('500 note failed');
    this.createdNotes.push(body);
  }

  async updateNote(noteId: number, body: string): Promise<void> {
    if (this.failNote) throw new Error('500 note failed');
    this.updatedNotes.push({ noteId, body });
  }

  async createDiscussion(position: Position, body: string): Promise<string | null> {
    this.calls.push({ body, position });
    if (this.failFor?.(position)) {
      throw new Error('simulated GitLab API failure');
    }
    return null;
  }
}

function findings(): Finding[] {
  return [
    { file: 'a.ts', line: 3, severity: 'high', summary: 'Bug A.' },
    { file: 'b.ts', line: 5, severity: 'low', summary: 'Bug B.' },
  ];
}

test('publish posts one discussion per finding at its file and line', async () => {
  const writer = new FakeGateway();
  const provider = new Publisher(writer);

  await provider.publish(findings());

  assert.equal(writer.calls.length, 2);
  assert.deepEqual(writer.calls[0]!.position, { file: 'a.ts', line: 3 });
  assert.match(writer.calls[0]!.body, /Bug A\./);
  assert.equal(writer.calls[0]!.body.startsWith('<!-- pi-code-review -->\n**Severity**: high'), true);
});

test('publish shows the confidence of a finding, and unknown when a finding has none', async () => {
  const writer = new FakeGateway();
  await new Publisher(writer).publish([
    { file: 'a.ts', line: 3, severity: 'high', summary: 'Bug A.', confidence: 'low' },
    { file: 'b.ts', line: 5, severity: 'low', summary: 'Bug B.' },
  ]);
  assert.match(writer.calls[0]!.body, /\*\*Confidence\*\*: low/);
  assert.match(writer.calls[1]!.body, /\*\*Confidence\*\*: unknown/);
});

test('publish isolates a failed discussion: the other finding still posts', async () => {
  const writer = new FakeGateway((position) => position.file === 'a.ts');
  const errors: Finding[] = [];
  const provider = new Publisher(writer, { onDiscussionError: (finding) => errors.push(finding) });

  await provider.publish(findings());

  assert.equal(writer.calls.length, 2); // both attempted
  assert.equal(errors.length, 1);
  assert.equal(errors[0]!.file, 'a.ts');
});

test('a failed discussion logs via the injected logger when no onDiscussionError override is given', async () => {
  const writer = new FakeGateway((position) => position.file === 'a.ts');
  const errorCalls: unknown[] = [];
  const fakeLogger = { error: (obj: unknown) => errorCalls.push(obj) } as unknown as import('../../logger.ts').Logger;
  const provider = new Publisher(writer, { logger: fakeLogger });

  await provider.publish(findings());

  assert.equal(errorCalls.length, 1);
  assert.deepEqual(errorCalls[0], { file: 'a.ts', line: 3, error: 'simulated GitLab API failure' });
});

const ANCHOR = '3f9a1c0b2d4e5f60';

/** The paragraph that the built-in finding template gives for `bugA` and `bugA2`
 * (the files in `src/template`). */
const BUG_A_PARAGRAPH = '**Severity**: high\n  \n**Confidence**: unknown\n  \n**Reason**: Bug A.\n\n---';
const NAMING_PARAGRAPH =
  '**Severity**: low\n  \n**Confidence**: unknown\n  \n**Reason**: Also a naming problem.\n\n---';

function existingDiscussion(
  id: string,
  options: {
    own: boolean;
    resolved: boolean;
    anchor?: string;
    newLine?: number;
    /** The severity in the marker of the first note. */
    severity?: string;
    /** Later notes: the body of each one. */
    later?: string[];
    /** Who resolved a resolved discussion. By default this tool (`bot`) for its own discussion, and a person otherwise. */
    resolvedBy?: string | null;
  },
): HostDiscussion {
  const defaultResolver = options.own ? 'bot' : 'alice';
  const marker = options.own
    ? options.anchor
      ? `<!-- pi-code-review anchor=${options.anchor}${options.severity ? ` severity=${options.severity}` : ''} -->\n`
      : '<!-- pi-code-review -->\n'
    : '';
  return {
    id,
    position: { file: 'a.ts', line: options.newLine ?? 3, commit: 'old-head' },
    resolved: options.resolved,
    resolvedBy: options.resolved ? (options.resolvedBy === undefined ? defaultResolver : options.resolvedBy) : null,
    notes: [
      { id: 1, author: options.own ? 'bot' : 'alice', body: `${marker}**[high]** Bug A.` },
      ...(options.later ?? []).map((body, index) => ({ id: index + 2, author: 'bot', body })),
    ],
  };
}

function recordingLogger(): {
  logger: import('../../logger.ts').Logger;
  warnings: Record<string, unknown>[];
  infos: Record<string, unknown>[];
  debugs: Record<string, unknown>[];
} {
  const warnings: Record<string, unknown>[] = [];
  const infos: Record<string, unknown>[] = [];
  const debugs: Record<string, unknown>[] = [];
  const logger = {
    warn: (obj: Record<string, unknown>) => warnings.push(obj),
    info: (obj: Record<string, unknown>) => infos.push(obj),
    debug: (obj: Record<string, unknown>) => debugs.push(obj),
    error: () => {},
  } as unknown as import('../../logger.ts').Logger;
  return { logger, warnings, infos, debugs };
}

const bugA: Finding = { file: 'a.ts', line: 3, severity: 'high', summary: 'Bug A.', anchor: ANCHOR };

test('publish writes the anchor into the marker', async () => {
  const writer = new FakeGateway();
  await new Publisher(writer).publish([bugA]);

  assert.equal(writer.calls[0]!.body, `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n${BUG_A_PARAGRAPH}`);
});

test('publish posts nothing for a finding that relates to an open discussion, and logs the skip count', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: false, resolved: false })];
  const { logger, infos } = recordingLogger();

  await new Publisher(writer, { logger }).publish([{ ...bugA, relatesTo: 'd1' }]);

  assert.equal(writer.calls.length, 0);
  assert.equal(writer.replies.length, 0);
  assert.deepEqual(infos, [{ skipped: 1 }]);
});

test('publish replies to and reopens a resolved discussion that a finding relates to', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true })];

  await new Publisher(writer).publish([{ ...bugA, relatesTo: 'd1' }]);

  assert.equal(writer.calls.length, 0);
  assert.deepEqual(writer.replies, [
    { discussionId: 'd1', body: `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n${BUG_A_PARAGRAPH}` },
  ]);
  assert.deepEqual(writer.resolvedChanges, [{ discussionId: 'd1', resolved: false }]);
});

test('publish keeps the reply and logs a warning when reopening fails', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true })];
  writer.failReopen = true;
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([{ ...bugA, relatesTo: 'd1' }]);

  assert.equal(writer.replies.length, 1);
  assert.deepEqual(warnings, [{ discussionId: 'd1', error: '403 Forbidden' }]);
});

test('publish creates a new discussion when relatesTo names a discussion that no longer exists', async () => {
  const writer = new FakeGateway();
  writer.existing = [];

  await new Publisher(writer).publish([{ ...bugA, relatesTo: 'gone' }]);

  assert.equal(writer.calls.length, 1);
});

test('publish skips a finding without relatesTo when an open discussion from this tool has the same anchor', async () => {
  const writer = new FakeGateway();
  // The old comment sits at line 10; the same code moved to line 3.
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR, newLine: 10 })];

  await new Publisher(writer).publish([bugA]);

  assert.equal(writer.calls.length, 0);
});

test('publish replies to and reopens a resolved discussion from this tool that has the same anchor', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR })];

  await new Publisher(writer).publish([bugA]);

  assert.equal(writer.calls.length, 0);
  assert.deepEqual(writer.replies, [
    { discussionId: 'd1', body: `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n${BUG_A_PARAGRAPH}` },
  ]);
  assert.deepEqual(writer.resolvedChanges, [{ discussionId: 'd1', resolved: false }]);
});

test('publish skips a finding when both an open and a resolved discussion from this tool have the same anchor', async () => {
  const writer = new FakeGateway();
  writer.existing = [
    existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR }),
    existingDiscussion('d2', { own: true, resolved: false, anchor: ANCHOR }),
  ];
  const { logger, infos } = recordingLogger();

  await new Publisher(writer, { logger }).publish([bugA]);

  assert.equal(writer.calls.length, 0);
  assert.equal(writer.replies.length, 0);
  assert.deepEqual(writer.resolvedChanges, []);
  assert.deepEqual(infos, [{ skipped: 1 }]);
});

test('publish replies in the last of two resolved discussions from this tool with the same anchor', async () => {
  const writer = new FakeGateway();
  writer.existing = [
    existingDiscussion('older', { own: true, resolved: true, anchor: ANCHOR }),
    existingDiscussion('newer', { own: true, resolved: true, anchor: ANCHOR }),
  ];

  await new Publisher(writer).publish([bugA]);

  assert.deepEqual(
    writer.replies.map((reply) => reply.discussionId),
    ['newer'],
  );
  assert.deepEqual(writer.resolvedChanges, [{ discussionId: 'newer', resolved: false }]);
});

// --- skip-person-resolved-discussions ---

test("publish skips a finding that relates to a person's discussion that a person resolved", async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: false, resolved: true })];
  const { logger, debugs } = recordingLogger();

  await new Publisher(writer, { logger }).publish([{ ...bugA, relatesTo: 'd1' }]);

  assert.equal(writer.calls.length, 0);
  assert.equal(writer.replies.length, 0);
  assert.deepEqual(writer.resolvedChanges, []);
  assert.deepEqual(debugs, [{ file: 'a.ts', line: 3, discussionId: 'd1' }]);
});

test('publish skips a finding that relates to a discussion of this tool that a person resolved', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR, resolvedBy: 'alice' })];

  await new Publisher(writer).publish([{ ...bugA, relatesTo: 'd1' }]);

  assert.equal(writer.calls.length, 0);
  assert.equal(writer.replies.length, 0);
  assert.deepEqual(writer.resolvedChanges, []);
});

test('publish skips a finding that relates to a resolved discussion with an unknown resolver', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR, resolvedBy: null })];

  await new Publisher(writer).publish([{ ...bugA, relatesTo: 'd1' }]);

  assert.equal(writer.calls.length, 0);
  assert.equal(writer.replies.length, 0);
  assert.deepEqual(writer.resolvedChanges, []);
});

test('publish skips a finding whose anchor matches a discussion of this tool that a person resolved', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR, resolvedBy: 'alice' })];

  await new Publisher(writer).publish([{ ...bugA, anchor: ANCHOR }]);

  assert.equal(writer.calls.length, 0);
  assert.equal(writer.replies.length, 0);
  assert.deepEqual(writer.resolvedChanges, []);
});

test('a person resolve wins over a discussion that this tool resolved with the same anchor', async () => {
  const writer = new FakeGateway();
  writer.existing = [
    existingDiscussion('by-person', { own: true, resolved: true, anchor: ANCHOR, resolvedBy: 'alice' }),
    existingDiscussion('by-tool', { own: true, resolved: true, anchor: ANCHOR }),
  ];

  await new Publisher(writer).publish([{ ...bugA, anchor: ANCHOR }]);

  assert.equal(writer.calls.length, 0);
  assert.equal(writer.replies.length, 0);
  assert.deepEqual(writer.resolvedChanges, []);
});

test("publish creates a new discussion when only a person's resolved discussion is on the same line", async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: false, resolved: true })];

  await new Publisher(writer).publish([bugA]);

  assert.equal(writer.calls.length, 1);
  assert.equal(writer.replies.length, 0);
});

test("publish creates a new discussion when a person's discussion is on the same line", async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: false, resolved: false })];

  await new Publisher(writer).publish([bugA]);

  assert.equal(writer.calls.length, 1);
});

test('publish creates a discussion for every finding and logs a warning when the discussions cannot be read', async () => {
  const writer = new FakeGateway();
  writer.existing = new Error('500 Internal Server Error');
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([
    { ...bugA, relatesTo: 'd1' },
    { file: 'b.ts', line: 5, severity: 'low', summary: 'Bug B.' },
  ]);

  assert.equal(writer.calls.length, 2);
  assert.deepEqual(warnings, [{ error: '500 Internal Server Error' }]);
});

const bugA2: Finding = { file: 'a.ts', line: 3, severity: 'low', summary: 'Also a naming problem.', anchor: ANCHOR };

test('publish merges two findings on the same line into one discussion and logs the merge', async () => {
  const writer = new FakeGateway();
  const { logger, infos } = recordingLogger();

  await new Publisher(writer, { logger }).publish([bugA, bugA2]);

  assert.equal(writer.calls.length, 1);
  assert.equal(writer.calls[0]!.position.line, 3);
  assert.equal(
    writer.calls[0]!.body,
    `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n${BUG_A_PARAGRAPH}\n\n${NAMING_PARAGRAPH}`,
  );
  assert.deepEqual(infos, [{ merged: 1 }]);
});

test('publish keeps findings file order inside a merged comment', async () => {
  const writer = new FakeGateway();

  await new Publisher(writer).publish([bugA2, bugA]);

  assert.match(
    writer.calls[0]!.body,
    /^<!-- [^\n]+ -->\n\*\*Severity\*\*: low\n {2}\n\*\*Confidence\*\*: unknown\n {2}\n\*\*Reason\*\*: Also a naming problem\.\n\n---\n\n\*\*Severity\*\*: high\n {2}\n\*\*Confidence\*\*: unknown\n {2}\n\*\*Reason\*\*: Bug A\.\n\n---$/,
  );
});

test('publish posts two discussions for two lines with the same text', async () => {
  const writer = new FakeGateway();
  // Same file and the same anchor (the same line text), but different lines.
  const elsewhere: Finding = { ...bugA2, line: 9 };

  await new Publisher(writer).publish([bugA, elsewhere]);

  assert.deepEqual(
    writer.calls.map((call) => call.position.line),
    [3, 9],
  );
});

test('publish does not merge findings on the same line number in different files', async () => {
  const writer = new FakeGateway();

  await new Publisher(writer).publish([
    { file: 'a.ts', line: 3, severity: 'low', summary: 'A.' },
    { file: 'b.ts', line: 3, severity: 'low', summary: 'B.' },
  ]);

  assert.equal(writer.calls.length, 2);
});

test('publish sends one reply and one reopen for two findings that reply to the same discussion', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR })];

  await new Publisher(writer).publish([
    { ...bugA, relatesTo: 'd1' },
    // No relatesTo, but the same anchor: the same target.
    { file: 'a.ts', line: 7, severity: 'low', summary: 'Second.', anchor: ANCHOR },
  ]);

  assert.equal(writer.calls.length, 0);
  assert.deepEqual(writer.replies, [
    {
      discussionId: 'd1',
      body: `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n${BUG_A_PARAGRAPH}\n\n**Severity**: low\n  \n**Confidence**: unknown\n  \n**Reason**: Second.\n\n---`,
    },
  ]);
  assert.deepEqual(writer.resolvedChanges, [{ discussionId: 'd1', resolved: false }]);
});

test('publish reports a failed merged discussion once for each finding in it', async () => {
  const writer = new FakeGateway(() => true);
  const errors: Finding[] = [];

  await new Publisher(writer, { onDiscussionError: (finding) => errors.push(finding) }).publish([bugA, bugA2]);

  assert.equal(writer.calls.length, 1);
  assert.deepEqual(
    errors.map((finding) => finding.summary),
    ['Bug A.', 'Also a naming problem.'],
  );
});

test('publish reports a failed merged reply once for each finding, and does not reopen', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR })];
  writer.failReply = true;
  const errors: Finding[] = [];

  await new Publisher(writer, { onDiscussionError: (finding) => errors.push(finding) }).publish([bugA, bugA2]);

  assert.equal(errors.length, 2);
  assert.deepEqual(writer.resolvedChanges, []);
});

const declaration = { discussionId: 'd1', reason: 'The loop now uses i < n.' };

test('publish replies with the reason and then resolves an open discussion from this tool declared fixed', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR })];

  await new Publisher(writer).publish([], [declaration]);

  assert.deepEqual(writer.replies, [
    { discussionId: 'd1', body: '<!-- pi-code-review -->\n**Resolved**: The loop now uses i < n.' },
  ]);
  assert.deepEqual(writer.resolvedChanges, [{ discussionId: 'd1', resolved: true }]);
});

test('publish makes no change when the declared discussion was resolved after the review', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR })];

  await new Publisher(writer).publish([], [declaration]);

  assert.equal(writer.replies.length, 0);
  assert.equal(writer.resolvedChanges.length, 0);
});

test('publish logs a warning when the declared discussion no longer exists', async () => {
  const writer = new FakeGateway();
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([], [declaration]);

  assert.deepEqual(warnings, [{ discussionId: 'd1', reason: 'discussion_not_found' }]);
  assert.equal(writer.replies.length, 0);
});

test("publish never resolves a person's discussion, and logs a warning", async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: false, resolved: false })];
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([], [declaration]);

  assert.deepEqual(warnings, [{ discussionId: 'd1', reason: 'not_from_this_tool' }]);
  assert.equal(writer.replies.length, 0);
  assert.equal(writer.resolvedChanges.length, 0);
});

test('publish keeps the reply and logs a warning when the resolve request fails', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR })];
  writer.failReopen = true;
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([], [declaration]);

  assert.equal(writer.replies.length, 1);
  assert.deepEqual(warnings, [{ discussionId: 'd1', error: '403 Forbidden' }]);
});

test('publish does not resolve when the reply fails', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR })];
  writer.failReply = true;
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([], [declaration]);

  assert.equal(writer.resolvedChanges.length, 0);
  assert.deepEqual(warnings, [{ discussionId: 'd1', error: '500 reply failed' }]);
});

test('publish resolves nothing when the discussions cannot be read', async () => {
  const writer = new FakeGateway();
  writer.existing = new Error('500 Internal Server Error');
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([], [declaration]);

  assert.equal(writer.replies.length, 0);
  assert.deepEqual(warnings.at(-1), { discussionId: 'd1', reason: 'discussions_unavailable' });
});

// --- Comment on files too large to review (`handle-omitted-diffs`) ---

const tooLarge = (path: string) => ({ path, reason: 'too_large' as const });

function unreviewedNoteDiscussion(id: string, noteId: number, body: string): HostDiscussion {
  return { id, position: null, resolved: false, resolvedBy: null, notes: [{ id: noteId, author: 'bot', body }] };
}

const oneFinding: Finding = { file: 'a.ts', line: 3, severity: 'low', summary: 'Bug A.' };
const PASSED_BODY = `${UNREVIEWED_MARKER}\n**Review passed:** No finding in the latest review. Every changed file was reviewed.`;

// A review with one finding: only the files left out decide the status comment.
async function publishUnreviewed(writer: FakeGateway, files: { path: string; reason: 'too_large' | 'generated' }[]) {
  const { logger, warnings } = recordingLogger();
  await new Publisher(writer, { logger }).publish([oneFinding], [], files);
  return warnings;
}

test('publish creates one comment that lists the files too large to review', async () => {
  const writer = new FakeGateway();

  await publishUnreviewed(writer, [
    tooLarge('big.js'),
    { path: 'yarn.lock', reason: 'generated' },
    tooLarge('huge.sql'),
  ]);

  assert.equal(writer.createdNotes.length, 1);
  const body = writer.createdNotes[0]!;
  assert.ok(body.startsWith(`${UNREVIEWED_MARKER}\n`));
  assert.match(body, /^- `big\.js`$/m);
  assert.match(body, /^- `huge\.sql`$/m);
  assert.doesNotMatch(body, /yarn\.lock/);
});

test('publish leaves the comment alone when its body is already the one it would write', async () => {
  const first = new FakeGateway();
  await publishUnreviewed(first, [tooLarge('big.js')]);
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 77, first.createdNotes[0]!)];

  await publishUnreviewed(writer, [tooLarge('big.js')]);

  assert.deepEqual(writer.createdNotes, []);
  assert.deepEqual(writer.updatedNotes, []);
});

test('publish updates the last such comment when the files too large change', async () => {
  const writer = new FakeGateway();
  writer.existing = [
    unreviewedNoteDiscussion('n1', 70, `${UNREVIEWED_MARKER}\nold`),
    unreviewedNoteDiscussion('n2', 71, `${UNREVIEWED_MARKER}\nolder edit`),
  ];

  await publishUnreviewed(writer, [tooLarge('other.js')]);

  assert.deepEqual(writer.createdNotes, []);
  assert.equal(writer.updatedNotes.length, 1);
  assert.equal(writer.updatedNotes[0]!.noteId, 71);
  assert.match(writer.updatedNotes[0]!.body, /`other\.js`/);
});

test('publish updates the comment to say every file was reviewed when no file is too large any more', async () => {
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 70, `${UNREVIEWED_MARKER}\n- \`big.js\``)];

  await publishUnreviewed(writer, []);

  assert.deepEqual(writer.updatedNotes, [
    { noteId: 70, body: `${UNREVIEWED_MARKER}\nEvery changed file was reviewed in the latest review.` },
  ]);
});

test('publish posts no comment when no file is too large and there is no comment yet', async () => {
  const writer = new FakeGateway();

  await publishUnreviewed(writer, [{ path: 'yarn.lock', reason: 'generated' }]);

  assert.deepEqual(writer.createdNotes, []);
  assert.deepEqual(writer.updatedNotes, []);
});

test('publish ignores a diff discussion or a comment without the marker', async () => {
  const writer = new FakeGateway();
  writer.existing = [
    unreviewedNoteDiscussion('person', 5, 'big.js was not reviewed, please check'),
    {
      ...unreviewedNoteDiscussion('diff', 6, `${UNREVIEWED_MARKER}\nx`),
      position: { file: 'a.ts', line: 1, commit: 'h' },
    },
  ];

  await publishUnreviewed(writer, [tooLarge('big.js')]);

  assert.equal(writer.createdNotes.length, 1);
  assert.deepEqual(writer.updatedNotes, []);
});

test('publish creates the comment when the discussions cannot be read', async () => {
  const writer = new FakeGateway();
  writer.existing = new Error('500');

  await publishUnreviewed(writer, [tooLarge('big.js')]);

  assert.equal(writer.createdNotes.length, 1);
});

test('publish logs a warning and goes on when the comment request fails', async () => {
  const writer = new FakeGateway();
  writer.failNote = true;

  const warnings = await publishUnreviewed(writer, [tooLarge('big.js')]);

  assert.deepEqual(warnings, [{ files: ['big.js'], error: '500 note failed' }]);
});

// --- output templates (`publish-output-templates`) ---

const TEMPLATES = {
  finding: '- ${severity}/${file}:${line} ${summary}',
  resolved: '已修正:${reason}',
  raised: '${previous} -> ${severity}: ${summary}',
};

test('publish fills the finding template for one finding', async () => {
  const writer = new FakeGateway();

  await new Publisher(writer, { templates: TEMPLATES }).publish([bugA]);

  assert.equal(writer.calls[0]!.body, `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n- high/a.ts:3 Bug A.`);
});

test('publish joins merged findings with a blank line, each from the finding template', async () => {
  const writer = new FakeGateway();

  await new Publisher(writer, { templates: { ...TEMPLATES, finding: '- ${summary}' } }).publish([bugA, bugA2]);

  assert.equal(writer.calls.length, 1);
  assert.equal(
    writer.calls[0]!.body,
    `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n- Bug A.\n\n- Also a naming problem.`,
  );
});

test('publish fills the finding template in a reply to a resolved discussion', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: true, anchor: ANCHOR })];

  await new Publisher(writer, { templates: { ...TEMPLATES, finding: '- ${summary}' } }).publish([bugA]);

  assert.deepEqual(writer.replies, [
    { discussionId: 'd1', body: `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n- Bug A.` },
  ]);
});

test('publish keeps the marker line that the program writes when a template holds a marker', async () => {
  const writer = new FakeGateway();
  const fake = '<!-- pi-code-review anchor=0000000000000000 -->';

  await new Publisher(writer, { templates: { ...TEMPLATES, finding: `${fake} \${summary}` } }).publish([bugA]);

  const [first, ...rest] = writer.calls[0]!.body.split('\n');
  assert.equal(first, `<!-- pi-code-review anchor=${ANCHOR} severity=high -->`);
  assert.equal(rest.join('\n'), `${fake} Bug A.`);
});

test('publish uses the resolved template for the reply to a declared discussion', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR })];

  await new Publisher(writer, { templates: TEMPLATES }).publish([], [declaration]);

  assert.deepEqual(writer.replies, [
    { discussionId: 'd1', body: '<!-- pi-code-review -->\n已修正:The loop now uses i < n.' },
  ]);
  assert.deepEqual(writer.resolvedChanges, [{ discussionId: 'd1', resolved: true }]);
});

// --- Review status comment (`harden-run-failures`) ---

async function publishStatus(
  writer: FakeGateway,
  status: Parameters<Publisher['publish']>[3],
  files: { path: string; reason: 'too_large' | 'generated' }[] = [],
  found: Finding[] = [],
) {
  const { logger, warnings } = recordingLogger();
  await new Publisher(writer, { logger }).publish(found, [], files, status);
  return warnings;
}

test('publish creates the status comment with the failure text when the review failed', async () => {
  const writer = new FakeGateway();

  await publishStatus(writer, { failed: { category: 'output_cut' }, warnings: [] });

  assert.equal(writer.createdNotes.length, 1);
  assert.ok(writer.createdNotes[0]!.startsWith(`${UNREVIEWED_MARKER}\n**Review failed:**`));
  assert.match(writer.createdNotes[0]!, /cut at the token limit/);
  assert.doesNotMatch(writer.createdNotes[0]!, /Every changed file was reviewed/);
  assert.equal(writer.calls.length, 0);
});

test('publish creates the status comment with the warning text and the sentence that every file was reviewed', async () => {
  const writer = new FakeGateway();

  await publishStatus(writer, { warnings: [{ code: 'deduplication_failed' }] });

  assert.equal(writer.createdNotes.length, 1);
  assert.match(writer.createdNotes[0]!, /removes duplicate findings/);
  assert.match(writer.createdNotes[0]!, /Every changed file was reviewed in the latest review\.$/);
});

test('publish lists both paths in one warning text for the verification warnings', async () => {
  const writer = new FakeGateway();

  await publishStatus(writer, {
    warnings: [
      { code: 'verification_failed', file: 'src/a.ts' },
      { code: 'verification_failed', file: 'src/b.ts' },
    ],
  });

  const body = writer.createdNotes[0]!;
  assert.equal((body.match(/The check of the findings failed/g) ?? []).length, 1);
  assert.match(body, /^- `src\/a\.ts`$/m);
  assert.match(body, /^- `src\/b\.ts`$/m);
});

test('publish updates the comment of an older run with a failure and creates no second comment', async () => {
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 70, `${UNREVIEWED_MARKER}\n- \`big.js\``)];

  await publishStatus(writer, { failed: { category: 'model_failed' }, warnings: [] });

  assert.deepEqual(writer.createdNotes, []);
  assert.equal(writer.updatedNotes.length, 1);
  assert.equal(writer.updatedNotes[0]!.noteId, 70);
  assert.match(writer.updatedNotes[0]!.body, /A model call failed after 3 tries/);
});

test('publish updates the failure comment to a clean status when the next review is clean and has a finding', async () => {
  const first = new FakeGateway();
  await publishStatus(first, { failed: { category: 'model_failed' }, warnings: [] });
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 70, first.createdNotes[0]!)];

  await publishStatus(writer, { warnings: [] }, [], [oneFinding]);

  assert.deepEqual(writer.updatedNotes, [
    { noteId: 70, body: `${UNREVIEWED_MARKER}\nEvery changed file was reviewed in the latest review.` },
  ]);
});

test('publish leaves the status comment alone when its body is already the one it would write', async () => {
  const first = new FakeGateway();
  await publishStatus(first, { failed: { category: 'other' }, warnings: [] });
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 70, first.createdNotes[0]!)];

  await publishStatus(writer, { failed: { category: 'other' }, warnings: [] });

  assert.deepEqual(writer.createdNotes, []);
  assert.deepEqual(writer.updatedNotes, []);
});

test('publish creates the passed comment for a clean review with no finding and no comment yet', async () => {
  const writer = new FakeGateway();

  await publishStatus(writer, { warnings: [] });

  assert.deepEqual(writer.createdNotes, [PASSED_BODY]);
  assert.deepEqual(writer.updatedNotes, []);
  assert.equal(writer.calls.length, 0);
});

test('publish creates the passed comment when only generated files are left out', async () => {
  const writer = new FakeGateway();

  await publishStatus(writer, { warnings: [] }, [{ path: 'yarn.lock', reason: 'generated' }]);

  assert.deepEqual(writer.createdNotes, [PASSED_BODY]);
});

test('publish leaves the passed comment alone on a second clean review', async () => {
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 70, PASSED_BODY)];

  await publishStatus(writer, { warnings: [] });

  assert.deepEqual(writer.createdNotes, []);
  assert.deepEqual(writer.updatedNotes, []);
});

test('publish updates the failure comment to the passed text when the next review has no finding', async () => {
  const first = new FakeGateway();
  await publishStatus(first, { failed: { category: 'model_failed' }, warnings: [] });
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 70, first.createdNotes[0]!)];

  await publishStatus(writer, { warnings: [] });

  assert.deepEqual(writer.createdNotes, []);
  assert.deepEqual(writer.updatedNotes, [{ noteId: 70, body: PASSED_BODY }]);
});

test('publish updates the passed comment to the closing sentence when a finding comes back', async () => {
  const writer = new FakeGateway();
  writer.existing = [unreviewedNoteDiscussion('n1', 70, PASSED_BODY)];

  await publishStatus(writer, { warnings: [] }, [], [oneFinding]);

  assert.deepEqual(writer.createdNotes, []);
  assert.deepEqual(writer.updatedNotes, [
    {
      noteId: 70,
      body: `${UNREVIEWED_MARKER}
Every changed file was reviewed in the latest review.`,
    },
  ]);
});

test('publish posts no status comment for a clean review with a finding and no comment yet', async () => {
  const writer = new FakeGateway();

  await publishStatus(writer, { warnings: [] }, [{ path: 'yarn.lock', reason: 'generated' }], [oneFinding]);

  assert.deepEqual(writer.createdNotes, []);
  assert.deepEqual(writer.updatedNotes, []);
});

test('publish does not create the passed comment when the discussions could not be read', async () => {
  const writer = new FakeGateway();
  writer.existing = new Error('500 list failed');

  await publishStatus(writer, { warnings: [] });

  assert.deepEqual(writer.createdNotes, []);
});

test('publish writes a warning and the files too large in one comment', async () => {
  const writer = new FakeGateway();

  await publishStatus(writer, { warnings: [{ code: 'deduplication_failed' }] }, [tooLarge('big.js')]);

  assert.equal(writer.createdNotes.length, 1);
  assert.match(writer.createdNotes[0]!, /Warning/);
  assert.match(writer.createdNotes[0]!, /Not reviewed/);
});

test('publish logs a warning and goes on when the status comment request fails', async () => {
  const writer = new FakeGateway();
  writer.failNote = true;

  const warnings = await publishStatus(writer, { failed: { category: 'other' }, warnings: [] });

  assert.equal(warnings.length, 1);
});

test('publish posts two discussions for two findings on one line with different end lines', async () => {
  const writer = new FakeGateway();

  await new Publisher(writer).publish([
    { ...bugA, endLine: 10 },
    { ...bugA2, endLine: 20 },
    { ...bugA2, summary: 'Same range.', endLine: 20 },
  ]);

  assert.deepEqual(
    writer.calls.map((call) => [call.position.line, call.position.endLine]),
    [
      [3, 10],
      [3, 20],
    ],
  );
});

test('publish passes no end line for a single-line finding', async () => {
  const writer = new FakeGateway();
  await new Publisher(writer).publish([bugA]);
  assert.equal('endLine' in writer.calls[0]!.position, false);
});

// --- reply when the severity is higher (`reply-raised-severity`) ---

const RAISED_TO_HIGH = '**Severity raised**: medium → high\n  \n**Reason**: Bug A.';

test('publish records the highest severity of a merged comment in the marker', async () => {
  const writer = new FakeGateway();
  const low: Finding = { ...bugA, severity: 'low', summary: 'Also a naming problem.' };

  await new Publisher(writer).publish([low, bugA]);

  assert.equal(writer.calls.length, 1);
  assert.ok(writer.calls[0]!.body.startsWith(`<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n`));
});

test('publish replies in an open discussion when the severity of a covered finding is higher', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR, severity: 'medium' })];

  await new Publisher(writer).publish([bugA]);

  assert.deepEqual(writer.replies, [
    { discussionId: 'd1', body: `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n${RAISED_TO_HIGH}` },
  ]);
  assert.equal(writer.calls.length, 0);
  assert.deepEqual(writer.resolvedChanges, []);
});

test('publish does not reply when the severity is the same or lower', async () => {
  for (const recorded of ['high', 'critical']) {
    const writer = new FakeGateway();
    writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR, severity: recorded })];

    await new Publisher(writer).publish([bugA]);

    assert.deepEqual(writer.replies, [], recorded);
    assert.equal(writer.calls.length, 0, recorded);
  }
});

test('publish does not reply again when a later reply of the tool already records the severity', async () => {
  const writer = new FakeGateway();
  writer.existing = [
    existingDiscussion('d1', {
      own: true,
      resolved: false,
      anchor: ANCHOR,
      severity: 'medium',
      later: [`<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n${RAISED_TO_HIGH}`],
    }),
  ];

  await new Publisher(writer).publish([bugA]);

  assert.deepEqual(writer.replies, []);
});

test('publish does not reply for a discussion without a recorded severity', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR })];

  await new Publisher(writer).publish([{ ...bugA, severity: 'critical' }]);

  assert.deepEqual(writer.replies, []);
  assert.equal(writer.calls.length, 0);
});

test('publish replies one time for the highest severity when two findings are covered by one discussion', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR, severity: 'low' })];
  const medium: Finding = { ...bugA, severity: 'medium', summary: 'Medium one.' };

  await new Publisher(writer).publish([medium, bugA]);

  assert.equal(writer.replies.length, 1);
  assert.match(writer.replies[0]!.body, /\*\*Severity raised\*\*: low → high/);
});

test('publish replies when a finding relates to an open discussion of the tool with a lower severity', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR, severity: 'low' })];

  await new Publisher(writer).publish([
    { file: 'a.ts', line: 3, severity: 'high', summary: 'Bug A.', relatesTo: 'd1' },
  ]);

  assert.equal(writer.replies.length, 1);
  assert.equal(writer.replies[0]!.discussionId, 'd1');
  // The finding has no anchor, so the marker of the reply holds the anchor of the discussion.
  assert.equal(
    writer.replies[0]!.body,
    `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n**Severity raised**: low → high\n  \n**Reason**: Bug A.`,
  );
});

test('publish does not reply in a discussion from a person', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: false, resolved: false })];

  await new Publisher(writer).publish([
    { file: 'a.ts', line: 3, severity: 'high', summary: 'Bug A.', relatesTo: 'd1' },
  ]);

  assert.deepEqual(writer.replies, []);
});

test('publish writes one warn line and goes on when the raised-severity reply fails', async () => {
  const writer = new FakeGateway();
  writer.failReply = true;
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR, severity: 'medium' })];
  const { logger, warnings } = recordingLogger();

  await new Publisher(writer, { logger }).publish([bugA]);

  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]!.discussionId, 'd1');
  assert.equal(warnings[0]!.previous, 'medium');
});

test('publish fills the raised-severity template', async () => {
  const writer = new FakeGateway();
  writer.existing = [existingDiscussion('d1', { own: true, resolved: false, anchor: ANCHOR, severity: 'medium' })];

  await new Publisher(writer, { templates: TEMPLATES }).publish([bugA]);

  assert.equal(
    writer.replies[0]!.body,
    `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\nmedium -> high: Bug A.`,
  );
});

test('splitHeldBack holds back the verdicts uncertain and unverified, and keeps the order of the rest', () => {
  const base = { file: 'a.ts', severity: 'high' as const };
  const findings: Finding[] = [
    { ...base, line: 1, summary: 'confirmed', verdict: 'confirmed' },
    { ...base, line: 2, summary: 'uncertain', verdict: 'uncertain' },
    { ...base, line: 3, summary: 'no verdict' },
    { ...base, line: 4, summary: 'unverified', verdict: 'unverified' },
    { ...base, line: 5, summary: 'confirmed again', verdict: 'confirmed' },
  ];

  const { publishable, heldBack } = splitHeldBack(findings);

  assert.deepEqual(
    publishable.map((finding) => finding.summary),
    ['confirmed', 'no verdict', 'confirmed again'],
  );
  assert.deepEqual(
    heldBack.map((finding) => finding.summary),
    ['uncertain', 'unverified'],
  );
});
