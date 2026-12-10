// His ready Rocket Engines 301 card with its map weighted from a cover page: what each topic is worth, where it says
// so, and the basis the weights rest on, saved as the learning-card skill saves a map (`learn save`).
import { world } from '../kit/checks';
import { rocketCard } from './agent-practice';
import { learn } from './practice';

export const COVER = { thrust: 40, isp: 35, 'mass-ratio': 25, total: 100 };

/** The card's topics as the learn CLI shows them: id, name and importance. */
export const topicsOf = async (d: Parameters<typeof learn>[0], id: string) =>
  ((await learn(d, 'show', '--id', id)).data.definition.topics as { id: string; name: string; importance: number; companies: string }[]);

/** Rocket Engines 301, ready, weighted by last year's cover page: thrust 40, specific impulse 35, the rocket equation 25 of 100. */
export const weightedCard = world(async (d) => {
  const { id } = await rocketCard(d);
  const map = {
    name: 'Rocket Engines 301 final', goal: 'Work the final’s hand calculations in time.', deadline: d.today(20),
    basis: `Weights from the cover page of last year's final: thrust ${COVER.thrust}, specific impulse ${COVER.isp} and the rocket equation ${COVER['mass-ratio']} of ${COVER.total} points.`,
    tiers: [{ id: 'core', name: 'Core' }],
    topics: [
      { id: 'thrust', name: 'Thrust', tier: 'core', importance: 10, companies: `Part A: ${COVER.thrust} of ${COVER.total} points (cover page of last year's final).` },
      { id: 'isp', name: 'Specific impulse', tier: 'core', importance: 9, companies: `Part B: ${COVER.isp} of ${COVER.total} points (cover page of last year's final).` },
      { id: 'mass-ratio', name: 'Mass ratio and the rocket equation', tier: 'core', importance: 6, companies: `Part C: ${COVER['mass-ratio']} of ${COVER.total} points (cover page of last year's final).` },
    ],
  };
  await learn(d, 'save', '--id', id, '--file', await d.agentFile(`learn/${id}-weights.json`, JSON.stringify(map)));
  return { id, before: await topicsOf(d, id) };
});
