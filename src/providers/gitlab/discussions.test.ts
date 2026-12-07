import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GitLabDiscussion } from './client.ts';
import { resolvedByThisTool } from '../../core/publish/discussion.ts';
import { toHostDiscussion } from './discussions.ts';

function note(overrides: Partial<GitLabDiscussion['notes'][number]> = {}): GitLabDiscussion['notes'][number] {
  return {
    id: 1,
    author: 'alice',
    body: 'x',
    system: false,
    resolvable: true,
    resolved: false,
    resolvedBy: null,
    ...overrides,
  };
}

test('toHostDiscussion maps the position and keeps the note ids', () => {
  const host = toHostDiscussion({
    id: 'd1',
    position: { newPath: 'a.ts', newLine: 12, headSha: 'h1' },
    notes: [note({ id: 7 })],
  });
  assert.deepEqual(host, {
    id: 'd1',
    position: { file: 'a.ts', line: 12, commit: 'h1' },
    resolved: false,
    resolvedBy: null,
    notes: [{ id: 7, author: 'alice', body: 'x' }],
  });
});

test('toHostDiscussion takes the resolver from the earliest resolvable note that names one', () => {
  const host = toHostDiscussion({
    id: 'd1',
    position: null,
    notes: [
      note({ id: 1, resolved: true, resolvedBy: null }),
      note({ id: 2, resolved: true, resolvedBy: 'alice' }),
      note({ id: 3, resolved: true, resolvedBy: 'bob' }),
    ],
  });
  assert.equal(host.resolved, true);
  assert.equal(host.resolvedBy, 'alice');
});

test('a discussion that a person resolved is not read as resolved by this tool after a later reply of this tool', () => {
  const marker = '<!-- pi-code-review anchor=a5686bf788fe5ebf severity=high -->';
  const host = toHostDiscussion({
    id: 'd1',
    position: null,
    notes: [
      note({ id: 1, author: 'ocr-bot', body: 'x', resolved: true, resolvedBy: 'leo' }),
      note({ id: 2, author: 'leo', body: 'Not now.', resolved: true, resolvedBy: 'leo' }),
      // GitLab marks a reply in a resolved thread as resolved by the account that posts it.
      note({ id: 3, author: 'bot', body: marker, resolved: true, resolvedBy: 'bot' }),
    ],
  });
  assert.equal(host.resolvedBy, 'leo');
  assert.equal(resolvedByThisTool(host), false);
});

test('a discussion that this tool resolved after a person resolved it before is read as resolved by this tool', () => {
  const marker = '<!-- pi-code-review anchor=a5686bf788fe5ebf severity=high -->';
  const host = toHostDiscussion({
    id: 'd1',
    position: null,
    notes: [
      note({ id: 1, author: 'bot', body: marker, resolved: true, resolvedBy: 'bot' }),
      note({ id: 2, author: 'leo', body: 'Not now.', resolved: true, resolvedBy: 'bot' }),
    ],
  });
  assert.equal(host.resolvedBy, 'bot');
  assert.equal(resolvedByThisTool(host), true);
});

test('toHostDiscussion gives no resolver for an open discussion', () => {
  const host = toHostDiscussion({
    id: 'd1',
    position: null,
    notes: [note({ id: 1, resolved: true, resolvedBy: 'alice' }), note({ id: 2, resolved: false })],
  });
  assert.equal(host.resolved, false);
  assert.equal(host.resolvedBy, null);
});

test('toHostDiscussion leaves out system notes', () => {
  const host = toHostDiscussion({
    id: 'd1',
    position: null,
    notes: [note({ id: 1, system: true, body: 'added 1 commit' }), note({ id: 2, body: 'Real.' })],
  });
  assert.deepEqual(
    host.notes.map((n) => n.id),
    [2],
  );
});

test('toHostDiscussion is resolved only when every resolvable user note is resolved', () => {
  const position = { newPath: 'a.ts', newLine: 1, headSha: 'h' };
  assert.equal(
    toHostDiscussion({ id: 'a', position, notes: [note({ resolved: true }), note({ resolved: true })] }).resolved,
    true,
  );
  assert.equal(
    toHostDiscussion({ id: 'b', position, notes: [note({ resolved: true }), note({ resolved: false })] }).resolved,
    false,
  );
  // A system note does not count, even when it is resolvable.
  assert.equal(
    toHostDiscussion({ id: 'c', position, notes: [note({ resolved: true }), note({ system: true, resolved: false })] })
      .resolved,
    true,
  );
});

test('toHostDiscussion: a general comment that cannot be resolved is open', () => {
  const host = toHostDiscussion({ id: 'g', position: null, notes: [note({ resolvable: false })] });
  assert.equal(host.position, null);
  assert.equal(host.resolved, false);
});
