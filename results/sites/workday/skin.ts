// The fake Workday in a real Workday site's clothes: what fills the templates of its site pack (results/sites/pack,
// cut by ./recipes.ts) from the fake's made-up company and job, and the small script (written here, not Workday's)
// that gives the account forms the behaviour of the real ones: their submit is a "click filter" laid over a hidden
// button, and Create Account's notice opens with Read More. Without the pack every page is the plain one in ./index.ts.
import { pack, render } from '../pack/index';
import { esc } from '../site';

const tpl = (kind: string) => pack('workday')?.template(kind) ?? null;
const part = (kind: string, data: object) => {
  const t = tpl(kind);
  return t ? render(t, data) : null;
};

/** Whether the pages wear the real site's clothes (the pack is there and the plain sites were not asked for). */
export const skinned = () => !!tpl('frame');

/** The application's steps as the progress bar names them: the account step, then the fake's five. */
export const PROGRESS = ['Create Account/Sign In', 'My Information', 'My Experience', 'Application Questions', 'Voluntary Disclosures', 'Review'];

/** What every page's frame shows of the company and of who is signed in. */
export interface Chrome { company: string; home: string; session: string | null; signIn: string; signOut: string }

const svg = (w: number, h: number, body: string) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`).toString('base64')}`;
/** The fake company's logo (a ring and its name) and its banner, drawn here. */
const logoOf = (company: string) => svg(240, 60, `<circle cx="30" cy="30" r="20" fill="none" stroke="#4a8f29" stroke-width="8"/><text x="62" y="42" font-family="Arial" font-size="32" font-weight="700" fill="#1f2a33">${esc(company.split(' ')[0].toUpperCase())}</text>`);
const bannerOf = (company: string) => svg(1216, 133, `<rect width="1216" height="133" fill="#fff"/><rect width="16" height="93" fill="#4a8f29"/><text x="40" y="62" font-family="Arial" font-size="34" font-weight="700" fill="#1f2a33">Build what keeps</text><text x="40" y="100" font-family="Arial" font-size="34" font-weight="700" fill="#1f2a33">cities running.</text><rect x="430" width="786" height="133" fill="#dfe6e9"/><text x="823" y="76" font-family="Arial" font-size="20" fill="#5e6a75" text-anchor="middle">${esc(company)}</text>`);

const chromeData = (c: Chrome) => ({
  company: c.company, headerTitle: `CAREERS AT ${c.company.toUpperCase()}`, homeUrl: c.home, searchUrl: c.home,
  userUrl: c.session ? c.signOut : c.signIn, userLabel: c.session ? `${c.session} · Sign Out` : 'Sign In',
  logoUrl: logoOf(c.company), bannerUrl: bannerOf(c.company),
  about: `<p>${esc(c.company)} builds the software that keeps power grids, water networks and freight yards running.</p><p>&nbsp;</p><p>Learn more about <a href="${esc(c.home)}">${esc(c.company)}</a>.</p>`,
});

/** Our own styles: the fake's company name where the logo was, error banners, and the fake's own forms inside the frame. */
const STYLE = `<style data-results="workday">
a[data-automation-id=utilityButtonSignIn],a[data-automation-id^=navigationItem],a[data-automation-id=logoLink]{text-decoration:none}
a[data-automation-id=createAccountLink],a[data-automation-id=forgotPasswordLink],a[data-automation-id=signInLink]{text-decoration:none}
[data-automation-id=progressBar]>li:first-child>div>div:first-child,[data-automation-id=progressBar]>li:last-child>div>div:last-child{visibility:hidden}
.results-error{background:#ffeff0;border-left:4px solid #de2e21;color:#333d47;padding:12px 16px;margin:0 0 16px;font:14px Roboto,Arial,sans-serif;border-radius:4px}
.results-step{max-width:780px;margin:0 auto;padding:0 24px 40px;font:14px Roboto,Arial,sans-serif;color:#333d47}
.results-step h1,.results-step h2{font-weight:500;margin:24px 0 12px}.results-step h1{font-size:24px}.results-step h2{font-size:20px}
.results-step label{display:block;margin:16px 0 6px;font-weight:500}.results-step .req{color:#de2e21}
.results-step input[type=text],.results-step input[type=email],.results-step input[type=password],.results-step select,.results-step textarea{box-sizing:border-box;width:100%;max-width:376px;height:40px;padding:8px;border:1px solid #7b858f;border-radius:4px;font:14px Roboto,Arial,sans-serif;background:#fff}
.results-step button{height:40px;padding:0 24px;border-radius:4px;border:1px solid #0875e1;background:#0875e1;color:#fff;font:500 14px Roboto,Arial,sans-serif;cursor:pointer;margin:16px 8px 0 0}
.results-step button[value=back]{background:#fff;color:#333d47;border-color:#7b858f}
.results-step .err{color:#de2e21}.results-step table{border-collapse:collapse}.results-step th,.results-step td{text-align:left;padding:4px 12px 4px 0;border-bottom:1px solid #e8ebed}
.captcha{font:28px monospace;letter-spacing:10px;background:repeating-linear-gradient(45deg,#ddd,#ddd 4px,#f6f6f6 4px,#f6f6f6 8px);display:inline-block;padding:8px 16px;transform:skewX(-12deg)}
fieldset.results-captcha{border:1px solid #ced3d9;border-radius:4px;padding:12px 16px;margin:0 0 16px;font:14px Roboto,Arial,sans-serif;color:#333d47}
fieldset.results-captcha label{display:block;margin:12px 0 6px;font-weight:500}fieldset.results-captcha input{box-sizing:border-box;width:100%;height:40px;padding:8px;border:1px solid #7b858f;border-radius:4px}
#simplify-copilot{position:fixed;right:16px;top:80px;width:280px;border:2px solid #2d6cdf;border-radius:10px;background:#fff;padding:12px;font:14px Arial,sans-serif;z-index:60}
</style>`;

