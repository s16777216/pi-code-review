import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import type { ReviewContext } from '../types.ts';
import { AgentReviewEngine, MAX_MODEL_REQUESTS } from './engine.ts';
import { logicOnly, perFocus } from './fauxFocus.ts';
import { ReviewFailureError } from './findings.ts';
import { memoryWorkspace } from '../workspace/memoryWorkspace.ts';

// Tests for `limit-agent-runs`: one agent run makes at most `MAX_MODEL_REQUESTS` model requests.

const LOGIC = 0;
const FINDING = { file: 'a.ts', line: 1, severity: 'low', summary: 'One.' };

/** A `submit_review` call whose arguments the agent loop rejects before the tool runs, so no
 * count of the tools sees it. */
const rejectedSubmit = () =>
  fauxAssistantMessage([fauxToolCall('submit_review', { findings: 'not a list' } as never)], { stopReason: 'toolUse' });

const goodSubmit = () =>
  fauxAssistantMessage([fauxToolCall('submit_review', { findings: [FINDING], resolved: [] } as never)], {
    stopReason: 'toolUse',
  });

function files(paths: string[]): ReviewContext {
  const lines = ['+one', '+two', '+three', '+four', '+five'];
  return {
    title: 'Small change',
    description: '',
    changedFiles: paths.map((path) => ({
      oldPath: path,
      newPath: path,
      hunks: ['@@ -0,0 +1,5 @@', ...lines].join('\n'),
    })),
    listDiscussions: async () => [],
    workspace: memoryWorkspace(async () => 'content'),
  };
}

function recordingLogger() {
  const warnings: Record<string, unknown>[] = [];
  const logger = {
    debug() {},
    info() {},
    warn: (o: Record<string, unknown>) => warnings.push(o),
    error() {},
  } as unknown as import('../../logger.ts').Logger;
  return { logger, warnings };
}

/** A script of `count` responses that counts the requests it answers. */
function counted(count: number, response: () => ReturnType<typeof rejectedSubmit>, last = response) {
  const seen = { requests: 0 };
  const steps = Array.from({ length: count }, (_, index) => () => {
    seen.requests += 1;
    return index === count - 1 ? last() : response();
  });
  return { seen, steps };
}

function engineFor(faux: ReturnType<typeof fauxProvider>, logger?: import('../../logger.ts').Logger) {
  const waits: number[] = [];
  const engine = new AgentReviewEngine({
    provider: faux.provider,
    model: faux.getModel(),
    apiKey: 'k',
    ...(logger === undefined ? {} : { logger }),
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  return { engine, waits };
}

test('a run whose calls the agent loop rejects ends at the request limit and fails', async () => {
  const faux = fauxProvider();
  const { seen, steps } = counted(MAX_MODEL_REQUESTS + 20, rejectedSubmit);
  logicOnly(faux, steps);
  const { logger, warnings } = recordingLogger();
  const { engine } = engineFor(faux, logger);

  const error = await engine.review(files(['a.ts'])).then(
    () => null,
    (caught: unknown) => caught,
  );

  assert.ok(error instanceof ReviewFailureError);
  assert.equal(error.category, 'model_failed');
  assert.match(error.message, new RegExp(`more than ${MAX_MODEL_REQUESTS} model requests`));
  assert.match(error.message, /logic correctness/);
  assert.ok(seen.requests <= MAX_MODEL_REQUESTS + 1, `the run made ${seen.requests} requests`);
  const lines = warnings.filter((line) => line.limit === MAX_MODEL_REQUESTS);
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.focus, 'logic correctness');
});

test('a run that makes exactly the limit of requests and then submits passes', async () => {
  const faux = fauxProvider();
  const { seen, steps } = counted(MAX_MODEL_REQUESTS, rejectedSubmit, goodSubmit);
  logicOnly(faux, steps);

  const { findings } = await engineFor(faux).engine.review(files(['a.ts']));

  assert.equal(seen.requests, MAX_MODEL_REQUESTS);
  assert.equal(findings.length, 1);
});

test('a run that stops at the request limit gets no second try', async () => {
  const faux = fauxProvider();
  const { seen, steps } = counted(3 * MAX_MODEL_REQUESTS, rejectedSubmit);
  logicOnly(faux, steps);
  const { logger, warnings } = recordingLogger();
  const { engine, waits } = engineFor(faux, logger);

  await engine.review(files(['a.ts'])).catch(() => {});

  assert.ok(seen.requests <= MAX_MODEL_REQUESTS + 1, `the engine made ${seen.requests} requests`);
  assert.deepEqual(waits, []);
  assert.equal(warnings.filter((line) => 'attempt' in line).length, 0);
});

test('a verifier run that reaches the request limit keeps the findings of its file and records a warning', async () => {
  const faux = fauxProvider();
  const { seen, steps } = counted(MAX_MODEL_REQUESTS + 20, () =>
    fauxAssistantMessage([fauxToolCall('submit_verdicts', { verdicts: 'not a list' } as never)], {
      stopReason: 'toolUse',
    }),
  );
  perFocus(faux, { [LOGIC]: [goodSubmit()] }, undefined, steps);

  const { findings, warnings } = await engineFor(faux).engine.review(files(['a.ts']));

  assert.equal(findings.length, 1);
  assert.deepEqual(warnings, [{ code: 'verification_failed', file: 'a.ts' }]);
  assert.ok(seen.requests <= MAX_MODEL_REQUESTS + 1, `the verifier made ${seen.requests} requests`);
});
