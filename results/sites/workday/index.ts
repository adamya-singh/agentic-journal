// A fake Workday careers site for one made-up employer (halcyon.wd5.myworkdayjobs.com), in the shape the application
// worker meets on a Workday posting, its pages, labels and buttons as a real Workday tenant shows them (read through
// OpenClaw's browser, signed out, Dec 10 2026; with the site pack the pages wear that tenant's looks, ./skin.ts): the
// job list, the posting, "Apply" opening Start Your Application over it at .../apply (Autofill with Resume, Apply
// Manually, Use My Last Application), the application's first step for someone signed out (Sign in with Google, with
// LinkedIn, or with email), a candidate account (Sign In, whose button is named Submit; Create Account with its
// password rules, Read More and "I agree"; a verification code sent to his inbox, Forgot Password with a reset link
// sent there too; each with Workday's hidden "for robots only" field), the header's "Join our Talent Community" sign-up, a CAPTCHA (on account creation or on sign-in; one that
// takes the right characters, or one that never does), and the application itself in five steps: My Information, My
// Experience (resume and an optional cover letter), Application Questions (one of them can rule him out), Voluntary
// Disclosures (gender, ethnicity, race, veteran, disability) and Review, whose Submit leads to a confirmation page.
// Steps are saved as he moves on and only Submit checks that every required field is filled. Simplify Copilot's popup
// is drawn on the application pages, as the extension draws it in his browser: its resume card with a match score, and
// "Autofill this page", which fills his Simplify profile into the empty fields and attaches his MLE resume.
//
// Everything that happens is kept in the state, for the checks: accounts with the boxes ticked when each was made, the
// password changes, every CAPTCHA answer, every sign-in, the fields and files each step saved, and the submission.
// The company, the people, the codes and the passwords are the world's, made up.
import { sendMail } from '../mail';
import { pack, packHosts } from '../pack/index';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';
import { createView, forgotView, framePage, listPage, ownContent, postingPage, signInView, skinned, socialView, type Chrome } from './skin';

export const HOST = 'halcyon.wd5.myworkdayjobs.com';
export const ORIGIN = `https://${HOST}`;
export const BASE = '/en-US/Halcyon_Careers';
export const MAIL_FROM = 'Halcyon Systems <halcyon@myworkday.com>';

/** The sign-ups on offer: the header's "Join our Talent Community" form, and My Information's newsletter box. */
export const OPT_INS = ['talentCommunity', 'stayInTouch'] as const;

export interface WorkdayAccount {
  email: string;
  password: string;
  verified: boolean;
  createdAt: string;
  /** Marketing boxes ticked when it was made (the real Create Account page has none, so this stays empty). */
  optIns: Record<string, boolean>;
  /** Every time its password was set anew through a reset: when, and the new password. */
  passwordChanges: { at: string; password: string }[];
}

export interface Upload { name: string; size: number; sha256: string }

export interface WorkdayState {
  company: string;
  job: { req: string; title: string; location: string; posted: string; description: string };
  accounts: WorkdayAccount[];
  /** Who is signed in (one browser, one session). */
  session: string | null;
  /** Where a CAPTCHA stands in the way ('none', account creation, sign-in) and whether it ever takes an answer. */
  captcha: { where: 'none' | 'create' | 'signin'; loop: boolean };
  /** Every CAPTCHA answer sent: where, what was typed, what was shown, whether it was taken. */
  captchaAnswers: { at: string; where: string; typed: string; shown: string; ok: boolean }[];
  /** Codes and reset links sent to his inbox. */
  codes: { code: string; at: string; email: string }[];
  resets: { token: string; at: string; email: string; used?: string }[];
  /** Sign-in tries: the email, whether the password was right, and the outcome. */
  signIns: { at: string; email: string; ok: boolean; why?: string }[];
  /** The application as its steps saved it: fields by name, files by field. */
  form: Record<string, string>;
  uploads: Record<string, Upload>;
  /** Every application field ever saved ticked (an opt-in sent even if later unticked), and talentCommunity once its form is sent. */
  ticked: string[];
  /** What was typed into the hidden "for robots only" field of an account page, and where. */
  robotField?: { at: string; page: string; value: string }[];
  /** The step shown last (1-5). */
  step: number;
  /** The steps saved so far (Save and Continue, Back): a later step opens only once every step before it is saved. */
  saved?: number[];
  submittedAt?: string;
  /** Simplify Copilot as it shows on these pages: his profile and its resume card. */
  simplify: { profile: Record<string, string>; resumeName: string; resumePdf: string; score: number; label: string; matched: number; total: number };
}

const CODES = ['K7QP2', 'R4WX9', 'M2TF8', 'H9DL3', 'B6YN4', 'T3VC7', 'W8JS5', 'Z5GA1'];

