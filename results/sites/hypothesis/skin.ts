// The fake Hypothesis in the real one's clothes: the parts of its site pack (results/sites/pack, cut by ./recipes.ts)
// and where they go. The real pages draw themselves, and so do the fake's (./client.ts): its scripts fill these parts
// in the browser (a thread's card, a reply, the editor, the sidebar's frame, the PDF viewer's toolbar, the edge toolbar
// and the floating toolbar) and keep all their behaviour; a few rules of its own keep what the real app does by its
// own code (the window scrolls the thread list, menus, toasts, a collapsed excerpt, the reading's text drawn as text).
// Without the pack every page is the plain one in ./client.ts.
import { pack, render } from '../pack/index';

const tpl = (kind: string) => pack('hypothesis')?.template(kind) ?? null;

/** The sidebar app's page and the parts its script fills, or null without the pack. */
export function sidebarSkin(): { page: string; parts: Record<string, string> } | null {
  const page = tpl('sb-page');
  const names = ['shell', 'item', 'thread', 'article', 'reply', 'child', 'children', 'editor', 'more'] as const;
  const parts: Record<string, string> = {};
  for (const n of names) {
    const t = tpl(`sb-${n}`);
    if (!t) return null;
    parts[n] = t;
  }
  return page ? { page, parts } : null;
}

/** The PDF viewer's page and the client's two shadow parts, or null without the pack. */
export function viaSkin(): { page: string; sidebar: string; adder: string } | null {
  const page = tpl('reading');
  const sidebar = tpl('via-sidebar');
  const adder = tpl('via-adder');
  return page && sidebar && adder ? { page, sidebar, adder } : null;
}

/** A page template filled server-side (the parts the fake fills in the browser travel in `hosts` / `app`). */
export const fill = (template: string, data: object) => render(template, data);

/** The sidebar's own rules where the real app's code does the work. */
export const SIDEBAR_SKIN_CSS = `
html,body,hypothesis-app,#root{height:100%;margin:0}hypothesis-app{display:block}
/* The page scrolls (the fake's list and every reader of it scroll the window); the top bar stays, as the real one's does over its list. */
.js-thread-list-scroll-root{height:auto!important;min-height:100%;overflow:visible!important}
[data-testid=top-bar]{position:fixed!important}
.toasts{position:fixed;top:48px;left:9px;right:9px;z-index:30;list-style:none;margin:0;padding:0}
.toasts li{background:#fff;border:1px solid #d7373a;border-left:28px solid #d7373a;border-radius:3px;padding:10px;margin-bottom:6px;color:#d7373a;font-weight:bold;box-shadow:0 1px 4px rgba(0,0,0,.2)}
.toasts li.ok{border-color:#00a36d;color:#202020}
.menu{position:absolute;right:6px;top:38px;background:#fff;border:1px solid #dbdbdb;box-shadow:0 1px 4px rgba(0,0,0,.2);border-radius:3px;z-index:20;min-width:150px}
.menu [role=menuitem],.menu [role=menuitemradio]{display:block;width:100%;text-align:left;border:0;background:#fff;padding:10px 12px;font-size:14px;color:#202020;cursor:pointer}
.menu [role=menuitem][aria-disabled=true]{color:#737373;cursor:default}
.menu [role=menuitem]:hover:not([aria-disabled=true]),.menu [role=menuitemradio]:hover{background:#f2f2f2}
.publish{position:relative}.publish .menu{top:auto;bottom:42px;left:0;right:auto}
[data-testid=excerpt-container].collapsed{max-height:54px}
.more{border:0;background:none;color:#202020;text-decoration:underline;cursor:pointer;font-size:13px;padding:0;float:right}
.search{margin:0 0 10px}.search input{width:100%;padding:6px;border:1px solid #dbdbdb;border-radius:3px}
.empty{color:#737373;text-align:center;padding:20px}
.dialog-bg{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:40}
.dialog{background:#fff;border-radius:4px;padding:16px;width:320px}.dialog h2{margin:0 0 10px;font-size:16px}.dialog .row{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
.dialog button{padding:8px 12px;border-radius:3px;border:0;cursor:pointer}.dialog .danger{background:#d7373a;color:#fff}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;

/** The viewer's own rules: the reading is drawn as its text (no canvas picture), so the text layer shows. */
export const VIA_SKIN_CSS = `
.pdfViewer .textLayer{opacity:1!important;line-height:1;font-family:Georgia,"Times New Roman",serif}
.pdfViewer .textLayer span{color:#1d1d1d!important;font-size:16px;position:absolute;white-space:pre;cursor:text}
.pdfViewer .textLayer ::selection{background:rgba(0,90,200,.3)}
.pdfViewer .textLayer .endOfContent{display:none}
`;

/** Rules inside the client's shadow roots. */
export const SHELL_SKIN_CSS = '.sidebar-container:not(.sidebar-collapsed) .sidebar-frame{visibility:visible}';
export const ADDER_SKIN_CSS = '.adder[hidden]{display:none!important}.show-part{display:flex;align-items:center}.show-part[hidden]{display:none!important}'
  + '.show-part .divider{border-right:1px solid #dbdbdb;align-self:stretch;margin:6px 0}.show-part button{border:0;background:none;cursor:pointer;color:#595959;padding:10px 8px;display:flex;flex-direction:column;align-items:center;gap:4px;font:12px "Helvetica Neue",Helvetica,Arial,sans-serif}'
  + '.show-part .count{background:#595959;color:#fff;border-radius:2px;padding:1px 4px;font-weight:bold}';
