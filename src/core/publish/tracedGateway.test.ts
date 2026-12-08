import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryTelemetryContext } from '@earendil-works/pi-telemetry';
import type { DiscussionGateway } from '../ports.ts';
import { MARKER } from './marker.ts';
import { traceGateway } from './tracedGateway.ts';

// Tests for `trace-finding-outcomes`: the spans of the written discussions
// hold the anchor from the marker of the body.

const ANCHOR = '0123456789abcdef';

const gateway: DiscussionGateway = {
  list: async () => [],
  createDiscussion: async () => null,
  reply: async () => {},
  setResolved: async () => {},
  createNote: async () => {},
  updateNote: async () => {},
};

async function spansOf(write: (traced: DiscussionGateway) => Promise<unknown>) {
  const memory = new InMemoryTelemetryContext();
  await memory.startSpan({ name: 'picr.publish' }, (root) => write(traceGateway(gateway, root).gateway));
  return memory.getSpans().filter((span) => span.name !== 'picr.publish');
}

test('the span of a created discussion holds the anchor and the severity of the marker', async () => {
  const [span] = await spansOf((traced) =>
    traced.createDiscussion(
      { file: 'a.ts', line: 3 },
      `<!-- pi-code-review anchor=${ANCHOR} severity=high -->\n**[high]** Bug.`,
    ),
  );
  assert.equal(span!.name, 'picr.publish.create_discussion');
  assert.equal(span!.attributes['picr.anchor'], ANCHOR);
  assert.equal(span!.attributes['picr.severity'], 'high');
  assert.equal(span!.attributes['picr.file'], 'a.ts');
});

test('the span of a reply with a finding marker holds the anchor', async () => {
  const [span] = await spansOf((traced) =>
    traced.reply('d1', `<!-- pi-code-review anchor=${ANCHOR} severity=critical -->\nRaised.`),
  );
  assert.equal(span!.name, 'picr.publish.reply');
  assert.equal(span!.attributes['picr.discussion_id'], 'd1');
  assert.equal(span!.attributes['picr.anchor'], ANCHOR);
});

test('the span of a resolve reply has the discussion ID and no anchor', async () => {
  const [span] = await spansOf((traced) => traced.reply('d1', `${MARKER}\nThe problem is fixed.`));
  assert.equal(span!.attributes['picr.discussion_id'], 'd1');
  assert.equal('picr.anchor' in span!.attributes, false);
});

test('the span of a created discussion holds the discussion ID that the host gave', async () => {
  const memory = new InMemoryTelemetryContext();
  const created = await memory.startSpan({ name: 'picr.publish' }, (root) =>
    traceGateway({ ...gateway, createDiscussion: async () => 'd9' }, root).gateway.createDiscussion(
      { file: 'a.ts', line: 3 },
      'Body.',
    ),
  );
  const span = memory.getSpans().find((item) => item.name === 'picr.publish.create_discussion');
  assert.equal(created, 'd9');
  assert.equal(span!.attributes['picr.discussion_id'], 'd9');
});

test('the span of a created discussion has no discussion ID when the host gave none', async () => {
  const [span] = await spansOf((traced) => traced.createDiscussion({ file: 'a.ts', line: 3 }, 'Body.'));
  assert.equal('picr.discussion_id' in span!.attributes, false);
});
