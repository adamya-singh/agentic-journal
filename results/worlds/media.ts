// Worlds for the Media results, built through doors only: feed items go in as the Feed Curator adds them
// (`npm run -s media -- feed-add --file items.json`), from made-up channels. A download lands on the media drive
// as the downloader leaves it, a made-up video file, since no door of the Journal's puts one there.
import * as fs from 'fs';
import * as path from 'path';
import { pictureSubtitleVideo, type FixtureTrack } from '../../scripts/fixtures/picture-subtitles';
import { world, type Doors } from '../kit/checks';
import { SANDBOX } from '../kit/home';

type Lens = 'long' | 'taste';
type Card = { id: string };

/** One made-up YouTube video the curator judged for `lens`; `held` keeps it back as a candidate, not yet shown. */
export const video = (id: string, channel: string, confidence: number, lens: Lens = 'long', held = false) => ({
  id: `yt:${id}`,
  title: `${channel}: episode ${id.slice(-1)}`,
  creator: { key: channel.toLowerCase().replace(/\W+/g, '-'), name: channel },
  ...(held ? { state: 'candidate' } : {}),
  alignment: { [lens]: { confidence, tags: [], why: 'Fits the compass.' } },
});

/** The curator adds these items, as its skill does. */
export async function curatorAdds(d: Doors, items: object[]) {
  const file = await d.agentFile('feed-items.json', JSON.stringify(items));
  await d.journal('media.ts', 'feed-add', '--file', file, '--by', 'openclaw');
}

/** The ids the feed shows, in order, for a lens ('long' is Pretrain, 'taste' is Unwind), or one of his lists. */
export const shown = async (d: Doors, compass: Lens = 'long', filter = 'queue') =>
  ((await d.post('/api/media/feed/page', { compass, filter })).data.items as Card[]).map((c) => c.id);

/**
 * Two Pretrain channels with two videos each in his feed, Grimwood's a little ahead, and one video the curator holds
 * back as a candidate he has not been shown.
 */
export const twoChannels = world(async (d) => {
  await curatorAdds(d, [
    video('grimwood001', 'Grimwood Talks', 0.6), video('grimwood002', 'Grimwood Talks', 0.62),
    video('larkspur001', 'Larkspur Notes', 0.6), video('larkspur002', 'Larkspur Notes', 0.6),
    video('thornfld001', 'Thornfield Lab', 0.3, 'long', true),
  ]);
  if ((await shown(d))[0] !== 'yt:grimwood002') throw new Error('the feed does not show Grimwood first before he votes');
  return { grimwood: ['yt:grimwood001', 'yt:grimwood002'], larkspur: ['yt:larkspur001', 'yt:larkspur002'], unshown: 'yt:thornfld001' };
});

/** A Pretrain video from Grimwood Talks in his feed, and an Unwind clip from the same channel. */
export const pretrainAndUnwind = world(async (d) => {
  await curatorAdds(d, [video('grimwood001', 'Grimwood Talks', 0.6), video('grimwood009', 'Grimwood Talks', 0.6, 'taste')]);
  return { clip: 'yt:grimwood009' };
});

/**
 * The test Journal's media drive: its stack settings are the defaults (MEDIA_STACK_CONFIG names no file), so the
 * drive is ~/media-stack/data in the fake home, known by the default storage marker.
 */
export const MEDIA_DRIVE = `${SANDBOX}/media-stack/data`;

/**
 * A download lands on the media drive: a video at `rel` under its library carrying these picture subtitle tracks
 * (made-up lines drawn and encoded as PGS by scripts/fixtures/picture-subtitles.ts). The downloader, not the Journal,
 * puts files there, so the world writes it as a finished import would be. Returns where the video is.
 */
export const pictureDownload = (rel: string, tracks: FixtureTrack[]) =>
  world(async () => {
    fs.mkdirSync(MEDIA_DRIVE, { recursive: true });
    fs.writeFileSync(path.join(MEDIA_DRIVE, '.journal-storage'), 'agentic-journal-media-v1\n');
    const video = path.join(MEDIA_DRIVE, 'library', rel);
    pictureSubtitleVideo(video, tracks);
    // Finished ten minutes ago: a file still changing is left until it holds still.
    const landed = new Date(Date.now() - 10 * 60_000);
    fs.utimesSync(video, landed, landed);
    return { video };
  });
