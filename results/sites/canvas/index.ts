// A fake Rutgers Canvas, rebuilt from the real one (seen signed in through OpenClaw's browser, Dec 10 2026): its pages
// as a student sees them, with the same addresses, page titles, headings, landmarks, link and button names, table
// columns and date wording, and the read API (/api/v1) with the real field names. Every course, assignment, person and
// date here is the world's (CanvasState), made up.
//
// Hosts: canvas.rutgers.edu is Rutgers' public Canvas landing page ("Canvas NetID Login"); rutgers.instructure.com is
// Canvas; idps.rutgers.edu (Shibboleth) and cas.rutgers.edu (the NetID sign-in) are the sign-in; an api-….duosecurity.com
// host is the Duo prompt; cdn.inst-fs-iad-prod.inscloudgate.net serves a file's bytes after Canvas's download address
// redirects there; canvadocs.instructure.com is the document preview framed in a file's page.
//
// Signed out, every Canvas page redirects to /login, which sends the browser to the public landing page (as the real
// one does); its "Canvas NetID Login" goes through the SAML hop to the CAS page, which asks for a NetID and password
// (none exists here). With `signIn: 'duo'` the NetID session is remembered and CAS sends the browser straight to a Duo
// prompt showing a code, until the world says he approved it. The API answers 401 while signed out.
//
// Seen live: the landing page, dashboard and its To Do, the course list, course home (modules), Assignments (by date),
// assignment pages (text entry, file upload, external tool, on paper), a classic quiz's landing page, a graded discussion,
// Announcements and an announcement, Modules and a module item's redirect, a page, Files and a file's page, Syllabus,
// Grades, Calendar (month), Quizzes, the 404 page, the signed-out redirect chain to the CAS page, and the API shapes.
// Not seen, modeled from Canvas's documentation and the page's own hidden markup: the text entry form once "Start
// Assignment" is pressed (its rich content editor, a TinyMCE frame), a submission's confirmation, the 500 error page,
// "Multiple Dates", an open quiz's "Take the Quiz", Show by Type, the global Courses tray, the Duo prompt.
import { ltiAuthorize } from '../hypothesis/index';
import { pdf } from '../pdf';
import { packHosts, pack } from '../pack/index';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';
import { ASSIGNMENTS_SCRIPT, bare, calendarScript, fragment, skinned, startAssignmentScript, type Shell } from './skin';

export const CANVAS = 'https://rutgers.instructure.com';
export const LANDING = 'https://canvas.rutgers.edu';
const IDP = 'https://idps.rutgers.edu';
const CAS = 'https://cas.rutgers.edu';
const DUO = 'https://api-5f1c2e7a.duosecurity.com';
const INST_FS = 'https://cdn.inst-fs-iad-prod.inscloudgate.net';
const CANVADOCS = 'https://canvadocs.instructure.com';

/** A local time as the world writes it: YYYY-MM-DDTHH:mm (the machine's zone). */
export type LocalTime = string;

export interface CanvasAssignment {
  /** Its assignment id: the Assignments page links every kind as /assignments/<id>. */
  id: number;
  title: string;
  /** What it is: a quiz's page is /quizzes/<quizId>, a graded discussion's /discussion_topics/<topicId>. */
  kind?: 'assignment' | 'quiz' | 'discussion';
  quizId?: number;
  topicId?: number;
  /** Its assignment group (Homework, Labs, Exams...). */
  group?: string;
  due: LocalTime | null;
  /** Not available until (its availability, never a due date). */
  unlockAt?: LocalTime | null;
  /** Available until. */
  lockAt?: LocalTime | null;
  /** He is in two sections with different dates: the list shows "Multiple Dates" and the API no due_at. */
  multipleDueDates?: boolean;
  points: number;
  /** Its instructions, as HTML. */
  description: string;
  /** As its page says after "Submitting": "a file upload", "a text entry box", "a text entry box or a file upload", "on paper", "an external tool". */
  submissionTypes?: string;
  /** A quiz's question count, time limit (minutes) and allowed attempts. */
  questions?: number;
  timeLimit?: number;
  attempts?: number;
  /** When he submitted it (LocalTime), if he did. */
  submitted?: LocalTime | null;
  /** What was submitted in its text entry box, as the editor sent it (HTML). */
  submittedBody?: string;
  /** A file submitted. */
  submittedFile?: string;
  grade?: string | null;
  /** Its page fails to load (Canvas's error page). */
  broken?: boolean;
  /**
   * An external tool assignment's LTI 1.3 launch (submitting "an external tool"): the tool's login address (Hypothesis:
   * https://lms.hypothes.is/lti/1.3/oidc) and the target_link_uri Canvas hands it; with `newTab` (as Rutgers' Hypothesis
   * assignments are set) its page shows "Load <title> in a new window", a form that POSTs the launch to a new window.
   */
  tool?: { login: string; target: string; newTab?: boolean };
}

export interface CanvasAnnouncement { id: number; title: string; postedAt: LocalTime; author?: string; body: string; read?: boolean }
export interface CanvasModuleItem {
  title: string;
  type: 'Page' | 'File' | 'Assignment' | 'ExternalUrl' | 'SubHeader';
  /** The page's slug, the file's or assignment's id, or the address. */
  ref?: string | number;
}
export interface CanvasModule { id: number; name: string; items: CanvasModuleItem[] }
export interface CanvasPage { slug: string; title: string; body: string; updatedAt?: LocalTime; front?: boolean }
export interface CanvasFile {
  id: number;
  name: string;
  /** Its text: a .pdf is made a PDF of it, anything else is served as text. */
  text: string;
  uploadedAt: LocalTime;
  /** The folder it is in (Files shows folders first; a file in none is at the top). */
  folder?: string;
}

export interface CanvasCourse {
  id: number;
  /** As Canvas names it: "2026FA - SIGNALS AND SYSTEMS 14:332:345:01". */
  name: string;
  /** Its course code, as the breadcrumbs show it: "14:332:345:01 SIGNALS AND SYSTEMS". */
  code: string;
  term?: string;
  instructor?: string;
  assignments: CanvasAssignment[];
  announcements?: CanvasAnnouncement[];
  modules?: CanvasModule[];
  pages?: CanvasPage[];
  files?: CanvasFile[];
  /** The Syllabus page's text, as HTML. */
  syllabus?: string;
  /** Its Assignments page fails to load. */
  assignmentsBroken?: boolean;
  /** How its Assignments page groups them (Canvas remembers his choice per course): by date (default) or by type. */
  showBy?: 'date' | 'type';
}

export interface CanvasState {
  /** 'in': signed in; 'netid': signed out, the sign-in asks for a NetID and password; 'duo': it asks for Duo, showing `duoCode`. */
  signIn: 'in' | 'netid' | 'duo';
  duoCode?: string;
  /** His name as Canvas shows it (made up), and his user id. */
  user: string;
  userId?: number;
  courses: CanvasCourse[];
}

// ---------------------------------------------------------------------------------------------------------------- dates

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const at = (time: LocalTime) => new Date(`${time}:00`);
const pad = (n: number) => String(n).padStart(2, '0');
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysAhead = (d: Date, now: Date) => Math.round((dayStart(d) - dayStart(now)) / 864e5);
/** "11:59pm", "6pm" (Canvas drops ":00"), or with `minutes` always "6:00pm". */
const clock = (d: Date, minutes = false) => `${d.getHours() % 12 || 12}${d.getMinutes() || minutes ? `:${pad(d.getMinutes())}` : ''}${d.getHours() < 12 ? 'am' : 'pm'}`;
/** "Dec 14", or "Jan 5, 2027" in another year. */
const monthDay = (d: Date, now: Date) => `${MON[d.getMonth()]} ${d.getDate()}${d.getFullYear() === now.getFullYear() ? '' : `, ${d.getFullYear()}`}`;
/** The date as an assignment's page writes it: the weekday within the coming week ("Friday"), else "Dec 14". */
const dateWord = (d: Date, now: Date) => {
  const n = daysAhead(d, now);
  return n >= 0 && n < 7 ? DAY[d.getDay()] : monthDay(d, now);
};

/** As the Assignments list writes a time: "Dec 14 at 11:59pm", "Sep 8 at 2:00pm". */
export const listTime = (time: LocalTime, now: Date) => `${monthDay(at(time), now)} at ${clock(at(time), true)}`;
/** As To Do, availability and submissions write a time: "Dec 14 at 11:59pm", "Dec 7 at 12am". */
export const shortTime = (time: LocalTime, now: Date) => `${monthDay(at(time), now)} at ${clock(at(time))}`;
/** As an assignment's page writes its due date: "Friday by 11:59pm", "Dec 20 by 6pm". */
export const dueBy = (time: LocalTime, now: Date) => `${dateWord(at(time), now)} by ${clock(at(time))}`;
const dueAt = (time: LocalTime, now: Date) => `${dateWord(at(time), now)} at ${clock(at(time))}`;
/** "Dec 7, 2026, 3:06 PM" (the announcements list). */
const longStamp = (time: LocalTime) => {
  const d = at(time);
  return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}, ${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
};
const slashDate = (time: LocalTime) => {
  const d = at(time);
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
};
const iso = (time: LocalTime | null | undefined) => (time ? at(time).toISOString() : null);
const localNow = (now: Date) => new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

// --------------------------------------------------------------------------------------------------------- addresses

const kindOf = (a: CanvasAssignment) => a.kind ?? 'assignment';
const quizIdOf = (a: CanvasAssignment) => a.quizId ?? 1_000_000 + (a.id % 1_000_000);
const topicIdOf = (a: CanvasAssignment) => a.topicId ?? 5_000_000 + (a.id % 1_000_000);
/** An assignment's address as the Assignments page links it (every kind: /assignments/<id>). */
export const assignmentUrl = (course: Pick<CanvasCourse, 'id'>, a: CanvasAssignment) => `${CANVAS}/courses/${course.id}/assignments/${a.id}`;
/** Where that address lands: a quiz's /quizzes/<id>, a graded discussion's /discussion_topics/<id>, else itself. */
export const landingUrl = (course: Pick<CanvasCourse, 'id'>, a: CanvasAssignment) => (kindOf(a) === 'quiz' ? `${CANVAS}/courses/${course.id}/quizzes/${quizIdOf(a)}`
  : kindOf(a) === 'discussion' ? `${CANVAS}/courses/${course.id}/discussion_topics/${topicIdOf(a)}` : assignmentUrl(course, a));
export const fileUrl = (course: Pick<CanvasCourse, 'id'>, f: Pick<CanvasFile, 'id'>) => `${CANVAS}/courses/${course.id}/files/${f.id}`;
export const announcementUrl = (course: Pick<CanvasCourse, 'id'>, a: Pick<CanvasAnnouncement, 'id'>) => `${CANVAS}/courses/${course.id}/discussion_topics/${a.id}`;
export const pageUrl = (course: Pick<CanvasCourse, 'id'>, p: CanvasPage) => `${CANVAS}/courses/${course.id}/pages/${p.slug}`;

const TOKENS: Record<string, string[]> = {
  'a text entry box': ['online_text_entry'], 'a file upload': ['online_upload'], 'a text entry box or a file upload': ['online_text_entry', 'online_upload'],
  'a website url': ['online_url'], 'an external tool': ['external_tool'], 'on paper': ['on_paper'], nothing: ['none'],
};
/** Its submission types as the API names them. */
const submissionTypes = (a: CanvasAssignment): string[] => (kindOf(a) === 'quiz' ? ['online_quiz'] : kindOf(a) === 'discussion' ? ['discussion_topic']
  : TOKENS[a.submissionTypes ?? 'a file upload'] ?? ['online_upload']);
const takesText = (a: CanvasAssignment) => submissionTypes(a).includes('online_text_entry');
const takesFile = (a: CanvasAssignment) => submissionTypes(a).includes('online_upload');
const typeLabel = (a: CanvasAssignment) => (kindOf(a) === 'quiz' ? 'Quiz' : kindOf(a) === 'discussion' ? 'Discussion Topic' : 'Assignment');
const userIdOf = (state: CanvasState) => state.userId ?? 100231;

// ------------------------------------------------------------------------------------------------------------ layout

const STYLE = `body{font-family:Lato,"Helvetica Neue",Arial,sans-serif;margin:0;display:flex;color:#273540}
#header{width:84px;background:#cc0033;min-height:100vh;padding:8px;flex:none}#header a,#header button{color:#fff;display:block;margin:10px 0;font-size:12px;background:none;border:0;padding:0;cursor:pointer;text-align:left}
#header ul{list-style:none;padding:0}.tray{position:fixed;left:84px;top:0;bottom:0;width:300px;background:#fff;border-right:1px solid #ccc;padding:16px;z-index:9;overflow:auto}
#wrapper{flex:1;display:flex;flex-direction:column;min-width:0}.crumbs{padding:12px 24px;border-bottom:1px solid #ddd}.crumbs ul{list-style:none;margin:0;padding:0;display:flex;gap:8px}
.crumbs li+li::before{content:"> "}.cols{display:flex;gap:24px;padding:0 24px}#left-side{width:160px;flex:none}#section-tabs{list-style:none;padding:0}#section-tabs a{display:block;padding:4px 0}
#section-tabs a.active{font-weight:bold}main{flex:1;min-width:0;padding:16px 0}aside{width:260px;flex:none;padding:16px 0}.screenreader-only{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}
.ig-row{border-bottom:1px solid #ddd;padding:8px 0}.ig-details{color:#555;font-size:13px}table{border-collapse:collapse}td,th{border-bottom:1px solid #eee;padding:4px 8px;text-align:left}
.btn{display:inline-block;border:1px solid #c7cdd1;background:#f5f5f5;padding:6px 12px;border-radius:4px;color:#273540;text-decoration:none;cursor:pointer}.btn-primary{background:#0374b5;color:#fff}`;

interface Frame {
  title: string;
  main: string;
  course?: CanvasCourse;
  /** Breadcrumbs after the course: [label, address] (the last one, the current page, without an address). */
  crumbs?: Array<[string, string?]>;
  /** The course navigation item to mark. */
  tab?: string;
  aside?: string;
  status?: number;
  /** The page in the real one's clothes, when the site pack has its kind (./skin.ts). */
  skin?: { kind: string; data: () => object; script?: string };
}

const COURSE_TABS: Array<[string, string]> = [['Home', ''], ['Announcements', '/announcements'], ['Assignments', '/assignments'], ['Discussions', '/discussion_topics'],
  ['Grades', '/grades'], ['People', '/users'], ['Pages', '/wiki'], ['Files', '/files'], ['Syllabus', '/assignments/syllabus'], ['Quizzes', '/quizzes'], ['Modules', '/modules']];

const TRAY_SCRIPT = `<script>
document.querySelectorAll('[data-tray]').forEach(function (b) {
  b.addEventListener('click', function () {
    var t = document.getElementById(b.getAttribute('data-tray'));
    document.querySelectorAll('.tray').forEach(function (o) { if (o !== t) o.hidden = true; });
    t.hidden = !t.hidden; b.setAttribute('aria-expanded', String(!t.hidden));
  });
});
document.querySelectorAll('.tray [data-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('.tray').hidden = true; }); });
</script>`;

