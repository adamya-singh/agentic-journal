'use client';
// What the Pretrain tab and its line under the header share, and the feed's saved preferences.
// The line and the tab body are rendered apart by the shell, so the tab publishes its lens and the
// compass it reads here, and the line subscribes. Kept local to Part 1 (the hub context has no slot).
import { useSyncExternalStore } from 'react';
import type { CompassView, Lens } from '@/components/media/feed/api';
import type { CompassKind } from '@/lib/media/feed-types';
import { startLens } from './url';

/** Same key as the old /media/feed page, so the autoplay choice carries over. */
const PREFS = 'media-feed:prefs';
export interface FeedPrefs {
  /** Written by the old feed page on every visit; no longer read (see startLens). */
  view?: 'stream' | 'theater';
  compass?: Lens;
  /** The compass he chose in the Pretrain tab's Compass select. */
  lens?: CompassKind;
  autoplay?: boolean;
}

export function readPrefs(): FeedPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS) || '{}') as unknown;
    return p && typeof p === 'object' ? (p as FeedPrefs) : {};
  } catch {
    return {}; // Private window.
  }
}

/** Merge into the saved preferences, keeping what the other fields hold. */
export function savePrefs(change: FeedPrefs) {
  try {
    localStorage.setItem(PREFS, JSON.stringify({ ...readPrefs(), ...change }));
  } catch {
    // Private window.
  }
}

/** The compass the Pretrain tab opens on, given the one a link names (if any). */
export const savedLens = (linked?: CompassKind): CompassKind => startLens(linked, readPrefs());

export interface PretrainShared {
  lens?: Lens;
  compass?: CompassView;
}

let shared: PretrainShared = {};
const listeners = new Set<() => void>();

export function publishPretrain(next: PretrainShared) {
  if (next.lens === shared.lens && next.compass === shared.compass) return;
  shared = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => shared;
const empty: PretrainShared = {};

export function usePretrainShared(): PretrainShared {
  return useSyncExternalStore(subscribe, snapshot, () => empty);
}
