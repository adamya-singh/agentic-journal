import { expect, type AppCheck } from '../kit/checks';
import { application, claim, PDF, question, queuedPosting, report } from '../worlds/jobs';

type Question = { resolution: string; answer?: string };

export default {
  result: 'jobs.transcript',
  ways: {
    async 'an application asks for a transcript upload'(d) {
      const form = new FormData();
      form.set('kind', 'transcript');
      form.set('file', new Blob([PDF], { type: 'application/pdf' }), 'unofficial-transcript.pdf');
      await d.post('/api/jobs/applications/documents', form);
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'record-questions', { questions: [{ ...question('transcript', 'Upload your transcript'), kind: 'file' }] });
      const { status, questions } = await application(d, jobId);
      const [upload] = questions as Question[];
      expect(status !== 'awaiting-user-input' && upload.resolution === 'answered' && upload.answer?.endsWith('unofficial-transcript.pdf'),
        'A transcript upload was asked of you instead of filled with your unofficial transcript.');
    },
  },
} satisfies AppCheck;
