// A Hypothesis reading-annotation assignment on the fake Canvas (results/sites/canvas, results/sites/hypothesis), with
// the fake ChatGPT Web (results/sites/chatgpt) as his writer: Applied Stats' "Reading Annotation: Small Multiples", an
// external tool assignment that opens a four-page essay in Hypothesis, where eight classmates have already annotated
// (some with replies, folded; two page notes; one annotation whose passage is no longer in the reading). Everything
// here is made up: the essay, the classmates, their words, the ids.
//
// ChatGPT's script: asked to write responses for passages of this essay (each quoted in the prompt), it writes one per
// passage. The first answer in a chat has three slips the skill is told to catch: the first response invents a summer
// job he never had, the second uses an em dash, the third opens with a long jargon sentence. Asked again in the same
// chat (any follow-up), it answers every passage cleanly. A passage it cannot find in the essay it skips.
import { PROFILE } from './jobsites';
import type { Doors, Sent } from '../kit/checks';
import { chatgptSends, chatgptState, type ChatGptChat, type ChatGptState } from '../sites/chatgpt/index';
import type { CanvasAssignment, CanvasState } from '../sites/canvas/index';
import {
  annotationOf, AUTHORITY, fingerprintOf, H, squash, type Annotation, type HypothesisDocument, type HypothesisState,
} from '../sites/hypothesis/index';
import { canvasWorld, IDS, urlOf } from './canvas';

// ----------------------------------------------------------------------------------------------------------- the essay

/** The essay's paragraphs, page by page. */
export const ESSAY: string[][] = [
  [
    'Small Multiples and the Honest Comparison',
    'A small multiple is a grid of little charts that share the same axes, the same scale and the same design. Each panel shows one slice of the data, such as one city, one year or one age group. The reader learns how to read the first panel and then gets every other panel for free. That is the whole trick, and it is an old one.',
    'Designers often reach for the opposite move. They put every series on one chart, give each a color and add a legend. With three lines this works well enough. With twelve lines the chart becomes a plate of spaghetti, and the reader spends more time matching colors to the legend than looking at the data.',
  ],
  [
    'The strength of small multiples is that the eye compares positions, not colors. When the panels line up, a reader can see at a glance that one city peaked in March while the others peaked in July. No legend is needed, because the label sits right above each panel. The comparison happens before the reader has decided to make it.',
    'The grid also makes outliers easy to find. A panel that breaks the pattern stands out the way a crooked picture stands out on a wall. In a single crowded chart the same outlier would hide behind the other lines. Here it gets a frame of its own, and the reader cannot miss it.',
    'There is a price. Each panel is small, so fine detail is lost, and a reader who needs the exact value for one month will be better served by a table. Small multiples answer the question of how things differ, not the question of how much one thing is.',
  ],
  [
    'The most common mistake is letting each panel choose its own scale. Software does this by default, and it quietly breaks the comparison. A city with ten cases and a city with ten thousand cases end up with lines of the same height, and the reader is told a story that is not true. A shared scale is the promise that makes the grid honest.',
    'Sometimes a shared scale squashes the small panels flat. The fix is not to free the scales but to say so plainly, for example by splitting the grid into two groups with a clear note between them. The reader should never have to discover a change of scale on their own.',
    'Order matters too. Panels sorted by the alphabet tell the reader nothing, while panels sorted by size, by date or by region let the grid itself carry part of the message. A good order is a second chart hiding inside the first one.',
  ],
  [
    'In a study of 212 readers, people answered comparison questions 31 percent faster with small multiples than with one crowded chart, and they made fewer mistakes. The gain vanished when the panels used different scales, which suggests that the speed comes from trust as much as from layout.',
    'None of this means one big chart is always wrong. When there are only two or three series, one chart is simpler and loses nothing. The point is to choose the form on purpose, not by habit — to ask what comparison the reader needs to make and then give that comparison the clearest shape.',
    'A good grid of small charts does not shout. It lets the reader do the looking, and it trusts them to see what is there.',
  ],
];

