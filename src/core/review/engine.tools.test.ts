import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getCurrentTools,
  type FauxResponseStep,
} from '@earendil-works/pi-ai';
import type { ReviewContext } from '../types.ts';
import { memoryWorkspace } from '../workspace/memoryWorkspace.ts';
import { AgentReviewEngine } from './engine.ts';
import { logicOnly } from './fauxFocus.ts';

test('a review agent run has the four code tools and the submit tool', async () => {
  const faux = fauxProvider();
  let names: string[] = [];
  const step: FauxResponseStep = (context) => {
    names = getCurrentTools(context.messages).map((tool) => tool.name);
    return fauxAssistantMessage([fauxToolCall('submit_review', { findings: [] } as never)], { stopReason: 'toolUse' });
  };
  logicOnly(faux, [step]);
  const context: ReviewContext = {
    title: 't',
    description: 'd',
    changedFiles: [{ oldPath: 'a.ts', newPath: 'a.ts', hunks: '@@ -1,1 +1,1 @@\n-old\n+new' }],
    workspace: memoryWorkspace({ 'a.ts': 'new\n' }),
    listDiscussions: async () => [],
  };

  await new AgentReviewEngine({ provider: faux.provider, model: faux.getModel(), apiKey: 'k' }).review(context);

  assert.deepEqual(names, ['read', 'grep', 'find', 'ls', 'submit_review']);
});