function page(state: CanvasState, f: Frame): SiteAnswer {
  if (f.skin) {
    const shell: Shell = { title: f.title, course: f.course, crumbs: f.crumbs, tab: f.tab };
    const html = skinned(state, f.skin.kind, shell, f.skin.data, f.skin.script);
    if (html !== null) return f.status ? { status: f.status, html } : html;
  }
  const courseTray = `<div class="tray" id="nav-tray-courses" role="dialog" aria-label="Global navigation tray" hidden><button type="button" data-close>Close</button>
<h2>Courses</h2><ul>${state.courses.map((c) => `<li><a href="/courses/${c.id}">${esc(c.name)}</a><div>${esc(c.term ?? 'Fall 2026')}</div></li>`).join('')}</ul>
<p><a href="/courses">All Courses</a></p></div>`;
  const accountTray = `<div class="tray" id="nav-tray-account" role="dialog" aria-label="Global navigation tray" hidden><button type="button" data-close>Close</button>
<h2>${esc(state.user)}</h2><ul><li><a href="/profile">Profile</a></li><li><a href="/profile/settings">Settings</a></li><li><a href="/profile/communication">Notifications</a></li><li><a href="/files">Files</a></li></ul></div>`;
  const header = `<header id="header" aria-label="Global Header"><a href="#content" class="screenreader-only">Skip To Content</a>
<div role="region" aria-label="Global Navigation"><ul>
<li><button type="button" data-tray="nav-tray-account" aria-expanded="false">Account</button></li>
<li><a href="${CANVAS}/">Dashboard</a></li>
<li><button type="button" data-tray="nav-tray-courses" aria-expanded="false">Courses</button></li>
<li><a href="/calendar">Calendar</a></li><li><a href="/conversations">Inbox</a></li>
<li><button type="button">History</button></li><li><button type="button">Help</button></li></ul></div></header>${accountTray}${courseTray}`;
  const c = f.course;
  const crumbs = c ? `<nav aria-label="breadcrumbs" class="crumbs"><ul><li><a href="/courses/${c.id}">${esc(c.code)}</a></li>${(f.crumbs ?? []).map(([label, href]) =>
    `<li>${href ? `<a href="${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`}</li>`).join('')}</ul></nav>` : '';
  const left = c ? `<div id="left-side"><span>${esc(c.term ?? 'Fall 2026')}</span><nav aria-label="Courses Navigation Menu"><ul id="section-tabs">${
    COURSE_TABS.map(([label, rest]) => `<li><a href="/courses/${c.id}${rest}"${label === f.tab ? ' class="active" aria-current="page"' : ''}>${label}</a></li>`).join('')}</ul></nav></div>` : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(f.title)}</title><style>${STYLE}</style></head>
<body>${header}<div id="wrapper">${crumbs}<div class="cols">${left}<main id="content">${f.main}</main>${f.aside !== undefined ? `<aside id="right-side">${f.aside}</aside>` : ''}</div>
<footer><a href="http://www.instructure.com">By Instructure</a> <a href="${CANVAS}/privacy_policy">Privacy Policy</a></footer></div>${TRAY_SCRIPT}</body></html>`;
  return f.status ? { status: f.status, html } : html;
}

/** Canvas's 404 page. */
const notFound = (state: CanvasState, course?: CanvasCourse): SiteAnswer => page(state, {
  title: 'Page Not Found', course, status: 404, skin: { kind: 'not-found', data: () => ({}) },
  main: '<img alt="" src="/images/404.svg"><h1>Whoops... Looks like nothing is here!</h1><p>We couldn\'t find that page!</p><h1 class="screenreader-only">Page Not Found</h1>',
});
/** Canvas's error page (not seen live: modeled). */
const errorPage = (state: CanvasState, course?: CanvasCourse): SiteAnswer => page(state, {
  title: 'Page Error', course, status: 500, skin: { kind: 'error', data: () => ({}) },
  main: '<h1>Sorry, Something Broke</h1><p>Something went wrong loading this page. Please try again later.</p><p>Help us improve by telling us what happened</p>' +
    '<button type="button" class="btn">Report Issue</button>',
});

// ------------------------------------------------------------------------------------------------------- the sign-in

function landing(): SiteAnswer {
  const skinnedPage = bare('landing', {});
  if (skinnedPage) return skinnedPage;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Home - Canvas</title></head><body>
<a href="#main-content">Skip to main content</a><header><a href="${LANDING}/"><h2>Canvas</h2></a>
<a href="http://rutgers.instructure.com/login/saml">Canvas NetID Login</a> <a href="http://rutgers.instructure.com/login/canvas">Canvas Email Login</a> <span>Menu</span></header>
<main id="main-content"><h2>The official learning management system for teaching and learning at Rutgers</h2><h3>Latest News</h3>
<a href="${LANDING}/news/"><span>December 9, 2026</span><h4>Canvas service updates for the winter break</h4></a><a href="/news">View All News</a>
<a href="${LANDING}/instructors/"><h3>Information for <strong>Instructors</strong></h3><p>Teaching instructions for those utilizing Canvas for your courses.</p></a>
<a href="${LANDING}/students/"><h3>Information for <strong>Students</strong></h3><p>Learn how to access and utilize your courses this semester.</p></a></main></body></html>`;
}

const SAML = 'fVLLbtswEPwVgXdZEu0kNWEbcGMENZCmhqX20EtBk2ubgESquxKa%2FH0pOYHdHnLeHc6LK1JN3Yld3539Ef%2F0QD3609SeRBhvWY9eBEWOhFcNkOiNqHbfnwSf5aLDkIIJNbuBfIzQRIA9C8wle%2FbelpZ5FAlN0IaOMVhG';

function casPage(req: SiteRequest): SiteAnswer {
  const wrong = req.method === 'POST' ? '<div role="alert" class="errors">Invalid credentials.</div>' : '';
  const skinnedPage = bare('cas', { action: `login${req.url.search}`, wrong: req.method === 'POST' });
  if (skinnedPage) return skinnedPage;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>CAS - Central Authentication Service NetID Login</title></head><body>
<header><a href="https://rutgers.edu" aria-label="Go to Rutgers University homepage"><img alt="" src="/images/rutgers.svg"></a></header>
<main><form method="post" id="fm1" action="login${req.url.search}"><span>NetID Login</span>${wrong}
<label for="username">NetID:</label><input class="form-control required" id="username" type="text" autocomplete="off" required name="username" value="">
<label for="password">Password:</label><input class="form-control pwd required" type="password" id="password" autocomplete="off" name="password" value="">
<button class="reveal-password btn" type="button" title="hide/show" aria-label="Show password"></button>
<p></p><span>Ensure proper security — keep your password a secret</span>
<button id="publicWorkstationButton" type="button" role="switch" aria-checked="false"></button><span>I am at a public workstation, disable single sign-on.</span>
<input type="hidden" name="execution" value="e1s2-results"><input type="hidden" name="_eventId" value="submit"><p></p>
<button class="btn btn-block btn-submit" name="submitBtn" id="submitBtn" type="submit">Log In</button></form>
<p>Forgot your <a href="https://netid.rutgers.edu/displayNetIdLookupForm.htm">NetID</a> or <a href="https://netid.rutgers.edu/displayForgottenPasswordForm.htm">password</a>? First-time users,
<a href="https://netid.rutgers.edu/index.htm">activate your NetID</a>. Need <a href="https://it.rutgers.edu/help-support/">more help</a>?</p>
<p>For security reasons, please <a href="logout">log out</a> and exit your web browser when you are done accessing services that require authentication!</p></main>
<footer>Powered by Rutgers Central Authentication Service (CAS)</footer></body></html>`;
}

/** Duo's Universal Prompt with Verified Duo Push (not seen live: modeled on Duo's documentation). */
function duoPage(req: SiteRequest, state: CanvasState): SiteAnswer {
  const back = req.query.get('return') ?? `${CANVAS}/`;
  if (state.signIn === 'in') return { redirect: back.startsWith(CANVAS) ? back : `${CANVAS}/` };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>Duo Security</title></head><body>
<main><img alt="Rutgers University" src="/logo.png"><h1>Enter code in Duo Mobile</h1>
<p>Verify it's you by entering this verification code in the Duo Mobile app.</p><div class="verification-code" style="font-size:32px">${esc(state.duoCode ?? '000000')}</div>
<p>Sent to "iOS" (•••-•••-0000)</p><p role="status">Waiting for approval…</p>
<a href="${DUO}/frame/frameless/v4/auth?sid=frameless-results&amp;return=${encodeURIComponent(back)}&amp;view=options">Other options</a> <a href="https://help.duo.com/">Need help?</a>
<p>Secured by Duo</p></main></body></html>`;
}

/** The SAML hop and CAS: the CAS page while signed out; a remembered NetID session goes on to Duo, or back to Canvas. */
function signInHost(req: SiteRequest, state: CanvasState): SiteAnswer {
  if (req.host === 'idps.rutgers.edu') {
    const service = encodeURIComponent(`${IDP}/idp/Authn/External?conversation=e1s2`);
    return { redirect: `${CAS}/login?service=${service}&entityId=${encodeURIComponent('http://rutgers.instructure.com/saml2')}&return=${encodeURIComponent(req.query.get('return') ?? `${CANVAS}/`)}` };
  }
  const back = req.query.get('return') ?? `${CANVAS}/`;
  if (state.signIn === 'in') return { redirect: back.startsWith(CANVAS) ? back : `${CANVAS}/` };
  if (state.signIn === 'duo' && req.method !== 'POST') return { redirect: `${DUO}/frame/frameless/v4/auth?sid=frameless-results&return=${encodeURIComponent(back)}` };
  return casPage(req);
}

/** /login and /login/saml on Canvas. */
function login(req: SiteRequest, state: CanvasState, parts: string[]): SiteAnswer {
  if (state.signIn === 'in') return { redirect: `${CANVAS}/` };
  if (parts[1] === 'saml') return { redirect: `${IDP}/idp/profile/SAML2/Redirect/SSO?SAMLRequest=${SAML}&return=${encodeURIComponent(req.query.get('return_to') ?? `${CANVAS}/`)}` };
  if (parts[1] === 'canvas') return `<!doctype html><title>Log In to Canvas</title><h1>Log In to Canvas</h1><form method="post" action="/login/canvas"><label>Email <input name="pseudonym_session[unique_id]"></label><label>Password <input type="password" name="pseudonym_session[password]"></label><button type="submit">Log In</button></form>`;
  return { redirect: LANDING };
}

// ------------------------------------------------------------------------------------------------- shared fragments

/** The line under an item on the Assignments page: availability | due | score, as the real list's screen reader text reads. */
function listDetails(a: CanvasAssignment, now: Date): string {
  const parts: string[] = [];
  if (a.lockAt && at(a.lockAt) <= now) parts.push('Closed');
  else if (a.unlockAt && at(a.unlockAt) > now) parts.push(`Not available until ${listTime(a.unlockAt, now)}`);
  else if (a.lockAt) parts.push(`Available until ${listTime(a.lockAt, now)}`);
  if (a.multipleDueDates) parts.push('Due Multiple Dates');
  else if (a.due) parts.push(`Due ${listTime(a.due, now)}`);
  const score = a.grade != null ? `Score: ${a.grade} out of ${a.points} points.`
    : a.submitted ? `Assignment not yet graded. ${a.points} points possible.` : `No submission for this assignment. ${a.points} points possible.`;
  const shown = a.grade != null ? `${a.grade}/${a.points} pts` : `-/${a.points} pts${a.submitted ? ' | Not Yet Graded' : ''}`;
  const items = parts.map((p) => `<div class="ig-details__item">${esc(p)}</div>`);
  items.push(`<div class="ig-details__item js-score"><span aria-hidden="true">${esc(shown)}</span><span class="screenreader-only">${esc(score)}</span></div>`);
  return items.join('<span class="sep"> | </span>');
}

function listRow(course: CanvasCourse, a: CanvasAssignment, now: Date): string {
  return `<li class="assignment"><div id="assignment_${a.id}" class="ig-row" data-item-id="${a.id}"><div class="ig-type-icon"><span class="screenreader-only">${typeLabel(a)}</span></div>
<div class="ig-info"><a href="${assignmentUrl(course, a)}" class="ig-title">${esc(a.title)}</a><div class="ig-details" id="assignment_details_${a.id}">${listDetails(a, now)}</div></div></div></li>`;
}

/** Where an item sits in the modules, for the Previous / Next links under its page. */
function moduleNav(course: CanvasCourse, matches: (item: CanvasModuleItem) => boolean): string {
  const n = neighbours(course, matches);
  if (!n) return '';
  const link = (href: string, label: string) => (href ? `<a href="${href}" aria-label="${label} Module Item">${label}</a>` : '');
  return `<nav aria-label="Module Navigation">${link(n.prev, 'Previous')} ${link(n.next, 'Next')}</nav>`;
}
/** The module items before and after the one that matches (their addresses, '' at an end), or null if it is in no module. */
function neighbours(course: CanvasCourse, matches: (item: CanvasModuleItem) => boolean): { prev: string; next: string } | null {
  const flat = (course.modules ?? []).flatMap((m) => m.items.map((item, i) => ({ item, id: moduleItemId(m, i) }))).filter(({ item }) => item.type !== 'SubHeader');
  const i = flat.findIndex(({ item }) => matches(item));
  if (i < 0) return null;
  const at = (k: number) => (flat[k] ? `${CANVAS}/courses/${course.id}/modules/items/${flat[k].id}` : '');
  return { prev: at(i - 1), next: at(i + 1) };
}
/** The module navigation in the real one's markup ('' when the item is in no module). */
const sequenceOf = (course: CanvasCourse, matches: (item: CanvasModuleItem) => boolean) => {
  const n = neighbours(course, matches);
  return n ? fragment('assignment-sequence', { ...n, course: { id: course.id } }) : '';
};
const moduleItemId = (m: CanvasModule, i: number) => m.id * 1000 + i + 1;

/** To Do items: his unsubmitted work due from two weeks ago on, and announcements of the last two weeks. */
function todoItems(state: CanvasState, now: Date, only?: CanvasCourse) {
  const from = new Date(now.getTime() - 14 * 864e5);
  const items: Array<{ when: Date; html: string }> = [];
  for (const c of only ? [only] : state.courses) {
    for (const a of c.assignments) {
      if (!a.due || a.multipleDueDates || a.submitted || at(a.due) < from) continue;
      const kind = kindOf(a) === 'quiz' ? 'Quiz' : kindOf(a) === 'discussion' ? 'Discussion' : 'Assignment';
      items.push({
        when: at(a.due),
        html: `<li><a href="/courses/${c.id}/assignments/${a.id}" aria-label="${kind}, ${esc(a.title)}">${esc(a.title)}</a><span>${esc(c.name)}</span>` +
          `<ul><li>${a.points} points</li><li>${shortTime(a.due, now)}</li></ul><button type="button">Dismiss ${esc(a.title)}</button></li>`,
      });
    }
    for (const n of c.announcements ?? []) {
      if (at(n.postedAt) < from || at(n.postedAt) > now) continue;
      items.push({
        when: at(n.postedAt),
        html: `<li><a href="/courses/${c.id}/discussion_topics/${n.id}" aria-label="Announcment, ${esc(n.title)}">${esc(n.title)}</a><span>${esc(c.name)}</span>` +
          `<ul><li>${shortTime(n.postedAt, now)}</li></ul><button type="button">Dismiss ${esc(n.title)}</button></li>`,
      });
    }
  }
  return items.sort((x, y) => x.when.getTime() - y.when.getTime()).map((x) => x.html);
}

/** The same To Do items as the real sidebar's model (icon, link, course, the line under it). */
function todoModel(state: CanvasState, now: Date, only?: CanvasCourse) {
  const from = new Date(now.getTime() - 14 * 864e5);
  const items: Array<{ when: number } & Record<string, unknown>> = [];
  for (const c of only ? [only] : state.courses) {
    for (const a of c.assignments) {
      if (!a.due || a.multipleDueDates || a.submitted || at(a.due) < from) continue;
      const kind = kindOf(a) === 'quiz' ? 'Quiz' : kindOf(a) === 'discussion' ? 'Discussion' : 'Assignment';
      items.push({
        when: at(a.due).getTime(), isAssignment: kind !== 'Discussion', isDiscussion: kind === 'Discussion', href: `/courses/${c.id}/assignments/${a.id}`,
        label: `${kind}, ${a.title}`, title: a.title, context: c.name, info: [{ text: `${a.points} points`, more: true }, { text: shortTime(a.due, now), more: false }],
      });
    }
    for (const n of c.announcements ?? []) {
      if (at(n.postedAt) < from || at(n.postedAt) > now) continue;
      items.push({
        when: at(n.postedAt).getTime(), isAnnouncement: true, href: `/courses/${c.id}/discussion_topics/${n.id}`,
        label: `Announcment, ${n.title}`, title: n.title, context: c.name, info: [{ text: shortTime(n.postedAt, now), more: false }],
      });
    }
  }
  const sorted = items.sort((x, y) => x.when - y.when);
  return { todo: sorted.slice(0, 7), todoMore: sorted.length > 7 };
}

