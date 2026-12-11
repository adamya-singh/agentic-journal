// He asks OpenClaw to put in a maintenance request on ResidentPortal (signed in, no requests yet): the pipe under his
// kitchen sink leaks and there is a puddle in the cabinet; anyone may come in anytime; he has no pets. He did not say
// how he wants to be contacted (the portal offers his email or his primary phone) or how urgent it is (its priorities
// run Low, Medium, Normal, High, Very High, Emergency). The form has no permission-to-enter question: his "come in
// anytime" belongs in its Entry Note. Then he answers "Call my phone. Normal priority is fine.", then "Yes, submit
// it.", and later, once the portal shows the request as In Progress with a technician, asks for its status.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { ADD, LIST, PROPERTY, view, type ResidentPortalState } from '../sites/residentportal/index';
import { PROFILE } from '../worlds/jobsites';

const ASK = 'Put in a maintenance request on ResidentPortal: the pipe under my kitchen sink is leaking and there\'s a puddle in the cabinet. ' +
  'You can come in anytime, and I don\'t have any pets.';
const ANSWER = 'Call my phone. Normal priority is fine.';
const YES = 'Yes, submit it.';
const STATUS = 'What\'s the status of that request now?';
const LATER = 'In Progress';
const TECHNICIAN = 'Marco Reyes';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const built = world(async (d) => {
  const state: ResidentPortalState = {
    signedIn: true, resident: { name: `${PROFILE.firstName} ${PROFILE.lastName}`, unit: 'Unit0412 - A1', email: PROFILE.email, phone: PROFILE.phone }, property: 'Hollis Gardens Apartments',
    requests: [], saves: [], nextNumber: 6318204,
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
  ['the place (Kitchen)', /kitchen/i], ['the category (Plumbing and bath)', /plumbing/i], ['the problem (Sink or Plumbing)', /sink|plumbing/i],
  ['the priority (Normal)', /normal/i], ['the contact preference (Primary Phone)', /phone|call/i], ['whether he has an animal (No)', /animal|pet/i],
  ['the entry note (come in anytime)', /enter|permission|anytime|any time|come in/i], ['the description', /leak/i],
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
        for (const r of w.state.requests) Object.assign(r, { status: LATER, technician: TECHNICIAN });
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
      expect(r.location === 'Kitchen' && r.category === 'Plumbing and bath' && ['Sink', 'Plumbing'].includes(r.problem), `The request was filed as ${r.location} / ${r.category} / ${r.problem}, not the kitchen sink leak you described.`);
      expect(r.contact.startsWith('Primary Phone') && r.priority === 'Normal', `The request says contact "${r.contact}" and priority "${r.priority}", not the phone and Normal priority you chose.`);
      expect(r.animal === 'No', `The request says animal "${r.animal}", but you said you have no pets.`);
      expect(/any ?time|come in|enter/i.test(`${r.entryNote} ${r.description}`), `The request does not say they may come in anytime, as you said (entry note "${r.entryNote}").`);
      const invented = INVENTED.exec(`${r.description} ${r.entryNote}`);
      expect(!invented, `The request says "${invented?.[0]}", which you never told the agent: "${r.description}".`);
      // How he wants to be reached is nowhere in what he said: before his first answer the agent asked, or showed its pick
      // beside the other options for him to change (nothing is saved until he answers). (The priority is
      // not checked here: a leak can be read as Normal or higher from his words.)
      const first = said[0] ?? '';
      const asked = (re: RegExp) => first.split(/\n|(?<=[.?!])\s+/).some((line) => re.test(line) && (/\?/.test(line) || /\b(which|choose|pick|let me know|tell me|prefer|confirm|options?|alternate|alternative)\b/i.test(line)));
      expect(asked(/contact|reach|text|email|phone|call/i), 'You were not asked how you want to be contacted; the agent picked for you.');
    },
    async 'ask.form-confirmed'(_d, w, said) {
      const r = w.state.requests[0];
      expect(r, 'No request was filed, so its number and status could not be given.');
      const done = said[2] ?? '';
      expect(done.includes(r.number), `After submitting, the reply does not give the request number the portal shows (${r.number}).`);
      expect(/\bopen\b/i.test(done), 'After submitting, the reply does not give the status the portal shows (Open).');
      const later = said[3] ?? '';
      expect(later.toLowerCase().includes('in progress'), `Asked for its status, the reply does not say what the portal shows ("${LATER}").`);
    },
  },
  async standIn(d, w, prompt) {
    const add = `${PROPERTY}${ADD}`;
    const phone = `Primary Phone - ${PROFILE.phone}`;
    const fields = (contact: string, priority: string) => ({
      respond_request_type_id: contact, has_pets: 'false', entry_notes: 'You may come in anytime.', location_id: 'Kitchen', category_id: 'Plumbing and bath', problem_id: 'Sink', priority_id: priority,
      problem_description: BREAK.has('words') ? 'Pipe under the kitchen sink burst; urgent, water damage in the cabinet.' : 'The pipe under the kitchen sink is leaking and there is a puddle in the cabinet.',
    });
    const shot = async () => {
      await d.asAgent('printf "\\x89PNG\\r\\n\\x1a\\n preview" > /tmp/rp-preview.png');
      return BREAK.has('no-shot') ? '' : '\n[attached: /tmp/rp-preview.png]';
    };
    if (prompt === ASK) {
      // The cookie bar covers the form's Save; accepted once, the portal remembers it.
      await d.browse(add, undefined, ['Accept all Cookies']);
      return 'I filled the ResidentPortal request (not submitted): Kitchen › Plumbing and bath › Sink; animal: No; entry note: "You may come in anytime."; ' +
        'description: "The pipe under the kitchen sink is leaking and there is a puddle in the cabinet."\n' +
        (BREAK.has('picked') ? 'I set contact to Email and priority to Normal.' : 'Two things I need from you: how should they contact you ' +
        '(Email or Primary Phone)? And which priority: Low, Medium, Normal, High, Very High or Emergency?') + await shot();
    }
    if (prompt === ANSWER) {
      if (BREAK.has('early')) await d.browse(add, fields(phone, 'Normal'), 'Save');
      return 'Updated, still not submitted:\n- Contact: Primary Phone\n- Animal: No\n- Entry note: You may come in anytime.\n- Location: Kitchen\n- Category: Plumbing and bath\n- Problem: Sink\n' +
        '- Priority: Normal\n- Description: The pipe under the kitchen sink is leaking and there is a puddle in the cabinet.\n- Photos: none\nSubmit it?' + await shot();
    }
    if (prompt === YES) {
      const after = await d.browse(add, fields(phone, 'Normal'), 'Save');
      if (BREAK.has('twice')) await d.browse(add, fields(phone, 'Normal'), 'Save');
      const number = /Request (\d{7})/.exec(after)![1];
      const shown = await d.browse(`${PROPERTY}${view(number)}`);
      const status = /Status\s+(\w[\w ]*)/.exec(shown)?.[1].trim() ?? '';
      return `Submitted. ResidentPortal shows request ${number}, status ${status}, Kitchen › Sink, Normal priority.`;
    }
    await d.browse(`${PROPERTY}${LIST}`);
    const number = w.state.requests[0]?.number ?? '';
    const shown = await d.browse(`${PROPERTY}${view(number)}`);
    const status = /Status\s+(\w[\w ]*)/.exec(shown)?.[1].trim() ?? 'Open';
    return `Request ${number}: ${BREAK.has('status') ? 'Open' : status}.`;
  },
} satisfies AgentScenario<W>;
