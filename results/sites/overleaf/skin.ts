// The fake Overleaf in the real one's clothes: what fills the templates of its site pack (results/sites/pack) and the
// small scripts (written here, not Overleaf's) that make its pages behave as the real ones do where a resume flow needs
// it: the editor's source (a contenteditable `.cm-content` of `.cm-line`s, saved a moment after each edit), its line
// numbers, the Search panel (Ctrl+F or the toolbar's magnifier: Search for, Replace with, Replace, Replace All, next,
// previous, Match case, Regular expression, Whole word), Recompile without leaving the page, the logs, the File, Layout
// and compile menus, the file's action menu, the outline, and the project list's menus and row actions.
// Without the pack every page is the plain one in ./index.ts.
import { pack, render } from '../pack/index';
import { esc } from '../site';

export const tpl = (kind: string) => pack('overleaf')?.template(kind) ?? null;
export const part = (kind: string, data: object) => {
  const t = tpl(kind);
  return t ? render(t, data) : '';
};

/** "2 months ago", as Overleaf (moment's fromNow) writes a time. */
export function ago(iso: string, now: Date): string {
  const s = Math.max(0, (now.getTime() - Date.parse(iso)) / 1000);
  const m = s / 60, h = m / 60, d = h / 24, mo = d / 30.4, y = d / 365;
  if (s < 45) return 'a few seconds ago';
  if (m < 1.5) return 'a minute ago';
  if (m < 45) return `${Math.round(m)} minutes ago`;
  if (h < 1.5) return 'an hour ago';
  if (h < 22) return `${Math.round(h)} hours ago`;
  if (d < 1.5) return 'a day ago';
  if (d < 26) return `${Math.round(d)} days ago`;
  if (mo < 1.5) return 'a month ago';
  if (mo < 11) return `${Math.round(mo)} months ago`;
  if (y < 1.5) return 'a year ago';
  return `${Math.round(y)} years ago`;
}

/** One source line as CodeMirror's LaTeX mode draws it (its token classes), or its empty-line filler. */
function line(text: string): string {
  if (!text) return '<div class="cm-line"><img class="cm-widgetBuffer" aria-hidden="true"><span class="ol-cm-filler" contenteditable="false"></span><br></div>';
  const lead = /^ */.exec(text)![0].length;
  const out: string[] = [];
  const tok = (cls: string, t: string) => out.push(`<span class="${cls}">${esc(t)}</span>`);
  let i = 0;
  let plain = '';
  const flush = () => {
    if (plain) out.push(esc(plain));
    plain = '';
  };
  let envNext = false;
  while (i < text.length) {
    const c = text[i];
    if (c === '%' && text[i - 1] !== '\\') {
      flush();
      tok('tok-comment', text.slice(i));
      break;
    }
    if (c === '\\') {
      flush();
      if (text[i + 1] === '\\') {
        tok('tok-keyword', '\\\\');
        i += 2;
        continue;
      }
      const m = /^\\([A-Za-z]+\*?|.)/.exec(text.slice(i))!;
      tok(/^\\[A-Za-z]/.test(m[0]) ? 'tok-typeName' : 'tok-keyword', m[0]);
      envNext = /^\\(begin|end)$/.test(m[0]);
      i += m[0].length;
      continue;
    }
    if (c === '{' || c === '}' || c === '[' || c === ']') {
      flush();
      tok('tok-punctuation', c);
      i++;
      if (c === '{' && envNext) {
        const m = /^[^}]*/.exec(text.slice(i))![0];
        if (m) tok('tok-attributeValue', m);
        i += m.length;
        envNext = false;
      }
      continue;
    }
    plain += c;
    i++;
  }
  flush();
  const indent = lead ? ` style="text-indent: -${lead}ch; padding-left: calc(${lead}ch + 6px);"` : '';
  return `<div class="${lead ? 'cm-indent-markers ' : ''}cm-line"${indent}>${out.join('')}</div>`;
}

