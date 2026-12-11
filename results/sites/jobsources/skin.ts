// The job sources in the real ones' clothes: what fills the templates of their site pack (results/sites/pack, cut by
// ./recipes.ts) from the fake's made-up roles, and the small scripts (written here, not the sites') that give the pages
// the behaviour a sweep meets: Work at a Startup's "Save job" (a request the page sends, kept in the state) and
// Jobright's SIGN IN, which opens its sign-in dialog. Without the pack every page is the plain one in ./index.ts.
import { pack, render } from '../pack/index';
import { esc } from '../site';

export const tpl = (kind: string) => pack('jobsources')?.template(kind) ?? null;
export const part = (kind: string, data: object) => {
  const t = tpl(kind);
  return t ? render(t, data) : null;
};

/** A company's picture where its logo was: its initial on a grey square (an SVG, made here). */
export function logo(name: string): string {
  const letter = esc((name.trim()[0] ?? '?').toUpperCase());
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="12" fill="#e7e7e3"/><text x="32" y="42" font-family="Arial" font-size="30" font-weight="700" fill="#555" text-anchor="middle">${letter}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

/** "a · b · c" as the templates write a run of terms: the first, then the rest. */
export const terms = (list: string[]) => ({ first: list[0] ?? '', rest: list.slice(1).map((term) => ({ term })) });

/** Puts a script of ours before </body>. */
export const withScript = (html: string, script: string) => html.replace(/<\/body>/i, () => `<script>${script}</script></body>`);

/** Work at a Startup's "Save job": the star sends the save and shows it pressed, as the real page does (a request, no reload). */
export const WAAS_SAVE = `(function(){document.querySelectorAll('button[aria-label="Save job"][data-job]').forEach(function(b){b.addEventListener('click',function(e){e.preventDefault();
var on=b.getAttribute('aria-pressed')!=='true';fetch('/jobs/'+b.getAttribute('data-job')+'/save',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'saved='+(on?'1':'0')}).then(function(){b.setAttribute('aria-pressed',String(on));b.style.color=on?'#F0AD4E':'';});});});
var s=document.getElementById('results-save');if(s){s.addEventListener('click',function(e){e.preventDefault();fetch(location.pathname+'/save',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'saved=1'}).then(function(){s.lastChild.textContent='Saved';});});}})();`;

/** Jobright's SIGN IN (and JOIN NOW, Try For Free): its sign-in dialog, put in the page; Close and Escape take it away. */
export function jobrightScript(dialog: string): string {
  return `(function(){var D=${JSON.stringify(dialog)};function open(e){if(e)e.preventDefault();if(document.getElementById('results-dialog'))return;var w=document.createElement('div');w.id='results-dialog';w.innerHTML=D;document.body.appendChild(w);
var c=w.querySelector('button[aria-label=Close], .ant-modal-close');if(c)c.addEventListener('click',close);var f=w.querySelectorAll('input[name]');
var go=Array.prototype.find.call(w.querySelectorAll('button'),function(b){return /^SIGN IN$/i.test(b.textContent.trim());});if(go)go.addEventListener('click',function(ev){ev.preventDefault();var form=document.createElement('form');form.method='post';form.action='/login';form.hidden=true;
Array.prototype.forEach.call(f,function(i){var x=document.createElement('input');x.name=i.name;x.value=i.value;form.appendChild(x);});document.body.appendChild(form);form.submit();});}
function close(){var w=document.getElementById('results-dialog');if(w)w.remove();}
document.addEventListener('keydown',function(e){if(e.key==='Escape')close();});
Array.prototype.forEach.call(document.querySelectorAll('button'),function(b){if(/^(SIGN IN|JOIN NOW|Try For Free)$/i.test(b.textContent.trim()))b.addEventListener('click',open);});})();`;
}
