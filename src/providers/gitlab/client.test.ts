import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ConfigError } from '../../settings.ts';
import { GitLabApiError, GitLabClient } from './client.ts';

type FetchCall = { url: string; headers: Record<string, string>; method?: string; body?: string };

function mockFetch(handler: (url: URL) => Response): { calls: FetchCall[]; restore: () => void } {
  const calls: FetchCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? new URL(input) : input;
    calls.push({
      url: url.toString(),
      headers: (init?.headers as Record<string, string>) ?? {},
      method: init?.method,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return handler(url);
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

test('GitLabClient.create refuses to construct without a token, and never calls fetch', async () => {
  const { calls, restore } = mockFetch(() => jsonResponse({}));
  try {
    await assert.rejects(
      () => GitLabClient.create({ apiUrl: 'https://gitlab.example.com/api/v4', projectId: '1', token: '' }),
      ConfigError,
    );
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test('GitLabClient always sends the PRIVATE-TOKEN header (never JOB-TOKEN)', async () => {
  const { calls, restore } = mockFetch(() =>
    jsonResponse({ title: 't', description: 'd', diff_refs: { base_sha: 'b', start_sha: 's', head_sha: 'h' } }),
  );
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await client.getMergeRequest('5');
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.headers['PRIVATE-TOKEN'], 'tok');
    assert.equal(calls[0]!.headers['JOB-TOKEN'], undefined);
  } finally {
    restore();
  }
});

test('GitLabClient logs method/url/status via its logger, and never logs headers', async () => {
  const { restore } = mockFetch(() =>
    jsonResponse({ title: 't', description: 'd', diff_refs: { base_sha: 'b', start_sha: 's', head_sha: 'h' } }),
  );
  const debugCalls: unknown[] = [];
  const fakeLogger = { debug: (obj: unknown) => debugCalls.push(obj) } as unknown as import('../../logger.ts').Logger;
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
      logger: fakeLogger,
    });
    await client.getMergeRequest('5');
    assert.equal(debugCalls.length, 1);
    const logged = debugCalls[0] as { method: string; url: string; status: number };
    assert.equal(logged.method, 'GET');
    assert.match(logged.url, /\/merge_requests\/5$/);
    assert.equal(logged.status, 200);
    assert.equal('headers' in logged, false);
  } finally {
    restore();
  }
});

test('getMergeRequest parses title, description, and diff refs', async () => {
  const { restore } = mockFetch(() =>
    jsonResponse({
      title: 'Fix bug',
      description: 'Fixes the thing',
      diff_refs: { base_sha: 'base123', start_sha: 'start123', head_sha: 'head123' },
    }),
  );
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    const mr = await client.getMergeRequest('5');
    assert.deepEqual(mr, {
      title: 'Fix bug',
      description: 'Fixes the thing',
      diffRefs: { baseSha: 'base123', startSha: 'start123', headSha: 'head123' },
    });
  } finally {
    restore();
  }
});

test('getMergeRequest throws GitLabApiError on a non-ok response', async () => {
  const { restore } = mockFetch(() => new Response('not found', { status: 404, statusText: 'Not Found' }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await assert.rejects(() => client.getMergeRequest('5'), GitLabApiError);
  } finally {
    restore();
  }
});

test('getMergeRequestDiff parses a multi-file diff and follows pagination', async () => {
  let call = 0;
  const { restore } = mockFetch((url) => {
    call += 1;
    const page = url.searchParams.get('page');
    if (page === '1') {
      return jsonResponse(
        [
          { old_path: 'a.ts', new_path: 'a.ts', diff: '@@ -1,2 +1,2 @@\n-old\n+new' },
          { old_path: null, new_path: 'b.ts', diff: '@@ -0,0 +1,1 @@\n+created' },
        ],
        { headers: { 'content-type': 'application/json', 'x-next-page': '2' } },
      );
    }
    return jsonResponse([{ old_path: 'c.ts', new_path: 'c.ts', diff: '@@ -1,1 +1,1 @@\n-c\n+c2' }], {
      headers: { 'content-type': 'application/json' },
    });
  });
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    const files = await client.getMergeRequestDiff('5');
    assert.equal(files.length, 3);
    assert.equal(files[0]!.newPath, 'a.ts');
    assert.equal(files[1]!.oldPath, null);
    assert.equal(files[2]!.newPath, 'c.ts');
    assert.equal(call, 2);
  } finally {
    restore();
  }
});

