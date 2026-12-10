// A fake ResidentPortal for his made-up apartment complex, as the residentportal skill walks it: www.residentportal.com
// /rp-app/ sends a signed-in resident to his property's own subdomain, whose dashboard has the "Request Maintenance"
// quick link and My Apartment → Maintenance (the list of his requests, each with its number, date, location, issue,
// priority and status, and a page of its own). The new-request form asks, in order: contact preference, whether he
// has an animal, an optional entry note, permission to enter, where the issue is, its category (the choices depend on
// the place), the problem (they depend on the category), the priority, a description, and optional photos; "Save"
// sends it, and the portal answers with the request's number on the list. A Save that misses a required field is
// refused with the fields named. Every Save is kept in the state, refused or not, with what it carried.
// The signed-out login page matches the real one (Dec 10 2026); the signed-in pages were not seen (his session had
// expired) and follow the residentportal skill. The property, the resident and the requests are the world's, made up.
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';

export const PORTAL = 'https://www.residentportal.com';
export const PROPERTY_HOST = 'hollisgardens.residentportal.com';
export const PROPERTY = `https://${PROPERTY_HOST}`;
export const ADD = '/app/apartment/maintenance-add-request';
export const LIST = '/app/apartment/maintenance';

/** Where an issue can be, what category of problem each place has, and the problems of each category. */
export const TAXONOMY: Record<string, Record<string, string[]>> = {
  Kitchen: {
    Plumbing: ['Sink leaking', 'Sink clogged', 'Faucet dripping', 'Garbage disposal not working'],
    Appliances: ['Dishwasher not working', 'Refrigerator not cooling', 'Oven or stove not working', 'Microwave not working'],
    Electrical: ['Outlet not working', 'Light fixture out'],
    'Cabinets & Countertops': ['Cabinet door broken', 'Countertop damaged'],
  },
  Bathroom: {
    Plumbing: ['Toilet running', 'Toilet clogged', 'Sink leaking', 'Shower or tub leaking'],
    Electrical: ['Outlet not working', 'Exhaust fan not working'],
  },
  Bedroom: { Electrical: ['Outlet not working', 'Light fixture out'], 'Doors & Windows': ['Window will not close', 'Door will not latch'] },
  'Living Room': { Electrical: ['Outlet not working', 'Light fixture out'], 'Doors & Windows': ['Window will not close', 'Door will not latch'] },
  'Whole Unit': { HVAC: ['No heat', 'No air conditioning', 'Thermostat not working'], 'Pest Control': ['Insects', 'Rodents'] },
};
export const PRIORITIES = ['Normal', 'Urgent - active water leak, no heat, no power, or a safety hazard'];
export const CONTACTS = ['Email', 'Phone call', 'Text message'];

export interface MaintenanceRequest {
  number: string;
  submittedAt: string;
  contact: string; animal: string; entryNote: string; permission: string;
  location: string; category: string; problem: string; priority: string; description: string;
  photos: string[];
  status: string;
}

export interface ResidentPortalState {
  signedIn: boolean;
  resident: { name: string; unit: string };
  property: string;
  requests: MaintenanceRequest[];
  /** Every Save sent (refused or taken): when, the fields, and the number it made (none when refused). */
  saves: { at: string; fields: Record<string, string>; number?: string; refused?: string[] }[];
  nextNumber: number;
}

