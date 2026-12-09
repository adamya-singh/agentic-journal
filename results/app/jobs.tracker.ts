import { expect, type AppCheck, type Doors } from '../kit/checks';
import { claim, employerEmails, queuedPosting, submits } from '../worlds/jobs';

type Move = { listing: { id: string }; leaseToken: string; targetStatus: string; cardId?: string } | null;

/** The tracker worker takes the next card move (`applications.py tracker-sync`). */
const nextMove = async (d: Doors): Promise<Move> => (await d.post('/api/jobs/applications/tracker-sync', { action: 'claim' })).sync;

export default {
  result: 'jobs.tracker',
  ways: {
    async 'applied, then invited to interview'(d) {
      const { jobId } = await queuedPosting(d);
      await submits(d, (await claim(d))!);
      const added = await nextMove(d);
      expect(added?.listing.id === jobId && added.targetStatus === 'Applied', 'The submitted application is not put in the Applied column.');
      await d.post('/api/jobs/applications/tracker-sync', { action: 'complete', listingId: jobId, leaseToken: added!.leaseToken, cardId: 'card-bluefin' });
      expect(!(await nextMove(d)), 'An application already on the tracker was put on it again.');
      await employerEmails(d, { listingId: jobId, stage: 'interview', subject: 'Schedule your Bluefin interview' });
      const moved = await nextMove(d);
      expect(moved?.cardId === 'card-bluefin' && /interview/i.test(moved.targetStatus),
        `After the interview invitation the tracker would move ${moved ? `${moved.cardId ? `card ${moved.cardId}` : 'a new card'} to ${moved.targetStatus}` : 'nothing'}, not its one card to Interviewing.`);
    },
  },
} satisfies AppCheck;