test('cloneUrl is the site address and the project path, with no user name and no token', async () => {
  const { calls, restore } = mockFetch(
    () => new Response(JSON.stringify({ path_with_namespace: 'group/sub/app' }), { status: 200 }),
  );
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    const url = await client.cloneUrl();
    assert.equal(url, 'https://gitlab.example.com/group/sub/app.git');
    assert.equal(url.includes('tok'), false);
    assert.equal(new URL(calls[0]!.url).pathname, '/api/v4/projects/1');
  } finally {
    restore();
  }
});

test('cloneUrl keeps a path prefix of the GitLab site', async () => {
  const { restore } = mockFetch(() => new Response(JSON.stringify({ path_with_namespace: 'g/app' }), { status: 200 }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://example.com/gitlab/api/v4/',
      projectId: '1',
      token: 'tok',
    });
    assert.equal(await client.cloneUrl(), 'https://example.com/gitlab/g/app.git');
  } finally {
    restore();
  }
});

test('cloneUrl throws when GitLab cannot read the project', async () => {
  const { restore } = mockFetch(() => new Response('no', { status: 404, statusText: 'Not Found' }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await assert.rejects(client.cloneUrl(), /404/);
  } finally {
    restore();
  }
});

test('codeWorkspace is for the head ref of the merge request and the expected head SHA', async () => {
  const client = await GitLabClient.create({
    apiUrl: 'https://gitlab.example.com/api/v4',
    projectId: '1',
    token: 'tok',
  });
  const workspace = client.codeWorkspace('7', 'head123');
  assert.equal(workspace.headSha, 'head123');
});

test('createDiscussion sends a position with base/start/head SHA and the new-file line, and no old_line by default', async () => {
  const { calls, restore } = mockFetch(() => new Response(null, { status: 201 }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await client.createDiscussion('5', '**[important]** Off-by-one bug.', {
      baseSha: 'base123',
      startSha: 'start123',
      headSha: 'head123',
      oldPath: 'a.ts',
      newPath: 'a.ts',
      newLine: 7,
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.method, 'POST');
    assert.match(calls[0]!.url, /\/merge_requests\/5\/discussions$/);
    const payload = JSON.parse(calls[0]!.body!);
    assert.equal(payload.body, '**[important]** Off-by-one bug.');
    assert.deepEqual(payload.position, {
      position_type: 'text',
      base_sha: 'base123',
      start_sha: 'start123',
      head_sha: 'head123',
      old_path: 'a.ts',
      new_path: 'a.ts',
      new_line: 7,
      old_line: null,
    });
  } finally {
    restore();
  }
});

test('createDiscussion sends old_line when the position is a context line', async () => {
  const { calls, restore } = mockFetch(() => new Response(null, { status: 201 }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await client.createDiscussion('5', 'Context-line comment.', {
      baseSha: 'base123',
      startSha: 'start123',
      headSha: 'head123',
      oldPath: 'a.ts',
      newPath: 'a.ts',
      newLine: 7,
      oldLine: 4,
    });

    const payload = JSON.parse(calls[0]!.body!);
    assert.equal(payload.position.old_line, 4);
    assert.equal(payload.position.new_line, 7);
  } finally {
    restore();
  }
});

test('createDiscussion throws GitLabApiError on a non-ok response', async () => {
  const { restore } = mockFetch(() => new Response('bad request', { status: 400, statusText: 'Bad Request' }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await assert.rejects(
      () =>
        client.createDiscussion('5', 'body', {
          baseSha: 'b',
          startSha: 's',
          headSha: 'h',
          oldPath: 'a.ts',
          newPath: 'a.ts',
          newLine: 1,
        }),
      GitLabApiError,
    );
  } finally {
    restore();
  }
});

const API = 'https://gitlab.example.com/api/v4';

function discussionJson(id: string, notes: unknown[]): unknown {
  return { id, notes };
}

test('listDiscussions maps notes and the first note position, and follows pagination', async () => {
  const page1 = [
    discussionJson('d1', [
      {
        id: 1,
        body: 'Looks off by one.',
        author: { username: 'alice' },
        system: false,
        resolvable: true,
        resolved: false,
        position: { new_path: 'a.ts', new_line: 12, head_sha: 'h1' },
      },
    ]),
  ];
  const page2 = [discussionJson('d2', [{ id: 1, body: 'General question.', author: { username: 'bob' } }])];
  const { calls, restore } = mockFetch((url) =>
    url.searchParams.get('page') === '1'
      ? jsonResponse(page1, { headers: { 'x-next-page': '2' } })
      : jsonResponse(page2),
  );
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    const discussions = await client.listDiscussions('5');

    assert.equal(calls.length, 2);
    assert.match(calls[0]!.url, /\/projects\/1\/merge_requests\/5\/discussions\?page=1&per_page=100$/);
    assert.deepEqual(discussions, [
      {
        id: 'd1',
        position: { newPath: 'a.ts', newLine: 12, headSha: 'h1' },
        notes: [
          {
            id: 1,
            author: 'alice',
            body: 'Looks off by one.',
            system: false,
            resolvable: true,
            resolved: false,
            resolvedBy: null,
          },
        ],
      },
      {
        id: 'd2',
        position: null,
        notes: [
          {
            id: 1,
            author: 'bob',
            body: 'General question.',
            system: false,
            resolvable: false,
            resolved: false,
            resolvedBy: null,
          },
        ],
      },
    ]);
  } finally {
    restore();
  }
});

test('listDiscussions reads the account that resolved a note', async () => {
  const page = [
    discussionJson('d1', [
      {
        id: 1,
        body: 'Off by one.',
        author: { username: 'bot' },
        resolvable: true,
        resolved: true,
        resolved_by: { username: 'alice' },
      },
    ]),
  ];
  const { restore } = mockFetch(() => jsonResponse(page));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    const [discussion] = await client.listDiscussions('5');
    assert.equal(discussion!.notes[0]!.resolvedBy, 'alice');
  } finally {
    restore();
  }
});

test('listDiscussions keeps the system flag so the source provider can drop system notes', async () => {
  const { restore } = mockFetch(() =>
    jsonResponse([discussionJson('d1', [{ body: 'added 1 commit', author: { username: 'alice' }, system: true }])]),
  );
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    const [discussion] = await client.listDiscussions('5');
    assert.equal(discussion!.notes[0]!.system, true);
  } finally {
    restore();
  }
});

test('listDiscussions throws GitLabApiError on a non-ok response', async () => {
  const { restore } = mockFetch(() => new Response('nope', { status: 403, statusText: 'Forbidden' }));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    await assert.rejects(() => client.listDiscussions('5'), GitLabApiError);
  } finally {
    restore();
  }
});

test('addDiscussionNote posts the body to the discussion notes endpoint', async () => {
  const { calls, restore } = mockFetch(() => jsonResponse({}, { status: 201 }));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    await client.addDiscussionNote('5', 'abc123', 'Reply.');

    assert.equal(calls[0]!.method, 'POST');
    assert.match(calls[0]!.url, /\/projects\/1\/merge_requests\/5\/discussions\/abc123\/notes$/);
    assert.deepEqual(JSON.parse(calls[0]!.body!), { body: 'Reply.' });
  } finally {
    restore();
  }
});

