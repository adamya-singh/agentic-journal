'use client';

// Ask OpenClaw about the whole project: the chats a workspace has (WorkspaceChats: the list, one chat open, the
// composer with its model picker), in a pane of their own at the right of the page, over it. Nothing else comes
// with them: no brief, no tabs, nothing of the page repeated. The page stays as it is and usable beside the pane,
// and closing it gives the page back untouched. A pill on the sky, beside "+ Experiment", opens it.
//
// The chats are kept like the GPU's and the Planned workspace's, under an id of their own in no record:
// `exp-project` for SO-ARM-101, `exp-<project>-project` for another (`exp-qwen-project`). A chat there is told the
// whole project (its directions, every experiment, the planned ones by their P numbers, the GPU's line, his notes).
// On a phone the pane is the whole screen, as a workspace's Chat tab is.
import React from 'react';
import { createPortal } from 'react-dom';
import { ChatsPanel, useTaskChats } from '@/components/sunrise/WorkspaceChats';
import { projectChatId } from '@/lib/experiments/types';

/** What a project's chat offers to ask before there is one. */
const PROJECT_SUGGESTIONS = ['What should I run next?', 'What have we learned so far?', 'What am I missing?'];

const PHONE = '(max-width: 640px)';
function usePhone(): boolean {
  const [phone, setPhone] = React.useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches);
  React.useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query) return;
    const change = () => setPhone(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return phone;
}

/** The pill on the sky. Lit while the pane is open; a dot while OpenClaw answers or an answer waits on him. */
export function ProjectChatButton({ name, open, waiting, working, onToggle }: { name: string; open: boolean; waiting: number; working: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="xs-ask" aria-label={`Ask OpenClaw about ${name}`} aria-pressed={open} aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }}
      title={`Chat with OpenClaw about the whole of ${name}: its directions, every experiment, the planned ones, the GPU and your notes`}>
      <i className={`xs-orb${working ? ' working' : waiting > 0 ? ' waiting' : ''}`} aria-hidden="true" />
      <span className="xs-ask-l">Ask OpenClaw<span className="xs-ask-of"> about this project</span></span>
      {waiting > 0 && <em role="img" aria-label={`${waiting} waiting on you`}>{waiting}</em>}
    </button>
  );
}

const noSurface = () => {};

/**
 * The pill and, while it is open, the pane, for the project showing. The page keys it by the project, so another
 * project's chats start from their own list, with nothing of the one before (its chat, its draft) carried over.
 * `open` is the page's: opening a workspace or showing another project closes it there.
 */
export function ProjectChatHost({ project, name, open, onToggle, onClose }: { project: string; name: string; open: boolean; onToggle: () => void; onClose: () => void }) {
  const chats = useTaskChats(projectChatId(project), open);
  return (
    <>
      <ProjectChatButton name={name} open={open} waiting={chats.waiting} working={chats.working > 0} onToggle={onToggle} />
      {open && <ProjectChat name={name} chats={chats} onClose={onClose} />}
    </>
  );
}

/**
 * The pane. It sits under the site's header while the header is in view, and takes the window's height once the page
 * is scrolled past it, so the chat stays beside whatever part of the page he is reading.
 */
export function ProjectChat({ name, chats, onClose }: { name: string; chats: ReturnType<typeof useTaskChats>; onClose: () => void }) {
  const phone = usePhone();
  const [top, setTop] = React.useState(0);
  React.useEffect(() => {
    const header = document.querySelector('header');
    const place = () => setTop(Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0)));
    place();
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place); window.removeEventListener('resize', place); };
  }, []);
  // Escape closes it (the composer gives Escape up first, so a draft is never lost to it).
  React.useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  return createPortal(
    <div className={`xpc${phone ? ' phone' : ''}`} style={phone ? undefined : { top }} role="dialog" aria-modal="false" aria-label={`Chats with OpenClaw about ${name}`}>
      <div className={`srp${phone ? ' cols-1 on-chat' : ' wide'}`}>
        {phone ? (
          <header className="srw-top">
            <button type="button" className="srw-back" onClick={onClose} aria-label="Close the chats, back to the page">‹</button>
            <b>{name}</b>
          </header>
        ) : (
          <header className="srw-bar">
            <div className="srw-name">
              <span className="srp-eyebrow"><i className="xpc-orb" aria-hidden="true" /><span>OpenClaw · the whole project</span></span>
              <h1 title={name}>{name}</h1>
            </div>
            <span className="sp" />
            <button type="button" className="srw-ico" onClick={onClose} aria-label="Close the chats" title="Close (Esc). The page stays as it is.">✕</button>
          </header>
        )}
        <aside className="srw-chats" aria-label={`Your chats with OpenClaw about ${name}`}>
          <div className="srw-claw">
            <ChatsPanel chats={chats} about={null} autoFocus={!phone} phone={phone} onShowSurface={noSurface} subject="project" suggestions={PROJECT_SUGGESTIONS} />
          </div>
        </aside>
      </div>
    </div>,
    document.body,
  );
}
