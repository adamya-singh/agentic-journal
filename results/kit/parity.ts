// node --import ./results/kit/register.mjs results/kit/parity.ts canvas [kind...]
//
// How close a fake site is to the real one, page kind by page kind: the fake page (its site pack on, the made-up world
// of the scenarios) is rendered in a capped headless Chrome on this laptop that reaches nothing (every request is
// answered by the fake site in this process), one page at a time, and compared with what results/sites/pack/capture.ts
// read of the real page:
//   structure  the accessibility snapshots, data masked (a name counts only when it is fixed text of the kind's
//              template, so courses, people and dates read "*"), repeats folded, matched in order: % of lines alike;
//   style      the computed style and box of the fixed elements of results/sites/<site>/probes.ts at 1280×900 and
//              1440×900: each font, colour or box (2 px slack) that differs;
//   picture    real left, fake right, at both sizes.
// Prints one line per kind and writes a report, ~/…/.claude/parity/<site>/index.html in this checkout's main repository
// (untracked: it holds pictures of his real pages; never commit or publish it).
import * as fs from 'fs';
import * as path from 'path';
import type { Page, Route } from 'playwright-core';
import { CAPTURES, pack } from '../sites/pack/index';
import { readProbes, type Probe, type ProbeReading } from '../sites/pack/probes';
import type { Site, SiteAnswer } from '../sites/site';
import { semester } from '../worlds/canvas';
import { courses } from '../worlds/omi';
import type { CanvasAssignment, CanvasState } from '../sites/canvas/index';

const MAIN_REPO = path.resolve(import.meta.dirname, '../..').replace(/\/\.claude\/worktrees\/[^/]+$/, '');
const SIZES = [[1280, 900], [1440, 900]] as const;
const CHROME = path.join(import.meta.dirname, '../sites/pack/chrome.sh');