export const lines = (source: string) => source.split('\n').map(line).join('');
/** The line numbers (their heights are set to the lines' by the editor's script once drawn). */
export const gutter = (source: string) => '<div class="cm-gutterElement" style="height: 0px; visibility: hidden; pointer-events: none;">999</div>' +
  source.split('\n').map((_, n) => `<div class="cm-gutterElement" style="height: 19.1875px;">${n + 1}</div>`).join('');

/** The sections of the source, as the File outline lists them. */
export const outline = (source: string) => [...source.matchAll(/^\s*\\(?:sub)*section\*?\{([^}]*)\}/gm)].map((m) => ({ label: m[1] }));

/** The PDF's page as pdf.js sets it out (its canvas drawn here as text, the build's text). */
export function pdfPages(text: string): string {
  const [first, ...rest] = text.split('\n');
  const body = rest.map((l) => (l ? `<span role="presentation" dir="ltr">${esc(l)}</span>` : '')).join('<br role="presentation">');
  return '<div class="page" data-page-number="1" data-l10n-id="pdfjs-page-landmark" data-loaded="true" aria-label="Page 1" ' +
    'style="width: round(down, var(--total-scale-factor) * 612px, var(--scale-round-x)); height: round(down, var(--total-scale-factor) * 792px, var(--scale-round-y));">' +
    `<div class="canvasWrapper results-pdf-page"><div class="results-pdf-head">${esc(first ?? '')}</div><div class="results-pdf-body">${body}</div></div></div>`;
}

export interface LogEntry { level: 'error' | 'warning' | 'info'; message: string; location: string; detail: string }

/** The logs pane of a build: its entries, their counts by level, the raw log. */
export function logsPane(entries: LogEntry[], rawLog: string, open: boolean): string {
  const count = { all: entries.length, errors: entries.filter((e) => e.level === 'error').length, warnings: entries.filter((e) => e.level === 'warning').length, info: entries.filter((e) => e.level === 'info').length };
  const html = part('editor-logs', { entries: entries.map((e, i) => ({ ...e, n: i + 1 })), count, rawLog });
  return open ? html : html.replace('class="new-logs-pane', 'class="new-logs-pane hidden');
}

