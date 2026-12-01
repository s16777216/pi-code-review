import { ConfigError, requireSetting } from '../../settings.ts';

/** The GitLab fields that `publish` needs. It takes the project and the merge
 * request from the findings file (`publish-target-from-findings` design). */
export interface GitlabPublishConfig {
  apiUrl: string;
  /** A GitLab personal or project access token (not a GitLab CI job token —
   * see `design.md`'s "Auth: always a personal/project access token"
   * decision), sent under the `PRIVATE-TOKEN` header. */
  token: string;
}

/** The project of the merge request: its numeric ID from `--project-id` or
 * `CI_PROJECT_ID`, or its path from `--mr-url`. A path is changed to the
 * numeric ID before the review reads the merge request (`add-mr-url-flag`). */
export type GitlabProjectRef = { id: string } | { path: string };

/** The GitLab fields that `review` needs: the publish fields, plus the merge
 * request to read. */
export interface GitlabConnectionConfig extends GitlabPublishConfig {
  project: GitlabProjectRef;
  mergeRequestIid: string;
}

/** CLI-argument values for the GitLab connection fields, each taking
 * priority over its matching environment variable: a CLI flag wins whenever
 * it is given, and the environment variable is used only when the flag is
 * absent.
 *
 * `token` is a secret. Passing it as a CLI flag puts it in shell history
 * and in `ps`/`/proc/<pid>/cmdline` output for anyone else on the machine to
 * read for as long as the process runs. This is a known, accepted trade-off
 * for local convenience (pulling a secret from a local secret manager into a
 * one-off command), not a recommended default — prefer the environment
 * variable whenever that is practical. */
export interface GitlabConnectionOverrides {
  apiUrl?: string;
  projectId?: string;
  mergeRequestIid?: string;
  token?: string;
  /** The web URL of a merge request. It wins over `projectId`,
   * `mergeRequestIid`, and their variables. `apiUrl` wins over its origin. */
  mrUrl?: string;
}

/** What a merge request URL names. */
export interface MergeRequestUrlParts {
  apiUrl: string;
  projectPath: string;
  mergeRequestIid: string;
}

const MR_URL_FORM = 'https://<gitlab-host>/<group>/<project>/-/merge_requests/<iid>';
const MR_PATH = /^\/(.+?)\/-\/merge_requests\/(\d+)(?:\/.*)?$/;

/** Takes the API URL, the project path, and the merge request IID from the web
 * URL of a merge request. The query and the parts after the IID are ignored.
 * With `gitlabUrl` (the `--gitlab-url` value), that is the API URL, and the
 * project path loses the path of that GitLab server. Throws `ConfigError`
 * for a URL of another form. */
export function parseMergeRequestUrl(mrUrl: string, gitlabUrl?: string): MergeRequestUrlParts {
  const invalid = () =>
    new ConfigError(`--mr-url is not a GitLab merge request URL: ${mrUrl}. Expected ${MR_URL_FORM}`);
  let url: URL;
  try {
    url = new URL(mrUrl);
  } catch {
    throw invalid();
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalid();
  const match = MR_PATH.exec(url.pathname);
  if (!match) throw invalid();
  let path: string;
  try {
    path = match[1]!.split('/').map(decodeURIComponent).join('/');
  } catch {
    throw invalid();
  }
  let apiUrl = `${url.origin}/api/v4`;
  if (gitlabUrl !== undefined) {
    apiUrl = gitlabUrl;
    let server: URL;
    try {
      server = new URL(gitlabUrl);
    } catch {
      throw new ConfigError(`--gitlab-url is not a URL: ${gitlabUrl}`);
    }
    const serverPath = server.pathname
      .replace(/\/+$/, '')
      .replace(/\/api\/v4$/, '')
      .replace(/^\/+/, '');
    if (serverPath !== '') {
      if (!path.startsWith(`${serverPath}/`)) {
        throw new ConfigError(`--mr-url ${mrUrl} is not on the GitLab server of --gitlab-url ${gitlabUrl}`);
      }
      path = path.slice(serverPath.length + 1);
    }
  }
  return { apiUrl, projectPath: path, mergeRequestIid: match[2]! };
}

/** True when the pipeline is a merge request pipeline. Checked before `loadReviewConfig()`,
 * since a non-MR pipeline should skip the review without needing the other variables.
 * A CLI `--mr` value wins over `CI_MERGE_REQUEST_IID` when both are present, and
 * a `--mr-url` value always names a merge request. */
export function isMergeRequestPipeline(overrides: { mergeRequestIid?: string; mrUrl?: string } = {}): boolean {
  return Boolean(overrides.mrUrl ?? overrides.mergeRequestIid ?? process.env.CI_MERGE_REQUEST_IID);
}

/** Reads the GitLab settings for `publish`, in this order: `CI_API_V4_URL`,
 * `GITLAB_TOKEN`. It never reads the project or the merge request. */
export function loadGitlabPublishConfig(overrides: GitlabConnectionOverrides): GitlabPublishConfig {
  return {
    apiUrl: requireSetting('CI_API_V4_URL', overrides.apiUrl),
    token: requireSetting('GITLAB_TOKEN', overrides.token),
  };
}

/** Reads the GitLab connection settings for `review`, in this order: `CI_API_V4_URL`,
 * `CI_PROJECT_ID`, `CI_MERGE_REQUEST_IID`, `GITLAB_TOKEN`. The first one
 * that is missing is named in the `ConfigError`. A `--mr-url` value gives the
 * first three, and the `--project-id` and `--mr` values are then ignored. */
export function loadGitlabConnectionConfig(overrides: GitlabConnectionOverrides): GitlabConnectionConfig {
  if (overrides.mrUrl !== undefined) {
    const parts = parseMergeRequestUrl(overrides.mrUrl, overrides.apiUrl);
    return {
      apiUrl: parts.apiUrl,
      project: { path: parts.projectPath },
      mergeRequestIid: parts.mergeRequestIid,
      token: requireSetting('GITLAB_TOKEN', overrides.token),
    };
  }
  return {
    apiUrl: requireSetting('CI_API_V4_URL', overrides.apiUrl),
    project: { id: requireSetting('CI_PROJECT_ID', overrides.projectId) },
    mergeRequestIid: requireSetting('CI_MERGE_REQUEST_IID', overrides.mergeRequestIid),
    token: requireSetting('GITLAB_TOKEN', overrides.token),
  };
}
