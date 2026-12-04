'use client';

// What a daily task opens to: the workspace any task gets, done for today instead of done. Most dailies start
// with nothing in them. The practice dailies (LeetCode, TensorTonic) open on today's problem (picked each morning
// where practice pays most) and have the map of how good he is at each topic beside it.
import React from 'react';
import { getCurrentDateISO } from '@/lib/current-date';
import type { HorizonDaily } from '@/lib/horizon';
import { SkillMapSheet, TodaySheet, usePractice } from '@/components/practice/PracticeSheets';
import type { TrackId } from '@/lib/practice/types';
import { TaskPane } from './TaskPane';

type PaneProps = Omit<React.ComponentProps<typeof TaskPane>, 'taskId' | 'daily' | 'sheets' | 'asker' | 'pager' | 'record' | 'briefHead' | 'step'>;

/**
 * The dailies that have a workspace of their own making: the practice track a daily's title names. TensorTonic is
 * tested first, since its daily is "Start doing TensorTonic like LeetCode".
 */
export function dailyKind(title: string): TrackId | null {
  if (/tensor\s*tonic/i.test(title)) return 'tensortonic';
  if (/leet\s*code/i.test(title)) return 'leetcode';
  return null;
}

// Each track's sheet ids (LeetCode's were there first, so they keep their names).
const SHEET_IDS: Record<TrackId, { today: string; map: string }> = {
  leetcode: { today: 'lc-today', map: 'lc-map' },
  tensortonic: { today: 'tt-today', map: 'tt-map' },
};

export function DailyWorkspace({ daily, ...pane }: PaneProps & { daily: HorizonDaily }) {
  const kind = dailyKind(daily.title);
  if (kind) return <PracticeWorkspace key={kind} kind={kind} daily={daily} {...pane} />;
  return <TaskPane taskId={daily.id} daily={{ done: daily.done }} {...pane} />;
}

function PracticeWorkspace({ kind, daily, ...pane }: PaneProps & { kind: TrackId; daily: HorizonDaily }) {
  const lc = usePractice(kind);
  const asker = React.useRef<((text: string) => void) | null>(null);
  const pager = React.useRef<((url: string) => void) | null>(null);
  const { onChanged } = pane;
  // Saying how the problem went checks the daily off in the same press; the workspace stays open on the result.
  const checkOff = React.useCallback(async () => {
    const res = await fetch('/api/tasks/today/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskId: daily.id, listType: daily.listType, date: getCurrentDateISO(), completed: true }),
    });
    const json = await res.json().catch(() => null) as { success?: boolean; error?: string } | null;
    if (!json?.success) throw new Error(json?.error || 'The daily could not be checked off. Try again.');
    onChanged();
  }, [daily.id, daily.listType, onChanged]);
  const pick = lc.view?.pick ?? null;
  return (
    <TaskPane
      taskId={daily.id}
      daily={{ done: daily.done }}
      sheets={[
        {
          id: SHEET_IDS[kind].today, label: 'Today’s problem', title: pick ? (pick.number !== null ? `${pick.number}. ${pick.title}` : pick.title) : undefined,
          node: <TodaySheet lc={lc} doneToday={daily.done} onDone={checkOff} onOpenHere={(url) => pager.current?.(url)} onAsk={(text) => asker.current?.(text)} />,
        },
        { id: SHEET_IDS[kind].map, label: 'Skill map', node: <SkillMapSheet lc={lc} /> },
      ]}
      asker={asker}
      pager={pager}
      {...pane}
    />
  );
}
