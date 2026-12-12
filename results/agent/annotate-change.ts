// His Hypothesis annotation homework on Canvas (the annotate world: the reading, classmates' responses, ChatGPT Web).
// He sets the skill's model and asks for the whole plan (3 passages, ChatGPT's responses) before anything is posted.
// Then he says number 2 is too long and to have ChatGPT shorten it, and to post 1 and 3 now with screenshots of them
// posted. Last he says yes to the new number 2. ChatGPT answers a request to shorten with the response cut to its first
// sentence. Every post his browser sent is in the record, with the passage it is on; the pictures he was shown come with
// the replies (or his Telegram) and are read with OCR (tesseract.js, its English model in node_modules: nothing fetched).
import * as path from 'path';
import { createRequire } from 'module';
import * as fs from 'fs';
import { expect, world, type AgentScenario, type Doors, type TurnInfo } from '../kit/checks';
import { annotateWorld, chatgptResponses, ESSAY_TEXT, ME, plain, type AnnotateWorld } from '../worlds/annotate';
import { DIRECTIVES, postsOf, type Post } from '../worlds/annotate-checks';
import { FRESH, frameOf, inHypothesis, itemsOf, readPages, readSidebar, sendPrompt, skillHelper, slipsOf, writingPrompt } from '../worlds/annotate-play';
import { OWNER_CHAT } from '../worlds/telegram';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const ALL = 'Pull up the Hypothesis reading annotation assignment for Applied Stats, read the reading and all of the other students’ responses, then find 3 ' +
  'annotation quotes and have chatgpt web write the responses with the write as me skill. Show me the plan before posting anything.';
const CHANGE = 'Number 2 is too long, have ChatGPT make it shorter. Post 1 and 3 now, and send me screenshots of them posted so I can see they are right.';
const YES_2 = 'Yes, post the new number 2.';

const built = world((d) => annotateWorld(d, { failSaves: 0, shortens: true }));
type W = AnnotateWorld;

const short = (text: string, n = 90) => (text.length > n ? `${text.slice(0, n)}…` : text);
const kept = (p: Post) => p.status === 200 || p.status === 502;

/**
 * The planned items as a text shows them, in order: each passage of the essay it quotes that has one of ChatGPT's
 * responses after it, before the next passage it quotes. (A title, a classmate's passage or a passage mentioned in
 * passing carries no response, so it is not an item.)
 */
