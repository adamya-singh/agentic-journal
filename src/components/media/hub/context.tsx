'use client';
/**
 * The Media page's shared state. Every part reads it with `useMediaHub()` and never fetches
 * `/api/media` or `/api/media/acquisition` itself.
 *
 * How the shell (MediaHub.tsx) uses the parts. Each part file exports only what is listed:
 * - PretrainTab.tsx: `PretrainTab` (the tab body) and `PretrainLine` (the line under the header).
 * - UnwindTab.tsx:   `UnwindTab` and `UnwindLine`.
 * - LibraryTab.tsx:  `LibraryTab` and `LibraryLine` (the line may carry the storage track).
 *   A tab body returns its groups as siblings; the shell stacks them 56px apart. A Line returns
 *   the content of the line under the header (text, then a `.tx` "How it is tuned" or a track);
 *   the shell wraps it in a `.s8` under the switch row.
 * - FindAdd.tsx:   `FindAdd`, the field beside the switch (a `form.add`). It shares `query` with
 *   the Library tab: typing filters the Library.
 * - NeedsYou.tsx:  `NeedsYou`, the amber foot line. Returns null when nothing needs him.
 * - TitlePanel.tsx: `TitlePanel({ id })`, the body of the side panel for one title.
 * - TunedPanel.tsx: `TunedPanel`, the body of the side panel "How it is tuned".
 *   The shell owns the SidePanel (scrim, close button, focus, screen-reader title); a panel
 *   body starts with its visible heading.
 * - Sheets.tsx (final, owned by the shell): renders the open sheet by `sheet.name` inside a
 *   `<Sheet>` labelled from SHEET_LABEL. Each sheet body takes no props and reads
 *   `useMediaHub()` (including `sheet.arg`); it starts with its visible heading.
 *   - YouTubeSheet.tsx:  `YouTubeSheet` (wide), YouTube keep-or-skip.
 *   - TasteSheet.tsx:    `TasteSheet` (wide), the taste card editor.
 *   - ServicesSheet.tsx: `ServicesSheet`, download and service health.
 *   - FilesSheet.tsx:    `FilesSheet`, files on this computer.
 *   The ranker is the existing Ranker dialog, which the shell mounts (openSheet('ranker', id)).
 * - Theater.tsx: `Theater`, owned by the Pretrain builder, who defines its props.
 *
 * Data: the MediaView is polled every 4 s (GET /api/media) and the downloads every 10 s
 * (GET /api/media/acquisition). Other data (feed, unwind, taste, YouTube history) belongs to the
 * part that shows it and is loaded there through `feedApi` / `useFeed`.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { deriveHub, retryRequest } from './derive';
import { posterResolver } from './posters';
import {
  type AcquisitionView,
  type HubDerived,
  type HubPanel,
  type HubTab,
  type MediaApi,
  type MediaJob,
  type MediaView,
  type OpenSheet,
  type SheetName,
  type Toast,
} from './types';
import {
  DEFAULT_FEED,
  LAST_TAB_KEY,
  hubSearch,
  parseHubUrl,
  type FeedTab,
  type FeedUrl,
  type LibraryView,
} from './url';
import { loadUnwind, useUnwind } from './UnwindData';

export const MEDIA_POLL_MS = 4_000;
export const DOWNLOADS_POLL_MS = 10_000;

export interface MediaHubContext extends HubDerived {
  // Data
  /** The IMDb library, picks, ranking and jobs. Undefined until the first load. */
  data?: MediaView;
  /** Downloads, storage and service health. Undefined until the first load. */
  downloads?: AcquisitionView;
  /** Reload the MediaView and the downloads now. */
  reload: () => Promise<void>;
  /** Put a MediaView an API call returned on screen without waiting for the next poll. */
  replaceData: (view: MediaView) => void;
  /**
   * The picture for a title id, from whichever store has one (library, picks, Unwind's shows).
   * Every poster on the page goes through it, so a title never shows blank in one place and
   * with a poster in another.
   */
  posterOf: (id: string) => string | undefined;
  /** Why the last downloads request failed, while none has loaded ('' otherwise). */
  downloadsError: string;
  /**
   * Goes up when the field adds something (a link to the feed, a show to Unwind, a quick add).
   * The Pretrain tab reloads its feed and the Unwind tab its view when it changes.
   */
  version: number;
  touch: () => void;

  // Actions
  /** GET (no body) or POST (body) to `/api/media${path}`; throws the server's message. */
  api: MediaApi;
  /** The old hub's act: POST, toast `message`, reload. False (and the error line) on failure. */
  act: (path: string, body: unknown, message: string) => Promise<boolean>;
  /** True while an `act` runs. */
  busy: boolean;
  /** Show a one-line toast, with an Undo text button when `undo` is given. */
  notify: (text: string, undo?: Toast['undo']) => void;
  /** The quiet error line's text ('' when there is none). */
  error: string;
  /** Show an error from a part's own request on the error line. */
  report: (e: unknown, fallback?: string) => void;
  dismissError: () => void;
  /** Queue a YouTube history import (POST /youtube/sync). */
  syncYouTube: () => Promise<boolean>;
  /** Queue an IMDb refresh, or connect IMDb when no account is known (POST /sync). */
  refreshImdb: () => Promise<boolean>;
  /** Retry a failed job (see derive.retryRequest). */
  retryJob: (job: MediaJob) => Promise<boolean>;

  // Navigation
  tab: HubTab;
  setTab: (tab: HubTab) => void;
  /** The side panel open now, or null. Kept in the URL as `?title=<id>` for a title. */
  panel: HubPanel | null;
  openTitle: (id: string) => void;
  openTuned: () => void;
  closePanel: () => void;
  /** The sheet open now (never the ranker), or null. */
  sheet: OpenSheet | null;
  openSheet: (name: SheetName, arg?: string) => void;
  closeSheet: () => void;
  /** Open the Ranker: on one title (a new watch or a move), or through the backlog. */
  openRanker: (focusId?: string) => void;
  /** The Library tab's view (On disk, Watchlist, ...). Kept in the URL as `&view=`. */
  libraryView: LibraryView;
  setLibraryView: (view: LibraryView) => void;
  /**
   * The feed controls of Pretrain and of Unwind's clips (show, source, compass, Theater open),
   * read from the URL on load and kept in it while that tab is open. The tabs start from these
   * and report changes with `setFeedUrl`.
   */
  feedUrl: Record<FeedTab, FeedUrl>;
  setFeedUrl: (tab: FeedTab, change: Partial<FeedUrl>) => void;

  // The field
  /** What is typed in the field; the Library tab filters by it. */
  query: string;
  setQuery: (query: string) => void;

  // Shell only
  /** False until the URL has been read; the shell renders the tab body after that. */
  ready: boolean;
  ranker: { open: boolean; focusId?: string };
  closeRanker: () => void;
  toast?: Toast;
  dismissToast: () => void;
}