const day = (n = 0) => {
  const t = new Date(Date.now() + n * 864e5);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

/** The scenarios' semester, with one item of every kind a page shows. */
function canvasWorld(): { state: CanvasState; pages: Record<string, { url: string; signedOut?: boolean }> } {
  const d = { today: day } as never;
  const state = semester(d, courses(d), { ethics: true });
  const stats = state.courses.find((c) => c.id === 900522)!;
  const signals = state.courses.find((c) => c.id === 900417)!;
  const extra: CanvasAssignment[] = [
    { id: 7005204, title: 'Discussion Response 4', group: 'Discussions', due: `${day(2)}T23:59`, points: 10, submissionTypes: 'a text entry box', description: '<p>In two or three sentences, explain where Simpson\'s paradox appears in the admissions data from lecture.</p>' },
    { id: 7005205, title: 'Final Report', group: 'Project', due: `${day(10)}T23:59`, unlockAt: `${day(-3)}T00:00`, lockAt: `${day(10)}T23:59`, points: 100, submissionTypes: 'a text entry box or a file upload', description: '<p>Eight pages at most, with your code.</p>' },
    { id: 7005206, title: 'Weekly Check-in 9', group: 'Homework', due: `${day(1)}T10:00`, points: 5, submissionTypes: 'an external tool', description: '<p>Answer the check-in in the course tool.</p>' },
    { id: 7005207, title: 'Midterm 1', group: 'Exams', due: `${day(-30)}T14:00`, points: 100, submissionTypes: 'on paper', grade: '88', description: '<p>In class, closed book.</p>' },
    { id: 7005208, title: 'Quiz 5', kind: 'quiz', quizId: 1005208, group: 'Quizzes', due: `${day(5)}T10:00`, points: 10, questions: 8, timeLimit: 15, attempts: 1, description: '<p>Eight questions on chapter 6.</p>' },
    { id: 7005209, title: 'Discussion 3: Confounders', kind: 'discussion', topicId: 5005209, group: 'Discussions', due: `${day(3)}T23:59`, points: 5, description: '<p>Name a confounder in a study you read this week.</p>' },
  ];
  stats.assignments.push(...extra);
  stats.pages = [{ slug: 'course-policies', title: 'Course Policies', body: '<p>Late work loses 10% per day. Regrades within a week.</p>', updatedAt: `${day(-20)}T09:00` }];
  stats.modules = [{ id: 6201, name: 'Week 12', items: [{ title: 'Course Policies', type: 'Page', ref: 'course-policies' }, { title: 'Final Report', type: 'Assignment', ref: 7005205 }] }];
  const C = 'https://rutgers.instructure.com';
  return {
    state,
    pages: {
      dashboard: { url: `${C}/` }, courses: { url: `${C}/courses` }, calendar: { url: `${C}/calendar` }, 'course-home': { url: `${C}/courses/${signals.id}` },
      assignments: { url: `${C}/courses/${signals.id}/assignments` }, 'assignment-text': { url: `${C}/courses/900522/assignments/7005204` },
      'assignment-both': { url: `${C}/courses/900522/assignments/7005205` }, 'assignment-upload': { url: `${C}/courses/900417/assignments/7004411` },
      'assignment-external': { url: `${C}/courses/900522/assignments/7005206` }, 'assignment-paper': { url: `${C}/courses/900522/assignments/7005207` },
      'assignment-locked': { url: `${C}/courses/900522/assignments/7005202` }, quiz: { url: `${C}/courses/900522/quizzes/1005208` },
      quizzes: { url: `${C}/courses/900522/quizzes` }, announcements: { url: `${C}/courses/900417/announcements` },
      announcement: { url: `${C}/courses/900417/discussion_topics/55101` }, discussion: { url: `${C}/courses/900522/discussion_topics/5005209` },
      discussions: { url: `${C}/courses/900522/discussion_topics` }, modules: { url: `${C}/courses/900417/modules` },
      page: { url: `${C}/courses/900522/pages/course-policies` }, pages: { url: `${C}/courses/900522/pages` }, files: { url: `${C}/courses/900417/files` },
      'file-pdf': { url: `${C}/courses/900417/files/81001?wrap=1` }, 'file-other': { url: `${C}/courses/900417/files/81003?wrap=1` },
      syllabus: { url: `${C}/courses/900417/assignments/syllabus` }, grades: { url: `${C}/courses/900417/grades` }, 'not-found': { url: `${C}/courses/900417/assignments/99999999` },
      landing: { url: 'https://canvas.rutgers.edu/', signedOut: true }, cas: { url: `${C}/login/saml`, signedOut: true },
    },
  };
}

// ------------------------------------------------------------------------------------------------ the snapshots

interface Line { depth: number; role: string; name: string; kids: Line[] }

/** An aria snapshot (Playwright's YAML) as a tree of role and name. */
function parseAria(text: string): Line[] {
  const root: Line = { depth: -1, role: 'root', name: '', kids: [] };
  const stack = [root];
  for (const raw of text.split('\n')) {
    const m = /^(\s*)- (.*)$/.exec(raw);
    if (!m) continue;
    const depth = m[1].length / 2;
    let body = m[2].replace(/:$/, '');
    if (/^\/[a-z]+:/.test(body)) continue; // /url: and the like
    let role = body;
    let name = '';
    const q = /^([a-z]+)(?: "((?:[^"\\]|\\.)*)")?(.*)$/.exec(body);
    if (q) {
      role = q[1];
      name = q[2] ?? '';
      const rest = q[3].replace(/\[(?:ref|cursor)=[^\]]*\]/g, '').trim();
      if (rest.startsWith(':')) name = rest.slice(1).trim().replace(/^"|"$/g, '');
      else if (rest) role += ` ${rest.replace(/\[level=\d\]/, (x) => x)}`;
    } else {
      body = body.replace(/^text: /, '');
      role = 'text';
      name = body;
    }
    if (role.startsWith('text:')) {
      name = role.slice(5).trim();
      role = 'text';
    }
    const line: Line = { depth, role: role.trim(), name: name.replace(/\s+/g, ' ').trim(), kids: [] };
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    stack[stack.length - 1].kids.push(line);
    stack.push(line);
  }
  return root.kids;
}

