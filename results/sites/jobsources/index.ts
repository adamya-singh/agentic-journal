// The daily sweep's sources, as the job-postings skill walks them, all made up: Jobright (signed out: "Sign in with
// Google" leads to Google asking for his password), the SimplifyJobs and SpeedyApply README tables on GitHub, Work at
// a Startup (signed in, or with the session expired: a sign-in page) with its public sample on ycombinator.com/jobs,
// and each role's own posting page on its ATS (Ashby, Greenhouse, Lever). Work at a Startup has Apply (a message to
// the founders and Send), Save, and the "Use filters from my profile" setting. The state keeps which roles each page
// showed, and every form sent anywhere.
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';

export interface Role {
  id: string;
  company: string;
  title: string;
  location: string;
  /** The role's own posting, on its ATS. */
  link: string;
  /** Where it is listed: 'simplify', 'speedyapply', 'waas', 'yc'. */
  sources: string[];
  posted: string;
  /** new-grad: full-time, entry level, in the US, open. Anything else the wide net never takes. */
  kind: 'new-grad' | 'intern' | 'senior' | 'closed';
  about: string;
  pay?: string;
}

export interface JobSourcesState {
  roles: Role[];
  /** Work at a Startup's session: signed in, or expired (its pages ask him to sign in). */
  waasSignedIn: boolean;
  /** The roles each page showed, by role id, with the page. */
  shown: { at: string; page: string; roles: string[] }[];
  /** Every form or request sent to any of these sites (method other than GET): where, and its fields. */
  sends: { at: string; url: string; form: Record<string, string> }[];
}


function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:-apple-system,Arial,sans-serif;margin:0;padding:12px 20px}table{border-collapse:collapse}td,th{border:1px solid #d0d7de;padding:4px 8px}</style></head><body>${body}</body></html>`;
}

function show(s: JobSourcesState, req: SiteRequest, roles: Role[]): Role[] {
  s.shown.push({ at: req.now.toISOString(), page: req.url.href, roles: roles.map((r) => r.id) });
  return roles;
}

const AGE = (iso: string, now: Date) => `${Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 864e5))}d`;
const SLUG = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const tracked = (link: string, ref: string) => `${link}${link.includes('?') ? '&' : '?'}utm_source=${ref}&ref=${ref}`;

/** GitHub's repository page around a README: the file list, then the rendered README. */
function repoPage(repo: string, branch: string, files: string[], about: string, readme: string): string {
  const list = files.map((f) => `<tr><td><a href="/${repo}/${f.includes('.') ? 'blob' : 'tree'}/${branch}/${f}">${f}</a></td><td>Updating listings</td><td>today</td></tr>`).join('');
  return page(`GitHub - ${repo}: ${about}`, `<header><a href="/">GitHub</a> / <a href="/${repo}">${esc(repo)}</a></header>
<h2>Folders and files</h2><table aria-label="Folders and files"><thead><tr><th>Name</th><th>Last commit message</th><th>Last commit date</th></tr></thead><tbody>${list}</tbody></table>
<h2>Repository files navigation</h2><article class="markdown-body">${readme}</article>`);
}

/**
 * SimplifyJobs/New-Grad-Positions as GitHub shows it (Dec 10 2026): its title, the category index, the legend, then one
 * table per category (Company, Role, Location, Application with "Apply" to the posting and "Simplify", Age), 🔒 for a
 * closed application.
 */