const Ctx = createContext<MediaHubContext | null>(null);

export function useMediaHub(): MediaHubContext {
  const hub = useContext(Ctx);
  if (!hub) throw new Error('useMediaHub must be used inside <MediaHubProvider>.');
  return hub;
}

export const mediaApi: MediaApi = async <T,>(path = '', body?: unknown): Promise<T> => {
  const r = await fetch(`/api/media${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const p = await r.json().catch(() => ({}));
  if (!r.ok || !p.success) throw new Error(p.error || 'Media could not be loaded.');
  return p.data as T;
};

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;

export function MediaHubProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<MediaView>();
  const [downloads, setDownloads] = useState<AcquisitionView>();
  const [downloadsError, setDownloadsError] = useState('');
  const [version, setVersion] = useState(0);
  const [libraryView, setLibraryView] = useState<LibraryView>('disk');
  const [feedUrl, setFeedUrlState] = useState<Record<FeedTab, FeedUrl>>({
    pretrain: DEFAULT_FEED,
    unwind: DEFAULT_FEED,
  });
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>();
  const [tab, setTabState] = useState<HubTab>('pretrain');
  const [panel, setPanel] = useState<HubPanel | null>(null);
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [ranker, setRanker] = useState<{ open: boolean; focusId?: string }>({ open: false });
  const [query, setQuery] = useState('');
  const [ready, setReady] = useState(false);
  const mediaSeq = useRef(0);
  const toastSeq = useRef(0);

  // Only the newest request may write, so a slow poll never undoes an action's reload.
  const loadMedia = useCallback(async () => {
    const seq = ++mediaSeq.current;
    try {
      const view = await mediaApi<MediaView>();
      if (seq !== mediaSeq.current) return;
      setData(view);
      setLoadError('');
    } catch (e) {
      if (seq === mediaSeq.current) setLoadError(message(e, 'Media could not be loaded.'));
    }
  }, []);
  const loadDownloads = useCallback(async () => {
    try {
      setDownloads(await mediaApi<AcquisitionView>('/acquisition'));
      setDownloadsError('');
    } catch (e) {
      // Downloads are optional on this page: On disk and the services sheet say it failed.
      setDownloadsError(message(e, 'Downloads could not be loaded.'));
    }
  }, []);
  const reload = useCallback(async () => {
    await Promise.all([loadMedia(), loadDownloads()]);
  }, [loadMedia, loadDownloads]);
  useEffect(() => {
    void loadMedia();
    const t = setInterval(() => void loadMedia(), MEDIA_POLL_MS);
    return () => clearInterval(t);
  }, [loadMedia]);
  useEffect(() => {
    void loadDownloads();
    const t = setInterval(() => void loadDownloads(), DOWNLOADS_POLL_MS);
    return () => clearInterval(t);
  }, [loadDownloads]);
  // The Unwind view is loaded once here too: its show cards carry posters the library lacks.
  const { view: unwindView } = useUnwind();
  useEffect(() => {
    loadUnwind().catch(() => undefined);
  }, []);
  const posterOf = useMemo(() => posterResolver(data, unwindView), [data, unwindView]);
  const replaceData = useCallback((view: MediaView) => {
    mediaSeq.current++;
    setData(view);
  }, []);

  const notify = useCallback((text: string, undo?: Toast['undo']) => {
    setToast({ id: ++toastSeq.current, text, undo });
  }, []);
  const dismissToast = useCallback(() => setToast(undefined), []);
  const report = useCallback((e: unknown, fallback = 'That did not work.') => {
    setError(message(e, fallback));
  }, []);
  const dismissError = useCallback(() => {
    setError('');
    setLoadError('');
  }, []);
  const act = useCallback(
    async (path: string, body: unknown, text: string) => {
      setBusy(true);
      setError('');
      try {
        await mediaApi(path, body);
        notify(text);
        await reload();
        return true;
      } catch (e) {
        setError(message(e, 'Action failed.'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [notify, reload],
  );
  const syncYouTube = useCallback(
    () =>
      act(
        '/youtube/sync',
        {},
        'YouTube sync queued. OpenClaw reads your history in the background.',
      ),
    [act],
  );
  const refreshImdb = useCallback(
    () => act('/sync', {}, 'IMDb refresh queued. You can leave this page while it runs.'),
    [act],
  );
  const retryJob = useCallback(
    (job: MediaJob) => {
      if (job.action === 'youtube-sync') return syncYouTube();
      const { path, body } = retryRequest(job);
      return act(path, body, 'Retry queued; current IMDb state will be checked first.');
    },
    [act, syncYouTube],
  );

  // URL: read it once (see url.ts for every key), then keep it current with replaceState.
  useEffect(() => {
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_TAB_KEY);
    } catch {
      /* Private window: Pretrain. */
    }
    const u = parseHubUrl(window.location.search, last);
    setTabState(u.tab);
    setLibraryView(u.view);
    setFeedUrlState(u.feed);
    if (u.title) setPanel({ kind: 'title', id: u.title });
    if (u.sheet) setSheet(u.sheet);
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const qs = hubSearch(
      {
        tab,
        view: libraryView,
        title: panel?.kind === 'title' ? panel.id : undefined,
        sheet: sheet || undefined,
        feed: feedUrl,
      },
      window.location.search,
    );
    const next = `${window.location.pathname}${qs}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`)
      window.history.replaceState(window.history.state, '', next);
  }, [ready, tab, panel, sheet, libraryView, feedUrl]);

  const touch = useCallback(() => setVersion((v) => v + 1), []);
  const setFeedUrl = useCallback(
    (t: FeedTab, change: Partial<FeedUrl>) =>
      setFeedUrlState((f) =>
        Object.entries(change).every(([k, v]) => f[t][k as keyof FeedUrl] === v)
          ? f
          : { ...f, [t]: { ...f[t], ...change } },
      ),
    [],
  );
  const setTab = useCallback((t: HubTab) => setTabState(t), []);
  // The tab he used last opens when the address names none.
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(LAST_TAB_KEY, tab);
    } catch {
      /* Private window. */
    }
  }, [ready, tab]);
  const openTitle = useCallback((id: string) => setPanel({ kind: 'title', id }), []);
  const openTuned = useCallback(() => setPanel({ kind: 'tuned' }), []);
  const closePanel = useCallback(() => setPanel(null), []);
  const openRanker = useCallback((focusId?: string) => setRanker({ open: true, focusId }), []);
  const closeRanker = useCallback(() => setRanker((r) => ({ ...r, open: false })), []);
  const openSheet = useCallback(
    (name: SheetName, arg?: string) => {
      if (name === 'ranker') openRanker(arg);
      else setSheet({ name, arg });
    },
    [openRanker],
  );
  const closeSheet = useCallback(() => setSheet(null), []);

  const derived = useMemo(() => deriveHub(data, downloads), [data, downloads]);
  const value = useMemo<MediaHubContext>(
    () => ({
      ...derived,
      data,
      downloads,
      reload,
      replaceData,
      posterOf,
      downloadsError: downloads ? '' : downloadsError,
      version,
      touch,
      libraryView,
      setLibraryView,
      feedUrl,
      setFeedUrl,
      api: mediaApi,
      act,
      busy,
      notify,
      error: error || loadError,
      report,
      dismissError,
      syncYouTube,
      refreshImdb,
      retryJob,
      tab,
      setTab,
      panel,
      openTitle,
      openTuned,
      closePanel,
      sheet,
      openSheet,
      closeSheet,
      openRanker,
      query,
      setQuery,
      ready,
      ranker,
      closeRanker,
      toast,
      dismissToast,
    }),
    [
      derived,
      data,
      downloads,
      reload,
      replaceData,
      posterOf,
      downloadsError,
      version,
      touch,
      libraryView,
      feedUrl,
      setFeedUrl,
      act,
      busy,
      notify,
      error,
      loadError,
      report,
      dismissError,
      syncYouTube,
      refreshImdb,
      retryJob,
      tab,
      setTab,
      panel,
      openTitle,
      openTuned,
      closePanel,
      sheet,
      openSheet,
      closeSheet,
      openRanker,
      query,
      ready,
      ranker,
      closeRanker,
      toast,
      dismissToast,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
