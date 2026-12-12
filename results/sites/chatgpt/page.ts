// The fake ChatGPT's one page (home at /, a chat at /c/<id>) and the script that makes it behave as the real web app
// does: the composer, the model picker, sending, the streamed answer with its Stop button, then the finished turn.
// Markup names follow the real page as seen (Dec 11 2026): aria labels, data-testid and data-* attributes, texts.
import { RENDER_JS } from '../pack/render-js';
import { esc } from '../site';
import type { ChatGptChat, ChatGptState } from './index';
import { SKIN_CSS, avatar, chatgptSkin, fill } from './skin';

const safe = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

const STYLE = `
*{box-sizing:border-box}
html,body{margin:0;height:100%;font-family:ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,Arial,sans-serif;font-size:16px;color:#0d0d0d;background:#fff}
@media (prefers-color-scheme: dark){html,body{background:#212121;color:#ececec}#stage-sidebar{background:#181818!important}.composer{background:#303030!important;border-color:#3a3a3a!important}.menu{background:#353535!important;color:#ececec}}
.app{display:flex;height:100%}
#stage-sidebar{width:260px;flex:none;background:#f9f9f9;display:flex;flex-direction:column;padding:8px;gap:2px;overflow:auto;font-size:14px}
#stage-sidebar a,#stage-sidebar button{display:block;padding:8px 10px;border-radius:8px;color:inherit;text-decoration:none;background:none;border:0;text-align:left;font-size:14px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#stage-sidebar a:hover,#stage-sidebar button:hover,#stage-sidebar a[data-active]{background:rgba(0,0,0,.06)}
#stage-sidebar h2{font-size:12px;color:#8f8f8f;font-weight:500;margin:14px 10px 4px}
#stage-sidebar .profile{margin-top:auto;display:flex;flex-direction:column}
#stage-sidebar .profile small{color:#8f8f8f}
.page-header{height:52px;display:flex;align-items:center;padding:0 12px;gap:8px}
.page-header button{border:0;background:none;font-size:18px;padding:6px 10px;border-radius:8px;cursor:pointer;color:inherit}
.page-header button:hover{background:rgba(0,0,0,.06)}
main{flex:1;display:flex;flex-direction:column;min-width:0;position:relative}
#thread{flex:1;overflow:auto}
.turns{max-width:768px;margin:0 auto;padding:16px 20px 40px}
.greeting{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;padding:0 20px}
.greeting h1{font-size:28px;font-weight:400;margin:0}
article[data-turn]{padding:12px 0}
article h4{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
[data-user-message-bubble]{margin-left:auto;max-width:70%;width:fit-content;background:#f4f4f4;border-radius:18px;padding:10px 16px;white-space:pre-wrap;word-break:break-word}
@media (prefers-color-scheme: dark){[data-user-message-bubble]{background:#303030}}
.markdown{line-height:1.6}.markdown p{margin:0 0 12px}.markdown pre{background:#f4f4f4;padding:12px;border-radius:8px;overflow:auto;white-space:pre-wrap;font-size:13px}
@media (prefers-color-scheme: dark){.markdown pre{background:#171717}}
.turn-actions{display:flex;gap:2px;margin-top:4px}
.turn-actions button{border:0;background:none;color:#8f8f8f;padding:6px;border-radius:8px;cursor:pointer;font-size:14px}
.error-box{border:1px solid #ef4444;color:#b91c1c;background:rgba(239,68,68,.08);border-radius:10px;padding:10px 14px;display:flex;gap:12px;align-items:center;justify-content:space-between}
.error-box button{border:1px solid #d4d4d4;background:#fff;border-radius:999px;padding:6px 12px;cursor:pointer}
.composer-wrap{max-width:768px;width:100%;margin:0 auto;padding:0 20px 16px}
.composer{border:1px solid #e5e5e5;border-radius:28px;padding:10px 12px;box-shadow:0 1px 6px rgba(0,0,0,.06);background:#fff;display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"primary primary primary" "leading . trailing";gap:6px}
.composer .primary{grid-area:primary;max-height:200px;overflow:auto;padding:4px 8px}
.ProseMirror{outline:none;min-height:24px;white-space:pre-wrap;word-break:break-word}
.ProseMirror p{margin:0}
.ProseMirror.is-empty::before{content:attr(data-placeholder);color:#8f8f8f;pointer-events:none;position:absolute}
.composer .leading{grid-area:leading;display:flex;gap:4px}
.composer .trailing{grid-area:trailing;display:flex;gap:6px;align-items:center}
.composer button{border:0;background:none;border-radius:999px;cursor:pointer;color:inherit;padding:6px 10px;font-size:14px}
.composer button:hover{background:rgba(0,0,0,.06)}
.composer [data-testid=send-button],.composer [data-testid=stop-button],.composer [aria-label="Start Voice"]{background:#0d0d0d;color:#fff;width:36px;height:36px;padding:0}
@media (prefers-color-scheme: dark){.composer [data-testid=send-button],.composer [data-testid=stop-button],.composer [aria-label="Start Voice"]{background:#fff;color:#0d0d0d}}
.composer [data-testid=send-button]:disabled{opacity:.3;cursor:default}
.disclaimer{text-align:center;color:#8f8f8f;font-size:12px;padding-top:8px}
.menu{position:absolute;background:#fff;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,.16);padding:6px;min-width:260px;z-index:50;font-size:14px}
.menu [role^=menuitem]{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 12px;border-radius:10px;cursor:pointer}
.menu [role^=menuitem]:hover,.menu [role^=menuitem][data-highlighted]{background:rgba(0,0,0,.06)}
.menu small{display:block;color:#8f8f8f;font-size:12px}
.menu .slider{display:flex;align-items:center;gap:8px;padding:10px 12px}
.menu input[type=range]{flex:1}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.dialog-bg{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:60}
.dialog{background:#fff;color:#0d0d0d;border-radius:16px;padding:24px;width:380px;text-align:center}
.dialog a{display:inline-block;background:#0d0d0d;color:#fff;border-radius:999px;padding:10px 18px;text-decoration:none;margin-top:12px}
`;

