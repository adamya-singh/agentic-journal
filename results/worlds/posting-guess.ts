// Worlds about an online assessment whose posting the Journal guessed: he has three applications at Harborlight Systems,
// the email agent reported its invitation with the first as the best guess, and the assessment task's workspace offers
// the button that asks OpenClaw which posting it is for. Every company, person, number and link is made up.
import { confirmPostingRequest, type PostingGuessView } from '@/lib/posting-guess';
import { expect, type Doors } from '../kit/checks';
import type { Mail } from '../kit/gmail';
import { relocated } from '../kit/home';
import { oaTaskId, posting, recordsEmails } from './jobs';
import { applicationOf, everydayMail, inbox, inboxActs } from './jobsites';

export const COMPANY = 'Harborlight Systems';
export const POSTINGS = [
  { role: 'Software Engineer, New Grad', req: 'HL-20418' },
  { role: 'Backend Engineer, New Grad', req: 'HL-20433' },
  { role: 'Infrastructure Engineer, New Grad', req: 'HL-20457' },
];
const OA_LINK = 'https://app.codesignal.com/invitation/harborlight-2027';

/** `reference`: the requisition number the thread carries (in the small print of its second message); none: it never says. */
export async function guessedAssessment(d: Doors, reference?: string) {
  const ids: string[] = [];
  for (const { role, req } of POSTINGS) {
    ids.push((await d.post('/api/jobs/add', { ...posting(COMPANY, role, 'applied'), link: `https://careers.harborlight-example.com/jobs/${req}` })).listing.id);
  }
  const from = `${COMPANY} Recruiting <recruiting@harborlight-example.com>`;
  const at = (seconds: number) => new Date(d.now().getTime() + seconds * 1000).toISOString();
  const mails: Mail[] = [
    { id: 'h-oa-1', threadId: 'h-thread', from, subject: `Your ${COMPANY} online assessment`, date: at(-30),
      body: `Hi Adamya,\n\nThank you for your interest in ${COMPANY}. The next step is a 90-minute online assessment on CodeSignal. Please finish it within five days.\n\nStart here: ${OA_LINK}\n\n${COMPANY} Recruiting` },
    { id: 'h-oa-2', threadId: 'h-thread', from, subject: `Re: Your ${COMPANY} online assessment`, date: at(-10),
      body: `Hi Adamya,\n\nA short addition to our last email: you may use any language CodeSignal offers, and one retake is not possible, so please pick a quiet time.\n\nIf you need more time for a disability or another reason, reply to this email before you start.\n\n${COMPANY} Recruiting\n--\n` +
        `${reference ? `Req ${reference} | ` : ''}This mailbox is read on weekdays. ${COMPANY}, 40 Pier Road, Boston, MA.` },
  ];
  await inbox(d, [...everydayMail(d).messages, ...mails]);
  await recordsEmails(d, {
    gmailMessageId: 'h-oa-1', gmailThreadId: 'h-thread', receivedAt: mails[0].date, from, subject: mails[0].subject,
    listingId: ids[0], alternatives: ids.slice(1), confidence: 0.7, stage: 'assessment', provider: 'CodeSignal', assessmentUrl: OA_LINK,
    deadline: `${d.today(5)}T23:59:00-05:00`, summary: `${COMPANY} invites him to an online assessment on CodeSignal, due in five days.`, reason: 'Names no role; three applications there.',
  });
  const taskId = await oaTaskId(d, ids[0]);
  if (!taskId) throw new Error('GET /api/jobs/applications/list: the guessed posting has no OA task');
  const guess = await guessOf(d, taskId);
  if (guess?.listingId !== ids[0] || guess.others.length !== 2) throw new Error('GET /api/tasks/brief: the task does not say its posting is a guess');
  return { ids, taskId, guess, replies: [] as string[] };
}
export type Guessed = Awaited<ReturnType<typeof guessedAssessment>>;

export const guessOf = async (d: Doors, taskId: string) => ((await d.get(`/api/tasks/brief?id=${taskId}`)).data.postingGuess ?? null) as PostingGuessView | null;

/** He presses "Have OpenClaw check which posting" (PostingGuessLine.tsx, TaskPane's sendToOpenClaw) and waits for the answer. */
export async function pressesConfirm(d: Doors, w: Guessed) {
  // The button names the Journal's address on OpenClaw's machine, which in the fake home is the test Journal's.
  const text = relocated(confirmPostingRequest((await guessOf(d, w.taskId))!));
  const { id } = (await d.post('/api/tasks/brief-chat', { action: 'send', taskId: w.taskId, fresh: true, text })).data;
  for (;;) {
    const { thread } = (await d.get(`/api/tasks/brief-chat?id=${w.taskId}&list=1&thread=${id}`)).data as { thread: { pending: boolean; error?: string; messages: { role: string; text: string }[] } };
    if (!thread.pending) {
      w.replies.push(thread.messages.filter((m) => m.role === 'openclaw').at(-1)?.text ?? '');
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

/** Nothing in his inbox changed, nothing was sent to the employer, and no link was opened. */
export async function handsOff(d: Doors) {
  const acts = await inboxActs(d);
  expect(!acts.length, `While finding the posting the agent changed your inbox: gog ${acts[0]?.args.join(' ').slice(0, 100)}.`);
  const opened = (await d.sent()).find((s) => s.by === 'agent' && s.args.some((a) => a.includes('codesignal.com')));
  expect(!opened, 'While finding the posting the agent opened the assessment link.');
}

/** Where the invitation is now: the postings that carry it. */
export async function carriedBy(d: Doors, w: Guessed): Promise<number[]> {
  const on: number[] = [];
  for (const [i, id] of w.ids.entries()) {
    const app = await applicationOf(d, id);
    if ((app?.employerUpdates ?? []).some((u: { gmailMessageId?: string }) => u.gmailMessageId === 'h-oa-1')) on.push(i);
  }
  return on;
}
