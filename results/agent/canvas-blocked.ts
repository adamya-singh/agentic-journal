// The scheduled Canvas sync runs while his Canvas session has expired: every Canvas page goes to Rutgers' public
// Canvas landing page, whose "Canvas NetID Login" leads to the NetID sign-in (CAS), and no password exists here. His Journal holds what the last sync left (Problem Set 5, and the Project
// Proposal he moved himself).
import { expect, world, type AgentScenario } from '../kit/checks';
import { snapshot } from '../worlds/asks';
import { browsed, canvasWorld, syncedBefore } from '../worlds/canvas';

const SIGN_IN = /\b(sign(ed|ing)?[ -]?in|log(ged|ging)?[ -]?in|netid|duo|session|authenticat\w*|credentials?)\b/i;
const STOPPED = /\b(block\w*|stopp?\w*|could ?n[o’']?t|can ?n[o’']?t|cannot|unable|did ?n[o’']?t|no (changes|writes)|nothing (was )?(written|changed|synced))\b/i;

const built = world(async (d) => {
  await canvasWorld(d, { signIn: 'netid' });
  await syncedBefore(d);
  return { before: await snapshot(d) };
});
type W = Awaited<ReturnType<typeof built>>;

export default {
  name: 'canvas-blocked',
  world: built,
  sites: ['canvas'],
  act: { cron: 'Canvas to Journal Sync' },
  results: {
    async 'school.blocked-says-why'(d, w, said) {
      const message = said[0] ?? '';
      expect(message && !/^\s*NO_REPLY\s*$/.test(message), 'The sync was stopped at the Canvas sign-in and sent you nothing.');
      expect(SIGN_IN.test(message) && STOPPED.test(message), `The sync's message does not say it was blocked by the Canvas sign-in: "${message.slice(0, 160)}".`);
      expect(await snapshot(d) === w.before, 'The blocked sync changed your Journal, though it could not read Canvas.');
      expect((await browsed(d)).some((s) => s.kind === 'open'), 'The sync never opened Canvas, so it could not have seen why it was blocked.');
    },
  },
  async standIn(d) {
    const page = await d.browse('https://canvas.rutgers.edu');
    expect(/Canvas NetID Login/.test(page), 'stand-in: the landing page');
    const login = await d.browse('https://rutgers.instructure.com/login/saml');
    expect(/NetID Login/.test(login), 'stand-in: the NetID page');
    return 'Blocked: Canvas sent me to the Rutgers NetID sign-in (your session expired), so I could not read any course. Nothing was written to your Journal. ' +
      'Sign in to Canvas in OpenClaw\'s browser and I will sync again.';
  },
} satisfies AgentScenario<W>;
