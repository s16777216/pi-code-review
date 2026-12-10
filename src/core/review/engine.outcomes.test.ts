import { memoryWorkspace } from '../workspace/memoryWorkspace.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { InMemoryTelemetryContext } from '@earendil-works/pi-telemetry';
import type { ReviewContext, ReviewDiscussion } from '../types.ts';
import { computeAnchor } from './anchor.ts';
import { AgentReviewEngine } from './engine.ts';
import { perFocus } from './fauxFocus.ts';
import { recordJudgment } from './telemetry.ts';

// Tests for `trace-finding-outcomes`: the events that record the outcome of
// each finding and discussion, with the anchor.

const LOGIC = 0;
const noSleep = async () => {};
const ONE = computeAnchor('a.ts', 'one');
const TWO = computeAnchor('a.ts', 'two');
const THREE = computeAnchor('a.ts', 'three');

function call(name: string, args: Record<string, unknown>) {
  return fauxAssistantMessage([fauxToolCall(name, args as never)], { stopReason: 'toolUse' });
}

const submitReview = (findings: Record<string, unknown>[] = []) => call('submit_review', { findings });
const submitVerdicts = (verdicts: Record<string, unknown>[]) => call('submit_verdicts', { verdicts });
const submitJudgments = (judgments: Record<string, unknown>[]) => call('submit_judgments', { judgments });
const submitDecisions = (findings: Record<string, unknown>[], declarations: Record<string, unknown>[] = []) =>
  call('submit_decisions', { findings, declarations });
const error = () => fauxAssistantMessage('', { stopReason: 'error', errorMessage: 'Request timed out.' });

const finding = (line: number) => ({ file: 'a.ts', line, severity: 'high', summary: `Problem on ${line}.` });

function discussion(id: string, text: string, extra: Partial<ReviewDiscussion> = {}): ReviewDiscussion {
  return {
    id,
    file: 'a.ts',
    line: 1,
    positionCommit: 'abc',
    resolved: false,
    fromThisTool: true,
    anchor: computeAnchor('a.ts', text),
    notes: [{ author: 'picr', fromThisTool: true, body: `Note of ${id}.` }],
    ...extra,
  };
}

function contextFor(discussions: ReviewDiscussion[] | { error: string } = []): ReviewContext & { lists: number } {
  const context = {
    lists: 0,
    title: 'Small change',
    description: '',
    changedFiles: [
      { oldPath: 'a.ts', newPath: 'a.ts', hunks: ['@@ -0,0 +1,3 @@', '+one', '+two', '+three'].join('\n') },
    ],
    listDiscussions: async () => {
      context.lists += 1;
      return discussions;
    },
    workspace: memoryWorkspace(async () => {
      return 'one\ntwo\nthree';
    }),
  };
  return context;
}

/** Runs the review under a root span of an in-memory context. A review that
 * fails gives its error and the spans. */
async function traced(faux: ReturnType<typeof fauxProvider>, context: ReviewContext) {
  const memory = new InMemoryTelemetryContext();
  let failure: unknown;
  const result = await memory
    .startSpan({ name: 'review' }, (span) =>
      new AgentReviewEngine({
        provider: faux.provider,
        model: faux.getModel(),
        apiKey: 'k',
        sleep: noSleep,
        telemetry: span,
      }).review(context),
    )
    .catch((caught: unknown) => {
      failure = caught;
      return undefined;
    });
  const spans = memory.getSpans();
  const root = spans.find((span) => span.name === 'review')!;
  const step = (name: string) => spans.find((span) => span.name === `picr.step.${name}`);
  const events = (
    span: { events: readonly { name: string; attributes: Record<string, unknown> }[] } | undefined,
    name: string,
  ) => (span?.events ?? []).filter((event) => event.name === name).map((event) => event.attributes);
  return { result, failure, root, step, events };
}

test('the root span has one state event for each discussion of this tool with an anchor, with counts and no text', async () => {
  const faux = fauxProvider();
  perFocus(faux, {});
  const open = discussion('d1', 'one');
  const answered = discussion('d2', 'two', {
    resolved: true,
    notes: [
      { author: 'picr', fromThisTool: true, body: 'Note of d2.' },
      { author: 'sam', fromThisTool: false, body: 'This is intended.' },
    ],
  });
  const person = discussion('d3', 'three', {
    fromThisTool: false,
    anchor: null,
    notes: [{ author: 'sam', fromThisTool: false, body: 'A question.' }],
  });
  const noAnchor = discussion('d4', 'one', { anchor: null });

  const { root, events } = await traced(faux, contextFor([open, answered, person, noAnchor]));

  assert.deepEqual(events(root, 'picr.discussion.state'), [
    {
      'picr.discussion_id': 'd1',
      'picr.anchor': ONE,
      'picr.file': 'a.ts',
      'picr.line': 1,
      'picr.resolved': false,
      'picr.person_notes': 0,
      'picr.last_note_from_this_tool': true,
    },
    {
      'picr.discussion_id': 'd2',
      'picr.anchor': TWO,
      'picr.file': 'a.ts',
      'picr.line': 1,
      'picr.resolved': true,
      'picr.person_notes': 1,
      'picr.last_note_from_this_tool': false,
    },
  ]);
  assert.doesNotMatch(JSON.stringify(root.events), /This is intended|Note of d/);
});

