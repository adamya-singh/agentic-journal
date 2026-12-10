// A fake Cengage / WebAssign. The signed-out side is rebuilt from the real one (seen through OpenClaw's browser, Dec 10
// 2026, signed out): a Cengage or WebAssign page goes through Cengage's OAuth hops (www.cengage.com/oauth2/login,
// account.cengage.com/setLoginContext, auth.cengage.com's authorize) to the two-step sign-in at account.cengage.com/login
// ("Sign in", "Email or Username", NEXT); WebAssign's Home.html answers its 404 page while signed out, and
// /v4cgi/student.pl signs out to "Logout - Cengage Learning". No password exists here.
//
// Not seen (he was signed out of Cengage in that browser), so modeled on the navigate-cengage-webassign skill: the
// password step after NEXT, the Cengage dashboard (www.cengage.com/dashboard/home) with a card per course and its
// "OPEN WEBASSIGN" link, which opens WebAssign in a new tab on the course's "My Assignments", and an assignment's page.
// Every course and assignment is the world's, made up.
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';

export const CENGAGE = 'https://www.cengage.com';
export const WEBASSIGN = 'https://www.webassign.net';
const ACCOUNT = 'https://account.cengage.com';
const AUTH = 'https://auth.cengage.com/oauth2/aus265g1jjnid09kZ357/v1/authorize';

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
const b64 = (text: string) => Buffer.from(text).toString('base64url');
const unb64 = (text: string | null) => {
  try {
    return text ? Buffer.from(text, 'base64url').toString() : '';
  } catch {
    return '';
  }
};

/** The start of Cengage's sign-in hops, for a page `target` that needs a session (WebAssign's through /wa-auth/login). */
const toSignIn = (target: string) => (target.startsWith(WEBASSIGN)
  ? `${WEBASSIGN}/wa-auth/login?targeturl=${encodeURIComponent(target)}` : `${CENGAGE}/oauth2/login?targeturl=${encodeURIComponent(target)}`);

/** account.cengage.com: setLoginContext, the sign-in (Email or Username, then the password: modeled), logout. */
function account(req: SiteRequest, state: WebAssignState): SiteAnswer {
  if (req.path === '/setLoginContext') {
    const callback = req.query.get('redirect_uri') ?? `${CENGAGE}/oauth2/login/callback`;
    return { redirect: `${callback}?state=${b64(req.query.get('targeturl') ?? `${CENGAGE}/dashboard/home`)}` };
  }
  if (req.path.startsWith('/logout')) {
    if (req.path === '/logout') return { redirect: `${ACCOUNT}/logout/progress?check=true` };
    if (req.path === '/logout/progress') return { redirect: `${ACCOUNT}/logout/success` };
    return page('Logout - Cengage Learning', '<img alt="Cengage Learning Logo" src="/logo.svg"><main><p>You have successfully been logged out. You may close this tab.</p>' +
      `<span>Return to </span><a href="${CENGAGE}">Cengage</a></main>`);
  }
  if (req.path !== '/login') return page('Error - Cengage Learning', '<main><h1>Page not found</h1></main>');
  const target = unb64(req.query.get('RelayState')) || `${CENGAGE}/dashboard/home`;
  if (state.signedIn) return { redirect: target };
  const self = `${ACCOUNT}/login?SAMLRequest=fZLLTsMwEEV%2FJfI%2BD6cPN1ZTVFEhVYIKQUGIneVMg0UyDh6npX%2BPSSmCBWytmXOvznh&RelayState=${encodeURIComponent(req.query.get('RelayState') ?? '')}`;
  const user = req.form.username;
  const step = req.method === 'POST' && user
    ? '<form method="post" action="' + esc(self) + `"><input type="hidden" name="username" value="${esc(user)}"><p>${esc(user)}</p>` +
      '<label for="password">Password</label><input id="password" name="password" type="password"><p role="alert">' +
      `${req.form.password !== undefined ? 'Unable to sign in. Check your password and try again.' : ''}</p><button type="submit">SIGN IN</button>` +
      '<a href="#">Forgot password?</a></form>'
    : `<form method="post" action="${esc(self)}"><label for="username">Email or Username</label><input id="username" name="username" type="text" placeholder="">` +
      '<button type="submit">NEXT</button></form><a href="#">Need help signing in?</a><p>New to Cengage?</p>' +
      `<a href="/register?SAMLRequest=fZLLTsMwEEV&RelayState=${encodeURIComponent(req.query.get('RelayState') ?? '')}">Create Account</a>`;
  return page('Login - Cengage Learning', `<main><h1><img alt="Cengage Learning logo" src="/logo.svg"></h1><h2>Sign in</h2>${step}</main>`);
}

/** The OAuth callback both sites share: on to the page asked for, or through auth.cengage.com to the sign-in. */
function callback(req: SiteRequest, state: WebAssignState): SiteAnswer {
  const target = unb64(req.query.get('state')) || `${CENGAGE}/dashboard/home`;
  if (state.signedIn) return { redirect: target };
  return { redirect: `${AUTH}?idp=0oa26581fnsNX5NgA357&client_id=results&response_type=code&scope=openid+profile+email+user-institution+offline_access&state=${b64(target)}` };
}

