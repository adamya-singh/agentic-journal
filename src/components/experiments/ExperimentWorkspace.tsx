'use client';

// The workspace of one experiment, in the pane on the sky (ExperimentsView.tsx puts it there).
import React from 'react';
import { TaskPane } from '@/components/sunrise/TaskPane';
import { experimentOfWorkspace, needsReview, unstarted, workspaceId, type Experiment, type ExperimentsView as View } from '@/lib/experiments/types';
import type { OpenIn } from './GpuQueue';
import { ExperimentPane } from './ExperimentPane';
import { WriteupTab, useWriteup } from './ExperimentWork';

type Change = (body: Record<string, unknown>) => Promise<string | void>;

/**
 * The workspace of one experiment: the one a task gets, opening on the experiment's write-up. One that has not started
 * carries "‹ Planned" (`onPlanned`), back to the Planned workspace; `fresh` opens its edit form, for its question.
 */
export function ExperimentWorkspace({ experiment, view, onGoto, onChange, onClose, onChanged, onPlanned, fresh }: {
  experiment: Experiment; view: View; onGoto: OpenIn; onChange: Change; onClose: () => void; onChanged: () => void; onPlanned: () => void; fresh: boolean;
}) {
  const writeup = useWriteup(view.id, experiment.id);
  const asker = React.useRef<((text: string) => void) | null>(null);
  const ask = React.useCallback((text: string) => asker.current?.(text), []);
  return (
    // The work surfaces and the chats with OpenClaw are kept under the experiment's id. What the record knows (its
    // picture, its result, his notes, groups and flag) heads the brief.
    <TaskPane
      taskId={workspaceId(view.id, experiment.id)}
      data={view.sunrise}
      record
      briefHead={<ExperimentPane experiment={experiment} view={view} onGoto={(id) => onGoto(id, view.id)} onChange={onChange} fresh={fresh} />}
      sheets={[
        { id: 'writeup', label: 'Write-up', tag: experiment.status === 'running' ? 'running' : needsReview(experiment) ? 'new result' : undefined, node: <WriteupTab project={view.id} experiment={experiment} writeup={writeup} onChange={onChange} onAsk={ask} /> },
      ]}
      asker={asker}
      onClose={onClose}
      onGoto={(id) => { const found = experimentOfWorkspace(id); if (found) onGoto(found.id, found.project); }}
      onChanged={onChanged}
      onLetGo={() => {}}
      onUndo={() => {}}
      back={unstarted(experiment) ? { label: 'Planned', onBack: onPlanned } : undefined}
    />
  );
}