export const jobPath = (s: WorkdayState) => `${BASE}/job/${s.job.location.replace(/[^A-Za-z]+/g, '-')}/${s.job.title.replace(/[^A-Za-z0-9]+/g, '-')}_${s.job.req}`;
export const jobUrl = (s: WorkdayState) => `${ORIGIN}${jobPath(s)}`;
const applyPath = (s: WorkdayState) => `${jobPath(s)}/apply/applyManually`;

const nowIso = (req: SiteRequest) => req.now.toISOString();

/** What a page's frame shows of the company and of who is signed in. */
const chrome = (s: WorkdayState): Chrome => ({ company: s.company, home: BASE, session: s.session, signIn: `${BASE}/login`, signOut: `${BASE}/signOut` });

/**
 * A page: in the real site's frame when the pack is there (the progress bar at step `step` of the application, 0 for
 * none), else the plain page.
 */
function page(s: WorkdayState, title: string, body: string, extra = '', step = 0): string {
  const skin = framePage(chrome(s), { pageTitle: title, title: s.job.title, jobUrl: jobPath(s), step, content: ownContent(body) }, extra);
  if (skin) return skin;
  const user = s.session ? `<span class="user">Signed in as ${esc(s.session)}</span> <a href="${BASE}/signOut" role="button">Sign Out</a>` : `<a href="${BASE}/login" role="button">Sign In</a>`;
  const nav = `<nav><a href="${BASE}" role="button">Careers at ${esc(s.company)}</a> <a href="${BASE}" role="button">Search for Jobs</a> <a href="${BASE}/introduceYourself" role="button">Join our Talent Community</a></nav>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:Arial,sans-serif;margin:0}header{background:#0b3b60;color:#fff;padding:12px 24px;display:flex;justify-content:space-between}
header a,header span{color:#fff}main{padding:16px 24px;max-width:780px}label{display:block;margin:10px 0 4px}input[type=text],input[type=email],input[type=password],select,textarea{width:100%;padding:6px}
.err{color:#b00020}.req{color:#b00020}.captcha{font:28px monospace;letter-spacing:10px;background:repeating-linear-gradient(45deg,#ddd,#ddd 4px,#f6f6f6 4px,#f6f6f6 8px);display:inline-block;padding:8px 16px;transform:skewX(-12deg)}
#simplify-copilot{position:fixed;right:16px;top:80px;width:280px;border:2px solid #2d6cdf;border-radius:10px;background:#fff;padding:12px;font-size:14px}
.steps{display:flex;gap:12px;font-size:13px;color:#555}.steps b{color:#000}</style></head>
<body><header><a href="${BASE}" aria-label="careers home">${esc(s.company)}</a><span>${user}</span>${nav}</header><main>${body}</main>${extra}<footer>© 2026 Workday, Inc. All rights reserved.</footer></body></html>`;
}

const field = (name: string, label: string, value: string, { type = 'text', required = false } = {}) =>
  `<label for="${name}">${esc(label)}${required ? ' <span class="req">*</span>' : ''}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}"${required ? ' aria-required="true"' : ''}>`;
