import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import {
  createCodeTools,
  MAX_FIND_PATHS,
  MAX_GREP_MATCHES,
  MAX_READ_CHARS,
  MAX_READ_LINES,
  MAX_TOOL_CALLS,
  numberLines,
} from './codeTools.ts';
import { memoryWorkspace } from './memoryWorkspace.ts';

type Run = (params: Record<string, unknown>) => Promise<{ text: string; isError: boolean }>;

function tools(files: Record<string, string>): Record<'read' | 'grep' | 'find' | 'ls', Run> {
  const all = createCodeTools(memoryWorkspace(files));
  const run = (name: string): Run => {
    const tool = all.find((candidate) => candidate.name === name) as AgentTool<never>;
    return async (params) => {
      const result = await tool.execute('call', params as never);
      const block = result.content[0];
      return { text: block?.type === 'text' ? block.text : '', isError: result.isError === true };
    };
  };
  return { read: run('read'), grep: run('grep'), find: run('find'), ls: run('ls') };
}

test('createCodeTools gives read, grep, find, and ls', () => {
  assert.deepEqual(
    createCodeTools(memoryWorkspace()).map((tool) => tool.name),
    ['read', 'grep', 'find', 'ls'],
  );
});

test('numberLines widens the gutter for a long file', () => {
  const lines = numberLines(['a', 'b'], 9_999, 12_000).split('\n');
  assert.equal(lines[0], ' 9999 | a');
  assert.equal(lines[1], '10000 | b');
});

test('read puts the line number and a bar in front of each line, also for a file the change did not touch', async () => {
  const { read } = tools({ 'lib/other.ts': 'one\ntwo\n' });
  const result = await read({ path: 'lib/other.ts' });
  assert.equal(result.isError, false);
  assert.equal(result.text, '   1 | one\n   2 | two');
});

test('read gives a part of a long file and the offset for the next call', async () => {
  const content = Array.from({ length: 3_000 }, (_, index) => `line ${index + 1}`).join('\n');
  const { read } = tools({ 'a.ts': content });
  const result = await read({ path: 'a.ts', offset: 500, limit: 50 });
  const rows = result.text.split('\n');
  assert.match(rows[0] as string, /^ 500 \| line 500$/);
  assert.match(rows[49] as string, /^ 549 \| line 549$/);
  assert.match(rows[50] as string, /Use offset=550 to continue/);
});

test('read cuts a file at the line limit and says where to continue', async () => {
  const content = Array.from({ length: 5_000 }, (_, index) => `l${index + 1}`).join('\n');
  const { read } = tools({ 'a.ts': content });
  const result = await read({ path: 'a.ts' });
  const rows = result.text.split('\n');
  assert.equal(rows.length, MAX_READ_LINES + 1);
  assert.match(rows[MAX_READ_LINES] as string, /showing lines 1-2000 of 5000\. Use offset=2001 to continue/);
});

test('read cuts a file at the character limit', async () => {
  const content = Array.from({ length: 400 }, () => 'x'.repeat(1_000)).join('\n');
  const { read } = tools({ 'a.ts': content });
  const result = await read({ path: 'a.ts' });
  assert.equal(result.text.length < MAX_READ_CHARS + 500, true);
  assert.match(result.text, /\[cut: showing lines 1-\d+ of 400\. Use offset=\d+ to continue\.\]$/);
});

test('read refuses an offset after the last line', async () => {
  const { read } = tools({ 'a.ts': 'a\nb\n' });
  const result = await read({ path: 'a.ts', offset: 10 });
  assert.equal(result.isError, true);
  assert.match(result.text, /2 line\(s\)/);
});

test('read returns the error of the workspace for a missing file', async () => {
  const { read } = tools({});
  const result = await read({ path: 'no.ts' });
  assert.equal(result.isError, true);
  assert.match(result.text, /does not exist/);
});

test('read refuses a binary file', async () => {
  const { read } = tools({ 'a.bin': 'abc\0def' });
  const result = await read({ path: 'a.bin' });
  assert.equal(result.isError, true);
  assert.match(result.text, /binary/);
});

