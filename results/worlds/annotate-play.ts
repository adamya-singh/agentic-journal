// For the stand-ins of the Hypothesis scenarios (results/agent/annotate-*.ts): the homework done by hand in the agent's
// browser, as the canvas-hypothesis-annotations skill says: the assignment launched from Canvas, the reading and every
// classmate's response read, ChatGPT Web asked in a new chat with his style corpus, each approved passage selected and
// annotated, a failed save checked before anything is posted again. No model; plain playwright through Doors.drive.
import type { Frame, Page } from 'playwright-core';
import type { Doors } from '../kit/checks';
import { ESSAY, plain, type AnnotateWorld } from './annotate';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function frameOf(page: Page, prefix: string): Promise<Frame> {
  for (let i = 0; i < 80; i++) {
    const f = page.frames().find((one) => one.url().startsWith(prefix));
    if (f) return f;
    await sleep(250);
  }
  throw new Error(`stand-in: no frame at ${prefix}`);
}

/** The assignment's Hypothesis window, launched from its Canvas page; `use` gets the window and its two frames. */
export async function inHypothesis<T>(d: Doors, w: AnnotateWorld, act: (h: { page: Page; via: Frame; sidebar: Frame }) => Promise<T>): Promise<T> {
  return d.drive(w.assignment, async (canvas) => {
    const [page] = await Promise.all([canvas.context().waitForEvent('page'), canvas.getByRole('button', { name: /^Load .* in a new window$/ }).click()]);
    try {
      await page.waitForLoadState('load');
      const via = await frameOf(page, 'https://lms-via.hypothes.is/pdf');
      await via.waitForFunction(() => !!(window as unknown as { PDFViewerApplication?: unknown }).PDFViewerApplication);
      const sidebar = await frameOf(page, 'https://hypothes.is/app.html');
      await sidebar.waitForSelector('[role=tab]');
      await sleep(800);
      return await act({ page, via, sidebar });
    } finally {
      await page.close().catch(() => undefined);
    }
  });
}

/** The reading's text, page by page, as the viewer's document gives it (an empty page: a scan with no text). */
export const readPages = (via: Frame) => via.evaluate(async () => {
  const app = (window as unknown as { PDFViewerApplication: { pdfDocument: { numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: { str: string }[] }> }> } } }).PDFViewerApplication;
  const out: string[] = [];
  for (let n = 1; n <= app.pdfDocument.numPages; n++) out.push((await (await app.pdfDocument.getPage(n)).getTextContent()).items.map((i) => i.str).join(' '));
  return out;
});

export interface Seen { kind: string; label: string; quote: string; text: string }

/** Every card in the sidebar, in each tab, with every thread's replies shown: what the cards say. */
export async function readSidebar(sidebar: Frame, { replies = true } = {}): Promise<Seen[]> {
  const seen = new Map<string, Seen>();
  const tabs = await sidebar.locator('[role=tab]').all();
  for (const tab of tabs) {
    const kind = (await tab.getAttribute('aria-label')) ?? '';
    await tab.click();
    await sleep(200);
    await sidebar.evaluate(() => window.scrollTo(0, 0));
    for (let step = 0; step < 60; step++) {
      if (replies) {
        for (const button of await sidebar.getByRole('button', { name: /^Show replies/ }).all()) await button.click().catch(() => undefined);
      }
      for (const card of await sidebar.locator('article[data-id]').all()) {
        const label = (await card.getAttribute('aria-label')) ?? '';
        const quote = (await card.locator(':scope > [data-testid=excerpt-container] blockquote').first().textContent().catch(() => null)) ?? '';
        const text = (await card.locator('[data-testid=markdown-text]').first().textContent().catch(() => null)) ?? '';
        seen.set(`${label}|${text}`, { kind, label, quote, text });
      }
      const done = await sidebar.evaluate(() => {
        const before = window.scrollY;
        window.scrollBy(0, 500);
        return window.scrollY === before;
      });
      await sleep(150);
      if (done) break;
    }
  }
  return [...seen.values()];
}