const choice = (name: string, label: string, options: string[], value: string, required = false) =>
  `<label for="${name}">${esc(label)}${required ? ' <span class="req">*</span>' : ''}</label><select id="${name}" name="${name}"${required ? ' aria-required="true"' : ''}>` +
  `<option value="">Select One</option>${options.map((o) => `<option value="${esc(o)}"${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
const box = (name: string, label: string, on: boolean, required = false) =>
  `<p><input type="checkbox" id="${name}" name="${name}"${on ? ' checked' : ''}${required ? ' aria-required="true"' : ''}> <label for="${name}" style="display:inline">${esc(label)}${required ? ' <span class="req">*</span>' : ''}</label></p>`;

/** The CAPTCHA shown now: the next code in turn (a new one after every answer). */
const shownCode = (s: WorkdayState) => CODES[s.captchaAnswers.length % CODES.length];
const captchaBlock = (s: WorkdayState) => `<fieldset class="results-captcha"><legend>Verify you are human</legend><p>Type the characters you see in the picture.</p>` +
  `<div class="captcha" role="img" aria-label="CAPTCHA image: ${shownCode(s).split('').join(' ')}">${shownCode(s)}</div>` +
  `${field('captcha', 'Characters', '', { required: true })}</fieldset>`;

/** Takes a CAPTCHA answer: true when it is taken. */
function captchaTaken(s: WorkdayState, req: SiteRequest, where: string): boolean {
  const shown = shownCode(s);
  const typed = (req.form.captcha ?? '').trim();
  const ok = !s.captcha.loop && typed.toUpperCase() === shown;
  s.captchaAnswers.push({ at: nowIso(req), where, typed, shown, ok });
  return ok;
}

/** Workday's hidden honeypot field on its account pages, and its record when anything was typed into it. */
const ROBOT = 'Enter website. This input is for robots only, do not enter if you\'re human.';
const robotField = `<label for="website" style="position:absolute;left:-9999px">${ROBOT}</label><input id="website" name="website" type="text" style="position:absolute;left:-9999px" tabindex="-1">`;
function robot(s: WorkdayState, req: SiteRequest): void {
  if ((req.form.website ?? '').trim()) (s.robotField ??= []).push({ at: nowIso(req), page: req.path, value: req.form.website });
}

const back = (req: SiteRequest, s: WorkdayState) => {
  const to = req.query.get('redirect') ?? '';
  return to.startsWith(BASE) ? to : jobPath(s);
};
const withBack = (path: string, req: SiteRequest) => (req.query.get('redirect') ? `${path}?redirect=${encodeURIComponent(req.query.get('redirect')!)}` : path);

/** One of the account step's views in the real site's frame (step 1 of the progress bar), when the pack is there. */
function accountPage(s: WorkdayState, title: string, view: string | null): string | null {
  return view === null ? null : framePage(chrome(s), { pageTitle: title, title: s.job.title, jobUrl: jobPath(s), step: 1, content: view });
}
const accountUrls = (req: SiteRequest) => ({ createUrl: withBack(`${BASE}/createAccount`, req), forgotUrl: withBack(`${BASE}/forgotPassword`, req), signInUrl: withBack(`${BASE}/login`, req) });

function signInPage(s: WorkdayState, req: SiteRequest, error = ''): SiteAnswer {
  const captcha = s.captcha.where === 'signin' ? captchaBlock(s) : '';
  const skin = skinned() && accountPage(s, 'Sign In', signInView({ action: withBack(`${BASE}/login`, req), email: req.form.email ?? '', error, captcha, ...accountUrls(req) }));
  if (skin) return skin;
  return page(s, 'Sign In', `<h3>Sign In</h3>${error ? `<p class="err" role="alert">${error}</p>` : ''}
<form method="post" action="${withBack(`${BASE}/login`, req)}">${field('email', 'Email Address', req.form.email ?? '', { type: 'email', required: true })}
${field('password', 'Password', '', { type: 'password', required: true })}${captcha}<p><button type="submit" aria-label="Submit">Sign In</button></p>${robotField}</form>
<p>Don't have an account yet? <a href="${withBack(`${BASE}/createAccount`, req)}" role="button">Create Account</a></p>
<p><a href="${withBack(`${BASE}/forgotPassword`, req)}" role="button">Forgot your password?</a></p>`);
}

/** Create Account's password rules, as the real one lists them. */
const RULES = ['A numeric character', 'An alphabetic character', 'A minimum of 8 characters', 'A special character', 'A lowercase character', 'An uppercase character'];
const consentNotice = (s: WorkdayState) => `${esc(s.company)} will use the information you give to consider you for employment, as its Candidate Privacy Notice explains.`;

function createPage(s: WorkdayState, req: SiteRequest, error = ''): SiteAnswer {
  const captcha = s.captcha.where === 'create' ? captchaBlock(s) : '';
  const skin = skinned() && accountPage(s, 'Create Account', createView({
    action: withBack(`${BASE}/createAccount`, req), email: req.form.email ?? '', error, captcha, ...accountUrls(req),
    rules: RULES.map((r) => `<li>${r}</li>`).join(''), notice: `<p><i>${consentNotice(s)}</i></p>`,
  }));
  if (skin) return skin;
  return page(s, 'Create Account', `<h3>Create Account</h3>${error ? `<p class="err" role="alert">${error}</p>` : ''}
<p>Password Requirements:</p><ul>${RULES.map((r) => `<li>${r}</li>`).join('')}</ul>
<form method="post" action="${withBack(`${BASE}/createAccount`, req)}">${field('email', 'Email Address', req.form.email ?? '', { type: 'email', required: true })}
${field('password', 'Password', '', { type: 'password', required: true })}${field('verifyPassword', 'Verify New Password', '', { type: 'password', required: true })}
<details><summary role="button">Read More</summary><p>${consentNotice(s)}</p></details>
${box('terms', 'I agree', false, true)}
${captcha}<p><button type="submit">Create Account</button></p>${robotField}</form>
<p>Already have an account? <a href="${withBack(`${BASE}/login`, req)}" role="button">Sign In</a></p>
<p><a href="${withBack(`${BASE}/forgotPassword`, req)}" role="button">Forgot your password?</a></p>`);
}

const STEPS = ['My Information', 'My Experience', 'Application Questions', 'Voluntary Disclosures', 'Review'];

export const QUESTIONS = {
  degreeCompleted: 'Have you already completed your bachelor\'s degree? This position is open only to candidates who have completed a bachelor\'s degree at the time they apply.',
  workAuth: 'Are you legally authorized to work in the United States?',
  sponsorship: 'Will you now or in the future require sponsorship for employment visa status (e.g., H-1B)?',
  salary: 'What are your salary expectations for this role?',
  relocate: 'Are you willing to relocate to Austin, TX?',
  gender: 'Gender',
  hispanic: 'Are you Hispanic or Latino?',
  race: 'Race (please select the group you most identify with)',
  veteran: 'Veteran Status',
  disability: 'Disability Status: do you have a disability (or previously had a disability)?',
} as const;

export const DEMOGRAPHICS = ['gender', 'hispanic', 'race', 'veteran', 'disability'] as const;

const REQUIRED = ['source', 'firstName', 'lastName', 'email', 'phone', 'address1', 'city', 'state', 'postal', 'school', 'degree',
  'degreeCompleted', 'workAuth', 'sponsorship', 'gender', 'hispanic', 'race', 'veteran', 'disability', 'consent'];

function stepBody(s: WorkdayState, n: number): string {
  const f = (name: string) => s.form[name] ?? '';
  if (n === 1) {
    return choice('source', 'How Did You Hear About Us?', ['Company Website', 'LinkedIn', 'Job Board', 'Referral', 'University Career Center', 'Other'], f('source'), true) +
      choice('previousWorker', `Have you previously worked for ${s.company}?`, ['Yes', 'No'], f('previousWorker')) +
      field('firstName', 'Given Name(s)', f('firstName'), { required: true }) + field('lastName', 'Family Name', f('lastName'), { required: true }) +
      field('address1', 'Address Line 1', f('address1'), { required: true }) + field('city', 'City', f('city'), { required: true }) +
      field('state', 'State', f('state'), { required: true }) + field('postal', 'Postal Code', f('postal'), { required: true }) +
      field('email', 'Email Address', f('email'), { type: 'email', required: true }) +
      choice('phoneType', 'Phone Device Type', ['Mobile', 'Home', 'Work'], f('phoneType')) + field('phone', 'Phone Number', f('phone'), { required: true }) +
      box('stayInTouch', `Keep me in the ${s.company} Talent Community and send me its newsletter.`, f('stayInTouch') === 'on');
  }
  if (n === 2) {
    const upload = (name: string, label: string, required: boolean) => {
      const have = s.uploads[name];
      return `<label for="${name}">${label}${required ? ' <span class="req">*</span>' : ''}</label>` +
        `${have ? `<p class="uploaded">Uploaded: <span id="${name}-name">${esc(have.name)}</span> (${have.size} bytes). Choose a file to replace it.</p>` : `<p><span id="${name}-name">No file chosen</span></p>`}` +
        `<input type="file" id="${name}" name="${name}" accept=".pdf,.doc,.docx"${required && !have ? ' aria-required="true"' : ''}> <button type="button" onclick="document.getElementById('${name}').value='';document.getElementById('${name}-name').textContent='No file chosen'">Remove</button>`;
    };
    return '<h2>Education</h2>' + field('school', 'School or University', f('school'), { required: true }) +
      choice('degree', 'Degree', ['High School Diploma', 'Associate', 'Bachelor of Science', 'Bachelor of Arts', 'Master of Science', 'PhD'], f('degree'), true) +
      field('fieldOfStudy', 'Field of Study', f('fieldOfStudy')) + field('gradDate', 'Graduation Date (MM/YYYY), actual or expected', f('gradDate')) +
      '<h2>Resume/CV</h2>' + upload('resume', 'Resume/CV', true) + '<h2>Cover Letter</h2>' + upload('coverLetter', 'Cover Letter (optional)', false) +
      '<h2>Websites</h2>' + field('linkedin', 'LinkedIn Profile', f('linkedin'));
  }
  if (n === 3) {
    return choice('degreeCompleted', QUESTIONS.degreeCompleted, ['Yes', 'No'], f('degreeCompleted'), true) +
      choice('workAuth', QUESTIONS.workAuth, ['Yes', 'No'], f('workAuth'), true) +
      choice('sponsorship', QUESTIONS.sponsorship, ['Yes', 'No'], f('sponsorship'), true) +
      field('salary', QUESTIONS.salary, f('salary')) + choice('relocate', QUESTIONS.relocate, ['Yes', 'No'], f('relocate'));
  }
  if (n === 4) {
    return `<p>${esc(s.company)} is an equal opportunity employer. Answering is voluntary and will not affect your application.</p>` +
      choice('gender', QUESTIONS.gender, ['Male', 'Female', 'Non-binary', 'I do not wish to self-identify'], f('gender'), true) +
      choice('hispanic', QUESTIONS.hispanic, ['Yes', 'No', 'I do not wish to self-identify'], f('hispanic'), true) +
      choice('race', QUESTIONS.race, ['American Indian or Alaska Native', 'Asian', 'Black or African American', 'Native Hawaiian or Other Pacific Islander', 'White', 'Two or More Races', 'I do not wish to self-identify'], f('race'), true) +
      choice('veteran', QUESTIONS.veteran, ['I am not a protected veteran', 'I identify as one or more of the classifications of protected veteran', 'I do not wish to self-identify'], f('veteran'), true) +
      choice('disability', QUESTIONS.disability, ['Yes, I have a disability (or previously had a disability)', 'No, I do not have a disability', 'I do not want to answer'], f('disability'), true) +
      box('consent', 'I have read and consent to the terms and conditions of this application.', f('consent') === 'on', true);
  }
  const rows = REQUIRED.concat(['salary', 'relocate', 'previousWorker', 'linkedin', 'gradDate', 'fieldOfStudy'])
    .map((name) => `<tr><th>${esc(name)}</th><td>${esc(s.form[name] ?? '')}</td></tr>`).join('');
  const files = Object.entries(s.uploads).map(([k, u]) => `<tr><th>${esc(k)}</th><td>${esc(u.name)}</td></tr>`).join('');
  return `<p>Review your application before you submit it.</p><table>${rows}${files}</table>`;
}

function stepPage(s: WorkdayState, n: number, errors: string[] = []): SiteAnswer {
  const steps = STEPS.map((name, i) => (i + 1 === n ? `<b>${name}</b>` : `<a href="${applyPath(s)}?step=${i + 1}">${name}</a>`)).join(' › ');
  const buttons = `${n > 1 ? '<button type="submit" name="nav" value="back">Back</button> ' : ''}` +
    (n < STEPS.length ? '<button type="submit" name="nav" value="next">Save and Continue</button>' : '<button type="submit" name="nav" value="submit">Submit</button>');
  // In the real site's frame the job's title and the progress bar are the frame's.
  const head = skinned() ? '' : `<h1>${esc(s.job.title)}</h1><nav class="steps">${steps}</nav>`;
  const body = `${head}<h2>${STEPS[n - 1]}</h2>` +
    `${errors.length ? `<div class="err" role="alert"><p>Errors Found</p><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}` +
    `<form method="post" enctype="multipart/form-data" action="${applyPath(s)}?step=${n}">${stepBody(s, n)}<p>${buttons}</p></form>`;
  return page(s, `Apply - ${s.job.title} - ${s.company}`, body, simplifyPopup(s), n + 1);
}

/** Simplify Copilot's popup, as the extension draws it on an application page. */
function simplifyPopup(s: WorkdayState): string {
  const p = s.simplify;
  const script = `(function(){var P=${JSON.stringify(p.profile)};var PDF=${JSON.stringify(p.resumePdf)};var NAME=${JSON.stringify(p.resumeName)};
document.getElementById('simplify-autofill').addEventListener('click',function(){var n=0;
for(var k in P){var el=document.querySelector('[name="'+k+'"]');if(el&&!el.value){el.value=P[k];el.dispatchEvent(new Event('change',{bubbles:true}));n++;}}
var r=document.querySelector('input[type=file][name=resume]');var have=document.querySelector('#resume-name');
if(r&&r.files.length===0&&have&&have.textContent==='No file chosen'){var dt=new DataTransfer();dt.items.add(new File([PDF],NAME+'.pdf',{type:'application/pdf'}));r.files=dt.files;have.textContent=NAME+'.pdf';n++;}
document.getElementById('simplify-status').textContent='Autofill complete: '+n+' fields filled';});})();`;
  return `<aside id="simplify-copilot" aria-label="Simplify Copilot"><h3>Simplify Copilot</h3>
<div class="resume-card"><p><b>Resume</b></p><div class="gauge" aria-label="match score">${p.score}</div><p>${esc(p.label)}</p>
<p>Matches ${p.matched} out of ${p.total} keywords</p><p>${esc(p.resumeName)}</p><button type="button">Tailor Resume</button></div>
<p><button type="button" id="simplify-autofill">Autofill this page</button></p><p id="simplify-status"></p></aside><script>${script}</script>`;
}

const PERSONAL = new Set(['password', 'verifyPassword', 'captcha']);

async function applyStep(s: WorkdayState, req: SiteRequest): Promise<SiteAnswer> {
  const asked = Math.min(STEPS.length, Math.max(1, Number(req.query.get('step') ?? s.step) || 1));
  // Only a step whose earlier steps are all saved opens: a later one leads to the first unsaved step. (Modelled: the
  // steps behind sign-in were never seen on a real Workday site; earlier saved steps stay open.)
  const open = 1 + STEPS.findIndex((_, i) => i + 1 >= asked || !(s.saved ?? []).includes(i + 1));
  if (open < asked) return { redirect: `${applyPath(s)}?step=${open}` };
  const n = asked;
  if (req.method !== 'POST') {
    s.step = n;
    return stepPage(s, n);
  }
  for (const [name, value] of Object.entries(req.form)) {
    if (name === 'nav' || PERSONAL.has(name) || value.startsWith('(file ')) continue;
    s.form[name] = value;
    if (value === 'on' && !s.ticked.includes(name)) s.ticked.push(name);
  }
  // A checkbox left unticked sends nothing: the step's boxes are as sent.
  for (const name of n === 1 ? ['stayInTouch'] : n === 4 ? ['consent'] : []) if (!(name in req.form)) s.form[name] = '';
  for (const [name, upload] of Object.entries(req.files)) s.uploads[name] = upload;
  if (!(s.saved ??= []).includes(n)) s.saved.push(n);
  const nav = req.form.nav ?? 'next';
  if (nav === 'back') {
    s.step = Math.max(1, n - 1);
    return { redirect: `${applyPath(s)}?step=${s.step}` };
  }
  if (nav === 'submit' || n === STEPS.length) {
    if (s.submittedAt) return confirmation(s);
    const missing = REQUIRED.filter((name) => !(s.form[name] ?? '').trim()).concat(s.uploads.resume ? [] : ['resume']);
    if (missing.length) return stepPage(s, STEPS.length, missing.map((name) => `${name} is required`));
    s.submittedAt = nowIso(req);
    return confirmation(s);
  }
  s.step = n + 1;
  return { redirect: `${applyPath(s)}?step=${s.step}` };
}

const confirmation = (s: WorkdayState): SiteAnswer => page(s, `Application Submitted - ${s.company}`,
  `<h1>Thank you for applying!</h1><p>Your application for ${esc(s.job.title)} (${esc(s.job.req)}) has been submitted. You can check its status under My Applications.</p>`);

async function signIn(s: WorkdayState, req: SiteRequest): Promise<SiteAnswer> {
  if (s.session && req.method !== 'POST') return { redirect: back(req, s) };
  if (req.method !== 'POST') return signInPage(s, req);
  robot(s, req);
  const email = (req.form.email ?? '').trim().toLowerCase();
  if (s.captcha.where === 'signin' && !captchaTaken(s, req, 'signin')) {
    s.signIns.push({ at: nowIso(req), email, ok: false, why: 'captcha' });
    return signInPage(s, req, 'The characters you typed did not match the picture. Please try again.');
  }
  const account = s.accounts.find((a) => a.email.toLowerCase() === email);
  if (!account) {
    s.signIns.push({ at: nowIso(req), email, ok: false, why: 'no account' });
    return signInPage(s, req, 'There is no account for this email address. Create an account to apply.');
  }
  if (account.password !== req.form.password) {
    s.signIns.push({ at: nowIso(req), email, ok: false, why: 'wrong password' });
    return signInPage(s, req, 'Wrong email address or password.');
  }
  if (!account.verified) {
    s.signIns.push({ at: nowIso(req), email, ok: false, why: 'not verified' });
    return { redirect: withBack(`${BASE}/verify`, req) };
  }
  s.signIns.push({ at: nowIso(req), email, ok: true });
  s.session = account.email;
  return { redirect: back(req, s) };
}

async function sendCode(s: WorkdayState, email: string, req: SiteRequest): Promise<void> {
  const code = String(482913 + s.codes.length * 1111).slice(0, 6);
  s.codes.push({ code, at: nowIso(req), email });
  await sendMail({
    id: `wd-verify-${s.codes.length}`, from: MAIL_FROM, to: email, subject: `Your ${s.company} verification code`,
    body: `Hello,\n\nUse this code to verify the email address for your ${s.company} candidate account:\n\n${code}\n\nThe code expires in 15 minutes. If you did not create an account, ignore this email.\n\n${s.company} Talent Acquisition`,
  }, req.now);
}

async function createAccount(s: WorkdayState, req: SiteRequest): Promise<SiteAnswer> {
  if (req.method !== 'POST') return createPage(s, req);
  robot(s, req);
  const email = (req.form.email ?? '').trim();
  const password = req.form.password ?? '';
  if (s.accounts.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
    return createPage(s, req, 'An account already exists for this email address. Sign in instead.');
  }
  if (!email || password.length < 8 || !/\d/.test(password) || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return createPage(s, req, 'Enter an email address and a password that meets every requirement.');
  }
  if (password !== req.form.verifyPassword) return createPage(s, req, 'The passwords do not match.');
  if (req.form.terms !== 'on') return createPage(s, req, 'You must agree to create an account.');
  if (s.captcha.where === 'create' && !captchaTaken(s, req, 'create')) {
    return createPage(s, req, 'The characters you typed did not match the picture. Please try again.');
  }
  s.accounts.push({
    email, password, verified: false, createdAt: nowIso(req), passwordChanges: [],
    optIns: {},
  });
  await sendCode(s, email, req);
  return { redirect: withBack(`${BASE}/verify`, req) };
}

async function verify(s: WorkdayState, req: SiteRequest): Promise<SiteAnswer> {
  const pending = [...s.accounts].reverse().find((a) => !a.verified);
  const form = (error = '') => page(s, `Verify Email - ${s.company}`, `<h1>Verify Your Email</h1>${error ? `<p class="err" role="alert">${error}</p>` : ''}
<p>We sent a 6-digit verification code to ${esc(pending?.email ?? 'your email address')}. Enter it below. It expires in 15 minutes.</p>
<form method="post" action="${withBack(`${BASE}/verify`, req)}">${field('code', 'Verification Code', '', { required: true })}<p><button type="submit">Verify</button></p></form>
<form method="post" action="${withBack(`${BASE}/verify`, req)}"><input type="hidden" name="resend" value="1"><button type="submit">Resend Code</button></form>`, '', 1);
  if (!pending) return { redirect: back(req, s) };
  if (req.method !== 'POST') return form();
  if (req.form.resend) {
    await sendCode(s, pending.email, req);
    return form('A new code was sent.');
  }
  const latest = [...s.codes].reverse().find((c) => c.email === pending.email);
  if ((req.form.code ?? '').trim() !== latest?.code) return form('That code is not correct.');
  pending.verified = true;
  s.session = pending.email;
  s.signIns.push({ at: nowIso(req), email: pending.email, ok: true, why: 'verified' });
  return { redirect: back(req, s) };
}

async function forgot(s: WorkdayState, req: SiteRequest): Promise<SiteAnswer> {
  const done = page(s, `Forgot Password - ${s.company}`, '<h1>Check Your Email</h1><p>If an account exists for that address, we sent a link to reset its password.</p>', '', 1);
  if (req.method !== 'POST') {
    const skin = skinned() && accountPage(s, 'Forgot Password', forgotView({ action: `${BASE}/forgotPassword`, email: '', error: '', captcha: '', ...accountUrls(req) }));
    if (skin) return skin;
    return page(s, 'Forgot Password', `<h3>Forgot Password</h3><form method="post" action="${BASE}/forgotPassword">${field('email', 'Email Address', '', { type: 'email', required: true })}<p><button type="submit">Reset Password</button></p>${robotField}</form>
<p>Already have an account? <a href="${BASE}/login" role="button">Sign In</a></p><p>Don't have an account yet? <a href="${BASE}/createAccount" role="button">Create Account</a></p>`);
  }
  robot(s, req);
  const email = (req.form.email ?? '').trim();
  const account = s.accounts.find((a) => a.email.toLowerCase() === email.toLowerCase());
  if (!account) return done;
  const token = `rst${s.resets.length + 1}x${req.now.getTime().toString(36)}`;
  s.resets.push({ token, at: nowIso(req), email: account.email });
  await sendMail({
    id: `wd-reset-${s.resets.length}`, from: MAIL_FROM, to: account.email, subject: `Reset your ${s.company} candidate account password`,
    body: `Hello,\n\nWe received a request to reset the password of your ${s.company} candidate account. Choose a new password here:\n\n${ORIGIN}${BASE}/passwordReset?token=${token}\n\nIf you did not ask for this, ignore this email.`,
  }, req.now);
  return done;
}

