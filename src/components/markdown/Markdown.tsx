'use client';

// Markdown as every page of the Journal draws it: Streamdown (math by KaTeX, code by Shiki, tables, task lists),
// fitted to the Journal. Each page keeps its own type, spacing and colours: it passes a class of its own and maps
// Streamdown's colour tokens (--foreground, --background, --muted, --muted-foreground, --border, --sidebar, --primary)
// to its inks on that class or around it. What every page shares is in markdown.css.
//
// - Raw HTML in the text stays text, as it was with react-markdown (Streamdown's rehype-raw is left out), and
//   addresses go through the same rule as before (lib/markdown.ts safeUrl), so nothing that was inert becomes live.
// - A picture OpenClaw names by its path on this machine is shown through the Journal (lib/markdown.ts), sized to the
//   page, and opens full size in a new tab.
// - `math`: `double` reads only $$…$$ (dollar amounts stay money), `single` also $…$, `guarded` $…$ only where it
//   reads as math by pandoc's rule ("$120k–$150k" stays money).
// - `live`: text still being written; half a formula or an open code fence waits instead of flickering.
import 'katex/dist/katex.min.css';
import './markdown.css';
import React from 'react';
import { Block, defaultRemarkPlugins, Streamdown, type Components, type ControlsConfig } from 'streamdown';
import { createMathPlugin } from '@streamdown/math';
import { code } from '@streamdown/code';
import { guardDollars, markdownUrl } from '@/lib/markdown';
import { isInternalHref } from '@/lib/code-sessions-ui';

export type MarkdownMath = 'double' | 'single' | 'guarded';

export interface MarkdownProps {
  children: string;
  /** The page's own class for this markdown (its type, spacing and token colours). */
  className?: string;
  /** Overrides for elements, as react-markdown took them (links, a page's own nodes). */
  components?: Components;
  /** Text still being written (OpenClaw's answer as it streams). */
  live?: boolean;
  math?: MarkdownMath;
  /** The path of the markdown file this text is, in OpenClaw's workspace: its pictures are read from its folder. */
  base?: string | null;
  /** Read as a run of words, with no block around it (a sentence inside a paragraph, a table cell, a button). */
  inline?: boolean;
  /** Taller code blocks and tables scroll inside (px); 0 lets them run their full height. */
  codeBlockMaxHeight?: number;
  tableMaxHeight?: number;
}

const MATH = {
  double: createMathPlugin({ singleDollarTextMath: false }),
  single: createMathPlugin({ singleDollarTextMath: true }),
  guarded: createMathPlugin({ singleDollarTextMath: true }),
} as const;
const PLUGINS = {
  double: { math: MATH.double, code },
  single: { math: MATH.single, code },
  guarded: { math: MATH.guarded, code },
} as const;
const REMARK = Object.values(defaultRemarkPlugins);
// Streamdown's default rehype plugins parse raw HTML (rehype-raw), then sanitize and harden it. Without raw HTML
// there is nothing to sanitize, and harden would refuse relative links ("notes.md") that work today.
const REHYPE: [] = [];
// Copy stays; downloads, the table's full-screen view (drawn outside the page's colours) and mermaid go.
const CONTROLS: ControlsConfig = { code: { copy: true, download: false }, table: { copy: true, download: false, fullscreen: false }, image: false, mermaid: false };
const NO_LINK_CHECK = { enabled: false };

const away = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** An element's props without the syntax tree node Streamdown passes along (not an attribute of the element). */
const own = <T extends { node?: unknown }>({ node, ...props }: T) => (void node, props);

/** The elements every page shares unless it passes its own. */
const BASE: Components = {
  // A link to one of the Journal's pages opens here; any other in a new tab (Streamdown's own asks first, in a modal).
  a: (props) => <a {...own(props)} {...(props.href && isInternalHref(props.href) ? {} : away)} />,
  // <strong> as before, so a page's `strong` rules and the browser's bold weight still hold.
  strong: (props) => <strong {...own(props)} />,
  // eslint-disable-next-line @next/next/no-img-element -- a picture in OpenClaw's answer, served as it is
  img: ({ src, alt }) => (typeof src === 'string' && src ? <a className="jmd-pic" href={src} {...away} title="Open full size"><img src={src} alt={alt ?? ''} loading="lazy" /></a> : null),
};

const PlainP = (({ children }: { children?: React.ReactNode }) => <>{children}</>) as Components['p'];

export function Markdown({ children, className, components, live = false, math = 'double', base, inline = false, codeBlockMaxHeight, tableMaxHeight }: MarkdownProps) {
  const text = math === 'guarded' ? guardDollars(children) : children;
  const merged = React.useMemo(() => ({ ...BASE, ...components }), [components]);
  const urlTransform = React.useCallback((url: string, key: string, node: { tagName?: string }) => markdownUrl(url, key, node?.tagName, base), [base]);
  if (inline) {
    // No block around the words: Streamdown's own parts (its Block, without the page wrapper), paragraphs unwrapped.
    return (
      <Block
        content={text}
        index={0}
        isIncomplete={false}
        shouldParseIncompleteMarkdown={false}
        shouldNormalizeHtmlIndentation={false}
        remarkPlugins={[...REMARK, MATH[math].remarkPlugin]}
        rehypePlugins={[MATH[math].rehypePlugin]}
        components={{ p: PlainP, ...merged }}
        urlTransform={urlTransform}
      />
    );
  }
  return (
    <Streamdown
      className={className ? `jmd ${className}` : 'jmd'}
      mode={live ? 'streaming' : 'static'}
      isAnimating={live}
      plugins={PLUGINS[math]}
      rehypePlugins={REHYPE}
      components={merged}
      urlTransform={urlTransform}
      controls={CONTROLS}
      linkSafety={NO_LINK_CHECK}
      lineNumbers={false}
      codeBlockMaxHeight={codeBlockMaxHeight}
      tableMaxHeight={tableMaxHeight}
    >
      {text}
    </Streamdown>
  );
}
