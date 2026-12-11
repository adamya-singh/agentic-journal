// The fake Canvas in the real one's clothes: what fills the templates of its site pack (results/sites/pack) for each
// page kind, and the small scripts (written here, not Canvas's) that make the pages behave as the real ones do where
// a flow needs it: Show by Date / Type, opening and closing groups, the course menu toggle, the navigation trays,
// Start Assignment and its rich content editor. Without the pack every page is the plain one in ./index.ts.
import { pack, render } from '../pack/index';
import { esc } from '../site';
import type { CanvasCourse, CanvasState } from './index';

export const CANVAS_HOST = 'https://rutgers.instructure.com';

/** The course menu as Rutgers' courses show it: Canvas's own tabs, then the school's tools. [key, label, path]. */
export const MENU: Array<[string, string, string]> = [
  ['home', 'Home', ''], ['announcements', 'Announcements', '/announcements'], ['assignments', 'Assignments', '/assignments'],
  ['discussions', 'Discussions', '/discussion_topics'], ['grades', 'Grades', '/grades'], ['people', 'People', '/users'], ['pages', 'Pages', '/wiki'],
  ['files', 'Files', '/files'], ['syllabus', 'Syllabus', '/assignments/syllabus'], ['quizzes', 'Quizzes', '/quizzes'], ['modules', 'Modules', '/modules'],
  ['conferences', 'BigBlueButton', '/conferences'], ['collaborations', 'Collaborations', '/lti_collaborations'], ['notebook', 'Notebook', '/notebook'],
  ...([[1, 'Chat'], [10973, 'Zoom'], [24723, 'Gradescope'], [28261, 'Labster Dashboard'], [29335, 'Top Hat'], [33394, 'Kaltura Course Gallery'],
    [33731, 'Adobe Creative Cloud'], [47365, 'Student Instructional Rating Survey'], [60060, 'Rutgers Libraries'], [60679, 'Piazza'],
    [60905, 'Lucid (Whiteboard)'], [61903, 'Cisco Webex'], [67257, 'Reading List'], [87427, 'Resources for Students'], [89559, 'Portfolio']] as Array<[number, string]>)
    .map(([id, label]): [string, string, string] => [`context_external_tool_${id}`, label, `/external_tools/${id}`]),
];

export interface Shell {
  title: string;
  course?: CanvasCourse;
  /** After the course: [label, address]; the last is the page itself. */
  crumbs?: Array<[string, string?]>;
  /** The course menu's label of this page. */
  tab?: string;
}

/** A template part (a sidebar, the module navigation) filled, or '' when the pack lacks it. */
export function fragment(kind: string, data: object): string {
  const template = pack('canvas')?.template(kind);
  return template ? render(template, data) : '';
}

/** A page outside Canvas's frame (the landing page, the CAS sign-in) filled, or null when the pack lacks it. */
export function bare(kind: string, data: object): string | null {
  const template = pack('canvas')?.template(kind);
  return template ? render(template, data) : null;
}

/** The page filled into its kind's template, or null when the pack has no such template (the plain page serves). */
export function skinned(state: CanvasState, kind: string, shell: Shell, data: () => object, script = ''): string | null {
  const template = pack('canvas')?.template(kind);
  if (!template) return null;
  const c = shell.course;
  const crumbs = c ? [[c.code, `${CANVAS_HOST}/courses/${c.id}`] as [string, string?], ...(shell.crumbs ?? [])] : [];
  const width = crumbs.length ? `${Math.round((100 / crumbs.length) * 1e4) / 1e4}%` : '';
  const model = {
    title: shell.title,
    user: { name: state.user, avatar: `${CANVAS_HOST}/images/messages/avatar-50.png`, id: state.userId ?? 100231 },
    // A student's inbox is rarely empty (the badge and the link's name, "3 unread messages. Inbox", show it).
    inboxUnread: 3, inboxUnreadText: '3 unread messages.',
    course: c ? { id: c.id, code: c.code, name: c.name, term: c.term ?? 'Fall 2026' } : null,
    mobileTitle: c ? c.code : shell.title,
    mobileSubtitle: crumbs.length > 1 ? crumbs[crumbs.length - 1][0] : '',
    crumbWidth: width,
    crumbs: crumbs.map(([label, href], i) => ({ label, href: i === crumbs.length - 1 ? '' : href, url: href ?? '', last: i === crumbs.length - 1 })),
    tabs: c ? MENU.map(([key, label, rest]) => ({ key, label, href: `/courses/${c.id}${rest}`, active: label === shell.tab })) : [],
    sequence: '',
    ...data(),
  };
  const html = render(template, model);
  return html.replace(/<\/body>/i, () => `${SHELL_SCRIPT}${script}</body>`);
}

