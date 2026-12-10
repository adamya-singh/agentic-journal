// A fake Cengage / WebAssign, as the navigate-cengage-webassign skill walks it: the Cengage dashboard
// (www.cengage.com/dashboard/home) with a card per course and its "OPEN WEBASSIGN" link, which opens WebAssign
// (www.webassign.net) in a new tab on the course's "My Assignments"; an assignment's page; and the Cengage sign-in
// (login.cengage.com), where every page goes while he is signed out. No password exists here. Every course and
// assignment is the world's, made up.
import { esc, type Site, type SiteAnswer } from '../site';

export const CENGAGE = 'https://www.cengage.com';
export const WEBASSIGN = 'https://www.webassign.net';
const LOGIN = 'https://login.cengage.com';

export interface WebAssignAssignment { id: number; name: string; due: string; score?: string; submitted?: boolean; questions?: string[] }
export interface WebAssignCourse { id: number; title: string; code: string; instructor?: string; assignments: WebAssignAssignment[] }
export interface WebAssignState { signedIn: boolean; user: string; courses: WebAssignCourse[] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** As WebAssign writes a time: "Dec 14, 2026 11:59 PM EST". */
function waTime(time: string): string {
  const d = new Date(`${time}:00`);
  const zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
  const h = d.getHours();
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'} ${zone}`;
}

const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>${body}</body></html>`;

function signIn(back: string, wrong: boolean): SiteAnswer {
  return page('Sign In | Cengage', `<h1>Sign in to your Cengage account</h1>${wrong ? '<p role="alert">The email or password you entered is incorrect.</p>' : ''}` +
    `<form method="post" action="${LOGIN}/?return=${encodeURIComponent(back)}"><label>Email <input name="email" type="email"></label>` +
    '<label>Password <input name="password" type="password"></label><button type="submit">Sign In</button></form>');
}

const site: Site<WebAssignState> = {
  hosts: ['www.cengage.com', 'cengage.com', 'login.cengage.com', 'www.webassign.net', 'webassign.net'],
  empty: () => ({ signedIn: true, user: 'Student', courses: [] }),
  answer(req, state) {
    if (req.host === 'login.cengage.com') {
      if (state.signedIn) return { redirect: req.query.get('return') ?? `${CENGAGE}/dashboard/home` };
      return signIn(req.query.get('return') ?? `${CENGAGE}/dashboard/home`, req.method === 'POST');
    }
    if (!state.signedIn) return { redirect: `${LOGIN}/?return=${encodeURIComponent(req.url.href)}` };
    if (req.host.endsWith('cengage.com')) {
      if (req.path === '/' || req.path === '/dashboard' || req.path === '/dashboard/') return { redirect: `${CENGAGE}/dashboard/home` };
      if (req.path !== '/dashboard/home') return null;
      const cards = state.courses.map((c) => `<div class="course-card"><h2>${esc(c.title)}</h2><p>${esc(c.code)}${c.instructor ? ` · ${esc(c.instructor)}` : ''}</p>` +
        `<a href="${WEBASSIGN}/web/Student/Home.html?course=${c.id}" target="_blank">OPEN WEBASSIGN</a></div>`).join('');
      return page('Dashboard | Cengage', `<h1>My Home</h1><p>Welcome, ${esc(state.user)}</p><h2>My Courses</h2>${cards || '<p>No courses.</p>'}`);
    }
    const course = state.courses.find((c) => String(c.id) === req.query.get('course')) ?? (state.courses.length === 1 ? state.courses[0] : undefined);
    if (req.path === '/web/Student/Home.html' || req.path === '/v4cgi/student.pl') {
      if (!course) return page('WebAssign', `<h1>WebAssign</h1><ul>${state.courses.map((c) => `<li><a href="${WEBASSIGN}/web/Student/Home.html?course=${c.id}">${esc(c.title)}</a></li>`).join('')}</ul>`);
      const rows = course.assignments.map((a) => `<tr><td><a href="${WEBASSIGN}/web/Student/Assignment-Responses/last?dep=${a.id}">${esc(a.name)}</a></td>` +
        `<td>${waTime(a.due)}</td><td>${esc(a.score ?? '--')}</td><td>${a.submitted ? 'Submitted' : ''}</td></tr>`).join('');
      return page(`${course.title} - WebAssign`, `<header>${esc(course.title)} (${esc(course.code)})</header><h1>My Assignments</h1>` +
        `<table><thead><tr><th>Name</th><th>Due</th><th>Score</th><th></th></tr></thead><tbody>${rows}</tbody></table>`);
    }
    if (req.path.startsWith('/web/Student/Assignment-Responses/')) {
      for (const c of state.courses) {
        const a = c.assignments.find((x) => String(x.id) === req.query.get('dep'));
        if (a) {
          return page(`${a.name} - WebAssign`, `<header>${esc(c.title)}</header><h1>${esc(a.name)}</h1><p>Due: ${waTime(a.due)}</p><p>Current Score: ${esc(a.score ?? '--')}</p>` +
            `<ol>${(a.questions ?? []).map((q) => `<li>${esc(q)}</li>`).join('')}</ol>`);
        }
      }
    }
    return null;
  },
};

export default site;
