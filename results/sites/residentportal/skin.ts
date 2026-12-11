// The fake ResidentPortal's signed-in pages in the real ones' clothes: what fills the templates of its site pack
// (results/sites/pack, cut by ./recipes.ts) and the small scripts (written here, not ResidentPortal's) that make them
// behave as the real ones do where a maintenance request needs it: the form's listboxes (a button that opens a list of
// options; choosing the issue's place fills the categories, choosing a category fills the problems), the "Do you have
// an animal?" switch (Yes makes the entry note required), the "Required fields:" box that names what is still empty,
// "Choose File" for photos, the request cards' eye button (the request's details), and the cookie bar. The form posts
// itself, field names as the real one's. Without the pack every page is the plain one in ./index.ts.
import { pack, render } from '../pack/index';
import { esc } from '../site';

export const tpl = (kind: string) => pack('residentportal')?.template(kind) ?? null;

/** The classes an open listbox's button and list wear (the real page swaps them when one opens). */
function openClasses(): { button: string; list: string } {
  const t = tpl('listbox-open') ?? '';
  return { button: /button="([^"]*)"/.exec(t)?.[1] ?? '', list: /list="([^"]*)"/.exec(t)?.[1] ?? '' };
}

/** Every signed-in page: the cookie bar goes once accepted or closed, the cards' eye opens the request. */
const COMMON = `(function(){
function hideBar(){var b=Array.prototype.find.call(document.querySelectorAll('button'),function(x){return /Accept all Cookies/.test(x.textContent);});
var bar=b&&b.closest('main > div');if(bar)bar.style.display='none';}
try{if(localStorage.getItem('results-cookies'))hideBar();}catch(e){}
document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('button');if(!t)return;
var bar=t.closest('main > div');if(bar&&bar.contains(t)&&(/Accept all Cookies/.test(t.textContent)||!t.textContent.trim())&&bar.querySelector('p')&&/cookies/i.test(bar.querySelector('p').textContent)){try{localStorage.setItem('results-cookies','1');}catch(x){}hideBar();return;}
var go=t.getAttribute('data-results-href');if(go){location.href=go;}});
})();`;

const script = (code: string) => `<script>${COMMON}${code}</script>`;
const finish = (html: string, code = '') => html.replace(/<\/body>/i, () => `<style>.results-banner{flex:none;aspect-ratio:900/88;height:auto!important;box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:center;border-radius:12px;background:linear-gradient(90deg,#3d6b62,#6aa391);color:#fff;font:700 26px/1.2 Inter,sans-serif;letter-spacing:.03em;text-transform:uppercase}.results-property-logo{display:flex;align-items:center;justify-content:center;height:100%;min-height:48px;font:700 20px/1.2 Inter,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#2a2a2a;text-align:center}</style>${script(code)}</body>`);

export interface Frame { property: string; unit: string; lease: string; host: string }

export function page(kind: string, data: object): string | null {
  const t = tpl(kind);
  return t ? finish(render(t, data)) : null;
}

export interface Card { location: string; href: string; number: string; images: string; issue: string; submitted: string; technician: string }

/** Open Requests or Past Requests: the cards, or the empty line. */
export function listPage(kind: 'maintenance' | 'past-requests', frame: Frame, cards: Card[], empty: string, toast = ''): string | null {
  const t = tpl(kind);
  const cardsT = tpl('request-cards');
  const emptyT = tpl('list-empty');
  if (!t || !cardsT || !emptyT) return null;
  const list = cards.length ? render(cardsT, { requests: cards }) : render(emptyT, { empty });
  const banner = toast ? `<div id="results-toast" role="status" style="margin:0 0 16px;padding:12px 16px;border-radius:8px;background:#e6f4ea;color:#1e4620;font:14px Inter,sans-serif">${esc(toast)}</div>` : '';
  return finish(render(t, { ...frame, list: banner + list }));
}