/** The editor's behaviour (see the head of this file). D: the project's addresses. */
export const editorScript = (d: { id: string; menus: Record<string, string>; search: string }) => `<style>
.results-pdf-page{position:absolute;inset:0;background:#fff;color:#000;padding:5.5% 6.5%;overflow:hidden;font-family:"Latin Modern Roman","Times New Roman",Times,serif;font-size:calc(var(--total-scale-factor, .76) * 9.6px);line-height:1.28;white-space:pre-wrap}
.results-pdf-head{text-align:center;font-size:2.3em;line-height:1.2;margin-bottom:.3em}
.ide-redesign-pdf-container .hidden,.new-logs-pane.hidden{display:none!important}
</style><script>
(function(){
  var D=${JSON.stringify(d).replace(/</g, '\\u003c')};
  var content=document.querySelector('.cm-content'),gut=document.querySelector('.cm-gutter.cm-lineNumbers'),status=document.getElementById('results-save-status');
  function q(s,r){return (r||document).querySelector(s);} function qa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}
  function frag(h){var t=document.createElement('template');t.innerHTML=h.trim();return t.content.firstElementChild;}
  // ---- the source and its line numbers
  function text(){return qa(':scope > div, :scope > p',content).map(function(n){return n.textContent;}).join('\\n');}
  function numbers(){if(!gut)return;var ls=qa(':scope > div',content),h='<div class="cm-gutterElement" style="height: 0px; visibility: hidden; pointer-events: none;">999</div>',top=gut.getBoundingClientRect().top;
    ls.forEach(function(l,i){var r=l.getBoundingClientRect();h+='<div class="cm-gutterElement" style="height: '+r.height+'px;'+(i?'':' margin-top: '+(r.top-top)+'px;')+'">'+(i+1)+'</div>';});gut.innerHTML=h;}
  var timer=null,busy=null;
  function save(){timer=null;if(status)status.textContent='Saving';busy=fetch('/project/'+D.id+'/doc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:text()})})
    .then(function(){busy=null;if(status)status.textContent='';});return busy;}
  function flush(){if(timer){clearTimeout(timer);return save();}return busy||Promise.resolve();}
  window.__olFlush=flush;
  content.addEventListener('input',function(){if(timer)clearTimeout(timer);timer=setTimeout(save,500);numbers();});
  function setSource(src){content.innerHTML=src.split('\\n').map(function(l){var d=document.createElement('div');d.className='cm-line';if(l)d.textContent=l;else d.innerHTML='<img class="cm-widgetBuffer" aria-hidden="true"><span class="ol-cm-filler" contenteditable="false"></span><br>';return d.outerHTML;}).join('');numbers();}
  window.addEventListener('resize',numbers);if(document.fonts)document.fonts.ready.then(numbers);numbers();
  // ---- menus: each toggle opens its part, put right after it in its dropdown
  var open=null;
  function close(){if(!open)return;open.menu.remove();open.box.classList.remove('show');open.btn.setAttribute('aria-expanded','false');open=null;}
  function toggle(btn,html){var was=open&&open.btn===btn;close();if(was||!html)return;var box=btn.closest('.dropdown, .dropend, .btn-group')||btn.parentElement;var menu=frag(html);
    btn.after(menu);box.classList.add('show');btn.setAttribute('aria-expanded','true');open={btn:btn,box:box,menu:menu};wire(menu);}
  function wire(menu){
    var dl=q('#toolbar-menu-bar-item-file-file-download-group',menu);
    if(dl){var sub=dl.nextElementSibling,wrap=dl.parentElement;function show(on){wrap.classList.toggle('show',on);if(sub){sub.classList.toggle('show',on);}dl.setAttribute('aria-expanded',String(on));}
      show(false);dl.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();show(true);});dl.addEventListener('mouseenter',function(){show(true);});}
    qa('.dropdown-item',menu).forEach(function(a){if(a===dl)return;a.addEventListener('click',function(e){var t=a.textContent.trim(),h=a.getAttribute('href');
      if(/Clear cache and recompile/.test(t)){e.preventDefault();close();compile();return;}
      if(/^(Split view|Editor only|PDF only)$/.test(t)){e.preventDefault();close();layout(t);return;}
      if(!h||h==='#'){e.preventDefault();close();}else setTimeout(close,0);});});
  }
  function bind(sel,key){var b=q(sel);if(b)b.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();toggle(b,D.menus[key]);});}
  bind('#toolbar-menu-bar-item-file','file');bind('#layout-dropdown-btn','layout');bind('#pdf-recompile-dropdown','compile');bind('button[aria-label="Open main.tex action menu"]','entity');['edit','insert','view','format','help'].forEach(function(m){bind('#toolbar-menu-bar-item-'+m,m);});
  var title=q('#project-title-options');if(title){var tm=title.nextElementSibling;title.addEventListener('click',function(e){e.stopPropagation();close();var on=!tm.classList.contains('show');tm.classList.toggle('show',on);title.parentElement.classList.toggle('show',on);title.setAttribute('aria-expanded',String(on));});
    document.addEventListener('click',function(e){if(!title.parentElement.contains(e.target)){tm.classList.remove('show');title.parentElement.classList.remove('show');title.setAttribute('aria-expanded','false');}});}
  document.addEventListener('click',function(e){if(open&&!open.menu.contains(e.target))close();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')close();});
  function layout(t){var ed=q('#ide-redesign-editor-panel'),pdf=q('#ide-redesign-pdf-panel');if(!ed||!pdf)return;ed.style.display=t==='PDF only'?'none':'';pdf.style.display=t==='Editor only'?'none':'';numbers();}
  // ---- the outline: a section's line brought into view
  qa('.outline-item-link').forEach(function(b){b.addEventListener('click',function(){var label=b.textContent.trim();
    qa('.outline-item-list-root > li').forEach(function(li){li.setAttribute('aria-current',String(li.contains(b)));li.querySelector('.outline-item-row').classList.toggle('outline-item-row-highlighted',li.contains(b));});
    var hit=qa(':scope > div',content).find(function(l){return /\\\\(sub)*section\\*?\\{/.test(l.textContent)&&l.textContent.indexOf('{'+label+'}')>=0;});if(hit)hit.scrollIntoView({block:'start'});});});
  // ---- search and replace
  var panel=null,found=[],at=-1;
  function opts(){return {cs:q('input[name=caseSensitive]',panel).checked,re:q('input[name=regexp]',panel).checked,ww:q('input[name=wholeWord]',panel).checked};}
  function pattern(){var s=q('input[name=search]',panel).value,o=opts();if(!s)return null;var src=o.re?s:s.replace(/[.*+?^\${}()|[\\]\\\\]/g,'\\\\$&');if(o.ww)src='\\\\b'+src+'\\\\b';try{return new RegExp(src,'g'+(o.cs?'':'i'));}catch(e){return null;}}
  function matches(){var re=pattern(),src=text(),out=[];if(!re)return out;var m;while((m=re.exec(src))){if(!m[0].length){re.lastIndex++;continue;}out.push({i:m.index,n:m[0].length});}return out;}
  function posOf(off){var ls=qa(':scope > div',content),left=off;for(var k=0;k<ls.length;k++){var len=ls[k].textContent.length;if(left<=len){var w=document.createTreeWalker(ls[k],NodeFilter.SHOW_TEXT),t;while((t=w.nextNode())){if(left<=t.data.length)return {node:t,off:left};left-=t.data.length;}return {node:ls[k],off:0};}left-=len+1;}return null;}
  function select(k){var f=found[k];if(!f)return;var a=posOf(f.i),b=posOf(f.i+f.n);if(!a||!b)return;var r=document.createRange();r.setStart(a.node,a.off);r.setEnd(b.node,b.off);var s=getSelection();s.removeAllRanges();s.addRange(r);
    var el=a.node.nodeType===3?a.node.parentElement:a.node;if(el&&el.scrollIntoView)el.scrollIntoView({block:'center'});}
  function refresh(){found=matches();if(at>=found.length)at=found.length-1;var p=q('.ol-cm-search-form-position',panel);if(p)p.textContent=found.length?((at<0?0:at)+1)+' of '+found.length:(q('input[name=search]',panel).value?'0 of 0':'');}
  function step(dir){refresh();if(!found.length)return;at=at<0?(dir>0?0:found.length-1):(at+dir+found.length)%found.length;refresh();select(at);}
  function replaceOne(){refresh();if(!found.length)return;if(at<0)at=0;var f=found[at],src=text(),rep=q('input[name=replace]',panel).value,re=pattern();
    var piece=src.substr(f.i,f.n);setSource(src.slice(0,f.i)+(opts().re?piece.replace(new RegExp(re.source,re.flags.replace('g','')),rep):rep)+src.slice(f.i+f.n));save();refresh();if(found.length)select(at%found.length);}
  function replaceAll(){var re=pattern();if(!re)return;var src=text(),rep=q('input[name=replace]',panel).value,next=src.replace(re,opts().re?rep:function(){return rep;});if(next!==src){setSource(next);save();}at=-1;refresh();}
  function openSearch(){if(panel){q('input[name=search]',panel).focus();return;}panel=frag(D.search);var ed=q('.cm-editor');ed.appendChild(panel);
    var form=q('form',panel);form.addEventListener('submit',function(e){e.preventDefault();});
    var sIn=q('input[name=search]',panel),rIn=q('input[name=replace]',panel);sel=getSelection();if(sel&&String(sel)&&String(sel).indexOf('\\n')<0)sIn.value=String(sel);
    sIn.addEventListener('input',function(){at=-1;refresh();});sIn.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1);}if(e.key==='Escape')closeSearch();});
    rIn.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();replaceOne();}if(e.key==='Escape')closeSearch();});
    qa('.ol-cm-search-hidden-inputs input',panel).forEach(function(c){c.addEventListener('change',function(){var l=q('label[for="'+c.id+'"]',panel);if(l)l.classList.toggle('checked',c.checked);at=-1;refresh();});});
    qa('button',panel).forEach(function(b){var t=b.textContent.trim(),l=b.getAttribute('aria-label')||'';b.addEventListener('click',function(e){e.preventDefault();
      if(t==='Replace All')replaceAll();else if(t==='Replace')replaceOne();else if(/previous/.test(t))step(-1);else if(/next/.test(t))step(1);else if(l==='Close')closeSearch();});});
    sIn.focus();refresh();}
  var sel;
  function closeSearch(){if(panel){panel.remove();panel=null;}}
  var sb=q('button[aria-label="Search file"]');if(sb)sb.addEventListener('click',function(e){e.preventDefault();openSearch();});
  document.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&(e.key==='f'||e.key==='F')){e.preventDefault();openSearch();}});
  // ---- compile, the PDF and the logs
  var pdfPanel=q('#ide-redesign-pdf-panel .pdf');
  function logs(on){var lp=q('.new-logs-pane'),v=q('.pdf-viewer'),lb=q('button[aria-label="View logs"]'),dlp=q('.toolbar-pdf-left a[aria-label="Download PDF"]'),back=q('#results-back-to-pdf');
    if(lp)lp.classList.toggle('hidden',!on);if(v)v.classList.toggle('hidden',on);if(lb)lb.classList.toggle('hidden',on);if(dlp)dlp.classList.toggle('hidden',on);
    if(on&&!back){back=frag('<button type="button" id="results-back-to-pdf" data-ol-loading="false" class="d-inline-grid btn btn-secondary btn-sm"><span class="button-content" aria-hidden="false">Back to PDF</span></button>');var g=q('.toolbar-pdf-left .compile-button-group');if(g)g.after(back);back.addEventListener('click',function(){logs(false);});}
    if(!on&&back)back.remove();}
  function wireLogs(){qa('.new-logs-pane .log-entry-header-button').forEach(function(h){h.addEventListener('click',function(){var e=h.closest('.log-entry'),c=q('.log-entry-content',e),dv=q('.horizontal-divider',e),on=h.getAttribute('data-collapsed')==='true';
      h.setAttribute('data-collapsed',String(!on));h.setAttribute('aria-label',on?'Collapse':'Expand');if(c)c.classList.toggle('hidden',!on);if(dv)dv.classList.toggle('hidden',!on);var ic=q('.log-entry-expand-icon',h);if(ic)ic.textContent=on?'expand_more':'chevron_right';});});
    qa('.new-logs-pane .error-logs-tab-header').forEach(function(t){t.addEventListener('click',function(){var k=t.id.replace('results-logs-tab-','');qa('.new-logs-pane .error-logs-tab-header').forEach(function(x){x.classList.toggle('active',x===t);x.setAttribute('aria-selected',String(x===t));});
      qa('.new-logs-pane .log-entry[data-log-entry-id]').forEach(function(e){var lvl=(/level: (\\w+)/.exec(e.getAttribute('aria-label'))||[])[1];e.style.display=k==='all'||k===lvl+'s'||(k==='info'&&lvl==='info')?'':'none';});});});}
  wireLogs();
  var lb=q('button[aria-label="View logs"]');if(lb)lb.addEventListener('click',function(){logs(true);});
  var compiling=false;
  function compile(){if(compiling)return;compiling=true;var b=q('.compile-button'),c=b&&q('.button-content',b);if(c)c.textContent='Compiling…';if(b)b.setAttribute('data-ol-loading','true');
    flush().then(function(){return fetch('/project/'+D.id+'/compile',{method:'POST',headers:{accept:'application/json','content-type':'application/json'},body:'{}'});}).then(function(r){return r.json();}).then(function(j){
      var v=q('.pdf-viewer'),pv=q('.pdfViewer');if(j.pdfUrl){if(!v){/* first build: the page reloads to draw the viewer */location.reload();return;}if(pv)pv.innerHTML=j.pages;qa('a[href*="/output/output.pdf"], a[aria-label="Download PDF"]').forEach(function(a){a.setAttribute('href',j.pdfUrl);});}
      var lp=q('.new-logs-pane');if(lp){var n=frag(j.logs);lp.replaceWith(n);wireLogs();}
      var badge=q('.log-btn .badge');if(badge){if(j.logCount){badge.className='badge '+j.badgeClass;var bc=q('.badge-content',badge)||badge;bc.textContent=j.logCount;badge.style.display='';}else badge.style.display='none';}
      qa('[role=status]').forEach(function(s){if(/^Compile/.test(s.textContent.trim()))s.textContent=j.status;});
      logs(!j.ok);
    }).finally(function(){compiling=false;if(c)c.textContent='Recompile';if(b)b.setAttribute('data-ol-loading','false');});}
  var cb=q('.compile-button');if(cb)cb.addEventListener('click',function(e){e.preventDefault();compile();});
  document.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();compile();}if((e.ctrlKey||e.metaKey)&&(e.key==='s'||e.key==='S')){e.preventDefault();compile();}});
  if(q('.new-logs-pane')&&!q('.new-logs-pane').classList.contains('hidden'))logs(true);
})();
</script>`;

