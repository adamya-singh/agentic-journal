// The box kit: what lets him move and resize the parts of a page OpenClaw made (lib/task-page.ts) by dragging, the
// same way on every page, with no drag code of OpenClaw's own. A container marked `data-j-boxes` lays its children
// marked `data-j-box="<id>"` out as a wrapping row; each box gets, on hover or touch, a grip on its top edge to
// drag it anywhere among the page's boxes, a handle on its right edge for its width (snapped to quarters, thirds,
// halves) and one on its bottom edge for its height. The arrangement goes to the Journal (layout.set) and comes back
// with the page (framePage, ready), so it lasts through reloads and rewrites of the page.
// It runs inside the bridge, as plain ES5 like it. It costs a page that uses none of it one cheap check per
// pointer-over, and touches nothing of the page's until he does: the handles live in a layer of their own outside
// the body, so the page's own DOM and re-renders are never disturbed by them. During a drag only transforms change
// on each frame; the page's layout is written when the place it would land changes, and once more on the drop.

/**
 * Small pure parts of the kit and of the bridge, as plain ES5 source: the kit and the bridge carry them as they are,
 * and the tests run the same source (scripts/task-page-live.test.ts).
 * - mergeOrder(current, saved, has): a container's box keys after a saved order is put back. Boxes the saved order
 *   names fill the places of the ones it names, in its order, and those it names that are elsewhere come after;
 *   boxes it does not know keep their places.
 * - snapWidth(px, inner, gap): the width fraction ("1/2") nearest to px in a container `inner` wide with this gap.
 * - liveLines(st, chunk, end): the complete lines a chunk of a live answer finishes ([line, index] pairs), trimmed,
 *   without empty lines or markdown fences; `end` lets the last, unfinished one out.
 */
export const KIT_LIB_JS = String.raw`function mergeOrder(current,saved,has){var want=[],seen=Object.create(null),out=[],k=0,i;
for(i=0;i<saved.length;i++){if(!seen[saved[i]]&&has(saved[i])){seen[saved[i]]=1;want.push(saved[i])}}
for(i=0;i<current.length;i++){if(seen[current[i]]){if(k<want.length)out.push(want[k++])}else out.push(current[i])}
while(k<want.length)out.push(want[k++]);return out}
function snapWidth(px,inner,gap){var W=["1/4","1/3","1/2","2/3","3/4","1"],F=[0.25,1/3,0.5,2/3,0.75,1],best="1",bd=Infinity;
for(var i=0;i<W.length;i++){var d=Math.abs((inner+gap)*F[i]-gap-px);if(d<bd-0.01){bd=d;best=W[i]}}return best}
function liveLines(st,chunk,end){var parts=(st.rest+chunk).split("\n"),out=[];st.rest=end?"":parts.pop();
for(var i=0;i<parts.length;i++){var l=parts[i].replace(/^\s+|\s+$/g,"");if(!l||/^${'`'}{3}/.test(l))continue;out.push([l,st.n++])}return out}`;