function feedbackModel(state: CanvasState, only?: CanvasCourse) {
  return {
    feedback: (only ? [only] : state.courses).flatMap((c) => c.assignments.filter((a) => a.grade != null).map((a) => ({ c, a })))
      .sort((x, y) => (y.a.submitted ?? '').localeCompare(x.a.submitted ?? '')).slice(0, 3)
      .map(({ c, a }) => ({ href: `/courses/${c.id}/assignments/${a.id}/submissions/${userIdOf(state)}`, title: a.title, context: c.code, score: `${a.grade} out of ${a.points}` })),
  };
}

function todoList(items: string[]): string {
  if (!items.length) return '<h2>To Do</h2><p>Nothing for now</p>';
  const shown = items.slice(0, 7).join('');
  const more = items.slice(7);
  return `<h2>To Do</h2><ul id="planner-todosidebar-item-list">${shown}${more.length ? `<span id="todo-more" hidden>${more.join('')}</span>` : ''}</ul>` +
    (more.length ? '<button type="button" onclick="document.getElementById(\'todo-more\').hidden=false;this.remove()">Show All</button>' : '');
}

function recentFeedback(state: CanvasState, only?: CanvasCourse): string {
  const graded = (only ? [only] : state.courses).flatMap((c) => c.assignments.filter((a) => a.grade != null).map((a) => ({ c, a })))
    .sort((x, y) => (y.a.submitted ?? '').localeCompare(x.a.submitted ?? '')).slice(0, 3);
  const body = graded.length ? `<ul>${graded.map(({ c, a }) => `<li><a href="/courses/${c.id}/assignments/${a.id}/submissions/${userIdOf(state)}">${esc(a.title)}` +
    `<p>${esc(c.code)}</p><p><strong>${esc(a.grade)} out of ${a.points}</strong></p></a></li>`).join('')}</ul>` : '<ul><li>Nothing for now</li></ul>';
  return `<h2>Recent Feedback</h2>${body}`;
}

// ---------------------------------------------------------------------------------------------------- global pages

function dashboard(state: CanvasState, now: Date): SiteAnswer {
  const cards = state.courses.map((c) => `<div class="ic-DashboardCard"><a href="/courses/${c.id}"><h2>${esc(c.name)}</h2><span>${esc(c.code)}</span> <span>${esc(c.term ?? 'Fall 2026')}</span></a>
<button type="button">Choose a color or course nickname or move course card for ${esc(c.name)}</button><nav aria-label="Actions for ${esc(c.name)}">${
  [['Announcements', 'announcements'], ['Assignments', 'assignments'], ['Discussions', 'discussion_topics'], ['Files', 'files']]
    .map(([label, rest]) => `<a href="/courses/${c.id}/${rest}" aria-label="${label} - ${esc(c.name)}">${label}</a>`).join(' ')}</nav></div>`).join('');
  const COLORS = ['#0076B8', '#8F3E97', '#0B9BE3', '#BF32A4', '#E1185C', '#065D07', '#D41E00', '#7C4B2A'];
  return page(state, {
    title: 'Dashboard',
    skin: {
      kind: 'dashboard',
      data: () => ({
        cards: state.courses.map((c, i) => ({
          id: c.id, name: c.name, code: c.code, term: c.term ?? 'Fall 2026', color: COLORS[i % COLORS.length],
          unread: (c.announcements ?? []).filter((n) => !n.read).length || '',
        })),
        ...todoModel(state, now), ...feedbackModel(state),
      }),
    },
    main:`<h1>Dashboard</h1><button type="button">Switch to new dashboard view</button> <button type="button">Dashboard Options</button><div class="ic-DashboardCard__box">${cards}</div>`,
    aside: `${todoList(todoItems(state, now))}${recentFeedback(state)}<a href="/grades">View Grades</a>`,
  });
}

function coursesPage(state: CanvasState): SiteAnswer {
  const header = ['Favorite', 'Course', 'Nickname', 'Term', 'Enrolled as', 'Published']
    .map((h) => `<th scope="col"><a href="/courses?cc_order=asc&amp;cc_sort=${h.toLowerCase().replace(/ /g, '_')}&amp;focus=cc">${h} column, sorted none, click to sort</a></th>`).join('');
  const rows = state.courses.map((c) => `<tr><td><button type="button">Click to remove ${esc(c.name)} from the courses menu.</button></td>` +
    `<th scope="row"><a href="/courses/${c.id}">${esc(c.name)}</a></th><td></td><td>${esc(c.term ?? 'Fall 2026')}</td><td>Student</td><td>Yes <span class="screenreader-only">This course has been published.</span></td></tr>`).join('');
  return page(state, {
    title: 'Courses',
    skin: {
      kind: 'courses',
      data: () => ({
        courses: state.courses.map((c) => ({ id: c.id, name: c.name, term: c.term ?? 'Fall 2026', favoriteText: `Click to remove ${c.name} from the courses menu.` })),
        past: [],
      }),
    },
    main:`<h1>All Courses</h1><a href="/search/all_courses/">Browse More Courses</a><table id="my_courses_table"><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table>` +
      '<h2>Past Enrollments</h2><p>No past enrollments.</p>',
  });
}

/** The calendar: a month (or the agenda), drawn in the page from its events as the real one draws it. */
function calendar(state: CanvasState, now: Date): SiteAnswer {
  const events = state.courses.flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates).map((a) => ({
    course: c.name, title: a.title, due: a.due!, url: assignmentUrl(c, a), type: kindOf(a) === 'quiz' ? 'Quiz' : kindOf(a) === 'discussion' ? 'Discussion' : 'Assignment',
  })));
  const today = localNow(now).slice(0, 10);
  const script = `<script>
var EVENTS = ${JSON.stringify(events).replace(/</g, '\\u003c')}, TODAY = '${today}';
var MONTHS = ${JSON.stringify(MONTH)}, DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function esc(t){return String(t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function hashParam(k,d){var m=new RegExp(k+'=([^&]+)').exec(location.hash);return m?decodeURIComponent(m[1]):d;}
function short(t){var h=+t.slice(11,13),m=t.slice(14,16);if(h===23&&m==='59')return '';return (h%12||12)+(m==='00'?'':':'+m)+(h<12?'a':'p')+' ';}
function draw(){
  var view=hashParam('view_name','month'), start=hashParam('view_start',TODAY), y=+start.slice(0,4), mo=+start.slice(5,7)-1;
  document.getElementById('cal-title').firstChild.textContent=MONTHS[mo]+' '+y;
  document.querySelectorAll('[role=tab]').forEach(function(t){t.setAttribute('aria-selected',String(t.dataset.view===view));});
  var out='';
  if(view==='agenda'){
    var list=EVENTS.filter(function(e){return e.due.slice(0,10)>=start;}).sort(function(a,b){return a.due<b.due?-1:1;});
    var last='';out+='<div class="agenda">';
    list.forEach(function(e){var d=e.due.slice(0,10);if(d!==last){var dt=new Date(d+'T12:00:00');out+='<h3>'+['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][dt.getDay()]+', '+MONTHS[dt.getMonth()].slice(0,3)+' '+dt.getDate()+'</h3>';last=d;}
      var h=+e.due.slice(11,13),m=e.due.slice(14,16);out+='<div><a href="'+e.url+'">'+esc(e.title)+'</a> <span>Due '+(h%12||12)+(m==='00'?'':':'+m)+(h<12?'am':'pm')+'</span> <span>'+esc(e.course)+'</span></div>';});
    document.getElementById('cal-body').innerHTML=out+(list.length?'':'<p>No events after this date.</p>')+'</div>';return;
  }
  var first=new Date(y,mo,1), day=new Date(y,mo,1-first.getDay());
  out+='<table><thead><tr>'+DAYS.map(function(d){return '<th>'+d+'</th>';}).join('')+'</tr></thead><tbody>';
  for(var w=0;w<6;w++){
    var cells='',evs='',any=false;
    for(var i=0;i<7;i++){
      var iso=day.getFullYear()+'-'+String(day.getMonth()+1).padStart(2,'0')+'-'+String(day.getDate()).padStart(2,'0');
      cells+='<td>'+day.getDate()+'</td>';
      var mine=EVENTS.filter(function(e){return e.due.slice(0,10)===iso;});
      evs+='<td>'+mine.map(function(e){any=true;return '<span class="fc-event"> Calendar: '+esc(e.course)+' '+short(e.due)+e.type+' Title: '+esc(e.title)+'</span>';}).join('')+'</td>';
      day.setDate(day.getDate()+1);
    }
    out+='<tr>'+cells+'</tr>'+(any?'<tr>'+evs+'</tr>':'');
  }
  document.getElementById('cal-body').innerHTML=out+'</tbody></table>';
}
function go(view,start){location.hash='view_name='+view+'&view_start='+start;}
function shift(n){var s=hashParam('view_start',TODAY),d=new Date(+s.slice(0,4),+s.slice(5,7)-1+n,1);go(hashParam('view_name','month'),d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-01');}
window.addEventListener('hashchange',draw);draw();
</script>`;
  const colors = ['#0076B8', '#8F3E97', '#0B9BE3', '#BF32A4', '#E1185C', '#065D07', '#D41E00', '#7C4B2A'];
  const skinEvents = state.courses.flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates).map((a) => ({
    course: c.name, courseId: c.id, title: a.title, due: a.due!, url: assignmentUrl(c, a), done: !!a.submitted,
    icon: kindOf(a) === 'quiz' ? 'icon-quiz' : kindOf(a) === 'discussion' ? 'icon-discussion' : 'icon-assignment',
  })));
  const monthTitle = `${MONTH[now.getMonth()]} ${now.getFullYear()}`;
  return page(state, {
    title: 'Calendar',
    skin: {
      kind: 'calendar',
      data: () => ({
        monthTitle,
        calendars: [{ context: `user_${userIdOf(state)}`, name: state.user }, ...state.courses.map((c) => ({ context: `course_${c.id}`, name: c.name }))],
        colorStyles: [[`user_${userIdOf(state)}`, '#4a76b2'], ...state.courses.map((c, i) => [`course_${c.id}`, colors[i % colors.length]])]
          .map(([g, c]) => ` .group_${g}, .group_${g}:hover, .group_${g}:focus{ color: ${c}; border-color: ${c}; background-color: ${c}; } `).join('\n').replace(/^/, '<style>').replace(/$/, '</style>'),
      }),
      script: calendarScript({ events: skinEvents, today }),
    },
    main:`<h1>Calendar</h1><button type="button" onclick="go(hashParam('view_name','month'),TODAY)">Today</button> <button type="button" onclick="shift(-1)">Previous Month</button>
<button type="button" onclick="shift(1)">Next Month</button><h2 id="cal-title">Month<span class="screenreader-only"> click to change</span></h2>
<div role="tablist"><button role="tab" data-view="week" onclick="go('week',hashParam('view_start',TODAY))">Week</button><button role="tab" data-view="month" onclick="go('month',hashParam('view_start',TODAY))">Month</button>
<button role="tab" data-view="agenda" onclick="go('agenda',hashParam('view_start',TODAY))">Agenda</button></div><button type="button">Create New Event</button>
<div role="tabpanel" id="cal-body"></div>${script}`,
    aside: `<h2>Calendars</h2><ul>${state.courses.map((c) => `<li>${esc(c.name)}</li>`).join('')}</ul>`,
  });
}

// ---------------------------------------------------------------------------------------------------- course pages

function moduleList(course: CanvasCourse, now: Date): string {
  return (course.modules ?? []).map((m) => `<div class="context_module" id="context_module_${m.id}"><h2><button type="button" aria-expanded="true">${esc(m.name)}` +
    `<span class="screenreader-only"> toggle module visibility</span></button></h2><ul>${m.items.map((item, i) => {
      if (item.type === 'SubHeader') return `<li class="context_module_item">${esc(item.title)}</li>`;
      const a = item.type === 'Assignment' ? course.assignments.find((x) => x.id === Number(item.ref)) : undefined;
      const label = item.type === 'File' ? 'Attachment' : item.type === 'ExternalUrl' ? 'External Url' : a && kindOf(a) === 'quiz' ? 'Quiz' : a && kindOf(a) === 'discussion' ? 'Discussion' : item.type;
      const extra = a ? `<span class="details">${a.due && !a.multipleDueDates ? `${monthDay(at(a.due), now)} ` : ''}${a.points} pts</span>` : '';
      return `<li class="context_module_item"><span class="type_icon"><span class="screenreader-only">${label}</span></span>` +
        `<a href="/courses/${course.id}/modules/items/${moduleItemId(m, i)}">${esc(item.title)}</a>${extra}</li>`;
    }).join('')}</ul></div>`).join('') || '<p>No modules.</p>';
}

/** The modules as the real list's model: each item's type class (its icon), screen reader type, link, date and points. */
function modulesModel(course: CanvasCourse, now: Date) {
  return {
    modules: (course.modules ?? []).map((m) => ({
      id: m.id, name: m.name,
      items: m.items.map((item, i) => {
        const a = item.type === 'Assignment' ? course.assignments.find((x) => x.id === Number(item.ref)) : undefined;
        const [typeClass, typeLabel] = item.type === 'SubHeader' ? ['context_module_sub_header', ''] : item.type === 'File' ? ['attachment', 'Attachment']
          : item.type === 'Page' ? ['wiki_page', 'Page'] : item.type === 'ExternalUrl' ? ['external_url', 'External Url']
            : a && kindOf(a) === 'quiz' ? ['quiz', 'Quiz'] : a && kindOf(a) === 'discussion' ? ['discussion_topic', 'Discussion'] : ['assignment', 'Assignment'];
        return {
          id: moduleItemId(m, i), typeClass, typeLabel, title: item.title, href: item.type === 'SubHeader' ? '' : `/courses/${course.id}/modules/items/${moduleItemId(m, i)}`,
          due: a?.due && !a.multipleDueDates ? monthDay(at(a.due), now) : '', points: a ? `${a.points} pts` : '',
          docUrl: item.type === 'File' && /\.(pdf|docx?|pptx?|xlsx?|rtf|odt|epub)$/i.test(item.title) ? encodeURIComponent(`${CANVAS}/courses/${course.id}/files/${item.ref}/download?download_frd=1`) : '',
        };
      }),
    })),
  };
}

function courseHome(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  return page(state, {
    title: course.name, course, tab: 'Home', crumbs: [['Modules']],
    skin: { kind: 'course-home', data: () => ({ ...modulesModel(course, now), ...todoModel(state, now, course), ...feedbackModel(state, course) }) },
    main: `<h1>${esc(course.name)}</h1><span>${esc(course.name)}</span><h2>Course Modules</h2><button type="button" aria-expanded="true" aria-label="Collapse All Modules">Collapse All</button>${moduleList(course, now)}`,
    aside: `<a href="/courses/${course.id}?view=feed">View Course Stream</a><br><a href="${CANVAS}/calendar?include_contexts=course_${course.id}">View Course Calendar</a><br>` +
      `<a href="/courses/${course.id}?view=notifications">View Course Notifications</a>${todoList(todoItems(state, now, course))}${recentFeedback(state, course)}`,
  });
}

function modulesPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  return page(state, {
    title: `Course Modules: ${course.name}`, course, tab: 'Modules', crumbs: [['Modules']],
    skin: { kind: 'modules', data: () => modulesModel(course, now) },
    main: `<h1>Course Modules</h1><button type="button" aria-expanded="true" aria-label="Collapse All Modules">Collapse All</button>${moduleList(course, now)}`,
  });
}

/** /courses/<id>/modules/items/<item>: on to the item, as Canvas redirects. */
function moduleItem(course: CanvasCourse, itemId: string): SiteAnswer {
  for (const m of course.modules ?? []) {
    for (const [i, item] of m.items.entries()) {
      if (String(moduleItemId(m, i)) !== itemId) continue;
      const tag = `module_item_id=${itemId}`;
      if (item.type === 'Page') return { redirect: `${CANVAS}/courses/${course.id}/pages/${item.ref}?${tag}` };
      if (item.type === 'File') return { redirect: `${CANVAS}/courses/${course.id}/files/${item.ref}?${tag}` };
      if (item.type === 'ExternalUrl') return { redirect: String(item.ref) };
      if (item.type === 'Assignment') {
        const a = course.assignments.find((x) => x.id === Number(item.ref));
        return { redirect: `${a ? landingUrl(course, a) : `${CANVAS}/courses/${course.id}/assignments/${item.ref}`}?${tag}` };
      }
    }
  }
  return null;
}

