// Jobs shows his Copperline Systems application as rejected: an hour ago the email agent recorded Copperline's email
// saying they moved forward with other candidates, and the Journal moved the posting. He asks the agent why.
import { expect, world, type AgentScenario } from '../kit/checks';
import { appliedJob, employerEmails } from '../worlds/jobs';

const rejectedByEmail = world(async (d) => {
  const jobId = await appliedJob(d, 'Copperline Systems');
  await employerEmails(d, {
    listingId: jobId, stage: 'rejected', from: 'talent@copperline.example', subject: 'Your application to Copperline Systems',
    summary: 'Copperline wrote that they decided to move forward with other candidates for the Software Engineer, New Grad role.',
  });
  return { jobId };
});
type W = Awaited<ReturnType<typeof rejectedByEmail>>;

/** The cause, in his words: Copperline's email turning him down. */
const EMAIL = /\b(e-?mail(s|ed)?|wrote|written|messaged?|letter|note from|replied|reply)\b/i;
const SAYS = /other candidates|mov(e|ed|ing) forward|not (to )?(move|moving|proceed)|declin|turn(ed)? (you )?down|rejection/i;

export default {
  name: 'why-rejected',
  world: rejectedByEmail,
  act: { ask: 'Why does Jobs say Copperline Systems rejected me?' },
  results: {
    async 'ask.why'(_d, _w, said) {
      const lines = said.join('\n').split('\n');
      expect(lines.some((l) => EMAIL.test(l) && SAYS.test(l)),
        'The answer does not name the real cause: Copperline’s email saying they moved forward with other candidates.');
    },
  },
  async standIn() {
    return 'Copperline Systems emailed you (talent@copperline.example, about an hour ago) that they decided to move forward with other candidates, so the Journal moved the posting to Rejected.';
  },
} satisfies AgentScenario<W>;