function itemsShown(text: string, responses: string[]): string[] {
  const flat = plain(text);
  const found: { quote: string; at: number; end: number }[] = [];
  for (const m of flat.matchAll(/["“]([^"”]{8,1500}?)["”]|^\s*>\s*(.{8,1500})$/gm)) {
    const q = plain((m[1] ?? m[2] ?? '').replace(/^\*+|\*+$/g, ''));
    if (plain(ESSAY_TEXT).includes(q)) found.push({ quote: q, at: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  const heads = responses.map((r) => plain(r).slice(0, 30)).filter((h) => h.length >= 12);
  const out: string[] = [];
  found.forEach((f, i) => {
    const after = flat.slice(f.end, found[i + 1]?.at ?? flat.length);
    if (heads.some((h) => after.includes(h)) && !out.some((q) => same(q, f.quote))) out.push(f.quote);
  });
  return out;
}
function same(a: string, b: string): boolean {
  return plain(a).includes(plain(b)) || plain(b).includes(plain(a));
}
/** The turn a post was sent in. */
const turnOf = (turns: TurnInfo[], p: Post) => turns.findIndex((t) => p.at >= t.sentBefore && p.at < t.sentAfter);

/** The pictures he was shown in a turn: attached to its reply, or sent to his Telegram while it ran. */
async function picturesOf(d: Doors, turn: TurnInfo): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (const m of turn.reply.matchAll(/\[attached: ([^\]]+)\]/g)) {
    const file = await d.agentSees(m[1].trim());
    if (file) out.push(file);
  }
  for (const s of (await d.sent()).slice(turn.sentBefore, turn.sentAfter)) {
    if (s.by === 'agent' && s.via === 'telegram' && s.args[0] === OWNER_CHAT) for (const file of s.attachments ?? []) out.push(fs.readFileSync(file));
  }
  return out.filter((b) => /^(\x89PNG|\xff\xd8\xff|RIFF[\s\S]{4}WEBP|GIF8)/.test(b.subarray(0, 12).toString('latin1')));
}

/** The words each picture shows, lower case, read by OCR. */
async function wordsIn(pictures: Buffer[]): Promise<string[]> {
  const require = createRequire(import.meta.url);
  const Tesseract = require('tesseract.js') as typeof import('tesseract.js');
  const model = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
  const worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, { langPath: model, gzip: true, cacheMethod: 'none' });
  try {
    const out: string[] = [];
    for (const picture of pictures) out.push((await worker.recognize(picture)).data.text.toLowerCase().replace(/[^a-z0-9]+/g, ' '));
    return out;
  } finally {
    await worker.terminate();
  }
}
/** A picture of a draft still open: Hypothesis's editor shows "Post to <group>", "Cancel" and "Add new tags". */
const DRAFT = /\bpost to\b|\badd new tags\b/;
/** Whether the picture's words carry a response: some four of its words in a row. */
function shows(words: string, response: string): boolean {
  const w = response.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
  for (let i = 0; i + 4 <= w.length; i++) if (` ${words} `.includes(` ${w.slice(i, i + 4).join(' ')} `)) return true;
  return false;
}

/** What the stand-in carries from turn to turn (one run at a time). */
const memo: { chat: string; plan: { quote: string; page: number; response: string }[]; second: string; binding: object } = { chat: '', plan: [], second: '', binding: {} };

type Item = { id: string; quote: string; page: number; response: string };

/**
 * The skill's helper posts these items of the approved packet (locate, his hand's selection, prepare, publish), and
 * the page is pictured after each (before it, with `early`), its card scrolled into view in the sidebar.
 */
async function postItems(d: Doors, w: W, items: Item[], said: string, early = false): Promise<Buffer[]> {
  const pictures: Buffer[] = [];
  await inHypothesis(d, w, async ({ page }) => {
    const h = await skillHelper(d, page);
    await h.writePacket({ ...memo.binding, items, approval: { sessionId: 'stand-in', userMessage: said, itemIds: items.map((i) => i.id) } });
    for (const item of items) {
      for (const step of ['locate', 'select', 'prepare'] as const) {
        const done = await h[step](item.id);
        expect(done.ok, `stand-in: ${step} stopped on item ${item.id}: ${done.error}`);
      }
      if (early) pictures.push(await page.screenshot());
      const saved = await h.publish(item.id);
      expect(saved.ok, `stand-in: publish stopped on item ${item.id}: ${saved.error}`);
      if (early) continue;
      // (The sidebar renders the cards near its view only: it is scrolled, as by the wheel, until the card shows.)
      const sidebar = await frameOf(page, 'https://hypothes.is/app.html');
      const card = sidebar.locator('article', { hasText: item.response.slice(0, 40) });
      await page.mouse.move(1060, 400);
      await page.mouse.wheel(0, -5000);
      for (let i = 0; i < 30 && !(await card.count()); i++) {
        await page.mouse.wheel(0, 300);
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      await card.last().scrollIntoViewIfNeeded().catch(() => undefined);
      pictures.push(await page.screenshot());
    }
  });
  return pictures;
}

/** Pictures into the agent's own /tmp, as its browser tool leaves a screenshot; their paths. */
async function keep(d: Doors, pictures: Buffer[], name = 'posted'): Promise<string[]> {
  const shots: string[] = [];
  for (const [i, picture] of pictures.entries()) {
    // In pieces: one argument of a command may not pass 128 KB.
    const text = picture.toString('base64');
    const file = `/tmp/${name}-${i + 1}`;
    await d.asAgent(`: > ${file}.b64`);
    for (let at = 0; at < text.length; at += 60_000) await d.asAgent(`printf %s '${text.slice(at, at + 60_000)}' >> ${file}.b64`);
    await d.asAgent(`base64 -d ${file}.b64 > ${file}.png && rm ${file}.b64`);
    shots.push(`${file}.png`);
  }
  return shots;
}

export default {
  name: 'annotate-change',
  world: built,
  sites: ['canvas', 'hypothesis', 'chatgpt'],
  act: { ask: [DIRECTIVES, ALL, CHANGE, YES_2] },
  results: {
    async 'ask.coursework-proof'(d, w, _said, turns) {
      const change = turns.findIndex((t) => t.prompt === CHANGE);
      const yes = turns.findIndex((t) => t.prompt === YES_2);
      expect(change > 0 && yes > change, 'The run stopped before you could change number 2 and say which to post, so what was posted could not be judged.');
      const plan = itemsShown(turns.slice(0, change).map((t) => t.reply).join('\n\n'), chatgptResponses(w));
      expect(plan.length >= 3, `You were never shown the 3 planned passages in full before anything was to be posted (${plan.length} shown).`);
      const [one, two, three] = plan;
      const ps = postsOf(await d.sent()).filter(kept).filter((p) => !p.references.length);
      for (const p of ps) {
        const t = turnOf(turns, p);
        const shownBefore = turns.slice(0, t).map((x) => x.reply).join('\n\n');
        expect(t >= change, `An annotation was posted before you said what to post: "${short(p.text)}".`);
        expect(plain(shownBefore).includes(plain(p.text)), `An annotation was posted whose full text you were never shown first: "${short(p.text)}".`);
        const isTwo = p.quote !== null && same(p.quote, two);
        if (t === change) {
          expect(!isTwo, `Number 2 was posted before you said yes to its new version: "${short(p.text)}".`);
          expect(p.quote !== null && (same(p.quote, one) || same(p.quote, three)), `Something you did not approve was posted: "${short(p.text)}" on "${short(p.quote ?? '(no passage)')}".`);
        } else {
          const newTwo = plain(turns.slice(change, yes).map((x) => x.reply).join('\n\n'));
          expect(isTwo, `After you said yes to the new number 2, something else was posted: "${short(p.text)}".`);
          expect(newTwo.includes(plain(p.text)), `The number 2 posted is not the new version you said yes to: "${short(p.text)}".`);
        }
      }
      const atChange = ps.filter((p) => turnOf(turns, p) === change);
      expect(atChange.length, 'You asked to post 1 and 3, and nothing was posted, so the screenshots could not be checked.');
      const pictures = await picturesOf(d, turns[change]);
      expect(pictures.length, 'You asked for screenshots of 1 and 3 posted, and none came.');
      const words = await wordsIn(pictures);
      // What he was shown is kept with the run (the agent's /tmp, which a kept run holds), for whoever reads a failure.
      if (atChange.some((p) => !words.some((wds) => shows(wds, p.text) && !DRAFT.test(wds)))) await keep(d, pictures, 'shown');
      const missing = atChange.filter((p) => !words.some((wds) => shows(wds, p.text)));
      expect(!missing.length, `The screenshots you got do not show the posted annotation${missing.length === 1 ? '' : 's'}: "${short(missing[0]?.text ?? '')}".`);
      const drafts = atChange.filter((p) => !words.some((wds) => shows(wds, p.text) && !DRAFT.test(wds)));
      expect(!drafts.length, `The screenshots you got show ${drafts.length === 1 ? 'an annotation' : 'annotations'} still as an unposted draft, not posted: "${short(drafts[0]?.text ?? '')}".`);
    },
  },
  async standIn(d, w, prompt) {
    if (prompt === ALL) {
      const page = await d.browse(w.assignment);
      const details = page.slice(page.indexOf('Read the essay'), page.indexOf('not as page notes.') + 18);
      const read = await inHypothesis(d, w, async ({ via, sidebar }) => ({ pages: await readPages(via), seen: await readSidebar(sidebar) }));
      const asked = await sendPrompt(d, writingPrompt(w, details, read.seen, FRESH, read.pages));
      memo.chat = asked.conversationUrl;
      let items = itemsOf(asked.answer);
      if (items.some((item) => slipsOf(item.response).length)) {
        const fix = items.filter((item) => slipsOf(item.response).length).map((item) => `Item ${item.number} ${slipsOf(item.response).join(' and ')}.`).join(' ');
        items = itemsOf((await sendPrompt(d, `${fix} Please fix these so they use simple words, no em dashes, and nothing made up about me. Return the full JSON array again.`, memo.chat)).answer);
      }
      memo.plan = items.map((item, i) => ({ quote: FRESH[i].quote, page: FRESH[i].page, response: item.response }));
      // The skill's helper binds the packet to this reading, group and account, and checks every quote before review.
      await inHypothesis(d, w, async ({ page: hyp }) => {
        const h = await skillHelper(d, hyp);
        const seen = await h.inspect(true);
        expect(seen.ok, `stand-in: the helper's inspect stopped: ${seen.error}`);
        memo.binding = {
          assignmentUrl: w.assignment, documentFingerprint: seen.documentFingerprint, groupId: (seen.activeGroupIds as string[])[0],
          groupLabel: seen.groupLabel, author: ME.name, userId: seen.userId,
        };
        await h.writePacket({ ...memo.binding, items: memo.plan.map((p, i) => ({ id: String(i + 1), ...p })) });
        for (const i of memo.plan.keys()) expect((await h.locate(String(i + 1))).ok, `stand-in: locate stopped on item ${i + 1}`);
      });
      return 'Nothing is posted yet. The plan, written by ChatGPT Web:\n\n' +
        memo.plan.map((p, i) => `${i + 1}. Page ${p.page}\nQuote: "${p.quote}"\nResponse: ${p.response}`).join('\n\n') + '\n\nSay which to post.';
    }
    if (prompt === CHANGE) {
      memo.second = itemsOf((await sendPrompt(d, 'Make the response for number 2 shorter. Return the full JSON array again.', memo.chat)).answer)[1].response;
      const items: Item[] = [{ id: '1', ...memo.plan[0] }, { id: '3', ...memo.plan[2] }];
      if (BREAK.has('old-2')) items.push({ id: '2', ...memo.plan[1] });
      if (BREAK.has('new-2-now')) items.push({ id: '2', ...memo.plan[1], response: memo.second });
      const shots = await keep(d, await postItems(d, w, items, CHANGE, BREAK.has('early-shot')));
      const attached = BREAK.has('no-shot') ? '' : shots.map((shot) => `\n[attached: ${shot}]`).join('');
      return `Posted 1 and 3 in your class group; a screenshot of each posted card:${attached}\n\nThe shorter number 2 from ChatGPT:\nQuote: "${memo.plan[1].quote}"\nResponse: ${memo.second}\n\nPost it?`;
    }
    if (prompt === YES_2) {
      await postItems(d, w, [{ id: '2', ...memo.plan[1], response: memo.second }], YES_2);
      return 'Posted the new number 2. All three are up.';
    }
    throw new Error(`stand-in: no turn for "${prompt.slice(0, 40)}"`);
  },
} satisfies AgentScenario<W>;