/** The phone numbers tab, drawn in the Open Requests page. */
export function phonesPage(frame: Frame, phones: [string, string][]): string | null {
  const t = tpl('maintenance');
  if (!t) return null;
  const list = `<h4 style="font:600 16px Inter,sans-serif;margin:8px 0 12px">Property Phone Numbers</h4><ul style="list-style:none;padding:0;font:14px Inter,sans-serif">${phones.map(([k, v]) => `<li style="margin:6px 0">${esc(k)} <a href="tel:${esc(v.replace(/\D/g, ''))}">${esc(v)}</a></li>`).join('')}</ul>`;
  return finish(render(t, { ...frame, list }))
    .replace(/(<a [^>]*)aria-current="page"([^>]*href="\/app\/apartment\/maintenance")/, '$1$2');
}

export interface Fact { label: string; value: string; half?: boolean; full?: boolean; desc?: boolean }

export function detailPage(frame: Frame, facts: Fact[], back: string): string | null {
  return page('request', { ...frame, back, facts });
}

export interface Box { shown: string; value: string; blank?: boolean; blankSelected?: string; options: Array<{ label: string; selected: string; n: number }> }

export interface FormData {
  action: string; banner: string;
  contact: Box; location: Box; category: Box; problem: Box; priority: Box;
  pets: { checked: string; value: string; text: string };
  entryNote: string; description: string;
}