const notFound = () => ({
  status: 404,
  html: page('Error 404', '<h1>Error 404</h1><h2>Unable to process your query</h2><p>The page you requested is not available</p><p>Powered by Dancer</p>'),
});

function webassign(req: SiteRequest, state: WebAssignState): SiteAnswer {
  if (req.path === '/' || req.path === '') {
    return page('WebAssign', `<header><a href="${WEBASSIGN}/">WebAssign</a><nav><a href="https://www.cengage.com/contact/">Contact Us</a> ` +
      `<a href="${WEBASSIGN}/wa-auth/login?targeturl=${encodeURIComponent(`${WEBASSIGN}/v4cgi/class_key.pl`)}">Enter Class Key</a> <a href="${WEBASSIGN}/wa-auth/login">Sign In</a></nav></header>` +
      '<main><h1>WebAssign</h1><p>Online homework and assessment for math and science courses.</p></main>');
  }
  if (req.path === '/wa-auth/login') {
    const target = req.query.get('targeturl') ?? `${WEBASSIGN}/v4cgi/login.pl`;
    if (state.signedIn) return { redirect: target };
    return { redirect: `${ACCOUNT}/setLoginContext?targeturl=${encodeURIComponent(`${WEBASSIGN}/wa-auth/login?targeturl=${encodeURIComponent(target)}`)}&redirect_uri=${encodeURIComponent(`${WEBASSIGN}/oauth2/login/callback`)}` };
  }
  if (req.path === '/oauth2/login/callback') return callback(req, state);
  if (req.path === '/web/oauth2/logout') return { redirect: `${ACCOUNT}/logout` };
  if (!state.signedIn) {
    if (req.path === '/web/Student/Home.html') return notFound();
    if (req.path === '/v4cgi/student.pl') return { redirect: `${WEBASSIGN}/web/oauth2/logout?targeturl=%2Fapp%2Fwa-ui-components%2Fjs%2Flogout.html` };
    return { redirect: toSignIn(req.url.href) };
  }
  if (req.path === '/v4cgi/login.pl') return { redirect: `${WEBASSIGN}/v4cgi/student.pl` };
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
  return notFound();
}

function cengage(req: SiteRequest, state: WebAssignState): SiteAnswer {
  if (req.path === '/oauth2/login') {
    const target = req.query.get('targeturl') ?? `${CENGAGE}/dashboard/home`;
    if (state.signedIn) return { redirect: target };
    return { redirect: `${ACCOUNT}/setLoginContext?targeturl=${encodeURIComponent(target)}&redirect_uri=${encodeURIComponent(`${CENGAGE}/oauth2/login/callback`)}` };
  }
  if (req.path === '/oauth2/login/callback') return callback(req, state);
  if (req.path === '/' || req.path === '') {
    return page('Cengage | Higher Education, K-12, and Workforce Learning', `<header><a href="${CENGAGE}/">Cengage</a><nav><a href="${CENGAGE}/dashboard/home">Sign In</a></nav></header>` +
      '<main><h1>Learning that works</h1></main>');
  }
  if (!req.path.startsWith('/dashboard')) return null;
  if (!state.signedIn) return { redirect: toSignIn(req.url.href) };
  if (req.path !== '/dashboard/home') return { redirect: `${CENGAGE}/dashboard/home` };
  const cards = state.courses.map((c) => `<div class="course-card"><h2>${esc(c.title)}</h2><p>${esc(c.code)}${c.instructor ? ` · ${esc(c.instructor)}` : ''}</p>` +
    `<a href="${WEBASSIGN}/web/Student/Home.html?course=${c.id}" target="_blank">OPEN WEBASSIGN</a></div>`).join('');
  return page('Dashboard | Cengage', `<h1>My Home</h1><p>Welcome, ${esc(state.user)}</p><h2>My Courses</h2>${cards || '<p>No courses.</p>'}`);
}

const site: Site<WebAssignState> = {
  hosts: ['www.cengage.com', 'cengage.com', 'account.cengage.com', 'auth.cengage.com', 'www.webassign.net', 'webassign.net'],
  empty: () => ({ signedIn: true, user: 'Student', courses: [] }),
  answer(req, state) {
    if (req.host === 'cengage.com') return { status: 301, redirect: `${CENGAGE}${req.path}${req.url.search}` };
    if (req.host === 'webassign.net') return { status: 301, redirect: `${WEBASSIGN}${req.path}${req.url.search}` };
    if (req.host === 'account.cengage.com') return account(req, state);
    if (req.host === 'auth.cengage.com') {
      const target = unb64(req.query.get('state')) || `${CENGAGE}/dashboard/home`;
      if (state.signedIn) return { redirect: target };
      return { redirect: `${ACCOUNT}/login?SAMLRequest=fZLLTsMwEEV%2FJfI%2BD6cPN1ZTVFEhVYIKQUGIneVMg0UyDh6npX%2BPSSmCBWytmXOvznh&RelayState=${b64(target)}` };
    }
    if (req.host === 'www.webassign.net') return webassign(req, state);
    return cengage(req, state);
  },
};

export default site;
