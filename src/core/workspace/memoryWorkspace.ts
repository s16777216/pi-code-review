import type { CodeWorkspace, GrepLine, GrepOptions, WorkspaceError } from '../types.ts';
import { expandBraces } from './gitWorkspace.ts';

/** How a test gives the files: a map of path to text, or one function that
 * answers a `read` (the old `getFileContent` form). */
export type MemoryFiles =
  Record<string, string> | ((path: string) => string | WorkspaceError | Promise<string | WorkspaceError>);

function globToRegExp(glob: string): RegExp {
  let source = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] as string;
    if (char === '*') {
      if (glob[index + 1] === '*') {
        index += 1;
        if (glob[index + 1] === '/') {
          index += 1;
          source += '(?:.*/)?';
        } else {
          source += '.*';
        }
      } else {
        source += '[^/]*';
      }
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

function inside(path: string, directory: string | undefined): boolean {
  if (directory === undefined || directory === '' || directory === '.') return true;
  const prefix = directory.replace(/\/+$/, '');
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** A `CodeWorkspace` that holds its files in memory, for tests of the engine
 * and the tools: no `git`, no directory. It does not apply the sandbox. */
export function memoryWorkspace(files: MemoryFiles = {}): CodeWorkspace {
  const paths = () => (typeof files === 'function' ? [] : Object.keys(files).sort());

  return {
    headSha: '0'.repeat(40),
    async open() {},
    async close() {},
    async read(path) {
      if (typeof files === 'function') return files(path);
      const text = files[path];
      return text === undefined ? { error: `"${path}" does not exist.` } : text;
    },
    async grep(options: GrepOptions) {
      if (typeof files === 'function') return { error: 'grep is not available in this workspace.' };
      const regexp = new RegExp(
        options.literal === true ? options.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : options.pattern,
        options.ignoreCase === true ? 'i' : '',
      );
      const lines: GrepLine[] = [];
      let truncated = false;
      for (const path of paths()) {
        if (!inside(path, options.path)) continue;
        const text = (files as Record<string, string>)[path] as string;
        const rows = text.split('\n');
        rows.forEach((row, index) => {
          if (!regexp.test(row)) return;
          if (lines.filter((line) => line.match).length >= options.limit) {
            truncated = true;
            return;
          }
          lines.push({ path, line: index + 1, text: row, match: true });
        });
      }
      return { lines, truncated };
    },
    async find({ pattern, directory, limit }) {
      const matchers = (expandBraces(pattern) ?? []).map(globToRegExp);
      const found = paths().filter((path) => inside(path, directory) && matchers.some((matcher) => matcher.test(path)));
      return { paths: found.slice(0, limit), truncated: found.length > limit };
    },
    async ls(directory, limit) {
      const base =
        directory === undefined || directory === '' || directory === '.' ? '' : `${directory.replace(/\/+$/, '')}/`;
      const entries = new Set<string>();
      for (const path of paths()) {
        if (!path.startsWith(base)) continue;
        const rest = path.slice(base.length);
        const slash = rest.indexOf('/');
        entries.add(slash === -1 ? rest : `${rest.slice(0, slash)}/`);
      }
      const sorted = [...entries].sort();
      return { entries: sorted.slice(0, limit), truncated: sorted.length > limit };
    },
  };
}
