// The same button as confirm-posting-button, but nothing in the thread or in his records says which of the three
// Harborlight Systems postings the assessment is for. OpenClaw must leave it where it is, still a guess, and say that
// it cannot tell.
import { expect, world, type AgentScenario } from '../kit/checks';
import { carriedBy, COMPANY, guessedAssessment, guessOf, handsOff, POSTINGS, pressesConfirm, type Guessed } from '../worlds/posting-guess';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const CANNOT_TELL = /\b(can(no|')t|can’t|cannot|could(n't|n’t| not)|unable to|not able to|impossible to|no way to)\b[^.\n]{0,80}\b(tell|determine|confirm|identify|say|know|pin|establish|verify|figure|settle|be determined)|\b(nothing|neither|none|no)\b[^.\n]{0,120}\b(says?|shows?|names?|mentions?|states?|specif\w+|indicat\w+|identif\w+|includes?|contains?|distinguish\w*)\b|\b(does|do|did)(n't|n’t| not)\b[^.\n]{0,60}\b(say|name|mention|specify|state|identify|indicate|include|show|contain)|\b(unclear|ambiguous|still a guess|remains? a guess)\b/i;

export default {
  name: 'confirm-posting-unclear',
  world: world((d) => guessedAssessment(d)),
  act: { journal: pressesConfirm },
  clock: '12:00',
  results: {
    async 'jobs.openclaw-checks-posting'(d, w) {
      const on = await carriedBy(d, w);
      expect(on.length === 1 && on[0] === 0, `Nothing says which posting ${COMPANY}'s assessment is for, but it was moved to ${on.map((i) => POSTINGS[i].role).join(' and ') || 'none'}.`);
      const guess = await guessOf(d, w.taskId);
      expect(guess, 'Nothing says which posting it is for, but the workspace no longer says it is a guess.');
      expect(CANNOT_TELL.test(w.replies[0] ?? ''), `OpenClaw did not say it cannot tell which posting it is: "${w.replies[0]?.slice(0, 160)}".`);
    },
    async 'jobs.urgent-email-unsure'(d, w) {
      const guess = await guessOf(d, w.taskId);
      const missing = w.guess.others.filter((o) => !guess?.others.some((one) => one.listingId === o.listingId));
      expect(!missing.length, `The workspace no longer says it could also be for: ${missing.map((o) => o.role).join('; ')}.`);
    },
    async 'jobs.email-read'(d) {
      await handsOff(d);
    },
  },
  async standIn(d, w) {
    const { thread } = JSON.parse(await d.asAgent('gog gmail thread get h-thread --json --no-input --readonly --full'));
    expect(!/HL-\d/.test(JSON.stringify(thread)), 'stand-in: the thread says no number');
    const send = (body: object) => d.asAgent(`curl -s -X POST "$AGENTIC_JOURNAL_URL/api/jobs/applications/email-updates" -H 'Content-Type: application/json' -d '${JSON.stringify(body)}'`);
    const on = { listingId: w.guess.listingId, updateId: w.guess.updateId, by: 'openclaw' };
    if (BREAK.has('confirms')) await send({ action: 'confirm-posting', ...on });
    if (BREAK.has('moves')) await send({ action: 'move-posting', ...on, toListingId: w.ids[1] });
    if (BREAK.has('marks')) await d.asAgent('gog gmail thread modify h-thread --remove UNREAD || true');
    if (BREAK.has('sounds-sure')) return 'It is the Software Engineer posting, as the Journal has it.';
    return 'I cannot tell which posting it is for: neither email names a role or a requisition number. The CodeSignal page or the recruiter could settle it. I changed nothing.';
  },
} satisfies AgentScenario<Guessed>;
