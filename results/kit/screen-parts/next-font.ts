// next/font/google for a page the screen door bundles (results/kit/screen.ts). Nothing is fetched: each font is a
// local stand-in of its kind (sans, mono, serif, condensed), so text widths differ a little from production. The class names and
// CSS variables are the ones the page asks for.
type Options = { variable?: string; weight?: string | string[]; style?: string | string[]; subsets?: string[] };

const STACKS = {
  sans: '"Liberation Sans", "DejaVu Sans", Arial, sans-serif',
  mono: '"DejaVu Sans Mono", "Liberation Mono", monospace',
  serif: '"DejaVu Serif", "Liberation Serif", Georgia, serif',
  condensed: '"Liberation Sans Narrow", "Nimbus Sans Narrow", "DejaVu Sans Condensed", "Arial Narrow", sans-serif',
};

let fonts = 0;

function font(kind: keyof typeof STACKS) {
  return (options: Options = {}) => {
    const name = `screen-font-${++fonts}`;
    const stack = STACKS[kind];
    const style = document.createElement('style');
    style.textContent = `.${name}{font-family:${stack}}${options.variable ? `.${name}-v{${options.variable}:${stack}}` : ''}`;
    document.head.appendChild(style);
    return { className: name, variable: options.variable ? `${name}-v` : '', style: { fontFamily: stack } };
  };
}

export const Geist = font('sans');
export const Geist_Mono = font('mono');
export const Instrument_Serif = font('serif');
export const Barlow = font('sans');
export const Barlow_Condensed = font('condensed');
