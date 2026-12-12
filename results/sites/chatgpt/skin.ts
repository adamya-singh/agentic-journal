// The fake ChatGPT in the real one's clothes: the parts of its site pack (results/sites/pack, cut by ./recipes.ts) and
// where they go. The real web app draws itself, and so does the fake's page (./page.ts): its script fills these parts
// in the browser (the sidebar with the chats, the header, the composer, the send button, a turn of his, an answer, the
// home greeting, the voice button, an answer's actions) and keeps all its behaviour. A few rules of its own lay them out (the real layout is the app's own
// code) and draw what the fake models without the real markup: the model picker's menu, an answer's error, the
// session-expired dialog, the sidebar's collapse (its rail and panel swap, as the real one's do).
// Without the pack the page is the plain one in ./page.ts.
import { pack, render } from '../pack/index';

const tpl = (kind: string) => pack('chatgpt')?.template(kind) ?? null;

const PARTS = { sidebar: 'gpt-sidebar', headerHome: 'gpt-header-home', headerChat: 'gpt-header-chat', composer: 'gpt-composer', send: 'gpt-send', voice: 'gpt-voice', actions: 'gpt-actions', user: 'gpt-user', answer: 'gpt-answer', greeting: 'gpt-greeting' } as const;

/** The page and the parts its script fills, or null without the pack. */
export function chatgptSkin(): { page: string; parts: Record<keyof typeof PARTS, string> } | null {
  const page = tpl('gpt-page');
  if (!page) return null;
  const parts = {} as Record<keyof typeof PARTS, string>;
  for (const [name, kind] of Object.entries(PARTS) as [keyof typeof PARTS, string][]) {
    const t = tpl(kind);
    if (!t) return null;
    parts[name] = t;
  }
  return { page, parts };
}

export const fill = (template: string, data: object) => render(template, data);

/** His initials drawn as the profile picture (the real one is a picture of them). */
export function avatar(name: string): string {
  const initials = name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toLowerCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="#19c37d"/><text x="32" y="41" font-family="Arial" font-size="26" fill="#fff" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

/** The layout and what the fake draws itself. */
export const SKIN_CSS = `
html,body{height:100%;margin:0}
.results-app{display:flex;height:100%;overflow:hidden}
.results-app > #stage-sidebar-mount{display:flex;flex:none;height:100%}
.results-app > #stage-sidebar-mount > aside{height:100%}
.results-app main#main{flex:1;display:flex;flex-direction:column;min-width:0;position:relative;height:100%}
#page-header{position:relative;flex:none;height:52px}
#page-header > header{position:absolute!important;inset:0 0 auto 0!important;left:0!important;right:0!important;width:auto!important}
#thread{flex:1;overflow:auto}
.results-home #thread{flex:0 0 auto;overflow:visible;padding-top:24vh;width:632px;max-width:100%;margin:0 auto}
.turns{max-width:768px;margin:0 auto;padding:16px 20px 40px;display:flex;flex-direction:column;gap:20px}
.turns h4{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.turns [data-message-author-role=user]{display:flex;justify-content:flex-end}
.composer-wrap{max-width:768px;width:100%;margin:0 auto;padding:0 20px 12px;box-sizing:border-box}
.disclaimer{text-align:center;color:#8f8f8f;font-size:12px;padding-top:8px}
.ProseMirror{outline:none;min-height:24px;white-space:pre-wrap;word-break:break-word}
.ProseMirror.is-empty::before{content:attr(data-placeholder);color:#8f8f8f;pointer-events:none;position:absolute}
.result-streaming > :last-child::after{content:'●';margin-left:4px}
.error-box{border:1px solid #ef4444;color:#b91c1c;background:rgba(239,68,68,.08);border-radius:10px;padding:10px 14px;display:flex;gap:12px;align-items:center;justify-content:space-between}
.error-box button{border:1px solid #d4d4d4;background:#fff;border-radius:999px;padding:6px 12px;cursor:pointer}
.results-glyph{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;font-size:14px}
.menu{position:absolute;background:#fff;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,.16);padding:6px;min-width:260px;z-index:50;font-size:14px;color:#0d0d0d}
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
