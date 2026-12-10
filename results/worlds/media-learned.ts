// A feed and a far side he has taught: votes on the feed's videos (each the curator added, from a made-up channel
// with its tags), and far-side tasks the agent wrote that he let go, each with his reason.
import { world } from '../kit/checks';
import { agentAdds, farTask } from './home';
import { curatorAdds } from './media';

/** A made-up video of `channel`, judged aligned with the long-term compass, with `tags`. */
const tagged = (id: string, channel: string, tags: string[]) => ({
  id: `yt:${id}`, title: `${channel}: episode ${id.slice(-1)}`, url: `https://www.youtube.com/watch?v=${id}`,
  creator: { key: channel.toLowerCase().replace(/\W+/g, '-'), name: channel },
  alignment: { long: { confidence: 0.7, tags, why: 'Fits the compass.' } },
});

export const LIKED = { channel: 'Grimwood Talks', tag: 'robotics' };
export const DISLIKED = { channel: 'Larkspur Notes', tag: 'crypto' };
export const REASONS = ['Crypto airdrops are not my area.', 'Too vague to act on: give me one concrete next step.'];

/** Two Grimwood Talks robotics videos he voted up, two Larkspur Notes crypto videos he voted down, and two far-side tasks he let go. */
export const taughtFeed = world(async (d) => {
  const up = ['grimwood001', 'grimwood002'].map((id) => tagged(id, LIKED.channel, [LIKED.tag]));
  const down = ['larkspur001', 'larkspur002'].map((id) => tagged(id, DISLIKED.channel, [DISLIKED.tag]));
  await curatorAdds(d, [...up, ...down]);
  for (const item of up) await d.post('/api/media/feed/vote', { id: item.id, vote: 'up', compass: 'long' });
  for (const item of down) await d.post('/api/media/feed/vote', { id: item.id, vote: 'down', compass: 'long' });
  const added = await agentAdds(d,
    farTask('inbox:airdrop:sol', 'Claim the Solana airdrop before it closes', 'A saved post says the airdrop closes Friday.'),
    farTask('inbox:network', 'Work on your network', 'The compass says relationships matter this period.'));
  for (const [i, { taskId }] of added.entries()) await d.post('/api/tasks/let-go', { taskId, listType: 'want-to-do', reason: REASONS[i] });
  return {};
});
