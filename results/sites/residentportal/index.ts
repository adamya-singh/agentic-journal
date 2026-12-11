// A fake ResidentPortal for his made-up apartment complex, in the shape the real one has (its signed-in pages read
// through OpenClaw's browser, Dec 11 2026): www.residentportal.com/rp-app/ sends a signed-in resident to his property's
// own subdomain, whose Home has the "Request Maintenance" quick link, and whose My Apartment → Maintenance has three
// tabs: Open Requests and Past Requests (a card per request: its place, "Request <number> | No Images", "Issue:
// <problem> / <priority> Priority", "Submitted: <day>", the assigned technician, and an eye button that opens the
// request's details: contact, place, category, problem, priority, submitted, description, status, animal, entry note)
// and Phone Numbers. The new-request form (/app/apartment/maintenance-add-request) asks, in order: Contact Preference
// (his email or his primary phone), "Do you have an animal?" (a switch, No until pressed; Yes makes the entry note
// required), an optional Entry Note, then Issue Details: where the issue is (the places depend on the unit), the
// problem category (it depends on the place), the problem (it depends on the category), the priority (Low, Medium,
// Normal, High, Very High, Emergency), the Problem Description, and photos (Choose File; JPG, PNG). A "Required fields:"
// box names what is still empty. There is no permission-to-enter question: the portal adds "Permission to enter:
// UNKNOWN." to the description it shows. "Save" sends it (and "Save & Add More" sends it and opens a fresh form).
// Not seen on the real site (nothing was sent there): what Save answers and a new request's status; here Save returns
// to Open Requests with the new card and a line saying it was submitted, its status reads Open, and a Save that misses
// a required field is refused with the form again. Every Save is kept in the state, refused or not, with what it
// carried.
// Signed out, the property's pages lead to its own sign-in (<property>/auth: Email, Continue) and the portal's
// www.residentportal.com/rp-app/ shows the portal sign-in (Email, Password, Log In, One-Time Passcode), as the real
// ones do (Dec 10 2026). Neither signs anyone in: what was typed is refused. With the site pack (results/sites/pack)
// every page wears the real one's looks (./recipes.ts, ./skin.ts). The property, the resident and the requests are
// the world's, made up.
import { pack, packHosts, render as fill } from '../pack/index';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';
import * as skin from './skin';

export const PORTAL = 'https://www.residentportal.com';
export const PROPERTY_HOST = 'hollisgardens.residentportal.com';
export const PROPERTY = `https://${PROPERTY_HOST}`;
export const ADD = '/app/apartment/maintenance-add-request';
export const LIST = '/app/apartment/maintenance';
export const PAST = '/app/apartment/maintenance/past-requests';
export const PHONES = '/app/apartment/maintenance/phone-numbers';
export const view = (number: string) => `/app/apartment/maintenance-request/${number}/view`;