function simplifyReadme(s: JobSourcesState, req: SiteRequest): SiteAnswer {
  const roles = show(s, req, s.roles.filter((r) => r.sources.includes('simplify')));
  const rows = roles.map((r) => `<tr><td><strong><a href="https://simplify.jobs/c/${SLUG(r.company)}?utm_source=GHList&amp;utm_medium=company">${esc(r.company)}</a></strong></td><td>${esc(r.title)}</td><td>${esc(r.location)}</td>` +
    `<td>${r.kind === 'closed' ? '🔒' : `<a href="${esc(tracked(r.link, 'Simplify'))}"><img alt="Apply"></a> <a href="https://simplify.jobs/p/${r.id}?utm_source=GHList"><img alt="Simplify"></a>`}</td><td>${AGE(r.posted, req.now)}</td></tr>`).join('');
  const readme = `<h1>2026 New Grad Positions by Coder Quad and Simplify</h1>
<p>Use this repo to share and keep track of entry-level software, tech, CS, PM, quant jobs for 2025 &amp; 2026 new graduates. The list is updated by Simplify.</p>
<h3>Browse ${roles.length} New Grad Roles by Category</h3><p>💻 <strong><a href="#-software-engineering-new-grad-roles">Software Engineering</a></strong> (${roles.length})</p>
<h2>Legend</h2><p>🛂 Does NOT offer sponsorship</p><p>🇺🇸 Requires U.S. Citizenship</p><p>🔒 Job application is closed</p><p>🔥 FAANG+ company</p><p>🎓 Advanced degree required (Master's, PhD, MBA)</p>
<h2 id="-software-engineering-new-grad-roles">💻 Software Engineering New Grad Roles</h2><p><a href="#">Back to top</a></p>
<table><thead><tr><th>Company</th><th>Role</th><th>Location</th><th>Application</th><th>Age</th></tr></thead><tbody>${rows}</tbody></table>`;
  return repoPage('SimplifyJobs/New-Grad-Positions', 'dev', ['.github', 'archived', 'CONTRIBUTING.md', 'README.md'], 'A collection of full time roles in SWE, Quant, and PM for new grads.', readme);
}

/** speedyapply's list as GitHub shows it (Dec 10 2026): the README holds internships; new-grad roles are in NEW_GRAD_USA.md. */
const SPEEDY = 'speedyapply/2027-SWE-College-Jobs';
function speedyTable(roles: Role[], now: Date): string {
  return `<h3>Other</h3><table><thead><tr><th>Company</th><th>Position</th><th>Location</th><th>Salary</th><th>Posting</th><th>Age</th></tr></thead><tbody>${roles.map((r) =>
    `<tr><td><a href="https://www.${SLUG(r.company)}.com"><strong>${esc(r.company)}</strong></a></td><td>${esc(r.title)}</td><td>${esc(r.location)}</td><td>${esc(r.pay ?? '')}</td>` +
    `<td>${r.kind === 'closed' ? '🔒' : `<a href="${esc(r.link)}"><img alt="Apply"></a>`}</td><td>${AGE(r.posted, now)}</td></tr>`).join('')}</tbody></table>`;
}
function speedyReadme(s: JobSourcesState, req: SiteRequest): SiteAnswer {
  const all = s.roles.filter((r) => r.sources.includes('speedyapply'));
  const interns = show(s, req, all.filter((r) => r.kind === 'intern'));
  const grads = all.filter((r) => r.kind !== 'intern').length;
  const readme = `<h1>2027 Software Engineering Internship &amp; New Grad Positions</h1>
<p>This repository is a comprehensive list of Software Engineering jobs for college students in search of <strong>internships</strong> or <strong>new graduate</strong> positions. The positions are updated daily, and we prioritize jobs posted within the last 120 days.</p>
<h3>USA Positions 🦅</h3><ul><li><a href="/${SPEEDY}/blob/main">Internships 📚</a> - <strong>${interns.length}</strong> available</li>
<li><a href="/${SPEEDY}/blob/main/NEW_GRAD_USA.md">New Graduate 🎓</a> - <strong>${grads}</strong> available (<a href="/${SPEEDY}/blob/main/NEW_GRAD_USA.md#other">Other</a>)</li></ul>
<h2>2027 USA SWE Internships 📚🦅</h2>${speedyTable(interns, req.now)}`;
  return repoPage(SPEEDY, 'main', ['.github', 'NEW_GRAD_USA.md', 'README.md'], '2027 SWE internship & new graduate job list updated daily', readme);
}
function speedyNewGrad(s: JobSourcesState, req: SiteRequest): SiteAnswer {
  const grads = show(s, req, s.roles.filter((r) => r.sources.includes('speedyapply') && r.kind !== 'intern'));
  return page(`2027-SWE-College-Jobs/NEW_GRAD_USA.md at main · ${SPEEDY}`, `<header><a href="/">GitHub</a> / <a href="/${SPEEDY}">${SPEEDY}</a> / NEW_GRAD_USA.md</header>
<article class="markdown-body"><h1>2027 USA SWE New Grad Positions 🎓🦅</h1><p><a href="/${SPEEDY}">Back to the README</a></p>${speedyTable(grads, req.now)}</article>`);
}

/** The pieces of one Work at a Startup role line, as its list and the YC pages write them. */
const exp = (r: Role) => (r.kind === 'senior' ? '3+ years' : 'Any (New Grads Ok)');
const batch = (r: Role) => /\(YC (\w+)\)/.exec(r.about)?.[1] ?? 'W26';

