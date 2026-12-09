import type { AcquisitionView } from '@/lib/media/acquisition-view';
import type { RankedTitle } from '@/lib/media/ranking';
import type { MediaJob, MediaTitle, MediaView, Tier } from '@/lib/media/types';

export type { AcquisitionView, MediaJob, MediaTitle, MediaView, RankedTitle, Tier };

/** One download request from the acquisition store (`downloads.requests[id]`). */
export type Acquisition = AcquisitionView['requests'][string];

/** The three words of the page title. Kept in the URL as `?tab=`. */
export type HubTab = 'pretrain' | 'unwind' | 'library';
export const HUB_TABS: readonly HubTab[] = ['pretrain', 'unwind', 'library'];
export const TAB_LABEL: Record<HubTab, string> = {
  pretrain: 'Pretrain',
  unwind: 'Unwind',
  library: 'Library',
};

/**
 * Rare tools that open as a sheet over the page. `ranker` is the existing Ranker dialog
 * (the shell mounts it); the others render through Sheets.tsx.
 */
export type SheetName = 'ranker' | 'youtube' | 'taste' | 'services' | 'files';
export const SHEET_LABEL: Record<SheetName, string> = {
  ranker: 'Rank what you watched',
  youtube: 'YouTube history',
  taste: 'Taste card',
  services: 'Downloads and services',
  files: 'Files on this computer',
};
/** The sheet open now, other than the ranker. `arg` is whatever the opener passed. */
export interface OpenSheet {
  name: Exclude<SheetName, 'ranker'>;
  arg?: string;
}

/** The one side panel: a title (every action on it) or "How it is tuned". */
export type HubPanel = { kind: 'title'; id: string } | { kind: 'tuned' };

export interface Toast {
  id: number;
  text: string;
  /** Shown as an "Undo" text button; the hub reloads after it runs. */
  undo?: () => void | Promise<void>;
}

/**
 * GET (no body) or POST (with a body) to `/api/media${path}`. Paths start with a slash
 * (`'/action'`, `'/acquisition'`); `''` is the MediaView. Throws the server's error message.
 */
export type MediaApi = <T>(path?: string, body?: unknown) => Promise<T>;

/** Old-hub filters for the format select ("Any format", Movies, TV and episodes, Anime, YouTube). */
export type MediaFormat = 'all' | 'movie' | 'tv' | 'anime' | 'youtube';

/** Values the old hub page computed from the MediaView and the downloads; see derive.ts. */
export interface HubDerived {
  /** Placed titles, best first, with rank, tier and 1-10 score. */
  ranked: RankedTitle[];
  rankOf: Map<string, RankedTitle>;
  /** Titles sorted into a tier but not yet placed by head-to-head picks. */
  pendingTier: Map<string, Tier>;
  /** IMDb titles: your IMDb rating is 7 or more. YouTube videos: ranking score 7 or more. */
  isLiked: (t: MediaTitle) => boolean;
  /** Every queued or running job, YouTube imports included. */
  activeJobs: MediaJob[];
  /** Queued or running IMDb requests (everything except YouTube imports). */
  pendingJobs: MediaJob[];
  /** Pending IMDb requests that save a score. */
  ratingJobs: MediaJob[];
  /** Failures still shown: no newer job for the same title and action exists. Oldest first, last 3. */
  failedJobs: MediaJob[];
  youtubeSyncing: boolean;
  /** An IMDb refresh is queued or running. */
  imdbSyncing: boolean;
  /** Jobs are pending but the IMDb worker has not reported for two minutes. */
  imdbWaiting: boolean;
  /** Titles waiting for a place in the ranking: unsorted watched titles plus sorted-not-placed. */
  rankLeft: number;
  /** Placed IMDb titles whose IMDb score differs from the ranking's, not already being saved. */
  unsynced: { id: string; rating: number }[];
  /** A title from the library, the picks or the dismissed list. */
  titleOf: (id: string) => MediaTitle | undefined;
  /** The download request for a title, if it has one. */
  requestOf: (id: string) => Acquisition | undefined;
  /** Download requests the manager reported a problem with (status "attention"). */
  stuckDownloads: Acquisition[];
}