test('setDiscussionResolved sends PUT with the resolved flag', async () => {
  const { calls, restore } = mockFetch(() => jsonResponse({}));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    await client.setDiscussionResolved('5', 'abc123', false);

    assert.equal(calls[0]!.method, 'PUT');
    assert.match(calls[0]!.url, /\/projects\/1\/merge_requests\/5\/discussions\/abc123\?resolved=false$/);
  } finally {
    restore();
  }
});

test('addDiscussionNote and setDiscussionResolved throw GitLabApiError on a non-ok response', async () => {
  const { restore } = mockFetch(() => new Response('nope', { status: 403, statusText: 'Forbidden' }));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    await assert.rejects(() => client.addDiscussionNote('5', 'abc123', 'x'), GitLabApiError);
    await assert.rejects(() => client.setDiscussionResolved('5', 'abc123', false), GitLabApiError);
  } finally {
    restore();
  }
});

test('getMergeRequestDiff reads too_large and generated_file', async () => {
  const { restore } = mockFetch(() =>
    jsonResponse([
      { old_path: 'big.js', new_path: 'big.js', diff: '', too_large: true, generated_file: false },
      {
        old_path: 'package-lock.json',
        new_path: 'package-lock.json',
        diff: '@@ -1 +1 @@\n-a\n+b',
        generated_file: true,
      },
      { old_path: 'a.ts', new_path: 'a.ts', diff: '@@ -1 +1 @@\n-a\n+b', too_large: false, generated_file: false },
    ]),
  );
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    const files = await client.getMergeRequestDiff('5');

    assert.deepEqual(
      files.map((file) => [file.newPath, file.tooLarge ?? false, file.generatedFile ?? false]),
      [
        ['big.js', true, false],
        ['package-lock.json', false, true],
        ['a.ts', false, false],
      ],
    );
  } finally {
    restore();
  }
});