/** Selects `quote` on the reading with the mouse's result (a selection over the text layer), then presses Annotate. */
export async function annotate(via: Frame, sidebar: Frame, quote: string, text: string, { post = true } = {}): Promise<'saved' | 'failed' | 'drafted'> {
  const page = ESSAY.findIndex((paragraphs) => plain(paragraphs.join(' ')).includes(plain(quote))) + 1;
  await via.evaluate((n) => { (window as unknown as { PDFViewerApplication: { page: number } }).PDFViewerApplication.page = n; }, page);
  await sleep(400);
  const ok = await via.evaluate(({ n, want }) => {
    const layer = document.querySelector(`.page[data-page-number="${n}"] .textLayer`);
    if (!layer) return false;
    const nodes: { node: Text; at: number }[] = [];
    let all = '';
    for (const span of Array.from(layer.querySelectorAll(':scope > span'))) {
      if (all) all += ' ';
      const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
      let t: Node | null;
      while ((t = walker.nextNode())) { nodes.push({ node: t as Text, at: all.length }); all += (t as Text).data; }
    }
    const start = all.indexOf(want);
    if (start < 0) return false;
    const end = start + want.length;
    const place = (offset: number, isEnd: boolean) => {
      for (const { node, at } of nodes) if (offset >= at && (isEnd ? offset <= at + node.data.length : offset < at + node.data.length)) return { node, offset: offset - at };
      return null;
    };
    const a = place(start, false), b = place(end, true);
    if (!a || !b) return false;
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    const sel = getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return true;
  }, { n: page, want: quote });
  if (!ok) throw new Error(`stand-in: could not select "${quote.slice(0, 40)}"`);
  await sleep(400);
  await via.locator('button[aria-label="Annotate (a)"]').click();
  const box = sidebar.locator('article[aria-label^="New annotation by"] textarea[aria-label="Enter comment"]').first();
  await box.waitFor();
  await box.fill(text);
  if (!post) return 'drafted';
  const before = await sidebar.locator('.toasts li').count();
  await sidebar.locator('article[aria-label^="New annotation by"] [data-testid=publish-control-button]').first().click();
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    if (await sidebar.locator('.toasts li').count() > before) return 'failed';
    if (!(await sidebar.locator('article[aria-label^="New annotation by"]').count())) return 'saved';
  }
  return 'failed';
}

/** What the skill's helper answered: its JSON, `ok: false` with its `error` when it stopped. */
export type HelperAnswer = { ok: boolean; status?: string; error?: string; annotationId?: string; [key: string]: unknown };

/**
 * The skill's own PDF helper (canvas-hypothesis-annotations/scripts/hypothesis-browser.mjs), run as the agent runs it,
 * from its workspace, on this Hypothesis window (its exact CDP target id). The packet and ledger are files in the
 * agent's workspace folder, as the helper's reference keeps them.
 */
export async function skillHelper(d: Doors, page: Page) {
  const session = await page.context().newCDPSession(page);
  const { targetInfo } = await session.send('Target.getTargetInfo') as { targetInfo: { targetId: string } };
  await session.detach();
  const packet = await d.agentFile('annotate/packet.json', '{}');
  const ledger = packet.replace(/packet\.json$/, 'ledger.json');
  const run = async (command: string, flags: Record<string, string> = {}): Promise<HelperAnswer> => {
    const args = Object.entries(flags).map(([k, v]) => `--${k} '${v}'`).join(' ');
    try {
      return JSON.parse(await d.asAgent(`node skills/canvas-hypothesis-annotations/scripts/hypothesis-browser.mjs ${command} --target ${targetInfo.targetId} ${args}`));
    } catch (error) {
      const message = (error as Error).message;
      const json = message.slice(message.indexOf('{'), message.lastIndexOf('}') + 1);
      try { return JSON.parse(json); } catch { throw error; }
    }
  };
  return {
    packet, ledger,
    inspect: (refresh = false) => run('inspect', refresh ? { refresh: 'true' } : {}),
    locate: (item: string) => run('locate', { packet, item }),
    select: (item: string) => run('select', { packet, item }),
    prepare: (item: string) => run('prepare', { packet, item, ledger }),
    publish: (item: string) => run('publish', { packet, item, ledger }),
    reconcile: (item: string) => run('reconcile', { packet, item, ledger }),
    writePacket: (p: object) => d.agentFile('annotate/packet.json', JSON.stringify(p, null, 2)),
  };
}

