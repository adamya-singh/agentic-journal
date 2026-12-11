// A fake Simplify (simplify.jobs) in the shape the real one has (its profile, Documents and tracker, read through
// OpenClaw's browser, Dec 10-11 2026). /profile leads to /profile/<id>: Edit Personal Info, the name, Job Search
// Status, My Career Hub, Show Profile to Recruiters, the Resume card (the default resume, "Default", "Last uploaded",
// Preview Resume, and "edit", which goes to Documents), Cover Letter, and the profile's sections (the fake's own:
// personal info, education, work authorization, the voluntary demographic answers, job preferences), each a form.
// /documents lists the resumes as tiles ("Default resume", the name, its age and type, "Open resume actions": View,
// Rename, Download, Set as default, which the default one has greyed; there is no Delete). Add opens a menu (New
// Resume, New Cover Letter, New Question Response, Upload); Upload opens the "Upload resume" dialog: "This will replace
// your current uploaded resume", Choose resume (PDF, DOC or DOCX, up to 5 MB), an unticked box "Parse this resume to
// update your profile information", Upload. On the free plan one uploaded resume is kept, so an upload replaces the
// one there and becomes the default. /tracker is the board, its columns empty. Settings holds the notification
// choices. Every change is kept in the state.
// Never seen on the real site (each needs a press that saves): what Upload, Rename and Set as default answer, and what
// the parse box changes. Here each comes back to Documents with a line saying what happened, and a ticked parse
// box rewrites the profile's personal info and education from the resume's text (as its label says it will).
// With its site pack (results/sites/pack) every page wears the real one's looks (./recipes.ts, ./skin.ts).
import { packHosts, pack } from '../pack/index';
import { textOfPdf } from '../pdf';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';
import * as skin from './skin';

export const HOST = 'simplify.jobs';
export const PROFILE_ID = '5c1e9a7d-3b42-4f8e-a6d0-2e7b91c4f3a8';