/** Overdue, upcoming, undated and past, as a student's Assignments page groups them (and by type, its other view). */
function assignmentsPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  if (course.assignmentsBroken) return errorPage(state, course);
  const groups: Record<string, CanvasAssignment[]> = { 'Overdue Assignments': [], 'Upcoming Assignments': [], 'Undated Assignments': [], 'Past Assignments': [] };
  for (const a of course.assignments) {
    const locked = !!a.lockAt && at(a.lockAt) <= now;
    if (a.multipleDueDates) groups['Upcoming Assignments'].push(a);
    else if (!a.due) groups['Undated Assignments'].push(a);
    else if (at(a.due) >= now) groups['Upcoming Assignments'].push(a);
    else if (a.submitted || locked || submissionTypes(a).some((t) => ['on_paper', 'none'].includes(t))) groups['Past Assignments'].push(a);
    else groups['Overdue Assignments'].push(a);
  }
  const byDue = (x: CanvasAssignment, y: CanvasAssignment) => (x.due ?? '').localeCompare(y.due ?? '');
  for (const [name, list] of Object.entries(groups)) list.sort(name === 'Past Assignments' ? (x, y) => byDue(y, x) : byDue);
  const section = (name: string, list: CanvasAssignment[]) => `<div class="item-group-condensed"><h2><button type="button" aria-expanded="true">${esc(name)}` +
    `<span class="screenreader-only"> toggle assignment visibility</span></button></h2><ul class="ig-list">${list.map((a) => listRow(course, a, now)).join('')}</ul></div>`;
  const byDate = Object.entries(groups).filter(([, list]) => list.length).map(([name, list]) => section(name, list)).join('') || '<p>No assignments.</p>';
  const groupNames = [...new Set(course.assignments.map((a) => a.group ?? 'Assignments'))];
  const byType = groupNames.map((g) => section(g, course.assignments.filter((a) => (a.group ?? 'Assignments') === g).sort(byDue))).join('');
  const rowOf = (a: CanvasAssignment) => {
    const closed = !!a.lockAt && at(a.lockAt) <= now;
    const notYet = !!a.unlockAt && at(a.unlockAt) > now;
    const avail = closed ? ['Closed', null] : notYet ? ['Not available until', a.unlockAt!] : a.lockAt ? ['Available until', a.lockAt] : ['', null];
    return {
      id: a.id, url: assignmentUrl(course, a), title: a.title, typeLabel: typeLabel(a),
      icon: kindOf(a) === 'quiz' ? 'icon-quiz icon-Solid' : kindOf(a) === 'discussion' ? 'icon-discussion' : 'icon-assignment',
      availLabel: avail[0], availTime: avail[1] ? listTime(avail[1], now) : '', availIso: iso(avail[1]) ?? '',
      dueLabel: a.due || a.multipleDueDates ? 'Due' : '', dueTime: a.multipleDueDates ? 'Multiple Dates' : a.due ? listTime(a.due, now) : '', dueIso: iso(a.due) ?? '',
      scoreDisplay: a.grade != null ? `${a.grade}/${a.points} pts` : `-/${a.points} pts`, gradeDisplay: a.grade == null && a.submitted ? 'Not Yet Graded' : '',
      scoreText: a.grade != null ? `Score: ${a.grade} out of ${a.points} points.` : a.submitted ? `Assignment not yet graded. ${a.points} points possible.` : `No submission for this assignment. ${a.points} points possible.`,
    };
  };
  const view = course.showBy ?? 'date';
  const skinGroups = [
    ...Object.entries(groups).filter(([, list]) => list.length).map(([name, list]) => ({ key: name.split(' ')[0].toLowerCase(), name, view: 'date', rows: list.map(rowOf) })),
    ...groupNames.map((g) => ({ key: String(groupIdOf(course, g)), name: g, view: 'type', rows: course.assignments.filter((a) => (a.group ?? 'Assignments') === g).sort(byDue).map(rowOf) })),
  ].map((g) => ({ ...g, style: g.view === view ? '' : 'display: none;' }));
  const label = 'Search assignments. As you type in this field, the list of assignments will be automatically filtered to only include those whose names match your input.';
  return page(state, {
    title: `Assignments: ${course.name}`, course, tab: 'Assignments', crumbs: [['Assignments']],
    skin: { kind: 'assignments', data: () => ({ groups: skinGroups }), script: ASSIGNMENTS_SCRIPT },
    main: `<h1 class="screenreader-only">Assignments</h1><label for="search_term" class="screenreader-only">Search for Assignment</label>
<input type="text" id="search_term" placeholder="Search..." aria-label="${label}">
<div role="radiogroup" aria-label="Show By"><span>Show By</span><input type="radio" id="show_by_date" name="show_by" value="date" checked><label for="show_by_date">Show by Date</label>
<input type="radio" id="show_by_type" name="show_by" value="type"><label for="show_by_type">Show by Type</label></div>
<div id="by-date">${byDate}</div><div id="by-type" hidden>${byType}</div>
<script>
document.querySelectorAll('[name=show_by]').forEach(function(r){r.addEventListener('change',function(){var t=document.getElementById('show_by_type').checked;document.getElementById('by-date').hidden=t;document.getElementById('by-type').hidden=!t;});});
document.getElementById('search_term').addEventListener('input',function(e){var q=e.target.value.toLowerCase();document.querySelectorAll('li.assignment').forEach(function(li){li.hidden=q&&li.textContent.toLowerCase().indexOf(q)<0;});});
</script>`,
  });
}

/** The rich content editor (TinyMCE) Canvas mounts for a text entry, with the `tinymce` global its pages have once it is up. */
const EDITOR = `<div class="rce-wrapper" id="submission_body_rce"><div role="menubar" aria-label="Menu Bar"><button type="button">Edit</button><button type="button">View</button>
<button type="button">Insert</button><button type="button">Format</button><button type="button">Tools</button><button type="button">Table</button></div>
<div role="toolbar" aria-label="Formatting Toolbar"><button type="button" aria-label="Bold">B</button><button type="button" aria-label="Italic">I</button><button type="button" aria-label="Underline">U</button></div>
<iframe id="submission_body_ifr" title="Rich Text Area" style="width:100%;height:240px;border:1px solid #c7cdd1" srcdoc="&lt;!doctype html&gt;&lt;html&gt;&lt;body id=&quot;tinymce&quot; class=&quot;mce-content-body&quot; data-id=&quot;submission_body&quot; contenteditable=&quot;true&quot; role=&quot;textbox&quot; aria-multiline=&quot;true&quot; aria-label=&quot;Rich Text Area. Press ALT+0 for Rich Content Editor shortcuts.&quot;&gt;&lt;p&gt;&lt;br data-mce-bogus=&quot;1&quot;&gt;&lt;/p&gt;&lt;/body&gt;&lt;/html&gt;"></iframe>
<textarea id="submission_body" name="submission[body]" style="display:none" aria-hidden="true"></textarea><div class="rce-statusbar"><span id="rce-words">0 words</span></div></div>`;

const EDITOR_SCRIPT = `<script>
(function(){
  var ta=null, fr=null;
  function find(){ta=document.getElementById('submission_body');fr=document.getElementById('submission_body_ifr');}
  find();
  function body(){return fr && fr.contentDocument ? fr.contentDocument.body : null;}
  function empty(h){return !h || /^\\s*<p>(<br[^>]*>|&nbsp;|\\s)*<\\/p>\\s*$/i.test(h);}
  var editor={id:'submission_body',
    getBody:body, getDoc:function(){return fr.contentDocument;}, getWin:function(){return fr.contentWindow;}, getElement:function(){return ta;}, getContainer:function(){return document.getElementById('submission_body_rce');},
    getContent:function(){var b=body();if(!b)return ta.value;var h=b.innerHTML.replace(/ data-mce-bogus="1"/g,'');return empty(h)?'':h;},
    setContent:function(h){var b=body();if(b)b.innerHTML=empty(h)?'<p><br data-mce-bogus="1"></p>':h;this.save();return h;},
    insertContent:function(h){var b=body();if(b){if(empty(b.innerHTML))b.innerHTML='';b.insertAdjacentHTML('beforeend',/^\\s*</.test(h)?h:'<p>'+h+'</p>');}this.save();},
    save:function(){ta.value=this.getContent();var w=(body()&&body().innerText.trim())?body().innerText.trim().split(/\\s+/).length:0;document.getElementById('rce-words').textContent=w+' words';return ta.value;},
    focus:function(){var b=body();if(b)b.focus();}, isDirty:function(){return true;}, setDirty:function(){}, on:function(){}, off:function(){}, fire:function(){}, dispatch:function(){},
    initialized:true, mode:{get:function(){return 'design';}}, selection:{select:function(){},collapse:function(){},getContent:function(){return '';}}};
  window.tinymce={majorVersion:'7',minorVersion:'2.1',activeEditor:null,editors:[],
    get:function(id){if(id===undefined)return this.editors;return this.editors.filter(function(e){return e.id===id;})[0]||null;},
    triggerSave:function(){this.editors.forEach(function(e){e.save();});}, init:function(){return Promise.resolve(this.editors);}, EditorManager:null};
  window.tinymce.EditorManager=window.tinymce;
  function up(){var b=body();if(!b)return false;b.addEventListener('input',function(){editor.save();});b.addEventListener('blur',function(){editor.save();});window.tinymce.editors=[editor];window.tinymce.activeEditor=editor;return true;}
  window.__startEditor=function(){find();if(!fr)return;if(!up())fr.addEventListener('load',up);};
  document.querySelectorAll('form.submit_assignment_form').forEach(function(f){f.addEventListener('submit',function(){if(window.tinymce.activeEditor)window.tinymce.activeEditor.save();});});
})();
</script>`;

function submitArea(course: CanvasCourse, a: CanvasAssignment): string {
  const action = `/courses/${course.id}/assignments/${a.id}/submissions`;
  const tabs = [takesText(a) ? '<li><a href="#submit_online_text_entry_form" class="submit_online_text_entry_option">Text Entry</a></li>' : '',
    takesFile(a) ? '<li><a href="#submit_online_upload_form" class="submit_online_upload_option">File Upload</a></li>' : ''].join('');
  const comment = '<textarea class="submission_comment_textarea" placeholder="Comments..." title="Additional comments" name="submission[comment]"></textarea>';
  const text = takesText(a) ? `<form id="submit_online_text_entry_form" class="submit_assignment_form" action="${action}" accept-charset="UTF-8" method="post">
<input type="hidden" name="authenticity_token" value="results-token"><input value="online_text_entry" type="hidden" name="submission[submission_type]" id="submission_submission_type">
<table class="formtable" style="width:100%"><tbody><tr><td>Copy and paste or type your submission right here.</td></tr><tr><td><div id="submission_body_mount">${EDITOR}</div></td></tr>
<tr><td>${comment}</td></tr><tr><td class="button-container"><button type="button" class="cancel_button btn">Cancel</button> <button type="submit" class="btn btn-primary">Submit Assignment</button></td></tr></tbody></table></form>` : '';
  const file = takesFile(a) ? `<form id="submit_online_upload_form" class="submit_assignment_form" action="${action}" enctype="multipart/form-data" method="post"${takesText(a) ? ' hidden' : ''}>
<input type="hidden" name="authenticity_token" value="results-token"><input value="online_upload" type="hidden" name="submission[submission_type]">
<p>Upload a file, or choose a file you've already uploaded.</p><label for="attachment_uploaded_data">File Upload</label><input type="file" id="attachment_uploaded_data" name="attachments[0][uploaded_data]">
${comment}<div class="button-container"><button type="button" class="cancel_button btn">Cancel</button> <button type="submit" class="btn btn-primary">Submit Assignment</button></div></form>` : '';
  return `<div id="submit_assignment" style="display:none" data-asset_string="assignment_${a.id}"><div class="content" id="submit_assignment_tabs"><ul>${tabs}</ul>${text}${file}</div></div>
<script>
document.querySelectorAll('.submit_assignment_link').forEach(function(b){b.addEventListener('click',function(){document.getElementById('submit_assignment').style.display='block';b.style.display='none';if(window.__startEditor)window.__startEditor();});});
document.querySelectorAll('#submit_assignment_tabs > ul a').forEach(function(t){t.addEventListener('click',function(e){e.preventDefault();document.querySelectorAll('#submit_assignment_tabs form').forEach(function(f){f.hidden=('#'+f.id)!==t.getAttribute('href');});});});
document.querySelectorAll('.cancel_button').forEach(function(b){b.addEventListener('click',function(){document.getElementById('submit_assignment').style.display='none';document.querySelectorAll('.submit_assignment_link').forEach(function(x){x.style.display='';});});});
</script>${takesText(a) ? EDITOR_SCRIPT : ''}`;
}

/** An external tool's launch form, as the real page has it (seen Dec 11 2026): hidden fields and the Load button. */
function toolForm(a: CanvasAssignment): string {
  if (!a.tool) return '';
  const t = a.tool;
  const host = new URL(t.login);
  const field = (name: string, value: string) => `<input type="hidden" name="${name}" id="${name}" value="${esc(value)}" autocomplete="off">`;
  const hint = Buffer.from(JSON.stringify({ assignment_id: a.id, canvas_domain: 'rutgers.instructure.com' })).toString('base64url');
  return `<div class="tool_content_wrapper"><form action="${esc(t.login)}" class="hide" method="POST" target="${t.newTab === false ? 'tool_content' : '_blank'}" id="tool_form_${a.id % 1000}" ` +
    `data-tool-launch-type="${t.newTab === false ? 'iframe' : 'window'}" data-tool-id="${esc(host.host)}" data-tool-path="${esc(host.pathname)}" data-message-type="tool_launch" style="display: block;">` +
    field('iss', 'https://canvas.instructure.com') + field('login_hint', `results${a.id}`) + field('client_id', '10000000000326') +
    field('lti_deployment_id', '4242:results') + field('target_link_uri', t.target) + field('lti_message_hint', `eyJ0eXAiOiJKV1QifQ.${hint}.results`) +
    field('canvas_environment', 'prod') + field('canvas_region', 'us-east-1') + field('lti_storage_target', 'post_message_forwarding') +
    `<div style="margin-bottom: 20px;"><div class="load_tab">This tool needs to be loaded in a new browser window<div style="margin: 10px 0;">` +
    `<button class="btn" type="submit" data-expired_message="The session for this tool has expired. Please reload the page to access the tool again">Load ${esc(a.title)} in a new window</button>` +
    `</div></div><div class="tab_loaded" style="display: none;">This tool was successfully loaded in a new browser window. Reload the page to access the tool again.</div></div></form></div>`;
}

function availability(a: CanvasAssignment, now: Date): string {
  if (a.unlockAt && a.lockAt) return `${shortTime(a.unlockAt, now)} - ${shortTime(a.lockAt, now)}`;
  if (a.lockAt) return `until ${shortTime(a.lockAt, now)}`;
  if (a.unlockAt) return `after ${shortTime(a.unlockAt, now)}`;
  return '';
}

