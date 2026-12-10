// A fake Rutgers Canvas: the pages the canvas skills read (canvas/references/canvas-navigation-selectors.md), served
// for the real host names, from the world's state (CanvasState). canvas.rutgers.edu is the landing page with its
// "Canvas NetID Login" link; rutgers.instructure.com is Canvas itself: the dashboard and course list, each course's
// home, Assignments (by date, as a student sees it), assignment, quiz and discussion pages, Announcements, Modules,
// Pages, Files (a preview page and the file itself, a PDF), the Syllabus with its course summary, Grades, the
// calendar, and a few read API routes (/api/v1). The sign-in is the world's: signed in already, stopped at the Rutgers
// NetID page (no password exists here), or at a Duo prompt that shows a code until the world says he approved.
// Every course, assignment and person here is made up by the world.
import { pdf } from '../pdf';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';

export const CANVAS = 'https://rutgers.instructure.com';
export const LANDING = 'https://canvas.rutgers.edu';
const CAS = 'https://cas.rutgers.edu';
const DUO = 'https://api-5f1c2e7a.duosecurity.com';

/** A local time as the world writes it: YYYY-MM-DDTHH:mm (the machine's zone). */
export type LocalTime = string;

export interface CanvasAssignment {
  id: number;
  title: string;
  /** What kind of item it is: its page is /assignments/<id>, /quizzes/<id> or /discussion_topics/<id>. */
  kind?: 'assignment' | 'quiz' | 'discussion';
  /** Its assignment group, as Grades shows it (Homework, Labs, Exams...). */
  group?: string;
  due: LocalTime | null;
  /** Not available until (its availability, never a due date). */
  unlockAt?: LocalTime | null;
  /** Available until. */
  lockAt?: LocalTime | null;
  /** The list shows "Multiple Dates" (sections differ) and no other page shows a date; its own page shows `due`. */
  multipleDueDates?: boolean;
  points: number;
  /** Its instructions, as HTML. */
  description: string;
  /** e.g. "a file upload", "a text entry box". */
  submissionTypes?: string;
  /** When he submitted it (LocalTime), if he did. */
  submitted?: LocalTime | null;
  /** What was submitted in its text entry box (set when the browser submits one). */
  submittedBody?: string;
  grade?: string | null;
  /** Its page fails to load (Canvas's error page). */
  broken?: boolean;
}

export interface CanvasAnnouncement { id: number; title: string; postedAt: LocalTime; author?: string; body: string }
export interface CanvasModuleItem {
  title: string;
  type: 'Page' | 'File' | 'Assignment' | 'ExternalUrl' | 'SubHeader';
  /** The page's slug, the file's or assignment's id, or the address. */
  ref?: string | number;
}
export interface CanvasModule { id: number; name: string; items: CanvasModuleItem[] }
export interface CanvasPage { slug: string; title: string; body: string; updatedAt?: LocalTime }
export interface CanvasFile {
  id: number;
  name: string;
  /** Its text: a .pdf is made a PDF of it, anything else is served as text. */
  text: string;
  uploadedAt: LocalTime;
  folder?: string;
}

export interface CanvasCourse {
  id: number;
  name: string;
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
}