/** The frame's behaviour: the course menu toggle (Canvas keeps it per user; here per page), the trays' close buttons. */
const SHELL_SCRIPT = `<style>#breadcrumbs li [class*=truncateText],.ToDoSidebarItem__Title [class*=truncateText]{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}</style><script>
(function(){
  var t=document.getElementById('courseMenuToggle');
  if(t)t.addEventListener('click',function(){var b=document.body,open=!b.classList.contains('course-menu-expanded');b.classList.toggle('course-menu-expanded',open);
    var l=document.getElementById('left-side');if(l)l.style.display=open?'block':'none';t.setAttribute('aria-label',(open?'Hide':'Show')+' Courses Navigation Menu');});
  document.querySelectorAll('.element_toggler[aria-controls]').forEach(function(b){if(b.closest('#ag-list'))return;b.addEventListener('click',function(e){
    var list=document.getElementById(b.getAttribute('aria-controls'));if(!list)return;e.preventDefault();var open=b.getAttribute('aria-expanded')!=='true';
    b.setAttribute('aria-expanded',String(open));list.style.display=open?'':'none';});});
})();
</script>`;

/** Show by Date / Type, a group's toggle, and the search box of the Assignments page. */
export const ASSIGNMENTS_SCRIPT = `<script>
(function(){
  function show(view){document.querySelectorAll('#ag-list li.item-group-condensed').forEach(function(g){g.style.display=g.getAttribute('data-view')===view?'':'none';});
    var d=document.getElementById('show_by_date'),t=document.getElementById('show_by_type');d.checked=view==='date';t.checked=view==='type';d.tabIndex=view==='date'?0:-1;t.tabIndex=view==='type'?0:-1;}
  var first=document.querySelector('#ag-list li.item-group-condensed:not([style*="none"])');if(first)show(first.getAttribute('data-view'));
  document.querySelectorAll('input[name=show_by]').forEach(function(r){r.addEventListener('change',function(){show(r.value);});});
  document.querySelectorAll('#ag-list .element_toggler').forEach(function(b){b.addEventListener('click',function(){
    var open=b.getAttribute('aria-expanded')!=='true',list=document.getElementById(b.getAttribute('aria-controls'));b.setAttribute('aria-expanded',String(open));
    if(list)list.style.display=open?'':'none';var i=b.querySelector('i');if(i)i.className=open?'icon-mini-arrow-down':'icon-mini-arrow-right';});});
  var q=document.querySelector('.assignment-search input[type=text]');
  if(q)q.addEventListener('input',function(){var v=q.value.toLowerCase();document.getElementById('search_term').value=q.value;
    document.querySelectorAll('#ag-list li.assignment').forEach(function(li){var t=(li.querySelector('.ig-title')||li).textContent.toLowerCase();var hit=!v||t.indexOf(v)>=0;li.classList.toggle('search_show',hit);li.style.display=hit?'':'none';});});
})();
</script>`;

/**
 * The calendar's month grids (the big one and the mini calendar) drawn in FullCalendar's markup from the page's events,
 * Today / Previous / Next and the Week / Month / Agenda tabs through the address's hash, as Canvas keeps its view there.
 * Week falls back to the month (not seen live); Agenda lists the events from the shown date on. An event opens its item.
 */