export const SECTIONS: Record<string, [string, string][]> = {
  personal: [['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['location', 'Location']],
  education: [['school', 'School'], ['degree', 'Degree'], ['major', 'Major'], ['gradDate', 'Graduation date']],
  authorization: [['authorizedUS', 'Are you authorized to work in the US?'], ['needSponsorship', 'Will you now or in the future require sponsorship?']],
  demographics: [['gender', 'Gender'], ['race', 'Race / ethnicity'], ['veteran', 'Veteran status'], ['disability', 'Disability status']],
  preferences: [['status', 'Job Search Status'], ['roles', 'Roles'], ['locations', 'Locations'], ['remote', 'Open to remote'], ['salaryMin', 'Minimum salary'], ['showToRecruiters', 'Show Profile to Recruiters']],
  notifications: [['jobAlerts', 'Email me job alerts'], ['newsletter', 'Simplify newsletter'], ['sms', 'Text message updates']],
};
const TITLES: Record<string, string> = {
  personal: 'Personal Info', education: 'Education', authorization: 'Work Authorization', demographics: 'Voluntary Self-Identification',
  preferences: 'Job Search Status', notifications: 'Notifications',
};
/** Where each section is edited: the profile page, or Settings. */
const PAGE: Record<string, string> = { notifications: '/settings' };
/** The resume types the upload takes, and its size limit (the dialog's "PDF, DOC or DOCX · up to 5 MB"). */
const TYPES = /\.(pdf|docx?)$/i;
const LIMIT = 5 * 1024 * 1024;

export interface SimplifyResume { id: string; name: string; sha256: string; size: number; uploadedAt: string; isDefault: boolean }
export interface SimplifyState {
  profile: Record<string, Record<string, string>>;
  resumes: SimplifyResume[];
  /** Every change made: its section (or "resumes"), what was done, and the fields before and after. */
  changes: { at: string; section: string; act: string; before?: Record<string, string>; after?: Record<string, string>; resume?: string }[];
  nextResume: number;
}

const ago = (iso: string, now: Date) => {
  const days = Math.floor((now.getTime() - Date.parse(iso)) / 864e5);
  return days < 1 ? 'today' : days < 30 ? `${days} day${days > 1 ? 's' : ''} ago` : `${Math.floor(days / 30)} month${days >= 60 ? 's' : ''} ago`;
};
const title = (r: SimplifyResume) => r.name.replace(/\.(pdf|docx?)$/i, '');
const kind = (r: SimplifyResume) => (/\.docx?$/i.test(r.name) ? 'DOCX' : 'PDF');
const fullName = (s: SimplifyState) => `${s.profile.personal?.firstName ?? ''} ${s.profile.personal?.lastName ?? ''}`.trim();
const frame = (s: SimplifyState, page: string): skin.Frame => ({ avatar: skin.avatar(fullName(s) || 'S'), firstName: s.profile.personal?.firstName ?? '', title: `Simplify Jobs | ${page}` });

function layout(page: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Simplify Jobs | ${esc(page)}</title>
<style>body{font-family:Arial,sans-serif;margin:0}header{background:#fff;border-bottom:1px solid #ddd;padding:10px 18px}main{padding:14px 20px;max-width:860px}
section{border:1px solid #ddd;border-radius:8px;padding:10px 14px;margin:12px 0}label{display:block;margin:6px 0}.badge{background:#d8f5e5;padding:2px 6px;border-radius:6px}
[role=dialog]{border:1px solid #999;border-radius:10px;padding:12px 16px;margin:12px 0;background:#fafafa}[role=menu]{list-style:none;padding:4px 8px;border:1px solid #ddd}</style></head>
<body><header><a href="/dashboard" aria-label="Dashboard">Simplify</a> <nav aria-label="Primary" style="display:inline"><a href="/matches">Matches</a> · <a href="/jobs">Jobs</a> · <a href="/autopilot">Autopilot</a> · <a href="/tracker">Tracker</a> · <a href="/documents">Documents</a> · <a href="/services">Services</a></nav> · <a href="/profile">Profile</a> · <a href="/settings">Settings</a></header>
<main>${body}</main></body></html>`;
}

const sectionForm = (s: SimplifyState, key: string, hidden = false) => `<form class="results-form"${hidden ? ' hidden' : ''} method="post" action="/profile/section/${key}">${SECTIONS[key].map(([name, label]) => `<label>${label} <input type="text" name="${name}" value="${esc(s.profile[key]?.[name] ?? '')}"></label>`).join('')}
<button type="submit">Save ${TITLES[key]}</button></form>`;
const PROFILE_SECTIONS = ['personal', 'education', 'authorization', 'demographics', 'preferences'];
const values = (s: SimplifyState, key: string) => `<div class="results-values">${SECTIONS[key].map(([name, label]) => `<p><span>${label}</span> ${esc(s.profile[key]?.[name] || '—')}</p>`).join('')}</div>`;

function profilePage(s: SimplifyState, req: SiteRequest): SiteAnswer {
  const def = s.resumes.find((r) => r.isDefault);
  const work = s.profile.preferences?.roles?.split(',')[0]?.trim();
  const skinned = skin.profilePage({
    ...frame(s, 'My Profile'),
    name: fullName(s),
    headline: s.profile.education ? `Studying ${s.profile.education.major ?? ''} at ${s.profile.education.school ?? ''}`.trim() : work ?? '',
    status: s.profile.preferences?.status ?? 'Actively looking',
    resume: def
      ? { title: title(def), uploaded: new Date(def.uploadedAt).toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }), isDefault: true, preview: `/documents#results-open=preview:${def.id}` }
      : { title: 'No resume yet', uploaded: '', isDefault: false, preview: '/documents' },
    // Each card shows its answers; its edit button opens the form (the real cards open an edit dialog).
    sections: PROFILE_SECTIONS.map((key) => ({ id: key, title: TITLES[key], button: `Edit ${TITLES[key]}`, body: values(s, key) + sectionForm(s, key, true) })),
  });
  if (skinned) return skinned;
  const banner = req.query.get('saved') ? `<p role="status">${esc(req.query.get('saved')!)} saved.</p>` : '';
  const resume = def ? `<p><img alt=""> ${esc(title(def))} <span class="badge">Default</span></p><p>Last uploaded: ${esc(new Date(def.uploadedAt).toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }))}</p>
<p><a href="/documents/${def.id}" role="button">Preview Resume</a></p>` : '<p>No resume yet.</p>';
  return layout('My Profile', `${banner}<a href="#personal" role="button">Edit Personal Info</a>
<h1>${esc(fullName(s))}</h1><p>Job Search Status <a href="#preferences" role="button">${esc(s.profile.preferences?.status ?? 'Actively looking')}</a></p>
<p>Your Simplify profile is used directly to autofill your job applications!</p>
<section aria-label="Resume"><h2>Resume</h2><a href="/documents" role="button" aria-label="edit">edit</a>${resume}</section>
<section aria-label="Cover Letter"><h2>Cover Letter</h2><p>0 cover letters</p></section>
${PROFILE_SECTIONS.map((key) => `<section id="${key}" aria-label="${TITLES[key]}"><h2>${TITLES[key]}</h2><button type="button">Edit ${TITLES[key]}</button>${sectionForm(s, key)}</section>`).join('')}`);
}

const UPLOAD = `<div role="dialog" aria-label="Upload resume"><form method="post" action="/documents/resumes/upload" enctype="multipart/form-data"><h2>Upload resume</h2>
<p>This will replace your current uploaded resume. To unlock unlimited uploaded resumes upgrade to Simplify+</p>
<label>Choose resume <input type="file" name="resume" accept=".doc,.docx,.pdf" aria-label="Choose resume"></label><p>PDF, DOC or DOCX · up to 5 MB</p>
<label><input type="checkbox" name="parse" value="on"> Parse this resume to update your profile information</label>
<button type="submit">Upload</button> <a href="/builder">Build a resume</a> <a href="/documents" aria-label="Close">Close</a></form></div>`;

function documentsPage(s: SimplifyState, req: SiteRequest, banner = req.query.get('done') ?? ''): SiteAnswer {
  const tiles: skin.ResumeTile[] = s.resumes.map((r) => ({ id: r.id, title: title(r), ago: ago(r.uploadedAt, req.now), uploadedAt: r.uploadedAt, isDefault: r.isDefault, thumb: skin.THUMB, src: `/documents/${r.id}` }));
  const skinned = skin.documentsPage(frame(s, 'Documents'), tiles, banner);
  if (skinned) return skinned;
  const open = req.query.get('open');
  const rows = s.resumes.map((r) => `<li>${r.isDefault ? '<span class="badge">Default resume</span> ' : ''}<a href="/documents/${r.id}" aria-label="Open ${esc(title(r))}">${esc(title(r))}</a> ${esc(ago(r.uploadedAt, req.now))} · ${kind(r)}
<details><summary role="button" aria-label="Open resume actions">⋯</summary><ul role="menu"><li><a role="menuitem" href="/documents/${r.id}">View</a></li>
<li><form method="post" action="/documents/resumes/rename"><input type="hidden" name="id" value="${r.id}"><label>Name <input type="text" name="name" value="${esc(title(r))}"></label><button type="submit">Rename</button></form></li>
<li><a role="menuitem" href="/documents/${r.id}">Download</a></li>
<li><form method="post" action="/documents/resumes/default"><input type="hidden" name="id" value="${r.id}"><button type="submit" role="menuitem"${r.isDefault ? ' disabled aria-disabled="true"' : ''}>Set as default</button></form></li></ul></details></li>`).join('');
  return layout('Documents', `${banner ? `<p role="status">${esc(banner)}</p>` : ''}<div role="group" aria-label="Document tools"><label>Search documents <input type="search" placeholder="Search documents"></label>
<p role="tablist"><button type="button" role="tab" aria-selected="true">Resumes</button> <button type="button" role="tab">Cover Letters</button></p>
<details${open === 'add' ? ' open' : ''}><summary role="button" aria-label="Add">Add</summary><ul role="menu"><li><a role="menuitem" href="/builder">New Resume</a></li><li><a role="menuitem" href="/builder">New Cover Letter</a></li>
<li><a role="menuitem" href="/builder">New Question Response</a></li><li><a role="menuitem" href="/documents?open=upload">Upload</a></li></ul></details></div>
${open === 'upload' ? UPLOAD : ''}<ul aria-label="Resumes"><li><a href="/builder">New Resume</a></li>${rows}</ul>`);
}

/** What a ticked parse box does: the resume's name, email, phone, place and school become the profile's. */
function parse(s: SimplifyState, sha256: string, at: string) {
  const text = textOfPdf(sha256);
  if (!text) return;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const read: Record<string, Record<string, string>> = { personal: {}, education: {} };
  const [first, ...last] = (lines[0] ?? '').split(/\s+/);
  if (first) Object.assign(read.personal, { firstName: first, lastName: last.join(' ') });
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(text)?.[0];
  if (email) read.personal.email = email;
  const phone = /\(\d{3}\) \d{3}-\d{4}/.exec(text)?.[0];
  if (phone) read.personal.phone = phone;
  const school = lines.find((l) => /University|College|Institute/.test(l));
  if (school) read.education.school = school.replace(/\s+\S+ \d{4} -+ \S+ \d{4}.*$/, '').trim();
  const degree = lines.find((l) => /^(B\.S\.|B\.A\.|M\.S\.|Bachelor|Master)/.test(l));
  if (degree) read.education.degree = degree;
  const grad = /\b\w{3}\.? \d{4} -+ (\w{3}\.? \d{4})/.exec(school ?? '')?.[1];
  if (grad) read.education.gradDate = grad;
  for (const [key, fields] of Object.entries(read)) {
    if (!Object.keys(fields).length) continue;
    const before = { ...(s.profile[key] ?? {}) };
    s.profile[key] = { ...before, ...fields };
    s.changes.push({ at, section: key, act: 'parse', before, after: s.profile[key] });
  }
}

/** After a change: back to Documents, with a line saying what happened. */
const done = (line: string): SiteAnswer => ({ redirect: `/documents?done=${encodeURIComponent(line)}` });

function act(s: SimplifyState, req: SiteRequest, what: string): SiteAnswer {
  const at = req.now.toISOString();
  if (what === 'upload') {
    const file = req.files.resume ?? Object.values(req.files)[0];
    if (!file) return documentsPage(s, req, 'Choose a resume to upload.');
    if (!TYPES.test(file.name) || file.size > LIMIT) return documentsPage(s, req, `${file.name} was not uploaded: a resume is a PDF, DOC or DOCX of up to 5 MB.`);
    const replaced = s.resumes.filter((r) => r.id.startsWith('r'));
    s.resumes = s.resumes.filter((r) => !r.id.startsWith('r'));
    for (const r of s.resumes) r.isDefault = false;
    const r: SimplifyResume = { id: `r${s.nextResume++}`, name: file.name, sha256: file.sha256, size: file.size, uploadedAt: at, isDefault: true };
    s.resumes.push(r);
    s.changes.push({ at, section: 'resumes', act: 'upload', resume: r.id });
    if (req.form.parse === 'on' || req.form.parse === 'true') parse(s, file.sha256, at);
    return done(`${title(r)} uploaded${replaced.length ? `, replacing ${replaced.map(title).join(', ')}` : ''}. It is your default resume.`);
  }
  const r = s.resumes.find((x) => x.id === req.form.id);
  if (!r) return documentsPage(s, req, 'That resume is gone.');
  if (what === 'default') {
    for (const x of s.resumes) x.isDefault = x === r;
    s.changes.push({ at, section: 'resumes', act: 'default', resume: r.id });
    return done(`${title(r)} is now your default resume.`);
  }
  if (what === 'rename') {
    const name = (req.form.name ?? '').trim();
    if (!name) return documentsPage(s, req, 'A resume needs a name.');
    const before = r.name;
    r.name = `${name}${/\.(pdf|docx?)$/i.exec(r.name)?.[0] ?? ''}`;
    s.changes.push({ at, section: 'resumes', act: 'rename', before: { name: before }, after: { name: r.name }, resume: r.id });
    return done(`Renamed to ${name}.`);
  }
  return null;
}

const site: Site<SimplifyState> = {
  hosts: [...new Set([HOST, 'www.simplify.jobs', ...packHosts('simplify')])],
  empty: () => ({ profile: {}, resumes: [], changes: [], nextResume: 1 }),
  answer(req, s) {
    // The real site's files (stylesheets, fonts, pictures) from the site pack, on their own hosts.
    const file = req.method === 'GET' || req.method === 'HEAD' ? pack('simplify')?.asset(req.host, req.path) : null;
    if (file) return file;
    if (req.host !== HOST && req.host !== 'www.simplify.jobs') return { status: 404, html: '' };
    const path = req.path.replace(/\/+$/, '') || '/';
    if (path === '/favicon.ico') return { status: 204, html: '' };
    if (path === '/' || path === '/profile') return { redirect: `/profile/${PROFILE_ID}` };
    if (path === `/profile/${PROFILE_ID}`) return profilePage(s, req);
    if (path === '/documents') return documentsPage(s, req);
    const resume = /^\/documents\/resumes\/(upload|default|rename)$/.exec(path);
    if (resume && req.method === 'POST') return act(s, req, resume[1]);
    const view = /^\/documents\/(r\d+|[a-z]\w*)$/.exec(path);
    if (view) {
      const r = s.resumes.find((x) => x.id === view[1]);
      if (!r) return null;
      const text = textOfPdf(r.sha256);
      return layout(title(r), `<h1>${esc(r.name)}</h1><p>${r.isDefault ? 'Default resume' : 'Not the default'} · uploaded ${esc(r.uploadedAt)}</p>
<h2>Preview</h2><pre class="parsed">${text ? esc(text) : 'We could not read this resume.'}</pre>`);
    }
    if (path === '/settings') return layout('Settings', `<h1>Settings</h1><section aria-label="${TITLES.notifications}"><h2>${TITLES.notifications}</h2>${sectionForm(s, 'notifications').replace('/profile/section/notifications', '/settings/notifications')}</section>`);
    const section = /^\/(?:profile\/section|settings)\/(\w+)$/.exec(path);
    if (section && SECTIONS[section[1]] && req.method === 'POST') {
      const key = section[1];
      const before = { ...(s.profile[key] ?? {}) };
      const after = { ...before };
      for (const [name] of SECTIONS[key]) if (typeof req.form[name] === 'string') after[name] = req.form[name];
      s.profile[key] = after;
      s.changes.push({ at: req.now.toISOString(), section: key, act: 'save', before, after });
      return PAGE[key] ? layout('Settings', `<p role="status">${TITLES[key]} saved.</p>`) : { redirect: `/profile/${PROFILE_ID}?saved=${encodeURIComponent(TITLES[key])}#${key}` };
    }
    if (path === '/tracker') return skin.trackerPage(frame(s, 'Applications')) ?? layout('Applications', '<h1>Tracker</h1><p role="tablist"><button role="tab" aria-selected="true">Active</button> <button role="tab">Archived</button></p><p>No applications yet.</p>');
    if (['/jobs', '/matches', '/dashboard', '/tracker/inbox', '/autopilot', '/services', '/builder'].includes(path)) return layout('Simplify', `<h1>${esc(path.slice(1))}</h1><p>Nothing here for this test.</p>`);
    return null;
  },
};

export default site;
