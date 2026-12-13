import test from 'node:test';
import assert from 'node:assert/strict';
import { darkCss, darkOf } from '../src/lib/dark-css.ts';

test('a light colour turns dark, ink turns light, an accent stays an accent', () => {
  const [w] = darkOf([255, 255, 255]), [k] = darkOf([34, 19, 10]);
  assert.ok(w < 45 && k > 200);
  const accent = darkOf([168, 84, 28]);
  assert.ok(accent[0] > accent[2] + 60, 'still orange');
});

test('the dark rules restate only colours, under .dark, and leave dark islands and dark shadows alone', () => {
  const css = `
/* a pane */
.srp{--a:#c2551b;background:#fff;color:#22130a;padding:4px}
.srw-bar{border-bottom:1px solid rgba(60,30,10,.12);box-shadow:0 2px 8px rgba(0,0,0,.2);display:flex}
.xw-cmd{background:#0d1018;color:#f3efe7}
.xw-cmd b,.srw-x{color:#fff}
@keyframes spin{from{color:#000}to{color:#fff}}
@media (max-width:600px){.srw-bar{background:rgba(255,255,255,.5)}.srw-y{display:none}}
.card{background:#fff}`;
  const dark = darkCss(css, { under: '.dark', root: '.srp', only: /\.(srp|srw|xw)/, keep: /\.xw-cmd(?![\w-])/ });
  assert.match(dark, /\.dark \.srp\{--a:rgb\([^)]+\);background:rgb\([^)]+\);color:rgb\([^)]+\)\}/);
  assert.match(dark, /\.dark \.srw-bar\{border-bottom:1px solid rgb\(\d+ \d+ \d+ \/ 0\.12\)\}/);
  assert.ok(!dark.includes('box-shadow') && !dark.includes('padding') && !dark.includes('display'));
  assert.ok(!dark.includes('.xw-cmd'), 'a block that is dark in daylight stays as it is');
  assert.match(dark, /\.dark \.srw-x\{color:/);
  assert.match(dark, /@media \(max-width:600px\)\{\.dark \.srw-bar\{background:rgb\(\d+ \d+ \d+ \/ 0\.5\)\}\}/);
  assert.ok(!dark.includes('spin') && !dark.includes('.card'));
  assert.equal(darkCss('.a{color:#fff}', { under: '.dark .srp' }).trim(), `.dark .srp .a{color:rgb(${darkOf([255, 255, 255]).join(' ')})}`);
});

test('a light shadow layer is turned: an inset highlight goes faint, a light edge goes dark, the rest as written', () => {
  const one = (css: string) => darkCss(css, { under: '.dark' }).trim();
  const dark = /^rgb\((\d+) (\d+) (\d+)\)$/;
  const isDark = (text: string) => { const m = text.match(dark); return !!m && [m[1], m[2], m[3]].every((c) => Number(c) < 80); };

  assert.equal(one('.a{box-shadow:inset 0 1px 0 #fff,0 18px 44px -30px rgba(120,60,10,.55)}'),
    '.dark .a{box-shadow:inset 0 1px 0 rgb(255 255 255 / 0.07),0 18px 44px -30px rgba(120,60,10,.55)}');
  assert.equal(one('.a{box-shadow:0 2px 0 rgba(40,22,10,.12)}'), '');
  assert.equal(one('.a{box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 2px 0 color-mix(in srgb,var(--a) 60%,#000)}'),
    `.dark .a{box-shadow:inset 0 1px 0 rgb(255 255 255 / ${+(0.55 * 0.07).toFixed(3)}),0 2px 0 color-mix(in srgb,var(--a) 60%,#000)}`);
  const edge = one('.a{box-shadow:4px 4px 0 -1px #f4efe6}').match(/^\.dark \.a\{box-shadow:4px 4px 0 -1px (rgb\([^)]+\))\}$/);
  assert.ok(edge && isDark(edge[1]), 'a paper edge turns dark');
  const text = one('.a{text-shadow:0 1px 0 #fff}').match(/^\.dark \.a\{text-shadow:0 1px 0 (rgb\([^)]+\))\}$/);
  assert.ok(text && isDark(text[1]), 'an embossed text-shadow turns dark');
  assert.equal(one('.a{filter:drop-shadow(0 1px 0 #fff)}'), '', 'filters stay as written');
});

test('a rule that takes a colour away, or names one, keeps its place against the dark copies of what it overrides', () => {
  const css = `
.m{background:#fff;border:1px solid rgba(60,30,10,.1);color:#22130a}
.wide .m{border:0;background:none;padding:0}
.m code{background:rgba(120,70,30,.09)}
.m pre code{background:none}
.chip{border:1px solid rgba(60,30,10,.18)}
.chip.picked{border-color:color-mix(in srgb,var(--a) 45%,transparent)}
.y span{color:inherit;display:block}
.dark .m{background-image:url(x.svg)}
.m.icon{background-image:url(y.svg)}`;
  const dark = darkCss(css, { under: '.dark', keep: /(^|\s)pre\b/ });
  assert.match(dark, /\.dark \.wide \.m\{border:0;background:none\}/, 'the reset is written under .dark, its paint only');
  assert.match(dark, /\.dark \.m pre code\{background:none\}/, 'a kept selector keeps its reset too');
  assert.match(dark, /\.dark \.chip\.picked\{border-color:color-mix\(in srgb,var\(--a\) 45%,transparent\)\}/);
  assert.ok(!dark.includes('.y span'), 'a rule that overrides nothing turned gets no copy');
  assert.ok(!dark.includes('.dark .dark') && !dark.includes('url('), 'a rule under .dark by hand, and a url(), stay as they are');
});
