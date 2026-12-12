// The fake Hypothesis's parity check (results/kit/parity.ts): the annotation scenarios' world (the Canvas assignment,
// the reading, the classmates' annotations and replies), opened as the real one was: the Canvas assignment page, its
// "Load … in a new window" launch followed in the same tab, and the PDF viewer's frame or the sidebar's frame read.
// The fake Canvas and the fake Hypothesis answer together (the launch goes through both).
import type { Frame, Page } from 'playwright-core';
import type { ParityWorld } from '../../kit/parity';
import { annotateWorld } from '../../worlds/annotate';
import canvas, { type CanvasState } from '../canvas/index';
import type { Site } from '../site';
import hypothesis, { type HypothesisState } from './index';

interface Both { canvas: CanvasState; hypothesis: HypothesisState }

const VIA = 'https://lms-via.hypothes.is/pdf';
const SIDEBAR = 'https://hypothes.is/app.html';

async function frameAt(page: Page, prefix: string): Promise<Frame> {
  for (let i = 0; i < 60; i++) {
    const f = page.frames().find((x) => x.url().startsWith(prefix));
    if (f) return f;
    await page.waitForTimeout(250);
  }
  throw new Error(`no frame at ${prefix}`);
}

/** The launch, as capture.ts made it: the form's new-window target dropped, its button pressed. */
async function launch(page: Page): Promise<void> {
  await page.evaluate(() => document.querySelectorAll('form, [target]').forEach((e) => e.removeAttribute('target')));
  await Promise.all([page.waitForURL(/lms\.hypothes\.is/, { timeout: 20_000 }), page.locator("button:has-text('in a new window')").first().click()]);
}

/** The reading's frame once its text layer and the sidebar's cards are drawn. */
async function reading(page: Page): Promise<Frame> {
  await launch(page);
  const via = await frameAt(page, VIA);
  await via.locator('.textLayer span').first().waitFor({ timeout: 20_000 });
  const sb = await frameAt(page, SIDEBAR);
  await sb.locator('article').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  return via;
}

async function drag(page: Page, via: Frame, nth: number): Promise<void> {
  const span = via.locator('.textLayer span').nth(nth);
  await span.scrollIntoViewIfNeeded();
  const b = await span.boundingBox();
  if (!b) throw new Error('no text to select');
  await page.mouse.move(b.x + 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + Math.min(b.width - 2, 320), b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(600);
}

export default async function hypothesisWorld(): Promise<ParityWorld<Both>> {
  const day = (n = 0) => {
    const t = new Date(Date.now() + n * 864e5);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  };
  // The scenarios' world, built without a test Journal (its doors that write files do nothing here).
  const doors = new Proxy({ today: day } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : async () => '') });
  const w = await annotateWorld(doors as never);
  const sites = { canvas: canvas as Site, hypothesis: hypothesis as Site };
  const site: Site<Both> = {
    hosts: [...new Set([...sites.canvas.hosts, ...sites.hypothesis.hosts])],
    empty: () => ({ canvas: sites.canvas.empty() as CanvasState, hypothesis: sites.hypothesis.empty() as HypothesisState }),
    answer: (req, s) => (sites.hypothesis.hosts.includes(req.host) ? sites.hypothesis.answer(req, s.hypothesis) : sites.canvas.answer(req, s.canvas)),
  };
  const sidebar = async (page: Page) => { await reading(page); const sb = await frameAt(page, SIDEBAR); return sb; };
  return {
    state: { canvas: w.canvas, hypothesis: w.hypothesis },
    site,
    pages: {
      assignment: { url: w.assignment, template: 'canvas:assignment' },
      reading: { url: w.assignment, reach: reading },
      'reading-sidebar-closed': {
        url: w.assignment, template: 'reading', from: 'reading', open: 0,
        reach: async (page) => { const via = await reading(page); await via.locator('button[aria-label="Annotation sidebar"]').click(); await page.waitForTimeout(600); return via; },
      },
      'reading-adder': {
        url: w.assignment, template: 'reading', from: 'reading', open: 1,
        reach: async (page) => { const via = await reading(page); await drag(page, via, 14); return via; },
      },
      sidebar: { url: w.assignment, template: 'sb-shell', reach: sidebar },
      'sidebar-replies': {
        url: w.assignment, template: 'sb-article', from: 'sidebar', open: 0,
        reach: async (page) => { const sb = await sidebar(page); await sb.locator('button:has-text("Show replies")').first().click(); await page.waitForTimeout(600); return sb; },
      },
      'sidebar-editor': {
        url: w.assignment, template: 'sb-editor', from: 'sidebar', open: 1,
        reach: async (page) => {
          const via = await reading(page);
          await drag(page, via, 14);
          await via.locator('button[aria-label="Annotate (a)"]').click();
          const sb = await frameAt(page, SIDEBAR);
          await sb.locator('article textarea').waitFor({ timeout: 10_000 });
          return sb;
        },
      },
    },
  };
}
