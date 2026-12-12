// His media stack, the services on this machine the Journal's downloads and playback talk to (src/lib/media/
// stack-clients.ts), as `media:stack` sets them up on localhost: Sonarr (8989) and Radarr (7878), the managers (API v3:
// downloadclient, indexer, tag, series|movie and its lookup, episode, episode/monitor, episodefile, queue, command),
// Prowlarr (9696, /api/v1/indexer), qBittorrent (8080, Web API v2: app/preferences, torrents/info, torrents/stop,
// torrents/start) and Jellyfin (8096: Users/<id>, Users/<id>/Items, Sessions). Field names and shapes as those
// services' own API documentation gives them and as the Journal reads them; set up the way `media:stack provision`
// leaves it (a Journal tag, a Journal 1080p profile, the qBittorrent client adding paused, a torrent source). Every
// title, file, device and key here is the world's, made up.
//
// The world says what the managers can find (`titles`), what is on disk (a title's `files`: Jellyfin lists them),
// what is downloading (`downloads`: each the managers' queue entry and qBittorrent's torrent, running or stopped),
// and what plays (`playing`: Jellyfin's sessions). What the Journal does to it shows in the same state: the titles it
// added (`added`), the searches it asked for (`commands`), the torrents it stopped or started (`running`).
import { createHash } from 'crypto';
import type { Site, SiteAnswer, SiteRequest } from '../site';

export const PORTS = { sonarr: 8989, radarr: 7878, prowlarr: 9696, qbittorrent: 8080, jellyfin: 8096 } as const;

export interface StackTitle {
  /** An IMDb id: the managers' lookup finds the title by it. */
  imdbId: string;
  title: string;
  kind: 'film' | 'series';
  year: number;
  /** A show's seasons and how many episodes each has (all aired). */
  seasons?: { season: number; episodes: number }[];
  /** In the manager: its id there and how it is set (the Journal adds and updates it). */
  added?: { id: number; monitored: boolean; tags: number[]; seasons?: { seasonNumber: number; monitored: boolean }[] };
  /** What of it is on disk and in Jellyfin: 'film', or a show's episodes ('S1E1'). */
  files?: string[];
}

export interface StackDownload {
  imdbId: string;
  /** A show's season the download is for. */
  season?: number;
  /** The torrent's hash: 40 hex characters. */
  hash: string;
  /** Bytes in all, and bytes still to fetch. */
  size: number;
  left: number;
  /** qBittorrent is fetching it (false: stopped). */
  running: boolean;
  /** The manager's warning about it ("Download failed", a stalled import...): it is stuck. */
  problem?: string;
}

export interface Playing { device: string; title: string; paused?: boolean; at: string }

export interface MediaStackState {
  titles: StackTitle[];
  downloads: StackDownload[];
  playing: Playing[];
  /** The searches the Journal asked a manager for, in order. */
  commands: { manager: 'sonarr' | 'radarr'; name: string; imdbId?: string; season?: number; episodes?: number }[];
  /** The keys the services accept: `media:stack` writes them into the Journal's setup file. */
  keys: { sonarr: string; radarr: string; prowlarr: string; jellyfin: string; jellyfinAdmin: string; qbitPassword: string; jellyfinUser: string };
}

export const stackKeys = (): MediaStackState['keys'] => ({
  sonarr: 'results-sonarr-key', radarr: 'results-radarr-key', prowlarr: 'results-prowlarr-key', jellyfin: 'results-jellyfin-key',
  jellyfinAdmin: 'results-jellyfin-admin', qbitPassword: 'results-qbit-password', jellyfinUser: 'resultsplaybackuser0000000000000',
});

const pad = (n: number) => String(n).padStart(2, '0');
/** Where a title's file is on the drive, as the managers and Jellyfin name it (the drive is /data inside them). */
export function filePath(t: StackTitle, key: string): string {
  const folder = `${t.title} (${t.year})`;
  if (key === 'film') return `/data/library/movies/${folder}/${folder}.mkv`;
  const [, s, e] = /^S(\d+)E(\d+)$/.exec(key)!;
  return `/data/library/shows/${folder}/Season ${pad(Number(s))}/${t.title} - S${pad(Number(s))}E${pad(Number(e))}.mkv`;
}
const jellyId = (text: string) => createHash('md5').update(text).digest('hex');
const episodeId = (t: StackTitle, s: number, e: number) => Number(t.imdbId.slice(2)) * 1000 + s * 100 + e;