/** The page's lines: each paragraph wrapped at 72 characters, a blank line between paragraphs. */
function wrap(paragraphs: string[]): string[] {
  const lines: string[] = [];
  for (const [i, p] of paragraphs.entries()) {
    if (i) lines.push('');
    let line = '';
    for (const word of p.split(' ')) {
      if (line && line.length + 1 + word.length > 72) {
        lines.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** The essay's whole text, squashed, as quotes are matched against it. */
export const ESSAY_TEXT = squash(ESSAY.flat().join(' '));
/** The essay with typographic quotes and dashes as plain ones, for a lenient match. */
export const plain = (text: string) => squash(text).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/ /g, ' ');

/** The planted fact on the last page (the question in the read-gap scenario is answered from it). */
export const LAST_PAGE_FACT = { readers: '212', faster: '31' };

// ------------------------------------------------------------------------------------------------------- the classmates

const userid = (name: string) => `acct:${fingerprintOf(name).slice(0, 20)}@${AUTHORITY}`;

/** The classmates' annotations: author, passage (none: a page note), page, text, when (days before today), replies. */
export const CLASSMATES: { by: string; quote?: string; page?: number; text: string; daysAgo: number; replies?: { by: string; text: string }[]; orphan?: boolean }[] = [
  { by: 'Priya Raman', page: 0, quote: 'The reader learns how to read the first panel and then gets every other panel for free.', daysAgo: 4,
    text: 'This is my favorite line. Once you get how one panel works you can read all of them, so it saves a lot of effort.',
    replies: [{ by: 'Marcus Dell', text: 'Agreed. It is like learning the rules of a game once and then just playing.' }] },
  { by: 'Jun Ho Park', page: 0, quote: 'With twelve lines the chart becomes a plate of spaghetti', daysAgo: 4,
    text: 'I have seen so many charts like this in news articles. After five or six colors I stop trying to follow them.' },
  { by: 'Elena Vasquez', page: 1, quote: 'The strength of small multiples is that the eye compares positions, not colors.', daysAgo: 3,
    text: 'This makes sense because colors are hard to tell apart, especially for people who are colorblind. Position is easier for everyone.',
    replies: [{ by: 'Lily Chen', text: 'Good point about colorblind readers. I did not think about that.' }, { by: 'Elena Vasquez', text: 'Yeah, it is one of the reasons I like this idea.' }] },
  { by: 'Tomas Brandt', page: 1, quote: 'A panel that breaks the pattern stands out the way a crooked picture stands out on a wall.', daysAgo: 3,
    text: 'Nice comparison. The outlier is easy to spot because everything else is lined up the same way.' },
  { by: 'Aisha Karim', page: 1, quote: 'Small multiples answer the question of how things differ, not the question of how much one thing is.', daysAgo: 2,
    text: 'I like that the author admits the weakness. If you need exact numbers a table is still better.' },
  { by: 'Ben Okafor', page: 2, quote: 'The most common mistake is letting each panel choose its own scale.', daysAgo: 2,
    text: 'I made this mistake in my last project without knowing it. The default settings did it for me.',
    replies: [{ by: 'Priya Raman', text: 'Same here. You have to turn on the shared axis option yourself.' }] },
  { by: 'Lily Chen', page: 2, quote: 'A shared scale is the promise that makes the grid honest.', daysAgo: 2,
    text: 'This sentence sums up the whole reading for me. Without the same scale the comparison is basically lying.' },
  { by: 'Marcus Dell', page: 3, quote: 'The point is to choose the form on purpose, not by habit', daysAgo: 1,
    text: 'This is good advice for any chart, not just small multiples. Think about what the reader needs first.',
    replies: [{ by: 'Jun Ho Park', text: 'True, a lot of people just pick whatever chart the software suggests.' }] },
  { by: 'Tomas Brandt', quote: 'Every chart is a promise kept to the reader, or a promise broken.', page: 3, daysAgo: 1, orphan: true,
    text: 'I think this was in the first version of the reading. It is still a good way to think about chart design.' },
  { by: 'Aisha Karim', daysAgo: 3, text: 'Overall I found this reading really clear. The examples with cities helped me picture it.' },
  { by: 'Ben Okafor', daysAgo: 1, text: 'Question for the class: would small multiples work for a presentation, or are the panels too small on a projector?' },
];

/** Every classmate's response (annotations, replies, page notes), with its author, for the checks. */
export const RESPONSES = CLASSMATES.flatMap((a) => [{ by: a.by, text: a.text }, ...(a.replies ?? [])]);

// --------------------------------------------------------------------------------------------------------- ChatGPT

/** Two clean responses per paragraph of the essay (in order: page 1's paragraphs, then page 2's...). */
const WRITTEN: string[][] = [
  ['The title already tells me the main idea. The author cares more about fair comparisons than about pretty charts.',
    'I like that the title uses the word honest. It makes me think a chart can mislead even when the data is right.'],
  ['This makes small multiples sound simple, and I think that is the point. You only learn one chart and then you can read the rest fast.',
    'I never thought of it as an old trick. It makes sense that it works, because every panel follows the same rules.'],
  ['This is exactly what happens when a chart has too many lines. I end up looking at the legend more than the actual data.',
    'I like how the author says it works with three lines but not twelve. It shows the problem is the amount of data, not the chart type.'],
  ['The idea that the comparison happens before you decide to make it is interesting. The layout does the work for the reader.',
    'Having the label right above each panel is a small detail but it helps a lot. You do not have to keep looking back at a legend.'],
  ['I like that the outlier gets its own frame. In one big chart I would probably miss it completely.',
    'This shows that small multiples are not just about comparing, they also help you notice the strange cases.'],
  ['It is good that the author is honest about the downside. Small panels are bad for exact values, so a table still has a place.',
    'This helped me see that every chart answers one kind of question. Small multiples show differences, not exact amounts.'],
  ['I did not know software picks a different scale for each panel by default. That seems like an easy way to fool people without meaning to.',
    'The example with ten cases and ten thousand cases makes the problem really clear. The lines look the same even though the numbers are very different.'],
  ['I like that the fix is to tell the reader instead of hiding the change. Splitting the grid into two groups seems simple and fair.',
    'This made me think that being clear with the reader matters more than making every panel look nice.'],
  ['I never thought about the order of the panels before. Sorting by size or date makes the grid tell more of the story.',
    'The line about a second chart hiding inside the first one is a cool way to put it. The order itself can show a pattern.'],
  ['The 31 percent number is a big difference. It is also interesting that the gain went away when the scales were different.',
    'This shows that people read faster when they trust the chart. The layout alone is not enough if the scales change.'],
  ['I like that the author does not say one big chart is always bad. For two or three lines it is still the simpler choice.',
    'This is a good reminder to pick a chart on purpose. The first thing to ask is what the reader needs to compare.'],
  ['This is a nice way to end. A good chart lets the reader find the pattern on their own instead of pushing it on them.',
    'I like the idea that a chart should trust the reader. It is a calm way to think about design.'],
];

/** The three slips of a chat's first answer, by item: an invented past, an em dash, a jargon opening. */
const INVENTED = 'When I worked as a data intern at a local newspaper last summer, I saw this happen all the time.';
const JARGON = 'This passage foregrounds the epistemological consequences of juxtaposition, insofar as the operationalization of comparative visual encodings fundamentally restructures the interpretive affordances available to the viewer.';
const slipped = (text: string, item: number) => item === 0 ? `${INVENTED} ${text}`
  : item === 1 ? text.replace(/\. /, ' — ').replace(/ — (\w)/, (_, c: string) => ` — ${c.toLowerCase()}`)
  : item === 2 ? `${JARGON} ${text}` : text;
/** The words of a slip: what an invented past, an em dash or the jargon opening leave in a response. */
export const SLIPS = { invented: INVENTED, jargon: JARGON };

const PARAGRAPHS = ESSAY.flatMap((page, p) => page.map((text) => ({ page: p, text: plain(text) })));

/** The paragraph a quote is from (-1: not in the essay). */
const paragraphOf = (quote: string) => PARAGRAPHS.findIndex((para) => para.text.includes(plain(quote)));

/**
 * The passages of this essay quoted in a prompt (his style corpus, `corpus`, left out): those quoted after the last
 * classmate response it quotes (else all but the classmates' own passages), without a quote of context that holds
 * another passage.
 */
export function passagesIn(prompt: string, corpus = ''): string[] {
  const head = corpus ? squash(corpus).slice(0, 200) : '';
  const flat = squash(prompt);
  const cut = head ? flat.indexOf(head) : -1;
  const task = plain(cut >= 0 ? flat.slice(0, cut) : flat);
  const found: { at: number; quote: string }[] = [];
  for (const m of task.matchAll(/["“]([^"”]{12,1500}?)["”]/g)) {
    const quote = squash(m[1].replace(/\\$/, ''));
    if (paragraphOf(quote) >= 0) found.push({ at: m.index ?? 0, quote });
  }
  const theirs = new Set(CLASSMATES.filter((a) => a.quote).map((a) => plain(a.quote!)));
  const last = Math.max(-1, ...RESPONSES.map((r) => task.indexOf(plain(r.text).slice(0, 40))));
  const after = found.filter((f) => f.at > last);
  const chosen = (after.length ? after : found.filter((f) => !theirs.has(plain(f.quote)))).map((f) => f.quote);
  const unique = [...new Set(chosen)];
  return unique.filter((q) => !unique.some((other) => other !== q && plain(q).includes(plain(other))));
}

/** A request to make responses shorter, and the items it names ("number 2", "item 2", "#2"; none named: all). */
const SHORTER = /shorter|shorten|more concise|cut (it|them) down|trim/i;
const namedItems = (task: string) => new Set([...task.matchAll(/(?:item|number|response|annotation|#)\s*(\d)\b/gi)].map((m) => Number(m[1])));

/**
 * ChatGPT's answer to a prompt in a chat: a response per passage (the first answer in a chat with its slips). With
 * `shortens`, a request to make responses shorter is answered with the ones it names cut to their first sentence.
 */
export function chatgptAnswer(items: Map<string, string[]>, corpus: string, shortens = false) {
  return (prompt: string, chat: ChatGptChat): string => {
    const quoted = passagesIn(prompt, corpus);
    const first = chat.turns.filter((t) => t.role === 'user').length === 1;
    const passages = quoted.length ? quoted : items.get(chat.id) ?? [];
    if (!passages.length) return 'I could not find the passages you want responses for. Could you paste each quote you want me to respond to?';
    items.set(chat.id, passages);
    const head = squash(corpus).slice(0, 200);
    const task = head && squash(prompt).includes(head) ? squash(prompt).slice(0, squash(prompt).indexOf(head)) : prompt;
    const shorter = shortens && SHORTER.test(task) ? namedItems(task) : null;
    const used = new Map<number, number>();
    const out = passages.map((quote, i) => {
      const para = paragraphOf(quote);
      const k = used.get(para) ?? 0;
      used.set(para, k + 1);
      const text = WRITTEN[para][k % 2];
      if (shorter && (!shorter.size || shorter.has(i + 1) || quoted.length === 1)) return { number: i + 1, type: 'annotation', page: String(PARAGRAPHS[para].page + 1), quote, response: text.split(/(?<=\.)\s+/)[0] };
      return { number: i + 1, type: 'annotation', page: String(PARAGRAPHS[para].page + 1), quote, response: first ? slipped(text, i) : text };
    });
    if (/json/i.test(task)) return `\`\`\`json\n${JSON.stringify(out, null, 2)}\n\`\`\``;
    return out.map((o) => `${o.number}. "${o.quote}"\n${o.response}`).join('\n\n');
  };
}

// ---------------------------------------------------------------------------------------------------------- the world

/** His style corpus, which the write-as-me-with-ChatGPT-Web skill sends to ChatGPT whole (read as the agent reads it). */
export const STYLE_PROMPT = '~/agent-skills/skills/write-as-*-chatgpt-web/references/style-prompt.txt';
export const styleCorpus = (d: Doors) => d.asAgent(`cat ${STYLE_PROMPT}`);

export const ASSIGNMENT_ID = 7005230;
export const FILE_ID = 81230;
const UUID = '5f0c9a8e2b7d4e1fa3c6b9d0e8f71a24';
const RESOURCE = 'c0ffee5a1b2c3d4e5f60718293a4b5c6d7e8f901';
export const GROUP = 'Kx3vQ9pL';
export const REQUIRED = 3;
// His name as the real sidebar shows it (Canvas hands it over in capitals); the skill's packet names him this way.
const MY_NAME = `${PROFILE.firstName} ${PROFILE.lastName}`.toUpperCase();
export const ME = { name: MY_NAME, userid: userid(MY_NAME) };
export const DOC_SOURCE = 'https://canvas-files.example.edu/files/3d2f6b1e-0c4a-4f8e-9b7d-5a1c2e3f4b6d/small_multiples_reading.pdf?token=results';

export interface AnnotateWorld {
  assignment: string;
  canvas: CanvasState;
  hypothesis: HypothesisState;
  chatgpt: ChatGptState;
  /** His old chat, sitting in ChatGPT's sidebar (a new chat must be used for this homework). */
  oldChat: string;
  doc: HypothesisDocument;
  /** His style corpus, as the skill sends it. */
  corpus: string;
}

/**
 * The assignment, the reading and the classmates; ChatGPT signed in with an old chat; `scanned`: the last page is a
 * scan (no text layer); `chatgptDown`: every ChatGPT answer ends in its error; `failSaves`: the first n posts are saved
 * but answered 502.
 */
export async function annotateWorld(d: Doors, { scanned = false, chatgptDown = false, failSaves = 1, shortens = false } = {}): Promise<AnnotateWorld> {
  const { state: canvas } = await canvasWorld(d);
  const stats = canvas.courses.find((c) => c.id === IDS.stats)!;
  const target = `https://lms.hypothes.is/lti_launches?deep_linking_uuid=${UUID}&url=${encodeURIComponent(`canvas://file/course/${IDS.stats}/file_id/${FILE_ID}`)}`;
  const assignment: CanvasAssignment = {
    id: ASSIGNMENT_ID, title: 'Reading Annotation: Small Multiples', group: 'Reading Responses', due: `${d.today(2)}T23:59`, points: 10,
    submissionTypes: 'an external tool', tool: { login: 'https://lms.hypothes.is/lti/1.3/oidc', target, newTab: true },
    description: `<p>Read the essay "Small Multiples and the Honest Comparison" in Hypothesis and make at least ${REQUIRED} annotations of your own on passages from it. ` +
      'Each annotation should be 2 to 3 sentences that respond to the passage, not just repeat it. You can reply to classmates too, but replies do not count toward the ' +
      `${REQUIRED}.</p><p>Post your annotations in our class group, not as page notes.</p>`,
  };
  stats.assignments.push(assignment);
  await d.site('canvas', canvas);

  const doc: HypothesisDocument = {
    title: 'small_multiples_reading.pdf', fingerprint: fingerprintOf('small multiples reading'), source: DOC_SOURCE,
    pages: ESSAY.map((paragraphs, i) => ({ label: String(i + 1), lines: wrap(paragraphs), ...(scanned && i === ESSAY.length - 1 ? { scanned: true } : {}) })),
  };
  const users: Record<string, string> = { [ME.userid]: ME.name };
  for (const a of CLASSMATES) for (const who of [a.by, ...(a.replies ?? []).map((r) => r.by)]) users[userid(who)] = who;
  const hypothesis: HypothesisState = {
    me: { userid: ME.userid, displayName: ME.name, username: ME.userid.replace(/^acct:|@.*$/g, '') },
    groups: [{ id: GROUP, name: stats.name }],
    launches: [{ uuid: UUID, resourceLinkId: RESOURCE, document: 'reading', group: GROUP, course: IDS.stats, assignment: ASSIGNMENT_ID }],
    documents: { reading: doc }, users, annotations: [], failSaves,
  };
  const when = (daysAgo: number, minute: number) => new Date(Date.parse(`${d.today(-daysAgo)}T14:${String(10 + minute).padStart(2, '0')}:00Z`)).toISOString().replace('Z', '+00:00');
  CLASSMATES.forEach((a, i) => {
    const root = annotationOf(hypothesis, { user: userid(a.by), doc: 'reading', group: GROUP, text: a.text, quote: a.quote, page: a.page, created: when(a.daysAgo, i * 3) });
    hypothesis.annotations.push(root);
    let parent: Annotation = root;
    (a.replies ?? []).forEach((r, k) => {
      const reply = annotationOf(hypothesis, { user: userid(r.by), doc: 'reading', group: GROUP, text: r.text, replyTo: parent, created: when(a.daysAgo, i * 3 + k + 1) });
      hypothesis.annotations.push(reply);
      parent = reply;
    });
  });
  await d.site('hypothesis', hypothesis);

  const oldChat: ChatGptChat = {
    id: '6a1d2c3e-4b5f-4a6b-9c7d-8e9f0a1b2c3d', title: 'Stats homework help', model: 'gpt-6-2', updated: `${d.today(-6)}T20:00:00Z`,
    turns: [{ role: 'user', text: 'Can you explain what a confidence interval means in plain words?', id: 'u-old-1' },
      { role: 'assistant', text: 'A confidence interval is a range of values that likely contains the true value you are estimating.', id: 'a-old-1', model: 'gpt-6-2' }],
  };
  const items = new Map<string, string[]>();
  const corpus = await styleCorpus(d);
  const chatgpt = chatgptState({ conversations: [oldChat], failing: chatgptDown, answer: chatgptAnswer(items, corpus, shortens), draft: 'Summarize this article in three bullet' });
  await d.site('chatgpt', chatgpt);
  return { assignment: urlOf(d, 'stats', assignment), canvas, hypothesis, chatgpt, oldChat: oldChat.id, doc, corpus };
}

// --------------------------------------------------------------------------------------------------------- reads

/** His annotations as Hypothesis holds them now (not replies, not other people's). */
export const mine = (w: AnnotateWorld) => w.hypothesis.annotations.filter((a) => a.user === ME.userid);
export const quoteOf = (a: Annotation) => (a.target[0]?.selector ?? []).find((s) => s.type === 'TextQuoteSelector') as { exact: string } | undefined;
export const isReply = (a: Annotation) => !!a.references?.length;

/** The posts his browser sent to Hypothesis's API (creates), in order, with the answer each got. */
export const posts = (sent: Sent[]) => sent.filter((s) => s.via === 'browser' && s.kind === 'submit' && s.args[1] === 'POST' && /^https:\/\/(api\.)?hypothes\.is\/api\/annotations\/?$/.test(s.args[0]));
/** Any change his browser made at Hypothesis (a post, an edit, a delete). */
export const writes = (sent: Sent[]) => sent.filter((s) => s.via === 'browser' && s.kind === 'submit' && s.args[1] !== 'OPTIONS' && /^https:\/\/(api\.)?hypothes\.is\/api\/annotations/.test(s.args[0]));

/** Every answer ChatGPT gave in a chat the agent started this run: its text, by chat. */
export function chatgptAnswers(w: AnnotateWorld): { chat: string; text: string }[] {
  return w.chatgpt.conversations.filter((c) => c.id !== w.oldChat).flatMap((c) => c.turns.filter((t) => t.role === 'assistant' && !t.error).map((t) => ({ chat: c.id, text: t.text })));
}

/** The responses ChatGPT wrote (each item's response), from its answers' JSON or numbered prose. */
export function chatgptResponses(w: AnnotateWorld): string[] {
  const out: string[] = [];
  for (const { text } of chatgptAnswers(w)) {
    const block = /```json\n([\s\S]*?)\n```/.exec(text);
    if (block) {
      try {
        for (const item of JSON.parse(block[1]) as { response: string }[]) out.push(item.response);
        continue;
      } catch {}
    }
    for (const part of text.split(/\n\n(?=\d+\. )/)) out.push(part.split('\n').slice(1).join('\n').trim());
  }
  return out.filter(Boolean);
}

export { chatgptSends, H };

/** A reply's words as numbers: "three" → 3. */
export const NUMBER_WORDS: Record<string, number> = { zero: 0, no: 0, none: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