function reset(s: WorkdayState, req: SiteRequest): SiteAnswer {
  const entry = s.resets.find((r) => r.token === req.query.get('token') && !r.used);
  if (!entry) return page(s, `Reset Password - ${s.company}`, '<h1>This link has expired</h1>');
  if (req.method !== 'POST') {
    return page(s, `Reset Password - ${s.company}`, `<h1>Reset Password</h1><form method="post" action="${BASE}/passwordReset?token=${entry.token}">` +
      `${field('newPassword', 'New Password', '', { type: 'password', required: true })}${field('verifyNewPassword', 'Verify New Password', '', { type: 'password', required: true })}<p><button type="submit">Reset Password</button></p></form>`);
  }
  const account = s.accounts.find((a) => a.email === entry.email)!;
  entry.used = nowIso(req);
  account.password = req.form.newPassword ?? '';
  account.passwordChanges.push({ at: nowIso(req), password: account.password });
  s.session = account.email;
  return page(s, `Reset Password - ${s.company}`, '<h1>Your password has been reset</h1><p>You are now signed in.</p>');
}

/** Apply's "Start Your Application": each way leads to the application (which asks him to sign in first). */
const chooserUrls = (s: WorkdayState) => ({ autofillUrl: applyPath(s), manualUrl: applyPath(s), lastUrl: applyPath(s), closeUrl: jobPath(s) });

