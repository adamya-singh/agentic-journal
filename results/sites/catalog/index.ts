// The two public catalogs the Journal checks every show and film against (src/lib/media/catalog.ts), with no key:
// IMDb's suggestion endpoint (v3.sg.media-imdb.com/suggestion/<first letter or x>/<query or tt id>.json: `{ d: [...],
// q, v: 1 }`, each hit with `i` (poster), `id`, `l` (title), `q` (label), `qid` (kind), `rank`, `s` (top cast), `tl`,
// `y`, `yr`; people come back too, as `nm` ids) and TVmaze (`/lookup/shows?imdb=` answers 301 to `/shows/<id>`;
// `/shows/<id>?embed=episodes` the show with `_embedded.episodes`; `/search/shows?q=` scored hits). Shapes as the real
// endpoints answered on Dec 11 2026 (read with the Journal's own plain requests); every title, person and episode here
// is the world's (CatalogState), made up.
import type { Site } from '../site';

export interface CatalogSeason {
  season: number;
  episodes: number;
  /** Minutes per episode. */
  runtime?: number;
  /** The first episode's air date, YYYY-MM-DD; the rest follow a week apart. A later date: not aired yet. */
  from: string;
  /** Episode names, in order (unnamed: "Chapter <n>"). */
  names?: string[];
}

export interface CatalogEntry {
  /** An IMDb id, tt and digits. */
  id: string;
  title: string;
  kind: 'series' | 'film';
  year: number;
  endYear?: number;
  cast: string;
  /** A series' TVmaze side: its show id, network, genres, summary and seasons. */
  tvmaze?: { id: number; network: string; genres: string[]; summary: string; seasons: CatalogSeason[] };
}

export interface CatalogState { titles: CatalogEntry[] }

const plus = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const poster = (id: string) => `https://m.media-amazon.com/images/M/MV5B${id}XkEyXkFqcGc@._V1_.jpg`;

function suggestion(t: CatalogEntry, rank: number) {
  const series = t.kind === 'series';
  const yr = series ? `${t.year}-${t.endYear ?? ''}` : undefined;
  return {
    i: { height: 3000, imageUrl: poster(t.id), width: 2000 }, id: t.id, l: t.title,
    q: series ? 'TV series' : 'feature', qid: series ? 'tvSeries' : 'movie', rank, s: t.cast,
    tl: `${series ? yr : t.year} ${series ? 'TV Series' : ''}`.trim(), y: t.year, ...(yr ? { yr } : {}),
  };
}

function episodes(t: CatalogEntry) {
  let n = 0;
  return (t.tvmaze?.seasons ?? []).flatMap((s) => Array.from({ length: s.episodes }, (_, i) => {
    n += 1;
    const id = t.tvmaze!.id * 1000 + n;
    const airdate = plus(s.from, i * 7);
    return {
      id, url: `https://www.tvmaze.com/episodes/${id}/${slug(t.title)}-${s.season}x${String(i + 1).padStart(2, '0')}-chapter-${i + 1}`,
      name: s.names?.[i] ?? `Chapter ${i + 1}`, season: s.season, number: i + 1, type: 'regular', airdate, airtime: '21:00',
      airstamp: `${airdate}T01:00:00+00:00`, runtime: s.runtime ?? 30, rating: { average: null }, image: null,
      summary: `<p>Season ${s.season}, chapter ${i + 1} of ${t.title}.</p>`,
      _links: { self: { href: `https://api.tvmaze.com/episodes/${id}` }, show: { href: `https://api.tvmaze.com/shows/${t.tvmaze!.id}`, name: t.title } },
    };
  }));
}

function show(t: CatalogEntry, embed: boolean) {
  const m = t.tvmaze!;
  const runtime = m.seasons[0]?.runtime ?? 30;
  return {
    id: m.id, url: `https://www.tvmaze.com/shows/${m.id}/${slug(t.title)}`, name: t.title, type: 'Scripted', language: 'English',
    genres: m.genres, status: t.endYear ? 'Ended' : 'Running', runtime, averageRuntime: runtime,
    premiered: m.seasons[0]?.from ?? null, ended: t.endYear ? `${t.endYear}-06-01` : null, officialSite: null,
    schedule: { time: '21:00', days: ['Thursday'] }, rating: { average: null }, weight: 60,
    network: { id: 1, name: m.network, country: { name: 'United States', code: 'US', timezone: 'America/New_York' }, officialSite: null },
    webChannel: null, dvdCountry: null, externals: { tvrage: null, thetvdb: null, imdb: t.id },
    image: { medium: `https://static.tvmaze.com/uploads/images/medium_portrait/1/${m.id}.jpg`, original: `https://static.tvmaze.com/uploads/images/original_untouched/1/${m.id}.jpg` },
    summary: `<p>${m.summary}</p>`, updated: 1792795009,
    _links: { self: { href: `https://api.tvmaze.com/shows/${m.id}` } },
    ...(embed ? { _embedded: { episodes: episodes(t) } } : {}),
  };
}

const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);

const site: Site<CatalogState> = {
  hosts: ['v3.sg.media-imdb.com', 'api.tvmaze.com'],
  empty: () => ({ titles: [] }),
  answer(request, state) {
    const { host, path, query } = request;
    if (host === 'v3.sg.media-imdb.com') {
      const m = /^\/suggestion\/([a-z0-9])\/([^/]+)\.json$/.exec(path);
      if (!m) return { status: 403, html: '<?xml version="1.0" encoding="UTF-8"?><Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>' };
      const q = decodeURIComponent(m[2]);
      const hits = /^tt\d+$/.test(q)
        ? state.titles.filter((t) => t.id === q)
        : state.titles.filter((t) => words(q.replace(/_/g, ' ')).every((w) => words(t.title).some((tw) => tw.startsWith(w))));
      return { json: { d: hits.slice(0, 8).map((t, i) => suggestion(t, 1000 + i)), q, v: 1 } };
    }
    // TVmaze
    if (path === '/lookup/shows') {
      const found = state.titles.find((t) => t.id === query.get('imdb') && t.tvmaze);
      return found ? { status: 301, redirect: `https://api.tvmaze.com/shows/${found.tvmaze!.id}`, json: null } : { status: 404, json: { name: 'Not Found', message: '', code: 0, status: 404 } };
    }
    const one = /^\/shows\/(\d+)$/.exec(path);
    if (one) {
      const found = state.titles.find((t) => t.tvmaze?.id === Number(one[1]));
      if (!found) return { status: 404, json: { name: 'Not Found', message: '', code: 0, status: 404 } };
      return { json: show(found, query.get('embed') === 'episodes') };
    }
    if (path === '/search/shows') {
      const asked = words(query.get('q') ?? '');
      return {
        json: state.titles.filter((t) => t.tvmaze && asked.some((w) => words(t.title).includes(w)))
          .map((t) => ({ score: 0.9, show: show(t, false) })),
      };
    }
    return { status: 404, json: { name: 'Not Found', message: '', code: 0, status: 404 } };
  },
};

export default site;