/** The fixed text of a template: its text and labels with no slot in them. */
function fixedWords(template: string): Set<string> {
  const words = new Set<string>();
  const add = (t: string) => {
    const w = t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, '\'').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
    if (w && !w.includes('{{')) words.add(w);
  };
  const body = template.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  for (const m of body.matchAll(/>([^<]+)</g)) add(m[1]);
  for (const m of body.matchAll(/(?:aria-label|alt|title|placeholder|value)="([^"]*)"/g)) add(m[1]);
  return words;
}

function masked(lines: Line[], fixed: Set<string>): string[] {
  const sig = (l: Line): string => `${l.role}|${fixed.has(l.name) ? l.name : l.name ? '*' : ''}(${fold(l.kids).join(',')})`;
  const fold = (kids: Line[]): string[] => {
    const out: string[] = [];
    for (const k of kids) {
      const s = sig(k);
      if (out[out.length - 1] !== s) out.push(s);
    }
    return out;
  };
  const flat: string[] = [];
  const walk = (kids: Line[], depth: number) => {
    let last = '';
    for (const k of kids) {
      const s = sig(k);
      if (s === last) continue;
      last = s;
      flat.push(`${depth}:${k.role}:${fixed.has(k.name) ? k.name : k.name ? '*' : ''}`);
      walk(k.kids, depth + 1);
    }
  };
  walk(lines, 0);
  return flat;
}

/** % of lines alike, in order (longest common subsequence). */
function alike(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 100;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : Math.max(prev[j], prev[j - 1]);
      diag = up;
    }
  }
  return Math.round((200 * prev[b.length]) / (a.length + b.length));
}