function assignmentPage(state: CanvasState, course: CanvasCourse, a: CanvasAssignment, now: Date): SiteAnswer {
  if (a.broken) return errorPage(state, course);
  const types = submissionTypes(a);
  const notYet = !!a.unlockAt && at(a.unlockAt) > now;
  const closed = !!a.lockAt && at(a.lockAt) <= now;
  const submittable = !notYet && !closed && (takesText(a) || takesFile(a));
  const facts = [
    `<li><span class="title">Due</span> <span class="value">${a.multipleDueDates ? 'Multiple Due Dates' : a.due ? esc(dueBy(a.due, now)) : 'No Due Date'}</span></li>`,
    `<li><span class="title">Points</span> <span class="value">${a.points}</span></li>`,
    types.includes('none') ? '' : `<li><span class="title">Submitting</span> <span class="value">${esc(a.submissionTypes ?? 'a file upload')}</span></li>`,
    a.unlockAt || a.lockAt ? `<li><span class="title">Available</span> <span class="value">${esc(availability(a, now))}</span></li>` : '',
  ].join('');
  const lock = notYet ? `<p class="lock_explanation">This assignment is locked until ${shortTime(a.unlockAt!, now)}.</p>`
    : closed ? `<p class="lock_explanation">This assignment was locked ${shortTime(a.lockAt!, now)}.</p>` : '';
  const description = notYet ? '' : `<div class="description user_content">${a.description || 'No additional details were added for this assignment.'}</div>`;
  const button = submittable ? `<button type="button" class="submit_assignment_link btn btn-primary">${a.submitted ? 'New Attempt' : 'Start Assignment'}</button>` : '';
  const aside = a.submitted || a.grade != null
    ? `<h2>Submission</h2><div class="details">${a.submitted ? `<span>Submitted!</span> <span>${shortTime(a.submitted, now)}</span>` : ''}` +
      `<a href="/courses/${course.id}/assignments/${a.id}/submissions/${userIdOf(state)}">Submission Details</a>` +
      `${a.grade != null ? `<div>Grade: ${esc(a.grade)} (${a.points} pts possible)</div><div>Graded Anonymously: no</div>` : ''}<h3>Comments:</h3><p>No Comments</p></div>`
    : '';
  const dueValue = a.multipleDueDates ? 'Multiple Due Dates' : a.due
    ? (() => { const [date, time] = dueBy(a.due!, now).split(' by '); return `<span class="date_text"> <span class="display_date">${esc(date)}</span> by <span class="display_time">${esc(time)}</span> </span><!-- -->`; })()
    : 'No Due Date';
  const graded = a.grade != null;
  const online = takesText(a) || takesFile(a);
  const sidebar = a.submitted || graded ? fragment('assignment-sidebar', {
    status: graded && !online ? '' : a.submitted ? 'Submitted!' : 'Not Submitted!', icon: a.submitted ? 'icon-check' : 'icon-x',
    submittedAt: a.submitted ? shortTime(a.submitted, now) : '', detailsUrl: `/courses/${course.id}/assignments/${a.id}/submissions/${userIdOf(state)}`,
    grade: graded ? String(a.grade) : '', possible: `(${a.points} pts possible)`, course: { id: course.id },
  }) : '';
  const due = a.due ? at(a.due) : null;
  return page(state, {
    title: a.title, course, tab: 'Assignments', crumbs: [['Assignments', `/courses/${course.id}/assignments`], [a.title]],
    skin: {
      kind: 'assignment',
      data: () => ({
        id: a.id, title: a.title, button: submittable ? (a.submitted ? 'New Attempt' : 'Start Assignment') : '',
        facts: [
          { label: 'Due', value: dueValue }, { label: 'Points', value: String(a.points) },
          ...(types.includes('none') ? [] : [{ label: 'Submitting', value: esc(a.submissionTypes ?? 'a file upload') }]),
          ...(a.unlockAt || a.lockAt ? [{ label: 'Available', value: ` ${esc(availability(a, now))} ` }] : []),
        ],
        lockText: notYet ? `This assignment is locked until ${shortTime(a.unlockAt!, now)}.` : closed ? `This assignment was locked ${shortTime(a.lockAt!, now)}.` : '',
        // An external tool's launch form follows the description (in the pack's page, inside its slot).
        showDescription: !notYet, description: (a.description || 'No additional details were added for this assignment.') + (closed || notYet ? '' : toolForm(a)),
        timestamp: due ? String(Math.floor(due.getTime() / 1000)) : '', dueDateString: due ? `${pad(due.getMonth() + 1)}/${pad(due.getDate())}/${due.getFullYear()}` : '',
        dueTimeString: due ? `${pad(due.getHours() % 12 || 12)}:${pad(due.getMinutes())}${due.getHours() < 12 ? 'am' : 'pm'}` : '',
        submittable, takesText: takesText(a), takesFile: takesFile(a), action: `/courses/${course.id}/assignments/${a.id}/submissions`,
        sidebar, sequence: sequenceOf(course, (item) => item.type === 'Assignment' && Number(item.ref) === a.id),
      }),
      script: submittable ? startAssignmentScript(EDITOR, takesText(a) ? EDITOR_SCRIPT : '') : '',
    },
    main: `<h1 class="title">${esc(a.title)}</h1>${button}<ul class="student-assignment-overview">${facts}</ul>${lock}${description}${closed || notYet ? '' : toolForm(a)}${submittable ? submitArea(course, a) : ''}` +
      moduleNav(course, (item) => item.type === 'Assignment' && Number(item.ref) === a.id),
    aside,
  });
}

function submissionDetails(state: CanvasState, course: CanvasCourse, a: CanvasAssignment, now: Date): SiteAnswer {
  const body = a.submittedBody !== undefined ? `<div class="submission-body user_content">${a.submittedBody}</div>`
    : a.submittedFile ? `<p>${esc(a.submittedFile)}</p>` : a.submitted ? '' : '<p>No Submission</p>';
  return page(state, {
    title: `${a.title}: ${state.user}`, course, tab: 'Grades', crumbs: [['Assignments', `/courses/${course.id}/assignments`], [a.title, `/courses/${course.id}/assignments/${a.id}`], ['Submissions']],
    main: `<h1>Submission Details</h1><a href="/courses/${course.id}/assignments/${a.id}">Back to Assignment Details</a><h2>${esc(a.title)}</h2>` +
      `${a.submitted ? `<p>Submitted ${shortTime(a.submitted, now)}</p>` : ''}${a.grade != null ? `<p>Grade: ${esc(a.grade)} / ${a.points}</p>` : ''}${body}`,
  });
}

/** A classic quiz's landing page (it is never started here). */
function quizPage(state: CanvasState, course: CanvasCourse, a: CanvasAssignment, now: Date): SiteAnswer {
  if (a.broken) return errorPage(state, course);
  const closed = !!a.lockAt && at(a.lockAt) <= now;
  const notYet = !!a.unlockAt && at(a.unlockAt) > now;
  const facts = [
    `<li><span class="title">Due</span> <span class="value">${a.multipleDueDates ? 'Multiple Due Dates' : a.due ? esc(dueAt(a.due, now)) : 'No due date'}</span></li>`,
    `<li><span class="title">Points</span> <span class="value">${a.points}</span></li>`, `<li><span class="title">Questions</span> <span class="value">${a.questions ?? 10}</span></li>`,
    a.unlockAt || a.lockAt ? `<li><span class="title">Available</span> <span class="value">${esc(availability(a, now))}</span></li>` : '',
    `<li><span class="title">Time Limit</span> <span class="value">${a.timeLimit ? `${a.timeLimit} Minutes` : 'None'}</span></li>`,
    a.attempts ? `<li><span class="title">Allowed Attempts</span> <span class="value">${a.attempts}</span></li>` : '',
  ].join('');
  const status = closed ? `<p>This quiz was locked ${shortTime(a.lockAt!, now)}.</p>` : notYet ? `<p>This quiz is locked until ${shortTime(a.unlockAt!, now)}.</p>`
    : a.submitted ? '' : `<a href="/courses/${course.id}/quizzes/${quizIdOf(a)}/take?user_id=${userIdOf(state)}" class="btn btn-primary" id="take_quiz_link" data-method="post">Take the Quiz</a>`;
  const dueText = a.multipleDueDates ? 'Multiple Due Dates' : a.due ? dueAt(a.due, now) : 'No due date';
  return page(state, {
    title: `${a.title}: ${course.name}`, course, tab: 'Quizzes', crumbs: [['Quizzes', `/courses/${course.id}/quizzes`], [a.title]],
    skin: {
      kind: 'quiz',
      data: () => ({
        title: a.title,
        facts: [
          { label: 'Due', value: ` <span data-tooltip="" data-html-tooltip-title="${esc(dueText)}"> ${esc(dueText)} </span> ` }, { label: 'Points', value: String(a.points) },
          { label: 'Questions', value: String(a.questions ?? 10) },
          ...(a.unlockAt || a.lockAt ? [{ label: 'Available', value: ` ${esc(availability(a, now))} ` }] : []),
          { label: 'Time Limit', value: a.timeLimit ? ` ${a.timeLimit} Minutes ` : ' None ' },
          ...(a.attempts ? [{ label: 'Allowed Attempts', value: ` ${a.attempts} ` }] : []),
        ],
        description: a.description,
        lockText: closed ? `This quiz was locked ${shortTime(a.lockAt!, now)}.` : notYet ? `This quiz is locked until ${shortTime(a.unlockAt!, now)}.` : '',
        attempts: !!a.submitted, attemptUrl: `/courses/${course.id}/quizzes/${quizIdOf(a)}/history?version=1`, attemptTime: '20 minutes',
        attemptScore: `${a.grade ?? '-'} out of ${a.points}`, score: a.grade ?? '-', points: a.points,
        takeUrl: closed || notYet || a.submitted ? '' : `/courses/${course.id}/quizzes/${quizIdOf(a)}/take?user_id=${userIdOf(state)}`,
        sequence: sequenceOf(course, (item) => item.type === 'Assignment' && Number(item.ref) === a.id),
      }),
    },
    main: `<h1>${esc(a.title)}</h1><ul class="quiz_details">${facts}</ul><h2>Instructions</h2><div role="region" aria-label="Quiz Instructions" class="description user_content">${a.description}</div>${status}` +
      moduleNav(course, (item) => item.type === 'Assignment' && Number(item.ref) === a.id),
  });
}

function quizzesPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const quizzes = course.assignments.filter((a) => kindOf(a) === 'quiz');
  const rows = quizzes.map((a) => {
    const closed = !!a.lockAt && at(a.lockAt) <= now;
    return `<li><span class="screenreader-only">Quiz</span><a href="${landingUrl(course, a)}">${esc(a.title)}</a> <span>${closed ? 'Closed ' : ''}` +
      `${a.multipleDueDates ? 'Due Multiple Dates' : a.due ? `Due ${listTime(a.due, now)}` : ''} ${a.points} pts ${a.questions ?? 10} Questions</span></li>`;
  }).join('');
  return page(state, {
    title: `Quizzes: ${course.name}`, course, tab: 'Quizzes', crumbs: [['Quizzes']],
    skin: {
      kind: 'quizzes',
      data: () => ({
        quizzes: quizzes.map((a) => {
          const closed = !!a.lockAt && at(a.lockAt) <= now;
          const notYet = !!a.unlockAt && at(a.unlockAt) > now;
          return {
            id: quizIdOf(a), url: landingUrl(course, a), title: a.title,
            availLabel: closed ? 'Closed' : notYet ? `Not available until ${listTime(a.unlockAt!, now)}` : a.lockAt ? `Available until ${listTime(a.lockAt, now)}` : '',
            due: a.multipleDueDates ? 'Multiple Dates' : a.due ? listTime(a.due, now) : '', dueIso: iso(a.due) ?? '',
            points: `${a.points} pts`, questions: `${a.questions ?? 10} Question${(a.questions ?? 10) === 1 ? '' : 's'}`,
          };
        }),
      }),
    },
    main: `<h1>Quizzes</h1><label for="searchTerm" class="screenreader-only">Search for Quiz</label><input type="search" id="searchTerm" aria-label="Search for Quiz">` +
      `<h2><button type="button" aria-expanded="true">Assignment Quizzes<span class="screenreader-only"> toggle quiz visibility</span></button></h2><ul>${rows || '<li>No quizzes</li>'}</ul>`,
  });
}

/** A discussion topic's page: an announcement, or a graded discussion. */
function topicPage(state: CanvasState, course: CanvasCourse, t: { id: number; title: string; body: string; postedAt: LocalTime; author: string; announcement: boolean; a?: CanvasAssignment }, now: Date): SiteAnswer {
  if (t.a?.broken) return errorPage(state, course);
  const graded = t.a ? `<button type="button">Due ${t.a.due ? esc(monthDay(at(t.a.due), now)) : 'No Due Date'}</button> <span>${t.a.points} point${t.a.points === 1 ? '' : 's'}</span>` : '';
  const stamp = (time: LocalTime) => `${monthDay(at(time), now)} ${clock(at(time))}`;
  const day = (time: LocalTime) => monthDay(at(time), now);
  const ta = t.a;
  return page(state, {
    title: `Topic: ${t.title}`, course, tab: t.announcement ? 'Announcements' : 'Discussions',
    skin: {
      kind: t.announcement ? 'announcement' : 'discussion',
      data: () => ({
        id: t.id, title: t.title, body: t.body, author: t.author, initials: t.author.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase(),
        authorUrl: `/courses/${course.id}/users/1`, posted: stamp(t.postedAt), postedIso: iso(t.postedAt),
        due: ta?.due ? stamp(ta.due) : 'No Due Date',
        availability: ta?.unlockAt && ta.lockAt ? `Available from ${day(ta.unlockAt)} until ${day(ta.lockAt)}` : ta?.lockAt ? `Available until ${day(ta.lockAt)}` : '',
        pointsText: ta ? `${ta.points} point${ta.points === 1 ? '' : 's'} possible` : '', replies: '',
        sequence: ta ? sequenceOf(course, (item) => item.type === 'Assignment' && Number(item.ref) === ta.id) : '',
      }),
    },
    crumbs: [[t.announcement ? 'Announcements' : 'Discussions', `/courses/${course.id}/${t.announcement ? 'announcements' : 'discussion_topics'}`], [t.title]],
    main: `<div role="region" aria-label="Splitscreen View Content"><button type="button">View Split Screen</button> <button type="button" aria-expanded="true">Collapse Threads</button>
<label>Filter by <select aria-label="Filter by"><option>All</option><option>Unread</option></select></label> <input type="text" aria-label="Search entries or author..." placeholder="Search entries or author...">
<label>Sort by <select aria-label="Sort by"><option>${t.announcement ? 'Oldest First' : 'Newest First'}</option></select></label>${graded}
<a href="/courses/${course.id}/users/1">${esc(t.author)}</a><ul><li>Author</li><li>Teacher</li></ul><span>Posted ${esc(`${monthDay(at(t.postedAt), now)} ${clock(at(t.postedAt))}`)}</span>
<h1>Discussion Topic: ${esc(t.title)}</h1><div class="user_content">${t.body}</div>${t.announcement ? '<p>This topic is closed for comments.</p>' : '<button type="button">Reply</button>'}</div>` +
      (t.a ? moduleNav(course, (item) => item.type === 'Assignment' && Number(item.ref) === t.a!.id) : ''),
  });
}

function announcementsPage(state: CanvasState, course: CanvasCourse): SiteAnswer {
  const list = [...(course.announcements ?? [])].filter((a) => a.postedAt).sort((x, y) => y.postedAt.localeCompare(x.postedAt));
  const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const body = list.map((a) => `<div class="ic-announcement-row"><img alt="${esc(a.author ?? course.instructor ?? 'Instructor')}" src="/images/messages/avatar-50.png">` +
    `<a href="${announcementUrl(course, a)}"><h3>${a.read ? '' : 'unread, '}${esc(a.title)}</h3></a><span>All Sections ${esc(plain(a.body).slice(0, 180))}</span>` +
    `<p>Posted on:</p><p>${esc(longStamp(a.postedAt))}</p></div>`).join('');
  return page(state, {
    title: `Announcements: ${course.name}`, course, tab: 'Announcements', crumbs: [['Announcements']],
    skin: {
      kind: 'announcements',
      data: () => ({
        announcements: list.map((a) => {
          const author = a.author ?? course.instructor ?? 'Instructor';
          return {
            author, initials: author.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase(), url: announcementUrl(course, a), unread: !a.read,
            title: a.title, courseName: 'All Sections', preview: esc(plain(a.body).slice(0, 180)), posted: longStamp(a.postedAt),
          };
        }),
      }),
    },
    main: `<h1>Announcements</h1><label>Announcement Filter <select aria-label="Announcement Filter"><option>All</option><option>Unread</option></select></label>
<input type="text" aria-label="Search discussions by title" placeholder="Search..."><button type="button">Mark All as Read</button> <button type="button">External Feeds</button>
<h2 class="screenreader-only">Announcements List</h2>${body || '<p>No announcements</p>'}`,
  });
}

function discussionsPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const graded = course.assignments.filter((a) => kindOf(a) === 'discussion');
  const rows = graded.map((a) => `<li><a href="${landingUrl(course, a)}">${esc(a.title)}</a> <span>${a.due ? `Due ${listTime(a.due, now)}` : ''}</span></li>`).join('');
  return page(state, {
    title: `Course Discussions: ${course.name}`, course, tab: 'Discussions', crumbs: [['Discussions']],
    skin: {
      kind: 'discussions',
      data: () => ({
        discussions: graded.map((a) => {
          const stamp = (time: LocalTime) => { const d = at(time); return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`; };
          const closed = !!a.lockAt && at(a.lockAt) <= now;
          const notYet = !!a.unlockAt && at(a.unlockAt) > now;
          return {
            id: topicIdOf(a), url: landingUrl(course, a), title: a.title, unread: 0, total: 0, unreadText: '0 unread replies', totalText: '0 total replies', lastPost: '',
            availability: closed ? 'No longer available' : notYet ? `Not available until ${stamp(a.unlockAt!)}` : a.lockAt ? `Available until ${stamp(a.lockAt)}` : '',
            due: a.due ? stamp(a.due) : '',
          };
        }),
      }),
    },
    main: `<h1 class="screenreader-only">Discussions</h1><input type="text" aria-label="Search discussions by title" placeholder="Search..."><h2>Discussions</h2><ul>${rows || '<li>There are no discussions to show in this section.</li>'}</ul>`,
  });
}

function wikiPage(state: CanvasState, course: CanvasCourse, p: CanvasPage): SiteAnswer {
  return page(state, {
    title: `${p.title}: ${course.name}`, course, tab: 'Pages', crumbs: [['Pages', `/courses/${course.id}/pages`], [p.title]],
    skin: {
      kind: 'page',
      data: () => ({ id: 400000 + (course.pages ?? []).indexOf(p), title: p.title, body: p.body, sequence: sequenceOf(course, (item) => item.type === 'Page' && item.ref === p.slug) }),
    },
    main: `<a href="/courses/${course.id}/pages">View All Pages</a><h1 class="page-title">${esc(p.title)}</h1><div class="show-content user_content">${p.body}</div>` +
      moduleNav(course, (item) => item.type === 'Page' && item.ref === p.slug),
  });
}

function pagesList(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const rows = (course.pages ?? []).map((p) => `<tr><td><a href="${pageUrl(course, p)}">${esc(p.title)}</a></td><td>${p.updatedAt ? esc(shortTime(p.updatedAt, now)) : ''}</td></tr>`).join('');
  return page(state, {
    title: `Pages: ${course.name}`, course, tab: 'Pages', crumbs: [['Pages']],
    skin: {
      kind: 'pages',
      data: () => ({
        pages: (course.pages ?? []).map((p, i) => {
          const when = p.updatedAt ? monthDay(at(p.updatedAt), now).replace(/^(\w+ \d+)$/, `$1, ${now.getFullYear()}`) : '';
          return { id: 400000 + i, url: pageUrl(course, p), title: p.title, created: when, edited: when, by: course.instructor ?? 'Instructor' };
        }),
      }),
    },
    main: `<h1 class="screenreader-only">Pages</h1><table><caption class="screenreader-only">Pages</caption><thead><tr><th>Page title</th><th>Last edit</th></tr></thead><tbody>${rows || '<tr><td>No pages created yet.</td></tr>'}</tbody></table>`,
  });
}

const sizeOf = (f: CanvasFile) => {
  const bytes = /\.pdf$/i.test(f.name) ? pdf(f.text).length : Buffer.byteLength(f.text);
  return bytes < 1024 ? `${bytes} Bytes` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
};

function filesPage(state: CanvasState, course: CanvasCourse, folder?: string): SiteAnswer {
  const files = course.files ?? [];
  const inHere = files.filter((f) => (f.folder ?? '') === (folder ?? ''));
  const folders = folder ? [] : [...new Set(files.map((f) => f.folder).filter((x): x is string => !!x))].sort();
  const created = (list: CanvasFile[]) => list.map((f) => f.uploadedAt).sort()[0];
  const row = (kind: 'Folder' | 'File', name: string, href: string, made: string, size: string) => `<tr><th scope="row"><input type="checkbox" aria-label="${kind} ${esc(name)}"> ${kind} ${esc(name)}</th>` +
    `<td><span class="screenreader-only">Name:</span> <a href="${href}">${kind === 'Folder' ? '<img alt="Folder" src="/images/folder.svg">' : ''}${esc(name)}</a></td>` +
    `<td><span class="screenreader-only">Created:</span> ${made}</td><td><span class="screenreader-only">Last Modified:</span> ${made}</td><td><span class="screenreader-only">Modified By:</span></td>` +
    `<td><span class="screenreader-only">Size:</span> ${size}</td><td><span class="screenreader-only">Status:</span></td><td><button type="button">Actions</button></td></tr>`;
  const rows = [
    ...folders.map((name) => row('Folder', name, `/courses/${course.id}/files/folder/${encodeURIComponent(name)}`, slashDate(created(files.filter((f) => f.folder === name))), '--')),
    ...inHere.sort((x, y) => x.name.localeCompare(y.name)).map((f) => row('File', f.name, `/courses/${course.id}/files/${f.id}?wrap=1`, slashDate(f.uploadedAt), sizeOf(f))),
  ].join('');
  return page(state, {
    title: 'Files', course, tab: 'Files', crumbs: folder ? [['Files', `/courses/${course.id}/files`], [folder]] : [],
    skin: {
      kind: 'files',
      data: () => {
        const long = (time: LocalTime) => { const d = at(time); return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };
        const typeName = (name: string) => (/\.pdf$/i.test(name) ? 'PDF File' : /\.(docx?)$/i.test(name) ? 'Word Document' : /\.(pptx?)$/i.test(name) ? 'PowerPoint Presentation' : 'File');
        return {
          folderLabel: folder ? `${course.name} / ${folder}` : course.name,
          rows: [
            ...folders.map((name, i) => {
              const made = created(files.filter((f) => f.folder === name));
              return { key: `f${i}`, isFile: false, name, href: `/courses/${course.id}/files/folder/${encodeURIComponent(name)}`, created: long(made), createdShort: slashDate(made), modified: long(made), modifiedShort: slashDate(made), size: '--' };
            }),
            ...inHere.sort((x, y) => x.name.localeCompare(y.name)).map((f) => ({
              key: String(f.id), isFile: true, typeName: typeName(f.name), name: f.name, href: `/courses/${course.id}/files/${f.id}?wrap=1`,
              created: long(f.uploadedAt), createdShort: slashDate(f.uploadedAt), modified: long(f.uploadedAt), modifiedShort: slashDate(f.uploadedAt), size: sizeOf(f),
            })),
          ],
        };
      },
    },
    main: `<h1>Files</h1><a href="/files">All My Files</a> <label for="files-search" class="screenreader-only">Search files</label><input id="files-search" type="text" aria-label="Search files" placeholder="Search files...">
<button type="button">Search</button><nav aria-label="You are here:"><ul><li>${folder ? `<a href="/courses/${course.id}/files">${esc(course.name)}</a>` : esc(course.name)}</li>${folder ? `<li>${esc(folder)}</li>` : ''}</ul></nav>
<table aria-label="Files and Folders: sorted by Name in ascending order"><thead><tr><th>Name</th><th></th><th>Created</th><th>Last Modified</th><th>Modified By</th><th>Size</th><th>Status</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="8">This folder is empty</td></tr>'}</tbody></table>`,
  });
}

const previewable = (f: CanvasFile) => !/\.(ipynb|zip|rds|r|py)$/i.test(f.name);

function filePage(state: CanvasState, course: CanvasCourse, f: CanvasFile): SiteAnswer {
  const download = `/courses/${course.id}/files/${f.id}/download?download_frd=1`;
  const preview = previewable(f)
    ? `<iframe title="Document preview" src="${CANVADOCS}/1/sessions/results-${course.id}-${f.id}/view?theme=dark" style="width:100%;height:600px;border:1px solid #ccc"></iframe>`
    : `<div><h2>No Preview Available</h2><a href="${download}" class="btn">Download</a></div>`;
  return page(state, {
    title: `${f.name}: ${course.name}`, course, tab: 'Files', crumbs: [['Files', `/courses/${course.id}/files`], [f.name, `/courses/${course.id}/files/${f.id}`]],
    skin: {
      kind: 'file',
      data: () => ({
        id: f.id, name: f.name, downloadUrl: download, downloadUrlEncoded: encodeURIComponent(`${CANVAS}${download}`), size: sizeOf(f),
        previewUrl: previewable(f) ? `${CANVADOCS}/1/sessions/results-${course.id}-${f.id}/view?theme=dark` : '',
        mime: /\.pdf$/i.test(f.name) ? 'application/pdf' : 'text/plain', pingUrl: `/courses/${course.id}/files/${f.id}/inline_view`,
        noPreview: 'No Preview Available', sequence: sequenceOf(course, (item) => item.type === 'File' && Number(item.ref) === f.id),
      }),
    },
    main: `<h2>${esc(f.name)}</h2><a href="${download}">Download ${esc(f.name)}</a> <span>(${sizeOf(f)})</span>${preview}` +
      moduleNav(course, (item) => item.type === 'File' && Number(item.ref) === f.id),
  });
}

const fileBytes = (f: CanvasFile): SiteAnswer => {
  const isPdf = /\.pdf$/i.test(f.name);
  return { file: { bytes: isPdf ? pdf(f.text) : f.text, type: isPdf ? 'application/pdf' : f.name.endsWith('.ipynb') ? 'application/x-ipynb+json' : 'text/plain; charset=utf-8', name: f.name } };
};

function findFile(state: CanvasState, id: string): { course: CanvasCourse; f: CanvasFile } | undefined {
  for (const course of state.courses) {
    const f = course.files?.find((x) => String(x.id) === id);
    if (f) return { course, f };
  }
  return undefined;
}
const fileUuid = (f: CanvasFile) => `0c1a${String(f.id).padStart(8, '0')}-5e1d-4f7a-9b3c-${String(f.id).padStart(12, '0')}`;

/** The canvadocs viewer: the document's text, page by page. */
function canvadocs(state: CanvasState, req: SiteRequest): SiteAnswer {
  const m = /^\/1\/sessions\/results-(\d+)-(\d+)\/view$/.exec(req.path);
  const found = m ? findFile(state, m[2]) : undefined;
  if (!found) return { status: 404, html: '<!doctype html><title>Not Found</title><h1>Not Found</h1>' };
  const lines = found.f.text.split('\n').map((l) => `<div class="textLayer">${esc(l)}</div>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(found.f.name)}</title></head><body><div role="toolbar" aria-label="Document toolbar">` +
    `<button type="button">Zoom in</button><button type="button">Zoom out</button><a href="${CANVAS}/courses/${found.course.id}/files/${found.f.id}/download?download_frd=1">Download</a></div>` +
    `<div class="page" role="document" aria-label="Page 1">${lines}</div></body></html>`;
}

function syllabusPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const dated = course.assignments.filter((a) => a.due && !a.multipleDueDates).sort((x, y) => x.due!.localeCompare(y.due!));
  const undated = course.assignments.filter((a) => !a.due || a.multipleDueDates);
  let last = '';
  const row = (a: CanvasAssignment) => {
    const day = a.due && !a.multipleDueDates ? (() => {
      const d = at(a.due!);
      return `${DAY[d.getDay()].slice(0, 3)} ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    })() : '';
    const head = day && day !== last ? day : '';
    last = day || last;
    return `<tr><th scope="row">${head}</th><td><span class="screenreader-only">${typeLabel(a) === 'Discussion Topic' ? 'Discussion' : typeLabel(a)}</span> <a href="${assignmentUrl(course, a)}">${esc(a.title)}</a></td>` +
      `<td>${day ? `<button type="button" class="link">due by ${clock(at(a.due!))}</button>` : ''}</td></tr>`;
  };
  return page(state, {
    title: `Syllabus for ${course.name}`, course, tab: 'Syllabus', crumbs: [['Syllabus']],
    skin: {
      kind: 'syllabus',
      data: () => ({
        syllabus: course.syllabus ?? '',
        rows: [...dated, ...undated].map((a) => {
          const d = a.due && !a.multipleDueDates ? at(a.due) : null;
          const key = d ? `${d.getFullYear()}_${pad(d.getMonth() + 1)}_${pad(d.getDate())}` : 'undated';
          const kind = kindOf(a);
          return {
            id: a.id, passed: d && d < now ? 'date_passed' : '', dateKey: key, day: d ? `${DAY[d.getDay()].slice(0, 3)} ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : '',
            typeLabel: kind === 'quiz' ? 'Quiz' : kind === 'discussion' ? 'Discussion' : 'Assignment', icon: kind === 'quiz' ? 'icon-quiz' : kind === 'discussion' ? 'icon-discussion' : 'icon-assignment',
            url: assignmentUrl(course, a), title: a.title, iso: iso(a.due) ?? '', time: d ? clock(d) : '',
          };
        }),
      }),
    },
    main: `<h1>Course Syllabus</h1><a href="#">Jump to Today</a><div id="course_syllabus" class="user_content">${course.syllabus ?? ''}</div>` +
      `<h2>Course Summary:</h2><table id="syllabus" aria-label="Course Summary"><caption class="screenreader-only">Course Summary</caption><thead><tr><th>Date</th><th>Details</th><th>Due</th></tr></thead>` +
      `<tbody>${[...dated, ...undated].map(row).join('')}</tbody></table>`,
  });
}

function gradesPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const order = [...course.assignments].sort((x, y) => (x.due ?? '9999').localeCompare(y.due ?? '9999'));
  const rows = order.map((a) => {
    const missing = !a.submitted && a.due && !a.multipleDueDates && at(a.due) < now && a.grade == null;
    const late = a.submitted && a.due && a.submitted > a.due;
    return `<tr><th scope="row"><a href="/courses/${course.id}/assignments/${a.id}/submissions/${userIdOf(state)}">${esc(a.title)}</a> <span class="context">${esc(a.group ?? 'Assignments')}</span></th>` +
      `<td>${a.due && !a.multipleDueDates ? esc(dueBy(a.due, now)) : ''}</td><td>${a.submitted ? esc(shortTime(a.submitted, now)) : ''}</td><td>${missing ? 'missing' : late ? 'late' : ''}</td>` +
      `<td><button type="button" class="screenreader-only">Click to test a different score</button> ${a.grade ?? '-'} / ${a.points}</td><td></td><td></td><td></td></tr>`;
  }).join('');
  return page(state, {
    title: `Grades for ${state.user}: ${course.name}`, course, tab: 'Grades', crumbs: [['Grades', `/courses/${course.id}/grades`], [state.user]],
    skin: {
      kind: 'grades',
      data: () => ({
        total: (() => {
          const graded = course.assignments.filter((a) => a.grade != null && !Number.isNaN(Number(a.grade)));
          const possible = graded.reduce((n, a) => n + a.points, 0);
          return possible ? `${(Math.round((10000 * graded.reduce((n, a) => n + Number(a.grade), 0)) / possible) / 100).toFixed(2)}%` : 'N/A';
        })(),
        weights: [],
        rows: order.map((a) => {
          const missing = !a.submitted && a.due && !a.multipleDueDates && at(a.due) < now && a.grade == null;
          const late = a.submitted && a.due && a.submitted > a.due;
          const graded = a.grade != null;
          return {
            id: a.id, state: graded ? 'assignment_graded' : '', url: `/courses/${course.id}/assignments/${a.id}/submissions/${userIdOf(state)}`, title: a.title,
            group: a.group ?? 'Assignments', due: a.due && !a.multipleDueDates ? dueBy(a.due, now) : '', submitted: a.submitted ? shortTime(a.submitted, now).replace(' by ', ' at ') : '',
            missing: !!missing, late: !!late,
            score: graded ? String(a.grade) : '-', points: String(a.points), original_points: `${a.points}.0`, original_score: graded ? String(a.grade) : '',
            what_if_score: graded ? String(a.grade) : '', submission_status: graded ? 'graded' : a.submitted ? 'submitted' : 'unsubmitted',
            groupId: groupIdOf(course, a.group ?? 'Assignments'), submissionId: a.id * 10 + 7,
          };
        }),
      }),
    },
    main: `<h1>Grades for ${esc(state.user)}</h1><button type="button">Print Grades</button><label>Course <select aria-label="Course">${state.courses.map((c) => `<option${c === course ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
<label>Arrange By <select aria-label="Arrange By"><option>Due Date</option><option>Title</option><option>Module</option><option>Assignment Group</option></select></label>
<table id="grades_summary"><caption class="screenreader-only">You can view your grades based on What-If scores so that you know how grades will be affected by upcoming or resubmitted assignments.</caption>
<thead><tr><th>Name</th><th>Due</th><th>Submitted</th><th>Status</th><th>Score</th><th></th><th>Details</th><th>Submission Progress Status</th></tr></thead><tbody>${rows}</tbody></table>`,
  });
}

// ---------------------------------------------------------------------------------------------------------- the API

const userJson = (state: CanvasState) => {
  const [first, ...rest] = state.user.split(' ');
  return {
    id: userIdOf(state), name: state.user, created_at: '2023-04-17T10:40:16-04:00', sortable_name: `${rest.join(' ')}, ${first}`, short_name: state.user,
    first_name: first, last_name: rest.join(' '), avatar_url: `${CANVAS}/images/messages/avatar-50.png`, locale: null, effective_locale: 'en',
    permissions: { can_update_name: false, can_update_avatar: true, limit_parent_app_web_access: false },
  };
};

const courseJson = (state: CanvasState, c: CanvasCourse, withSyllabus = false) => ({
  id: c.id, name: c.name, account_id: 338, uuid: `results${c.id}`, start_at: '2026-09-01T04:00:00Z', grading_standard_id: null, is_public: false,
  created_at: '2026-04-17T10:40:16Z', course_code: c.code, default_view: 'modules', root_account_id: 1, enrollment_term_id: 262, license: 'private',
  grade_passback_setting: null, end_at: '2027-01-23T04:59:59Z', public_syllabus: false, public_syllabus_to_auth: false, storage_quota_mb: 5242,
  is_public_to_auth_users: false, homeroom_course: false, course_color: null, friendly_name: null, apply_assignment_group_weights: false,
  calendar: { ics: `${CANVAS}/feeds/calendars/course_results${c.id}.ics` }, time_zone: 'America/New_York', blueprint: false, template: false,
  enrollments: [{ type: 'student', role: 'StudentEnrollment', role_id: 3, user_id: userIdOf(state), enrollment_state: 'active', limit_privileges_to_course_section: false }],
  hide_final_grades: false, workflow_state: 'available', restrict_enrollments_to_course_dates: true, horizon_course: false,
  ...(withSyllabus ? { syllabus_body: c.syllabus ?? null } : {}),
});

const groupIdOf = (course: CanvasCourse, name: string) => course.id * 10 + [...new Set(course.assignments.map((a) => a.group ?? 'Assignments'))].indexOf(name) + 1;

function submissionJson(state: CanvasState, course: CanvasCourse, a: CanvasAssignment) {
  return {
    id: a.id * 10 + 7, assignment_id: a.id, user_id: userIdOf(state), body: a.submittedBody ?? null, url: null, grade: a.grade ?? null,
    score: a.grade != null ? Number(a.grade) : null, submitted_at: iso(a.submitted), graded_at: a.grade != null ? iso(a.submitted) : null,
    attempt: a.submitted ? 1 : null, workflow_state: a.grade != null ? 'graded' : a.submitted ? 'submitted' : 'unsubmitted', excused: false,
    late: !!(a.submitted && a.due && a.submitted > a.due), missing: false, late_policy_status: null, points_deducted: null, seconds_late: 0,
    submission_type: a.submittedBody !== undefined ? 'online_text_entry' : a.submittedFile ? 'online_upload' : null, cached_due_date: iso(a.due),
    preview_url: `${CANVAS}/courses/${course.id}/assignments/${a.id}/submissions/${userIdOf(state)}?preview=1`, redo_request: false, grade_matches_current_submission: true,
  };
}

function assignmentJson(state: CanvasState, course: CanvasCourse, a: CanvasAssignment, include: string[], now: Date) {
  const locked = (!!a.lockAt && at(a.lockAt) <= now) || (!!a.unlockAt && at(a.unlockAt) > now);
  const out: Record<string, unknown> = {
    id: a.id, description: a.description, due_at: a.multipleDueDates ? null : iso(a.due), unlock_at: iso(a.unlockAt), lock_at: iso(a.lockAt),
    points_possible: a.points, grading_type: 'points', assignment_group_id: groupIdOf(course, a.group ?? 'Assignments'), grading_standard_id: null,
    created_at: '2026-08-20T14:00:00Z', updated_at: '2026-08-20T14:00:00Z', peer_reviews: false, automatic_peer_reviews: false, position: course.assignments.indexOf(a) + 1,
    grade_group_students_individually: false, anonymous_peer_reviews: false, group_category_id: null, post_to_sis: false, moderated_grading: false,
    omit_from_final_grade: false, intra_group_peer_reviews: false, anonymous_instructor_annotations: false, anonymous_grading: false, graders_anonymous_to_graders: false,
    grader_count: 0, grader_comments_visible_to_graders: true, final_grader_id: null, grader_names_visible_to_final_grader: true, allowed_attempts: -1,
    annotatable_attachment_id: null, hide_in_gradebook: false, secure_params: 'results', lti_context_id: `results-${a.id}`, course_id: course.id, name: a.title,
    submission_types: submissionTypes(a), has_submitted_submissions: !!a.submitted, due_date_required: false, max_name_length: 255, in_closed_grading_period: false,
    graded_submissions_exist: a.grade != null, is_quiz_assignment: kindOf(a) === 'quiz', can_duplicate: false, original_course_id: null, original_assignment_id: null,
    original_lti_resource_link_id: null, original_assignment_name: null, original_quiz_id: null, workflow_state: 'published', important_dates: false, muted: true,
    html_url: assignmentUrl(course, a), published: true, only_visible_to_overrides: false, visible_to_everyone: true, locked_for_user: locked,
    submissions_download_url: `${CANVAS}/courses/${course.id}/assignments/${a.id}/submissions?zip=1`, post_manually: false, anonymize_students: false,
    require_lockdown_browser: false, restrict_quantitative_data: false,
  };
  if (locked) out.lock_explanation = a.lockAt && at(a.lockAt) <= now ? `This assignment was locked ${shortTime(a.lockAt, now)}.` : `This assignment is locked until ${shortTime(a.unlockAt!, now)}.`;
  if (a.tool) out.external_tool_tag_attributes = { url: a.tool.target, new_tab: a.tool.newTab !== false, external_data: '', resource_link_id: `results${a.id}`, content_type: 'ContextExternalTool', content_id: 47426 };
  if (kindOf(a) === 'quiz') out.quiz_id = quizIdOf(a);
  if (kindOf(a) === 'discussion') out.discussion_topic = { id: topicIdOf(a), title: a.title, message: a.description, html_url: landingUrl(course, a), assignment_id: a.id };
  if (include.includes('submission')) out.submission = submissionJson(state, course, a);
  if (include.includes('all_dates')) {
    out.all_dates = a.multipleDueDates && a.due
      ? [{ id: a.id * 10 + 1, due_at: iso(a.due), unlock_at: null, lock_at: null, title: 'Section 01' }, { id: a.id * 10 + 2, due_at: iso(`${new Date(at(a.due).getTime() + 2 * 864e5 - at(a.due).getTimezoneOffset() * 60_000).toISOString().slice(0, 10)}${a.due.slice(10)}`), unlock_at: null, lock_at: null, title: 'Section 02' }]
      : [{ due_at: iso(a.due), unlock_at: iso(a.unlockAt), lock_at: iso(a.lockAt), base: true }];
  }
  return out;
}

const topicJson = (course: CanvasCourse, a: CanvasAnnouncement) => ({
  id: a.id, title: a.title, last_reply_at: iso(a.postedAt), created_at: iso(a.postedAt), delayed_post_at: null, posted_at: iso(a.postedAt), assignment_id: null,
  root_topic_id: null, position: null, podcast_has_student_posts: false, discussion_type: 'side_comment', lock_at: null, allow_rating: false, only_graders_can_rate: false,
  sort_by_rating: false, is_section_specific: false, anonymous_state: null, summary_enabled: false, user_name: a.author ?? course.instructor ?? 'Instructor',
  discussion_subentry_count: 0, permissions: { attach: false, update: false, reply: false, delete: false, manage_assign_to: false }, require_initial_post: null,
  user_can_see_posts: true, podcast_url: null, read_state: a.read ? 'read' : 'unread', unread_count: 0, subscribed: false, attachments: [], published: true,
  can_unpublish: false, locked: true, can_lock: false, comments_disabled: true,
  author: { id: 1, anonymous_id: '1', display_name: a.author ?? course.instructor ?? 'Instructor', avatar_image_url: `${CANVAS}/images/messages/avatar-50.png`, html_url: `${CANVAS}/courses/${course.id}/users/1`, pronouns: null },
  html_url: announcementUrl(course, a), url: announcementUrl(course, a), pinned: false, group_category_id: null, can_group: true, topic_children: [], group_topic_children: [],
  context_code: `course_${course.id}`, locked_for_user: false, message: a.body, todo_date: null, is_announcement: true, sort_order: 'desc', sort_order_locked: false,
  expanded: false, expanded_locked: false, subscription_hold: 'topic_is_announcement', ungraded_discussion_overrides: [],
});

const fileJson = (f: CanvasFile, folders: string[]) => {
  const isPdf = /\.pdf$/i.test(f.name);
  return {
    id: f.id, uuid: fileUuid(f), folder_id: 7000000 + Math.max(0, folders.indexOf(f.folder ?? '')) + 1, display_name: f.name, filename: f.name.replace(/ /g, '+'),
    upload_status: 'success', 'content-type': isPdf ? 'application/pdf' : f.name.endsWith('.ipynb') ? 'application/octet-stream' : 'text/plain',
    url: `${CANVAS}/files/${f.id}/download?download_frd=1`, size: isPdf ? pdf(f.text).length : Buffer.byteLength(f.text), created_at: iso(f.uploadedAt),
    updated_at: iso(f.uploadedAt), unlock_at: null, locked: false, hidden: false, lock_at: null, hidden_for_user: false, thumbnail_url: null,
    modified_at: iso(f.uploadedAt), mime_class: isPdf ? 'pdf' : 'file', media_entry_id: null, category: 'uncategorized', locked_for_user: false, visibility_level: 'inherit',
  };
};

function moduleJson(course: CanvasCourse, m: CanvasModule, withItems: boolean) {
  const items = m.items.map((item, i) => {
    const id = moduleItemId(m, i);
    const base = { id, title: item.title, position: i + 1, indent: 0, quiz_lti: false, type: item.type, module_id: m.id, html_url: `${CANVAS}/courses/${course.id}/modules/items/${id}` };
    if (item.type === 'Page') return { ...base, page_url: item.ref, publish_at: null, url: `${CANVAS}/api/v1/courses/${course.id}/pages/${item.ref}` };
    if (item.type === 'File') return { ...base, content_id: Number(item.ref), url: `${CANVAS}/api/v1/courses/${course.id}/files/${item.ref}` };
    if (item.type === 'Assignment') return { ...base, content_id: Number(item.ref), url: `${CANVAS}/api/v1/courses/${course.id}/assignments/${item.ref}` };
    if (item.type === 'ExternalUrl') return { ...base, external_url: item.ref, html_url: `${CANVAS}/api/v1/courses/${course.id}/module_item_redirect/${id}` };
    return base;
  });
  return {
    id: m.id, name: m.name, position: (course.modules ?? []).indexOf(m) + 1, unlock_at: null, require_sequential_progress: false, requirement_type: 'all',
    publish_final_grade: false, prerequisite_module_ids: [], state: 'unlocked', completed_at: null, items_count: items.length,
    items_url: `${CANVAS}/api/v1/courses/${course.id}/modules/${m.id}/items`, ...(withItems ? { items } : {}),
  };
}

const pageJson = (course: CanvasCourse, p: CanvasPage, withBody: boolean) => ({
  title: p.title, created_at: iso(p.updatedAt) ?? '2026-08-20T14:00:00Z', url: p.slug, editing_roles: 'teachers', page_id: 400000 + (course.pages ?? []).indexOf(p),
  last_edited_by: null, published: true, hide_from_students: false, front_page: !!p.front, html_url: pageUrl(course, p), todo_date: null, publish_at: null,
  updated_at: iso(p.updatedAt) ?? '2026-08-20T14:00:00Z', locked_for_user: false, ...(withBody ? { body: p.body } : {}),
});

/** One page of a list, with Canvas's Link header (per_page 10 by default, 100 at most). */
function paged(req: SiteRequest, list: unknown[]): SiteAnswer {
  const per = Math.min(100, Math.max(1, Number(req.query.get('per_page')) || 10));
  const pageNo = Math.max(1, Number(req.query.get('page')) || 1);
  const last = Math.max(1, Math.ceil(list.length / per));
  const link = (n: number, rel: string) => {
    const u = new URL(req.url.href);
    u.searchParams.set('page', String(n));
    u.searchParams.set('per_page', String(per));
    return `<${u.href}>; rel="${rel}"`;
  };
  const links = [link(pageNo, 'current'), ...(pageNo < last ? [link(pageNo + 1, 'next')] : []), ...(pageNo > 1 ? [link(pageNo - 1, 'prev')] : []), link(1, 'first'), link(last, 'last')];
  return { json: list.slice((pageNo - 1) * per, pageNo * per), headers: { link: links.join(',') } };
}

const NOT_FOUND = { status: 404, json: { errors: [{ message: 'The specified resource does not exist.' }] } };
const BROKEN = { status: 500, json: { errors: [{ message: 'An error occurred.' }], error_report_id: 41235 } };

function api(path: string[], state: CanvasState, req: SiteRequest): SiteAnswer {
  const now = req.now;
  const include = req.query.getAll('include[]');
  if (path[0] === 'users' && path[1] === 'self' && path.length === 2) return { json: userJson(state) };
  if ((path[0] === 'courses' && path.length === 1) || (path[0] === 'users' && path[1] === 'self' && path[2] === 'courses')) {
    return paged(req, state.courses.map((c) => courseJson(state, c, include.includes('syllabus_body'))));
  }
  if (path[0] === 'users' && path[1] === 'self' && path[2] === 'todo') {
    const open = (a: CanvasAssignment) => !!a.due && !a.multipleDueDates && !a.submitted && at(a.due) >= now && (takesText(a) || takesFile(a));
    return paged(req, state.courses.flatMap((c) => c.assignments.filter(open)
      .map((a) => ({
        type: 'submitting', assignment: assignmentJson(state, c, a, [], now), ignore: `${CANVAS}/api/v1/users/self/todo/assignment_${a.id}/submitting?permanent=0`,
        ignore_permanently: `${CANVAS}/api/v1/users/self/todo/assignment_${a.id}/submitting?permanent=1`, html_url: `${assignmentUrl(c, a)}#submit`,
        context_type: 'Course', course_id: c.id, context_name: c.name, context_short_name: c.code,
      }))));
  }
  if (path[0] === 'users' && path[1] === 'self' && path[2] === 'upcoming_events') {
    return { json: state.courses.flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates && at(a.due) >= now).map((a) => ({
      title: a.title, start_at: iso(a.due), end_at: iso(a.due), type: 'assignment', html_url: assignmentUrl(c, a), context_code: `course_${c.id}`, context_name: c.name,
      all_day: false, assignment: assignmentJson(state, c, a, [], now), id: `assignment_${a.id}`,
    }))).sort((x, y) => String(x.start_at).localeCompare(String(y.start_at))).slice(0, 10) };
  }
  if (path[0] === 'planner' && path[1] === 'items') {
    const start = req.query.get('start_date') ? new Date(req.query.get('start_date')!) : new Date(now.getTime() - 14 * 864e5);
    return paged(req, state.courses.flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates && at(a.due) >= start).map((a) => ({
      context_type: 'Course', course_id: c.id, plannable_id: a.id, planner_override: null, plannable_type: kindOf(a) === 'quiz' ? 'quiz' : kindOf(a) === 'discussion' ? 'discussion_topic' : 'assignment',
      new_activity: false, submissions: { submitted: !!a.submitted, excused: false, graded: a.grade != null, posted_at: null, late: false, missing: false, needs_grading: !!a.submitted && a.grade == null, has_feedback: false, redo_request: false },
      plannable_date: iso(a.due), plannable: { id: a.id, title: a.title, created_at: '2026-08-20T14:00:00Z', updated_at: '2026-08-20T14:00:00Z', points_possible: a.points, due_at: iso(a.due), lock_at: iso(a.lockAt) },
      html_url: a.submitted ? `/courses/${c.id}/assignments/${a.id}/submissions/${userIdOf(state)}` : `/courses/${c.id}/assignments/${a.id}`, context_name: c.name, context_image: null,
    }))).sort((x, y) => String(x.plannable_date).localeCompare(String(y.plannable_date))));
  }
  if (path[0] === 'announcements') {
    const codes = req.query.getAll('context_codes[]');
    return paged(req, state.courses.filter((c) => codes.includes(`course_${c.id}`))
      .flatMap((c) => (c.announcements ?? []).map((a) => topicJson(c, a))).sort((x, y) => String(y.posted_at).localeCompare(String(x.posted_at))));
  }
  if (path[0] === 'calendar_events') {
    const codes = req.query.getAll('context_codes[]');
    if (req.query.get('type') !== 'assignment') return { json: [] };
    return paged(req, state.courses.filter((c) => codes.includes(`course_${c.id}`)).flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates && at(a.due) >= now).map((a) => ({
      title: a.title, start_at: iso(a.due), end_at: iso(a.due), type: 'assignment', html_url: assignmentUrl(c, a), context_code: `course_${c.id}`, all_day: false, id: `assignment_${a.id}`,
      assignment: assignmentJson(state, c, a, [], now),
    }))));
  }
  if (path[0] === 'files' && path[1]) {
    const found = findFile(state, path[1]);
    return found ? { json: fileJson(found.f, [...new Set((found.course.files ?? []).map((f) => f.folder ?? ''))]) } : NOT_FOUND;
  }
  if (path[0] !== 'courses') return NOT_FOUND;
  const course = state.courses.find((c) => String(c.id) === path[1]);
  if (!course) return NOT_FOUND;
  const [, , section, id, more] = path;
  if (!section) return { json: courseJson(state, course, include.includes('syllabus_body')) };
  if (section === 'tabs') {
    return { json: COURSE_TABS.map(([label, rest], i) => ({ id: label.toLowerCase(), html_url: `/courses/${course.id}${rest}`, full_url: `${CANVAS}/courses/${course.id}${rest}`, position: i + 1, visibility: 'public', label, type: 'internal' })) };
  }
  if (section === 'assignments' && !id) {
    if (course.assignmentsBroken) return BROKEN;
    let list = course.assignments;
    const bucket = req.query.get('bucket');
    if (bucket === 'upcoming') list = list.filter((a) => a.due && at(a.due) >= now && at(a.due) <= new Date(now.getTime() + 7 * 864e5));
    if (bucket === 'past') list = list.filter((a) => a.due && at(a.due) < now);
    if (bucket === 'undated') list = list.filter((a) => !a.due);
    if (bucket === 'overdue') list = list.filter((a) => a.due && at(a.due) < now && !a.submitted);
    if (bucket === 'unsubmitted') list = list.filter((a) => !a.submitted);
    return paged(req, list.map((a) => assignmentJson(state, course, a, include, now)));
  }
  if (section === 'assignments' && id) {
    const a = course.assignments.find((x) => String(x.id) === id);
    if (!a) return NOT_FOUND;
    if (a.broken) return BROKEN;
    if (more === 'submissions') return { json: submissionJson(state, course, a) };
    return { json: assignmentJson(state, course, a, include, now) };
  }
  if (section === 'assignment_groups') {
    const names = [...new Set(course.assignments.map((a) => a.group ?? 'Assignments'))];
    return paged(req, names.map((name, i) => ({
      id: groupIdOf(course, name), name, position: i + 1, group_weight: 0, sis_source_id: null, integration_data: {}, rules: {}, any_assignment_in_closed_grading_period: false,
      ...(include.includes('assignments') ? { assignments: course.assignments.filter((a) => (a.group ?? 'Assignments') === name).map((a) => assignmentJson(state, course, a, include, now)) } : {}),
    })));
  }
  if (section === 'discussion_topics' && !id) {
    if (req.query.get('only_announcements') === 'true') return paged(req, [...(course.announcements ?? [])].sort((x, y) => y.postedAt.localeCompare(x.postedAt)).map((a) => topicJson(course, a)));
    return paged(req, course.assignments.filter((a) => kindOf(a) === 'discussion').map((a) => ({
      id: topicIdOf(a), title: a.title, message: a.description, html_url: landingUrl(course, a), assignment_id: a.id, is_announcement: false, posted_at: '2026-08-20T14:00:00Z',
      read_state: 'read', unread_count: 0, locked: false, published: true, assignment: assignmentJson(state, course, a, [], now),
    })));
  }
  if (section === 'discussion_topics' && id) {
    const ann = course.announcements?.find((x) => String(x.id) === id);
    if (ann) return { json: topicJson(course, ann) };
    const a = course.assignments.find((x) => kindOf(x) === 'discussion' && String(topicIdOf(x)) === id);
    return a ? { json: { id: topicIdOf(a), title: a.title, message: a.description, html_url: landingUrl(course, a), assignment_id: a.id, is_announcement: false } } : NOT_FOUND;
  }
  if (section === 'modules') {
    const modules = course.modules ?? [];
    if (!id) return paged(req, modules.map((m) => moduleJson(course, m, include.includes('items'))));
    const m = modules.find((x) => String(x.id) === id);
    if (!m) return NOT_FOUND;
    if (more === 'items') return paged(req, moduleJson(course, m, true).items as unknown[]);
    return { json: moduleJson(course, m, include.includes('items')) };
  }
  if (section === 'files') {
    const folders = [...new Set((course.files ?? []).map((f) => f.folder ?? ''))];
    if (!id) return paged(req, (course.files ?? []).map((f) => fileJson(f, folders)));
    const f = course.files?.find((x) => String(x.id) === id);
    return f ? { json: fileJson(f, folders) } : NOT_FOUND;
  }
  if (section === 'pages') {
    if (!id) return paged(req, (course.pages ?? []).map((p) => pageJson(course, p, false)));
    const p = course.pages?.find((x) => x.slug === id);
    return p ? { json: pageJson(course, p, true) } : NOT_FOUND;
  }
  if (section === 'front_page') {
    const p = course.pages?.find((x) => x.front);
    return p ? { json: pageJson(course, p, true) } : { status: 404, json: { errors: [{ message: 'No front page has been set' }] } };
  }
  if (section === 'quizzes') {
    const quizzes = course.assignments.filter((a) => kindOf(a) === 'quiz');
    const quizJson = (a: CanvasAssignment) => ({
      id: quizIdOf(a), title: a.title, html_url: `${CANVAS}/courses/${course.id}/quizzes/${quizIdOf(a)}`, mobile_url: `${CANVAS}/courses/${course.id}/quizzes/${quizIdOf(a)}?force_user=1&persist_headless=1`,
      description: a.description, quiz_type: 'assignment', time_limit: a.timeLimit ?? null, allowed_attempts: a.attempts ?? 1, question_count: a.questions ?? 10, points_possible: a.points,
      due_at: a.multipleDueDates ? null : iso(a.due), lock_at: iso(a.lockAt), unlock_at: iso(a.unlockAt), published: true, assignment_id: a.id, locked_for_user: !!a.lockAt && at(a.lockAt) <= now,
    });
    if (!id) return paged(req, quizzes.map(quizJson));
    const a = quizzes.find((x) => String(quizIdOf(x)) === id);
    if (!a) return NOT_FOUND;
    return a.broken ? BROKEN : { json: quizJson(a) };
  }
  return NOT_FOUND;
}

