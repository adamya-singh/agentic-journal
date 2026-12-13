'use client';

import React from 'react';
import { Markdown } from './markdown/Markdown';

interface TaskNotesPreviewProps {
  markdown: string;
  className?: string;
}

// His own notes: only $$…$$ is math (a dollar amount stays money). Streamdown draws inline code and wraps wide tables
// itself, in the page's Tailwind tokens, so only links are his: every one opens in a new tab.
const LINKS = { a: ({ ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} target="_blank" rel="noopener noreferrer" /> };

export function TaskNotesPreview({ markdown, className = '' }: TaskNotesPreviewProps) {
  return (
    <div className={`prose prose-sm dark:prose-invert max-w-none prose-p:my-2 prose-ul:my-2 prose-ol:my-2 prose-pre:my-2 ${className}`}>
      <Markdown components={LINKS}>{markdown}</Markdown>
    </div>
  );
}