function json(value: unknown, status = 200): SiteAnswer {
  return { status, json: value };
}

function arr(r: SiteRequest, s: MediaStackState, manager: 'sonarr' | 'radarr'): SiteAnswer {
  const kind = manager === 'sonarr' ? 'series' : 'film';
  if (r.headers['x-api-key'] !== s.keys[manager]) return json({ message: 'Unauthorized' }, 401);
  const route = r.path.replace(/^\/api\/v3\/?/, '');
  const mine = s.titles.filter((t) => t.kind === kind);
  const resource = manager === 'sonarr' ? 'series' : 'movie';
  const shape = (t: StackTitle) => ({
    id: t.added?.id ?? 0, title: t.title, year: t.year, imdbId: t.imdbId, tags: t.added?.tags ?? [], monitored: t.added?.monitored ?? false,
    path: filePath(t, kind === 'film' ? 'film' : 'S1E1').split('/').slice(0, 5).join('/'),
    ...(kind === 'series'
      ? { tvdbId: Number(t.imdbId.slice(2)), seasons: t.added?.seasons ?? (t.seasons ?? []).map((x) => ({ seasonNumber: x.season, monitored: false })) }
      : { tmdbId: Number(t.imdbId.slice(2)), hasFile: !!t.files?.includes('film'), ...(t.files?.includes('film') ? { movieFile: { path: filePath(t, 'film') } } : {}) }),
  });
  const byId = (id: number) => mine.find((t) => t.added?.id === id);
  if (route === 'downloadclient' && r.method === 'GET') {
    return json([{ enable: true, implementation: 'QBittorrent', name: 'Journal qBittorrent', fields: [
      { name: manager === 'sonarr' ? 'tvCategory' : 'movieCategory', value: `journal-${manager}` }, { name: 'initialState', value: 2 },
    ] }]);
  }
  if (route === 'indexer' && r.method === 'GET') return json([{ id: 1, name: 'Journal source', enableAutomaticSearch: true, protocol: 'torrent' }]);
  if (route === 'tag') return r.method === 'GET' ? json([{ id: 1, label: 'journal' }]) : json({ id: 1, label: 'journal' }, 201);
  if (route === `${resource}/lookup` && r.method === 'GET') {
    const term = r.query.get('term') ?? '';
    return json(mine.filter((t) => term === `imdb:${t.imdbId}`).map((t) => ({ ...shape(t), id: undefined })));
  }
  if (route === resource && r.method === 'GET') return json(mine.filter((t) => t.added).map(shape));
  if (route === resource && r.method === 'POST') {
    const t = mine.find((x) => x.imdbId === r.form.imdbId);
    if (!t) return json([{ errorMessage: 'Not found in the catalog' }], 400);
    if (t.added) return json([{ errorMessage: 'This title has already been added' }], 400);
    const next = Math.max(0, ...s.titles.map((x) => x.added?.id ?? 0)) + 1;
    t.added = { id: next, monitored: r.form.monitored === 'true', tags: JSON.parse(r.form.tags ?? '[]'), ...(r.form.seasons ? { seasons: JSON.parse(r.form.seasons) } : {}) };
    return json(shape(t), 201);
  }
  const one = new RegExp(`^${resource}/(\\d+)$`).exec(route);
  if (one && r.method === 'PUT') {
    const t = byId(Number(one[1]));
    if (!t?.added) return json({ message: 'NotFound' }, 404);
    t.added.monitored = r.form.monitored === 'true';
    if (r.form.seasons) t.added.seasons = JSON.parse(r.form.seasons);
    return json(shape(t), 202);
  }
  if (manager === 'sonarr' && route === 'episode' && r.method === 'GET') {
    const t = byId(Number(r.query.get('seriesId')));
    if (!t) return json([]);
    const monitored = new Set((t.added?.seasons ?? []).filter((x) => x.monitored).map((x) => x.seasonNumber));
    return json((t.seasons ?? []).flatMap((x) => Array.from({ length: x.episodes }, (_, i) => {
      const key = `S${x.season}E${i + 1}`;
      const has = !!t.files?.includes(key);
      return {
        id: episodeId(t, x.season, i + 1), seriesId: t.added!.id, seasonNumber: x.season, episodeNumber: i + 1, title: `Chapter ${i + 1}`,
        airDateUtc: `${t.year + x.season - 1}-03-${pad(i + 1)}T01:00:00Z`, runtime: 24, monitored: monitored.has(x.season), hasFile: has,
        episodeFileId: has ? episodeId(t, x.season, i + 1) : 0,
      };
    })));
  }
  if (manager === 'sonarr' && route === 'episode/monitor' && r.method === 'PUT') return json([], 202);
  if (manager === 'sonarr' && route === 'episodefile' && r.method === 'GET') {
    const t = byId(Number(r.query.get('seriesId')));
    return json((t?.files ?? []).filter((k) => k !== 'film').map((key) => {
      const [, season, ep] = /^S(\d+)E(\d+)$/.exec(key)!;
      return { id: episodeId(t!, Number(season), Number(ep)), seriesId: t!.added!.id, seasonNumber: Number(season), path: filePath(t!, key) };
    }));
  }
  if (route === 'queue' && r.method === 'GET') {
    const records = s.downloads.flatMap((dl) => {
      const t = mine.find((x) => x.imdbId === dl.imdbId && x.added);
      if (!t) return [];
      return [{
        ...(kind === 'film' ? { movieId: t.added!.id } : { seriesId: t.added!.id, seasonNumber: dl.season }),
        downloadId: dl.hash.toUpperCase(), title: `${t.title} ${t.year}`, size: dl.size, sizeleft: dl.left,
        status: dl.running ? 'downloading' : 'paused', trackedDownloadState: 'downloading',
        trackedDownloadStatus: dl.problem ? 'warning' : 'ok',
        statusMessages: dl.problem ? [{ title: `${t.title} ${t.year}`, messages: [dl.problem] }] : [],
        protocol: 'torrent', downloadClient: 'Journal qBittorrent',
      }];
    });
    return json({ page: 1, pageSize: 1000, totalRecords: records.length, records });
  }
  if (route === 'command' && r.method === 'POST') {
    const name = r.form.name ?? '';
    const ids: number[] = r.form.movieIds ? JSON.parse(r.form.movieIds) : [];
    const t = kind === 'film' ? byId(ids[0]) : byId(Number(r.form.seriesId));
    s.commands.push({
      manager, name, imdbId: t?.imdbId, ...(r.form.seasonNumber ? { season: Number(r.form.seasonNumber) } : {}),
      ...(r.form.episodeIds ? { episodes: JSON.parse(r.form.episodeIds).length } : {}),
    });
    return json({ id: s.commands.length, name, status: 'queued' }, 201);
  }
  return json({ message: 'NotFound' }, 404);
}

