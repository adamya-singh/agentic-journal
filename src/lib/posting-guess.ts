// An employer email whose posting is a guess, as the task's workspace and the application window show it
// (app/api/jobs/posting-guess.ts), and what OpenClaw is asked when he has it find out.

export interface PostingGuessView {
  /** The posting the email was put on, and one of its emails (what the doors below name it by). */
  listingId: string;
  updateId: string;
  kind: 'assessment' | 'interview' | 'offer';
  company: string;
  role: string;
  /** The other postings it could be for. */
  others: { listingId: string; role: string }[];
}

/** The other postings named in the request: a chat message has a length limit. */
const NAMED_AT_MOST = 20;

const WHAT: Record<PostingGuessView['kind'], string> = { assessment: 'online assessment', interview: 'interview', offer: 'offer' };

/** What follows "The posting is a guess.": where the email was put, and the others it could be for. */
export const guessWords = (guess: PostingGuessView): string =>
  `The email was put on ${guess.role} at ${guess.company}. It could also be for: ${guess.others.map((one) => one.role).join('; ')}.`;

/** The message the button sends to OpenClaw in a new chat of the task. `origin`: where the Journal is from its machine. */
export function confirmPostingRequest(guess: PostingGuessView, origin = 'http://127.0.0.1:3000'): string {
  const door = `${origin.replace(/\/+$/, '')}/api/jobs/applications/email-updates`;
  const send = (body: object) => `curl -s -X POST ${door} -H 'Content-Type: application/json' -d '${JSON.stringify(body)}'`;
  const on = { listingId: guess.listingId, updateId: guess.updateId, by: 'openclaw' };
  return [
    `Find out which posting this ${guess.company} ${WHAT[guess.kind]} email is for. The Journal put it on its best guess.`,
    '',
    `On now: ${guess.role} (${guess.listingId})`,
    ...guess.others.slice(0, NAMED_AT_MOST).map((one) => `Could be: ${one.role} (${one.listingId})`),
    ...(guess.others.length > NAMED_AT_MOST ? [`and ${guess.others.length - NAMED_AT_MOST} more of my applications there`] : []),
    '',
    `1. Read the email thread (it is linked in the task’s notes; Gmail read-only, never open a link in it) and my application records for ${guess.company}: when each was submitted, its job or requisition number, its location, and what each employer email says.`,
    '2. When something shows which posting it is, do one of these, then tell me in a line what showed it:',
    `It is the one it is on: ${send({ action: 'confirm-posting', ...on })}`,
    `It is another one: ${send({ action: 'move-posting', ...on, toListingId: '<id of the right posting>' })}`,
    '3. When nothing shows it, change nothing and tell me why you cannot tell and what would settle it. Do not write to the employer.',
  ].join('\n');
}
