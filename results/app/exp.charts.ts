import { expect, type AppCheck, type Doors, type Screen, type Theme } from '../kit/checks';
import { BASELINE, baseLoss, chartedExperiment, RUN, runLoss } from '../worlds/experiments';

// The experiment's Write-up tab, as he opens it on the Experiments page, in each theme: the training loss chart must
// draw the run's real curve (the numbers the PC logged) and the baseline's (W&B's), name both in its key, read their
// values where he points, and draw both lines so they stand out from the chart's background by FLOOR or more (WCAG's
// ratio for the parts of a picture he must see), with every piece of text in the band readable by the same floor.

const FLOOR = 3;

type Rgb = [number, number, number];
const luminance = ([r, g, b]: Rgb) => {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: Rgb, b: Rgb) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return Math.round(((hi + 0.05) / (lo + 0.05)) * 10) / 10; };

/**
 * The two lines as the canvas drew them: the run's colour and the baseline's (its ink, drawn at 85%), each as it
 * shows over the plot's background, and how many of the canvas's pixels are drawn in it.
 */
async function drawn(s: Screen): Promise<{ bg: Rgb; run: { colour: Rgb; pixels: number }; base: { colour: Rgb; pixels: number } }> {
  return s.page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.xc-plot canvas')!;
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgb = (colour: string): [number, number, number] => {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = colour;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    };
    let bg: [number, number, number] = [255, 255, 255];
    for (let el: Element | null = canvas; el; el = el.parentElement) {
      const colour = getComputedStyle(el).backgroundColor;
      if (colour && !/^rgba\(.*,\s*0\)$/.test(colour) && colour !== 'transparent') { bg = rgb(colour); break; }
    }
    const tokens = getComputedStyle(canvas.closest('figure')!);
    const run = rgb(tokens.getPropertyValue('--xc-s1').trim());
    const ink = rgb(tokens.getPropertyValue('--xc-ink').trim());
    const base = ink.map((c, i) => Math.round(c * 0.85 + bg[i] * 0.15)) as [number, number, number];
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let runs = 0, bases = 0;
    const near = (a: number[], b: number[]) => a.every((c, i) => Math.abs(c - b[i]) <= 30);
    for (let i = 0; i < pixels.length; i += 4) {
      const a = pixels[i + 3] / 255;
      if (a < 0.5) continue;
      const shown = [0, 1, 2].map((k) => pixels[i + k] * a + bg[k] * (1 - a));
      if (near(shown, run)) runs += 1;
      else if (near(shown, base)) bases += 1;
    }
    return { bg, run: { colour: run, pixels: runs }, base: { colour: base, pixels: bases } };
  });
}

/** The values the chart reads where he points at the middle of the plot: the step, and each line's name and value. */
async function pointAtMiddle(s: Screen): Promise<{ step: number; rows: [string, number][] }> {
  const plot = s.page.locator('.xc-plot').first();
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await s.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await s.page.locator('.xc-tip').first().waitFor({ state: 'visible', timeout: 5000 });
  const at = await s.page.locator('.xc-tip .xc-at').first().innerText();
  const rows = await s.page.$$eval('.xc-tip .xc-row', (els) => els.map((el) => [el.querySelector('span')?.textContent ?? '', el.querySelector('b')?.textContent ?? '']));
  return { step: Number(at.replace(/[^\d]/g, '')), rows: rows.map(([name, value]) => [name, Number(value)]) };
}

const close = (shown: number, real: number) => Math.abs(shown - real) <= real * 0.02 + 0.006;

const inTheme = (theme: Theme) => async (d: Doors) => {
  const { id } = await chartedExperiment(d);
  const s = await d.screen(`/experiments?project=so-arm-101&open=${id}`, { theme });
  await s.see('css=.xc-plot canvas', 20_000).catch(async () => {
    await s.shot(`no-chart-${theme}`);
    throw new Error(`In the ${theme} theme the experiment’s Write-up shows no chart: ${(await s.text('#xw-charts').catch(() => '')) || 'no charts band'}.`);
  });
  const key = await s.text('.xc-key');
  expect(key.includes(RUN), `In the ${theme} theme the loss chart’s key does not name your run ${RUN} (it reads “${key}”).`);
  expect(key.includes(BASELINE.label), `In the ${theme} theme the loss chart has no baseline: its key reads “${key}”, without “${BASELINE.label}”.`);

  const lines = await drawn(s);
  const run = contrast(lines.run.colour, lines.bg), base = contrast(lines.base.colour, lines.bg);
  if (lines.run.pixels < 40 || lines.base.pixels < 40 || run < FLOOR || base < FLOOR) await s.shot(`lines-${theme}`);
  expect(lines.run.pixels >= 40, `In the ${theme} theme your run’s curve is not drawn on the loss chart.`);
  expect(lines.base.pixels >= 40, `In the ${theme} theme the baseline’s dashed line is not drawn on the loss chart.`);
  expect(run >= FLOOR, `In the ${theme} theme your run’s curve is hard to see: ${run}:1 against the chart’s background (at least ${FLOOR}:1 is readable).`);
  expect(base >= FLOOR, `In the ${theme} theme the baseline’s line is hard to see: ${base}:1 against the chart’s background (at least ${FLOOR}:1 is readable).`);

  const { step, rows } = await pointAtMiddle(s);
  const value = (name: string) => rows.find(([shown]) => shown.includes(name))?.[1];
  const mine = value(RUN), theirs = value(BASELINE.label);
  expect(mine !== undefined && close(mine, runLoss(step)),
    `Pointing at step ${step}, the chart reads your run at ${mine ?? 'nothing'}, but the PC logged ${runLoss(step).toFixed(3)} there.`);
  expect(theirs !== undefined && close(theirs, baseLoss(step)),
    `Pointing at step ${step}, the chart reads the baseline at ${theirs ?? 'nothing'}, but W&B has ${baseLoss(step).toFixed(3)} there.`);

  const faint = await s.faint(FLOOR, '#xw-charts');
  expect(!faint.length, `In the ${theme} theme text in the charts is too faint to read: ${faint.slice(0, 2).map((f) => `“${f.text}” (${f.ratio}:1)`).join(', ')}.`);
};

export default {
  result: 'exp.charts',
  on: ['WANDB'],
  ways: {
    'he opens its Write-up in the light theme': inTheme('light'),
    'he opens its Write-up in the dark theme': inTheme('dark'),
  },
} satisfies AppCheck;
