// Two small rules every part of the Media page shares, pure so they can be tested:
// - which picture a title gets, wherever it shows (one store may have none where another has one);
// - how an IMDb type string reads ("TVSeries" is "TV series").
import type { ShowCard, UnwindView } from '@/lib/media/unwind-view';
import type { MediaTitle, MediaView } from './types';

/** A title's own picture: its poster, or a YouTube video's thumbnail. */
export function titlePicture(t: Pick<MediaTitle, 'id' | 'poster' | 'source'>): string | undefined {
  if (t.poster) return t.poster;
  if (t.source === 'youtube' && t.id.startsWith('yt:'))
    return `https://i.ytimg.com/vi/${t.id.slice(3)}/mqdefault.jpg`;
  return undefined;
}

/** Every show card the Unwind view carries (its rows and tonight's picks). */
function unwindCards(u: Pick<UnwindView, 'continuing' | 'deck' | 'films' | 'finished' | 'tonight'>) {
  const picks = Object.values(u.tonight || {})
    .map((p) => p.show)
    .filter((s): s is ShowCard => !!s);
  return [...u.continuing, ...u.deck, ...u.films, ...u.finished, ...picks];
}

/**
 * One poster per title id, from whichever store has one: the IMDb library, then the picks, then
 * the dismissed titles, then Unwind's show cards. (Download requests carry no picture.) The
 * resolver returns undefined for an id none of them has a picture for.
 */
export function posterResolver(
  data?: Pick<MediaView, 'library' | 'picks' | 'dismissed'>,
  unwind?: Pick<UnwindView, 'continuing' | 'deck' | 'films' | 'finished' | 'tonight'>,
): (id: string) => string | undefined {
  const map = new Map<string, string>();
  const put = (id: string, src?: string) => {
    if (src && !map.has(id)) map.set(id, src);
  };
  for (const list of [data?.library, data?.picks, data?.dismissed])
    for (const t of list || []) put(t.id, titlePicture(t));
  if (unwind) for (const s of unwindCards(unwind)) put(s.id, s.poster);
  return (id: string) => map.get(id);
}

const TYPE_WORDS: Record<string, string> = {
  movie: 'Film',
  feature: 'Film',
  tvmovie: 'TV film',
  tvseries: 'TV series',
  tvminiseries: 'Mini series',
  tvepisode: 'Episode',
  tvspecial: 'TV special',
  tvshort: 'Short',
  short: 'Short',
  video: 'Video',
  videogame: 'Game',
  podcastseries: 'Podcast',
  podcastepisode: 'Podcast episode',
  musicvideo: 'Music video',
  youtube: 'YouTube',
  youtubeshort: 'YouTube short',
};

/**
 * An IMDb type string in words: "TVSeries", "TV Series" and "tvSeries" all read "TV series",
 * "TVMiniSeries" "Mini series", "Movie" "Film". Anything unknown is returned as it came.
 */
export function typeWords(type?: string): string {
  if (!type) return '';
  const key = type.replace(/[\s_-]+/g, '').toLowerCase();
  return TYPE_WORDS[key] || type;
}
