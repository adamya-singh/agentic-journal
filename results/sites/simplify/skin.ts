// The fake Simplify's pages in the real ones' clothes: what fills the templates of its site pack (results/sites/pack,
// cut by ./recipes.ts) and the small script (written here, not Simplify's) that makes Documents behave as the real
// page does where a resume needs it: Add opens its menu, the menu's Upload opens the "Upload resume" dialog (Choose
// resume, the "Parse this resume to update your profile information" box, Upload, Close), a resume's "Open resume
// actions" opens View, Rename, Download and Set as default (greyed on the default one), and pressing a resume opens
// its Resume Preview. Escape or a press outside closes what is open. The dialog's form posts itself (./index.ts).
// Without the pack every page is the plain one in ./index.ts.
import { pack, render } from '../pack/index';
import { esc } from '../site';

export const tpl = (kind: string) => pack('simplify')?.template(kind) ?? null;

export interface Frame { avatar: string; firstName: string; title: string }

/** The round initials the real top bar and profile show (drawn here, not fetched). */
export const avatar = (name: string) => {
  const initials = name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#3ec0de"/><text x="64" y="82" font-family="Arial,sans-serif" font-size="52" font-weight="700" fill="#fff" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

/** A resume's first page, as a grey sketch (the real tile shows a picture of the PDF). */
export const THUMB = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="388"><rect width="300" height="388" fill="#fff"/><rect x="90" y="28" width="120" height="12" rx="3" fill="#bbb"/><rect x="60" y="48" width="180" height="6" rx="3" fill="#ddd"/>' +
  Array.from({ length: 16 }, (_, i) => `<rect x="28" y="${80 + i * 18}" width="${i % 5 === 0 ? 90 : 244 - (i % 3) * 30}" height="${i % 5 === 0 ? 8 : 5}" rx="2" fill="${i % 5 === 0 ? '#aaa' : '#ddd'}"/>`).join('') + '</svg>')}`;

const CSS = `<style>
#results-upload{display:contents}
#results-banner{margin:0 0 16px;padding:12px 16px;border-radius:12px;background:#e6f7fb;color:#0b5f73;font:500 14px/1.4 CircularStd,Arial,sans-serif}
.results-values p{display:flex;justify-content:space-between;gap:12px;margin:6px 0;font:14px/1.4 CircularStd,Arial,sans-serif;color:#18181b}.results-values span{color:#71717a}
.results-form label{display:flex;gap:12px;align-items:center;justify-content:space-between;margin:8px 0;font:14px/1.4 CircularStd,Arial,sans-serif;color:#3f3f46}
.results-form input{flex:0 0 55%;box-sizing:border-box;padding:8px 10px;border:1px solid #e4e4e7;border-radius:8px;font:14px CircularStd,Arial,sans-serif}
.results-form button{margin-top:8px;padding:8px 16px;border:0;border-radius:999px;background:#0095b6;color:#fff;font:500 14px CircularStd,Arial,sans-serif;cursor:pointer}
.results-dialog{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35)}
.results-dialog form{background:#fff;border-radius:16px;padding:24px;min-width:360px;font:14px CircularStd,Arial,sans-serif}
.results-dialog h2{margin:0 0 12px;font:500 18px CircularStd,Arial,sans-serif}.results-dialog input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #e4e4e7;border-radius:8px;margin:8px 0 16px}
.results-dialog button{padding:8px 16px;border-radius:999px;border:1px solid #e4e4e7;background:#fff;margin-right:8px;cursor:pointer}.results-dialog button[type=submit]{background:#0095b6;border-color:#0095b6;color:#fff}
</style>`;

/** Every page: buttons that lead somewhere (a profile card, a resume's preview) and the Documents parts. */
const SCRIPT = `(function(){
var R=window.RESULTS_RESUMES||[];
function $(s,r){return (r||document).querySelector(s);}function $$(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}
var open=null;
function close(){if(open){open.remove();open=null;}if(owner){owner.removeAttribute('aria-owns');owner=null;}hidden.forEach(function(e){e.inert=false;e.removeAttribute('aria-hidden');});hidden=[];$$('[aria-expanded=true]').forEach(function(b){b.setAttribute('aria-expanded','false');});}
function part(id){var t=document.getElementById(id);if(!t)return null;var p=t.content.firstElementChild.cloneNode(true);document.body.appendChild(p);open=p;return p;}
var owner=null;function own(p,button){owner=button.closest('[role=listitem],[role=group]');if(owner&&p.id)owner.setAttribute('aria-owns',p.id);}
var hidden=[];function modal(p){$$('body > *').forEach(function(e){if(e!==p&&e.getAttribute('role')!=='alert'&&e.tagName!=='SCRIPT'&&e.tagName!=='TEMPLATE'&&!e.inert){e.inert=true;e.setAttribute('aria-hidden','true');hidden.push(e);}});}
function menu(id,button){close();var p=part(id);if(!p)return null;own(p,button);var shade=p.children[0],pos=p.children[1];
if(shade){shade.style.clipPath='none';shade.addEventListener('click',close);}
var r=button.getBoundingClientRect();pos.style.transform='translate('+Math.round(r.right+scrollX-pos.offsetWidth)+'px,'+Math.round(r.bottom+scrollY+6)+'px)';
button.setAttribute('aria-expanded','true');var first=$('[role=menuitem]:not([aria-disabled=true])',p);if(first)first.focus();return p;}
function dialog(id){close();var p=part(id);if(!p)return null;modal(p);$$('[aria-label=Close]',p).forEach(function(b){b.addEventListener('click',function(e){e.preventDefault();close();});});
var shade=$('[data-slot=dialog-overlay]',p);if(shade)shade.addEventListener('click',close);var d=$('[role=dialog]',p);if(d)d.focus();return p;}
function upload(){var p=dialog('results-t-upload');if(!p)return;var file=$('input[type=file]',p),label=$('#results-choose [data-slot=button-label]',p)||$('#results-choose',p);
var choose=$('#results-choose',p);if(choose)choose.addEventListener('click',function(e){e.preventDefault();file.click();});
file.addEventListener('change',function(){if(label&&file.files.length)label.textContent=file.files[0].name;});
var box=$('[role=checkbox]',p),input=$('input[type=checkbox]',p);
function sync(){box.setAttribute('aria-checked',input.checked?'true':'false');if(input.checked){box.setAttribute('data-checked','');box.removeAttribute('data-unchecked');}else{box.setAttribute('data-unchecked','');box.removeAttribute('data-checked');}}
if(box&&input){box.addEventListener('click',function(e){if(e.target===input)return;e.preventDefault();input.checked=!input.checked;sync();});
box.addEventListener('keydown',function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();input.checked=!input.checked;sync();}});input.addEventListener('change',sync);}}
function rename(id){close();var r=R.find(function(x){return x.id===id;});if(!r)return;var p=document.createElement('div');p.className='results-dialog';
p.innerHTML='<form method="post" action="/documents/resumes/rename" role="dialog" aria-label="Rename resume"><h2>Rename resume</h2><input type="hidden" name="id"><label>Name<input type="text" name="name" aria-label="Name"></label><button type="button">Cancel</button><button type="submit">Save</button></form>';
p.querySelector('[name=id]').value=id;p.querySelector('[name=name]').value=r.title;p.querySelector('button[type=button]').addEventListener('click',close);document.body.appendChild(p);open=p;modal(p);p.querySelector('[name=name]').focus();}
function setDefault(id){var f=document.createElement('form');f.method='post';f.action='/documents/resumes/default';var i=document.createElement('input');i.type='hidden';i.name='id';i.value=id;f.appendChild(i);document.body.appendChild(f);f.submit();}
function actions(id,button){var p=menu('results-t-actions',button);if(!p)return;var r=R.find(function(x){return x.id===id;})||{};
$$('[role=menuitem]',p).forEach(function(m){var what=m.getAttribute('data-results-item');
if(what==='Set as default'){if(r.isDefault){m.setAttribute('aria-disabled','true');m.setAttribute('data-disabled','');}else{m.removeAttribute('aria-disabled');m.removeAttribute('data-disabled');}}
m.addEventListener('click',function(){if(m.getAttribute('aria-disabled')==='true')return;
if(what==='View')preview(id);else if(what==='Rename')rename(id);else if(what==='Download'){close();location.href='/documents/'+id;}else if(what==='Set as default'){close();setDefault(id);}});});}
function add(button){var p=menu('results-t-add',button);if(!p)return;$$('[role=menuitem]',p).forEach(function(m){m.addEventListener('click',function(){var what=m.getAttribute('data-results-item');
if(what==='Upload')upload();else{close();location.href='/builder';}});});}
function preview(id){dialog('results-t-preview-'+id);}
function go(what){var m=/^(upload|add|actions|preview)(?::(.+))?$/.exec(what);if(!m)return;
if(m[1]==='upload')upload();else if(m[1]==='preview')preview(m[2]||(R[0]||{}).id);else{var b=m[1]==='add'?$('button[aria-label=Add]'):$('[data-results-menu="'+(m[2]||(R[0]||{}).id)+'"]');if(b){if(m[1]==='add')add(b);else actions(b.getAttribute('data-results-menu'),b);}}}
document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('button,[role=menuitem],[role=checkbox]');if(!t||(open&&open.contains(t)))return;
if(t.matches('button[aria-label=Add]')){e.preventDefault();if(open)close();else add(t);return;}
var menuOf=t.getAttribute('data-results-menu');if(menuOf){e.preventDefault();if(open)close();else actions(menuOf,t);return;}
var href=t.getAttribute('data-results-href');if(href){e.preventDefault();var o=/^#results-open=(.+)$/.exec(href),ed=/^#results-edit=(.+)$/.exec(href);if(o)go(o[1]);
else if(ed){var card=document.getElementById(ed[1]);if(card){var f=$('form',card),v=$('.results-values',card);if(f){f.hidden=!f.hidden;if(v)v.hidden=!f.hidden;if(!f.hidden){var i=$('input',f);if(i)i.focus();}}}}else if(href[0]==='#'){var el=document.getElementById(href.slice(1));if(el)el.scrollIntoView({block:'start'});}else location.href=href;return;}
if(t.getAttribute('role')==='checkbox'&&!t.closest('form')){var on=t.getAttribute('aria-checked')!=='true';t.setAttribute('aria-checked',on?'true':'false');}});
document.addEventListener('keydown',function(e){if(e.key==='Escape')close();
if(open&&(e.key==='ArrowDown'||e.key==='ArrowUp')){var items=$$('[role=menuitem]:not([aria-disabled=true])',open);if(!items.length)return;e.preventDefault();var i=items.indexOf(document.activeElement);items[(i+(e.key==='ArrowDown'?1:items.length-1))%items.length].focus();}
if(open&&e.key==='Enter'&&document.activeElement&&document.activeElement.getAttribute('role')==='menuitem'){e.preventDefault();document.activeElement.click();}});
var h=/^#results-open=(.+)$/.exec(location.hash);if(h)go(h[1]);
})();`;

/** Next's route announcer (an empty live region on every real page). */
const ANNOUNCER = '<div role="alert" aria-live="assertive" style="position:fixed;top:0;left:0;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)"></div>';
const finish = (html: string, extra = '') => html.replace(/<\/body>/i, () => `${CSS}${ANNOUNCER}${extra}<script>${SCRIPT}</script></body>`);

export interface ProfileData extends Frame {
  name: string; headline: string; status: string;
  resume: { title: string; uploaded: string; isDefault: boolean; preview: string };
  sections: { id: string; title: string; button: string; body: string }[];
}

export function profilePage(data: ProfileData): string | null {
  const t = tpl('profile');
  const card = tpl('profile-card');
  if (!t || !card) return null;
  const sections = data.sections.map((s) => render(card, s)).join('');
  return finish(render(t, { ...data, sections }));
}

export interface ResumeTile { id: string; title: string; ago: string; uploadedAt: string; isDefault: boolean; thumb: string; src: string }

export function documentsPage(frame: Frame, resumes: ResumeTile[], banner = ''): string | null {
  const t = tpl('documents');
  const parts = { add: tpl('documents-add'), upload: tpl('documents-upload'), actions: tpl('documents-actions'), preview: tpl('documents-preview') };
  if (!t || !parts.add || !parts.upload || !parts.actions || !parts.preview) return null;
  const templates = `<template id="results-t-add">${parts.add}</template><template id="results-t-upload">${parts.upload}</template><template id="results-t-actions">${parts.actions}</template>` +
    resumes.map((r) => `<template id="results-t-preview-${esc(r.id)}">${render(parts.preview!, r)}</template>`).join('') +
    `<script>window.RESULTS_RESUMES=${JSON.stringify(resumes.map((r) => ({ id: r.id, title: r.title, isDefault: r.isDefault }))).replace(/</g, '\\u003c')};</script>`;
  return finish(render(t, { ...frame, resumes, banner }), templates);
}

export function trackerPage(frame: Frame): string | null {
  const t = tpl('tracker');
  return t ? finish(render(t, frame)) : null;
}
