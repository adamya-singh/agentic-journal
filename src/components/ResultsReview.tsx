'use client';

import React, { useEffect, useState } from 'react';

type Label = 'good' | 'bad';

interface ReviewItem {
  id: string;
  result: string;
  sentence: string;
  situation: string;
  output: string;
  outputLength: number;
  producedAt: string;
  link?: string;
  label?: Label;
  note?: string;
}

const QUIET = 'text-gray-500 dark:text-gray-400';

/** The pressed button fills in the Status page's green or red; the other stays outlined. */
const BUTTONS: { label: Label; words: string; filled: string }[] = [
  { label: 'good', words: 'Good', filled: 'border-[#2fcc66] bg-[#2fcc66] text-white' },
  { label: 'bad', words: 'Bad', filled: 'border-[#e74c3c] bg-[#e74c3c] text-white' },
];
const OUTLINED =
  'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800';

async function readItems(response: Response, fallback: string): Promise<ReviewItem[]> {
  const payload = await response.json();
  if (!response.ok || !payload.success) throw new Error(payload.error || fallback);
  return payload.data.items;
}

function ReviewRow({ item, onSaved }: { item: ReviewItem; onSaved: (items: ReviewItem[]) => void }) {
  const [note, setNote] = useState(item.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (label: Label) => {
    setSaving(true);
    try {
      const response = await fetch('/api/results/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: item.id, label, note: note.trim() || undefined }),
      });
      onSaved(await readItems(response, 'Not saved. Try again.'));
      setError('');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Not saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="py-4 text-sm first:pt-0 last:pb-0">
      <p className="text-gray-900 dark:text-gray-100">{item.sentence}</p>
      <p className={`text-xs ${QUIET}`}>{item.situation}</p>
      <div className="ml-1.5 mt-2 border-l border-gray-200 pl-4 dark:border-gray-800">
        <p className="whitespace-pre-wrap break-words text-gray-700 dark:text-gray-300">{item.output}</p>
        {(item.outputLength > item.output.length || item.link) && (
          <p className={`mt-1 text-xs ${QUIET}`}>
            {item.outputLength > item.output.length && <>… cut, {item.outputLength} characters in all</>}
            {item.outputLength > item.output.length && item.link && ' · '}
            {item.link && (
              <a href={item.link} target="_blank" rel="noreferrer" className="underline hover:text-gray-700 dark:hover:text-gray-200">
                Open
              </a>
            )}
          </p>
        )}
      </div>
      <input
        type="text"
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={500}
        placeholder="Note (optional)"
        className="mt-3 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-base text-gray-900 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:text-sm dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100 dark:placeholder:text-gray-500"
      />
      <div className="mt-2 flex gap-2">
        {BUTTONS.map(({ label, words, filled }) => (
          <button
            key={label}
            type="button"
            onClick={() => save(label)}
            disabled={saving}
            aria-pressed={item.label === label}
            className={`h-11 min-w-24 flex-1 rounded-md border px-5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-70 sm:h-9 sm:flex-none ${item.label === label ? filled : OUTLINED}`}
          >
            {words}
          </button>
        ))}
      </div>
      {error && <p className="mt-1.5 text-xs text-[#e74c3c]">{error}</p>}
    </li>
  );
}

/** "To review": a few things the Journal produced for a quality result, each marked Good or Bad by him. */
export function ResultsReview() {
  const [items, setItems] = useState<ReviewItem[]>([]);

  useEffect(() => {
    fetch('/api/results/review', { cache: 'no-store' })
      .then((response) => readItems(response, ''))
      .then(setItems)
      .catch(() => setItems([]));
  }, []);

  if (items.length === 0) return null;
  return (
    <div className="border-t border-gray-200 px-4 py-5 sm:px-8 dark:border-gray-800">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">To review</h3>
      <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800">
        {items.map((item) => (
          <ReviewRow key={item.id} item={item} onSaved={setItems} />
        ))}
      </ul>
    </div>
  );
}