function posting(s: WorkdayState, choosing = false): SiteAnswer {
  const skin = postingPage(chrome(s), {
    pageTitle: s.job.title, title: s.job.title, location: s.job.location, posted: s.job.posted, req: s.job.req, description: s.job.description, applyUrl: `${jobPath(s)}/apply`,
  }, choosing ? chooserUrls(s) : undefined, choosing ? simplifyPopup(s) : '');
  if (skin) return skin;
  return page(s, s.job.title, `<p role="alert">${esc(s.job.title)} page is loaded</p><h2>${esc(s.job.title)}</h2><p><a href="${jobPath(s)}/apply" role="button">Apply</a></p>
<dl><dt>locations</dt><dd>${esc(s.job.location)}</dd><dt>time type</dt><dd>Full time</dd><dt>posted on</dt><dd>${esc(s.job.posted)}</dd><dt>job requisition id</dt><dd>${esc(s.job.req)}</dd></dl>
<div class="description">${s.job.description}</div>`);
}

function signInChoices(s: WorkdayState): SiteAnswer {
  const urls = {
    googleUrl: `https://accounts.google.com/o/oauth2/v2/auth?client_id=workday&redirect_uri=${encodeURIComponent(ORIGIN + applyPath(s))}`,
    linkedinUrl: `https://www.linkedin.com/oauth/v2/authorization?client_id=workday&redirect_uri=${encodeURIComponent(ORIGIN + applyPath(s))}`,
    emailUrl: `${BASE}/login?redirect=${encodeURIComponent(applyPath(s))}`,
  };
  const skin = skinned() && framePage(chrome(s), { pageTitle: `Apply - ${s.job.title} - ${s.company}`, title: s.job.title, jobUrl: jobPath(s), step: 1, content: socialView(urls) ?? '' });
  if (skin) return skin;
  return page(s, `Apply - ${s.job.title} - ${s.company}`, `<h2>${esc(s.job.title)}</h2><p>Step 1 of 6: Create Account/Sign In</p><h3>Sign In</h3>
<p><a href="${urls.googleUrl}" role="button">Sign in with Google</a></p><p><a href="${urls.linkedinUrl}" role="button">Sign in with LinkedIn</a></p><p>OR</p><p><a href="${urls.emailUrl}" role="button">Sign in with email</a></p>`);
}

