// Worlds for Unwind's shows and films: made-up titles in the public catalogs (results/sites/catalog: IMDb's
// suggestions, TVmaze's episode lists) and made-up studio channels and uploads on YouTube (results/sites/youtube).
// He adds a title the way the Media page adds one (POST /api/media/unwind/add), and the next episodes are looked for
// the way OpenClaw's Unwind pass looks for them (`npm run media -- unwind-sources --show <id> --find`).
import type { Doors } from '../kit/checks';
import type { CatalogEntry, CatalogState } from '../sites/catalog/index';
import type { YouTubeState, YtChannel, YtVideo } from '../sites/youtube/index';

export const COPPERLINE: CatalogEntry = {
  id: 'tt9100001', title: 'Copperline', kind: 'series', year: 2021, endYear: 2023, cast: 'Ilsa Brandt, Tomas Okafor',
  tvmaze: { id: 91001, network: 'Northgate One', genres: ['Comedy'], summary: 'Four friends run a failing bicycle courier start-up.', seasons: [{ season: 1, episodes: 6, runtime: 24, from: '2021-03-04' }, { season: 2, episodes: 6, runtime: 26, from: '2022-03-03' }] },
};
export const LANTERN: CatalogEntry = {
  id: 'tt9100002', title: 'The Lantern Office', kind: 'series', year: 2019, endYear: 2020, cast: 'Priya Venkat, Joel Marsh',
  tvmaze: { id: 91002, network: 'Northgate One', genres: ['Comedy', 'Drama'], summary: 'A night-shift newsroom of three.', seasons: [{ season: 1, episodes: 8, runtime: 30, from: '2019-09-12' }] },
};
export const HARBOR: CatalogEntry = { id: 'tt9100003', title: 'Harbor of Small Hours', kind: 'film', year: 2018, cast: 'Mina Sorel, Ade Kowal' };
export const GLASSWORKS: CatalogEntry = { id: 'tt9100004', title: 'The Glassworks Reunion', kind: 'film', year: 2020, cast: 'Rafe Lindqvist' };
export const TIDEMARK: CatalogEntry = { id: 'tt9100005', title: 'Tidemark Summer', kind: 'film', year: 2016, cast: 'Noor Haddad' };
export const ORCHARD: CatalogEntry = { id: 'tt9100006', title: 'Orchard Street Nine', kind: 'film', year: 2022, cast: 'Cal Brennan' };

export const CATALOG: CatalogState = { titles: [COPPERLINE, LANTERN, HARBOR, GLASSWORKS, TIDEMARK, ORCHARD] };

/** The studio's own channel (verified), and a channel that re-uploads other people's episodes. */
export const STUDIO: YtChannel = { id: 'UCnorthgateOneStudio000a', name: 'Northgate One', handle: '@NorthgateOne', verified: true };
export const REUPLOADS: YtChannel = { id: 'UCfreeEpisodesDump00000b', name: 'Free Episodes HD', handle: '@freeepisodeshd' };

const vid = (n: number) => `cpl${String(n).padStart(8, '0')}`;
/** Copperline season 1 episode `e` as the studio uploaded it: the whole episode. */
export const studioEpisode = (e: number): YtVideo => ({
  id: vid(e), title: `Copperline S01E${String(e).padStart(2, '0')} | Full Episode | Northgate One`, channel: STUDIO.id,
  durationSec: 24 * 60 + 12, published: `2024-0${Math.min(e, 9)}-01T17:00:00Z`, views: 182_000,
});
/** The same episode re-uploaded by someone else. */
export const reupload = (e: number): YtVideo => ({
  id: `fre${String(e).padStart(8, '0')}`, title: `Copperline S01E${String(e).padStart(2, '0')} full episode free HD`, channel: REUPLOADS.id,
  durationSec: 24 * 60 + 5, published: '2025-02-01T12:00:00Z', views: 9_400,
});
/** A studio trailer that names an episode but is not it. */
export const trailer = (e: number): YtVideo => ({
  id: `trl${String(e).padStart(8, '0')}`, title: `Copperline S01E${String(e).padStart(2, '0')} trailer`, channel: STUDIO.id,
  durationSec: 95, published: '2021-03-01T17:00:00Z', views: 40_000,
});

/** YouTube with these uploads. */
export const youtube = (videos: YtVideo[]): YouTubeState => ({ channels: [STUDIO, REUPLOADS], videos });

/** The world's catalogs and YouTube, for the Journal's own requests. */
export async function sites(d: Doors, videos: YtVideo[]): Promise<YouTubeState> {
  const yt = youtube(videos);
  await d.site('catalog', CATALOG);
  await d.site('youtube', yt);
  return yt;
}

/** He adds a show or film to Unwind from the Media page. */
export const adds = (d: Doors, id: string) => d.post('/api/media/unwind/add', { id });

/** He finishes an episode in the Journal's player (it reaches its end). */
export const finishes = (d: Doors, id: string, key: string) =>
  d.post('/api/media/unwind/position', { id, key, position: 24 * 60, duration: 24 * 60, ended: true });

/** OpenClaw's Unwind pass looks for official uploads of a show's next episodes, as its skill says. */
export const looksForSources = (d: Doors, id: string, episodes = 3) =>
  d.journal('media.ts', 'unwind-sources', '--show', id, '--find', '--episodes', String(episodes));

/** He approves a channel on the taste page. */
export const approves = (d: Doors, channelId: string) => d.post('/api/media/unwind/channel', { channelId, approved: true });

type Source = { kind: string; videoId?: string; channel?: string };
/** What the watch page offers to play for a title's episode (its next one when no key). */
export async function playable(d: Doors, id: string, key?: string): Promise<{ key: string; sources: Source[] }> {
  const v = (await d.get(`/api/media/unwind/watch?id=${id}${key ? `&ep=${key}` : ''}`)).data as { key: string; sources: Source[] };
  return { key: v.key, sources: v.sources };
}
