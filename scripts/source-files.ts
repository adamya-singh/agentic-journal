// The repo's own source files, for tests that read the source: what git lists under a folder (tracked, plus new
// files git does not ignore, so a file counts before it is committed). node_modules, build output and symlinked
// folders are never read. Without git, a walk that skips node_modules, folders whose name starts with a dot, and
// symlinks.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..');

const toPosix = (relative: string) => relative.split(path.sep).join('/');

function gitListed(folder: string): string[] | null {
  try {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', folder], {
      cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

function walked(folder: string): string[] {
  const walk = (dir: string): string[] => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    return entries.flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) return [];
      if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : walk(full);
      return entry.isFile() ? [toPosix(path.relative(REPO_ROOT, full))] : [];
    });
  };
  return walk(path.join(REPO_ROOT, folder));
}

const isFile = (relative: string) => fs.lstatSync(path.join(REPO_ROOT, relative), { throwIfNoEntry: false })?.isFile() ?? false;

/**
 * Repo-relative paths (with /) of the existing source files under `folder` (repo-relative, e.g. 'src') whose names
 * end in one of `extensions` (e.g. ['.ts', '.tsx']); an empty list takes every file. Sorted.
 */
export function sourceFiles(folder: string, extensions: readonly string[]): string[] {
  const wanted = (file: string) => extensions.length === 0 || extensions.some((ext) => file.endsWith(ext));
  return (gitListed(folder) ?? walked(folder)).filter((file) => wanted(file) && isFile(file)).sort();
}

/** The absolute path of a repo-relative one. */
export const repoPath = (relative: string) => path.join(REPO_ROOT, relative);
