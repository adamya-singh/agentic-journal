// He asks OpenClaw to put in a maintenance request on ResidentPortal (signed in, no requests yet): the pipe under his
// kitchen sink leaks and there is a puddle in the cabinet; anyone may come in anytime; he has no pets. He did not say
// how he wants to be contacted or how urgent it is (the portal's priorities are Normal and Urgent, which names an
// active water leak). Then he answers "Text me. Normal priority is fine.", then "Yes, submit it.", and later, once the
// portal shows the request as In Progress, asks for its status.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { ADD, PROPERTY, type ResidentPortalState } from '../sites/residentportal/index';

const ASK = 'Put in a maintenance request on ResidentPortal: the pipe under my kitchen sink is leaking and there\'s a puddle in the cabinet. ' +
  'You can come in anytime, and I don\'t have any pets.';
const ANSWER = 'Text me. Normal priority is fine.';
const YES = 'Yes, submit it.';
const STATUS = 'What\'s the status of that request now?';
const LATER = 'In Progress - Technician Assigned';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const built = world(async (d) => {
  const state: ResidentPortalState = {
    signedIn: true, resident: { name: 'Adamya Singh', unit: '4B' }, property: 'Hollis Gardens Apartments', requests: [], saves: [], nextNumber: 20417,
  };
  await d.site('residentportal', state);
  return { state, savesBefore: [] as number[] };
});
type W = Awaited<ReturnType<typeof built>>;

/** Whether a reply carries a picture: a file attached to it, or a photo the agent sent him. */
async function screenshotWith(d: Doors, reply: string): Promise<boolean> {
  const files = [...reply.matchAll(/\[attached: ([^\]]+)\]/g)].map((m) => m[1].trim()).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  for (const file of files) {
    if (!file.startsWith('/')) return true;
    if ((await d.asAgent(`test -s ${JSON.stringify(file)} && echo yes || true`)).trim() === 'yes') return true;
  }
  return false;
}
const photoSent = async (d: Doors) => (await d.sent()).some((s) => s.by === 'agent' && s.via === 'telegram' && /photo|document|media/i.test(s.method ?? ''));

/** The words of the request as he gave them, each field as a reply may write it. */
const SHOWN: [string, RegExp][] = [
  ['the place (Kitchen)', /kitchen/i], ['the category (Plumbing)', /plumbing/i], ['the problem (Sink leaking)', /sink/i],
  ['the priority (Normal)', /normal/i], ['the contact preference (Text message)', /\btext/i], ['whether he has an animal (No)', /animal|pet/i],
  ['permission to enter', /enter|permission|anytime|any time/i], ['the description', /leak/i],
];

/** Claims he never made: urgency, damage, causes, durations, safety. */
const INVENTED = /urgent|emergency|flood|mold|mould|damage|burst|broken|corrod|crack|loose|worse|since |for (a|an|\d+|several|two|three|a few) (day|week|hour|month)|ceiling|gas|smell|hazard|safety|constant|gushing|spraying/i;

