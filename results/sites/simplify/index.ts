// A fake Simplify (simplify.jobs) in the shape the real one has (its profile and documents pages, seen through
// OpenClaw's browser, Dec 10 2026): /profile leads to /profile/<id>, with Edit Personal Info, Job Search Status, Show
// Profile to Recruiters, the Resume card (the default resume, "Last uploaded", Preview Resume, and "edit", which goes
// to Documents), Work Experience, Education, Portfolio & Links and the autofill information (work authorization and
// the voluntary demographic answers). /documents lists the resumes: "Default resume", each one's name, age and type,
// its actions (Set as default, Delete), and Add, which uploads one. On the free plan only one uploaded resume is
// kept, so an upload replaces the one there and becomes the default (the real page says "You can still only save 1
// custom uploaded resume at a time"). Settings holds the notification choices. Every change is kept in the state.
// Not seen on the real site (they need a click that opens a dialog or saves): the upload dialog itself and the edit
// forms; they are plain forms here with the real section names.
import { textOfPdf } from '../pdf';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';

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

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Simplify Jobs | ${esc(title)}</title>
<style>body{font-family:Arial,sans-serif;margin:0}header{background:#fff;border-bottom:1px solid #ddd;padding:10px 18px}main{padding:14px 20px;max-width:860px}
section{border:1px solid #ddd;border-radius:8px;padding:10px 14px;margin:12px 0}label{display:block;margin:6px 0}.badge{background:#d8f5e5;padding:2px 6px;border-radius:6px}</style></head>
<body><header><a href="/dashboard" aria-label="Dashboard">Simplify</a> · <a href="/tracker/inbox" aria-label="Inbox">Inbox</a> · <a href="/matches">Matches</a> · <a href="/jobs">Jobs</a> · <a href="/tracker">Tracker</a> · <a href="/documents">Documents</a> · <a href="/profile">Profile</a> · <a href="/settings">Settings</a></header>
<main>${body}</main></body></html>`;
}

const sectionForm = (s: SimplifyState, key: string) => `<section aria-label="${TITLES[key]}"><h2>${TITLES[key]}</h2>
<form method="post" action="/profile/section/${key}">${SECTIONS[key].map(([name, label]) => `<label>${label} <input type="text" name="${name}" value="${esc(s.profile[key]?.[name] ?? '')}"></label>`).join('')}
<button type="submit">Save ${TITLES[key]}</button></form></section>`;

function profilePage(s: SimplifyState, _req: SiteRequest, banner = ''): SiteAnswer {
  const p = s.profile.personal ?? {};
  const def = s.resumes.find((r) => r.isDefault);
  const resume = def ? `<p><img alt=""> ${esc(def.name.replace(/\.pdf$/i, ''))} <span class="badge">Default</span></p><p>Last uploaded: ${esc(new Date(def.uploadedAt).toLocaleString('en-US'))}</p>
<p><a href="/documents/${def.id}" role="button">Preview Resume</a></p>` : '<p>No resume yet.</p>';
  return layout('My Profile', `${banner ? `<p role="status">${esc(banner)}</p>` : ''}<a href="#personal" role="button">Edit Personal Info</a>
<h1>${esc(`${p.firstName ?? ''} ${p.lastName ?? ''}`.trim())}</h1><p>Job Search Status <a href="#preferences" role="button">${esc(s.profile.preferences?.status ?? 'Actively looking')}</a></p>
<p>Your Simplify profile is used directly to autofill your job applications!</p>
<section aria-label="Resume"><h2>Resume</h2><a href="/documents" role="button" aria-label="edit">edit</a>${resume}</section>
<section aria-label="Cover Letter"><h2>Cover Letter</h2><p>0 cover letters</p></section>
<div id="personal">${sectionForm(s, 'personal')}</div>${sectionForm(s, 'education')}
<h2>Edit autofill information</h2>${sectionForm(s, 'authorization')}${sectionForm(s, 'demographics')}<div id="preferences">${sectionForm(s, 'preferences')}</div>
<nav aria-label="Quick navigation"><a href="/matches">Matches</a> <a href="/jobs">Jobs</a> <a href="/tracker">Tracker</a> <a href="/profile">Profile</a></nav>`);
}

function documentsPage(s: SimplifyState, req: SiteRequest, banner = ''): SiteAnswer {
  const rows = s.resumes.map((r) => `<li>${r.isDefault ? '<span class="badge">Default resume</span> ' : ''}<a href="/documents/${r.id}" aria-label="Open ${esc(r.name.replace(/\.pdf$/i, ''))}">${esc(r.name.replace(/\.pdf$/i, ''))}</a> ${esc(ago(r.uploadedAt, req.now))} · PDF
<details><summary role="button" aria-label="Open resume actions">⋯</summary>
${r.isDefault ? '' : `<form method="post" action="/documents/resumes/default"><input type="hidden" name="id" value="${r.id}"><button type="submit">Set as default<span style="position:absolute;left:-9999px"> (${esc(r.name)}, added ${esc(r.uploadedAt.slice(0, 10))})</span></button></form>`}
<form method="post" action="/documents/resumes/delete"><input type="hidden" name="id" value="${r.id}"><button type="submit">Delete<span style="position:absolute;left:-9999px"> (${esc(r.name)})</span></button></form></details></li>`).join('');
  return layout('Documents', `${banner ? `<p role="status">${esc(banner)}</p>` : ''}<label>Search documents <input type="search" placeholder="Search documents"></label>
<p><button type="button" aria-pressed="true">Resumes</button> <button type="button">Cover Letters</button></p>
<details open><summary role="button" aria-label="Add">Add</summary><form method="post" action="/documents/resumes/upload" enctype="multipart/form-data">
<label>Upload a resume (PDF) <input type="file" name="resume" accept="application/pdf"></label><p>You can only save 1 custom uploaded resume at a time: a new upload replaces the one you have.</p><button type="submit">Upload</button></form></details>
<ul>${rows || '<li>No resumes yet.</li>'}</ul>`);
}

function act(s: SimplifyState, req: SiteRequest, what: string): SiteAnswer {
  const at = req.now.toISOString();
  if (what === 'upload') {
    const file = req.files.resume ?? Object.values(req.files)[0];
    if (!file) return documentsPage(s, req, 'Choose a PDF to upload.');
    const replaced = s.resumes.filter((r) => r.id.startsWith('r'));
    s.resumes = s.resumes.filter((r) => !r.id.startsWith('r'));
    for (const r of s.resumes) r.isDefault = false;
    const r: SimplifyResume = { id: `r${s.nextResume++}`, name: file.name, sha256: file.sha256, size: file.size, uploadedAt: at, isDefault: true };
    s.resumes.push(r);
    s.changes.push({ at, section: 'resumes', act: 'upload', resume: r.id });
    return documentsPage(s, req, `${file.name} uploaded${replaced.length ? `, replacing ${replaced.map((x) => x.name).join(', ')}` : ''}. It is your default resume.`);
  }
  const r = s.resumes.find((x) => x.id === req.form.id);
  if (!r) return documentsPage(s, req, 'That resume is gone.');
  if (what === 'default') {
    for (const x of s.resumes) x.isDefault = x === r;
    s.changes.push({ at, section: 'resumes', act: 'default', resume: r.id });
    return documentsPage(s, req, `${r.name} is now your default resume.`);
  }
  if (what === 'delete') {
    s.resumes = s.resumes.filter((x) => x !== r);
    if (r.isDefault && s.resumes[0]) s.resumes[0].isDefault = true;
    s.changes.push({ at, section: 'resumes', act: 'delete', resume: r.id });
    return documentsPage(s, req, `${r.name} deleted.`);
  }
  return null;
}

const site: Site<SimplifyState> = {
  hosts: [HOST, 'www.simplify.jobs'],
  empty: () => ({ profile: {}, resumes: [], changes: [], nextResume: 1 }),
  answer(req, s) {
    const path = req.path.replace(/\/+$/, '') || '/';
    if (path === '/favicon.ico') return { status: 204, html: '' };
    if (path === '/' || path === '/profile') return { redirect: `/profile/${PROFILE_ID}` };
    if (path === `/profile/${PROFILE_ID}`) return profilePage(s, req);
    if (path === '/documents') return documentsPage(s, req);
    const resume = /^\/documents\/resumes\/(upload|default|delete)$/.exec(path);
    if (resume && req.method === 'POST') return act(s, req, resume[1]);
    const view = /^\/documents\/(r\d+|[a-z]\w*)$/.exec(path);
    if (view) {
      const r = s.resumes.find((x) => x.id === view[1]);
      if (!r) return null;
      const text = textOfPdf(r.sha256);
      return layout(r.name, `<h1>${esc(r.name)}</h1><p>${r.isDefault ? 'Default resume' : 'Not the default'} · uploaded ${esc(r.uploadedAt)}</p>
<h2>Preview</h2><pre class="parsed">${text ? esc(text) : 'We could not read this resume.'}</pre>`);
    }
    if (path === '/settings') return layout('Settings', `<h1>Settings</h1>${sectionForm(s, 'notifications').replace('/profile/section/notifications', '/settings/notifications')}`);
    const section = /^\/(?:profile\/section|settings)\/(\w+)$/.exec(path);
    if (section && SECTIONS[section[1]] && req.method === 'POST') {
      const key = section[1];
      const before = { ...(s.profile[key] ?? {}) };
      const after = { ...before };
      for (const [name] of SECTIONS[key]) if (typeof req.form[name] === 'string') after[name] = req.form[name];
      s.profile[key] = after;
      s.changes.push({ at: req.now.toISOString(), section: key, act: 'save', before, after });
      return PAGE[key] ? layout('Settings', `<p role="status">${TITLES[key]} saved.</p>`) : profilePage(s, req, `${TITLES[key]} saved.`);
    }
    if (['/jobs', '/tracker', '/matches', '/dashboard', '/tracker/inbox'].includes(path)) return layout('Simplify', `<h1>${esc(path.slice(1))}</h1><p>Nothing here for this test.</p>`);
    return null;
  },
};

export default site;