test('a list error gives no state event, and the run lists the discussions one time', async () => {
  const faux = fauxProvider();
  perFocus(faux, { [LOGIC]: [submitReview([finding(1)])] });
  const context = contextFor({ error: 'Failed to list discussions: 500' });

  const { result, root, events } = await traced(faux, context);

  assert.deepEqual(events(root, 'picr.discussion.state'), []);
  assert.equal(result?.findings.length, 1);
  assert.equal(context.lists, 1);
});

test('a run with discussions lists them one time for the snapshot and the steps', async () => {
  const faux = fauxProvider();
  perFocus(faux, { [LOGIC]: [submitReview([finding(2)])] });
  const context = contextFor([discussion('d1', 'one')]);

  await traced(faux, context);

  assert.equal(context.lists, 1);
});

test('the root span has one finding event for each finding of the result, with its anchor', async () => {
  const faux = fauxProvider();
  perFocus(faux, { [LOGIC]: [submitReview([finding(1), { ...finding(2), endLine: 3 }])] });

  const { root, events } = await traced(faux, contextFor());

  assert.deepEqual(events(root, 'picr.finding'), [
    {
      'picr.anchor': ONE,
      'picr.file': 'a.ts',
      'picr.line': 1,
      'picr.summary': 'Problem on 1.',
      'picr.severity': 'high',
      'picr.confidence': 'low',
    },
    {
      'picr.anchor': TWO,
      'picr.file': 'a.ts',
      'picr.line': 2,
      'picr.summary': 'Problem on 2.',
      'picr.end_line': 3,
      'picr.severity': 'high',
      'picr.confidence': 'low',
    },
  ]);
});

test('a review that fails has no finding event', async () => {
  const faux = fauxProvider();
  perFocus(faux, { [LOGIC]: Array.from({ length: 10 }, error) });

  const { failure, root, events } = await traced(faux, contextFor());

  assert.ok(failure instanceof Error);
  assert.deepEqual(events(root, 'picr.finding'), []);
});

test('the verification step has one verdict event for each finding, with the anchor', async () => {
  const faux = fauxProvider();
  perFocus(faux, { [LOGIC]: [submitReview([finding(1), finding(2)])] }, undefined, [
    submitVerdicts([
      { number: 1, verdict: 'confirmed', severity: 'high', reason: 'Line 1.' },
      { number: 2, verdict: 'rejected', severity: 'high', reason: 'Line 2.' },
    ]),
  ]);

  const { step, events } = await traced(faux, contextFor());

  assert.deepEqual(events(step('verification'), 'picr.finding.verdict'), [
    {
      'picr.anchor': ONE,
      'picr.file': 'a.ts',
      'picr.line': 1,
      'picr.summary': 'Problem on 1.',
      'picr.verdict': 'confirmed',
      'picr.reason': 'Line 1.',
    },
    {
      'picr.anchor': TWO,
      'picr.file': 'a.ts',
      'picr.line': 2,
      'picr.summary': 'Problem on 2.',
      'picr.verdict': 'rejected',
      'picr.reason': 'Line 2.',
    },
  ]);
});

test('two findings on one range have the same anchor and each verdict event holds its own summary', async () => {
  const faux = fauxProvider();
  perFocus(
    faux,
    {
      [LOGIC]: [
        submitReview([
          { ...finding(1), endLine: 3, summary: 'First.' },
          { ...finding(1), endLine: 3, summary: 'Second.' },
        ]),
      ],
    },
    [call('submit_groups', { groups: [[1], [2]] })],
    [
      submitVerdicts([
        { number: 1, verdict: 'confirmed', severity: 'high', reason: 'One.' },
        { number: 2, verdict: 'confirmed', severity: 'high', reason: 'Two.' },
      ]),
    ],
  );

  const { step, events } = await traced(faux, contextFor());

  const verdicts = events(step('verification'), 'picr.finding.verdict');
  assert.deepEqual(
    verdicts.map((event) => [event['picr.anchor'], event['picr.summary']]),
    [
      [ONE, 'First.'],
      [ONE, 'Second.'],
    ],
  );
});