/** The kit's looks: the boxes' row, the placeholder, the handles. In the Journal's colours, in both themes. */
export const BOX_KIT_CSS = [
  ':where(:root){--j-lift:0 22px 44px -16px rgba(60,30,10,.34),0 4px 12px -4px rgba(60,30,10,.16)}',
  ':where(:root[data-theme="dark"]){--j-lift:0 22px 48px -14px rgba(0,0,0,.72),0 4px 14px -3px rgba(0,0,0,.5)}',
  // The row is the kit's own (a page's grid or column would leave widths nowhere to go); its spacing is the page's
  // own gap when it sets one. Children fill the row as in a column, unless he gave a box a width.
  '[data-j-boxes]{display:flex!important;flex-flow:row wrap!important}',
  ':where([data-j-boxes]){gap:16px;align-items:flex-start}',
  ':where([data-j-boxes])>*{flex:0 0 100%;min-width:0;max-width:100%}',
  ':where([data-j-boxes])>:where([data-j-box],[data-j-placeholder]){box-sizing:border-box}',
  '[data-j-placeholder]{border:1.5px dashed color-mix(in srgb,var(--j-accent) 55%,transparent);background:color-mix(in srgb,var(--j-accent) 6%,transparent);pointer-events:none}',
  '[data-j-boxes]>[data-j-w]{flex-basis:calc((100% + var(--j-gap,16px)) * var(--j-f,1) - var(--j-gap,16px))}',
  '[data-j-w="1/4"]{--j-f:.25}[data-j-w="1/3"]{--j-f:.3333333}[data-j-w="1/2"]{--j-f:.5}[data-j-w="2/3"]{--j-f:.6666667}[data-j-w="3/4"]{--j-f:.75}',
  '[data-j-box][data-j-h]{box-sizing:border-box;overflow:auto}',
  '@media (max-width:640px){[data-j-boxes]>[data-j-w]{flex-basis:100%}}',
  '[data-j-kit]{position:fixed;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none}',
  '[data-j-kit] .j-h,[data-j-kit] .j-frame,[data-j-kit] .j-ghost,[data-j-kit] .j-badge{position:fixed;left:0;top:0;box-sizing:border-box}',
  '[data-j-kit] .j-h{pointer-events:auto;touch-action:none;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .14s ease;-webkit-tap-highlight-color:transparent}',
  '[data-j-kit].on .j-h{opacity:1}',
  '[data-j-kit].busy .j-h:not(.act),[data-j-kit] .j-h[hidden]{opacity:0;pointer-events:none}',
  '[data-j-kit] .j-h::after{content:"";display:block;border-radius:999px;transition:background-color .12s,box-shadow .12s,transform .12s}',
  '[data-j-kit] .j-grip{width:44px;height:20px;cursor:grab}',
  '[data-j-kit] .j-grip::after{width:30px;height:12px;background-color:var(--j-bg);background-image:radial-gradient(circle,var(--j-muted) 1.1px,transparent 1.6px);background-size:6px 5px;background-position:center;box-shadow:0 0 0 1px var(--j-line),0 1px 3px rgba(0,0,0,.12)}',
  '[data-j-kit] .j-grip:hover::after,[data-j-kit] .j-grip.act::after{background-image:radial-gradient(circle,var(--j-accent) 1.2px,transparent 1.7px);box-shadow:0 0 0 1px color-mix(in srgb,var(--j-accent) 45%,var(--j-line)),0 2px 6px rgba(0,0,0,.16);transform:scale(1.08)}',
  '[data-j-kit] .j-grip.act{cursor:grabbing}',
  '[data-j-kit] .j-wide{width:18px;height:48px;cursor:ew-resize}',
  '[data-j-kit] .j-wide::after{width:5px;height:30px;background:var(--j-line)}',
  '[data-j-kit] .j-tall{width:48px;height:18px;cursor:ns-resize}',
  '[data-j-kit] .j-tall::after{width:30px;height:5px;background:var(--j-line)}',
  '[data-j-kit] .j-wide:hover::after,[data-j-kit] .j-wide.act::after,[data-j-kit] .j-tall:hover::after,[data-j-kit] .j-tall.act::after{background:var(--j-accent)}',
  '[data-j-kit] .j-frame{border:1px solid color-mix(in srgb,var(--j-accent) 42%,transparent);opacity:0;transition:opacity .14s}',
  '[data-j-kit].hot .j-frame{opacity:1}',
  '[data-j-kit] .j-ghost{display:none;border:1.5px dashed var(--j-accent);background:color-mix(in srgb,var(--j-accent) 7%,transparent)}',
  '[data-j-kit] .j-badge{display:none;padding:2px 8px;border-radius:999px;background:var(--j-accent);color:var(--j-bg);font:600 11.5px/1.5 var(--j-sans);white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.18)}',
  '@media (pointer:coarse){[data-j-kit] .j-grip{width:60px;height:30px}[data-j-kit] .j-wide{width:28px;height:60px}[data-j-kit] .j-tall{width:60px;height:28px}}',
  '@media (max-width:640px){[data-j-kit] .j-wide{display:none!important}}',
  'html.j-drag,html.j-drag *{user-select:none!important;-webkit-user-select:none!important}',
  'html.j-move,html.j-move *{cursor:grabbing!important}html.j-ew,html.j-ew *{cursor:ew-resize!important}html.j-ns,html.j-ns *{cursor:ns-resize!important}',
].join('');

/**
 * The kit's script, run inside the bridge (it uses the bridge's `send` and `D`, and KIT_LIB_JS, which the bridge
 * carries before it). `layout` is the saved
 * arrangement the page is served with, put back before the page is first drawn when its boxes are there by then
 * (and as they appear, after). It defines `boxKit`: `api` (journal.box) and `ready(layout)`.
 */
export function boxKitScript(layout: unknown): string {
  const saved = JSON.stringify(layout ?? null).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return 'var boxKit=(function(INITIAL){' + KIT_JS + '})(' + saved + ');';
}

