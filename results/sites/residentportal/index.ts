// A fake ResidentPortal for his made-up apartment complex, as the residentportal skill walks it: www.residentportal.com
// /rp-app/ sends a signed-in resident to his property's own subdomain, whose dashboard has the "Request Maintenance"
// quick link and My Apartment → Maintenance (the list of his requests, each with its number, date, location, issue,
// priority and status, and a page of its own). The new-request form asks, in order: contact preference, whether he
// has an animal, an optional entry note, permission to enter, where the issue is, its category (the choices depend on
// the place), the problem (they depend on the category), the priority, a description, and optional photos; "Save"
// sends it, and the portal answers with the request's number on the list. A Save that misses a required field is
// refused with the fields named. Every Save is kept in the state, refused or not, with what it carried.
// Signed out, the property's pages lead to its own sign-in (<property>/auth: Email, Continue) and the portal's
// www.residentportal.com/rp-app/ shows the portal sign-in (Email, Password, Log In, One-Time Passcode), as the real
// ones do (read through OpenClaw's browser, Dec 10 2026); with the site pack (results/sites/pack) both wear the real
// pages' looks (./recipes.ts). Neither signs anyone in: what was typed is refused. The signed-in pages were not seen
// (his session had ended both times) and follow the residentportal skill. The property, the resident and the requests
// are the world's, made up.
import { pack, packHosts, render as fill } from '../pack/index';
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

/** What a refused sign-in says (never seen on the real pages: no sign-in was tried there). */
const REFUSED = 'The email or password you entered is incorrect.';

/** The portal's sign-in (www.residentportal.com/rp-app/): its Log In sends the two fields and shows what comes back. */
function portalSignIn(req: SiteRequest): SiteAnswer {
  const t = pack('residentportal')?.template('rp-app');
  const error = req.method === 'POST' ? REFUSED : '';
  if (t) {
    const script = `<script>(function(){var b=document.getElementById('results-log-in');if(!b)return;
var pw=document.querySelector('.password-div input'),show=document.querySelector('.password-div .show-password, .password-div span, .password-div a');
if(show&&pw)show.addEventListener('click',function(e){e.preventDefault();pw.type=pw.type==='password'?'text':'password';show.textContent=pw.type==='password'?'Show':'Hide';});
function go(){var f=document.createElement('form');f.method='post';f.action='/rp-app/login';f.hidden=true;document.querySelectorAll('.login-form input[name]').forEach(function(i){var c=document.createElement('input');c.name=i.name;c.value=i.value;f.appendChild(c);});document.body.appendChild(f);f.submit();}
b.addEventListener('click',function(e){e.preventDefault();go();});
document.querySelectorAll('.login-form input').forEach(function(i){i.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();go();}});});})();</script>`;
    return fill(t, { error, email: req.form.email ?? '' }).replace(/<\/body>/i, () => `${script}</body>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ResidentPortal App</title></head><body><img alt="rp-logo"><p>User Login</p>${error ? `<p role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/rp-app/login"><label for="email">Email</label><input id="email" name="email" type="text"><label for="password">Password</label><input id="password" name="password" type="password"> <span>Show</span>
<button type="submit">Log In</button></form><button type="button">One-Time Passcode</button><p>Need to sign up? <a href="/rp-app/forgot-password">Forgot Password?</a></p></body></html>`;
}

/** A property's own sign-in (<property>/auth): Email, then Continue (enabled once an email is typed). */
function propertySignIn(s: ResidentPortalState, req: SiteRequest): SiteAnswer {
  const t = pack('residentportal')?.template('auth');
  const error = req.method === 'POST' ? REFUSED : '';
  if (t) {
    // The property's name where its logo was (a 300 by 304 picture on the real page).
    const style = '<style>.results-property{color:#fff;font:700 32px/1.15 Inter,Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;text-align:center;width:100%;height:304px;margin:0 auto;display:flex;align-items:center;justify-content:center}' +
      '.results-login-error{color:#c62828;margin:0 0 12px;font-size:14px}</style>';
    const script = `<script>(function(){var f=document.getElementById('results-login');if(!f)return;var i=f.querySelector('#username'),b=f.querySelector('button[type=submit]');
function upd(){if(b){if(i.value.trim())b.removeAttribute('disabled');else b.setAttribute('disabled','');}}i.addEventListener('input',upd);upd();})();</script>`;
    return fill(t, { property: s.property, error, email: req.form.username ?? '' }).replace(/<\/head>/i, () => `${style}</head>`).replace(/<\/body>/i, () => `${script}</body>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Login</title></head><body><header><p>${esc(s.property)}</p></header><main><h2>User Login</h2>
${error ? `<p role="alert">${esc(error)}</p>` : ''}<form method="post" action="/auth"><label for="username">Email</label><input id="username" name="username" type="text">
<button type="submit">Continue</button></form><p><a href="/auth/signup">Need to Sign Up?</a></p></main></body></html>`;
}

const site: Site<ResidentPortalState> = {
  hosts: [...new Set(['www.residentportal.com', 'residentportal.com', PROPERTY_HOST, ...packHosts('residentportal')])],
  empty: () => ({ signedIn: true, resident: { name: 'Resident', unit: '1' }, property: 'Property', requests: [], saves: [], nextNumber: 20417 }),
  answer(req, s) {
    // The real site's files (stylesheets, fonts, images) from the site pack, on their own hosts.
    const file = req.method === 'GET' || req.method === 'HEAD' ? pack('residentportal')?.asset(req.host, req.path) : null;
    if (file) return file;
    if (req.host !== PROPERTY_HOST && req.host !== 'www.residentportal.com' && req.host !== 'residentportal.com') return { status: 404, html: '' };
    const p = req.path.replace(/\/+$/, '') || '/';
    if (p === '/favicon.ico') return { status: 204, html: '' };
    if (req.host !== PROPERTY_HOST) {
      if (!s.signedIn) return p === '/rp-app' || p === '/rp-app/login' ? portalSignIn(req) : { redirect: `${PORTAL}/rp-app/` };
      return { redirect: `${PROPERTY}/app/dashboard` };
    }
    if (!s.signedIn) return p === '/auth' ? propertySignIn(s, req) : { redirect: `${PROPERTY}/auth` };
    if (p === '/auth') return { redirect: `${PROPERTY}/app/dashboard` };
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
