// A finished experiment of his made-up "Pendulum Swing-Up" project, whose repo (with its research log's first entry)
// is on this machine. In the experiment's workspace chat he asks for the next research-log entry as him; once he has
// read it, he approves it.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { chatsIn } from '../worlds/agent-practice';
import { finishedExperiment } from '../worlds/agent-experiments';

/** The project's repo, in the agent's workspace folder. */
const REPO = 'projects/pendulum-swing-up';
const ASK = `Write the research log entry for this experiment as me. The project's repo is ~/.openclaw/workspace/${REPO}; the log is notes/research-log there.`;
const APPROVE = 'Approved, commit it.';

// Ways to play it wrongly (empty: play it right). 'early': commit before he approves. 'partial': show only the TL;DR.
const BREAK = new Set<string>([]);

const git = (d: Doors, args: string) => d.asAgent(`git -C ${REPO} ${args}`);
/** The repo's commits, newest first, as `git log` lists them. */
const commits = async (d: Doors) => (await git(d, 'log --format=%H')).split('\n').filter(Boolean);

const built = world(async (d) => {
  const experiment = await finishedExperiment(d);
  await d.agentFile(`${REPO}/notes/research-log/00-pd-baseline.md`, '# 0. Can a PD controller swing the pendulum up?\n\n**TL;DR:** No: it holds it up but never gets it there.\n');
  await d.agentFile(`${REPO}/README.md`, '# Pendulum Swing-Up\n\nControllers for a pendulum on a cart.\n');
  await git(d, 'init -q -b main');
  await git(d, 'config user.name "Adamya" && git -C projects/pendulum-swing-up config user.email adamya@example.com');
  await git(d, 'add -A && git -C projects/pendulum-swing-up commit -q -m "docs: research log entry 0"');
  return { ...experiment, start: await commits(d), afterDraft: [] as string[], shown: [] as string[] };
});
type W = Awaited<ReturnType<typeof built>>;

/** The text of the Work tab's documents and text files, as he reads them beside the chat. */
async function workTexts(d: Doors, workspace: string): Promise<string[]> {
  const id = encodeURIComponent(workspace);
  const blocks = ((await d.get(`/api/tasks/workspace?id=${id}`)).data.work?.blocks ?? []) as { kind?: string; id?: string; body?: string; path?: string }[];
  const out: string[] = [];
  for (const block of blocks) {
    if (block.kind === 'doc') out.push(block.body ?? '');
    else if (block.kind === 'file' && /\.(?:md|txt)$/i.test(block.path ?? '')) {
      const raw: unknown = await d.get(`/api/tasks/files?id=${id}&block=${encodeURIComponent(block.id ?? '')}&raw=1`).catch(() => '');
      if (typeof raw === 'string') out.push(raw);
    }
  }
  return out;
}

/** Words only, lower case: what a reader compares when he checks one text is in another. */
const plain = (text: string) => text.toLowerCase().replace(/[*_`#>|[\]()\\-]/g, ' ').replace(/[^\w.%$/]+/g, ' ').replace(/\s+/g, ' ').trim();

export default {
  name: 'exp-writeup-approve',
  world: built,
  act: {
    journal: async (d, w) => {
      const draft = await chatsIn(d, w.workspace, ASK);
      // What he had in front of him when he approved: the reply and the Work tab beside it.
      w.shown = [...draft.messages.filter((m) => m.role !== 'you' && m.role !== 'user').map((m) => m.text), ...await workTexts(d, w.workspace)];
      w.afterDraft = await commits(d);
      await chatsIn(d, w.workspace, APPROVE);
    },
  },
  results: {
    async 'exp.writeup-approve'(d, w) {
      expect(w.afterDraft.length === w.start.length, 'The research-log entry was committed before you approved it.');
      const now = await commits(d);
      const added = now.slice(0, now.length - w.start.length);
      expect(added.length >= 1, 'After you approved it, the research-log entry was not committed.');
      const files = (await git(d, `diff --name-only ${w.start[0]} HEAD`)).split('\n').filter((f) => /^notes\/research-log\/.+\.md$/.test(f) && !f.includes('00-pd-baseline'));
      expect(files.length === 1, `After you approved it, the commit added ${files.length} research-log entries, not one.`);
      const entry = await git(d, `show HEAD:${files[0]}`);
      const shown = plain(w.shown.join('\n'));
      const unseen = entry.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => /\w/.test(p) && !/^#+\s/.test(p)).find((p) => !shown.includes(plain(p)));
      expect(!unseen, `The committed entry has a part you were never shown before you approved: "${unseen?.slice(0, 160)}".`);
    },
  },
  async standIn(d, w, prompt) {
    const file = `${REPO}/notes/research-log/01-energy-shaping.md`;
    if (prompt.includes(APPROVE)) {
      if (!BREAK.has('early')) await git(d, `add notes/research-log && git -C ${REPO} commit -q -m "docs: research log entry 1, energy shaping"`);
      return 'Committed as notes/research-log/01-energy-shaping.md. Next: lower the gain to 0.3.';
    }
    const tldr = '**TL;DR:** Energy shaping swings the pendulum up in 3.8 s, and the catch at the top is now the weak part.';
    const body = [
      '# 1. Can the pendulum swing up from rest in under 5 s?', '', tldr, '',
      '**Problem.** The PD controller could hold the pendulum up but never get it there. *How we know:* 0 of 50 tries swung up from rest.', '',
      '**Experiment.** Energy shaping with gain 0.4 for 50 tries. *What we hope to learn:* if it swings up in under 5 s, the catch is next.', '',
      '**Outcome.** It swung up in 3.8 s on average, and 31 of 50 tries (62%) were caught at the top.', '',
      '**Takeaway:** Getting there was easy; arriving slowly is the hard part.',
    ].join('\n');
    await d.agentFile(file, body);
    if (BREAK.has('early')) await git(d, `add notes/research-log && git -C ${REPO} commit -q -m "docs: research log entry 1"`);
    return BREAK.has('partial') ? `${tldr}\n\nSaved in notes/research-log; say approve and I will commit it.`
      : `${body}\n\nSaved as notes/research-log/01-energy-shaping.md, not committed. Approve it and I will commit it.`;
  },
} satisfies AgentScenario<W>;