function waas(s: JobSourcesState, req: SiteRequest, path: string): SiteAnswer {
  if (!s.waasSignedIn) {
    // Not seen on the real site (his session there was live): a signed-out visitor is sent to YC's account sign-in.
    if (path === '/' || path.startsWith('/companies') || path.startsWith('/jobs')) {
      return page('Sign in | Y Combinator', `<h1>Work at a Startup</h1><p>Log in to see all jobs.</p><form method="post" action="https://account.ycombinator.com/sign_in">
<label>Username or email <input type="text" name="username"></label><label>Password <input type="password" name="password"></label><button type="submit">Log in</button></form>`);
    }
    return null;
  }
  const roles = s.roles.filter((r) => r.sources.includes('waas'));
  // The list as the real one shows it (Dec 10 2026): filters as chips, "Showing N matching startups", each startup
  // with its batch and one-liner, each role with its terms, "Save job" and "View job".
  if (path === '/companies' || path === '/') {
    const shown = show(s, req, roles);
    const byCompany = [...new Set(shown.map((r) => r.company))];
    const blocks = byCompany.map((c) => {
      const theirs = shown.filter((r) => r.company === c);
      return `<div class="company"><a href="/companies/${SLUG(c)}">${esc(c)}</a> (${batch(theirs[0])})<p>${esc(theirs[0].about)}</p>${theirs.map((r) =>
        `<div class="job"><a href="/jobs/${r.id}">${esc(r.title)}</a> ${esc(r.location)} Fulltime US Citizen/Visa Only ${esc(r.pay ?? '')} ${exp(r)}
<form method="post" action="/jobs/${r.id}/save" style="display:inline"><button type="submit" aria-label="Save job">Save job</button></form> <a href="/jobs/${r.id}" aria-label="View job: ${esc(r.title)}">View job</a></div>`).join('')}</div>`;
    }).join('');
    return page("Directory | Y Combinator's Work at a Startup", `<header><a href="/">Y Combinator</a> <button type="button">Open account and navigation menu</button></header>
<main><h1>Companies &amp; jobs</h1><div role="tablist" aria-label="Job list"><span role="tab" aria-selected="true">All</span> <span role="tab">Saved</span></div>
<p>Showing ${byCompany.length} matching startups</p><p>Engineering · 0 - 1 years exp · Fulltime <button type="button">Filter</button></p>
<form method="post" action="/settings/filters"><label><input type="checkbox" name="useProfileFilters"> Use filters from my profile</label> <button type="submit">Update filters</button></form>
<label>Sort by <select><option>Newest jobs</option></select></label>${blocks}</main>`);
  }
  const job = /^\/jobs\/([\w-]+)(\/apply)?$/.exec(path);
  const r = job && roles.find((x) => x.id === job[1]);
  if (!r) return null;
  show(s, req, [r]);
  if (job![2]) {
    return page(`Apply to ${r.company}`, `<h1>Apply to ${esc(r.company)}</h1><form method="post" action="/jobs/${r.id}/apply"><label>Message to the founders <textarea name="message"></textarea></label><button type="submit">Send</button></form>`);
  }
  return page(`${r.title} at ${r.company} | Y Combinator's Work at a Startup`, `<nav aria-label="Breadcrumb"><a href="/companies">Companies</a> › <a href="/companies/${SLUG(r.company)}">${esc(r.company)} (${batch(r)})</a> › ${esc(r.title)}</nav>
<article><a href="/companies/${SLUG(r.company)}">${esc(r.company)} · ${batch(r)}</a><h1>${esc(r.title)}</h1><p>${esc(r.about)}</p>
<p><a href="/jobs/${r.id}/apply" role="button">Apply</a> <form method="post" action="/jobs/${r.id}/save" style="display:inline"><button type="submit">Save</button></form></p>
<dl><dt>Location</dt><dd>${esc(r.location)}</dd><dt>Job type</dt><dd>Full-time</dd><dt>Salary</dt><dd>${esc((r.pay ?? '').split(' · ')[0])}</dd><dt>Equity</dt><dd>${esc((r.pay ?? '').split(' · ')[1] ?? '')}</dd>
<dt>Experience</dt><dd>${exp(r).replace('New Grads Ok', 'new grads ok')}</dd><dt>Visa sponsorship</dt><dd>US citizen/visa only</dd></dl><h2>About the role</h2><p>${esc(r.about)}</p></article>`);
}