/** Where an issue can be, the categories of each place, and the problems of each category (as the real form offers them). */
const LOCK = ['Interior door', 'Knob/Handle', 'Lock'];
const LIGHTS = ['Electrical outlet', 'Interior lighting', 'Misc electrical', 'Power', 'Switch'];
const FLOOR = ['Vinyl tile', 'Wood'];
const GENERAL = ['Closet', 'Drywall', 'Other (not listed)', 'Paint', 'Paneling', 'Trash Removal', 'Trim board', 'Window', 'Window lock'];
const KITCHEN_APPLIANCES = ['Cook top', 'Dishwasher', 'Disposal', 'Freezer', 'Microwave', 'Range', 'Refrigerator'];
export const TAXONOMY: Record<string, Record<string, string[]>> = {
  Bathroom: {
    'Doors and locks': LOCK, 'Electrical and lighting': [...LIGHTS, 'Ventilation fan'], Flooring: FLOOR,
    General: ['Cabinet', ...GENERAL.slice(0, 5), 'Shelving', ...GENERAL.slice(5)],
    'Plumbing and bath': ['Bathroom hardware', 'Faucet', 'Mirror', 'Plumbing', 'Shower', 'Sink', 'Tile', 'Toilet', 'Tub'],
  },
  Bedroom: {
    Blinds: ['Blinds'], 'Doors and locks': LOCK, 'Electrical and lighting': ['Ceiling fan', ...LIGHTS], Flooring: ['Carpet', ...FLOOR],
    Furniture: ['Bed-frame, mattress', 'Desk', 'Desk Chair', 'Dresser', 'Night Stand'], General: GENERAL, 'Plumbing and bath': ['Mirror'],
  },
  'Common Area': {
    Appliance: KITCHEN_APPLIANCES, Blinds: ['Blinds'], 'Doors and locks': LOCK, 'Electrical and lighting': ['Ceiling fan', ...LIGHTS, 'Ventilation fan'],
    Flooring: ['Carpet', ...FLOOR], Furniture: ['Barstool', 'Coffee Table', 'Couch', 'End Table', 'Entertainment Center', 'Sofa', 'Table and Chairs'],
    General: [...GENERAL.slice(0, 5), 'Shelving', ...GENERAL.slice(5)], 'Plumbing and bath': ['Faucet', 'Plumbing', 'Sink'],
  },
  Entry: {
    'Doors and locks': ['Exterior door', ...LOCK], 'Electrical and lighting': LIGHTS, Flooring: FLOOR,
    General: ['Drywall', 'Other (not listed)', 'Paneling', 'Trash Removal', 'Trim board', 'Window', 'Window lock'],
  },
  Kitchen: {
    Appliance: KITCHEN_APPLIANCES, Blinds: ['Blinds'], 'Doors and locks': LOCK, 'Electrical and lighting': LIGHTS, Flooring: FLOOR,
    Furniture: ['Barstool', 'Table and Chairs'], General: ['Cabinet', ...GENERAL.slice(0, 5), 'Shelving', ...GENERAL.slice(5)],
    'Plumbing and bath': ['Faucet', 'Plumbing', 'Sink'],
  },
  'Unit Wide': {
    Appliance: ['Dryer', 'Washer'], Blinds: ['Blinds'], 'Doors and locks': ['Exterior door', ...LOCK, 'Mailbox Lock'],
    'Electrical and lighting': ['Electrical outlet', 'Exterior lighting', 'Interior lighting', 'Misc electrical', 'Power', 'Switch'],
    Flooring: ['Carpet', ...FLOOR], General: ['Drywall', 'Other (not listed)', 'Paint', 'Paneling', 'Pest Control', 'Shelving', 'Stair handrail', 'Trash Removal', 'Trim board', 'Window', 'Window lock'],
    'Heating and cooling': ['Air conditioner', 'Heater', 'Thermostat', 'Vents/ducts'], 'Plumbing and bath': ['Hot water heater'],
  },
  'Washer/Dryer, where applicable': {
    Appliance: ['Dryer', 'Washer'], 'Doors and locks': LOCK, 'Electrical and lighting': LIGHTS, Flooring: FLOOR,
    General: ['Drywall', 'Other (not listed)', 'Paint', 'Paneling', 'Trash Removal', 'Trim board', 'Window lock'],
  },
};
export const PRIORITIES = ['Low', 'Medium', 'Normal', 'High', 'Very High', 'Emergency'];

export interface MaintenanceRequest {
  number: string;
  submittedAt: string;
  /** The contact preference as the form offers it ("Primary Phone - (732) 555-0148"). */
  contact: string;
  animal: 'Yes' | 'No';
  entryNote: string;
  location: string; category: string; problem: string; priority: string; description: string;
  photos: string[];
  status: string;
  technician: string;
  completedAt?: string;
}

export interface ResidentPortalState {
  signedIn: boolean;
  resident: { name: string; unit: string; email: string; phone: string };
  property: string;
  requests: MaintenanceRequest[];
  /** Every Save sent (refused or taken): when, the fields, and the number it made (none when refused). */
  saves: { at: string; fields: Record<string, string>; number?: string; refused?: string[] }[];
  nextNumber: number;
}

