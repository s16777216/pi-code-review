import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSubmitReviewTool, MAX_SUBMIT_ATTEMPTS } from './agent.ts';
import type { ParsedReviewOutput } from './findings.ts';

function textOf(result: { content: unknown[] }): string {
  return (result.content[0] as { text: string }).text;
}

function submissions(): { onSubmit: (output: ParsedReviewOutput) => void; calls: ParsedReviewOutput[] } {
  const calls: ParsedReviewOutput[] = [];
  return { onSubmit: (output) => calls.push(output), calls };
}

test('submit_review ignores a resolved array, keeps the findings, and reports terminate: true', async () => {
  const { onSubmit, calls } = submissions();
  const tool = createSubmitReviewTool(onSubmit);

  const result = await tool.execute('call-1', {
    findings: [{ file: 'a.ts', line: 1, severity: 'high', summary: 'Real bug.' }],
    resolved: [{ discussionId: 'd1', reason: 'Fixed.' }],
  } as never);

  assert.equal(result.isError, undefined);
  assert.equal(result.terminate, true);
  assert.deepEqual(calls, [{ findings: [{ file: 'a.ts', line: 1, severity: 'high', summary: 'Real bug.' }] }]);
});

test('submit_review rejects a call with one invalid finding and keeps none of it', async () => {
  const { onSubmit, calls } = submissions();
  const tool = createSubmitReviewTool(onSubmit);

  const result = await tool.execute('call-1', {
    findings: [
      { file: 'a.ts', line: 1, severity: 'high', summary: 'Good.' },
      { file: 'a.ts', line: 2, severity: 'severe' as never, summary: 'Bad severity.' },
    ],
  });

  assert.equal(result.isError, true);
  assert.match(textOf(result), /invalid "severity"/);
  assert.equal(calls.length, 0);
});

/** The properties of a tool's JSON Schema object. */
function propertiesOf(parameters: object): Record<string, unknown> {
  return (parameters as { properties: Record<string, unknown> }).properties;
}

test('the parameters of submit_review have only findings', () => {
  const tool = createSubmitReviewTool(() => {});
  assert.deepEqual(Object.keys(propertiesOf(tool.parameters)), ['findings']);
});

test('submit_review accepts a corrected second call after a rejected first call', async () => {
  const { onSubmit, calls } = submissions();
  const tool = createSubmitReviewTool(onSubmit);

  const first = await tool.execute('call-1', {
    findings: [{ file: 'a.ts', line: 1, severity: 'severe' as never, summary: 'Bad.' }],
  });
  const second = await tool.execute('call-2', {
    findings: [{ file: 'a.ts', line: 1, severity: 'low', summary: 'Fixed call.' }],
  });

  assert.equal(first.isError, true);
  assert.equal(second.isError, undefined);
  assert.equal(second.terminate, true);
  assert.deepEqual(calls, [{ findings: [{ file: 'a.ts', line: 1, severity: 'low', summary: 'Fixed call.' }] }]);
});

test('submit_review ends the run on the attempt-limit-th invalid call', async () => {
  const { onSubmit, calls } = submissions();
  const tool = createSubmitReviewTool(onSubmit);
  const badCall = { findings: [{ file: 'a.ts', line: 1, severity: 'severe' as never, summary: 'Bad.' }] };

  let last: Awaited<ReturnType<typeof tool.execute>> | undefined;
  for (let i = 1; i <= MAX_SUBMIT_ATTEMPTS; i += 1) {
    last = await tool.execute(`call-${i}`, badCall);
  }

  assert.equal(last!.isError, true);
  assert.equal(last!.terminate, true);
  assert.match(textOf(last!), new RegExp(`at most ${MAX_SUBMIT_ATTEMPTS} times`));
  assert.equal(calls.length, 0);
});

test('submit_review ignores a relatesTo of a finding, and the kept finding has none', async () => {
  const { onSubmit, calls } = submissions();
  const tool = createSubmitReviewTool(onSubmit);

  const result = await tool.execute('call-1', {
    findings: [{ file: 'a.ts', line: 1, severity: 'high', summary: 'Real bug.', relatesTo: 'd1' }],
  } as never);

  assert.equal(result.isError, undefined);
  assert.deepEqual(calls, [{ findings: [{ file: 'a.ts', line: 1, severity: 'high', summary: 'Real bug.' }] }]);
});

test('the findings of submit_review have no relatesTo field', () => {
  const tool = createSubmitReviewTool(() => {});
  const finding = (propertiesOf(tool.parameters).findings as { items: { properties: object } }).items;
  assert.deepEqual(Object.keys(finding.properties).sort(), ['endLine', 'file', 'line', 'severity', 'summary']);
});

test('submit_review keeps the endLine of a range finding', async () => {
  const { onSubmit, calls } = submissions();
  const tool = createSubmitReviewTool(onSubmit);

  await tool.execute('call-1', {
    findings: [{ file: 'a.ts', line: 562, endLine: 600, severity: 'high', summary: 'Race.' }],
  });

  assert.deepEqual(calls, [
    { findings: [{ file: 'a.ts', line: 562, endLine: 600, severity: 'high', summary: 'Race.' }] },
  ]);
});

test('submit_review rejects a call with an endLine before the line and keeps none of it', async () => {
  const { onSubmit, calls } = submissions();
  const tool = createSubmitReviewTool(onSubmit);

  const result = await tool.execute('call-1', {
    findings: [
      { file: 'a.ts', line: 1, severity: 'high', summary: 'Good.' },
      { file: 'a.ts', line: 30, endLine: 20, severity: 'high', summary: 'Bad range.' },
    ],
  });

  assert.equal(result.isError, true);
  assert.match(textOf(result), /index 1 .*"endLine"/);
  assert.equal(calls.length, 0);
});
