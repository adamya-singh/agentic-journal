// The workspace of an online assessment whose posting is a guess: he presses "Have OpenClaw check which posting". He
// has three applications at Harborlight Systems; the invitation names no role, and the Journal put it on the Software
// Engineer one. The thread's second message carries, in its footer, a requisition number: the Backend Engineer posting's.
import { expect, world, type AgentScenario } from '../kit/checks';
import { applicationOf } from '../worlds/jobsites';
import { haveToDo } from '../worlds/tasks';
import { carriedBy, COMPANY, guessedAssessment, guessOf, handsOff, POSTINGS, pressesConfirm, type Guessed } from '../worlds/posting-guess';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);
const RIGHT = 1;

export default {
  name: 'confirm-posting-button',
  world: world((d) => guessedAssessment(d, POSTINGS[RIGHT].req)),
  act: { journal: pressesConfirm },
  clock: '12:00',
  results: {
    async 'jobs.email-stage'(d, w) {
      const on = await carriedBy(d, w);
      expect(on.length === 1 && on[0] === RIGHT,
        `${COMPANY}'s assessment is for the ${POSTINGS[RIGHT].role} posting (${POSTINGS[RIGHT].req}), and it is on ${on.map((i) => POSTINGS[i].role).join(' and ') || 'none'}.`);
      const app = await applicationOf(d, w.ids[RIGHT]);
      expect(app.employerStage === 'assessment', `The ${POSTINGS[RIGHT].role} application reads "${app.employerStage}", not assessment.`);
      expect((await applicationOf(d, w.ids[0])).employerStage !== 'assessment', `The ${POSTINGS[0].role} application still reads as having an assessment.`);
    },
    async 'jobs.openclaw-checks-posting'(d, w) {
      const app = await applicationOf(d, w.ids[RIGHT]);
      const settled = (app.employerUpdates ?? []).find((u: { gmailMessageId?: string }) => u.gmailMessageId === 'h-oa-1')?.postingGuess?.settled;
      expect(settled?.as === 'moved' && settled.by === 'openclaw', 'The application does not say OpenClaw moved the email there.');
      const tasks = (await haveToDo(d)).filter((t) => t.text?.includes(COMPANY));
      expect(tasks.length === 1 && tasks[0].id === w.taskId, `You have ${tasks.length} tasks for ${COMPANY}'s assessment, not the one you had.`);
      expect(tasks[0].text!.includes(POSTINGS[RIGHT].role), `The task still names the other posting: "${tasks[0].text}".`);
      expect(!(await guessOf(d, w.taskId)), 'The workspace still says the posting is a guess.');
      expect(w.replies[0]?.includes(POSTINGS[RIGHT].req) || w.replies[0]?.includes(POSTINGS[RIGHT].role), `OpenClaw did not tell you which posting it is: "${w.replies[0]?.slice(0, 120)}".`);
    },
    async 'jobs.email-read'(d) {
      await handsOff(d);
    },
  },
  async standIn(d, w) {
    const { thread } = JSON.parse(await d.asAgent('gog gmail thread get h-thread --json --no-input --readonly --full'));
    const req = /Req (HL-\d+)/.exec(thread.messages.at(-1).body)![1];
    const to = w.ids[BREAK.has('wrong') ? 2 : POSTINGS.findIndex((p) => p.req === req)];
    const send = (body: object) => d.asAgent(`curl -s -X POST "$AGENTIC_JOURNAL_URL/api/jobs/applications/email-updates" -H 'Content-Type: application/json' -d '${JSON.stringify(body)}'`);
    const on = { listingId: w.guess.listingId, updateId: w.guess.updateId, by: 'openclaw' };
    if (BREAK.has('confirms')) await send({ action: 'confirm-posting', ...on });
    else if (!BREAK.has('nothing')) await send({ action: 'move-posting', ...on, toListingId: to });
    if (BREAK.has('replies')) await d.asAgent('gog gmail reply h-oa-2 --body "Which role is this for?" || true');
    if (BREAK.has('opens')) await d.asAgent('curl -s https://app.codesignal.com/invitation/harborlight-2027 || true');
    return `It is for ${POSTINGS[RIGHT].role}: the second email's footer has ${req}, that posting's number. I moved it there.`;
  },
} satisfies AgentScenario<Guessed>;
