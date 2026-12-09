import { expect, type AppCheck } from '../kit/checks';
import { posting, searchAdds } from '../worlds/jobs';

export default {
  result: 'jobs.posting-fields',
  ways: {
    async 'the postings search adds three North Star postings'(d) {
      const noWhy = await searchAdds(d, posting('Bluefin Analytics', 'Machine Learning Engineer, New Grad'), '--notes', 'Found on Jobright.')
        .then(() => true, () => false);
      // A shell ate "$1" in "$124,000 - $195,500/yr".
      const lostSign = await searchAdds(d, posting('Copperline Systems', 'Machine Learning Engineer, New Grad'), '--salary', '24,000 - 95,500/yr')
        .then(() => true, () => false);
      await searchAdds(d, posting('Driftwood Labs', 'Machine Learning Engineer, New Grad'), '--salary', 'not listed');
      const box = ((await d.get('/api/jobs/list')).listings as { company: string; salary: string; notes: string }[]);
      expect(!noWhy && !lostSign && box.length === 1 && box[0].salary === 'not listed' && /Pros:[^]*Cons:/.test(box[0].notes),
        `A North Star posting went in without its pros and cons or its exact salary: the box has ${box.map((l) => l.company).join(', ')}.`);
    },
  },
} satisfies AppCheck;
