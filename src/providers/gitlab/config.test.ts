import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError } from '../../settings.ts';
import { isMergeRequestPipeline, loadGitlabConnectionConfig, parseMergeRequestUrl } from './config.ts';

const GITLAB_VARS = ['CI_API_V4_URL', 'CI_PROJECT_ID', 'CI_MERGE_REQUEST_IID', 'GITLAB_TOKEN'];

test('isMergeRequestPipeline reflects CI_MERGE_REQUEST_IID presence', () => {
  delete process.env.CI_MERGE_REQUEST_IID;
  assert.equal(isMergeRequestPipeline(), false);
  process.env.CI_MERGE_REQUEST_IID = '456';
  assert.equal(isMergeRequestPipeline(), true);
  delete process.env.CI_MERGE_REQUEST_IID;
});

test('isMergeRequestPipeline accepts a CLI --mr value even when CI_MERGE_REQUEST_IID is not set', () => {
  delete process.env.CI_MERGE_REQUEST_IID;
  assert.equal(isMergeRequestPipeline({ mergeRequestIid: '456' }), true);
});

test('loadGitlabConnectionConfig names the first missing setting, in order', () => {
  for (const name of GITLAB_VARS) delete process.env[name];
  process.env.CI_PROJECT_ID = '1';
  assert.throws(
    () => loadGitlabConnectionConfig({}),
    (error: unknown) => error instanceof ConfigError && /CI_API_V4_URL/.test(error.message),
  );
  assert.throws(
    () => loadGitlabConnectionConfig({ apiUrl: 'https://gitlab.example.com/api/v4' }),
    (error: unknown) => error instanceof ConfigError && /CI_MERGE_REQUEST_IID/.test(error.message),
  );
  delete process.env.CI_PROJECT_ID;
});

test('loadGitlabConnectionConfig prefers a flag over its environment variable', () => {
  process.env.CI_API_V4_URL = 'https://env.example.com/api/v4';
  const config = loadGitlabConnectionConfig({
    apiUrl: 'https://flag.example.com/api/v4',
    projectId: '7',
    mergeRequestIid: '8',
    token: 't',
  });
  assert.deepEqual(config, {
    apiUrl: 'https://flag.example.com/api/v4',
    project: { id: '7' },
    mergeRequestIid: '8',
    token: 't',
  });
  delete process.env.CI_API_V4_URL;
});

const isConfigError = (pattern: RegExp) => (error: unknown) =>
  error instanceof ConfigError && pattern.test(error.message);

test('parseMergeRequestUrl takes the API URL, the project path, and the IID', () => {
  assert.deepEqual(parseMergeRequestUrl('http://192.168.6.15/rplb/backend/-/merge_requests/192'), {
    apiUrl: 'http://192.168.6.15/api/v4',
    projectPath: 'rplb/backend',
    mergeRequestIid: '192',
  });
});

test('parseMergeRequestUrl ignores the parts after the IID, the query, and the fragment', () => {
  assert.deepEqual(parseMergeRequestUrl('https://host/a/b/c/-/merge_requests/7/diffs?view=inline#note_1'), {
    apiUrl: 'https://host/api/v4',
    projectPath: 'a/b/c',
    mergeRequestIid: '7',
  });
});

test('parseMergeRequestUrl decodes the escapes in the project path', () => {
  assert.equal(parseMergeRequestUrl('https://host/my%20group/app/-/merge_requests/1').projectPath, 'my group/app');
});

test('parseMergeRequestUrl uses --gitlab-url, and removes its server path from the project path', () => {
  assert.deepEqual(
    parseMergeRequestUrl('http://host/gitlab/team/app/-/merge_requests/3', 'http://host/gitlab/api/v4'),
    { apiUrl: 'http://host/gitlab/api/v4', projectPath: 'team/app', mergeRequestIid: '3' },
  );
  assert.equal(
    parseMergeRequestUrl('http://host/team/app/-/merge_requests/3', 'http://other/api/v4/').projectPath,
    'team/app',
  );
});

test('parseMergeRequestUrl rejects a URL that is not on the server of --gitlab-url', () => {
  assert.throws(
    () => parseMergeRequestUrl('http://host/team/app/-/merge_requests/3', 'http://host/gitlab/api/v4'),
    isConfigError(/--mr-url.*--gitlab-url/),
  );
});

test('parseMergeRequestUrl rejects a URL of another form, and shows the expected form', () => {
  for (const url of [
    'not a url',
    'ftp://host/a/b/-/merge_requests/1',
    'https://host/a/b/merge_requests/1',
    'https://host/a/b/-/merge_requests/x',
    'https://host/a/b/-/issues/1',
    'https://host/-/merge_requests/1',
    'https://host/a%zz/b/-/merge_requests/1',
  ]) {
    assert.throws(() => parseMergeRequestUrl(url), isConfigError(/merge_requests\/<iid>/), url);
  }
});

test('loadGitlabConnectionConfig takes --mr-url over --project-id, --mr, and the CI variables', () => {
  for (const name of GITLAB_VARS) delete process.env[name];
  process.env.CI_API_V4_URL = 'https://env.example.com/api/v4';
  process.env.CI_PROJECT_ID = '1';
  process.env.CI_MERGE_REQUEST_IID = '2';
  process.env.GITLAB_TOKEN = 'env-token';
  const config = loadGitlabConnectionConfig({
    mrUrl: 'https://host/team/app/-/merge_requests/30',
    projectId: '5',
    mergeRequestIid: '9',
  });
  assert.deepEqual(config, {
    apiUrl: 'https://host/api/v4',
    project: { path: 'team/app' },
    mergeRequestIid: '30',
    token: 'env-token',
  });
  for (const name of GITLAB_VARS) delete process.env[name];
});

test('loadGitlabConnectionConfig with --mr-url still needs the token', () => {
  for (const name of GITLAB_VARS) delete process.env[name];
  assert.throws(
    () => loadGitlabConnectionConfig({ mrUrl: 'https://host/team/app/-/merge_requests/30' }),
    isConfigError(/GITLAB_TOKEN/),
  );
});

test('isMergeRequestPipeline is true for a --mr-url value without CI_MERGE_REQUEST_IID', () => {
  delete process.env.CI_MERGE_REQUEST_IID;
  assert.equal(isMergeRequestPipeline({ mrUrl: 'https://host/a/-/merge_requests/1' }), true);
});