/** The account forms' submit (a click filter over a hidden button) and Create Account's Read More. */
const SCRIPT = `<script>(function(){
document.querySelectorAll('[data-automation-id=click_filter]').forEach(function(d){var f=d.closest('form');function go(e){e.preventDefault();if(!f)return;var b=f.querySelector('button[type=submit]');if(f.requestSubmit)f.requestSubmit(b||undefined);else f.submit();}
d.addEventListener('click',go);d.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' ')go(e);});});
document.querySelectorAll('[data-automation-id=createAccountExpandButton]').forEach(function(b){b.addEventListener('click',function(){var t=document.getElementById(b.getAttribute('aria-controls'));var open=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',String(open));
if(t){t.style.maxHeight=open?'none':'';t.style.overflow=open?'visible':'';t.querySelectorAll('[aria-hidden]').forEach(function(x){if(open)x.removeAttribute('aria-hidden');});}var l=b.querySelector('span');if(l)l.textContent=open?'Read Less':'Read More';});});
})();</script>`;

const dress = (html: string, extra = '') => html.replace(/<\/head>/i, () => `${STYLE}</head>`).replace(/<\/body>/i, () => `${extra}${SCRIPT}</body>`);

/** The progress bar with step n (1-6) current; 0 for none. */
function progress(n: number): string {
  return PROGRESS.map((name, i) => part(i + 1 === n ? 'step-active' : 'step-inactive', {
    name, position: i + 1 === n ? `current step ${i + 1} of ${PROGRESS.length}` : `step ${i + 1} of ${PROGRESS.length}`,
  }) ?? '').join('');
}

/** The job list: one row per job. */
export function listPage(c: Chrome, pageTitle: string, jobs: { url: string; title: string; location: string; posted: string; req: string }[]): string | null {
  const t = tpl('list');
  if (!t) return null;
  return dress(render(t, { ...chromeData(c), pageTitle, found: `${jobs.length} JOB${jobs.length === 1 ? '' : 'S'} FOUND`, outOf: `1 - ${jobs.length} of ${jobs.length} jobs`, pageLabel: 'Page 1 of 1', jobs }));
}

/** A posting; with Apply's chooser open over it when `chooser` is given. */
export function postingPage(c: Chrome, job: { pageTitle: string; title: string; location: string; posted: string; req: string; description: string; applyUrl: string },
  chooser?: { autofillUrl: string; manualUrl: string; lastUrl: string; closeUrl: string }, extra = ''): string | null {
  const t = tpl('posting');
  if (!t) return null;
  const dialog = chooser ? part('chooser', { title: job.title, ...chooser }) ?? '' : '';
  return dress(render(t, { ...chromeData(c), ...job, timeType: 'Full time', dialog, pageHidden: chooser ? 'true' : 'false' }), extra);
}

/** A page of the application: back to the posting, the job's title, the progress bar at step n, and the content. */
export function framePage(c: Chrome, page: { pageTitle: string; title: string; jobUrl: string; step: number; content: string }, extra = ''): string | null {
  const t = tpl('frame');
  if (!t) return null;
  return dress(render(t, { ...chromeData(c), pageTitle: page.pageTitle, title: page.title, jobUrl: page.jobUrl, progress: progress(page.step), content: page.content }), extra);
}

/** The fake's own form (a step never seen on the real site) set in the frame's content. */
export const ownContent = (html: string) => `<div class="results-step">${html}</div>`;

/** The account step's views. */
export const socialView = (urls: { googleUrl: string; linkedinUrl: string; emailUrl: string }) => part('social', urls);
export interface AccountView { action: string; email: string; error: string; captcha: string; createUrl: string; forgotUrl: string; signInUrl: string }
export const signInView = (v: AccountView) => part('sign-in', v);
export const createView = (v: AccountView & { rules: string; notice: string }) => part('create', v);
export const forgotView = (v: AccountView) => part('forgot', v);