export const calendarScript = (data: { events: object[]; today: string }) => `<script>
(function(){
  var D=${JSON.stringify(data).replace(/</g, '\\u003c')};
  var MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
  var DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],SHORT=['sun','mon','tue','wed','thu','fri','sat'];
  function esc(t){return String(t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function ymd(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function param(k,d){var m=new RegExp(k+'=([^&]+)').exec(location.hash);return m?decodeURIComponent(m[1]):d;}
  function cls(day,month){var s=ymd(day),c=' fc-'+SHORT[day.getDay()];if(day.getMonth()!==month)c+=' fc-other-month';c+=s<D.today?' fc-past':s===D.today?' fc-today':' fc-future';return c;}
  function on(s){return D.events.filter(function(e){return e.due.slice(0,10)===s;});}
  function weeks(y,m){var first=new Date(y,m,1),day=new Date(y,m,1-first.getDay()),out=[];for(var w=0;w<6&&(w===0||day.getMonth()===m);w++){var row=[];for(var i=0;i<7;i++){row.push(new Date(day));day.setDate(day.getDate()+1);}out.push(row);}return out;}
  function event(e){return '<a class="fc-day-grid-event fc-h-event fc-event fc-start fc-end group_course_'+e.courseId+' assignment" title="'+esc(e.title)+'" href="'+esc(e.url)+'"><div class="fc-content"><i class="'+e.icon+'"></i><span class="screenreader-only">Calendar: '+esc(e.course)+'</span><span class="fc-time" data-start="'+((+e.due.slice(11,13))%12||12)+':'+e.due.slice(14,16)+'"></span> <span class="fc-title'+(e.done?' calendar__event--completed':'')+'"><span class="screenreader-only">Assignment Title: </span>'+esc(e.title)+'</span></div></a>';}
  function month(y,m){var html='',ws=weeks(y,m),n=ws.length;ws.forEach(function(row,wi){
    var bg=row.map(function(d){return '<td class="fc-day fc-widget-content'+cls(d,m)+'" data-date="'+ymd(d)+'"></td>';}).join('');
    var top=row.map(function(d){return '<td class="fc-day-top'+cls(d,m)+'" data-date="'+ymd(d)+'"><span class="fc-day-number">'+d.getDate()+'</span></td>';}).join('');
    var lists=row.map(function(d){return on(ymd(d));}),depth=Math.max(1,Math.max.apply(null,lists.map(function(l){return l.length;}))),body='';
    for(var r=0;r<depth;r++)body+='<tr>'+lists.map(function(l){return l[r]?'<td class="fc-event-container">'+event(l[r])+'</td>':'<td></td>';}).join('')+'</tr>';
    html+='<div class="fc-row fc-week fc-widget-content" style="'+(wi<n-1?'height: 107px;':'')+'"><div class="fc-bg"><table class=""><tbody><tr>'+bg+'</tr></tbody></table></div><div class="fc-content-skeleton"><table><thead><tr>'+top+'</tr></thead><tbody>'+body+'</tbody></table></div></div>';});
    return html;}
  function mini(y,m){var html='',ws=weeks(y,m),n=ws.length;ws.forEach(function(row,wi){
    var bg=row.map(function(d){return '<td class="fc-day fc-widget-content'+cls(d,m)+(on(ymd(d)).length?' event':'')+'" data-date="'+ymd(d)+'" role="presentation" tabindex="-1"></td>';}).join('');
    var top=row.map(function(d){var p=new Date(d);p.setDate(p.getDate()-1);var s=ymd(d),tail=s===D.today?', Today':d.getMonth()<m||d.getFullYear()<y?', Previous month':d.getMonth()!==m?', Next month':'';
      var label=DAYS[d.getDay()]+', '+MONTHS[p.getMonth()]+' '+p.getDate()+', '+p.getFullYear()+tail;
      return '<td class="fc-day-top'+cls(d,m)+'" data-date="'+s+'" role="presentation"><button class="day-wrapper-button fc-day-number" tabindex="0" aria-label="'+label+'" title="'+label+'"><span class="day-number-text">'+d.getDate()+'</span></button></td>';}).join('');
    html+='<div class="fc-row fc-week fc-widget-content" style="'+(wi<n-1?'height: 25px;':'')+'"><div class="fc-bg"><table class="" role="presentation"><tbody role="presentation"><tr aria-hidden="true" role="presentation">'+bg+'</tr></tbody></table></div><div class="fc-content-skeleton"><table role="presentation"><thead role="presentation"><tr aria-hidden="false" role="presentation">'+top+'</tr></thead><tbody role="presentation"><tr role="presentation">'+row.map(function(){return '<td role="presentation"></td>';}).join('')+'</tr></tbody></table></div></div>';});
    return html;}
  function agenda(from){var list=D.events.filter(function(e){return e.due.slice(0,10)>=from;}).sort(function(a,b){return a.due<b.due?-1:1;}),out='',last='';
    list.forEach(function(e){var d=e.due.slice(0,10);if(d!==last){var dt=new Date(d+'T12:00:00');out+=(last?'</ul></div>':'')+'<div class="agenda-day"><h3 class="agenda-date">'+DAYS[dt.getDay()]+', '+MONTHS[dt.getMonth()].slice(0,3)+' '+dt.getDate()+'</h3><ul class="agenda-event__list">';last=d;}
      var h=+e.due.slice(11,13),mi=e.due.slice(14,16);out+='<li class="agenda-event__item"><a class="agenda-event__item-container" href="'+esc(e.url)+'"><span class="agenda-event__time">Due '+(h%12||12)+(mi==='00'?'':':'+mi)+(h<12?'am':'pm')+'</span> <span class="agenda-event__title">'+esc(e.title)+'</span> <span class="screenreader-only">'+esc(e.course)+'</span></a></li>';});
    return out?out+'</ul></div>':'<div class="agenda-empty">No events after this date.</div>';}
  function draw(){var view=param('view_name','month'),start=param('view_start',D.today),y=+start.slice(0,4),m=+start.slice(5,7)-1,title=MONTHS[m]+' '+y;
    var t=document.querySelector('.navigation_title_text');if(t){t.textContent=title;t.setAttribute('aria-label',title+' click to change');}
    var mh=document.querySelector('#minical .fc-center h2');if(mh)mh.textContent=title;
    ['week','month','agenda'].forEach(function(v){var b=document.getElementById(v);if(b){var sel=v===view;b.setAttribute('aria-selected',String(sel));b.tabIndex=sel?0:-1;b.classList.toggle('active',sel);}});
    var g=document.getElementById('results-month'),ag=document.querySelector('#calendar-app .agenda-wrapper'),fc=document.querySelector('#calendar-app > .fc, #calendar-app .fc');
    if(view==='agenda'){if(fc)fc.style.display='none';if(ag){ag.style.display='';ag.innerHTML=agenda(start);}}else{if(fc)fc.style.display='';if(ag)ag.style.display='none';if(g)g.innerHTML=month(y,m);}
    var mg=document.getElementById('results-minical');if(mg)mg.innerHTML=mini(y,m);}
  function go(view,start){location.hash='view_name='+view+'&view_start='+start;}
  function shift(n){var s=param('view_start',D.today),d=new Date(+s.slice(0,4),+s.slice(5,7)-1+n,1);go(param('view_name','month'),ymd(d));}
  document.querySelectorAll('.navigate_today').forEach(function(b){b.addEventListener('click',function(){go(param('view_name','month'),D.today);});});
  document.querySelectorAll('.navigate_prev, #minical .prev_month_link').forEach(function(b){b.addEventListener('click',function(){shift(-1);});});
  document.querySelectorAll('.navigate_next, #minical .next_month_link').forEach(function(b){b.addEventListener('click',function(){shift(1);});});
  ['week','month','agenda'].forEach(function(v){var b=document.getElementById(v);if(b)b.addEventListener('click',function(){go(v,param('view_start',D.today));});});
  window.addEventListener('hashchange',draw);draw();
})();
</script>`;

