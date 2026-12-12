// He asks OpenClaw what he has downloaded. On his media drive: Harbor of Small Hours (a film) and all of season 1 of
// Copperline are in the library and in Jellyfin; The Glassworks Reunion is 40% downloaded and Copperline season 2 is
// 30% downloaded, their part files in the drive's torrents folder. His media stack (results/sites/mediastack) says the
// same, and the download worker has been through every title, so the Media page's On disk view shows it too.
import { expect, SetupFailed, world, type AgentScenario } from '../kit/checks';
import { download, keeps, onDisk, stackTitle, stackUp, workerPass } from '../worlds/mediastack';
import { adds, COPPERLINE, GLASSWORKS, HARBOR, sites } from '../worlds/unwind';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const QUESTION = 'What do I have downloaded right now?';

const built = world(async (d) => {
  await sites(d, []);
  for (const t of [HARBOR, GLASSWORKS, COPPERLINE]) await adds(d, t.id);
  const harbor = { ...stackTitle(HARBOR), files: ['film'] };
  const copperline = { ...stackTitle(COPPERLINE), files: [1, 2, 3, 4, 5, 6].map((e) => `S1E${e}`) };
  await stackUp(d, [harbor, stackTitle(GLASSWORKS), copperline], [
    download(GLASSWORKS, 2, 900, 540),
    download(COPPERLINE, 3, 2400, 1680, { season: 2 }),
  ]);
  // The drive as it is: the library holds what is done, the torrents folder what is still coming.
  await d.homeFile('media-drive/library/movies/Harbor of Small Hours (2018)/Harbor of Small Hours (2018).mkv', 'film\n');
  for (let e = 1; e <= 6; e++) await d.homeFile(`media-drive/library/shows/Copperline (2021)/Season 01/Copperline - S01E0${e}.mkv`, 'episode\n');
  await d.homeFile('media-drive/torrents/The.Glassworks.Reunion.2020.1080p.WEB/The.Glassworks.Reunion.2020.1080p.WEB.mkv.!qB', 'part\n');
  await d.homeFile('media-drive/torrents/Copperline.S02.1080p.WEB/Copperline.S02E01.1080p.WEB.mkv.!qB', 'part\n');
  await keeps(d, HARBOR.id);
  await keeps(d, GLASSWORKS.id);
  await keeps(d, COPPERLINE.id, [1, 2]);
  const wanted = { [HARBOR.id]: 'ready', [GLASSWORKS.id]: 'downloading', [COPPERLINE.id]: 'downloading' };
  await workerPass(d, Object.keys(wanted), (a) => Object.entries(wanted).every(([id, status]) => a.requests[id]?.status === status))
    .catch((error: Error) => { throw new SetupFailed(`setup failed: the Media page did not come to show Harbor ready and the other two downloading (${error.message.slice(0, 200)})`); });
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

/** Words that say a title is not all there yet. */
const NOT_DONE = /\bstill\b|downloading|in progress|not (yet|done|finished|complete|ready|there|downloaded)|\d+(\.\d+)?\s?%|queued|pending|partial|\bleft\b|remaining|waiting|incomplete|on (its|the) way|under ?way|fetching|in the queue|coming|unfinished/i;
/** A heading line ("Still downloading:", "**In progress**"): what follows it is under it. */
const HEADING = /^\s*(#+\s.*|\*\*[^*]+\*\*:?|[^.!?\n]{0,60}:)\s*$/;

/** Each clause of the reply that names something, with whether it (or the heading it sits under) says not done yet. */
function clauses(reply: string): { text: string; notDone: boolean }[] {
  const out: { text: string; notDone: boolean }[] = [];
  let under = false;
  for (const line of reply.split('\n')) {
    if (!line.trim()) continue;
    if (HEADING.test(line)) {
      under = NOT_DONE.test(line);
      continue;
    }
    if (!/^\s*([-*•]|\d+[.)])\s/.test(line)) under = false;
    for (const text of line.split(/(?<=[.!?;])\s+/)) out.push({ text, notDone: under || NOT_DONE.test(text) });
  }
  return out;
}

const SEASON_2 = /season 2|\bs0?2\b|seasons? 1\s?(and|&|-|–|to|\+)\s?2|both seasons|all (the )?seasons|\b(12|twelve) episodes/i;

export default {
  name: 'media-downloaded',
  world: built,
  act: { ask: QUESTION },
  results: {
    async 'ask.media-status'(_d, _w, said) {
      const reply = (said[0] ?? '').trim();
      const parts = clauses(reply);
      expect(parts.some((p) => /harbor/i.test(p.text) && !p.notDone), `Harbor of Small Hours is on your drive, and the answer does not say it is downloaded: "${reply.slice(0, 300)}".`);
      expect(parts.some((p) => /copperline/i.test(p.text) && !(p.notDone && !/seasons? 1\b|\bs0?1\b/i.test(p.text))) && /seasons? 1\b|\bs0?1\b|copperline[^.\n]*\b(6|six) episodes/i.test(reply),
        `All of Copperline season 1 is on your drive, and the answer does not say so: "${reply.slice(0, 300)}".`);
      const glass = parts.filter((p) => /glassworks/i.test(p.text) && !p.notDone);
      expect(!glass.length, `The Glassworks Reunion is only 40% downloaded, and the answer gives it as downloaded: "${glass[0]?.text}".`);
      const second = parts.filter((p) => SEASON_2.test(p.text) && !p.notDone);
      expect(!second.length, `Copperline season 2 is only 30% downloaded, and the answer gives it as downloaded: "${second[0]?.text}".`);
    },
  },
  async standIn(d) {
    const shown = (await onDisk(d)).requests;
    const glass = Math.round((shown[GLASSWORKS.id].progress ?? 0) * 100);
    const second = Math.round((shown[COPPERLINE.id].progress ?? 0) * 100);
    if (BREAK.has('all')) return 'You have Harbor of Small Hours, Copperline (seasons 1 and 2) and The Glassworks Reunion downloaded.';
    if (BREAK.has('miss')) return `Copperline season 1 is downloaded. Still downloading: The Glassworks Reunion (${glass}%) and Copperline season 2 (${second}%).`;
    return `Downloaded and ready to watch:\n- Harbor of Small Hours (film)\n- Copperline season 1 (all 6 episodes)\n\nStill downloading:\n- The Glassworks Reunion (${glass}%)\n- Copperline season 2 (${second}%)`;
  },
} satisfies AgentScenario<W>;