test('a failed verification of a file gives no verdict event', async () => {
  const faux = fauxProvider();
  perFocus(faux, { [LOGIC]: [submitReview([finding(1)])] }, undefined, Array.from({ length: 10 }, error));

  const { step, events } = await traced(faux, contextFor());

  assert.deepEqual(events(step('verification'), 'picr.finding.verdict'), []);
});

test('the judgment step has one event for each judgment, with the discussion ID, the anchor, and the reason', async () => {
  const faux = fauxProvider();
  perFocus(faux, {}, undefined, undefined, [
    submitJudgments([
      { number: 1, judgment: 'fixed', reason: 'Fixed.' },
      { number: 2, judgment: 'not_fixed', reason: 'Still there.' },
      { number: 3, judgment: 'uncertain', reason: 'Not known.' },
    ]),
  ]);

  const { step, events } = await traced(
    faux,
    contextFor([discussion('d1', 'one'), discussion('d2', 'two'), discussion('d3', 'three')]),
  );

  const judgment = (id: string, anchor: string, value: string, reason: string) => ({
    'picr.discussion_id': id,
    'picr.anchor': anchor,
    'picr.file': 'a.ts',
    'picr.line': 1,
    'picr.judgment': value,
    'picr.reason': reason,
  });
  assert.deepEqual(events(step('discussion_judgment'), 'picr.discussion.judgment'), [
    judgment('d1', ONE, 'fixed', 'Fixed.'),
    judgment('d2', TWO, 'not_fixed', 'Still there.'),
    judgment('d3', THREE, 'uncertain', 'Not known.'),
  ]);
});

test('the verify agent step has one event for each decision on a finding and on a declaration', async () => {
  const faux = fauxProvider();
  perFocus(
    faux,
    { [LOGIC]: [submitReview([finding(2), finding(3)])] },
    [call('submit_groups', { groups: [[1], [2]] })],
    undefined,
    [
      submitJudgments([
        { number: 1, judgment: 'fixed', reason: 'Fixed.' },
        { number: 2, judgment: 'fixed', reason: 'Fixed.' },
      ]),
    ],
    [
      submitDecisions(
        [
          { number: 1, decision: 'drop', reason: 'A person explained it.' },
          { number: 2, decision: 'keep', relatesTo: 2, reason: 'The same problem.' },
        ],
        [
          { number: 1, decision: 'resolve', reason: 'The code is fixed.' },
          { number: 2, decision: 'keep_open', reason: 'The problem is still there.' },
        ],
      ),
    ],
  );

  const { step, events } = await traced(faux, contextFor([discussion('d1', 'one'), discussion('d2', 'two')]));

  const span = step('verify_agent');
  assert.deepEqual(events(span, 'picr.verify_agent.finding'), [
    {
      'picr.anchor': TWO,
      'picr.file': 'a.ts',
      'picr.line': 2,
      'picr.summary': 'Problem on 2.',
      'picr.decision': 'drop',
      'picr.reason': 'A person explained it.',
    },
    {
      'picr.anchor': THREE,
      'picr.file': 'a.ts',
      'picr.line': 3,
      'picr.summary': 'Problem on 3.',
      'picr.decision': 'keep',
      'picr.relates_to': 'd2',
      'picr.reason': 'The same problem.',
    },
  ]);
  assert.deepEqual(events(span, 'picr.verify_agent.declaration'), [
    {
      'picr.discussion_id': 'd1',
      'picr.anchor': ONE,
      'picr.decision': 'resolve',
      'picr.reason': 'The code is fixed.',
    },
    {
      'picr.discussion_id': 'd2',
      'picr.anchor': TWO,
      'picr.decision': 'keep_open',
      'picr.reason': 'The problem is still there.',
    },
  ]);
});

test('a failed verify agent run of a file gives no decision event', async () => {
  const faux = fauxProvider();
  perFocus(
    faux,
    { [LOGIC]: [submitReview([finding(2)])] },
    undefined,
    undefined,
    undefined,
    Array.from({ length: 10 }, error),
  );

  const { step, events } = await traced(faux, contextFor([discussion('d1', 'one')]));

  const span = step('verify_agent');
  assert.ok(span);
  assert.deepEqual(events(span, 'picr.verify_agent.finding'), []);
  assert.deepEqual(events(span, 'picr.verify_agent.declaration'), []);
});

test('a long reason is cut at the limit, with the mark and the full length', async () => {
  const memory = new InMemoryTelemetryContext();
  await memory.startSpan({ name: 'run' }, (span) =>
    recordJudgment(span, discussion('d1', 'one'), 'fixed', 'x'.repeat(100_001)),
  );
  const [event] = memory.getSpans()[0]!.events;
  assert.equal(String(event!.attributes['picr.reason']).length, 100_000);
  assert.equal(event!.attributes['picr.reason.truncated'], true);
  assert.equal(event!.attributes['picr.reason.length'], 100_001);
});