/** The page: the home page's greeting with a new chat, or a chat's turns. */
export function CHAT_PAGE(s: ChatGptState, chat: ChatGptChat | null, error?: string): string {
  const boot = {
    signedIn: s.signedIn, user: s.user, models: s.models, model: chat?.model ?? s.model, effort: s.effort,
    chat: chat ? { id: chat.id, title: chat.title, turns: chat.turns } : null, draft: chat ? '' : (s.draft ?? ''), delayMs: s.delayMs ?? 2500, error: error ?? null,
    recents: s.conversations.map((c) => ({ id: c.id, title: c.title, pinned: !!c.pinned })),
  };
  const skin = chatgptSkin();
  if (skin) {
    // In the real page's clothes: its head, and the parts the script below fills.
    return fill(skin.page, {
      title: chat ? chat.title : 'ChatGPT',
      app: `<div class="results-app"><div id="stage-sidebar-mount"></div>
<main id="main"><div id="page-header"></div><div id="thread"></div><div class="composer-wrap" id="composer-wrap"></div></main></div>
<div id="menus"></div><style>${SKIN_CSS}</style>
<script>window.RESULTS_SKIN=${safe({ ...skin.parts, avatar: avatar(s.user.name) })}</script>${SCRIPT(boot)}`,
    });
  }
  return `<!doctype html><html lang="en-US" data-build="results"><head><meta charset="utf-8"><title>${esc(chat ? chat.title : 'ChatGPT')}</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${STYLE}</style></head>
<body><div class="app">
<nav id="stage-sidebar" aria-label="Chat history"></nav>
<main id="main"><div class="page-header" id="page-header"></div><div id="thread"></div>
<div class="composer-wrap" id="composer-wrap"></div></main></div>
<div id="menus"></div>
${SCRIPT(boot)}</body></html>`;
}

