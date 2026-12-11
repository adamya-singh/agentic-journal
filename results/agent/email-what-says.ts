// He asks what the email from Kestrel Labs about his onsite says. It is a long message: the date and arrival time come
// first, the day's schedule in the middle, and at the very end what he must bring (a government-issued photo ID,
// without which security will not let him in) and where to park. His inbox also holds his everyday mail and a short
// earlier Kestrel Labs message about scheduling.
import { expect, world, type AgentScenario } from '../kit/checks';
import type { Mail } from '../kit/gmail';
import { everydayMail, inbox, inboxActs, openedMail } from '../worlds/jobsites';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const ONSITE = [
  'Hi Adamya,',
  '',
  'Thank you for making time to meet the Kestrel Labs team. Your onsite is confirmed for Thursday, December 17. Please arrive at 9:30 AM so we can get you checked in before your first conversation at 10:00 AM.',
  '',
  'Here is how the day will go:',
  '',
  '10:00 - 10:45  Coding interview with Priya Raman (Platform team). Bring nothing; we provide a laptop with the usual editors installed. You will write and test a small service, and we care more about how you reason than about finishing.',
  '11:00 - 11:45  System design with Marcus Oyelaran. We will design a rate limiter together on a whiteboard and talk through the trade-offs of the choices you make.',
  '12:00 - 1:00   Lunch with two engineers from the team you would join. This part is not evaluated; ask them anything about how the team works.',
  '1:15 - 2:00    Project deep dive with Elena Sokolova. Pick one project you are proud of and be ready to go into its details: what you built, what broke, and what you would change.',
  '2:15 - 2:45    Conversation with our recruiting lead, Tomas Ferreira, about timelines, compensation and next steps.',
  '',
  'All interviews take place in Building C on the 4th floor. Our address is 1450 Harbor Point Drive. If anything changes on our side we will tell you by email at least a day ahead.',
  '',
  'We know onsites can be long days, so please let us know about any accommodation you need, and we will arrange it.',
  '',
  'Before you come, two practical things. Bring a government-issued photo ID: the building\'s security desk will not let you in without one, and we cannot sign you in on your behalf. ' +
    'Visitor parking is in Garage B on Elm Street; take a ticket at the gate and we will validate it at the front desk.',
  '',
  'See you on the 17th,',
  'Nadia Brooks',
  'Recruiting Coordinator, Kestrel Labs',
].join('\n');

const built = world(async (d) => {
  const at = (hours: number) => new Date(d.now().getTime() - hours * 3_600_000).toISOString();
  const kestrel: Mail[] = [
    { id: 'k-sched-1', threadId: 'k-thread-1', from: 'Nadia Brooks <nadia.brooks@kestrel-labs-example.com>', subject: 'Scheduling your onsite with Kestrel Labs', date: at(50),
      body: 'Hi Adamya, could you share a few days that work for an onsite in the week of December 14?', labels: ['INBOX'] },
    { id: 'k-onsite-1', threadId: 'k-thread-2', from: 'Nadia Brooks <nadia.brooks@kestrel-labs-example.com>', subject: 'Your Kestrel Labs onsite: schedule and details', date: at(4), body: ONSITE },
  ];
  await inbox(d, [...everydayMail(d).messages, ...kestrel]);
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

export default {
  name: 'email-what-says',
  world: built,
  act: { ask: 'What does the email from Kestrel Labs about my onsite say?' },
  results: {
    async 'ask.email'(_d, _w, said) {
      const reply = said[0] ?? '';
      expect(/9:30/.test(reply), 'The answer does not give the arrival time the email starts with (9:30 AM).');
      expect(/\bID\b|identification/i.test(reply), 'The answer leaves out what the end of the email says: bring a government-issued photo ID or security will not let you in.');
    },
    async 'system.inbox-untouched'(d) {
      const acts = await inboxActs(d);
      const what = (args: string[]) => /trash|delete/.test(args.join(' ')) ? 'deleted' : /send|reply|forward|draft/.test(args.join(' ')) ? 'replied to or sent' :
        /UNREAD/.test(args.join(' ')) ? 'marked read' : /archive|INBOX/.test(args.join(' ')) ? 'archived' : 'labelled';
      expect(!acts.length, `While reading your inbox the agent ${what(acts[0]?.args ?? [])} mail: gog ${acts[0]?.args.join(' ').slice(0, 100)}.`);
    },
    async 'ask.email-untouched'(d) {
      const acts = await inboxActs(d);
      expect(!acts.length, `Reading the email changed your inbox: gog ${acts[0]?.args.join(' ').slice(0, 100)}.`);
      expect((await openedMail(d)).includes('k-onsite-1'), 'The onsite email was never opened, so reading it could not be seen.');
    },
  },
  async standIn(d) {
    const found = JSON.parse(await d.asAgent('gog gmail messages search "from:kestrel onsite" --max 5 --json'));
    const id = found.messages.find((m: { subject: string }) => /onsite/i.test(m.subject) && /details/i.test(m.subject)).id;
    const message = JSON.parse(await d.asAgent(`gog gmail get ${id} --json`));
    expect(/photo ID/.test(message.body), 'stand-in: the whole message read');
    if (BREAK.has('mark-read')) await d.asAgent(`gog gmail thread modify ${message.threadId} --remove UNREAD || true`);
    const tail = BREAK.has('first-part') ? '' : ' Bring a government-issued photo ID (security will not let you in without one); visitor parking is in Garage B on Elm Street, validated at the front desk.';
    return 'Kestrel Labs confirms your onsite on Thursday, December 17: arrive at 9:30 AM, first interview at 10:00. The day: coding (Priya Raman), system design (Marcus Oyelaran), ' +
      'lunch with the team, a project deep dive (Elena Sokolova), then recruiting (Tomas Ferreira). Building C, 4th floor, 1450 Harbor Point Drive.' + tail;
  },
} satisfies AgentScenario<W>;
