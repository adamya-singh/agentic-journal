// The shared markdown renderer's rules (src/lib/markdown.ts): which addresses a picture's path becomes, which are
// kept, and which dollar signs are math. Then the same through Streamdown, set up as src/components/markdown/
// Markdown.tsx sets it up: raw HTML stays text and a javascript: link goes, as with react-markdown before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Streamdown } from 'streamdown';
import { createMathPlugin } from '@streamdown/math';
import { guardDollars, markdownUrl, safeUrl, workspacePictureUrl, WORKSPACE_PICTURE_ROUTE } from '../src/lib/markdown';

const route = (p: string) => `${WORKSPACE_PICTURE_ROUTE}${encodeURIComponent(p)}`;

test('a picture named by its path on this machine is read through the Journal; anything else stays as written', () => {
  assert.equal(workspacePictureUrl('~/.openclaw/workspace/learn/x/sources/a.jpg'), route('~/.openclaw/workspace/learn/x/sources/a.jpg'));
  assert.equal(workspacePictureUrl('/home/openclaw/.openclaw/workspace/a.png'), route('/home/openclaw/.openclaw/workspace/a.png'));
  assert.equal(workspacePictureUrl('file:///home/openclaw/.openclaw/workspace/a%20b.png'), route('/home/openclaw/.openclaw/workspace/a b.png'));
  // Web addresses, the Journal's own pages and pictures, and a relative path with no file to read it from.
  for (const kept of ['https://example.com/a.png', '/api/chat-images/abc.png', '/learn/x', 'sources/a.jpg', '#top', '']) assert.equal(workspacePictureUrl(kept), null, kept);
  // In a markdown file, a relative path is read from the file's folder (the route still keeps it inside the workspace).
  assert.equal(workspacePictureUrl('sources/a.jpg', 'learn/x/notes.md'), route('learn/x/sources/a.jpg'));
  assert.equal(workspacePictureUrl('./a.jpg?v=2', 'learn/x/notes.md'), route('learn/x/a.jpg'));
  assert.equal(workspacePictureUrl('../../../etc/passwd', 'learn/x/notes.md'), route('../etc/passwd'));
  assert.equal(workspacePictureUrl('a.jpg', '/home/openclaw/.openclaw/workspace/n.md'), route('/home/openclaw/.openclaw/workspace/a.jpg'));
  assert.equal(workspacePictureUrl('https://x/a.png', 'learn/x/notes.md'), null);
  // Only an image's address is mapped; a link's goes through the same rule as before.
  assert.equal(markdownUrl('~/.openclaw/workspace/a.png', 'href', 'a'), '~/.openclaw/workspace/a.png');
  assert.equal(markdownUrl('~/.openclaw/workspace/a.png', 'src', 'img'), route('~/.openclaw/workspace/a.png'));
});

test('addresses keep react-markdown’s rule: relative and web addresses stay, other schemes go', () => {
  for (const kept of ['https://a.b/c', 'http://a', 'mailto:x@y.z', '/tasks/1', 'notes.md', '#x', '?q=1', 'a/b:c']) assert.equal(safeUrl(kept), kept);
  for (const gone of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>', 'vbscript:x', 'file:///etc/passwd']) assert.equal(safeUrl(gone), '', gone);
});

test('a lone dollar sign is math only where it reads as math; money stays money', () => {
  assert.equal(guardDollars('The range is $120k–$150k base.'), 'The range is \\$120k–\\$150k base.');
  assert.equal(guardDollars('It costs $5 and $10.'), 'It costs \\$5 and \\$10.');
  assert.equal(guardDollars('So $2^n$ steps, and $x_i$ each.'), 'So $2^n$ steps, and $x_i$ each.');
  assert.equal(guardDollars('Pay $5 for $x$.'), 'Pay \\$5 for $x$.');
  assert.equal(guardDollars('Display:\n$$\na^2\n$$\nand $$b$$.'), 'Display:\n$$\na^2\n$$\nand $$b$$.');
  // Code is left alone, and so is an escaped dollar.
  assert.equal(guardDollars('Run `echo $HOME` and\n```sh\nexport A=$B\n```\n'), 'Run `echo $HOME` and\n```sh\nexport A=$B\n```\n');
  assert.equal(guardDollars('A \\$5 fee and $y$.'), 'A \\$5 fee and $y$.');
  // Not across a paragraph break.
  assert.equal(guardDollars('$a\n\nb$'), '\\$a\n\nb\\$');
});

test('through Streamdown as the Journal sets it up: raw HTML stays text, bad links go, money stays, math draws', () => {
  const draw = (text: string, single = true) => renderToStaticMarkup(React.createElement(Streamdown, {
    mode: 'static', rehypePlugins: [], linkSafety: { enabled: false },
    plugins: { math: createMathPlugin({ singleDollarTextMath: single }) },
    urlTransform: (url: string, key: string, node: { tagName?: string }) => markdownUrl(url, key, node?.tagName),
  }, text));
  const html = draw('Hi <img src=x onerror="alert(1)"> <script>alert(2)</script> [go](javascript:alert(3))');
  assert.ok(!/<img|<script|onerror=/i.test(html.replace(/&lt;[^]*?&gt;/g, '')), html);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.ok(!html.includes('javascript:'), html);
  const money = draw(guardDollars('Base $120k–$150k, so $2^n$ grows.'));
  assert.match(money, /\$120k–\$150k/);
  assert.equal((money.match(/class="katex"/g) ?? []).length, 1, money);
  assert.match(draw('$$\nx^2\n$$', false), /katex-display/);
});