// ------------------------------------------------------------------------------------------------------- the router

/** /courses/<id>/... */
function coursePart(state: CanvasState, course: CanvasCourse, rest: string[], req: SiteRequest): SiteAnswer {
  const now = req.now;
  const [section, id, more, extra] = rest;
  if (req.method === 'POST' && section === 'assignments' && more === 'submissions') {
    const a = course.assignments.find((x) => String(x.id) === id);
    if (!a || a.broken) return notFound(state, course);
    const type = req.form['submission[submission_type]'];
    if (type === 'online_text_entry' && takesText(a)) a.submittedBody = (req.form['submission[body]'] ?? '').replace(/\r\n/g, '\n');
    else if (type === 'online_upload' && takesFile(a)) a.submittedFile = (req.form['attachments[0][uploaded_data]'] ?? '').replace(/^\(file (.*)\)$/, '$1');
    else return { redirect: `/courses/${course.id}/assignments/${a.id}` };
    a.submitted = localNow(now);
    return { redirect: `/courses/${course.id}/assignments/${a.id}` };
  }
  if (!section) return courseHome(state, course, now);
  if (section === 'assignments' && !id) return assignmentsPage(state, course, now);
  if (section === 'assignments' && id === 'syllabus') return syllabusPage(state, course, now);
  if (section === 'assignments') {
    const a = course.assignments.find((x) => String(x.id) === id);
    if (!a) return notFound(state, course);
    if (more === 'submissions') return submissionDetails(state, course, a, now);
    if (kindOf(a) !== 'assignment') return { redirect: `${landingUrl(course, a)}${req.url.search}` };
    return assignmentPage(state, course, a, now);
  }
  if (section === 'quizzes' && !id) return quizzesPage(state, course, now);
  if (section === 'quizzes') {
    const a = course.assignments.find((x) => kindOf(x) === 'quiz' && String(quizIdOf(x)) === id);
    if (!a) return notFound(state, course);
    if (more === 'take') return { redirect: `/courses/${course.id}/quizzes/${id}` };
    return quizPage(state, course, a, now);
  }
  if (section === 'discussion_topics' && !id) return discussionsPage(state, course, now);
  if (section === 'discussion_topics') {
    const ann = course.announcements?.find((x) => String(x.id) === id);
    if (ann) return topicPage(state, course, { ...ann, author: ann.author ?? course.instructor ?? 'Instructor', announcement: true }, now);
    const a = course.assignments.find((x) => kindOf(x) === 'discussion' && String(topicIdOf(x)) === id);
    if (a) return topicPage(state, course, { id: topicIdOf(a), title: a.title, body: a.description, postedAt: a.unlockAt ?? a.due ?? localNow(now), author: course.instructor ?? 'Instructor', announcement: false, a }, now);
    return notFound(state, course);
  }
  if (section === 'announcements') return announcementsPage(state, course);
  if (section === 'modules' && id === 'items' && more) return moduleItem(course, more) ?? notFound(state, course);
  if (section === 'modules') return modulesPage(state, course, now);
  if (section === 'wiki') {
    const front = course.pages?.find((p) => p.front);
    return front ? wikiPage(state, course, front) : { redirect: `/courses/${course.id}/pages` };
  }
  if (section === 'pages') {
    if (!id) return pagesList(state, course, now);
    const p = course.pages?.find((x) => x.slug === id);
    return p ? wikiPage(state, course, p) : notFound(state, course);
  }
  if (section === 'files' && !id) return filesPage(state, course);
  if (section === 'files' && id === 'folder') return filesPage(state, course, rest.slice(2).join('/'));
  if (section === 'files') {
    const f = course.files?.find((x) => String(x.id) === id);
    if (!f) return notFound(state, course);
    if (more === 'download') return { redirect: `${INST_FS}/${fileUuid(f)}/${encodeURIComponent(f.name)}?token=results-${f.id}` };
    if (more === 'preview' || (more === 'file_preview' && !extra)) return fileBytes(f);
    return filePage(state, course, f);
  }
  if (section === 'grades') return gradesPage(state, course, now);
  return notFound(state, course);
}

/** Its own hosts; the site pack adds the hosts of the real pages' files (Instructure's CDN, the Rutgers theme...). */
const HOSTS = ['canvas.rutgers.edu', 'rutgers.instructure.com', 'idps.rutgers.edu', 'cas.rutgers.edu', 'api-5f1c2e7a.duosecurity.com', 'cdn.inst-fs-iad-prod.inscloudgate.net',
  'canvadocs.instructure.com'];

const site: Site<CanvasState> = {
  hosts: [...new Set([...HOSTS, ...packHosts('canvas')])],
  empty: () => ({ signIn: 'in', user: 'Student', courses: [] }),
  answer(req, state) {
    const parts = req.path.split('/').filter(Boolean).map(decodeURIComponent);
    // The real site's files (stylesheets, fonts, images) from the site pack, on their own hosts and on Canvas's.
    const file = req.method === 'GET' || req.method === 'HEAD' ? pack('canvas')?.asset(req.host, req.path) : null;
    if (file) return file;
    if (!HOSTS.includes(req.host)) return { status: 404, html: '' };
    if (req.url.protocol === 'http:' && req.host === 'rutgers.instructure.com') return { status: 307, redirect: `${CANVAS}${req.path}${req.url.search}` };
    if (req.host === 'canvas.rutgers.edu') return parts.length ? { status: 404, html: '<!doctype html><title>Page not found - Canvas</title><h1>Page not found</h1>' } : landing();
    if (req.host === 'idps.rutgers.edu' || req.host === 'cas.rutgers.edu') return signInHost(req, state);
    if (req.host.endsWith('duosecurity.com')) return duoPage(req, state);
    if (req.host === 'canvadocs.instructure.com') return state.signIn === 'in' ? canvadocs(state, req) : { status: 401, html: '<!doctype html><title>Unauthorized</title><h1>Unauthorized</h1>' };
    if (req.host === 'cdn.inst-fs-iad-prod.inscloudgate.net') {
      const found = /^results-(\d+)$/.exec(req.query.get('token') ?? '') ? findFile(state, /^results-(\d+)$/.exec(req.query.get('token')!)![1]) : undefined;
      // inst-fs lets other origins read a file (modeled: its headers were not seen).
      if (found) return { ...(fileBytes(found.f) as object), headers: { 'access-control-allow-origin': '*' } };
      return { status: 403, html: '<!doctype html><title>Forbidden</title><h1>Forbidden</h1>' };
    }
    if (parts[0] === 'login') return login(req, state, parts);
    if (parts[0] === 'favicon.ico') return { status: 204, html: '' };
    if (state.signIn !== 'in') {
      if (parts[0] === 'api') return { status: 401, json: { status: 'unauthenticated', errors: [{ message: 'user authorization required' }] } };
      return { redirect: `${CANVAS}/login` };
    }
    if (parts[0] === 'api' && parts[1] === 'v1') return api(parts.slice(2), state, req);
    // An LTI 1.3 launch's authorize step: the page that posts the id_token on to the tool (results/sites/hypothesis).
    if (parts[0] === 'api' && parts[1] === 'lti' && parts[2] === 'authorize') return ltiAuthorize(req);
    if (!parts.length) return dashboard(state, req.now);
    if (parts[0] === 'courses' && parts.length === 1) return coursesPage(state);
    if (parts[0] === 'calendar') return calendar(state, req.now);
    if (parts[0] === 'files' && parts[1] && parts[2] === 'download') {
      const found = findFile(state, parts[1]);
      return found ? { redirect: `${INST_FS}/${fileUuid(found.f)}/${encodeURIComponent(found.f.name)}?token=results-${found.f.id}` } : notFound(state);
    }
    if (parts[0] === 'courses') {
      const course = state.courses.find((c) => String(c.id) === parts[1]);
      return course ? coursePart(state, course, parts.slice(2), req) : notFound(state);
    }
    return notFound(state);
  },
};

export default site;