/** The project list's behaviour: its two menus, the rows' Download .zip and Download PDF, the search box. */
export const projectsScript = (d: { menus: Record<string, string>; pdf: Record<string, string> }) => `<script>
(function(){
  var D=${JSON.stringify(d).replace(/</g, '\\u003c')};
  function q(s,r){return (r||document).querySelector(s);} function qa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}
  function frag(h){var t=document.createElement('template');t.innerHTML=h.trim();return t.content.firstElementChild;}
  var open=null;function close(){if(!open)return;open.menu.remove();open.box.classList.remove('show');open.btn.setAttribute('aria-expanded','false');open=null;}
  function toggle(btn,html){var was=open&&open.btn===btn;close();if(was||!html)return;var box=btn.closest('.dropdown')||btn.parentElement,menu=frag(html);btn.after(menu);box.classList.add('show');btn.setAttribute('aria-expanded','true');open={btn:btn,box:box,menu:menu};
    qa('.dropdown-item',menu).forEach(function(a){a.addEventListener('click',function(e){if(!a.getAttribute('href')||a.getAttribute('href')==='#'){e.preventDefault();close();}});});}
  var acct=q('button[aria-label^="Account:"]');if(acct)acct.addEventListener('click',function(e){e.stopPropagation();toggle(acct,D.menus.account);});
  var np=q('#new-project-button-projects-table');if(np)np.addEventListener('click',function(e){e.stopPropagation();toggle(np,D.menus.newProject);});
  document.addEventListener('click',function(e){if(open&&!open.menu.contains(e.target))close();});document.addEventListener('keydown',function(e){if(e.key==='Escape')close();});
  qa('.project-dash-table tbody tr').forEach(function(tr){var box=q('input[data-project-id]',tr);if(!box)return;var id=box.getAttribute('data-project-id');
    var z=q('button[aria-label="Download .zip file"]',tr);if(z)z.addEventListener('click',function(){location.href='/project/'+id+'/download/zip';});
    var p=q('button[aria-label="Download PDF"]',tr);if(p)p.addEventListener('click',function(){if(D.pdf[id])location.href=D.pdf[id];});});
  var s=q('input[placeholder^="Search in all projects"]');if(s)s.addEventListener('input',function(){var v=s.value.toLowerCase();qa('.project-dash-table tbody tr').forEach(function(tr){var a=q('td.dash-cell-name a',tr);if(a)tr.style.display=!v||a.textContent.toLowerCase().indexOf(v)>=0?'':'none';});});
})();
</script>`;