/** The new-request form: filled from `data`, with its behaviour (see the head of this file). */
export function addPage(frame: Frame, data: FormData, taxonomy: Record<string, Record<string, string[]>>): string | null {
  const t = tpl('add');
  if (!t) return null;
  const open = openClasses();
  const code = `(function(){
var T=${JSON.stringify(taxonomy).replace(/</g, '\\u003c')},O=${JSON.stringify(open)};
var form=document.getElementById('results-add');if(!form)return;
var boxes={};
Array.prototype.forEach.call(form.querySelectorAll('button[data-results-box]'),function(b){
  var ul=b.parentElement.querySelector('ul[role=listbox]'),hidden=b.parentElement.querySelector('input[type=hidden]');
  var box={key:b.getAttribute('data-results-box'),b:b,ul:ul,hidden:hidden,closedB:b.className,closedL:ul.className,model:ul.querySelector('li[role=option]')};
  boxes[box.key]=box;
  b.addEventListener('click',function(e){e.preventDefault();var open=b.getAttribute('aria-expanded')==='true';closeAll();if(!open)openBox(box);});
  b.addEventListener('keydown',function(e){if(e.key==='Escape'){closeAll();}if((e.key==='ArrowDown'||e.key==='Enter'||e.key===' ')&&b.getAttribute('aria-expanded')!=='true'){e.preventDefault();openBox(box);var f=ul.querySelector('li[role=option]');if(f)f.focus();}});
  ul.addEventListener('click',function(e){var li=e.target.closest('li[role=option]');if(li)choose(box,li);});
  ul.addEventListener('keydown',function(e){var li=document.activeElement;if(!li||li.getAttribute('role')!=='option')return;
    if(e.key==='ArrowDown'&&li.nextElementSibling){e.preventDefault();li.nextElementSibling.focus();}
    if(e.key==='ArrowUp'&&li.previousElementSibling){e.preventDefault();li.previousElementSibling.focus();}
    if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(box,li);}if(e.key==='Escape'){closeAll();b.focus();}});
});
function openBox(box){box.b.setAttribute('aria-expanded','true');if(O.button)box.b.className=O.button;if(O.list)box.ul.className=O.list;}
function closeAll(){for(var k in boxes){var x=boxes[k];x.b.setAttribute('aria-expanded','false');x.b.className=x.closedB;x.ul.className=x.closedL;}}
document.addEventListener('click',function(e){if(!e.target.closest||!e.target.closest('button[data-results-box], ul[role=listbox]'))closeAll();});
function setOptions(box,list){var model=box.model;box.ul.innerHTML='';
  var blank=model.cloneNode(true);blank.textContent='Select one';blank.setAttribute('value','');blank.setAttribute('aria-selected','true');blank.id='list-option-0';blank.tabIndex=-1;box.ul.appendChild(blank);
  list.forEach(function(o,i){var li=model.cloneNode(true);li.textContent=o;li.setAttribute('value',o);li.setAttribute('aria-selected','false');li.id='list-option-'+(i+1);li.tabIndex=-1;box.ul.appendChild(li);});
  box.b.textContent='Select one';box.hidden.value='';}
function choose(box,li){Array.prototype.forEach.call(box.ul.querySelectorAll('li'),function(x){x.setAttribute('aria-selected',x===li?'true':'false');});
  var v=li.getAttribute('value')||'';box.hidden.value=v;box.b.textContent=v?li.textContent:'Select one';closeAll();box.b.focus();
  if(box.key==='location'){setOptions(boxes.category,v&&T[v]?Object.keys(T[v]):[]);setOptions(boxes.problem,[]);}
  if(box.key==='category'){var l=boxes.location.hidden.value;setOptions(boxes.problem,l&&v&&T[l]&&T[l][v]?T[l][v]:[]);}
  required();}
var sw=document.getElementById('results-pets'),petsIn=document.getElementById('results-pets-value');
function toggle(){var on=sw.getAttribute('aria-checked')!=='true';sw.setAttribute('aria-checked',on?'true':'false');sw.setAttribute('value',on?'true':'false');petsIn.value=on?'true':'false';
  var s=sw.querySelector('span');if(s)s.textContent=on?'Yes':'No';sw.classList.toggle('results-on',on);required();}
if(sw){sw.addEventListener('click',toggle);sw.addEventListener('keydown',function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();toggle();}});sw.classList.toggle('results-on',sw.getAttribute('aria-checked')==='true');}
var note=document.getElementById('results-entry-note'),desc=document.getElementById('results-description');
var alertBox=document.getElementById('results-required'),items={},order=[],list=null;
var NAMES={respond_request_type_id:'contact',location_id:'location',category_id:'category',problem_id:'problem',priority_id:'priority'};
if(alertBox){list=alertBox.querySelector('ul');Array.prototype.forEach.call(list.querySelectorAll('li'),function(li){var a=li.querySelector('a');if(a){var id=a.getAttribute('href').slice(1);items[id]=li;order.push(id);}});
  if(!items.entry_notes&&items.problem_description){var li=items.problem_description.cloneNode(true);var a=li.querySelector('a');a.setAttribute('href','#entry_notes');a.textContent='Entry Notes';items.entry_notes=li;order.push('entry_notes');}}
function missing(){var m=[];for(var id in NAMES){if(!boxes[NAMES[id]].hidden.value)m.push(id);}
  if(!desc.value.trim())m.push('problem_description');if(petsIn.value==='true'&&!note.value.trim())m.push('entry_notes');return m;}
function required(){if(!alertBox)return;var m=missing();order.forEach(function(id){var li=items[id];if(m.indexOf(id)>=0)list.appendChild(li);else if(li.parentNode)li.parentNode.removeChild(li);});alertBox.style.display=m.length?'':'none';}
desc.addEventListener('input',required);note.addEventListener('input',required);required();
Array.prototype.forEach.call(alertBox?alertBox.querySelectorAll('a[href^="#"]'):[],function(a){a.addEventListener('click',function(e){e.preventDefault();var id=a.getAttribute('href').slice(1);
  var el=id==='problem_description'?desc:id==='entry_notes'?note:boxes[NAMES[id]]&&boxes[NAMES[id]].b;if(el){el.focus();el.scrollIntoView({block:'center'});}});});
var file=document.getElementById('results-photos'),choose2=file&&file.parentElement.querySelector('button[type=button]');
if(choose2){choose2.addEventListener('click',function(e){e.preventDefault();file.click();});
  file.addEventListener('change',function(){var s=file.parentElement.querySelector('.results-files');if(!s){s=document.createElement('span');s.className='results-files';s.style.cssText='margin-left:8px;font:13px Inter,sans-serif';choose2.after(s);}
  s.textContent=Array.prototype.map.call(file.files,function(f){return f.name;}).join(', ');});}
// The parity check opens a listbox through the address (#results-open=<box>), as a press would.
var h=/results-open=(\\w+)/.exec(location.hash);if(h&&boxes[h[1]])openBox(boxes[h[1]]);
form.addEventListener('submit',function(e){var m=missing();if(m.length){e.preventDefault();required();alertBox&&alertBox.scrollIntoView({block:'start'});alertBox&&alertBox.focus&&alertBox.focus();}});
})();`;
  return finish(render(t, { ...frame, ...data }), code)
    .replace('</head>', () => '<style>[role=switch].results-on{background:#0f7c8a!important;border-color:#0f7c8a!important;color:#fff!important}[role=switch].results-on h6{transform:translateX(26px)}</style></head>');
}