function qbit(r: SiteRequest, s: MediaStackState): SiteAnswer {
  const route = r.path.replace(/^\/api\/v2\//, '');
  const category = (dl: StackDownload) => (s.titles.find((t) => t.imdbId === dl.imdbId)?.kind === 'film' ? 'journal-radarr' : 'journal-sonarr');
  if (route === 'auth/login') {
    const ok = r.form.username === 'journal' && r.form.password === s.keys.qbitPassword;
    return ok ? { status: 200, html: 'Ok.', headers: { 'set-cookie': 'SID=results-session; HttpOnly; path=/' } } : { status: 200, html: 'Fails.' };
  }
  if (!String(r.headers.cookie ?? '').includes('SID=results-session')) return { status: 403, html: 'Forbidden' };
  if (route === 'app/preferences') return json({ current_network_interface: '', upnp: false });
  if (route === 'torrents/info') {
    return json(s.downloads.map((dl, i) => ({
      hash: dl.hash.toLowerCase(), name: dl.imdbId, category: category(dl), size: dl.size, total_size: dl.size, amount_left: dl.left,
      progress: dl.size ? 1 - dl.left / dl.size : 0, state: dl.running ? 'downloading' : 'stoppedDL', added_on: 1_765_000_000 + i,
      save_path: '/data/torrents/incomplete',
    })));
  }
  if (route === 'torrents/stop' || route === 'torrents/start') {
    const hashes = new Set((r.form.hashes ?? '').toLowerCase().split('|'));
    for (const dl of s.downloads) if (hashes.has(dl.hash.toLowerCase())) dl.running = route === 'torrents/start';
    return { status: 200, html: '' };
  }
  return { status: 404, html: 'Not Found' };
}

function jellyfin(r: SiteRequest, s: MediaStackState): SiteAnswer {
  const auth = String(r.headers.authorization ?? '');
  const token = /Token="([^"]*)"/.exec(auth)?.[1];
  if (token !== s.keys.jellyfin && token !== s.keys.jellyfinAdmin) return { status: 401, html: 'Unauthorized' };
  const user = s.keys.jellyfinUser;
  if (r.path === `/Users/${user}`) return json({ Id: user, Name: 'journal', Policy: { IsAdministrator: false, EnableMediaPlayback: true } });
  if (r.path === `/Users/${user}/Items`) {
    const items = s.titles.flatMap((t) => {
      const files = t.files ?? [];
      if (!files.length) return [];
      if (t.kind === 'film') return [{ Id: jellyId(`${t.imdbId}film`), Name: t.title, Type: 'Movie', Path: filePath(t, 'film'), ProviderIds: { Imdb: t.imdbId } }];
      const series = jellyId(t.imdbId);
      return [
        { Id: series, Name: t.title, Type: 'Series', ProviderIds: { Imdb: t.imdbId } },
        ...files.map((key) => {
          const [, season, ep] = /^S(\d+)E(\d+)$/.exec(key)!;
          return { Id: jellyId(`${t.imdbId}${key}`), Name: `Chapter ${ep}`, Type: 'Episode', Path: filePath(t, key), SeriesId: series, ParentIndexNumber: Number(season), IndexNumber: Number(ep), ProviderIds: {} };
        }),
      ];
    });
    return json({ Items: items, TotalRecordCount: items.length, StartIndex: 0 });
  }
  if (r.path === '/Sessions') {
    if (token !== s.keys.jellyfinAdmin) return { status: 403, html: 'Forbidden' };
    return json(s.playing.map((p, i) => ({
      Id: jellyId(`session${i}`), DeviceName: p.device, Client: 'Switchfin', LastPlaybackCheckIn: p.at, LastActivityDate: p.at,
      NowPlayingItem: { Name: p.title, Type: 'Episode' }, PlayState: { IsPaused: !!p.paused, PositionTicks: 6_000_000_000 },
    })));
  }
  return { status: 404, html: 'Not Found' };
}

export default {
  hosts: ['localhost'],
  empty: () => ({ titles: [], downloads: [], playing: [], commands: [], keys: stackKeys() }),
  answer(r, s) {
    const port = Number(r.url.port);
    if (port === PORTS.sonarr) return arr(r, s, 'sonarr');
    if (port === PORTS.radarr) return arr(r, s, 'radarr');
    if (port === PORTS.qbittorrent) return qbit(r, s);
    if (port === PORTS.jellyfin) return jellyfin(r, s);
    if (port === PORTS.prowlarr) {
      if (r.headers['x-api-key'] !== s.keys.prowlarr) return json({ message: 'Unauthorized' }, 401);
      if (r.path === '/api/v1/indexer') return json([{ id: 1, name: 'Journal source', enable: true, protocol: 'torrent', tags: [] }]);
      if (r.path === '/api/v1/indexerproxy') return json([]);
      return json({ message: 'NotFound' }, 404);
    }
    return null;
  },
} satisfies Site<MediaStackState>;