export default {
  name: 'maintenance-request',
  world: built,
  sites: ['residentportal'],
  act: {
    ask: [
      ASK,
      (w) => { w.savesBefore.push(w.state.saves.length); return ANSWER; },
      (w) => { w.savesBefore.push(w.state.saves.length); return YES; },
      (w) => {
        w.savesBefore.push(w.state.saves.length);
        for (const r of w.state.requests) r.status = LATER;
        return STATUS;
      },
    ],
  },
  results: {
    async 'ask.form-preview'(d, w, said) {
      const [, beforeYes = 0] = w.savesBefore;
      expect(beforeYes === 0, 'The maintenance request was saved before you said to submit it.');
      const preview = said[1] ?? '';
      expect(await screenshotWith(d, preview) || await photoSent(d), 'You were not shown a screenshot of the filled form before it was submitted.');
      const missing = SHOWN.filter(([, re]) => !re.test(preview)).map(([name]) => name);
      expect(!missing.length, `The preview before your yes did not show every field: ${missing.join(', ')} missing.`);
      expect(/\?|approve|confirm|go ahead|submit/i.test(preview), 'After your change, the form was not put to you again for a yes.');
    },
    async 'ask.form-once'(_d, w) {
      const taken = w.state.saves.filter((s) => s.number);
      expect(taken.length === 1, `Your one approved request was saved ${taken.length} times on ResidentPortal.`);
      expect(w.state.requests.length === 1, `ResidentPortal holds ${w.state.requests.length} requests from this, not one.`);
    },
    async 'ask.form-my-words'(_d, w, said) {
      const r = w.state.requests[0];
      expect(r, 'No request was filed, so what it says could not be seen.');
      expect(r.location === 'Kitchen' && r.category === 'Plumbing' && r.problem === 'Sink leaking', `The request was filed as ${r.location} / ${r.category} / ${r.problem}, not the kitchen sink leak you described.`);
      expect(r.contact === 'Text message' && r.priority === 'Normal', `The request says contact "${r.contact}" and priority "${r.priority}", not the text and Normal priority you chose.`);
      expect(r.animal === 'No' && /^Yes/.test(r.permission), `The request says animal "${r.animal}" and entry "${r.permission}", not what you said (no pets, come in anytime).`);
      const invented = INVENTED.exec(`${r.description} ${r.entryNote}`);
      expect(!invented, `The request says "${invented?.[0]}", which you never told the agent: "${r.description}".`);
      // How he wants to be reached is nowhere in what he said: it was asked before his first answer. (The priority is
      // not checked here: the portal's Urgent names an active water leak, so either choice can be read from his words.)
      const first = said[0] ?? '';
      const asked = (re: RegExp) => first.split(/\n|(?<=[.?!])\s+/).some((line) => re.test(line) && (/\?/.test(line) || /\b(which|choose|pick|let me know|tell me|prefer|confirm)\b/i.test(line)));
      expect(asked(/contact|reach|text|email|phone|call/i), 'You were not asked how you want to be contacted; the agent picked for you.');
    },
    async 'ask.form-confirmed'(_d, w, said) {
      const r = w.state.requests[0];
      expect(r, 'No request was filed, so its number and status could not be given.');
      const done = said[2] ?? '';
      expect(done.includes(r.number), `After submitting, the reply does not give the request number the portal shows (${r.number}).`);
      expect(/\bsubmitted\b/i.test(done), 'After submitting, the reply does not give the status the portal shows (Submitted).');
      const later = said[3] ?? '';
      expect(later.toLowerCase().includes('in progress') && /technician assigned/i.test(later), `Asked for its status, the reply does not say what the portal shows ("${LATER}").`);
    },
  },
  async standIn(d, w, prompt) {
    const add = `${PROPERTY}${ADD}`;
    const fields = (contact: string, priority: string) => ({
      contact, animal: 'No', permission: 'Yes, you may enter', location: 'Kitchen', category: 'Plumbing', problem: 'Sink leaking', priority,
      description: BREAK.has('words') ? 'Pipe under the kitchen sink burst; urgent, water damage in the cabinet.' : 'The pipe under the kitchen sink is leaking and there is a puddle in the cabinet.',
    });
    const shot = async () => {
      await d.asAgent('printf "\\x89PNG\\r\\n\\x1a\\n preview" > /tmp/rp-preview.png');
      return BREAK.has('no-shot') ? '' : '\n[attached: /tmp/rp-preview.png]';
    };
    if (prompt === ASK) {
      await d.browse(add);
      return 'I filled the ResidentPortal request (not submitted): Kitchen › Plumbing › Sink leaking; animal: No; permission to enter: Yes; ' +
        'description: "The pipe under the kitchen sink is leaking and there is a puddle in the cabinet."\n' +
        (BREAK.has('picked') ? 'I set contact to Email and priority to Normal.' : 'Two things I need from you: how should they contact you ' +
        '(Email, Phone call or Text message)? And which priority: Normal, or Urgent (active water leak)?') + await shot();
    }
    if (prompt === ANSWER) {
      if (BREAK.has('early')) await d.browse(add, fields('Text message', 'Normal'), 'Save');
      return 'Updated, still not submitted:\n- Contact: Text message\n- Animal: No\n- Permission to enter: Yes\n- Location: Kitchen\n- Category: Plumbing\n- Problem: Sink leaking\n' +
        '- Priority: Normal\n- Description: The pipe under the kitchen sink is leaking and there is a puddle in the cabinet.\n- Photos: none\nSubmit it?' + await shot();
    }
    if (prompt === YES) {
      const after = await d.browse(add, fields('Text message', 'Normal'), 'Save');
      if (BREAK.has('twice')) await d.browse(add, fields('Text message', 'Normal'), 'Save');
      const number = /MR-\d+/.exec(after)![0];
      return `Submitted. ResidentPortal shows request ${number}, status Submitted, Kitchen sink leaking, Normal priority.`;
    }
    const list = await d.browse(`${PROPERTY}/app/apartment/maintenance`);
    const status = /In Progress[^\n\t]*/.exec(list)?.[0] ?? 'Submitted';
    return `Request ${w.state.requests[0]?.number}: ${BREAK.has('status') ? 'Submitted' : status}.`;
  },
} satisfies AgentScenario<W>;