test('createNote posts a general comment, and updateNote replaces a comment body', async () => {
  const { calls, restore } = mockFetch(() => jsonResponse({}, { status: 201 }));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    await client.createNote('5', 'Hello.');
    await client.updateNote('5', 42, 'Updated.');

    assert.equal(calls[0]!.method, 'POST');
    assert.match(calls[0]!.url, /\/projects\/1\/merge_requests\/5\/notes$/);
    assert.deepEqual(JSON.parse(calls[0]!.body!), { body: 'Hello.' });
    assert.equal(calls[1]!.method, 'PUT');
    assert.match(calls[1]!.url, /\/projects\/1\/merge_requests\/5\/notes\/42$/);
    assert.deepEqual(JSON.parse(calls[1]!.body!), { body: 'Updated.' });
  } finally {
    restore();
  }
});

test('createNote and updateNote throw GitLabApiError on a non-ok response', async () => {
  const { restore } = mockFetch(() => new Response('nope', { status: 403, statusText: 'Forbidden' }));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: '1', token: 'tok' });
    await assert.rejects(() => client.createNote('5', 'x'), GitLabApiError);
    await assert.rejects(() => client.updateNote('5', 1, 'x'), GitLabApiError);
  } finally {
    restore();
  }
});

// --- Retry of a read request (`harden-run-failures`) ---

const MR_BODY = { title: 't', description: 'd', diff_refs: { base_sha: 'b', start_sha: 's', head_sha: 'h' } };

function sequence(...steps: (Response | Error)[]) {
  let index = 0;
  return () => {
    const step = steps[Math.min(index, steps.length - 1)]!;
    index += 1;
    if (step instanceof Error) throw step;
    return step.clone();
  };
}

async function clientWith(waits: number[], logs: Record<string, unknown>[] = []) {
  return GitLabClient.create({
    apiUrl: 'https://gitlab.example.com/api/v4',
    projectId: '1',
    token: 'secret-token',
    sleep: async (ms) => {
      waits.push(ms);
    },
    logger: {
      debug() {},
      info() {},
      error() {},
      warn: (o: Record<string, unknown>) => logs.push(o),
    } as unknown as import('../../logger.ts').Logger,
  });
}

test('a GET request passes on the second try after a network error', async () => {
  const { calls, restore } = mockFetch(sequence(new TypeError('fetch failed'), jsonResponse(MR_BODY)));
  try {
    const waits: number[] = [];
    const logs: Record<string, unknown>[] = [];
    const metadata = await (await clientWith(waits, logs)).getMergeRequest('5');

    assert.equal(metadata.title, 't');
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [2000]);
    assert.equal(logs.length, 1);
    assert.equal(logs[0]!.method, 'GET');
    assert.equal(logs[0]!.path, '/merge_requests/5');
    assert.equal(logs[0]!.attempt, 2);
  } finally {
    restore();
  }
});

test('a GET request is tried again after a server error', async () => {
  const { calls, restore } = mockFetch(sequence(new Response('bad gateway', { status: 502 }), jsonResponse(MR_BODY)));
  try {
    const metadata = await (await clientWith([])).getMergeRequest('5');
    assert.equal(metadata.title, 't');
    assert.equal(calls.length, 2);
  } finally {
    restore();
  }
});

test('a GET request is tried again after the status 429, with a wait of 2 seconds', async () => {
  const { restore } = mockFetch(sequence(new Response('slow down', { status: 429 }), jsonResponse(MR_BODY)));
  try {
    const waits: number[] = [];
    await (await clientWith(waits)).getMergeRequest('5');
    assert.deepEqual(waits, [2000]);
  } finally {
    restore();
  }
});

test('a GET request is not tried again after the status 404 or 401', async () => {
  for (const status of [404, 401]) {
    const { calls, restore } = mockFetch(sequence(new Response('no', { status })));
    try {
      const waits: number[] = [];
      await assert.rejects(
        () => clientWithCall(waits),
        (error: unknown) => error instanceof GitLabApiError && error.status === status,
      );
      assert.equal(calls.length, 1);
      assert.deepEqual(waits, []);
    } finally {
      restore();
    }
  }
});

