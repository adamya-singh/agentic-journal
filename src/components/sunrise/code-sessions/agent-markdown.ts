// How a coding agent's markdown draws its links and images (SessionItems.tsx passes it to ReactMarkdown). Plain
// createElement, no JSX, so a test can render it.
import React from 'react';
import { isInternalHref } from '@/lib/code-sessions-ui';

const away = { target: '_blank', rel: 'noopener noreferrer' } as const;

/**
 * Links open in a new tab unless they are the Journal's own pages. Images are not loaded: an agent's reply could
 * otherwise send what it read to any server through an image's address (Codex's own network block does not reach
 * the browser). An image shows as a link with its alt text, to open by hand.
 */
export const AGENT_MARKDOWN = {
  a: ({ href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => React.createElement('a', { href, ...props, ...(isInternalHref(href) ? {} : away) }),
  img: ({ src, alt }: React.ImgHTMLAttributes<HTMLImageElement>) => {
    const url = typeof src === 'string' ? src : '';
    const words = alt?.trim() ? `Image: ${alt.trim()}` : url ? `Image: ${url}` : 'An image';
    return url ? React.createElement('a', { href: url, ...away, title: url }, words) : React.createElement('span', null, words);
  },
};