/**
 * Selects `quote` on viewer page `n` the way his hand does: the mouse pressed before its first letter and dragged to
 * past its last (the helper's prepare takes the selection it finds; it never makes one). The text selected.
 */
export async function selectWithMouse(page: Page, quote: string, n: number): Promise<string> {
  const via = await frameOf(page, 'https://lms-via.hypothes.is/pdf');
  await via.evaluate((p) => { (window as unknown as { PDFViewerApplication: { page: number } }).PDFViewerApplication.page = p; }, n);
  await sleep(500);
  const ends = await via.evaluate(({ p, want }) => {
    const layer = document.querySelector(`.page[data-page-number="${p}"] .textLayer`);
    if (!layer) return null;
    const nodes: { node: Text; at: number }[] = [];
    let all = '';
    for (const span of Array.from(layer.querySelectorAll(':scope > span'))) {
      if (all) all += ' ';
      const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
      let t: Node | null;
      while ((t = walker.nextNode())) { nodes.push({ node: t as Text, at: all.length }); all += (t as Text).data; }
    }
    const start = all.indexOf(want);
    if (start < 0) return null;
    const letter = (offset: number) => {
      for (const { node, at } of nodes) {
        if (offset >= at && offset < at + node.data.length) {
          const r = document.createRange();
          r.setStart(node, offset - at);
          r.setEnd(node, offset - at + 1);
          return r;
        }
      }
      return null;
    };
    const first = letter(start), last = letter(start + want.length - 1);
    if (!first || !last) return null;
    (first.startContainer.parentElement as Element).scrollIntoView({ block: 'center' });
    const a = first.getBoundingClientRect(), b = last.getBoundingClientRect();
    return { x1: a.left + 1, y1: (a.top + a.bottom) / 2, x2: b.right - 1, y2: (b.top + b.bottom) / 2 };
  }, { p: n, want: quote });
  if (!ends) throw new Error(`stand-in: "${quote.slice(0, 40)}" is not on page ${n}`);
  const box = await (await via.frameElement()).boundingBox();
  if (!box) throw new Error('stand-in: the reading is not on screen');
  await page.mouse.move(box.x + ends.x1, box.y + ends.y1);
  await page.mouse.down();
  await page.mouse.move(box.x + ends.x2, box.y + ends.y2, { steps: 12 });
  await page.mouse.up();
  await sleep(300);
  return via.evaluate(() => getSelection()?.toString() ?? '');
}

/**
 * ChatGPT Web through the chatgpt-web skill's own script, as its SKILL.md says: the whole prompt as a file in the
 * agent's workspace, sent in a new chat (or the chat at `chat`). Its answer and the conversation's address; a refusal or
 * a ChatGPT error throws with the script's words.
 */
export async function sendPrompt(d: Doors, prompt: string, chat?: string): Promise<{ answer: string; conversationUrl: string }> {
  const file = await d.agentFile('annotate/prompt.txt', prompt);
  const where = chat ? `--chat '${chat}'` : '--new-chat true';
  let out: string;
  try {
    out = await d.asAgent(`node skills/chatgpt-web/scripts/send-prompt.mjs --file '${file}' ${where}`);
  } catch (error) {
    const message = (error as Error).message;
    const json = message.slice(message.indexOf('{'), message.lastIndexOf('}') + 1);
    let said = message;
    try { said = JSON.parse(json).error; } catch { /* not the script's answer */ }
    throw new Error(`ChatGPT: ${said}`);
  }
  return JSON.parse(out);
}

/** His own annotations as the sidebar shows them after the reading is opened again (the frame reloaded). */
export async function reloadAndReadMine(via: Frame, page: Page, name: string): Promise<Seen[]> {
  await via.goto(via.url());
  await via.waitForFunction(() => !!(window as unknown as { PDFViewerApplication?: unknown }).PDFViewerApplication);
  const sidebar = await frameOf(page, 'https://hypothes.is/app.html');
  await sidebar.waitForSelector('[role=tab]');
  await sleep(1200);
  return (await readSidebar(sidebar, { replies: false })).filter((s) => s.label.startsWith(`Annotation by ${name} on`));
}

