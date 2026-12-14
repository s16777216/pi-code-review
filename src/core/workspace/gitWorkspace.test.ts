import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Logger } from '../../logger.ts';
import { GitWorkspace, WorkspaceOpenError } from './gitWorkspace.ts';

const TOKEN = 'glpat-secret-token-123';
let origin: string;
let headSha: string;
let sandbox: string;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

function put(root: string, path: string, content: string): void {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

before(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'picr-test-'));
  origin = join(sandbox, 'origin');
  mkdirSync(origin);
  git(origin, 'init', '-q');
  put(origin, 'a.ts', 'export const a = 1;\nparseDiff(a);\n');
  put(origin, 'pages/[id]/view.vue', 'view\n');
  put(origin, 'src/b.ts', 'import { a } from "../a.ts";\nparseDiff(a);\n');
  put(origin, 'src/b.test.ts', 'test\n');
  put(origin, 'docs/readme.md', '# readme --help\n');
  put(origin, '.env', 'SECRET=parseDiff\n');
  put(origin, 'config/server.pem', 'parseDiff\n');
  put(origin, 'big.txt', 'x'.repeat(2_100_000));
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'one');
  headSha = git(origin, 'rev-parse', 'HEAD');
  git(origin, 'update-ref', 'refs/merge-requests/7/head', headSha);
});

after(() => {
  rmSync(sandbox, { recursive: true, force: true });
});

function workspace(overrides: Partial<ConstructorParameters<typeof GitWorkspace>[0]> = {}): GitWorkspace {
  return new GitWorkspace({
    cloneUrl: pathToFileURL(origin).href,
    ref: 'refs/merge-requests/7/head',
    expectedSha: headSha,
    token: TOKEN,
    tempRoot: sandbox,
    ...overrides,
  });
}

async function opened(): Promise<GitWorkspace> {
  const space = workspace();
  await space.open();
  return space;
}

test('open makes a copy of the head commit, and close deletes it', async () => {
  const space = await opened();
  const root = space.path as string;
  assert.equal(git(root, 'rev-parse', 'HEAD'), headSha);
  assert.equal(existsSync(join(root, 'a.ts')), true);
  await space.close();
  assert.equal(existsSync(root), false);
});

test('open fetches the commit by its SHA when the ref does not exist', async () => {
  const space = workspace({ ref: 'refs/merge-requests/99/head' });
  await space.open();
  assert.equal(git(space.path as string, 'rev-parse', 'HEAD'), headSha);
  await space.close();
});

test('open stops when the ref and the commit do not exist, and leaves no directory', async () => {
  const before = readdirSync(sandbox).filter((name) => name.startsWith('picr-code-'));
  const missing = '0123456789abcdef0123456789abcdef01234567';
  const space = workspace({ ref: 'refs/merge-requests/99/head', expectedSha: missing });
  await assert.rejects(space.open(), (error: Error) => {
    assert.equal(error instanceof WorkspaceOpenError, true);
    assert.match(error.message, /no ref refs\/merge-requests\/99\/head/);
    assert.match(error.message, new RegExp(missing));
    return true;
  });
  assert.deepEqual(
    readdirSync(sandbox).filter((name) => name.startsWith('picr-code-')),
    before,
  );
});

test('open stops when the commit is not the expected head SHA, and names both', async () => {
  const space = workspace({ expectedSha: 'f'.repeat(40) });
  await assert.rejects(space.open(), (error: Error) => {
    assert.match(error.message, new RegExp(`${headSha}.*${'f'.repeat(40)}`));
    return true;
  });
});

test('the copy has no token in its git files', async () => {
  const space = await opened();
  const root = space.path as string;
  const all: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else all.push(readFileSync(full, 'latin1'));
    }
  };
  walk(join(root, '.git'));
  const basic = Buffer.from(`oauth2:${TOKEN}`).toString('base64');
  assert.equal(
    all.some((text) => text.includes(TOKEN) || text.includes(basic)),
    false,
  );
  await space.close();
});

test('a failed git command shows no token', async () => {
  const space = workspace({ cloneUrl: pathToFileURL(join(sandbox, 'missing-repo')).href });
  await assert.rejects(space.open(), (error: Error) => {
    assert.equal(error.message.includes(TOKEN), false);
    return true;
  });
});

