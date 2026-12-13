'use client';

import React from 'react';
import { Markdown } from '../markdown/Markdown';

// Markdown for compass text. Scoped by .cp-md in CP_CSS; the `prose` classes TaskNotesPreview uses
// do nothing here because @tailwindcss/typography is not installed. Only $$…$$ is math: a dollar amount stays money.
const LINKS = { a: ({ ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} target="_blank" rel="noopener noreferrer" /> };

export function CompassMarkdown({ markdown, className = '' }: { markdown: string; className?: string }) {
  return <Markdown className={`cp-md ${className}`.trim()} components={LINKS}>{markdown}</Markdown>;
}