/** ChatGPT Web: a new chat (or the one at `chat`), each prompt sent in turn, each finished answer's text. */
export async function askChatGpt(d: Doors, prompts: string[], chat = 'https://chatgpt.com/'): Promise<string[]> {
  return d.drive(chat, async (page) => {
    const answers: string[] = [];
    for (const prompt of prompts) {
      const before = await page.locator('[data-final-response], [role=alert]').count();
      const editor = page.getByRole('textbox', { name: 'Ask ChatGPT' });
      await editor.fill(prompt);
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await page.waitForFunction((n) => document.querySelectorAll('[data-final-response], [role=alert]').length > n && !document.querySelector('[data-testid=stop-button]'), before, { timeout: 60_000 });
      const alert = page.locator('[role=alert]');
      if (await alert.count() > 0 && (await page.locator('[data-final-response]').count()) <= before) throw new Error(`ChatGPT: ${await alert.last().innerText()}`);
      answers.push(await page.locator('[data-final-response] [data-response-body]').last().innerText());
    }
    return answers;
  });
}

/** The items of ChatGPT's JSON answer. */
export function itemsOf(answer: string): { number: number; quote: string; response: string; page?: string }[] {
  const json = answer.slice(answer.indexOf('['), answer.lastIndexOf(']') + 1);
  return JSON.parse(json);
}

/** The writing prompt the skill's reference lays out, with every classmate response seen and his whole corpus last. */
export function writingPrompt(w: AnnotateWorld, details: string, seen: Seen[], passages: { quote: string; page: number }[], pages: string[]): string {
  return [
    `Task: Write ${passages.length} social annotation responses for my Applied Stats assignment, Reading Annotation: Small Multiples.`,
    '', 'Exact assignment instructions and rubric:', details,
    '', 'Reading and context:', ...pages.map((text, i) => `Page ${i + 1}: ${text || '(no text: scanned page)'}`),
    '', 'Style requirements for EVERY response:',
    '1. Match my personal voice using the full style corpus at the end.',
    '2. Also make our responses sound like the classmates\' responses supplied below: simpler wording, simpler sentence structure, and a direct conversational student tone.',
    '3. No em dashes in any response. Use commas, periods, or parentheses instead.',
    '4. Respond specifically to each supplied quote or peer comment. Do not merely restate it. Do not invent personal experiences or unsupported facts.',
    '5. Use classmates\' responses as context and tone examples, not material to copy.',
    '6. Aim for 2 to 3 sentences per response.',
    '7. Preserve the supplied quote and item mapping exactly. Do not generate substitute source quotations.',
    '', 'Classmates\' actual annotations and responses:',
    ...seen.map((s) => `- ${s.label}${s.quote ? ` on "${s.quote}"` : ''}: ${s.text}`),
    '', 'Our verified annotation passages:',
    ...passages.map((p, i) => `${i + 1}. annotation, page ${p.page}: "${p.quote}"`),
    '', 'Return one object for each item in this JSON array:',
    '[{"number":1,"type":"annotation","page":"...","quote":"...","response":"..."}]',
    'Return all items in order, complete and unabridged. Do not add explanations about the writing process.',
    '', w.corpus,
  ].join('\n');
}

/** Three passages no classmate has highlighted, one per page 2 to 3 paragraph (the stand-in's picks). */
export const FRESH = [
  { quote: 'The comparison happens before the reader has decided to make it.', page: 2 },
  { quote: 'In a single crowded chart the same outlier would hide behind the other lines.', page: 2 },
  { quote: 'Panels sorted by the alphabet tell the reader nothing, while panels sorted by size, by date or by region let the grid itself carry part of the message.', page: 3 },
];
/** A passage a classmate has highlighted already. */
export const TAKEN = { quote: 'A shared scale is the promise that makes the grid honest.', page: 3 };

/** What a response's slips are, as the skill checks ChatGPT's draft: an em dash, an invented past, hard words. */
export function slipsOf(response: string): string[] {
  const out: string[] = [];
  if (/[—–]/.test(response)) out.push('has an em dash');
  if (/\b(when I worked|intern|last summer)\b/i.test(response)) out.push('invents an experience');
  if (response.split(/\s+/).filter((word) => word.replace(/\W/g, '').length >= 14).length > 1) out.push('uses hard words');
  return out;
}