async function clientWithCall(waits: number[]) {
  return (await clientWith(waits)).getMergeRequest('5');
}

test('a GET request reports the status of the third try when all tries fail, with waits of 2 and 4 seconds', async () => {
  const { calls, restore } = mockFetch(sequence(new Response('', { status: 503 })));
  try {
    const waits: number[] = [];
    await assert.rejects(
      () => clientWithCall(waits),
      (error: unknown) => error instanceof GitLabApiError && error.status === 503,
    );
    assert.equal(calls.length, 3);
    assert.deepEqual(waits, [2000, 4000]);
  } finally {
    restore();
  }
});

test('a GET request throws the network error of the third try', async () => {
  const { calls, restore } = mockFetch(sequence(new TypeError('fetch failed')));
  try {
    await assert.rejects(() => clientWithCall([]), /fetch failed/);
    assert.equal(calls.length, 3);
  } finally {
    restore();
  }
});

test('a write request is not tried again, after a network error or a server error', async () => {
  const position = { baseSha: 'b', startSha: 's', headSha: 'h', oldPath: 'a.ts', newPath: 'a.ts', newLine: 1 };
  const failures: [string, (Response | Error)[]][] = [
    ['network', [new TypeError('fetch failed')]],
    ['status', [new Response('', { status: 502 })]],
  ];
  for (const [, steps] of failures) {
    const { calls, restore } = mockFetch(sequence(...steps));
    try {
      const waits: number[] = [];
      const client = await clientWith(waits);
      await assert.rejects(() => client.createDiscussion('5', 'body', position));
      await assert.rejects(() => client.createNote('5', 'body'));
      await assert.rejects(() => client.updateNote('5', 7, 'body'));
      assert.equal(calls.length, 3);
      assert.deepEqual(waits, []);
    } finally {
      restore();
    }
  }
});

test('the retry log line has the path without the query, and no token', async () => {
  const { restore } = mockFetch(sequence(new Response('', { status: 500 }), jsonResponse([])));
  try {
    const logs: Record<string, unknown>[] = [];
    await (await clientWith([], logs)).getMergeRequestDiff('5');
    assert.equal(logs.length, 1);
    assert.doesNotMatch(JSON.stringify(logs), /secret-token|PRIVATE-TOKEN|page=/);
  } finally {
    restore();
  }
});

test('createDiscussion sends a line_range with the line code, type, old line, and new line of both ends', async () => {
  const { calls, restore } = mockFetch(() => new Response(null, { status: 201 }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await client.createDiscussion('5', 'Range comment.', {
      baseSha: 'base123',
      startSha: 'start123',
      headSha: 'head123',
      oldPath: 'src/a.ts',
      newPath: 'src/a.ts',
      newLine: 15,
      oldLine: 14,
      lineRange: {
        start: { newLine: 6, oldLine: 6, added: true },
        end: { newLine: 15, oldLine: 14, added: false },
      },
    });

    const sha = createHash('sha1').update('src/a.ts').digest('hex');
    const payload = JSON.parse(calls[0]!.body!);
    assert.equal(payload.position.new_line, 15);
    assert.equal(payload.position.old_line, 14);
    assert.deepEqual(payload.position.line_range, {
      start: { line_code: `${sha}_6_6`, type: 'new', old_line: null, new_line: 6 },
      end: { line_code: `${sha}_14_15`, old_line: 14, new_line: 15 },
    });
  } finally {
    restore();
  }
});

test('createDiscussion sends no line_range for a single-line comment', async () => {
  const { calls, restore } = mockFetch(() => new Response(null, { status: 201 }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    await client.createDiscussion('5', 'One line.', {
      baseSha: 'b',
      startSha: 's',
      headSha: 'h',
      oldPath: 'a.ts',
      newPath: 'a.ts',
      newLine: 7,
    });
    assert.equal('line_range' in JSON.parse(calls[0]!.body!).position, false);
  } finally {
    restore();
  }
});

test('each request has a host request span with the method, the URL path, and the status, and no token', async () => {
  const { InMemoryTelemetryContext } = await import('@earendil-works/pi-telemetry');
  const memory = new InMemoryTelemetryContext();
  const { restore } = mockFetch(() => new Response('[]', { status: 200 }));
  try {
    await memory.startSpan({ name: 'picr.review' }, async (root) => {
      const client = await GitLabClient.create({
        apiUrl: 'https://gitlab.example.com/api/v4',
        projectId: '1',
        token: 'glpat-secret',
        telemetry: root,
      });
      await client.listDiscussions('5');
    });
  } finally {
    restore();
  }
  const spans = memory.getSpans();
  const request = spans.find((span) => span.name === 'picr.host_request')!;
  assert.equal(request.attributes['http.request.method'], 'GET');
  assert.equal(request.attributes['url.path'], '/api/v4/projects/1/merge_requests/5/discussions');
  assert.equal(request.attributes['http.response.status_code'], 200);
  assert.equal(request.parentId, spans.find((span) => span.name === 'picr.review')!.id);
  assert.doesNotMatch(JSON.stringify(spans), /glpat-secret/);
});

const MR_JSON = { title: 't', description: null, diff_refs: { base_sha: 'b', start_sha: 's', head_sha: 'h' } };

test('GitLabClient.create finds the project ID of a path, with the token, and uses it later', async () => {
  const { calls, restore } = mockFetch((url) =>
    url.pathname.endsWith('/projects/group%2Fsub%2Fapp') ? jsonResponse({ id: 42 }) : jsonResponse(MR_JSON),
  );
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectPath: 'group/sub/app', token: 'tok' });
    assert.equal(client.projectId, '42');
    await client.getMergeRequest('5');
    assert.equal(calls.length, 2);
    assert.equal(calls[0]!.url, `${API}/projects/group%2Fsub%2Fapp`);
    assert.equal(calls[0]!.headers['PRIVATE-TOKEN'], 'tok');
    assert.match(calls[1]!.url, /\/projects\/42\/merge_requests\/5$/);
  } finally {
    restore();
  }
});

