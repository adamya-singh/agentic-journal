// A dark copy of a stylesheet written with literal light colours.
//
// The workspaces (a task's, an experiment's) were drawn as a daylight pane: about a thousand colour literals over
// a dozen stylesheets, none of them tokens. Rather than restate each by hand, darkCss() reads such a stylesheet
// and answers the rules that undo it for the dark theme: the same selectors under `.dark`, the same declarations,
// each colour turned over in lightness (white becomes the dark ground, ink becomes light, an accent stays an
// accent) with its hue kept. What is dark on purpose in daylight (a code block, a 3D stage) is left alone, and
// so are dark shadows, which stay dark on any ground; a light shadow layer is turned, a bevel's white highlight
// down to a faint one.
//
// A rule that takes a colour away or gives one without a literal (border:0, background:none, an accent through
// var(--a)) is written under `.dark` as it is, when it overrides a rule whose colour is turned: the dark copy is
// one class heavier and comes later, so without a copy of its own the override would lose to it, and the dark
// theme would get back the box, strip or plain border that daylight took off. A kept selector gets that copy too
// (it stays as it is, ahead of what it overrides). A rule already written under `.dark` by hand is not copied,
// and nothing is restated over it; neither is a url(), whose dark version is written by hand.

type Rgb = [number, number, number];
const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function toOklab([r, g, b]: Rgb): Rgb {
  const [lr, lg, lb] = [srgbToLinear(r / 255), srgbToLinear(g / 255), srgbToLinear(b / 255)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/** A light-theme colour as the dark theme shows it: lightness turned over, hue kept, grounds a little less vivid. */
export function darkOf(rgb: Rgb): Rgb {
  const [L, a, b] = toOklab(rgb);
  const to = Math.min(0.95, Math.max(0.13, 1.02 - 0.86 * L));
  // A cream ground turned over at full strength is mud: grounds keep a hint of their warmth, no more.
  let keep = to < 0.3 ? 0.55 : 1;
  for (let i = 0; i < 12; i++, keep *= 0.85) {
    const out = fromOklab([to, a * keep, b * keep]);
    if (out.every((c) => c >= -0.002 && c <= 1.002) || i === 11) return out.map((c) => Math.round(255 * Math.min(1, Math.max(0, linearToSrgb(Math.min(1, Math.max(0, c))))))) as Rgb;
  }
  return rgb;
}

const COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(\s*[\d.]+\s*[, ]\s*[\d.]+\s*[, ]\s*[\d.]+\s*(?:[,/]\s*[\d.]+%?\s*)?\)/g;
function parse(text: string): { rgb: Rgb; alpha: number } | null {
  if (text.startsWith('#')) {
    const hex = text.slice(1), wide = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    if (wide.length !== 6 && wide.length !== 8) return null;
    const n = (i: number) => parseInt(wide.slice(i, i + 2), 16);
    return { rgb: [n(0), n(2), n(4)], alpha: wide.length === 8 ? n(6) / 255 : 1 };
  }
  const parts = text.slice(text.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean);
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  return { rgb: [Number(parts[0]), Number(parts[1]), Number(parts[2])], alpha };
}
const turn = (value: string) => value.replace(COLOUR, (text) => {
  const c = parse(text);
  if (!c) return text;
  const [r, g, b] = darkOf(c.rgb);
  return c.alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${+c.alpha.toFixed(3)})`;
});

type Node = { selector: string; body: string } | { at: string; children: Node[] };
/** Rules and the @-blocks around them, comments dropped. Enough CSS for stylesheets written by hand in this repo. */
function read(css: string): Node[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let at = 0;
  const block = (): Node[] => {
    const out: Node[] = [];
    while (at < text.length) {
      const open = text.indexOf('{', at), close = text.indexOf('}', at);
      if (close !== -1 && (open === -1 || close < open)) { at = close + 1; return out; }   // the end of the block we are in
      if (open === -1) break;
      const head = text.slice(at, open).trim();
      at = open + 1;
      if (/^@(media|supports|container|layer)\b/.test(head)) out.push({ at: head, children: block() });
      else {
        // A rule, or an @-block with nothing to turn (keyframes, font-face): its body is read to its matching brace.
        let depth = 1, end = at;
        for (; end < text.length && depth > 0; end++) depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0;
        if (!head.startsWith('@')) out.push({ selector: head, body: text.slice(at, end - 1) });
        at = end;
      }
    }
    return out;
  };
  return block();
}
/** The declarations of a rule: split at the semicolons that are not inside brackets. */
function declarations(body: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0, from = 0;
  for (let i = 0; i <= body.length; i++) {
    const ch = body[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if ((ch === ';' && depth === 0) || i === body.length) {
      const one = body.slice(from, i), colon = one.indexOf(':');
      if (colon > 0) out.push([one.slice(0, colon).trim(), one.slice(colon + 1).trim()]);
      from = i + 1;
    }
  }
  return out;
}
const splitSelectors = (selector: string) => {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i <= selector.length; i++) {
    const ch = selector[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if ((ch === ',' && depth === 0) || i === selector.length) { out.push(selector.slice(from, i).trim()); from = i + 1; }
  }
  return out.filter(Boolean);
};
const FILTER = /^(-webkit-)?(filter|backdrop-filter)$/;
/** What a declaration paints, so a shorthand and its longhands count as one (border:0 undoes border-color). */
const paints = (prop: string) => {
  const p = prop.replace(/^-webkit-/, '');
  if (/^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-(width|style|color))?$/.test(p)) return 'border';
  const family = p.match(/^(background|outline|text-decoration|column-rule)(-|$)/);
  return family && !(family[1] === 'outline' && p === 'outline-offset') ? family[1] : p;
};
const DARK = /\.dark(?![\w-])/;
type Element = { tag: string; names: string[]; pseudo: string; key: string; keys: string[]; around: string[]; all: Set<string> };
const elements = new Map<string, Element>();
/** The element a selector styles, as its last compound names it: tag, classes, ids and attributes, pseudo-element. */
function element(selector: string): Element {
  const known = elements.get(selector);
  if (known) return known;
  let depth = 0, from = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch)) from = i + 1;
  }
  const last = selector.slice(from).replace(/:(not|is|where|has)\((?:[^()]|\([^()]*\))*\)/g, '');
  const names = last.match(/[.#][\w-]+|\[[^\]]*\]/g) ?? [];
  const tag = (last.match(/^[a-z][\w-]*/i) ?? [''])[0].toLowerCase();
  const pseudo = (last.match(/::?(before|after|placeholder|marker|selection)\b/) ?? [''])[0].replace(/^:+/, '');
  // Filed under one name (or the tag, or nothing): a rule that overrides it has that name too.
  const key = names[0] ?? (tag ? `<${tag}>` : '*');
  // Named by its tag alone (`.srk-m code`), an element is named by where it sits: an override must say that too.
  const all = new Set(selector.match(/[.#][\w-]+/g) ?? []);
  const out = { tag, names, pseudo, key, keys: [...names, ...(tag ? [`<${tag}>`] : []), '*'], around: names.length ? [] : [...all], all };
  elements.set(selector, out);
  return out;
}
const SHADOW = /^(-webkit-)?(box-shadow|text-shadow)$/;
// A light inset layer is a bevel's highlight: on a dark ground it stays one, at this share of its alpha.
const BEVEL = 0.07;

/** A shadow with its light layers turned and the rest as written, or null when no layer is light. */
function turnShadow(value: string): string | null {
  const layers: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i <= value.length; i++) {
    const ch = value[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if ((ch === ',' && depth === 0) || i === value.length) { layers.push(value.slice(from, i)); from = i + 1; }
  }
  let changed = false;
  const out = layers.map((layer) => {
    // One literal colour and no other function: a colour-mix() or var() layer is not ours to read.
    const found = layer.match(COLOUR);
    if (found?.length !== 1 || layer.replace(COLOUR, '').includes('(')) return layer;
    const c = parse(found[0]);
    if (!c || toOklab(c.rgb)[0] < 0.8) return layer;
    changed = true;
    return /\binset\b/.test(layer) ? layer.replace(COLOUR, `rgb(255 255 255 / ${+(c.alpha * BEVEL).toFixed(3)})`) : turn(layer);
  });
  return changed ? out.join(',') : null;
}

export interface DarkOptions {
  /** What a dark page has above the styled thing: `.dark` alone, or `.dark .srp` for styles also used elsewhere. */
  under: string;
  /** The class of the thing itself, when rules name it first (`.srp{...}`): those go under `.dark` directly. */
  root?: string;
  /** Only rules whose selector matches are turned. */
  only?: RegExp;
  /** Selectors of what is dark on purpose in daylight (a code block, a 3D stage, a window) and stays as it is. */
  keep?: RegExp;
}

/** The rules that make a light stylesheet dark under `.dark`. Add them after the stylesheet itself. */
export function darkCss(css: string, { under, root, only, keep }: DarkOptions): string {
  const nodes = read(css);
  const kept = (selector: string) => keep !== undefined && keep.test(selector);
  const place = (selector: string) => (root && new RegExp(`^\\${root}(?![\\w-])`).test(selector) ? `.dark ${selector}` : `${under} ${selector}`);

  // A declaration as the dark copy has it: turned, as written (a value with no light colour in it), or none.
  const seen = new Map<string, { out: string; turned: boolean } | null>();
  const dark = (prop: string, value: string): { out: string; turned: boolean } | null => {
    if (FILTER.test(prop) || value.includes('url(')) return null;
    if (value.search(COLOUR) === -1) return { out: value, turned: false };
    const at = `${prop}:${value}`;
    if (!seen.has(at)) {
      const out = SHADOW.test(prop) ? turnShadow(value) : turn(value);
      seen.set(at, out === null ? { out: value, turned: false } : { out, turned: true });
    }
    return seen.get(at)!;
  };
  // What the sheet turns, by what it paints and the element it names; and what a rule under `.dark` says by hand.
  const turnedHere = new Map<string, string[]>(), byHand = new Set<string>(), body = new Map<Node, [string, string][]>();
  const scan = (list: Node[]): void => list.forEach((node) => {
    if ('at' in node) return scan(node.children);
    body.set(node, declarations(node.body));
    for (const [prop, value] of body.get(node)!) {
      if (DARK.test(node.selector)) splitSelectors(node.selector).forEach((s) => byHand.add(`${s}|${paints(prop)}`));
      else if ((!only || only.test(node.selector)) && dark(prop, value)?.turned) {
        for (const s of splitSelectors(node.selector)) if (!kept(s)) {
          const key = `${paints(prop)}|${element(s).key}`;
          turnedHere.set(key, [...(turnedHere.get(key) ?? []), s]);
        }
      }
    }
  });
  scan(nodes);
  // A rule overrides a turned one when it names the same element: every class, id and attribute of the other's
  // last compound, and its tag. Only then does it need its own dark copy, as written.
  const overrides = (selector: string, prop: string) => {
    const mine = element(selector);
    return mine.keys.some((key) => (turnedHere.get(`${paints(prop)}|${key}`) ?? []).some((other) => {
      const it = element(other);
      return it.pseudo === mine.pseudo && (!it.tag || it.tag === mine.tag) && it.names.every((n) => mine.names.includes(n))
        && it.around.every((n) => mine.all.has(n));
    }));
  };

  const write = (list: Node[]): string => list.map((node) => {
    if ('at' in node) { const inner = write(node.children); return inner ? `${node.at}{${inner}}` : ''; }
    if (only && !only.test(node.selector)) return '';
    const all = splitSelectors(node.selector).filter((s) => !DARK.test(s));
    if (all.length === 0) return '';
    const rule = (selectors: string[], turning: boolean) => {
      const decls = body.get(node)!.flatMap(([prop, value]) => {
        const d = dark(prop, value);
        if (!d) return [];
        if (d.turned) return turning ? [`${prop}:${d.out}`] : [];
        const restate = selectors.some((s) => overrides(s, prop)) && !selectors.some((s) => byHand.has(`${place(s)}|${paints(prop)}`));
        return restate ? [`${prop}:${d.out}`] : [];
      });
      return selectors.length && decls.length ? `${selectors.map(place).join(',')}{${decls.join(';')}}` : '';
    };
    return rule(all.filter((s) => !kept(s)), true) + rule(all.filter(kept), false);
  }).join('');
  return `\n${write(nodes)}\n`;
}