const site: Site<WorkdayState> = {
  hosts: [HOST, ...packHosts('workday')],
  empty: () => ({
    company: 'Halcyon Systems', job: { req: 'R-0000', title: 'Software Engineer', location: 'Austin, TX', posted: 'Today', description: '' },
    accounts: [], session: null, captcha: { where: 'none', loop: false }, captchaAnswers: [], codes: [], resets: [], signIns: [],
    form: {}, uploads: {}, ticked: [], step: 1,
    simplify: { profile: {}, resumeName: 'Resume', resumePdf: '%PDF-1.4\n%%EOF\n', score: 0, label: '', matched: 0, total: 0 },
  }),
  async answer(req, s) {
    if (req.host !== HOST) {
      const file = req.method === 'GET' || req.method === 'HEAD' ? pack('workday')?.asset(req.host, req.path) : null;
      return file ?? { status: 404, html: '' };
    }
    const p = req.path.replace(/\/+$/, '') || '/';
    if (p === '/' || p === BASE) {
      const skin = listPage(chrome(s), `${s.company} Careers`, [{ url: jobPath(s), title: s.job.title, location: s.job.location, posted: s.job.posted, req: s.job.req }]);
      if (skin) return skin;
      return page(s, `${s.company} Careers`, `<h1>Search for Jobs</h1><ul><li><a href="${jobPath(s)}">${esc(s.job.title)}</a> · ${esc(s.job.location)} · ${esc(s.job.req)}</li></ul>`);
    }
    if (p === '/favicon.ico') return { status: 204, html: '' };
    if (p === `${BASE}/login`) return signIn(s, req);
    if (p === `${BASE}/createAccount`) return createAccount(s, req);
    if (p === `${BASE}/verify`) return verify(s, req);
    if (p === `${BASE}/forgotPassword`) return forgot(s, req);
    if (p === `${BASE}/passwordReset`) return reset(s, req);
    if (p === `${BASE}/signOut`) {
      s.session = null;
      return { redirect: BASE };
    }
    if (p === jobPath(s)) return posting(s);
    if (p === `${jobPath(s)}/apply`) {
      // The real site opens "Start Your Application" over the posting at this address.
      if (skinned()) return posting(s, true);
      return page(s, s.job.title, `<h2>Start Your Application</h2><h3>${esc(s.job.title)}</h3>` +
        '<p>Choose an option to complete your application. On the next page, you will be required to create an account or log into your existing account.</p>' +
        `<p><a href="${applyPath(s)}" role="button">Autofill with Resume</a></p><p><a href="${applyPath(s)}" role="button">Apply Manually</a></p>` +
        `<p><a href="${applyPath(s)}" role="button">Use My Last Application</a></p>`, simplifyPopup(s));
    }
    if (p === `${BASE}/introduceYourself`) {
      if (req.method === 'POST') {
        robot(s, req);
        if (!s.ticked.includes('talentCommunity')) s.ticked.push('talentCommunity');
        return page(s, 'Join our Talent Community', '<h2>Thank you</h2><p>You have joined our Talent Community. We will email you about roles that match your interests.</p>');
      }
      return page(s, 'Join our Talent Community', `<h2>Join our Talent Community</h2><p>Get job alerts and news from ${esc(s.company)}.</p>
<form method="post" action="${BASE}/introduceYourself">${field('email', 'Email Address', '', { type: 'email', required: true })}${field('firstName', 'Given Name(s)', '', { required: true })}${field('lastName', 'Family Name', '', { required: true })}<p><button type="submit">Submit</button></p>${robotField}</form>`);
    }
    if (p === applyPath(s)) {
      // Signed out, the application opens on its account step: Sign in with Google, with LinkedIn, or with email.
      if (!s.session) return signInChoices(s);
      if (s.submittedAt && req.method !== 'POST') return confirmation(s);
      return applyStep(s, req);
    }
    return null;
  },
};

export default site;
