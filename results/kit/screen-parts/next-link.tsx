// next/link for a page the screen door bundles (results/kit/screen.ts): a plain link, so following it loads the page
// it names, which the door serves.
import * as React from 'react';

type Href = string | { pathname?: string; query?: Record<string, string>; hash?: string };
type Props = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: Href; prefetch?: unknown; replace?: unknown; scroll?: unknown; shallow?: unknown; passHref?: unknown; legacyBehavior?: unknown;
};

const toHref = (href: Href) => (typeof href === 'string' ? href
  : `${href.pathname ?? ''}${href.query ? `?${new URLSearchParams(href.query)}` : ''}${href.hash ?? ''}`);

/** Next's own props, which an <a> does not take. */
const NEXT_PROPS = ['prefetch', 'replace', 'scroll', 'shallow', 'passHref', 'legacyBehavior'];

const Link = React.forwardRef<HTMLAnchorElement, Props>(function Link({ href, ...props }, ref) {
  const rest = Object.fromEntries(Object.entries(props).filter(([key]) => !NEXT_PROPS.includes(key)));
  return <a {...rest} href={toHref(href)} ref={ref} />;
});

export default Link;