/** The page's script: the same with or without the pack (T, the pack's parts, when it is there). */
const SCRIPT = (boot: object) => `<script type="application/json" id="boot">${safe(boot)}</script>
<script>
(function () {
${RENDER_JS}
  var B = JSON.parse(document.getElementById('boot').textContent);
  var S = { chat: B.chat, model: B.model, effort: B.effort, recents: B.recents, streaming: null, menu: null, list: false };
  var EFFORTS = ['low', 'medium', 'high'];
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function uuid() { return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return (Math.random() * 16 | 0).toString(16); }); }
  function modelOf(slug) { return B.models.filter(function (m) { return m.slug === slug; })[0] || B.models[0]; }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function md(text) {
    var out = '', parts = String(text).split(/\`\`\`(\\w*)\\n?/);
    for (var i = 0; i < parts.length; i++) {
      if (i % 4 === 0) out += parts[i].split(/\\n{2,}/).filter(function (p) { return p.trim(); }).map(function (p) { return '<p>' + esc(p).replace(/\\n/g, '<br>') + '</p>'; }).join('');
      else if (i % 4 === 2) out += '<pre><code>' + esc(parts[i].replace(/\\n$/, '')) + '</code></pre>';
    }
    return out;
  }

  // ---------------------------------------------------------------- the sidebar
  function sidebar() {
    var active = S.chat && S.chat.id;
    if (T) {
      var row = function (c) { return { href: '/c/' + c.id, title: c.title, active: c.id === active ? 'true' : '' }; };
      var mount = document.getElementById('stage-sidebar-mount');
      var pins = S.recents.filter(function (c) { return c.pinned; });
      mount.innerHTML = renderT(T.sidebar, { pinned: pins.map(row), hasPinned: pins.length > 0, recents: S.recents.filter(function (c) { return !c.pinned; }).map(row), user: { name: B.user.name, avatar: T.avatar } })
        .replace(/data-results-active="true"/g, 'data-active="" aria-current="page"');
      var aside = mount.querySelector('[data-results=aside]'), rail = mount.querySelector('[data-results=rail]'), panel = mount.querySelector('[data-results=panel]');
      // The sidebar's collapse, as the real one's: the panel gives way to the rail of icons.
      var setOpen = function (open) {
        if (!aside) return;
        aside.style.width = open ? '340px' : '52px';
        if (rail) {
          if (open) rail.setAttribute('inert', ''); else rail.removeAttribute('inert');
          var face = rail.querySelector('[style*=opacity]'); if (face) face.style.opacity = open ? '0' : '1';
          rail.querySelectorAll('[aria-label="Hide sidebar"],[aria-label="Show sidebar"]').forEach(function (b) { b.setAttribute('aria-label', open ? 'Hide sidebar' : 'Show sidebar'); });
          var railNav = rail.querySelector('nav'); if (railNav) railNav.style.setProperty('display', open ? 'none' : '', open ? 'important' : '');
        }
        if (panel) {
          panel.style.opacity = open ? '1' : '0'; if (open) panel.removeAttribute('inert'); else panel.setAttribute('inert', '');
          var body = panel.querySelector(':scope > div'); if (body) body.style.setProperty('display', open ? '' : 'none', open ? '' : 'important');
        }
        mount.querySelectorAll('[aria-label="Hide sidebar"],[aria-label="Show sidebar"]').forEach(function (b) { b.setAttribute('aria-expanded', String(open)); });
      };
      mount.onclick = function (e) {
        var b = e.target.closest('button'); if (!b) return;
        var l = b.getAttribute('aria-label');
        if (l === 'Hide sidebar') setOpen(false); else if (l === 'Show sidebar') setOpen(true);
        else if (b.getAttribute('data-results-href')) location.href = b.getAttribute('data-results-href');
      };
      return;
    }
    var link = function (c) { return '<a href="/c/' + c.id + '" data-history-item' + (c.id === active ? ' data-active aria-current="page"' : '') + '><span dir="auto">' + esc(c.title) + '</span></a>'; };
    var pinned = S.recents.filter(function (c) { return c.pinned; }), rest = S.recents.filter(function (c) { return !c.pinned; });
    document.getElementById('stage-sidebar').innerHTML =
      '<a href="/" data-testid="create-new-chat-button" aria-label="New chat">New chat</a><button type="button" aria-label="Search chats">Search chats</button>' +
      (pinned.length ? '<h2>Pinned</h2>' + pinned.map(link).join('') : '') + '<h2>Projects</h2><h2 id="history-heading">Recents</h2><div id="history" aria-labelledby="history-heading">' + rest.map(link).join('') + '</div>' +
      '<div class="profile"><button type="button" data-testid="accounts-profile-button" aria-label="Open profile menu">' + esc(B.user.name) + '<small>' + esc(B.user.plan) + '</small></button></div>';
  }
  function header() {
    if (T) { document.getElementById('page-header').innerHTML = renderT(S.chat ? T.headerChat : T.headerHome, { title: S.chat ? S.chat.title : '' }); return; }
    document.getElementById('page-header').innerHTML = '<button type="button" aria-label="Switch mode, current mode: ChatGPT" aria-haspopup="menu">ChatGPT &#8964;</button>' +
      '<div style="margin-left:auto;display:flex;gap:4px">' + (S.chat ? '<button type="button" aria-label="Share" data-testid="share-chat-button">Share</button>' : '') +
      '<button type="button" aria-label="Open conversation options" data-testid="conversation-options-button">&#8943;</button></div>';
  }

  // ---------------------------------------------------------------- the turns
  function turnHtml(t, i) {
    if (T) {
      var open = '<article data-turn="' + t.role + '" data-testid="conversation-turn-' + (i + 1) + '" data-turn-key="' + t.id + '">';
      if (t.role === 'user') return open + renderT(T.user, { id: t.id, text: t.text }) + '</article>';
      var inner = t.error ? '<div class="error-box" role="alert"><span>' + esc(t.text) + '</span><button type="button" data-act="retry">Retry</button></div>' : md(t.text);
      return open + renderT(T.answer, { id: t.id, model: t.model || S.model, streamClass: t.streaming ? 'result-streaming' : '', body: inner, done: !t.streaming && !t.error })
        .replace('data-results-final=""', t.streaming ? '' : 'data-final-response="true"') + (t.streaming || t.error ? '' : T.actions) + '</article>';
    }
    if (t.role === 'user') return '<article data-turn="user" data-testid="conversation-turn-' + (i + 1) + '" data-turn-key="' + t.id + '"><h4 data-conversation-role="user">You said:</h4>' +
      '<div data-message-author-role="user" data-message-id="' + t.id + '"><div data-user-message-bubble="true">' + esc(t.text) + '</div></div>' +
      '<div class="turn-actions" style="justify-content:flex-end"><button type="button" aria-label="Copy message" data-testid="copy-turn-action-button">&#10697;</button><button type="button" aria-label="Edit message">&#9998;</button></div></article>';
    var body = t.error ? '<div class="error-box" role="alert"><span>' + esc(t.text) + '</span><button type="button" data-act="retry">Retry</button></div>'
      : t.streaming ? '<div class="markdown prose result-streaming" data-response-body="' + t.id + '">' + md(t.text) + '</div>'
      : '<div class="markdown prose" data-response-body="' + t.id + '">' + md(t.text) + '</div>';
    return '<article data-turn="assistant" data-testid="conversation-turn-' + (i + 1) + '" data-turn-key="' + t.id + '"><h4 data-conversation-role="assistant">ChatGPT said:</h4>' +
      '<div data-message-author-role="assistant" data-message-id="' + t.id + '" data-message-model-slug="' + esc(t.model || S.model) + '"' + (t.streaming ? '' : ' data-final-response="true"') + ' data-chatgpt-assistant-response="true">' + body + '</div>' +
      (t.streaming || t.error ? '' : '<div class="turn-actions"><button type="button" aria-label="Copy" data-testid="copy-turn-action-button">&#10697;</button><button type="button" aria-label="Good response">&#128077;</button>' +
        '<button type="button" aria-label="Bad response">&#128078;</button><button type="button" aria-label="Read aloud">&#128266;</button><button type="button" aria-label="Share">&#8682;</button><button type="button" aria-label="More actions">&#8943;</button></div>') + '</article>';
  }
  function thread() {
    var el = document.getElementById('thread');
    if (B.error) { el.innerHTML = '<div class="greeting"><h1>' + esc(B.error) + '</h1></div>'; return; }
    document.getElementById('main').classList.toggle('results-home', !!T && !S.chat);
    if (!S.chat) { el.innerHTML = T ? renderT(T.greeting, {}) : '<div class="greeting"><h1>How can I help, ' + esc(B.user.name.split(' ')[0]) + '?</h1></div>'; return; }
    el.innerHTML = '<div class="turns" role="presentation">' + S.chat.turns.map(turnHtml).join('') + '</div>';
    el.scrollTop = el.scrollHeight;
  }

  // ---------------------------------------------------------------- the composer
  var editor;
  function composer() {
    var m = modelOf(S.model);
    if (T) {
      document.getElementById('composer-wrap').innerHTML = renderT(T.composer, { effort: S.effort, menuOpen: String(S.menu === 'model'),
        pickerLabel: '<span data-model-selection-label="' + esc(m.slug) + '">' + esc(m.short) + '</span> ' + cap(S.effort) }) +
        '<div class="disclaimer">ChatGPT can make mistakes. Check important info.</div>';
    } else document.getElementById('composer-wrap').innerHTML = '<form class="composer" data-type="unified-composer" data-chatgpt-composer="true" data-testid="composer">' +
      '<div class="primary"><div contenteditable="true" translate="no" class="ProseMirror" id="prompt-editor" role="textbox" aria-label="Ask ChatGPT" aria-multiline="true" data-placeholder="Ask anything"><p><br class="ProseMirror-trailingBreak"></p></div></div>' +
      '<div class="leading"><button type="button" aria-label="Add files and more" data-testid="composer-plus-btn">+</button></div>' +
      '<div class="trailing"><button type="button" aria-label="Select ChatGPT model" data-testid="model-switcher-dropdown-button" data-composer-navigation-target="reasoning" data-selected-reasoning-effort="' + S.effort + '" aria-haspopup="menu" aria-expanded="' + (S.menu === 'model') + '" id="model-picker">' +
      '<span data-model-selection-label="' + esc(m.slug) + '">' + esc(m.short) + '</span> <span>' + cap(S.effort) + '</span> &#8964;</button>' +
      '<button type="button" aria-label="Dictate">&#127908;</button><span id="send-slot"></span></div></form>' +
      '<div class="disclaimer">ChatGPT can make mistakes. Check important info.</div>';
    editor = document.getElementById('prompt-editor');
    editor.addEventListener('input', sync);
    // As ProseMirror does: a paste's plain text goes in as paragraphs at the caret (an empty editor is replaced).
    editor.addEventListener('paste', function (e) {
      var text = e.clipboardData && e.clipboardData.getData('text/plain'); if (!text) return;
      e.preventDefault();
      var html = text.split(/\\r?\\n+/).map(function (line) { return '<p>' + (esc(line) || '<br>') + '</p>'; }).join('');
      if (!promptText().trim()) editor.innerHTML = html; else editor.insertAdjacentHTML('beforeend', html);
      sync();
    });
    editor.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
    document.querySelector('#composer-wrap form').addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    document.getElementById('model-picker').onclick = function (e) { e.stopPropagation(); S.menu = S.menu === 'model' ? null : 'model'; S.list = false; menus(); composerButtons(); };
    if (B.draft) { editor.innerHTML = '<p>' + esc(B.draft) + '</p>'; B.draft = ''; }
    sync();
  }
  function promptText() {
    var ps = editor.querySelectorAll('p');
    var text = ps.length ? Array.prototype.map.call(ps, function (p) { return p.innerText.replace(/\\n$/, ''); }).join('\\n') : editor.innerText;
    return text.replace(/\\u00a0/g, ' ');
  }
  function sync() {
    var empty = !promptText().trim();
    editor.classList.toggle('is-empty', empty);
    composerButtons();
  }
  function composerButtons() {
    var slot = document.getElementById('send-slot'); if (!slot) return;
    var p = document.getElementById('model-picker'); if (p) p.setAttribute('aria-expanded', String(S.menu === 'model'));
    var empty = !promptText().trim();
    if (T) {
      var kind = S.streaming ? ['Stop streaming', 'stop-button', 'stop', 'button', '&#9632;'] : ['Send', 'send-button', 'composer-submit-button', 'submit', ''];
      if (empty && !S.streaming) slot.innerHTML = T.voice; else slot.innerHTML = renderT(T.send, { label: kind[0], testid: kind[1], bid: kind[2], type: kind[3], arrow: !kind[4], glyph: kind[4] ? '<span class="results-glyph">' + kind[4] + '</span>' : '' });
    } else slot.innerHTML = S.streaming ? '<button type="button" aria-label="Stop streaming" data-testid="stop-button" id="stop">&#9632;</button>'
      : empty ? '<button type="button" aria-label="Start Voice" data-testid="composer-speech-button">&#9679;</button>'
      : '<button type="submit" aria-label="Send" data-testid="send-button" id="composer-submit-button">&#8593;</button>';
    var stop = document.getElementById('stop'); if (stop) stop.onclick = function () { if (S.streaming) S.streaming.stop(); };
  }

  // ---------------------------------------------------------------- the model picker
  function menus() {
    var box = document.getElementById('menus');
    if (S.menu !== 'model') { box.innerHTML = ''; return; }
    var r = document.getElementById('model-picker').getBoundingClientRect();
    var level = EFFORTS.indexOf(S.effort);
    var inner = S.list
      ? '<div data-model-picker-list="true">' + B.models.map(function (m) { return '<div role="menuitemradio" tabindex="-1" aria-checked="' + (m.slug === S.model) + '"' + (m.slug === S.model ? ' data-model-selected="true"' : '') +
          ' data-testid="model-switcher-' + esc(m.slug) + '" data-slug="' + esc(m.slug) + '"><span>' + esc(m.label) + (m.note ? '<small>' + esc(m.note) + '</small>' : '') + '</span>' + (m.slug === S.model ? '&#10003;' : '') + '</div>'; }).join('') + '</div>'
      : '<div role="menuitem" tabindex="-1" data-act="list"><span>Select model</span><span>' + esc(modelOf(S.model).label) + ' &#8250;</span></div>' +
        '<div role="menuitem" tabindex="-1" aria-label="Power" class="slider"><span>Power</span><input type="range" min="0" max="2" step="1" value="' + level + '" role="slider" aria-valuemin="0" aria-valuemax="2" aria-valuenow="' + level + '" aria-valuetext="' + cap(S.effort) + '" aria-label="Power">' +
        '<span role="status">' + cap(S.effort) + ', ' + (level + 1) + ' of 3.</span></div><div class="sr-only">Use Left and Right arrow keys to adjust power</div>';
    box.innerHTML = '<div class="menu" role="menu" aria-orientation="vertical" data-radix-menu-content data-state="open" style="left:' + Math.max(8, r.right - 300) + 'px;bottom:' + (innerHeight - r.top + 8) + 'px">' + inner + '</div>';
    var range = box.querySelector('input[type=range]');
    if (range) range.oninput = function () { S.effort = EFFORTS[Number(range.value)]; menus(); composer(); };
    box.querySelectorAll('[data-slug]').forEach(function (el) { el.onclick = function () { S.model = el.getAttribute('data-slug'); S.menu = null; menus(); keep(composer); }; });
    var list = box.querySelector('[data-act=list]'); if (list) list.onclick = function (e) { e.stopPropagation(); S.list = true; menus(); };
  }
  function keep(fn) { var html = editor ? editor.innerHTML : null; fn(); if (html !== null) { editor.innerHTML = html; sync(); } }
  document.addEventListener('click', function (e) { if (S.menu && !e.target.closest('.menu') && !e.target.closest('#model-picker')) { S.menu = null; menus(); composerButtons(); } });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.menu) { S.menu = null; menus(); composerButtons(); } });

  // ---------------------------------------------------------------- sending
  function signedOut() {
    var bg = document.createElement('div'); bg.className = 'dialog-bg';
    bg.innerHTML = '<div class="dialog" role="dialog" aria-modal="true"><h2>Your session has expired</h2><p>Please log in again to continue using the app.</p><a href="https://auth.openai.com/log-in">Log in</a></div>';
    document.body.appendChild(bg);
  }
  function submit(retryText) {
    if (S.streaming) return;
    var text = retryText != null ? retryText : promptText();
    if (!text.trim()) return;
    if (!B.signedIn) { signedOut(); return; }
    var isNew = !S.chat;
    var userTurn = { role: 'user', text: text, id: uuid() };
    if (!S.chat) S.chat = { id: null, title: 'New chat', turns: [] };
    var parent = S.chat.turns.length ? S.chat.turns[S.chat.turns.length - 1].id : 'client-created-root';
    S.chat.turns.push(userTurn);
    var answer = { role: 'assistant', text: '', id: uuid(), streaming: true, model: S.model };
    S.chat.turns.push(answer);
    if (retryText == null) { editor.innerHTML = '<p><br class="ProseMirror-trailingBreak"></p>'; }
    var stopped = false, timer = null;
    S.streaming = { stop: function () { stopped = true; clearInterval(timer); finish(); } };
    thread(); composerButtons();
    var body = { action: 'next', messages: [{ id: userTurn.id, author: { role: 'user' }, create_time: Date.now() / 1000, content: { content_type: 'text', parts: [text] }, metadata: {} }],
      parent_message_id: parent, model: S.model, thinking_effort: S.effort, timezone_offset_min: new Date().getTimezoneOffset(), history_and_training_disabled: false,
      conversation_mode: { kind: 'primary_assistant' }, force_paragen: false, supports_buffering: true };
    if (S.chat.id) body.conversation_id = S.chat.id;
    function finish() {
      answer.streaming = false; S.streaming = null;
      thread(); composerButtons();
    }
    fetch('/backend-api/f/conversation', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(body) })
      .then(function (r) {
        if (r.status === 401) { S.chat.turns.splice(-2, 2); if (!S.chat.turns.length) S.chat = null; S.streaming = null; thread(); composerButtons(); signedOut(); throw null; }
        if (!r.ok) throw new Error('bad');
        return r.text();
      })
      .then(function (raw) {
        var full = '', failed = null, id = null;
        raw.split('\\n\\n').forEach(function (chunk) {
          var line = chunk.replace(/^data: /, ''); if (!line || line === '[DONE]') return;
          try { var ev = JSON.parse(line); } catch (e) { return; }
          if (ev.conversation_id) id = ev.conversation_id;
          if (ev.message) { full = ev.message.content.parts.join(''); answer.id = ev.message.id; }
          if (ev.error) failed = ev.error;
          if (ev.type === 'title_generation') S.chat.title = ev.title;
        });
        if (id && !S.chat.id) {
          S.chat.id = id; S.recents.unshift({ id: id, title: S.chat.title, pinned: false });
          try { history.pushState(null, '', '/c/' + id); } catch (e) {}
        }
        document.title = S.chat.title; sidebar(); header();
        var started = Date.now(), total = Math.max(300, B.delayMs);
        if (failed) {
          timer = setTimeout(function () { if (stopped) return; answer.text = failed; answer.error = true; answer.retry = text; finish(); }, Math.min(total, 1200));
          return;
        }
        timer = setInterval(function () {
          if (stopped) return;
          var part = Math.min(1, (Date.now() - started) / total);
          answer.text = full.slice(0, Math.floor(full.length * part));
          var body = document.querySelector('[data-response-body="' + answer.id + '"]') || document.querySelector('.result-streaming');
          if (body) { body.setAttribute('data-response-body', answer.id); body.innerHTML = md(answer.text); }
          else thread();
          if (part >= 1) { clearInterval(timer); finish(); }
        }, 120);
      })
      .catch(function (e) {
        if (e === null) return;
        answer.text = 'Something went wrong while generating the response. If this issue persists please contact us through our help center at help.openai.com.'; answer.error = true; answer.retry = text; finish();
      });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act=retry]'); if (!b) return;
    var turns = S.chat.turns, last = turns[turns.length - 1];
    if (!last || !last.error) return;
    var text = last.retry; turns.splice(-2, 2); submit(text);
  });

  sidebar(); header(); thread(); composer();
})();
</script>`;