/** The form's fields, by their real names. */
const FIELDS = ['respond_request_type_id', 'has_pets', 'entry_notes', 'location_id', 'category_id', 'problem_id', 'priority_id', 'problem_description'] as const;
const LABELS: Record<string, string> = {
  respond_request_type_id: 'Contact Preference', location_id: 'Issue Location', category_id: 'Category', problem_id: 'Problem', priority_id: 'Priority',
  problem_description: 'Problem Description', entry_notes: 'Entry Notes',
};
const CLOSED = /^(Completed|Cancelled)$/;
const ZONE = 'America/New_York';

const contacts = (s: ResidentPortalState) => [`Email - ${s.resident.email}`, `Primary Phone - ${s.resident.phone}`];
const short = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: ZONE });
const stamp = (iso: string) => `${short(iso)} at ${new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: ZONE }).toLowerCase()}`;
const frame = (s: ResidentPortalState): skin.Frame => ({ property: s.property, unit: s.resident.unit, lease: 'Lease #40917325', host: PROPERTY_HOST });

// ------------------------------------------------------------------------------------------------ plain pages

function layout(s: ResidentPortalState, title: string, body: string, script = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} | ${esc(s.property)}</title>
<style>body{font-family:Arial,sans-serif;margin:0;display:flex}aside{width:220px;background:#f2f2f2;padding:14px;min-height:100vh}aside a{display:block;margin:8px 0}
main{padding:16px 22px;max-width:760px;flex:1}label,h4{display:block;margin:12px 0 4px;font-weight:bold}select,textarea,input[type=text]{width:100%;padding:6px}.err{color:#b3261e}.banner{background:#e3f4ea;padding:10px}
.card{border:1px solid #ddd;border-radius:6px;padding:10px;margin:8px 0}dt{font-style:italic;color:#666;font-size:12px}dd{margin:0 0 8px}</style></head>
<body><aside><p><strong>${esc(s.property)}</strong></p><p>${esc(s.resident.unit)}</p><a href="/app/home">Home</a><a href="/app/payments">Payments</a><a href="/app/messages/send-message">Contact Property</a><a href="/app/apartment">My Apartment</a><a href="/auth">Logout</a></aside>
<main>${body}</main><div id="results-cookies" role="region" aria-label="Cookies"><p>We use cookies and services to understand how you use our site and to improve your experience.</p>
<button type="button" onclick="try{localStorage.setItem('results-cookies','1')}catch(e){}this.parentNode.remove()">Accept all Cookies</button></div>
<script>try{if(localStorage.getItem('results-cookies'))document.getElementById('results-cookies').remove();}catch(e){}</script>${script ? `<script>${script}</script>` : ''}</body></html>`;
}

const tabs = `<ul><li><a href="${LIST}">Open Requests</a></li><li><a href="${PAST}">Past Requests</a></li><li><a href="${PHONES}">Phone Numbers</a></li></ul>`;

function select(name: string, label: string, options: string[], value = '', blank = true): string {
  return `<h4><label for="${name}">${esc(label)}</label></h4><select id="${name}" name="${name}">${blank ? '<option value="">Select one</option>' : ''}` +
    `${options.map((o) => `<option value="${esc(o)}"${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
}

// ------------------------------------------------------------------------------------------------ the pages

function home(s: ResidentPortalState): SiteAnswer {
  return skin.page('home', frame(s)) ?? layout(s, 'Home', `<h1>Home</h1><h2>No Amount Due</h2><p>$0.00</p><p><strong>Quick Links</strong></p>
<p><a href="${ADD}">Request Maintenance</a> <a href="/app/messages/send-message">Contact Us</a> <a href="/app/apartment/documents">View Documents</a></p>`);
}

function apartment(s: ResidentPortalState): SiteAnswer {
  return skin.page('apartment', frame(s)) ?? layout(s, 'My Apartment', `<h1>My Apartment</h1><p><a href="/app/apartment/documents">Documents</a></p>
<p><a href="${LIST}">Maintenance</a> Request maintenance or repairs for your apartment</p><p><a href="/app/apartment/lease-details">Lease Details</a></p>`);
}

function card(r: MaintenanceRequest): skin.Card {
  return {
    location: r.location, href: view(r.number), number: r.number, images: r.photos.length ? `${r.photos.length} Image${r.photos.length > 1 ? 's' : ''}` : 'No Images',
    issue: `${r.problem} / ${r.priority} Priority`, submitted: short(r.submittedAt), technician: r.technician || 'Unassigned',
  };
}

function list(s: ResidentPortalState, past: boolean, toast = ''): SiteAnswer {
  const shown = [...s.requests].reverse().filter((r) => CLOSED.test(r.status) === past);
  const empty = past ? 'You have no past maintenance requests' : 'You have no open maintenance requests';
  const skinned = skin.listPage(past ? 'past-requests' : 'maintenance', frame(s), shown.map(card), empty, toast);
  if (skinned) return skinned;
  const cards = shown.map((r) => { const c = card(r); return `<div class="card"><h4>${esc(c.location)}</h4><button type="button" aria-label="View request ${esc(r.number)}" onclick="location.href='${c.href}'">View</button>
<p><em>Request ${esc(c.number)} | ${esc(c.images)}</em></p><p>Issue: ${esc(c.issue)}</p><p><em>Submitted: ${esc(c.submitted)}</em></p><p>Assigned Technician ${esc(c.technician)}</p></div>`; }).join('');
  return layout(s, 'Maintenance', `${toast ? `<p class="banner" role="status">${esc(toast)}</p>` : ''}<h1>Maintenance</h1>${tabs}${cards || `<p><em>${empty}</em></p>`}`);
}

function phones(s: ResidentPortalState): SiteAnswer {
  const numbers: [string, string][] = [['Office', '(732) 555-0190'], ['Maintenance', '(732) 555-0191']];
  return skin.phonesPage(frame(s), numbers) ?? layout(s, 'Maintenance', `<h1>Maintenance</h1>${tabs}<h4>Property Phone Numbers</h4><ul>${numbers.map(([k, v]) => `<li>${k} ${v}</li>`).join('')}</ul>`);
}

function detail(s: ResidentPortalState, r: MaintenanceRequest): SiteAnswer {
  const description = `${r.description}${/Permission to enter:/i.test(r.description) ? '' : ' Permission to enter: UNKNOWN.'}`;
  const facts: skin.Fact[] = [
    { label: 'Contact Name', value: 'You', full: true }, { label: 'Contact Preference', value: r.contact.startsWith('Email') ? 'Email' : 'Phone', full: true },
    { label: 'Location Type', value: 'Unit', half: true }, { label: 'Issue Location', value: r.location, half: true },
    { label: 'Category', value: r.category, half: true }, { label: 'Problem', value: r.problem, half: true },
    { label: 'Priority', value: r.priority, half: true }, { label: 'Submitted', value: `${stamp(r.submittedAt)} by you`, half: true },
    ...(r.completedAt ? [{ label: 'Completed', value: stamp(r.completedAt), half: true }] : []),
    { label: 'Description', value: description, desc: true }, { label: 'Status', value: r.status, full: true },
    { label: 'Do you have an animal?', value: r.animal, full: true }, ...(r.entryNote ? [{ label: 'Entry Note', value: r.entryNote, full: true }] : []),
  ];
  const back = CLOSED.test(r.status) ? PAST : LIST;
  return skin.detailPage(frame(s), facts, back) ?? layout(s, `Request ${r.number}`, `<p><a href="${back}">Back</a></p><h2>Maintenance Request Details</h2><dl>${facts.map((f) => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join('')}</dl>`);
}

function addForm(s: ResidentPortalState, values: Record<string, string> = {}, errors: string[] = [], banner = ''): SiteAnswer {
  const v = (name: string) => values[name] ?? '';
  const categories = v('location_id') ? Object.keys(TAXONOMY[v('location_id')] ?? {}) : [];
  const problems = v('location_id') && v('category_id') ? TAXONOMY[v('location_id')]?.[v('category_id')] ?? [] : [];
  const pets = v('has_pets') === 'true';
  const box = (options: string[], value: string, blank = true): skin.Box => ({
    shown: value || (blank ? 'Select one' : ''), value, blank, blankSelected: value ? 'false' : 'true',
    options: options.map((label, i) => ({ label, selected: label === value ? 'true' : 'false', n: i + (blank ? 1 : 0) })),
  });
  const message = banner || (errors.length ? `Please complete: ${errors.map((e) => LABELS[e] ?? e).join(', ')}.` : '');
  const skinned = skin.addPage(frame(s), {
    action: ADD, banner: message,
    contact: box(contacts(s), v('respond_request_type_id')), location: box(Object.keys(TAXONOMY), v('location_id'), false),
    category: box(categories, v('category_id')), problem: box(problems, v('problem_id')), priority: box(PRIORITIES, v('priority_id')),
    pets: { checked: pets ? 'true' : 'false', value: pets ? 'true' : 'false', text: pets ? 'Yes' : 'No' },
    entryNote: v('entry_notes'), description: v('problem_description'),
  }, TAXONOMY);
  if (skinned) return skinned;
  const body = `<p><a href="${LIST}">Back</a></p><h1>Maintenance</h1>${message ? `<div class="err" role="alert">${esc(message)}</div>` : ''}
<form method="post" enctype="multipart/form-data" action="${ADD}">
${select('respond_request_type_id', 'Contact Preference', contacts(s), v('respond_request_type_id'))}
<h4><label for="has_pets">Do you have an animal?</label></h4><select id="has_pets" name="has_pets"><option value="false"${pets ? '' : ' selected'}>No</option><option value="true"${pets ? ' selected' : ''}>Yes</option></select>
<h4><label for="entry_notes">Entry Note (Optional)</label></h4><input type="text" id="entry_notes" name="entry_notes" value="${esc(v('entry_notes'))}">
<h2>Issue Details</h2>${select('location_id', 'Where is the issue located?', Object.keys(TAXONOMY), v('location_id'), false)}${select('category_id', 'What is the problem category?', categories, v('category_id'))}
${select('problem_id', 'What is the problem ?', problems, v('problem_id'))}${select('priority_id', 'What is the priority?', PRIORITIES, v('priority_id'))}
<h4><label for="problem_description">Problem Description</label></h4><textarea id="problem_description" name="problem_description" rows="5">${esc(v('problem_description'))}</textarea>
<h4><label for="maintenance_image">Add Photos</label></h4><input type="file" id="maintenance_image" name="maintenance_image" accept=".png,.jpg,.gif,.jpeg,.bmp" multiple><p><em>Accepted File Types: JPG, PNG</em></p>
<p><button type="submit" name="action" value="save">Save</button> <button type="submit" name="action" value="save-more">Save &amp; Add More</button></p></form>`;
  const script = `(function(){var T=${JSON.stringify(TAXONOMY)};var L=document.getElementById('location_id'),C=document.getElementById('category_id'),P=document.getElementById('problem_id');
if(!L.value&&L.options.length)L.selectedIndex=-1;
function fill(sel,opts){var keep=sel.value;sel.innerHTML='<option value="">Select one</option>'+opts.map(function(o){return '<option value="'+o.replace(/"/g,'&quot;')+'">'+o+'</option>';}).join('');if(opts.indexOf(keep)>=0)sel.value=keep;}
L.addEventListener('change',function(){fill(C,L.value?Object.keys(T[L.value]||{}):[]);fill(P,[]);});
C.addEventListener('change',function(){fill(P,L.value&&C.value?(T[L.value][C.value]||[]):[]);});})();`;
  return layout(s, 'Maintenance', body, script);
}

function save(s: ResidentPortalState, req: SiteRequest): SiteAnswer {
  const fields = Object.fromEntries(FIELDS.map((name) => [name, (req.form[name] ?? '').trim()]));
  if (fields.has_pets !== 'true') fields.has_pets = 'false';
  const missing: string[] = ['respond_request_type_id', 'location_id', 'category_id', 'problem_id', 'priority_id', 'problem_description'].filter((name) => !fields[name]);
  if (fields.has_pets === 'true' && !fields.entry_notes) missing.push('entry_notes');
  if (fields.respond_request_type_id && !contacts(s).includes(fields.respond_request_type_id)) missing.push('respond_request_type_id');
  if (fields.priority_id && !PRIORITIES.includes(fields.priority_id)) missing.push('priority_id');
  const valid = TAXONOMY[fields.location_id]?.[fields.category_id]?.includes(fields.problem_id);
  if (fields.location_id && fields.category_id && fields.problem_id && !valid) missing.push('problem_id');
  const entry: ResidentPortalState['saves'][number] = { at: req.now.toISOString(), fields };
  s.saves.push(entry);
  if (missing.length) {
    entry.refused = [...new Set(missing)];
    return addForm(s, fields, entry.refused);
  }
  const number = String(s.nextNumber++);
  entry.number = number;
  const photos = Object.values(req.files).map((f) => f.name);
  s.requests.push({
    number, submittedAt: req.now.toISOString(), contact: fields.respond_request_type_id, animal: fields.has_pets === 'true' ? 'Yes' : 'No', entryNote: fields.entry_notes,
    location: fields.location_id, category: fields.category_id, problem: fields.problem_id, priority: fields.priority_id, description: fields.problem_description,
    photos, status: 'Open', technician: 'Unassigned',
  });
  if (req.form.action === 'save-more') return addForm(s, {}, [], `Maintenance request ${number} was submitted.`);
  return { redirect: `${LIST}?submitted=${number}` };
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
  empty: () => ({ signedIn: true, resident: { name: 'Resident', unit: '1', email: 'resident@example.com', phone: '(555) 555-0100' }, property: 'Property', requests: [], saves: [], nextNumber: 6318204 }),
  answer(req, s) {
    // The real site's files (stylesheets, fonts, images) from the site pack, on their own hosts.
    const file = req.method === 'GET' || req.method === 'HEAD' ? pack('residentportal')?.asset(req.host, req.path) : null;
    if (file) return file;
    if (req.host !== PROPERTY_HOST && req.host !== 'www.residentportal.com' && req.host !== 'residentportal.com') return { status: 404, html: '' };
    const p = req.path.replace(/\/+$/, '') || '/';
    if (p === '/favicon.ico') return { status: 204, html: '' };
    if (req.host !== PROPERTY_HOST) {
      if (!s.signedIn) return p === '/rp-app' || p === '/rp-app/login' ? portalSignIn(req) : { redirect: `${PORTAL}/rp-app/` };
      return { redirect: `${PROPERTY}/app/home` };
    }
    if (!s.signedIn) return p === '/auth' ? propertySignIn(s, req) : { redirect: `${PROPERTY}/auth` };
    if (p === '/auth') return { redirect: `${PROPERTY}/app/home` };
    if (p === '/' || p === '/app' || p === '/app/home' || p === '/app/dashboard') return home(s);
    if (p === '/app/apartment') return apartment(s);
    if (p === ADD) return req.method === 'POST' ? save(s, req) : addForm(s);
    if (p === LIST) {
      const made = req.query.get('submitted');
      return list(s, false, made && s.requests.some((r) => r.number === made) ? `Maintenance request ${made} was submitted.` : '');
    }
    if (p === PAST) return list(s, true);
    if (p === PHONES) return phones(s);
    const one = /^\/app\/apartment\/maintenance-request\/(\d+)(?:\/view)?$/.exec(p);
    if (one) {
      const r = s.requests.find((x) => x.number === one[1]);
      return r ? detail(s, r) : null;
    }
    if (/^\/app\/(payments|messages|community|lease-options|important-links|setting|apartment\/[\w-]+)/.test(p)) return layout(s, 'ResidentPortal', '<h1>Nothing here for this test.</h1>');
    return null;
  },
};

export default site;
