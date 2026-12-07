'use client';

// His own notes about the showing project, at the foot of the page under the history: why this project, what he is
// after. Kept per project by the Journal (/api/experiments/notes), newest first. Pressing a note edits it, and a
// note emptied and saved is gone.
import React from 'react';
import type { ProjectNote } from '@/lib/experiments/types';

const dated = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function Editor({ start, label, onSave, onCancel }: { start: string; label: string; onSave: (text: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = React.useState(start);
  const [busy, setBusy] = React.useState(false);
  const area = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => { const el = area.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, []);
  const save = async () => { setBusy(true); await onSave(text); setBusy(false); };
  return (
    <div className="xn-edit">
      <textarea ref={area} value={text} aria-label={label} placeholder="Why this project, what you are after, what you keep coming back to…"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onCancel(); } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void save(); }} />
      <div className="xh-dirs">
        <button type="button" className="xh-dir xn-save" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="xh-dir" onClick={onCancel}>Cancel</button>
        {start !== '' && <span className="xn-hint">Empty it and save to remove the note.</span>}
      </div>
    </div>
  );
}

/** The section itself: his notes, each with its date, and "+ Note". `onSave` answers whether it saved. */
export function NotesSection({ notes, error, onSave }: { notes: ProjectNote[]; error: string; onSave: (id: string | null, text: string) => Promise<boolean> }) {
  const [editing, setEditing] = React.useState<string | null>(null);   // a note's id, or 'new'
  const save = async (id: string | null, text: string) => { if (await onSave(id, text)) setEditing(null); };
  return (
    <section className="xn" aria-label="Your notes on this project">
      <div className="xn-in">
        <h2>Notes. <em>Why this project, in your own words.</em></h2>
        {notes.length === 0 && editing !== 'new' && <p className="xn-none">Nothing written yet.</p>}
        <ol className="xn-list">
          {notes.map((note) => (
            <li key={note.id}>
              {editing === note.id
                ? <Editor start={note.text} label="Edit this note" onSave={(text) => save(note.id, text)} onCancel={() => setEditing(null)} />
                : <button type="button" className="xn-q" onClick={() => setEditing(note.id)} title="Press to edit it">
                    <blockquote>{note.text.split(/\n{2,}/).map((para, index) => <p key={index}>{para}</p>)}</blockquote>
                  </button>}
              <p className="xn-by">{dated(note.at)} · you</p>
            </li>
          ))}
        </ol>
        {editing === 'new'
          ? <Editor start="" label="New note" onSave={(text) => save(null, text)} onCancel={() => setEditing(null)} />
          : <div className="xh-dirs"><button type="button" className="xh-dir" onClick={() => setEditing('new')}>+ Note</button></div>}
        {error !== '' && <p className="xn-err" role="alert">{error}</p>}
      </div>
    </section>
  );
}

/** His notes on one project, read when the page opens and when he comes back to the tab. */
export function ProjectNotes({ project }: { project: string }) {
  const [notes, setNotes] = React.useState<ProjectNote[] | null>(null);
  const [error, setError] = React.useState('');
  const load = React.useCallback(() => {
    fetch(`/api/experiments/notes?project=${encodeURIComponent(project)}`, { cache: 'no-store' }).then((r) => r.json())
      .then((json) => { if (json.success) setNotes(json.data as ProjectNote[]); })
      .catch(() => setNotes((was) => was ?? []));
  }, [project]);
  React.useEffect(() => {
    load();
    const seen = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [load]);
  const save = async (id: string | null, text: string): Promise<boolean> => {
    try {
      const json = await fetch('/api/experiments/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project, id, text }) }).then((r) => r.json());
      if (!json.success) { setError(json.error || 'That did not save. Try again.'); return false; }
      setNotes(json.data as ProjectNote[]); setError('');
      return true;
    } catch { setError('That did not save: the Journal did not answer.'); return false; }
  };
  if (notes === null) return null;
  return <NotesSection notes={notes} error={error} onSave={save} />;
}