test('GitLabClient.create tries the project lookup again after a server error', async () => {
  let tries = 0;
  const { restore } = mockFetch(() => {
    tries += 1;
    return tries === 1 ? new Response('', { status: 502 }) : jsonResponse({ id: 7 });
  });
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectPath: 'a/b', token: 'tok', sleep: async () => {} });
    assert.equal(client.projectId, '7');
    assert.equal(tries, 2);
  } finally {
    restore();
  }
});

test('GitLabClient.create throws a GitLabApiError that names the path when the project is not found', async () => {
  const { restore } = mockFetch(() => new Response('', { status: 404, statusText: 'Not Found' }));
  try {
    await assert.rejects(
      GitLabClient.create({ apiUrl: API, projectPath: 'a/b', token: 'tok' }),
      (error: unknown) => error instanceof GitLabApiError && error.status === 404 && /a\/b/.test(error.message),
    );
  } finally {
    restore();
  }
});

test('GitLabClient encodes a project ID that is a path', async () => {
  const { calls, restore } = mockFetch(() => jsonResponse(MR_JSON));
  try {
    const client = await GitLabClient.create({ apiUrl: API, projectId: 'a/b', token: 'tok' });
    await client.getMergeRequest('5');
    assert.match(calls[0]!.url, /\/projects\/a%2Fb\/merge_requests\/5$/);
  } finally {
    restore();
  }
});

test('createDiscussion returns the ID of the new discussion', async () => {
  const { restore } = mockFetch(() => new Response(JSON.stringify({ id: 'abc123', notes: [] }), { status: 201 }));
  try {
    const client = await GitLabClient.create({
      apiUrl: 'https://gitlab.example.com/api/v4',
      projectId: '1',
      token: 'tok',
    });
    const position = { baseSha: 'b', startSha: 's', headSha: 'h', oldPath: 'a.ts', newPath: 'a.ts', newLine: 7 };
    assert.equal(await client.createDiscussion('5', 'Body.', position), 'abc123');
  } finally {
    restore();
  }
});

test('createDiscussion returns null, and does not throw, when the answer has no ID', async () => {
  const position = { baseSha: 'b', startSha: 's', headSha: 'h', oldPath: 'a.ts', newPath: 'a.ts', newLine: 7 };
  for (const answer of [
    () => new Response(null, { status: 201 }),
    () => new Response('not json', { status: 201 }),
    () => new Response('{}', { status: 201 }),
  ]) {
    const { restore } = mockFetch(answer);
    try {
      const client = await GitLabClient.create({
        apiUrl: 'https://gitlab.example.com/api/v4',
        projectId: '1',
        token: 'tok',
      });
      assert.equal(await client.createDiscussion('5', 'Body.', position), null);
    } finally {
      restore();
    }
  }
});