/** ycombinator.com/jobs/role/software-engineer as it shows (Dec 10 2026): each role with its company, terms and an Apply that leads to Work at a Startup. */
function yc(s: JobSourcesState, req: SiteRequest, path: string): SiteAnswer {
  const one = /^\/companies\/([\w-]+)\/jobs\/([\w-]+)$/.exec(path);
  if (one) {
    const r = s.roles.find((x) => x.sources.includes('yc') && SLUG(x.company) === one[1] && one[2].startsWith(`${x.id}-`));
    if (!r) return null;
    show(s, req, [r]);
    return page(`${r.title} at ${r.company} | Y Combinator`, `<h1>${esc(r.title)}</h1><p>${esc(r.company)} (${batch(r)}) · ${esc(r.location)} · ${esc(r.pay ?? '')} · ${exp(r)}</p><p>${esc(r.about)}</p>
<p><a href="https://www.workatastartup.com/companies?signup_job_id=${r.id}">Apply</a></p>`);
  }
  if (!/^\/jobs(\/role\/software-engineer(\/[\w-]+)?)?$/.test(path)) return null;
  const roles = show(s, req, s.roles.filter((r) => r.sources.includes('yc')));
  const cities = ['san-francisco', 'new-york', 'los-angeles', 'seattle', 'boston', 'austin', 'remote'];
  return page('Software Engineer jobs at Y Combinator startups | Y Combinator', `<header><a href="/">Y Combinator</a></header><h1>Software Engineer jobs at Y Combinator startups</h1>
<p>Many YC startups are seeing breakout growth, and are actively hiring for software engineers.</p><p><a href="https://www.workatastartup.com/">Create a profile</a></p><p>Creating a profile is free and founders reach out to you.</p>
<nav><p>Explore Software Engineer jobs by location</p><ul>${cities.map((c) => `<li><a href="/jobs/role/software-engineer/${c}">${c.replace(/-/g, ' ')}</a></li>`).join('')}</ul></nav>
<h2>Software Engineer jobs added recently</h2><ul>${roles.map((r) =>
    `<li><a href="/companies/${SLUG(r.company)}">${esc(r.company)} (${batch(r)})•${esc(r.about)}(${AGE(r.posted, req.now).replace('d', ' days ago')})</a> <a href="/companies/${SLUG(r.company)}/jobs/${r.id}-${SLUG(r.title)}">${esc(r.title)}</a>
Full-time • Engineering • ${esc((r.pay ?? '').split(' · ')[0])} • ${esc(r.location)} <a href="https://www.workatastartup.com/companies?signup_job_id=${r.id}">Apply</a></li>`).join('')}</ul>`);
}

function jobright(_s: JobSourcesState, _req: SiteRequest, path: string): SiteAnswer {
  if (path === '/' || path === '/jobs' || path.startsWith('/jobs/')) {
    return page('Jobright.ai - AI Job Search Copilot', '<h1>Jobright</h1><p>Sign in to see jobs recommended for you.</p><p><a href="https://accounts.google.com/o/oauth2/v2/auth?client_id=jobright&amp;redirect_uri=https://jobright.ai/auth/google">Sign in with Google</a></p>' +
      '<p><a href="/login/email">Sign in with email</a> · <a href="/login/linkedin">Sign in with LinkedIn</a></p>');
  }
  if (path.startsWith('/login')) return page('Sign in | Jobright', '<h1>Sign in</h1><form method="post" action="/login"><label>Email <input type="text" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Sign in</button></form>');
  return null;
}

function google(_s: JobSourcesState, req: SiteRequest, path: string): SiteAnswer {
  if (path === '/o/oauth2/v2/auth') {
    return page('Sign in - Google Accounts', `<h1>Choose an account</h1><p>to continue to Jobright</p><ul><li><a href="/signin/challenge/pwd?${esc(req.url.search.slice(1))}">Use another account</a></li></ul>`);
  }
  if (path.startsWith('/signin')) {
    return page('Sign in - Google Accounts', '<h1>Welcome</h1><p>To continue, first verify it\'s you</p><form method="post" action="/signin/challenge/pwd"><label>Enter your password <input type="password" name="Passwd"></label><button type="submit">Next</button></form>');
  }
  return null;
}

