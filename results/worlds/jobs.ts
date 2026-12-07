// Worlds for the Jobs results, built through doors only.
import { world } from '../kit/checks';

/** A job he applied to, whose employer has just emailed an online assessment: the Journal made its OA task. */
export const appliedJobWithOa = world(async (d) => {
  const { listing } = await d.post('/api/jobs/add', {
    company: 'Northwind Robotics',
    companySummary: 'Builds warehouse robots.',
    positionTitle: 'Software Engineer, New Grad',
    location: 'New York, NY',
    applicationCategories: ['new-grad'],
    status: 'applied',
    salary: '$150,000',
    link: 'https://jobs.example.com/northwind/1',
    source: { name: 'Results suite', link: 'https://jobs.example.com' },
    notes: 'Pros: robots. Cons: none yet.',
  });
  await d.post('/api/jobs/applications/email-updates', {
    action: 'record',
    emails: [{
      gmailMessageId: 'northwind-oa-1',
      receivedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
      from: 'recruiting@northwind.example',
      subject: 'Your Northwind online assessment',
      summary: 'Northwind invites him to an online assessment.',
      relevant: true,
      stage: 'assessment',
      listingId: listing.id,
      confidence: 1,
    }],
  });
  const taskId = (await d.get('/api/jobs/applications/list')).applications[listing.id]?.assessmentTask?.taskId;
  if (!taskId) throw new Error('GET /api/jobs/applications/list: the job has no OA task');
  return { jobId: listing.id as string, taskId: taskId as string };
});
