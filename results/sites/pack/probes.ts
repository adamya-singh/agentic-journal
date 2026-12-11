// What is read of a page to compare a fake with the real one (results/kit/parity.ts) and to capture the real one
// (./capture.ts): the computed style and box of fixed elements, and the CSS rules scripts inserted at run time.
// Both functions run inside the page (page.evaluate), so they use nothing from outside.

/**
 * A fixed element to compare: its name and the selector that finds it on both pages (the first match), and whether its
 * height and top are fixed too (a toolbar, a button: compared in full; a list or a text: by left and width only).
 */
export type Probe = [name: string, selector: string, fixedBox?: boolean];

export interface ProbeReading {
  name: string;
  missing?: boolean;
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: string;
  color?: string;
  backgroundColor?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export function readProbes(probes: Probe[]): ProbeReading[] {
  return probes.map(([name, selector]) => {
    const el = document.querySelector(selector);
    if (!el) return { name, missing: true };
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      name, fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, color: cs.color, backgroundColor: cs.backgroundColor,
      x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
    };
  });
}

/**
 * The rules scripts put in <style> tags through the CSSOM (CSS-in-JS), and the sheets they adopted (CodeMirror's
 * themes): a saved DOM shows the tags empty and has no adopted sheets at all.
 */
export function readCssom(): string {
  const out: string[] = [];
  for (const sheet of Array.from(document.adoptedStyleSheets ?? [])) {
    try {
      out.push(Array.from(sheet.cssRules).map((r) => r.cssText).join('\n'));
    } catch {}
  }
  for (const sheet of Array.from(document.styleSheets)) {
    const node = sheet.ownerNode as HTMLElement | null;
    if (!node || node.tagName !== 'STYLE') continue;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    const text = Array.from(rules).map((r) => r.cssText).join('\n');
    if ((node.textContent ?? '').trim().length < text.length / 2) out.push(text);
  }
  return out.join('\n');
}