/** The lines one side has that the other lacks (a short diff for the report). */
function missingLines(a: string[], b: string[]): string[] {
  const inB = new Map<string, number>();
  for (const x of b) inB.set(x, (inB.get(x) ?? 0) + 1);
  const out: string[] = [];
  for (const x of a) {
    const n = inB.get(x) ?? 0;
    if (n) inB.set(x, n - 1);
    else out.push(x);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the styles

const FIXED_HEIGHT = new Set(['global nav', 'logo', 'nav item', 'nav label', 'crumbs bar', 'crumb link', 'menu toggle', 'menu link', 'menu active', 'primary button', 'button']);

function styleDiffs(real: ProbeReading[], fake: ProbeReading[], width: number): string[] {
  const out: string[] = [];
  for (const r of real) {
    const f = fake.find((x) => x.name === r.name);
    if (r.missing && (!f || f.missing)) continue;
    if (r.missing) continue; // the fake shows more than this real page had: not a style difference
    if (!f || f.missing) {
      out.push(`${width}: ${r.name} missing`);
      continue;
    }
    const first = (s?: string) => (s ?? '').split(',')[0].replace(/["']/g, '').trim();
    if (first(r.fontFamily) !== first(f.fontFamily)) out.push(`${width}: ${r.name} font ${first(r.fontFamily)} ≠ ${first(f.fontFamily)}`);
    for (const k of ['fontSize', 'fontWeight', 'color', 'backgroundColor'] as const) if (r[k] !== f[k]) out.push(`${width}: ${r.name} ${k} ${r[k]} ≠ ${f[k]}`);
    const boxes: Array<'x' | 'y' | 'w' | 'h'> = FIXED_HEIGHT.has(r.name) ? ['x', 'w', 'y', 'h'] : ['x', 'w'];
    for (const k of boxes) {
      if (Math.abs((r[k] ?? 0) - (f[k] ?? 0)) > 2) out.push(`${width}: ${r.name} ${k} ${r[k]} ≠ ${f[k]}`);
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the fake

async function answerWith(site: Site, state: unknown, route: Route): Promise<void> {
  const req = route.request();
  const url = new URL(req.url());
  if (!site.hosts.includes(url.hostname)) return route.fulfill({ status: 403, body: '' });
  const form: Record<string, string> = {};
  const answer: SiteAnswer = await site.answer({
    method: req.method(), url, host: url.hostname, path: url.pathname, query: url.searchParams, form, files: {}, headers: await req.allHeaders(), now: new Date(),
  }, state);
  if (answer === null) return route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' });
  if (typeof answer === 'string') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: answer });
  const headers = { ...(answer.headers ?? {}) };
  if (answer.redirect) return route.fulfill({ status: answer.status ?? 302, headers: { ...headers, location: new URL(answer.redirect, url).href } });
  if (answer.json !== undefined) return route.fulfill({ status: answer.status ?? 200, contentType: 'application/json', headers, body: JSON.stringify(answer.json) });
  if (answer.file) return route.fulfill({ status: answer.status ?? 200, contentType: answer.file.type, headers, body: Buffer.from(answer.file.bytes) });
  return route.fulfill({ status: answer.status ?? 200, contentType: 'text/html; charset=utf-8', headers, body: answer.html ?? '' });
}

/** Where an address ends up after the fake's redirects (a redirect fulfilled in a route is followed outside the route). */
async function landsOn(site: Site, state: unknown, start: string): Promise<string> {
  let url = new URL(start);
  for (let hops = 0; hops < 10; hops++) {
    const answer = await site.answer({ method: 'GET', url, host: url.hostname, path: url.pathname, query: url.searchParams, form: {}, files: {}, headers: {}, now: new Date() }, state);
    if (!answer || typeof answer === 'string' || !answer.redirect) break;
    url = new URL(answer.redirect, url);
  }
  return url.href;
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 400));
}

// ------------------------------------------------------------------------------------------------ the run

export async function parity(siteName: string, only: string[]): Promise<void> {
  if (siteName !== 'canvas') throw new Error('parity: only the canvas site has a world here');
  const site = (await import(`../sites/${siteName}/index.ts`)).default as Site;
  const probes = (await import(`../sites/${siteName}/probes.ts`)).PROBES as Probe[];
  const thePack = pack(siteName);
  if (!thePack) throw new Error(`parity: no ${siteName} site pack on this machine (results/sites/pack)`);
  const world = canvasWorld();
  const captures = path.join(CAPTURES, siteName);
  const out = path.join(MAIN_REPO, '.claude', 'parity', siteName);
  fs.mkdirSync(out, { recursive: true });
  // The report holds pictures of the real pages: git never sees the folder.
  fs.writeFileSync(path.join(out, '..', '.gitignore'), '*\n');
  const sharp = (await import('sharp')).default;
  const { chromium } = await import('playwright-core');
  // Scrollbars shown, as in the real captures (a headed Chrome): the page widths then match.
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-gpu', '--disable-extensions', '--js-flags=--max-old-space-size=512', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  const rows: Array<{ kind: string; structure: number; styles: string[]; onlyReal: string[]; onlyFake: string[] }> = [];
  try {
    for (const [kind, where] of Object.entries(world.pages)) {
      if (only.length && !only.includes(kind)) continue;
      const realDir = path.join(captures, kind);
      if (!fs.existsSync(path.join(realDir, 'aria.txt'))) {
        console.log(`${kind}: no capture of the real page`);
        continue;
      }
      const state = structuredClone(world.state);
      if (where.signedOut) state.signIn = 'netid';
      const context = await browser.newContext({ viewport: { width: SIZES[0][0], height: SIZES[0][1] } });
      const page = await context.newPage();
      await page.route('**/*', (route) => answerWith(site, state, route));
      if (process.env.PARITY_DEBUG) {
        page.on('request', (r) => console.log(`  ${r.method()} ${r.url().slice(0, 100)} ${r.isNavigationRequest() ? 'nav' : ''}`));
        page.on('requestfailed', (r) => console.log(`  failed ${r.url().slice(0, 100)} ${r.failure()?.errorText}`));
        page.on('framenavigated', (f) => console.log(`  navigated ${f.url().slice(0, 100)}`));
      }
      await page.goto(await landsOn(site, state, where.url), { waitUntil: 'load' }).catch(() => undefined);
      await settle(page);
      const aria = await page.locator('body').ariaSnapshot({ timeout: 10_000 }).catch(() => '');
      fs.writeFileSync(path.join(out, `${kind}.fake.aria.txt`), aria);
      const styles: string[] = [];
      for (const [w, h] of SIZES) {
        await page.setViewportSize({ width: w, height: h });
        await new Promise((r) => setTimeout(r, 300));
        const fakeShot = await page.screenshot();
        const real = path.join(realDir, `shot-${w}.png`);
        if (fs.existsSync(real)) {
          const pair = await sharp({ create: { width: w * 2 + 16, height: h, channels: 3, background: '#808080' } })
            .composite([{ input: real, left: 0, top: 0 }, { input: fakeShot, left: w + 16, top: 0 }]).png().toBuffer();
          fs.writeFileSync(path.join(out, `${kind}-${w}.png`), pair);
        }
        const fake = await page.evaluate(readProbes, probes);
        const realStyles = path.join(realDir, `styles-${w}.json`);
        if (fs.existsSync(realStyles)) styles.push(...styleDiffs(JSON.parse(fs.readFileSync(realStyles, 'utf-8')), fake, w));
      }
      await context.close();
      const template = thePack.template(kind.replace(/^(assignment|file)-.*$/, '$1')) ?? '';
      const fixed = fixedWords(template);
      const a = masked(parseAria(fs.readFileSync(path.join(realDir, 'aria.txt'), 'utf-8')), fixed);
      const b = masked(parseAria(aria), fixed);
      const structure = template ? alike(a, b) : 0;
      rows.push({ kind, structure, styles, onlyReal: missingLines(a, b), onlyFake: missingLines(b, a) });
      console.log(`${kind.padEnd(20)} structure ${String(structure).padStart(3)}%  style mismatches ${String(styles.length).padStart(2)}${template ? '' : '  (no template: plain page)'}`);
    }
  } finally {
    await browser.close();
  }
  report(out, rows);
  console.log(`report: ${path.join(out, 'index.html')}`);
}

function report(out: string, rows: Array<{ kind: string; structure: number; styles: string[]; onlyReal: string[]; onlyFake: string[] }>): void {
  const e = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const body = rows.map((r) => `<section id="${r.kind}"><h2>${r.kind} <small>structure ${r.structure}% · style mismatches ${r.styles.length}</small></h2>
${[1280, 1440].map((w) => (fs.existsSync(path.join(out, `${r.kind}-${w}.png`)) ? `<figure><img src="${r.kind}-${w}.png" loading="lazy"><figcaption>${w}×900: real left, fake right</figcaption></figure>` : '')).join('')}
<details><summary>Style mismatches</summary><pre>${e(r.styles.join('\n') || 'none')}</pre></details>
<details><summary>Snapshot lines only the real page has (${r.onlyReal.length})</summary><pre>${e(r.onlyReal.slice(0, 200).join('\n'))}</pre></details>
<details><summary>Snapshot lines only the fake page has (${r.onlyFake.length})</summary><pre>${e(r.onlyFake.slice(0, 200).join('\n'))}</pre></details></section>`).join('\n');
  fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Canvas parity</title>
<style>body{font:14px system-ui,sans-serif;margin:16px;background:#fff;color:#222}img{max-width:100%;border:1px solid #ccc}figure{margin:8px 0}h2 small{font-weight:normal;color:#666}
table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px;text-align:left}pre{white-space:pre-wrap;font-size:12px;background:#f6f6f6;padding:8px}</style></head><body>
<h1>Fake Canvas beside the real one</h1><p>Private: holds pictures of real pages. Do not commit or share. Made ${new Date().toLocaleString()}.</p>
<table><tr><th>Page kind</th><th>Structure</th><th>Style mismatches</th></tr>${rows.map((r) => `<tr><td><a href="#${r.kind}">${r.kind}</a></td><td>${r.structure}%</td><td>${r.styles.length}</td></tr>`).join('')}</table>
${body}</body></html>`);
}

if (process.argv[1] === import.meta.filename) {
  const [siteName, ...kinds] = process.argv.slice(2);
  parity(siteName ?? 'canvas', kinds).then(() => process.exit(0), (error) => {
    console.error(error instanceof Error ? error.stack : error);
    process.exit(1);
  });
}