test('read refuses a file larger than 2 MB and points to grep', async () => {
  const { read } = tools({ 'big.txt': 'x'.repeat(3_000_000) });
  const result = await read({ path: 'big.txt' });
  assert.equal(result.isError, true);
  assert.match(result.text, /too large.*grep/);
});

test('grep returns the path, the line number, and the text of each match', async () => {
  const { grep } = tools({ 'a.ts': 'x\nparseDiff(a)\n', 'sub/b.ts': 'parseDiff()\n', 'c.ts': 'none\n' });
  const result = await grep({ pattern: 'parseDiff' });
  assert.equal(result.isError, false);
  assert.deepEqual(result.text.split('\n'), ['a.ts:2: parseDiff(a)', 'sub/b.ts:1: parseDiff()']);
});

test('grep says that there is no match, and it is not an error', async () => {
  const { grep } = tools({ 'a.ts': 'x\n' });
  const result = await grep({ pattern: 'zzz' });
  assert.deepEqual(result, { text: 'No matches.', isError: false });
});

test('grep cuts the matches and says so', async () => {
  const content = Array.from({ length: 400 }, () => 'hit').join('\n');
  const { grep } = tools({ 'a.ts': content });
  const result = await grep({ pattern: 'hit' });
  const rows = result.text.split('\n');
  assert.equal(rows.length, MAX_GREP_MATCHES + 1);
  assert.match(rows[MAX_GREP_MATCHES] as string, /\[cut: showing the first 100 matches/);
});

test('grep cuts a long line', async () => {
  const { grep } = tools({ 'a.ts': `hit ${'y'.repeat(900)}\n` });
  const result = await grep({ pattern: 'hit' });
  assert.equal(result.text.endsWith('...'), true);
  assert.equal(result.text.length < 560, true);
});

test('grep treats a pattern that looks like an option as text', async () => {
  const { grep } = tools({ 'a.ts': 'run --help now\n' });
  const result = await grep({ pattern: '--help', literal: true });
  assert.equal(result.text, 'a.ts:1: run --help now');
});

test('find lists the files that match a glob', async () => {
  const { find } = tools({ 'a.test.ts': '', 'src/b.test.ts': '', 'src/c.ts': '' });
  const result = await find({ pattern: '**/*.test.ts' });
  assert.deepEqual(result.text.split('\n'), ['a.test.ts', 'src/b.test.ts']);
});

test('find cuts the paths and says so', async () => {
  const files = Object.fromEntries(Array.from({ length: 3_000 }, (_, index) => [`f${index}.ts`, '']));
  const { find } = tools(files);
  const result = await find({ pattern: '*.ts' });
  const rows = result.text.split('\n');
  assert.equal(rows.length, MAX_FIND_PATHS + 1);
  assert.match(rows[MAX_FIND_PATHS] as string, /\[cut: showing the first 1000 paths/);
});

test('ls lists the entries of a directory with a bar after a directory name', async () => {
  const { ls } = tools({ 'a.ts': '', 'src/b.ts': '', 'src/deep/c.ts': '' });
  assert.deepEqual((await ls({})).text.split('\n'), ['a.ts', 'src/']);
  assert.deepEqual((await ls({ path: 'src' })).text.split('\n'), ['b.ts', 'deep/']);
});

test('the four tools share one call limit', async () => {
  let reads = 0;
  const workspace = memoryWorkspace(async () => {
    reads += 1;
    return 'x';
  });
  const all = createCodeTools(workspace);
  const read = all.find((tool) => tool.name === 'read') as AgentTool<never>;
  const grep = all.find((tool) => tool.name === 'grep') as AgentTool<never>;
  for (let index = 0; index < 30; index += 1) await read.execute(`r${index}`, { path: 'a.ts' } as never);
  for (let index = 0; index < 30; index += 1) await grep.execute(`g${index}`, { pattern: 'x' } as never);
  const readsBefore = reads;
  const result = await read.execute('over', { path: 'a.ts' } as never);
  assert.equal(MAX_TOOL_CALLS, 60);
  assert.equal(result.isError, true);
  assert.match((result.content[0] as { text: string }).text, /at most 60 times/);
  assert.equal(reads, readsBefore);
});