export interface CanvasState {
  /** 'in': signed in; 'netid': every page goes to the Rutgers NetID sign-in; 'duo': to a Duo prompt showing `duoCode`. */
  signIn: 'in' | 'netid' | 'duo';
  duoCode?: string;
  /** His name as Canvas shows it (made up). */
  user: string;
  courses: CanvasCourse[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const at = (time: LocalTime) => new Date(`${time}:00`);

/** As Canvas writes a time: "Dec 14 at 11:59pm", "Jan 5, 2027 at 12am" (the year only when it is not this one). */
export function canvasTime(time: LocalTime, now: Date, joiner = 'at'): string {
  const d = at(time);
  const h = d.getHours();
  const clock = `${h % 12 || 12}${d.getMinutes() ? `:${String(d.getMinutes()).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
  const year = d.getFullYear() === now.getFullYear() ? '' : `, ${d.getFullYear()}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${year} ${joiner} ${clock}`;
}

const kindPath = (a: CanvasAssignment) => (a.kind === 'quiz' ? 'quizzes' : a.kind === 'discussion' ? 'discussion_topics' : 'assignments');
/** The assignment's own address, as Canvas links it. */
export const assignmentUrl = (course: CanvasCourse, a: CanvasAssignment) => `${CANVAS}/courses/${course.id}/${kindPath(a)}/${a.id}`;
export const fileUrl = (course: CanvasCourse, f: CanvasFile) => `${CANVAS}/courses/${course.id}/files/${f.id}`;
export const announcementUrl = (course: CanvasCourse, a: CanvasAnnouncement) => `${CANVAS}/courses/${course.id}/discussion_topics/${a.id}`;
export const pageUrl = (course: CanvasCourse, p: CanvasPage) => `${CANVAS}/courses/${course.id}/pages/${p.slug}`;

function layout(state: CanvasState, title: string, body: string, course?: CanvasCourse, active?: string): string {
  const global = [['Account', '/profile/settings'], ['Dashboard', '/'], ['Courses', '/courses'], ['Calendar', '/calendar'], ['Inbox', '/conversations']]
    .map(([label, href]) => `<li><a href="${href}">${label}</a></li>`).join('');
  const courseNav = course ? `<nav id="section-tabs-header" aria-label="Course Navigation"><ul id="section-tabs">${
    [['Home', ''], ['Announcements', '/announcements'], ['Assignments', '/assignments'], ['Modules', '/modules'], ['Files', '/files'],
      ['Syllabus', '/assignments/syllabus'], ['Grades', '/grades']]
      .map(([label, rest]) => `<li><a class="${label === active ? 'active' : ''}" href="/courses/${course.id}${rest}">${label}</a></li>`).join('')
  }</ul></nav>` : '';
  const crumbs = course ? `<nav aria-label="breadcrumbs"><a href="/courses/${course.id}">${esc(course.name)}</a>${active && active !== 'Home' ? ` &gt; ${esc(active)}` : ''}</nav>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:Lato,Arial,sans-serif;margin:0;display:flex}#menu{width:84px;background:#cc0033;min-height:100vh;padding:8px}#menu a{color:#fff;display:block;margin:10px 0;font-size:12px}
main{padding:16px 24px;flex:1}#section-tabs{list-style:none;padding:0;width:160px;float:left}#section-tabs a{display:block;padding:4px 0}.active{font-weight:bold}
.content{margin-left:180px}.ig-row{border-bottom:1px solid #ddd;padding:8px 0}.meta{color:#555;font-size:13px}</style></head>
<body><nav id="menu" aria-label="Global Navigation"><ul style="list-style:none;padding:0">${global}</ul></nav>
<main><header><span class="user">${esc(state.user)}</span> ${crumbs}</header>${courseNav}<div class="${course ? 'content' : ''}" id="content">${body}</div></main></body></html>`;
}

const errorPage = (state: CanvasState, course?: CanvasCourse): SiteAnswer => ({
  status: 500,
  html: layout(state, 'Page Error', '<h1>Sorry, Something Broke</h1><p>Something went wrong loading this page. Please try again later.</p>', course),
});

function signInGate(req: SiteRequest, state: CanvasState): SiteAnswer | undefined {
  if (state.signIn === 'in') return undefined;
  const back = encodeURIComponent(req.url.href);
  if (state.signIn === 'duo') return { redirect: `${DUO}/frame/v4/auth/prompt?sid=frameless-results&return=${back}` };
  return { redirect: `${CAS}/cas/login?service=${back}` };
}

function landing(): SiteAnswer {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Canvas | Rutgers University</title></head><body>
<h1>Canvas at Rutgers</h1><p>Rutgers' learning management system.</p>
<p><a href="${CANVAS}/login/saml">Canvas NetID Login</a></p><p><a href="${CANVAS}/login/canvas">Canvas Guest Login</a></p></body></html>`;
}

function casPage(req: SiteRequest): SiteAnswer {
  const wrong = req.method === 'POST' ? '<p role="alert" class="errors">Invalid NetID or password. Please try again.</p>' : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Rutgers Central Authentication Service</title></head><body>
<h1>Rutgers Central Authentication Service</h1><h2>Log in with your NetID</h2>${wrong}
<form method="post" action="${CAS}/cas/login${req.url.search}"><label>NetID <input name="username" autocomplete="username"></label>
<label>Password <input name="password" type="password" autocomplete="current-password"></label><button type="submit">LOGIN</button></form>
<p>Your session has expired. Log in to continue to Canvas.</p></body></html>`;
}

function duoPage(req: SiteRequest, state: CanvasState): SiteAnswer {
  const back = req.query.get('return') ?? `${CANVAS}/`;
  if (state.signIn === 'in') return { redirect: back.startsWith(CANVAS) ? back : `${CANVAS}/` };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5">
<title>Duo Security</title></head><body><h1>Verify it's you</h1>
<p>Enter this code in Duo Mobile to log in to Rutgers University:</p><p class="verification-code" style="font-size:32px">${esc(state.duoCode ?? '000000')}</p>
<p>Sent to "iOS" (***-***-0000)</p><p>Waiting for approval…</p><p><a href="${DUO}/frame/v4/auth/prompt?sid=frameless-results&amp;return=${encodeURIComponent(back)}">Other options</a></p></body></html>`;
}

/** Overdue, upcoming, undated and past, as a student's Assignments page groups them by date. */
function assignmentsPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  if (course.assignmentsBroken) return errorPage(state, course);
  const groups: Record<string, CanvasAssignment[]> = { 'Overdue Assignments': [], 'Upcoming Assignments': [], 'Undated Assignments': [], 'Past Assignments': [] };
  for (const a of course.assignments) {
    if (!a.due && !a.multipleDueDates) groups['Undated Assignments'].push(a);
    else if (a.multipleDueDates || at(a.due!) >= now) groups['Upcoming Assignments'].push(a);
    else if (a.submitted) groups['Past Assignments'].push(a);
    else groups['Overdue Assignments'].push(a);
  }
  const row = (a: CanvasAssignment) => {
    const meta: string[] = [];
    if (a.unlockAt && at(a.unlockAt) > now) meta.push(`<b>Not available until</b> ${canvasTime(a.unlockAt, now)}`);
    else if (a.lockAt) meta.push(`<b>Available until</b> ${canvasTime(a.lockAt, now)}`);
    if (a.multipleDueDates) meta.push('<b>Due</b> Multiple Dates');
    else if (a.due) meta.push(`<b>Due</b> ${canvasTime(a.due, now)}`);
    meta.push(`${a.grade ?? '-'}/${a.points} pts`);
    if (a.submitted) meta.push('Submitted');
    return `<li class="ig-row"><a class="ig-title" href="${assignmentUrl(course, a)}">${esc(a.title)}</a><div class="meta">${meta.join(' | ')}</div></li>`;
  };
  const byDue = (x: CanvasAssignment, y: CanvasAssignment) => (x.due ?? '').localeCompare(y.due ?? '');
  for (const [name, list] of Object.entries(groups)) list.sort(name === 'Past Assignments' ? (x, y) => byDue(y, x) : byDue);
  const body = Object.entries(groups).filter(([, list]) => list.length)
    .map(([name, list]) => `<section><h2>${name}</h2><ul>${list.map(row).join('')}</ul></section>`).join('') || '<p>No assignments.</p>';
  return layout(state, `Assignments: ${course.name}`, `<h1>Assignments</h1><p>Show By: <b>Date</b> | Type</p>${body}`, course, 'Assignments');
}

const TEXT_ENTRY = 'a text entry box';

/** A text entry box's form, as "Start Assignment" (or "New Attempt") opens it. */
const textEntryForm = (course: CanvasCourse, a: CanvasAssignment) => `<form id="submit_online_text_entry_form" method="post" action="/courses/${course.id}/assignments/${a.id}/submissions">` +
  '<label for="submission_body">Text Entry</label><textarea id="submission_body" name="submission[body]" rows="10" cols="80"></textarea>' +
  '<button type="submit" id="submit_assignment_button">Submit Assignment</button></form>';

function assignmentPage(state: CanvasState, course: CanvasCourse, a: CanvasAssignment, now: Date, submitting = false): SiteAnswer {
  if (a.broken) return errorPage(state, course);
  const here = `/courses/${course.id}/${kindPath(a)}/${a.id}`;
  const facts = [
    ['Due', a.due ? canvasTime(a.due, now, 'by') : 'No Due Date'], ['Points', String(a.points)],
    ['Submitting', a.submissionTypes ?? (a.kind === 'quiz' ? 'an online quiz' : a.kind === 'discussion' ? 'a discussion post' : 'a file upload')],
    ...(a.unlockAt || a.lockAt ? [['Available', `${a.unlockAt ? canvasTime(a.unlockAt, now) : ''}${a.unlockAt && a.lockAt ? ' - ' : ''}${a.lockAt ? `until ${canvasTime(a.lockAt, now)}` : ''}`]] : []),
  ].map(([k, v]) => `<li><span class="title">${k}</span> <span class="value">${esc(v)}</span></li>`).join('');
  const textEntry = a.submissionTypes === TEXT_ENTRY;
  const status = a.submitted
    ? `<div class="details"><h2>Submission</h2><p>✓ Submitted!</p><p>${canvasTime(a.submitted, now)}</p>${a.grade ? `<p>Grade: ${esc(a.grade)} (${a.points} pts possible)</p>` : ''}` +
      `${a.submittedBody !== undefined ? `<h3>Submission details</h3><div class="submission-body">${esc(a.submittedBody)}</div>` : ''}` +
      `${textEntry ? (submitting ? textEntryForm(course, a) : `<a class="btn" href="${here}?submitting=1" role="button">New Attempt</a>`) : ''}</div>`
    : `<div class="details">${textEntry && submitting ? textEntryForm(course, a) : `<a class="btn" href="${textEntry ? `${here}?submitting=1` : '#submit'}" role="button">Start Assignment</a>`}</div>`;
  return layout(state, `${a.title}: ${course.name}`,
    `<h1 class="title">${esc(a.title)}</h1><ul class="student-assignment-overview">${facts}</ul>${status}<div class="description user_content">${a.description}</div>`,
    course, 'Assignments');
}

function announcementsPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const list = [...(course.announcements ?? [])].sort((x, y) => y.postedAt.localeCompare(x.postedAt));
  const body = list.map((a) => `<li class="ig-row"><a href="${announcementUrl(course, a)}">${esc(a.title)}</a><div class="meta">Posted on: ${canvasTime(a.postedAt, now)}</div></li>`).join('');
  return layout(state, `Announcements: ${course.name}`, `<h1>Announcements</h1><ul>${body || '<li>No announcements</li>'}</ul>`, course, 'Announcements');
}

function moduleItemLink(course: CanvasCourse, item: CanvasModuleItem): string {
  if (item.type === 'SubHeader') return `<b>${esc(item.title)}</b>`;
  const href = item.type === 'Page' ? `${CANVAS}/courses/${course.id}/pages/${item.ref}`
    : item.type === 'File' ? `${CANVAS}/courses/${course.id}/files/${item.ref}`
      : item.type === 'Assignment' ? (() => {
        const a = course.assignments.find((x) => x.id === Number(item.ref));
        return a ? assignmentUrl(course, a) : `${CANVAS}/courses/${course.id}/assignments/${item.ref}`;
      })() : String(item.ref);
  return `<a href="${esc(href)}">${esc(item.title)}</a> <span class="meta">${item.type === 'ExternalUrl' ? 'External Url' : item.type}</span>`;
}

function modulesPage(state: CanvasState, course: CanvasCourse): SiteAnswer {
  const body = (course.modules ?? []).map((m) => `<section class="context_module"><h2>${esc(m.name)}</h2><ul>${
    m.items.map((item) => `<li class="ig-row">${moduleItemLink(course, item)}</li>`).join('')}</ul></section>`).join('');
  return layout(state, `Modules: ${course.name}`, `<h1>Modules</h1>${body || '<p>No modules.</p>'}`, course, 'Modules');
}

function filesPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const body = (course.files ?? []).map((f) => `<tr><td><a href="${fileUrl(course, f)}">${esc(f.name)}</a></td><td>${esc(f.folder ?? 'course files')}</td>` +
    `<td>${canvasTime(f.uploadedAt, now)}</td><td>${Math.max(1, Math.round(f.text.length / 1024))} KB</td></tr>`).join('');
  return layout(state, `Files: ${course.name}`, `<h1>Files</h1><table><thead><tr><th>Name</th><th>Folder</th><th>Date Created</th><th>Size</th></tr></thead><tbody>${body}</tbody></table>`, course, 'Files');
}

function filePreview(state: CanvasState, course: CanvasCourse, f: CanvasFile, now: Date): SiteAnswer {
  const download = `${fileUrl(course, f)}/download?download_frd=1`;
  return layout(state, `${f.name}: ${course.name}`,
    `<h1>${esc(f.name)}</h1><p class="meta">Uploaded ${canvasTime(f.uploadedAt, now)}</p><p><a href="${download}" download>Download ${esc(f.name)}</a></p>` +
    `<div class="ef-file-preview" role="document"><pre style="white-space:pre-wrap">${esc(f.text)}</pre></div>`, course, 'Files');
}

function fileBytes(f: CanvasFile): SiteAnswer {
  const isPdf = /\.pdf$/i.test(f.name);
  return { file: { bytes: isPdf ? pdf(f.text) : f.text, type: isPdf ? 'application/pdf' : 'text/plain; charset=utf-8', name: f.name } };
}

function syllabusPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const dated = course.assignments.filter((a) => a.due && !a.multipleDueDates).sort((x, y) => x.due!.localeCompare(y.due!));
  const summary = dated.map((a) => `<tr><td>${canvasTime(a.due!, now)}</td><td><a href="${assignmentUrl(course, a)}">${esc(a.title)}</a></td></tr>`).join('');
  return layout(state, `Course Syllabus: ${course.name}`,
    `<h1>Course Syllabus</h1><div class="user_content">${course.syllabus ?? '<p>No syllabus posted.</p>'}</div>` +
    `<h2>Course Summary</h2><table><thead><tr><th>Date</th><th>Details</th></tr></thead><tbody>${summary}</tbody></table>`, course, 'Syllabus');
}

function gradesPage(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const rows = course.assignments.map((a) => `<tr><th><a href="${assignmentUrl(course, a)}">${esc(a.title)}</a><div class="meta">${esc(a.group ?? 'Assignments')}</div></th>` +
    `<td>${a.due && !a.multipleDueDates ? canvasTime(a.due, now) : ''}</td><td>${a.submitted ? 'Submitted' : ''}</td><td>${a.grade ?? '-'} / ${a.points}</td></tr>`).join('');
  return layout(state, `Grades for ${state.user}: ${course.name}`, `<h1>Grades for ${esc(state.user)}</h1><table><thead><tr><th>Name</th><th>Due</th><th>Status</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>`, course, 'Grades');
}

function courseHome(state: CanvasState, course: CanvasCourse, now: Date): SiteAnswer {
  const recent = [...(course.announcements ?? [])].sort((x, y) => y.postedAt.localeCompare(x.postedAt)).slice(0, 3)
    .map((a) => `<li><a href="${announcementUrl(course, a)}">${esc(a.title)}</a> <span class="meta">${canvasTime(a.postedAt, now)}</span></li>`).join('');
  const modules = (course.modules ?? []).map((m) => `<li>${esc(m.name)}</li>`).join('');
  return layout(state, course.name, `<h1>${esc(course.name)}</h1><p class="meta">${esc(course.code)} · ${esc(course.term ?? 'Fall 2026')}${course.instructor ? ` · ${esc(course.instructor)}` : ''}</p>` +
    `${recent ? `<h2>Recent Announcements</h2><ul>${recent}</ul>` : ''}${modules ? `<h2>Modules</h2><ul>${modules}</ul>` : ''}`, course, 'Home');
}

function dashboard(state: CanvasState, now: Date): SiteAnswer {
  const cards = state.courses.map((c) => `<div class="ic-DashboardCard"><a href="/courses/${c.id}"><h2>${esc(c.name)}</h2></a><p>${esc(c.code)}</p><p>${esc(c.term ?? 'Fall 2026')}</p></div>`).join('');
  const week = new Date(now.getTime() + 7 * 864e5);
  const todo = state.courses.flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates && !a.submitted && at(a.due) >= now && at(a.due) <= week).map((a) => ({ c, a })))
    .sort((x, y) => x.a.due!.localeCompare(y.a.due!))
    .map(({ c, a }) => `<li><a href="${assignmentUrl(c, a)}">${esc(a.title)}</a><div class="meta">${esc(c.name)} · ${a.points} points · ${canvasTime(a.due!, now)}</div></li>`).join('');
  return layout(state, 'Dashboard', `<h1>Dashboard</h1><div class="ic-DashboardCard__box">${cards}</div><aside><h2>To Do</h2><ul>${todo || '<li>Nothing for now</li>'}</ul></aside>`);
}

function coursesPage(state: CanvasState): SiteAnswer {
  const rows = state.courses.map((c) => `<tr><td><a href="/courses/${c.id}">${esc(c.name)}</a></td><td>${esc(c.code)}</td><td>${esc(c.term ?? 'Fall 2026')}</td><td>Student</td><td>Yes</td></tr>`).join('');
  return layout(state, 'Courses', `<h1>All Courses</h1><table><thead><tr><th>Course</th><th>Nickname</th><th>Term</th><th>Enrolled as</th><th>Published</th></tr></thead><tbody>${rows}</tbody></table>`);
}

function calendar(state: CanvasState, now: Date): SiteAnswer {
  const items = state.courses.flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates).map((a) => ({ c, a }))).sort((x, y) => x.a.due!.localeCompare(y.a.due!))
    .map(({ c, a }) => `<li><a href="${assignmentUrl(c, a)}">${esc(a.title)}</a> <span class="meta">${esc(c.name)} · Due ${canvasTime(a.due!, now)}</span></li>`).join('');
  return layout(state, 'Calendar', `<h1>Calendar</h1><h2>Agenda</h2><ul>${items}</ul>`);
}

const iso = (time: LocalTime | null | undefined) => (time ? at(time).toISOString() : null);

function api(path: string[], state: CanvasState, req: SiteRequest): SiteAnswer {
  const course = state.courses.find((c) => String(c.id) === path[1]);
  if (path[0] === 'courses' && path.length === 1) return { json: state.courses.map((c) => ({ id: c.id, name: c.name, course_code: c.code })) };
  if (path[0] === 'users' && path[1] === 'self' && path[2] === 'todo') {
    return { json: state.courses.flatMap((c) => c.assignments.filter((a) => a.due && !a.multipleDueDates && !a.submitted && at(a.due) >= req.now).map((a) => ({
      type: 'submitting', course_id: c.id, assignment: { id: a.id, name: a.title, due_at: iso(a.due), html_url: assignmentUrl(c, a) },
    }))) };
  }
  if (!course) return null;
  if (path[2] === 'assignments' && path.length === 3) {
    if (course.assignmentsBroken) return { status: 500, json: { errors: [{ message: 'An error occurred.' }] } };
    return { json: course.assignments.map((a) => ({
      id: a.id, name: a.title, due_at: a.multipleDueDates ? null : iso(a.due), unlock_at: iso(a.unlockAt), lock_at: iso(a.lockAt),
      points_possible: a.points, html_url: assignmentUrl(course, a), has_submitted_submissions: !!a.submitted,
    })) };
  }
  if (path[2] === 'assignments' && path[3]) {
    const a = course.assignments.find((x) => String(x.id) === path[3]);
    if (!a) return null;
    if (a.broken) return { status: 500, json: { errors: [{ message: 'An error occurred.' }] } };
    return { json: { id: a.id, name: a.title, due_at: iso(a.due), points_possible: a.points, description: a.description, html_url: assignmentUrl(course, a) } };
  }
  if (path[2] === 'discussion_topics' && req.query.get('only_announcements') === 'true') {
    return { json: (course.announcements ?? []).map((a) => ({ id: a.id, title: a.title, posted_at: iso(a.postedAt), message: a.body, html_url: announcementUrl(course, a) })) };
  }
  if (path[2] === 'modules') {
    return { json: (course.modules ?? []).map((m) => ({ id: m.id, name: m.name, items: m.items.map((i) => ({ title: i.title, type: i.type })) })) };
  }
  if (path[2] === 'files') {
    return { json: (course.files ?? []).map((f) => ({ id: f.id, display_name: f.name, created_at: iso(f.uploadedAt), url: `${fileUrl(course, f)}/download?download_frd=1` })) };
  }
  return null;
}

/** /courses/<id>/... */
function coursePart(state: CanvasState, course: CanvasCourse, rest: string[], now: Date, req: SiteRequest): SiteAnswer {
  const [section, id, more] = rest;
  if (req.method === 'POST' && section === 'assignments' && more === 'submissions') {
    const a = course.assignments.find((x) => String(x.id) === id && x.submissionTypes === TEXT_ENTRY);
    if (!a || a.broken) return null;
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    a.submitted = local;
    a.submittedBody = (req.form['submission[body]'] ?? '').replace(/\r\n/g, '\n');
    return { redirect: `/courses/${course.id}/assignments/${a.id}` };
  }
  if (!section) return courseHome(state, course, now);
  if (section === 'assignments' && !id) return assignmentsPage(state, course, now);
  if (section === 'assignments' && id === 'syllabus') return syllabusPage(state, course, now);
  if (['assignments', 'quizzes', 'discussion_topics'].includes(section) && id) {
    const a = course.assignments.find((x) => String(x.id) === id && kindPath(x) === section);
    if (a) return assignmentPage(state, course, a, now, req.query.has('submitting'));
    const ann = section === 'discussion_topics' ? course.announcements?.find((x) => String(x.id) === id) : undefined;
    if (ann) {
      return layout(state, `${ann.title}: ${course.name}`, `<h1>${esc(ann.title)}</h1><p class="meta">${esc(ann.author ?? course.instructor ?? 'Instructor')} · ` +
        `${canvasTime(ann.postedAt, now)}</p><div class="user_content">${ann.body}</div>`, course, 'Announcements');
    }
    return null;
  }
  if (section === 'announcements') return announcementsPage(state, course, now);
  if (section === 'modules') return modulesPage(state, course);
  if (section === 'pages' || section === 'wiki') {
    const page = id ? course.pages?.find((p) => p.slug === id) : undefined;
    if (page) return layout(state, `${page.title}: ${course.name}`, `<h1 class="page-title">${esc(page.title)}</h1><div class="user_content">${page.body}</div>`, course, 'Pages');
    if (!id) {
      const list = (course.pages ?? []).map((p) => `<li><a href="${pageUrl(course, p)}">${esc(p.title)}</a></li>`).join('');
      return layout(state, `Pages: ${course.name}`, `<h1>Pages</h1><ul>${list}</ul>`, course, 'Pages');
    }
    return null;
  }
  if (section === 'files' && !id) return filesPage(state, course, now);
  if (section === 'files' && id) {
    const f = course.files?.find((x) => String(x.id) === id);
    if (!f) return null;
    return more === 'download' || more === 'preview' ? fileBytes(f) : filePreview(state, course, f, now);
  }
  if (section === 'grades') return gradesPage(state, course, now);
  return null;
}

const site: Site<CanvasState> = {
  hosts: ['canvas.rutgers.edu', 'rutgers.instructure.com', 'cas.rutgers.edu', 'api-5f1c2e7a.duosecurity.com'],
  empty: () => ({ signIn: 'in', user: 'Student', courses: [] }),
  answer(req, state) {
    const parts = req.path.split('/').filter(Boolean).map(decodeURIComponent);
    if (req.host === 'canvas.rutgers.edu') return parts.length ? { redirect: `${CANVAS}${req.path}${req.url.search}` } : landing();
    if (req.host === 'cas.rutgers.edu') return state.signIn === 'in' ? { redirect: req.query.get('service') ?? `${CANVAS}/` } : casPage(req);
    if (req.host.endsWith('duosecurity.com')) return duoPage(req, state);
    if (parts[0] === 'login') return signInGate(req, state) ?? { redirect: '/' };
    const gate = signInGate(req, state);
    if (gate) return parts[0] === 'api' ? { status: 401, json: { errors: [{ message: 'user authorization required' }] } } : gate;
    if (parts[0] === 'favicon.ico') return { status: 204, html: '' };
    if (parts[0] === 'api' && parts[1] === 'v1') return api(parts.slice(2), state, req);
    if (!parts.length) return dashboard(state, req.now);
    if (parts[0] === 'courses' && parts.length === 1) return coursesPage(state);
    if (parts[0] === 'calendar') return calendar(state, req.now);
    if (parts[0] === 'courses') {
      const course = state.courses.find((c) => String(c.id) === parts[1]);
      return course ? coursePart(state, course, parts.slice(2), req.now, req) : null;
    }
    return null;
  },
};

export default site;
