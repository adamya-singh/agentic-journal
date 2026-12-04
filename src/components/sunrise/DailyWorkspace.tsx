'use client';

// What a daily task opens to: the workspace any task gets, done for today instead of done. Most dailies start
// with nothing in them. The LeetCode daily opens on today's problem (picked each morning where practice pays
// most) and has the map of how good he is at each topic beside it.
import React from 'react';
import { getCurrentDateISO } from '@/lib/current-date';
import type { HorizonDaily } from '@/lib/horizon';
import { SkillMapSheet, TodaySheet, useLeetCode } from '@/components/leetcode/LeetCodeSheets';
import { TaskPane } from './TaskPane';

type PaneProps = Omit<React.ComponentProps<typeof TaskPane>, 'taskId' | 'daily' | 'sheets' | 'asker' | 'pager' | 'record' | 'briefHead' | 'step'>;

/** The dailies that have a workspace of their own making. TensorTonic's is built after LeetCode's. */
export function dailyKind(title: string): 'leetcode' | null {
  return /leet\s*code/i.test(title) && !/tensor\s*tonic/i.test(title) ? 'leetcode' : null;
}

export function DailyWorkspace({ daily, ...pane }: PaneProps & { daily: HorizonDaily }) {
  if (dailyKind(daily.title) === 'leetcode') return <LeetCodeWorkspace daily={daily} {...pane} />;
  return <TaskPane taskId={daily.id} daily={{ done: daily.done }} {...pane} />;
}

function LeetCodeWorkspace({ daily, ...pane }: PaneProps & { daily: HorizonDaily }) {
  const lc = useLeetCode();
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
          id: 'lc-today', label: 'Today’s problem', title: pick ? `${pick.number}. ${pick.title}` : undefined,
          node: <TodaySheet lc={lc} doneToday={daily.done} onDone={checkOff} onOpenHere={(url) => pager.current?.(url)} onAsk={(text) => asker.current?.(text)} />,
        },
        { id: 'lc-map', label: 'Skill map', node: <SkillMapSheet lc={lc} /> },
      ]}
      asker={asker}
      pager={pager}
      {...pane}
    />
  );
}