/**
 * Start Assignment as Canvas does it: the submission tabs open, the first tab's form shows, and the rich content
 * editor mounts into #submission_body_mount (Canvas mounts its RCE there on the click). `editor` is the editor's markup
 * and the script that makes it TinyMCE-like (#submission_body_ifr, the tinymce global); neither was seen live.
 */
export const startAssignmentScript = (editor: string, editorScript: string) => `<template id="results-rce">${editor}</template>${editorScript}<script>
(function(){
  var box=document.getElementById('submit_assignment');if(!box)return;
  var forms=box.querySelectorAll('form.submit_assignment_form');
  function pick(id){forms.forEach(function(f){f.style.display=f.id===id?'':'none';});
    box.querySelectorAll('#submit_assignment_tabs > ul > li').forEach(function(li){var a=li.querySelector('a');var on=a&&a.getAttribute('href')==='#'+id;li.classList.toggle('ui-tabs-active',on);li.classList.toggle('ui-state-active',on);if(a)a.setAttribute('aria-selected',String(on));});}
  var tabs=box.querySelectorAll('#submit_assignment_tabs > ul > li > a');
  tabs.forEach(function(a){a.addEventListener('click',function(e){var id=(a.getAttribute('href')||'').slice(1);if(!document.getElementById(id))return;e.preventDefault();pick(id);if(id==='submit_online_text_entry_form')mount();});});
  function mount(){var m=document.getElementById('submission_body_mount');if(!m||m.firstChild)return;m.appendChild(document.getElementById('results-rce').content.cloneNode(true));if(window.__startEditor)window.__startEditor();}
  document.querySelectorAll('.submit_assignment_link').forEach(function(b){b.addEventListener('click',function(){
    box.style.display='block';b.style.display='none';var first=null;tabs.forEach(function(a){var id=(a.getAttribute('href')||'').slice(1);if(!first&&document.getElementById(id))first=id;});
    if(first)pick(first);if(document.getElementById('submit_online_text_entry_form'))mount();
    var s=document.getElementById('submission_body_ifr')||box;if(s.scrollIntoView)s.scrollIntoView({block:'center'});});});
  box.querySelectorAll('.cancel_button').forEach(function(b){b.addEventListener('click',function(){box.style.display='none';document.querySelectorAll('.submit_assignment_link').forEach(function(x){x.style.display='';});});});
})();
</script>`;

export { esc };
