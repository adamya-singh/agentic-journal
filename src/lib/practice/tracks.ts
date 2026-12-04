// Every track of the daily practice, by id.
import { LEETCODE } from '../leetcode/track.ts';
import { TENSORTONIC } from '../tensortonic/track.ts';
import type { Track } from './track.ts';
import type { TrackId } from './types.ts';

export const TRACKS: Readonly<Record<TrackId, Track>> = { leetcode: LEETCODE, tensortonic: TENSORTONIC };

export const trackOf = (id: string): Track | undefined => (Object.hasOwn(TRACKS, id) ? TRACKS[id as TrackId] : undefined);