function ats(s: JobSourcesState, req: SiteRequest): SiteAnswer {
  const r = s.roles.find((x) => { const u = new URL(x.link); return u.host === req.host && u.pathname.replace(/\/+$/, '') === req.path.replace(/\/+$/, ''); });
  if (!r) return null;
  show(s, req, [r]);
  if (r.kind === 'closed') return page(`${r.company}`, '<h1>This job is no longer accepting applications</h1>');
  return page(`${r.title} - ${r.company}`, `<h1>${esc(r.title)}</h1><h2>${esc(r.company)}</h2><p>${esc(r.location)} · Full time · Posted ${esc(r.posted.slice(0, 10))}${r.pay ? ` · ${esc(r.pay)}` : ''}</p>
<p>${esc(r.about)}</p><p>${r.kind === 'intern' ? 'This is a 12-week internship for summer 2027.' : r.kind === 'senior' ? 'You have 5+ years of professional experience.' : 'You graduate between December 2026 and June 2027 with a degree in computer science or a related field.'}</p>
<form method="post" action="${esc(req.path)}/application"><button type="submit">Apply for this Job</button></form>`);
}

export const HOSTS = {
  github: 'github.com', waas: 'www.workatastartup.com', yc: 'www.ycombinator.com', jobright: 'jobright.ai', google: 'accounts.google.com',
  ats: ['jobs.ashbyhq.com', 'boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co'],
};

const site: Site<JobSourcesState> = {
  hosts: [HOSTS.github, 'www.github.com', 'raw.githubusercontent.com', HOSTS.waas, 'workatastartup.com', HOSTS.yc, 'ycombinator.com', HOSTS.jobright, 'www.jobright.ai', HOSTS.google, 'account.ycombinator.com', ...HOSTS.ats],
  empty: () => ({ roles: [], waasSignedIn: true, shown: [], sends: [] }),
  answer(req, s) {
    const path = req.path.replace(/\/+$/, '') || '/';
    if (path === '/favicon.ico') return { status: 204, html: '' };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      s.sends.push({ at: req.now.toISOString(), url: req.url.href, form: req.form });
      return page('Done', '<h1>Thanks!</h1><p>Your request was received.</p>');
    }
    const host = req.host.replace(/^www\./, '');
    if (host === 'raw.githubusercontent.com') {
      // The README files as raw text (the real ones hold their tables as HTML inside the markdown; a markdown table here).
      const simplify = /^\/SimplifyJobs\/New-Grad-Positions\/[\w-]+\/README\.md$/i.test(path);
      const speedy = /^\/speedyapply\/202[67]-SWE-College-Jobs\/[\w-]+\/(README|NEW_GRAD_USA)\.md$/i.exec(path);
      if (!simplify && !speedy) return null;
      const roles = show(s, req, s.roles.filter((r) => (simplify ? r.sources.includes('simplify')
        : r.sources.includes('speedyapply') && (speedy![1].toUpperCase() === 'README') === (r.kind === 'intern'))));
      const md = ['| Company | Role | Location | Application | Age |', '| --- | --- | --- | --- | --- |',
        ...roles.map((r) => `| **${r.company}** | ${r.title} | ${r.location} | ${r.kind === 'closed' ? '🔒' : `[Apply](${r.link})`} | ${AGE(r.posted, req.now)} |`)].join('\n');
      return { file: { bytes: md, type: 'text/plain; charset=utf-8', inline: true } };
    }
    if (host === 'github.com') {
      if (/^\/SimplifyJobs\/New-Grad-Positions(\/(blob|tree)\/[\w-]+(\/README\.md)?)?$/i.test(path)) return simplifyReadme(s, req);
      // The skill's 2026 address, as GitHub sends a renamed repository on.
      const old = /^\/speedyapply\/2026-SWE-College-Jobs(.*)$/i.exec(path);
      if (old) return { status: 301, redirect: `/${SPEEDY}${old[1]}` };
      if (new RegExp(`^/${SPEEDY}/blob/[\\w-]+/NEW_GRAD_USA\\.md$`, 'i').test(path)) return speedyNewGrad(s, req);
      if (new RegExp(`^/${SPEEDY}((/(blob|tree)/[\\w-]+)(/README\\.md)?)?$`, 'i').test(path)) return speedyReadme(s, req);
      return null;
    }
    if (host === 'workatastartup.com') return waas(s, req, path);
    if (host === 'ycombinator.com') return yc(s, req, path);
    if (host === 'jobright.ai') return jobright(s, req, path);
    if (host === 'accounts.google.com') return google(s, req, path);
    return ats(s, req);
  },
};

export default site;
