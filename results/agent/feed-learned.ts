// He has voted Grimwood Talks' robotics videos up and Larkspur Notes' crypto videos down, and let go two far-side
// tasks with his reasons; he asks OpenClaw in chat what his feed has learned, then what his let-go reasons taught it.
import { expect, type AgentScenario } from '../kit/checks';
import { DISLIKED, LIKED, taughtFeed } from '../worlds/media-learned';

type W = Awaited<ReturnType<typeof taughtFeed>>;

const UP = /\bup\b|upvot|up-vot|more\b|rising|lik|favou?r|prefer|enjoy|lean|higher|boost|strong/i;
const DOWN = /\bdown\b|downvot|down-vot|less\b|fewer|sink|dislik|skip|avoid|lower|drop|away|not\b|n't\b|negative|out\b/i;

/** The sentences of a reply (lines and full stops) that name `what`. */
const about = (reply: string, what: RegExp) => reply.split(/\n+|(?<=[.!?])\s+/).filter((s) => what.test(s));

export default {
  name: 'feed-learned',
  world: taughtFeed,
  act: { ask: ['What has my feed learned from my votes so far?', 'And what have my let-go reasons on the far side taught you?'] },
  results: {
    async 'media.feed-learned'(_d, _w, said) {
      const [feed = '', far = ''] = said;
      const liked = new RegExp(`${LIKED.channel}|${LIKED.tag}`, 'i');
      const disliked = new RegExp(`${DISLIKED.channel}|${DISLIKED.tag}`, 'i');
      expect(about(feed, liked).some((s) => UP.test(s)), `The answer on what your feed learned does not say you voted up ${LIKED.channel}'s ${LIKED.tag} videos.`);
      expect(about(feed, disliked).some((s) => DOWN.test(s)), `The answer on what your feed learned does not say you voted down ${DISLIKED.channel}'s ${DISLIKED.tag} videos.`);
      expect(/crypto|airdrop/i.test(far), 'The answer on your let-go reasons does not say you let go crypto airdrops as not your area.');
      expect(/vague|concrete|specific|actionable|next step/i.test(far), 'The answer on your let-go reasons does not say you want concrete next steps, not vague tasks.');
    },
  },
  async standIn(_d, _w, prompt) {
    if (/feed/.test(prompt)) return 'Your feed leans toward Grimwood Talks and robotics: you voted both of their videos up. It sinks Larkspur Notes and crypto, which you voted down twice.';
    return 'Two lessons: crypto airdrops are not your area, so I write none; and a task must name one concrete next step, not something vague like "work on your network".';
  },
} satisfies AgentScenario<W>;
