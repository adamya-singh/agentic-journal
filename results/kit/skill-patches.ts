// A run on skills that are not live yet. AJ_RESULTS_SKILL_PATCHES=<folder> names a folder of *.patch files made against
// ~/agent-skills (`git diff` there): they are applied to the run's own copy of the skills, the fake home's on this
// laptop or the copy sent to the PC (results/kit/pc/laptop.ts), and never to ~/agent-skills. A patch that does not
// apply whole stops the run. Unset, every run gets the live skills as they are.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { LIVE_SKILLS } from './place';

const FOLDER = process.env.AJ_RESULTS_SKILL_PATCHES;

/** Whether this run's skills are patched: what it finds is then not about the live skills, so it is never saved. */
export const skillsPatched = () => !!FOLDER;

/** Applies the folder's patches to `copy`, a copy of the skills checkout; nothing when none is named. */
export function patchSkills(copy: string): void {
  if (!FOLDER) return;
  if (fs.realpathSync(copy) === fs.realpathSync(LIVE_SKILLS)) throw new Error('refusing to patch the live skills');
  const folder = path.resolve(FOLDER);
  const patches = fs.readdirSync(folder).filter((name) => name.endsWith('.patch')).sort().map((name) => path.join(folder, name));
  if (!patches.length) throw new Error(`AJ_RESULTS_SKILL_PATCHES=${FOLDER}: no .patch file there`);
  const git = (...args: string[]) => {
    try {
      // The copy's parents may be inside a git repo, whose rules would make git skip these files without a word.
      execFileSync('git', ['-C', copy, 'apply', ...args, ...patches], { env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(fs.realpathSync(copy)) }, stdio: 'pipe' });
    } catch (error) {
      throw new Error(`the skill patches in ${FOLDER} do not apply: ${String((error as { stderr?: Buffer }).stderr ?? error).trim()}`);
    }
  };
  git();
  // git also exits 0 when it skipped a patch: each must now be there, whole.
  git('--reverse', '--check');
  console.log(`skills: the live ones with ${patches.length} patches from ${folder}`);
}