const KIT_JS = String.raw`
var R=D.documentElement,BOX="[data-j-box]",BOXES="[data-j-boxes]",EASE="cubic-bezier(.2,.8,.2,1)";
var INTERACTIVE="a[href],button,input,select,textarea,label,summary,video,audio,[contenteditable=''],[contenteditable='true'],[role=button],[role=link],[role=slider],[role=tab],[role=checkbox],[role=radio],[tabindex]:not([tabindex='-1'])";
function mq(q){try{return window.matchMedia(q)}catch(e){return{matches:false}}}
var reduced=mq("(prefers-reduced-motion: reduce)"),narrow=mq("(max-width: 640px)");
var layout=null,touched={},original=Object.create(null),moved=false,saveTimer=0,watcher=null;
var kit=null,H={},shown=null,hideT=0,ro=null,queued=0,spots=null,drag=null,raf=0,flips=0;
function whenParsed(fn){if(D.readyState==="loading")D.addEventListener("DOMContentLoaded",fn);else fn()}
function isBox(el){return !!(el&&el.nodeType===1&&el.hasAttribute("data-j-box")&&el.parentElement&&el.parentElement.hasAttribute("data-j-boxes"))}
function idOf(el){return el.getAttribute("data-j-box")||""}
function boxAround(el){var b=el&&el.closest?el.closest(BOX):null;while(b&&!isBox(b))b=b.parentElement?b.parentElement.closest(BOX):null;return b}
function boxesIn(c){var out=[],k=c.children;for(var i=0;i<k.length;i++)if(k[i].hasAttribute("data-j-box"))out.push(k[i]);return out}
function allBoxes(not){var out=[],all=D.querySelectorAll(BOX);for(var i=0;i<all.length;i++)if(isBox(all[i])&&!(not&&not.contains(all[i])))out.push(all[i]);return out}
function boxMap(){var m=Object.create(null),all=D.querySelectorAll(BOX);for(var i=0;i<all.length;i++){var id=idOf(all[i]);if(id&&isBox(all[i])&&!m[id])m[id]=all[i]}return m}
function ownerOf(c){return c.parentElement?boxAround(c.parentElement):null}
/** A container's name in the saved layout: its data-j-boxes value, else its id, else its place among the unnamed ones beside it. */
function keyOf(c){var name=c.getAttribute("data-j-boxes");if(name)return name;if(c.id)return "#"+c.id;var owner=ownerOf(c),all=D.querySelectorAll(BOXES),n=0;
for(var i=0;i<all.length;i++){if(all[i].getAttribute("data-j-boxes")||all[i].id||ownerOf(all[i])!==owner)continue;if(all[i]===c)break;n++}
return (owner?idOf(owner):"")+"/"+n}
function put(parent,el,ref){if(parent.moveBefore&&el.isConnected&&parent.isConnected){try{parent.moveBefore(el,ref);return}catch(e){}}parent.insertBefore(el,ref)}
function snap(c){if(!c||!c.hasAttribute||!c.hasAttribute("data-j-boxes"))return;var k=keyOf(c);if(original[k])return;var ids=[],b=boxesIn(c);for(var i=0;i<b.length;i++)if(idOf(b[i]))ids.push(idOf(b[i]));original[k]=ids}
function gapOf(c){var g=parseFloat(getComputedStyle(c).columnGap);return isFinite(g)?g:0}
function gapVar(c){if(!c)return;var g=gapOf(c);if(c.__jg!==g){c.__jg=g;c.style.setProperty("--j-gap",g+"px")}}
function setW(el,w){if(w&&w!=="1"){if(el.getAttribute("data-j-w")!==w)el.setAttribute("data-j-w",w);gapVar(el.parentElement)}else if(el.hasAttribute("data-j-w"))el.removeAttribute("data-j-w")}
function setH(el,h){if(h){el.style.height=h+"px";el.setAttribute("data-j-h","")}else if(el.hasAttribute("data-j-h")){el.style.height="";el.removeAttribute("data-j-h")}}

// ---- Putting an arrangement back.
function applyOrder(c,ids,map){
  var cur=boxesIn(c),keys=[],byKey=Object.create(null),i;
  for(i=0;i<cur.length;i++){var k=idOf(cur[i])||("\u0000"+i);keys.push(k);byKey[k]=cur[i]}
  var out=mergeOrder(keys,ids,function(id){var el=map[id];return !!el&&el!==c&&!el.contains(c)});
  var els=[],same=out.length===cur.length;
  for(i=0;i<out.length;i++){els.push(byKey[out[i]]||map[out[i]]);if(els[i]!==cur[i])same=false}
  if(same)return false;
  snap(c);for(i=0;i<els.length;i++)if(els[i].parentNode!==c)snap(els[i].parentNode);
  var mark=D.createTextNode("");c.insertBefore(mark,cur.length?cur[0]:null);
  var at=mark;for(i=0;i<els.length;i++){if(at.nextSibling!==els[i])put(c,els[i],at.nextSibling);at=els[i]}
  c.removeChild(mark);return true}
function applyLayout(lay){
  var map=boxMap(),cs=D.querySelectorAll(BOXES),i,id;
  if(lay&&lay.order)for(i=0;i<cs.length;i++){var ids=lay.order[keyOf(cs[i])];if(ids)applyOrder(cs[i],ids,map)}
  for(id in map){var s=lay&&lay.size&&lay.size[id];setW(map[id],s&&s.w);setH(map[id],s&&s.h)}}
function watch(){if(watcher||!window.MutationObserver)return;
  watcher=new MutationObserver(function(recs){if(drag||!layout)return;var hit=false;
    for(var i=0;i<recs.length&&!hit;i++){var a=recs[i].addedNodes;for(var j=0;j<a.length;j++){var n=a[j];if(n.nodeType===1&&n!==kit&&(n.hasAttribute("data-j-box")||n.hasAttribute("data-j-boxes")||n.querySelector(BOX))){hit=true;break}}}
    if(hit){applyLayout(layout);watcher.takeRecords()}});
  watcher.observe(R,{childList:true,subtree:true})}
function collect(){var out={order:{},size:{}},cs=D.querySelectorAll(BOXES),now={},taken=Object.create(null),k,i;
  for(i=0;i<cs.length;i++){k=keyOf(cs[i]);if(!touched[k])continue;var ids=[],b=boxesIn(cs[i]);for(var j=0;j<b.length;j++)if(idOf(b[j])){ids.push(idOf(b[j]));taken[idOf(b[j])]=1}now[k]=ids}
  if(layout)for(k in layout.order)if(!now[k]){var kept=[];for(i=0;i<layout.order[k].length;i++)if(!taken[layout.order[k][i]])kept.push(layout.order[k][i]);if(kept.length)out.order[k]=kept}
  for(k in now)if(now[k].length)out.order[k]=now[k];
  if(layout)for(k in layout.size)out.size[k]=layout.size[k];
  var map=boxMap();for(k in map){var el=map[k],w=el.getAttribute("data-j-w"),h=el.hasAttribute("data-j-h")?Math.round(parseFloat(el.style.height)):0;
    if(w||h){out.size[k]={};if(w)out.size[k].w=w;if(h)out.size[k].h=h}else delete out.size[k]}
  return out}
function save(){layout=collect();moved=true;watch();clearTimeout(saveTimer);saveTimer=setTimeout(function(){send({type:"layout.set",layout:layout})},300)}

// ---- Neighbours glide (FLIP): where they were drawn, where they are now, and a transform between.
function rects(els){var out=[];for(var i=0;i<els.length;i++)out.push(els[i].getBoundingClientRect());return out}
function still(els){for(var i=0;i<els.length;i++){var el=els[i];if(el.__jf){el.__jf=0;el.style.translate="";el.style.transition=el.__jt||""}}}
function glide(els,before,ms){
  var after=rects(els),i,moving=[],token=++flips;
  for(i=0;i<els.length;i++)els[i].__jd=[before[i].left-after[i].left,before[i].top-after[i].top];
  for(i=0;i<els.length;i++){var el=els[i],a=el.parentElement?el.parentElement.closest(BOX):null,dx=el.__jd[0],dy=el.__jd[1];
    if(a&&a.__jd){dx-=a.__jd[0];dy-=a.__jd[1]}
    if(reduced.matches||ms<=0||(Math.abs(dx)<0.5&&Math.abs(dy)<0.5))continue;
    if(!el.__jf)el.__jt=el.style.transition;el.__jf=token;el.style.transition="none";el.style.translate=dx+"px "+dy+"px";moving.push(el)}
  for(i=0;i<els.length;i++)els[i].__jd=null;
  if(!moving.length)return;
  void moving[0].offsetWidth;
  for(i=0;i<moving.length;i++){moving[i].style.transition="translate "+ms+"ms "+EASE;moving[i].style.translate="0px 0px"}
  setTimeout(function(){for(var j=0;j<moving.length;j++){var el=moving[j];if(el.__jf===token){el.__jf=0;el.style.translate="";el.style.transition=el.__jt||""}}},ms+60)}

// ---- The handles: one set, in a layer outside the body, put on the box under the pointer.
function build(){kit=D.createElement("div");kit.setAttribute("data-j-kit","");kit.setAttribute("aria-hidden","true");
  ["frame","ghost","grip","wide","tall","badge"].forEach(function(n){var el=D.createElement("div");el.className=(n==="grip"||n==="wide"||n==="tall"?"j-h ":"")+"j-"+n;kit.appendChild(el);H[n]=el});
  H.grip.title="Drag to move";H.wide.title="Drag to set the width (double-click: full width)";H.tall.title="Drag to set the height (double-click: as tall as it needs)";
  ["grip","wide","tall"].forEach(function(n){var h=H[n];
    h.addEventListener("pointerdown",function(e){down(e,n)});h.addEventListener("pointermove",onMove);
    h.addEventListener("pointerup",onUp);h.addEventListener("pointercancel",onUp);h.addEventListener("lostpointercapture",onUp);
    h.addEventListener("dblclick",function(e){e.preventDefault();reset1(n)});
    h.addEventListener("pointerenter",function(){if(!drag)kit.classList.add("hot")});h.addEventListener("pointerleave",function(){if(!drag)kit.classList.remove("hot")})});
  R.appendChild(kit);
  window.addEventListener("scroll",later1,{passive:true,capture:true});window.addEventListener("resize",later1,{passive:true});
  // The window losing focus mid-drag (another app, another frame) puts the box back.
  window.addEventListener("blur",function(){if(drag&&!drag.ending)end(true)});
  if(window.ResizeObserver)ro=new ResizeObserver(later1)}
function later1(){if(shown&&!queued)queued=requestAnimationFrame(function(){queued=0;place(false)})}
function show(b){clearTimeout(hideT);if(drag||b===shown)return;
  if(ro&&shown)ro.unobserve(shown);shown=b;spots=null;
  if(!b){if(kit)kit.classList.remove("on","hot");return}
  if(!kit)build();else if(kit.parentNode!==R)R.appendChild(kit);
  if(ro)ro.observe(b);place(true);kit.classList.add("on")}
function hideSoon(){clearTimeout(hideT);hideT=setTimeout(function(){show(null)},200)}
function blocked(x,y){if(x<0||y<0||x>=innerWidth||y>=innerHeight)return false;var els=D.elementsFromPoint(x,y);
  for(var i=0;i<els.length;i++){var el=els[i];if(kit.contains(el))continue;if(el===D.body||el===R)return false;if(el.matches&&el.matches(INTERACTIVE))return true}return false}
/** Where along an edge a handle sits: the first of a few places where it covers none of the page's controls. */
function spot(fr,at,across,vertical,half){for(var i=0;i<fr.length;i++){var free=true;
  for(var j=-1;j<=1&&free;j++){var p=at(fr[i])+j*half;
    if(vertical?(blocked(across-3,p)||blocked(across+3,p)):(blocked(p,across+3)||blocked(p,across-3)))free=false}
  if(free)return fr[i]}return fr[0]}
function at(el,x,y){el.__x=x;el.__y=y;el.style.transform="translate("+Math.round(x)+"px,"+Math.round(y)+"px)"}
function place(fresh){if(!shown||(drag&&drag.on))return;if(!shown.isConnected){show(null);return}
  var r=shown.getBoundingClientRect(),g=H.grip,w=H.wide,t=H.tall;
  if(r.width<24||r.height<16||r.bottom<0||r.top>innerHeight){kit.classList.remove("on");return}
  kit.classList.add("on");
  if(!spots||fresh){var gw=g.offsetWidth||44,ww=w.offsetHeight||48,tw=t.offsetWidth||48;
    spots={g:spot([0.5,0.25,0.75,0.12,0.88],function(f){return r.left+r.width*f},r.top,false,gw/2-4),
      w:spot([0.5,0.3,0.7],function(f){return r.top+r.height*f},r.right,true,ww/2-4),
      t:spot([0.5,0.3,0.7,0.15,0.85],function(f){return r.left+r.width*f},r.bottom,false,tw/2-4)};
    var cs=getComputedStyle(shown);H.frame.style.borderRadius=cs.borderTopLeftRadius+" "+cs.borderTopRightRadius+" "+cs.borderBottomRightRadius+" "+cs.borderBottomLeftRadius}
  at(g,r.left+r.width*spots.g-g.offsetWidth/2,Math.max(0,r.top-g.offsetHeight/2));
  at(w,r.right-w.offsetWidth/2,r.top+r.height*spots.w-w.offsetHeight/2);
  at(t,r.left+r.width*spots.t-t.offsetWidth/2,r.bottom-t.offsetHeight/2);
  w.hidden=narrow.matches;
  at(H.frame,r.left,r.top);H.frame.style.width=r.width+"px";H.frame.style.height=r.height+"px"}

// ---- Dragging a handle.
function down(e,kind){if(!shown||drag)return;if(e.pointerType==="mouse"&&e.button!==0)return;
  e.preventDefault();e.stopPropagation();var h=H[kind];try{h.setPointerCapture(e.pointerId)}catch(x){}
  drag={kind:kind,box:shown,h:h,pid:e.pointerId,sx:e.clientX,sy:e.clientY,x:e.clientX,y:e.clientY,on:false,touch:e.pointerType==="touch"};
  h.classList.add("act");
  if(kind==="grip"&&drag.touch){var d=drag;d.hold=setTimeout(function(){if(drag===d&&!d.on)begin()},240)}}
function onMove(e){var d=drag;if(!d||e.pointerId!==d.pid||d.ending)return;e.preventDefault();
  // A mouse let go where its release was not heard (off the window, say): the drag ends there, as if it had been.
  if(e.pointerType==="mouse"&&!(e.buttons&1)){end(!d.on);return}
  d.x=e.clientX;d.y=e.clientY;
  if(!d.on){var far=Math.abs(d.x-d.sx)+Math.abs(d.y-d.sy);if(d.kind==="grip"&&d.touch){if(far>12)end(true);return}if(far<3)return;begin()}
  tick()}
function onUp(e){var d=drag;if(!d||e.pointerId!==d.pid||d.ending)return;end(e.type!=="pointerup")}
function onKey(e){if(drag&&drag.on&&!drag.ending&&e.key==="Escape"){e.preventDefault();e.stopPropagation();end(true)}}
function tick(){if(!raf)raf=requestAnimationFrame(frame)}
function begin(){var d=drag;d.on=true;R.classList.add("j-drag",d.kind==="grip"?"j-move":d.kind==="wide"?"j-ew":"j-ns");kit.classList.add("busy");kit.classList.remove("hot");
  D.addEventListener("keydown",onKey,true);
  if(d.kind==="grip")beginMove();else beginSize()}
function frame(){raf=0;var d=drag;if(!d||!d.on||d.ending)return;
  if(!d.box.isConnected||(d.ph&&!d.ph.isConnected)){abandon();return}
  if(d.kind==="grip")frameMove();else if(d.kind==="wide")frameWide();else frameTall()}
function end(cancel){var d=drag;if(!d||d.ending)return;clearTimeout(d.hold);if(raf){cancelAnimationFrame(raf);raf=0}
  d.ending=true;try{d.h.releasePointerCapture(d.pid)}catch(x){}d.h.classList.remove("act");D.removeEventListener("keydown",onKey,true);
  if(!d.on){drag=null;return}
  if(d.kind==="grip")dropMove(cancel);else endSize(cancel)}
function done(){R.classList.remove("j-drag","j-move","j-ew","j-ns");if(kit)kit.classList.remove("busy","hot");drag=null;var b=shown;shown=null;show(b)}
function abandon(){var d=drag;if(d.ph&&d.ph.parentNode)d.ph.parentNode.removeChild(d.ph);if(d.css!==undefined)d.box.style.cssText=d.css;
  H.ghost.style.display=H.badge.style.display="none";D.removeEventListener("keydown",onKey,true);try{d.h.releasePointerCapture(d.pid)}catch(x){}d.h.classList.remove("act");shown=null;done()}

// Moving: the box lifts out of the flow (fixed, where it was), a placeholder keeps its place, and it follows the
// pointer by transform alone. When the place it would land changes, the placeholder moves there and the boxes
// around it glide to their new places.
function beginMove(){var d=drag,b=d.box,r=b.getBoundingClientRect(),cs=getComputedStyle(b),ph=D.createElement("div"),w=b.getAttribute("data-j-w");
  d.c0=b.parentElement;snap(d.c0);d.r=r;d.ph=ph;d.gx=H.grip.__x||0;d.gy=H.grip.__y||0;d.shadow=cs.boxShadow;d.css=b.style.cssText;d.scroll=b.scrollTop;
  ph.setAttribute("data-j-placeholder","");if(w)ph.setAttribute("data-j-w",w);
  ph.style.cssText="height:"+r.height+"px;margin:"+cs.marginTop+" "+cs.marginRight+" "+cs.marginBottom+" "+cs.marginLeft+";border-radius:"+cs.borderRadius+";flex:"+cs.flexGrow+" "+cs.flexShrink+" "+cs.flexBasis+";order:"+cs.order+";align-self:"+cs.alignSelf+(cs.flexBasis==="auto"?";width:"+r.width+"px":"");
  b.parentNode.insertBefore(ph,b);
  var bg=cs.backgroundColor,clear=bg==="transparent"||/rgba\([^)]*,\s*0\)$/.test(bg);
  var s=b.style;s.position="fixed";s.left=r.left+"px";s.top=r.top+"px";s.width=r.width+"px";s.height=r.height+"px";s.margin="0";s.boxSizing="border-box";
  s.zIndex="2147483645";s.pointerEvents="none";s.transition="none";s.translate="0px 0px";s.willChange="translate";if(clear)s.background="var(--j-bg)";
  var r2=b.getBoundingClientRect();if(Math.abs(r2.left-r.left)>0.5||Math.abs(r2.top-r.top)>0.5){s.left=(2*r.left-r2.left)+"px";s.top=(2*r.top-r2.top)+"px"}
  requestAnimationFrame(function(){if(drag!==d||d.ending)return;s.transition="scale .16s "+EASE+",box-shadow .16s "+EASE;s.scale=reduced.matches?"1":"1.02";s.boxShadow="var(--j-lift)"});
  measure();tick()}
function measure(){var d=drag,sx=scrollX,sy=scrollY,cs=D.querySelectorAll(BOXES),i,j;d.cs=[];d.items=[];
  for(i=0;i<cs.length;i++){var c=cs[i];if(d.box.contains(c))continue;var r=c.getBoundingClientRect(),depth=0;
    for(var p=c.parentElement;p;p=p.parentElement)depth++;
    var cc={el:c,l:r.left+sx,t:r.top+sy,r:r.right+sx,b:r.bottom+sy,depth:depth,items:[]},k=c.children;
    for(j=0;j<k.length;j++){var el=k[j];if(el===d.box||(el!==d.ph&&!el.hasAttribute("data-j-box")))continue;
      var q=el.getBoundingClientRect(),it={el:el,l:q.left+sx,t:q.top+sy,r:q.right+sx,b:q.bottom+sy,ph:el===d.ph};cc.items.push(it);if(!it.ph)d.items.push(el)}
    d.cs.push(cc)}}
function sib(el,dir){var d=drag;for(var n=dir>0?el.nextElementSibling:el.previousElementSibling;n;n=dir>0?n.nextElementSibling:n.previousElementSibling)if(n!==d.box&&n!==d.ph&&n.hasAttribute("data-j-box"))return n;return null}
function frameMove(){var d=drag;d.box.style.translate=(d.x-d.sx)+"px "+(d.y-d.sy)+"px";at(H.grip,d.gx+d.x-d.sx,d.gy+d.y-d.sy);
  var vh=innerHeight,edge=Math.min(60,vh/6),v=0;
  if(d.y<edge)v=-(edge-d.y)/edge*18;else if(d.y>vh-edge)v=(d.y-vh+edge)/edge*18;
  // Near the top or bottom edge the page scrolls under it, on every frame while it is held there.
  if(v&&(v<0?scrollY>0:scrollY+vh<D.documentElement.scrollHeight)){try{scrollBy({top:v,behavior:"instant"})}catch(e){scrollBy(0,v)}tick()}
  hit()}
function hit(){var d=drag,px=d.x+scrollX,py=d.y+scrollY,best=null,i;
  for(i=0;i<d.cs.length;i++){var c=d.cs[i];if(px>=c.l&&px<=c.r&&py>=c.t&&py<=c.b&&(!best||c.depth>best.depth))best=c}
  if(!best)return;
  var on=null,near=null,nd=Infinity,cw=best.r-best.l;
  for(i=0;i<best.items.length;i++){var it=best.items[i];
    if(px>=it.l&&px<=it.r&&py>=it.t&&py<=it.b){on=it;break}
    var dx=px<it.l?it.l-px:px>it.r?px-it.r:0,dy=py<it.t?it.t-py:py>it.b?py-it.b:0;if(dx*dx+dy*dy<nd){nd=dx*dx+dy*dy;near=it}}
  var it2=on||near;
  if(!it2){if(d.ph.parentNode!==best.el)move(best.el,null);return}
  if(it2.ph)return;
  var alone=(it2.r-it2.l)>=cw*0.85,after=on?(alone?py>(it2.t+it2.b)/2:px>(it2.l+it2.r)/2):(py>it2.b?true:py<it2.t?false:px>(it2.l+it2.r)/2);
  if(after?sib(d.ph,-1)===it2.el&&d.ph.parentNode===best.el:sib(d.ph,1)===it2.el&&d.ph.parentNode===best.el)return;
  move(best.el,after?it2.el.nextSibling:it2.el)}
function move(c,ref){var d=drag,els=d.items,before=rects(els);
  snap(c);c.insertBefore(d.ph,ref);d.moved=true;
  if(d.box.getAttribute("data-j-w"))gapVar(c);
  still(els);measure();glide(els,before,150)}
function dropMove(cancel){var d=drag,b=d.box,s=b.style;kit.classList.remove("on");
  if(cancel&&b.parentNode&&(sib(d.ph,1)!==sib(b,1)||d.ph.parentNode!==b.parentNode)){move(b.parentNode,b);d.moved=false}
  var t=d.ph.getBoundingClientRect(),ms=reduced.matches?0:180;
  s.transition=ms?["translate","scale","box-shadow","width","height"].map(function(p){return p+" "+ms+"ms "+EASE}).join(","):"none";
  s.translate=(t.left-d.r.left)+"px "+(t.top-d.r.top)+"px";s.scale="1";s.boxShadow=d.shadow==="none"?"0 0 0 0 transparent":d.shadow;
  if(Math.abs(t.width-d.r.width)>0.5)s.width=t.width+"px";
  if(Math.abs(t.height-d.r.height)>0.5)s.height=t.height+"px";
  setTimeout(settle,ms?ms+10:0)}
function settle(){var d=drag;if(!d)return;var b=d.box,ph=d.ph,c=ph.parentNode;
  if(c&&b.isConnected){if(ph.nextSibling!==b&&b.nextSibling!==ph)put(c,b,ph);c.removeChild(ph)}else if(c)c.removeChild(ph);
  b.style.cssText=d.css;if(b.getAttribute("data-j-w"))gapVar(c);b.scrollTop=d.scroll;
  if(d.moved&&c){touched[keyOf(d.c0)]=1;touched[keyOf(c)]=1;save()}
  done()}

// Resizing: the width snaps to a fraction of the row (a dashed outline follows the pointer), the height follows it.
function beginSize(){var d=drag,b=d.box,c=b.parentElement,r=b.getBoundingClientRect(),cs=getComputedStyle(c);
  d.r=r;d.w0=d.w=b.getAttribute("data-j-w")||"1";d.hh0=b.hasAttribute("data-j-h")?b.style.height:"";d.hh=0;
  if(d.kind==="wide"){d.inner=c.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);d.gap=gapOf(c);gapVar(c);d.items=allBoxes(b);
    H.ghost.style.display="block";H.badge.style.display="block"}
  tick()}
function frameWide(){var d=drag,b=d.box,px=Math.max(48,Math.min(d.inner,d.r.width+d.x-d.sx)),w=snapWidth(px,d.inner,d.gap);
  at(H.ghost,d.r.left,d.r.top);H.ghost.style.width=px+"px";H.ghost.style.height=d.r.height+"px";
  H.badge.textContent=w==="1"?"Full width":w;at(H.badge,Math.min(d.x+14,innerWidth-90),Math.max(4,d.y-30));
  at(H.wide,d.r.left+px-H.wide.offsetWidth/2,d.r.top+d.r.height*spots.w-H.wide.offsetHeight/2);
  if(w!==d.w){d.w=w;var before=rects(d.items);setW(b,w);still(d.items);glide(d.items,before,140)}}
function frameTall(){var d=drag,b=d.box,h=Math.round(Math.max(48,Math.min(8000,d.r.height+d.y-d.sy)));
  if(h!==d.hh){d.hh=h;setH(b,h)}
  at(H.tall,d.r.left+d.r.width*spots.t-H.tall.offsetWidth/2,d.r.top+h-H.tall.offsetHeight/2)}
function endSize(cancel){var d=drag,b=d.box,changed;
  H.ghost.style.display=H.badge.style.display="none";
  if(d.kind==="wide"){if(cancel)setW(b,d.w0);changed=!cancel&&d.w!==d.w0}
  else{if(cancel){if(d.hh0){b.style.height=d.hh0}else setH(b,0)}changed=!cancel&&d.hh>0}
  if(changed)save();done()}
function reset1(kind){var b=shown;if(!b||drag)return;
  if(kind==="wide"&&b.hasAttribute("data-j-w")){var els=allBoxes(b),before=rects(els);setW(b,null);still(els);glide(els,before,160);save()}
  else if(kind==="tall"&&b.hasAttribute("data-j-h")){setH(b,null);save()}
  place(true)}

// ---- What the page may call: journal.box.
function scrollTo(r){var top=0;if(r.bottom>innerHeight-16)top=Math.min(r.bottom-innerHeight+24,r.top-16);else if(r.top<0)top=r.top-16;
  if(top)try{scrollBy({top:top,behavior:reduced.matches?"auto":"smooth"})}catch(e){scrollBy(0,top)}}
function grow(box,from){return new Promise(function(resolve){
  if(!box||box.nodeType!==1||!box.isConnected){resolve();return}
  var id=idOf(box),s=layout&&layout.size&&id&&layout.size[id];if(s&&isBox(box)){setW(box,s.w);setH(box,s.h)}
  var els=allBoxes(box),disp=box.style.display;box.style.display="none";var before=rects(els);box.style.display=disp;
  var to=box.getBoundingClientRect();glide(els,before,220);
  var f=from&&from.getBoundingClientRect?from.getBoundingClientRect():null;
  scrollTo(to);
  if(reduced.matches||!box.animate||!to.width||!to.height){resolve();return}
  var o=box.style.transformOrigin,a;box.style.transformOrigin="0 0";box.__jgrow=true;if(shown===box)show(null);
  var start=f&&(f.width||f.height)?{translate:(f.left-to.left)+"px "+(f.top-to.top)+"px",scale:Math.max(0.04,f.width/to.width)+" "+Math.max(0.04,f.height/to.height),opacity:0.2}
    :{translate:"0px -6px",scale:"0.98 0.98",opacity:0};
  try{a=box.animate([start,{translate:"0px 0px",scale:"1 1",opacity:1}],{duration:220,easing:"cubic-bezier(.16,.84,.3,1)"})}catch(e){box.style.transformOrigin=o;resolve();return}
  a.onfinish=a.oncancel=function(){box.style.transformOrigin=o;box.__jgrow=false;resolve()}})}
function close(box){return new Promise(function(resolve){
  if(!box||box.nodeType!==1||!box.parentNode){resolve();return}
  if(shown===box||(shown&&box.contains(shown)))show(null);
  function gone(){var els=allBoxes(box),before=rects(els);if(box.parentNode)box.parentNode.removeChild(box);glide(els,before,200);resolve()}
  if(reduced.matches||!box.animate){gone();return}
  try{var a=box.animate([{opacity:1,scale:"1"},{opacity:0,scale:"0.97"}],{duration:140,easing:"ease-in",fill:"forwards"});a.onfinish=a.oncancel=gone}catch(e){gone()}})}
function reset(){var els=allBoxes(null),before=rects(els),map=boxMap(),cs=D.querySelectorAll(BOXES),i;
  clearTimeout(saveTimer);layout=null;touched={};moved=true;if(watcher){watcher.disconnect();watcher=null}
  for(i=0;i<cs.length;i++){var ids=original[keyOf(cs[i])];if(ids)applyOrder(cs[i],ids,map)}
  for(var id in map){setW(map[id],null);setH(map[id],null)}
  var all=D.querySelectorAll(BOX);for(i=0;i<all.length;i++){if(all[i].hasAttribute("data-j-w"))all[i].removeAttribute("data-j-w");if(all[i].hasAttribute("data-j-h"))setH(all[i],null)}
  still(els);glide(els,before,200);send({type:"layout.set",layout:null});if(shown)place(true)}

// ---- Start: the saved arrangement before the first paint when the boxes are there, then as they come.
D.addEventListener("pointerover",function(e){if(drag)return;var t=e.target;
  if(kit&&kit.contains(t)){clearTimeout(hideT);return}
  var b=t&&t.nodeType===1?boxAround(t):null;
  // A box growing out of a button passes under the pointer on its way: its handles wait until it has landed.
  while(b&&b.__jgrow)b=b.parentElement?boxAround(b.parentElement):null;
  if(b)show(b);else if(shown)hideSoon()},{passive:true,capture:true});
D.addEventListener("pointerout",function(e){if(!e.relatedTarget&&shown&&!drag)hideSoon()},{passive:true});
function start(lay){if(!lay||typeof lay!=="object")return;layout=lay;whenParsed(function(){if(moved)return;applyLayout(layout);watch()})}
start(INITIAL);
return {
  api:{grow:grow,close:close,reset:reset},
  ready:function(lay){if(moved||!lay||typeof lay!=="object")return;if(JSON.stringify(lay)===JSON.stringify(layout))return;start(lay)}
};`;