test('open says that git is required when the git command is not found', async () => {
  const saved = { PATH: process.env.PATH, Path: process.env.Path };
  process.env.PATH = sandbox;
  if (saved.Path !== undefined) process.env.Path = sandbox;
  try {
    await assert.rejects(workspace().open(), /git is required/);
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.Path !== undefined) process.env.Path = saved.Path;
  }
});

test('open says that the token cannot read the repository when the server refuses it', async () => {
  const server = createServer((_request, response) => {
    response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="x"' }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const lines: unknown[] = [];
  const record = (...args: unknown[]) => void lines.push(args);
  const logger = { info: record, warn: record, debug: record, error: record } as unknown as Logger;
  try {
    const space = workspace({ cloneUrl: `http://127.0.0.1:${port}/group/app.git`, logger });
    await assert.rejects(space.open(), (error: Error) => {
      assert.match(error.message, /token cannot read the repository/);
      assert.equal(error.message.includes(TOKEN), false);
      return true;
    });
    // An access error does not start the fetch by SHA.
    assert.equal(JSON.stringify(lines).includes('by its SHA'), false);
  } finally {
    server.close();
  }
});

test('read returns a file, also one that the change did not touch', async () => {
  const space = await opened();
  assert.equal(await space.read('src/b.ts'), 'import { a } from "../a.ts";\nparseDiff(a);\n');
  await space.close();
});

test('read refuses a path that leaves the copy', async () => {
  const space = await opened();
  const outside = join(sandbox, 'outside.txt');
  writeFileSync(outside, 'outside');
  for (const path of ['../outside.txt', 'src/../../outside.txt', outside, '/etc/passwd']) {
    const result = await space.read(path);
    assert.equal(typeof result === 'object' && 'error' in result, true, path);
  }
  await space.close();
});

test('read refuses a symbolic link that points outside the copy', async (t) => {
  const space = await opened();
  const outside = join(sandbox, 'target.txt');
  writeFileSync(outside, 'outside');
  try {
    symlinkSync(outside, join(space.path as string, 'link.txt'));
  } catch {
    await space.close();
    t.skip('this host cannot create a symbolic link');
    return;
  }
  const result = await space.read('link.txt');
  assert.deepEqual(result, { error: '"link.txt" is outside the repository.' });
  await space.close();
});

test('a secret file and the .git directory look like files that do not exist', async () => {
  const space = await opened();
  const missing = await space.read('no-such-file.txt');
  assert.deepEqual(await space.read('.env'), { error: '"' + '.env' + '" does not exist.' });
  assert.deepEqual(await space.read('config/server.pem'), { error: '"config/server.pem" does not exist.' });
  assert.deepEqual(await space.read('.git/config'), { error: '".git/config" does not exist.' });
  assert.deepEqual(missing, { error: '"no-such-file.txt" does not exist.' });
  await space.close();
});

test('read refuses a file larger than 2 MB and a directory', async () => {
  const space = await opened();
  assert.match(((await space.read('big.txt')) as { error: string }).error, /too large.*grep/);
  assert.match(((await space.read('src')) as { error: string }).error, /directory/);
  await space.close();
});

test('grep finds a match in two files, and leaves out secret files', async () => {
  const space = await opened();
  const result = await space.grep({ pattern: 'parseDiff', limit: 100 });
  assert.equal('error' in result, false);
  const lines = (result as { lines: { path: string; line: number; text: string }[] }).lines;
  assert.deepEqual(
    lines.map((line) => `${line.path}:${line.line}`),
    ['a.ts:2', 'src/b.ts:2'],
  );
  await space.close();
});

test('grep with no match gives no lines and no error', async () => {
  const space = await opened();
  assert.deepEqual(await space.grep({ pattern: 'zzzzzz', limit: 100 }), { lines: [], truncated: false });
  await space.close();
});

test('grep treats a pattern like --help as text', async () => {
  const space = await opened();
  const result = (await space.grep({ pattern: '--help', literal: true, limit: 100 })) as { lines: { path: string }[] };
  assert.deepEqual(
    result.lines.map((line) => line.path),
    ['docs/readme.md'],
  );
  await space.close();
});

test('grep limits the search to a path, and cuts at the limit', async () => {
  const space = await opened();
  const inSrc = (await space.grep({ pattern: 'parseDiff', path: 'src', limit: 100 })) as { lines: { path: string }[] };
  assert.deepEqual(
    inSrc.lines.map((line) => line.path),
    ['src/b.ts'],
  );
  const cut = (await space.grep({ pattern: 'parseDiff', limit: 1 })) as { lines: unknown[]; truncated: boolean };
  assert.equal(cut.lines.length, 1);
  assert.equal(cut.truncated, true);
  await space.close();
});

test('grep gives context lines marked as not a match', async () => {
  const space = await opened();
  const result = (await space.grep({ pattern: 'parseDiff', path: 'a.ts', context: 1, limit: 100 })) as {
    lines: { line: number; match: boolean }[];
  };
  assert.deepEqual(
    result.lines.map((line) => [line.line, line.match]),
    [
      [1, false],
      [2, true],
    ],
  );
  await space.close();
});

test('grep gives an error for a path that leaves the copy', async () => {
  const space = await opened();
  const result = await space.grep({ pattern: 'x', path: '../', limit: 10 });
  assert.equal('error' in result, true);
  await space.close();
});

test('find lists the tracked files that match a glob, without secret files', async () => {
  const space = await opened();
  assert.deepEqual(await space.find({ pattern: '**/*.ts', limit: 100 }), {
    paths: ['a.ts', 'src/b.test.ts', 'src/b.ts'],
    truncated: false,
  });
  assert.deepEqual(await space.find({ pattern: '*', directory: 'config', limit: 100 }), {
    paths: [],
    truncated: false,
  });
  const cut = (await space.find({ pattern: '**/*.ts', limit: 2 })) as { paths: string[]; truncated: boolean };
  assert.equal(cut.paths.length, 2);
  assert.equal(cut.truncated, true);
  await space.close();
});

test('find expands the braces of a pattern', async () => {
  const space = await opened();
  assert.deepEqual(await space.find({ pattern: 'src/{b,b.test}.{ts,vue}', limit: 100 }), {
    paths: ['src/b.test.ts', 'src/b.ts'],
    truncated: false,
  });
  await space.close();
});

test('find refuses a brace pattern that leaves the repository', async () => {
  const space = await opened();
  for (const pattern of ['{..,src}/*.ts', '{/etc,src}/*']) {
    const result = await space.find({ pattern, limit: 100 });
    assert.equal('error' in result, true, pattern);
  }
  await space.close();
});

test('find reads the brackets of a directory name as they are', async () => {
  const space = await opened();
  const expected = { paths: ['pages/[id]/view.vue'], truncated: false };
  assert.deepEqual(await space.find({ pattern: '*.vue', directory: 'pages/[id]', limit: 100 }), expected);
  assert.deepEqual(await space.find({ pattern: 'pages/[id]/*.vue', limit: 100 }), expected);
  await space.close();
});

test('ls lists the root without .git and without secret files', async () => {
  const space = await opened();
  const result = (await space.ls(undefined, 100)) as { entries: string[] };
  assert.deepEqual(result.entries, ['a.ts', 'big.txt', 'config/', 'docs/', 'pages/', 'src/']);
  assert.deepEqual(((await space.ls('src', 100)) as { entries: string[] }).entries, ['b.test.ts', 'b.ts']);
  assert.equal('error' in (await space.ls('../', 100)), true);
  await space.close();
});

test('a SIGINT deletes the copy and ends the process', async () => {
  let resolveExit: (code: number) => void = () => {};
  const exited = new Promise<number>((resolve) => {
    resolveExit = resolve;
  });
  const space = workspace({ exit: resolveExit });
  await space.open();
  const root = space.path as string;

  process.emit('SIGINT', 'SIGINT');

  assert.equal(await exited, 130);
  assert.equal(existsSync(root), false);
});

test('close is safe to call two times', async () => {
  const space = await opened();
  await space.close();
  await space.close();
});
