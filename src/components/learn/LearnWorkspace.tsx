'use client';

// A learning card's workspace: the one a practice daily gets (TaskPane, opening on today's problem, with the skill map
// beside it), full-window over the Learn page. The page has no Sunrise sky, so it gives TaskPane the boxes the sky
// would: a .sr-sky the size of the window (TaskPane measures it), and in it a .sr-pane (a phone's keyboard code
// reads it), whole-screen on a phone as Sunrise's is. Its brief and chats are kept under `learn-<id>`.
import React from 'react';
import { PANE_CSS, TaskPane } from '@/components/sunrise/TaskPane';
import { SUNRISE_CSS } from '@/components/sunrise/sunrise-css';
import { BRIEF_CSS } from '@/components/horizon/TaskBriefCard';
import { CHAT_CSS } from '@/components/horizon/BriefChat';
import { EXPERIMENTS_CSS } from '@/components/experiments/experiments-css';
import { PRACTICE_CSS, SkillMapSheet, TodaySheet, usePractice } from '@/components/practice/PracticeSheets';
import { learnOf } from '@/components/practice/parts';
import type { LearnCardSummary, LearnView } from '@/lib/learn/types';
import type { SunriseData } from '@/lib/sunrise/data';
import { deadlineWords, readinessPercent, readinessWords } from './words';
import { Asks } from './Asks';

/** The workspace's styles: Sunrise's (nested under .sr-hero), the pane's, and the practice sheets'. */
export const WORKSPACE_CSS = SUNRISE_CSS + BRIEF_CSS + CHAT_CSS + PANE_CSS + EXPERIMENTS_CSS + PRACTICE_CSS;

// A card is a record, not a task: nothing on a sky, nothing to date or let go.
const NO_SKY: SunriseData = {
  horizon: {
    now: new Date(0).toISOString(), items: [], further: [], holds: [], stale: [], waiting: [], undated: [], undatedRest: [], wants: [], wantTracks: [], wantsBySection: {},
    cleared: [], dailies: [], dailyWeek: [], hiddenStale: 0, letGoThisWeek: 0, bounds: { climb: 0, altitude: 0 },
  },
  forms: {}, today: [], current: {}, started: {},
};

/** A phone (TaskPane's one column): the workspace is the whole screen. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = React.useState(() => window.innerWidth < 700);
  React.useEffect(() => {
    const seen = () => setNarrow(window.innerWidth < 700);
    window.addEventListener('resize', seen);
    return () => window.removeEventListener('resize', seen);
  }, []);
  return narrow;
}

type CardFacts = Pick<LearnView['card'], 'id' | 'name' | 'goal' | 'deadline' | 'daysLeft' | 'readiness'> & { basis: string; sources: LearnView['card']['sources']; asks: LearnView['card']['asks'] };

/** The card in a few lines, at the head of the brief, with any question OpenClaw has for him. */
function CardBrief({ card, onAnswered }: { card: CardFacts; onAnswered: () => void }) {
  const due = deadlineWords(card.deadline, card.daysLeft);
  const ready = readinessPercent(card.readiness);
  return (
    <div className="lb">
      <span className="lb-k">Learning card</span>
      <h2 className="lb-name">{card.name}</h2>
      {card.goal !== '' && <p className="lb-goal">{card.goal}</p>}
      <Asks cardId={card.id} asks={card.asks ?? []} onAnswered={onAnswered} />
      <p className="lb-facts">
        {due && <span className={`lb-due ${due.tone}`}>{due.text}</span>}
        <span className="lb-ready">
          <span className="lb-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ready} aria-label="Readiness"><i style={{ width: `${ready}%` }} /></span>
          <b>{card.readiness === null ? '–' : `${ready}%`}</b> ready, {readinessWords(card.readiness)}
        </span>
      </p>
      {card.basis !== '' && <p className="lb-basis"><span className="lb-k">How the map was weighted</span>{card.basis}</p>}
      {card.sources.length > 0 && (
        <div className="lb-src">
          <span className="lb-k">Made from</span>
          <ul>{card.sources.map((one) => <li key={one.path}>{one.label}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

export function LearnWorkspace({ summary, onClose, onOpen, onChanged }: {
  summary: LearnCardSummary;
  onClose: () => void;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const trackId = `learn-${summary.id}`;
  const lc = usePractice(trackId);
  const view = lc.view ? learnOf(lc.view) : null;
  const asker = React.useRef<((text: string) => void) | null>(null);
  const pager = React.useRef<((url: string) => void) | null>(null);
  const narrow = useNarrow();
  const [risen, setRisen] = React.useState(false);
  React.useEffect(() => { const frame = requestAnimationFrame(() => setRisen(true)); return () => cancelAnimationFrame(frame); }, []);

  // The page under it is held still while it is open; Escape closes it, unless he is typing.
  React.useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-lw-open', '');
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable)) return;
      if (target instanceof Element && target.closest('[role=dialog][aria-modal=true]:not(.lw-pane), [role=menu]')) return;
      onClose();
    };
    window.addEventListener('keydown', key);
    return () => { html.removeAttribute('data-lw-open'); window.removeEventListener('keydown', key); };
  }, [onClose]);

  const facts: CardFacts = view ? view.card : { ...summary, basis: '', sources: [] };
  const changed = React.useCallback(() => { lc.reload(); onChanged(); }, [lc, onChanged]);
  const pick = view?.pick ?? null;

  return (
    <div className="sr-hero lw">
      <div className={`sr-sky lw-sky${narrow ? ' narrow' : ''}`} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <div className={`sr-pane lw-pane${risen ? ' risen' : ''}${narrow ? ' full' : ''}`} role="dialog" aria-modal="true" aria-label={facts.name}>
          <div className="sr-pane-in">
            <TaskPane
              taskId={trackId}
              data={NO_SKY}
              record
              briefHead={<CardBrief card={facts} onAnswered={changed} />}
              sheets={[
                { id: 'learn-today', label: 'Today’s problem', title: pick?.title, node: <TodaySheet lc={lc} onOpenHere={(url) => pager.current?.(url)} onAsk={(text) => asker.current?.(text)} /> },
                { id: 'learn-map', label: 'Skill map', node: <SkillMapSheet lc={lc} /> },
              ]}
              asker={asker}
              pager={pager}
              onClose={onClose}
              onGoto={(id) => { if (id.startsWith('learn-')) onOpen(id.slice('learn-'.length)); }}
              onChanged={changed}
              onLetGo={() => {}}
              onUndo={() => {}}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
