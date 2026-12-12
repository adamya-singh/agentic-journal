// Worlds for his downloads: his media stack (results/sites/mediastack) set up as `media:stack` leaves it, its setup
// file in his home (~/media-stack/config.json), and the media drive (~/media-drive, its storage marker at the top).
// Titles come from the Unwind world's catalog (made up). He keeps a title on disk as the Media page does
// (POST /api/media/acquisition/request), and the download worker and the storage guard run as their services do.
import type { Doors } from '../kit/checks';
import { PORTS, stackKeys, type MediaStackState, type StackDownload, type StackTitle } from '../sites/mediastack/index';
import type { CatalogEntry } from '../sites/catalog/index';

/** The drive's storage marker: what `media:stack` wrote on it, and what the setup file names. */
const STORAGE_ID = 'results-media-drive';

/** A title of the Unwind catalog as his managers find it (nothing of it added, downloading or on disk yet). */
export const stackTitle = (t: CatalogEntry): StackTitle => ({
  imdbId: t.id, title: t.title, kind: t.kind, year: t.year,
  ...(t.tvmaze ? { seasons: t.tvmaze.seasons.map((s) => ({ season: s.season, episodes: s.episodes })) } : {}),
});

/** A download in his managers' queue and qBittorrent: `left` of `size` MB still to fetch. */
export const download = (t: CatalogEntry, n: number, size: number, left: number, more: Partial<StackDownload> = {}): StackDownload => ({
  imdbId: t.id, hash: `${String(n).repeat(8)}${t.id.slice(2)}`.padEnd(40, 'c').slice(0, 40), size: size * 2 ** 20, left: left * 2 ** 20, running: true, ...more,
});

/** The media drive is there: its folder with the storage marker. Its path. */
export const driveIn = async (d: Doors) => (await d.homeFile('media-drive/.journal-storage', `${STORAGE_ID}\n`)).replace(/\/\.journal-storage$/, '');
/** The media drive is gone: its mount point is an empty folder. */
export const driveOut = (d: Doors) => d.homeFile('media-drive/.journal-storage', null);

/**
 * His media stack, set up and running, with these titles: the services answer, the setup file names them, the drive
 * is in. The site's state, which the services change as the Journal uses them.
 */
export async function stackUp(d: Doors, titles: StackTitle[], downloads: StackDownload[] = []): Promise<MediaStackState> {
  const state: MediaStackState = { titles, downloads, playing: [], commands: [], keys: stackKeys() };
  await d.site('mediastack', state);
  const k = state.keys;
  const url = (port: number) => `http://localhost:${port}`;
  await d.homeFile('media-stack/config.json', JSON.stringify({
    enabled: true, networkMode: 'direct', dataRoot: await driveIn(d), storageId: STORAGE_ID, budgetGiB: 500, minimumFreeGiB: 1,
    sonarr: { url: url(PORTS.sonarr), apiKey: k.sonarr, profileId: 6 }, radarr: { url: url(PORTS.radarr), apiKey: k.radarr, profileId: 6 },
    prowlarr: { url: url(PORTS.prowlarr), apiKey: k.prowlarr },
    jellyfin: { url: url(PORTS.jellyfin), apiKey: k.jellyfin, userId: k.jellyfinUser, adminKey: k.jellyfinAdmin },
    qbittorrent: { url: url(PORTS.qbittorrent), username: 'journal', password: k.qbitPassword },
  }, null, 2));
  return state;
}

type Request = { status: string; managerId?: number; progress?: number; updatedAt: string; note?: string; items: unknown[] };
type Acquisition = { requests: Record<string, Request>; storage: { available: boolean; paused: boolean; note?: string }; guardAt?: string; workerAt?: string };

/** What the Media page's On disk view reads. */
export const onDisk = async (d: Doors) => (await d.get('/api/media/acquisition')).data as Acquisition;

/** He presses Keep on disk on a film (a show: with the seasons he ticks). */
export const keeps = (d: Doors, id: string, seasons?: number[]) => d.post('/api/media/acquisition/request', { id, ...(seasons ? { seasons } : {}) });

/**
 * The download worker runs until it has been through these titles once more (each one's state written again), or, with
 * `until`, until that holds.
 */
export async function workerPass(d: Doors, ids: string[], until?: (a: Acquisition) => boolean) {
  const before = await onDisk(d);
  await d.worker('acquisition-worker.ts', async () => {
    const now = await onDisk(d);
    return until ? until(now) : ids.every((id) => now.requests[id] && now.requests[id].updatedAt !== before.requests[id]?.updatedAt);
  });
}

/** The storage guard runs once more (it says when it last looked). */
export async function guardPass(d: Doors) {
  const before = (await onDisk(d)).guardAt;
  await d.worker('acquisition-guard.ts', async () => {
    const at = (await onDisk(d)).guardAt;
    return !!at && at !== before;
  });
}