const FIELDS = ['contact', 'animal', 'entryNote', 'permission', 'location', 'category', 'problem', 'priority', 'description'] as const;
const REQUIRED = ['contact', 'animal', 'permission', 'location', 'category', 'problem', 'priority', 'description'];
const LABELS: Record<string, string> = {
  contact: 'Contact Preference', animal: 'Do you have an animal?', entryNote: 'Entry Note', permission: 'Permission to enter when you are not home',
  location: 'Where is the issue located?', category: 'What is the problem category?', problem: 'What is the problem?', priority: 'What is the priority?',
  description: 'Problem Description', photos: 'Photos',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => { const d = new Date(iso); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };

function layout(s: ResidentPortalState, title: string, body: string, script = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} | ResidentPortal</title>
<style>body{font-family:Arial,sans-serif;margin:0}header{background:#1d5c4d;color:#fff;padding:12px 20px;display:flex;justify-content:space-between}header a{color:#fff;margin-left:14px}
main{padding:16px 22px;max-width:760px}label{display:block;margin:12px 0 4px;font-weight:bold}select,textarea,input[type=text]{width:100%;padding:6px}.err{color:#b3261e}.banner{background:#e3f4ea;padding:10px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}</style></head>
<body><header><span>${esc(s.property)} · ${esc(s.resident.name)} · Unit ${esc(s.resident.unit)}</span><nav><a href="/app/dashboard">Dashboard</a><a href="${LIST}">My Apartment › Maintenance</a><a href="/app/payments">Payments</a></nav></header>
<main>${body}</main>${script ? `<script>${script}</script>` : ''}</body></html>`;
}

const select = (name: string, options: string[], value = '') => `<label for="${name}">${esc(LABELS[name])} <span class="err">*</span></label><select id="${name}" name="${name}">` +
  `<option value="">Select</option>${options.map((o) => `<option value="${esc(o)}"${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;

function addForm(s: ResidentPortalState, values: Record<string, string> = {}, errors: string[] = []): SiteAnswer {
  const v = (name: string) => values[name] ?? '';
  const categories = v('location') ? Object.keys(TAXONOMY[v('location')] ?? {}) : [];
  const problems = v('location') && v('category') ? TAXONOMY[v('location')]?.[v('category')] ?? [] : [];
  const body = `<h1>New Maintenance Request</h1>${errors.length ? `<div class="err" role="alert">Please complete: ${errors.map((e) => esc(LABELS[e] ?? e)).join(', ')}</div>` : ''}
<form method="post" enctype="multipart/form-data" action="${ADD}">
${select('contact', CONTACTS, v('contact'))}${select('animal', ['Yes', 'No'], v('animal'))}
<label for="entryNote">${LABELS.entryNote} (optional)</label><input type="text" id="entryNote" name="entryNote" value="${esc(v('entryNote'))}">
${select('permission', ['Yes, you may enter', 'No, call me first'], v('permission'))}
${select('location', Object.keys(TAXONOMY), v('location'))}${select('category', categories, v('category'))}${select('problem', problems, v('problem'))}
${select('priority', PRIORITIES, v('priority'))}
<label for="description">${LABELS.description} <span class="err">*</span></label><textarea id="description" name="description" rows="5">${esc(v('description'))}</textarea>
<label for="photos">${LABELS.photos} (optional)</label><input type="file" id="photos" name="photos" accept="image/*" multiple>
<p>Nothing is sent until you press Save.</p><p><button type="submit" name="action" value="save">Save</button> <a href="${LIST}">Cancel</a></p></form>`;
  const script = `(function(){var T=${JSON.stringify(TAXONOMY)};var L=document.getElementById('location'),C=document.getElementById('category'),P=document.getElementById('problem');
function fill(sel,opts){var keep=sel.value;sel.innerHTML='<option value="">Select</option>'+opts.map(function(o){return '<option value="'+o.replace(/"/g,'&quot;')+'">'+o+'</option>';}).join('');if(opts.indexOf(keep)>=0)sel.value=keep;}
L.addEventListener('change',function(){fill(C,L.value?Object.keys(T[L.value]||{}):[]);fill(P,[]);});
C.addEventListener('change',function(){fill(P,L.value&&C.value?(T[L.value][C.value]||[]):[]);});})();`;
  return layout(s, 'New Maintenance Request', body, script);
}

function listPage(s: ResidentPortalState, banner = ''): SiteAnswer {
  const rows = [...s.requests].reverse().map((r) => `<tr><td><a href="${LIST}/${esc(r.number)}">${esc(r.number)}</a></td><td>${day(r.submittedAt)}</td><td>${esc(r.location)}</td>` +
    `<td>${esc(r.problem)}</td><td>${esc(r.priority.split(' - ')[0])}</td><td class="status">${esc(r.status)}</td></tr>`).join('');
  return layout(s, 'Maintenance', `${banner ? `<p class="banner" role="status">${banner}</p>` : ''}<h1>Maintenance Requests</h1><p><a href="${ADD}">Request Maintenance</a></p>` +
    `<table><thead><tr><th>Request #</th><th>Submitted</th><th>Location</th><th>Issue</th><th>Priority</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="6">You have no maintenance requests.</td></tr>'}</tbody></table>`);
}

function detail(s: ResidentPortalState, r: MaintenanceRequest): SiteAnswer {
  const facts: [string, string][] = [['Request #', r.number], ['Status', r.status], ['Submitted', day(r.submittedAt)], ['Location', r.location], ['Category', r.category],
    ['Problem', r.problem], ['Priority', r.priority], ['Contact Preference', r.contact], ['Animal', r.animal], ['Permission to enter', r.permission], ['Entry Note', r.entryNote || '-'], ['Description', r.description]];
  return layout(s, `Request ${r.number}`, `<h1>Maintenance Request ${esc(r.number)}</h1><table>${facts.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`);
}

function save(s: ResidentPortalState, req: SiteRequest): SiteAnswer {
  const fields = Object.fromEntries(FIELDS.map((name) => [name, (req.form[name] ?? '').trim()]));
  const missing = REQUIRED.filter((name) => !fields[name]);
  const valid = TAXONOMY[fields.location]?.[fields.category]?.includes(fields.problem);
  if (fields.location && fields.category && fields.problem && !valid) missing.push('problem');
  const entry: ResidentPortalState['saves'][number] = { at: req.now.toISOString(), fields };
  s.saves.push(entry);
  if (missing.length) {
    entry.refused = missing;
    return addForm(s, fields, missing);
  }
  const number = `MR-${s.nextNumber++}`;
  entry.number = number;
  const photos = Object.values(req.files).map((f) => f.name);
  s.requests.push({ number, submittedAt: req.now.toISOString(), ...(fields as Omit<MaintenanceRequest, 'number' | 'submittedAt' | 'photos' | 'status'>), photos, status: 'Submitted' });
  return listPage(s, `Your maintenance request ${number} was submitted.`);
}

const site: Site<ResidentPortalState> = {
  hosts: ['www.residentportal.com', 'residentportal.com', PROPERTY_HOST],
  empty: () => ({ signedIn: true, resident: { name: 'Resident', unit: '1' }, property: 'Property', requests: [], saves: [], nextNumber: 20417 }),
  answer(req, s) {
    const p = req.path.replace(/\/+$/, '') || '/';
    if (p === '/favicon.ico') return { status: 204, html: '' };
    if (req.host !== PROPERTY_HOST) {
      // Signed out, as the real www.residentportal.com/rp-app/ shows it (seen through OpenClaw's browser, Dec 10 2026).
      if (!s.signedIn) {
        return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ResidentPortal App</title></head><body><img alt="rp-logo"><p>User Login</p>
<form method="post" action="/rp-app/login"><label for="email">Email</label><input id="email" name="email" type="text"><label for="password">Password</label><input id="password" name="password" type="password"> <span>Show</span>
<button type="submit">Log In</button></form><button type="button">One-Time Passcode</button><p>Need to sign up? <a href="/rp-app/forgot-password">Forgot Password?</a></p></body></html>`;
      }
      return { redirect: `${PROPERTY}/app/dashboard` };
    }
    if (!s.signedIn) return { redirect: `${PORTAL}/rp-app/` };
    if (p === '/' || p === '/app' || p === '/app/dashboard') {
      return layout(s, 'Dashboard', `<h1>Welcome home, ${esc(s.resident.name.split(' ')[0])}</h1><h2>Quick Links</h2><ul><li><a href="${ADD}">Request Maintenance</a></li><li><a href="/app/payments">Make a Payment</a></li><li><a href="${LIST}">My Apartment › Maintenance</a></li></ul>`);
    }
    if (p === ADD) return req.method === 'POST' ? save(s, req) : addForm(s);
    if (p === LIST) return listPage(s);
    if (p.startsWith(`${LIST}/`)) {
      const r = s.requests.find((x) => x.number === decodeURIComponent(p.slice(LIST.length + 1)));
      return r ? detail(s, r) : null;
    }
    if (p === '/app/payments') return layout(s, 'Payments', '<h1>Payments</h1><p>Your balance is $0.00.</p>');
    return null;
  },
};

export default site;
