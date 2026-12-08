'use client';
import React, { useState } from 'react';
import { Download, Loader2, X } from 'lucide-react';
import { feedApi } from '@/components/media/feed/api';

// Keep on disk for the watch page: a button, and a season picker for a series. The Media page's
// title panel has its own version of this (hub/TitleOnDisk.tsx).
export function KeepOnDisk({
  id,
  selected = false,
  onChanged,
}: {
  id: string;
  selected?: boolean;
  onChanged?: () => void;
}) {
  const [options, setOptions] = useState<{
    title: string;
    kind: string;
    seasons: number[];
    selected: number[];
  }>();
  const [seasons, setSeasons] = useState<number[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const save = async (chosen?: number[]) => {
    setBusy(true);
    setError('');
    try {
      await feedApi('acquisition/request', { id, seasons: chosen });
      setOptions(undefined);
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const open = async () => {
    setBusy(true);
    setError('');
    try {
      const o = await feedApi<NonNullable<typeof options>>('acquisition/prepare', { id });
      if (o.kind === 'film') await save();
      else {
        setOptions(o);
        setSeasons(o.selected);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    try {
      await feedApi('acquisition/cancel', { id });
      setOptions(undefined);
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        disabled={busy}
        aria-pressed={selected}
        title={selected ? 'Manage kept seasons or stop monitoring' : 'Keep on disk'}
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs hover:bg-sky-100 dark:hover:bg-sky-950 ${selected ? 'text-sky-600' : 'text-gray-500'}`}
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}{' '}
        {selected ? 'Keep settings' : 'Keep on disk'}
      </button>
      {selected && !options && (
        <button
          type="button"
          onClick={() => void cancel()}
          disabled={busy}
          className="px-2 text-xs text-gray-500"
        >
          Stop keeping
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      {options && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Keep ${options.title} on disk`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => !busy && setOptions(undefined)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 text-gray-900 dark:bg-gray-900 dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 className="text-lg font-semibold">Keep {options.title} on disk</h2>
              <button
                type="button"
                aria-label="Close season picker"
                onClick={() => setOptions(undefined)}
                className="relative after:absolute after:-inset-3 after:content-['']"
              >
                <X size={20} />
              </button>
            </div>
            <p className="my-3 text-sm text-gray-500">
              Choose seasons. New episodes in these seasons will be added automatically. Future
              seasons are a separate choice.
            </p>
            <div className="max-h-72 overflow-auto space-y-2">
              {options.seasons.map((n) => (
                <label
                  key={n}
                  className="flex gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700"
                >
                  <input
                    type="checkbox"
                    checked={seasons.includes(n)}
                    onChange={(e) =>
                      setSeasons((s) => (e.target.checked ? [...s, n] : s.filter((v) => v !== n)))
                    }
                  />
                  {n === 0 ? 'Specials' : `Season ${n}`}
                </label>
              ))}
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="mt-5 flex justify-between gap-3">
              {selected && (
                <button
                  type="button"
                  onClick={() => void cancel()}
                  disabled={busy}
                  className="text-sm text-gray-500"
                >
                  Stop monitoring; keep files
                </button>
              )}
              <button
                type="button"
                disabled={busy || !seasons.length}
                onClick={() => void save(seasons)}
                className="ml-auto rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                Save seasons
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
