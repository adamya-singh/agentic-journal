// A fake Overleaf with his two resume projects, as the resume-overleaf skill walks it: the project list, and each
// project's editor (main.tex in a code editor whose lines are `.cm-line`s of a `.cm-content`, saved a moment after an
// edit, "All changes saved" once saved), a Search & Replace panel, Recompile (an unbalanced brace or a missing
// \end{document} fails it, with the error in the logs), the PDF preview, "Download PDF" of the latest successful build
// and "Download as source (.zip)". Every save, compile and download is kept in the state.
// The PDF is the source's text, set plain (see render). The signed-out login page matches the real one (Dec 10 2026);
// the editor was not seen (his session had expired) and follows the resume-overleaf skill's recorded procedure.
import { crc32, deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { pdf } from '../pdf';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';

export const HOST = 'www.overleaf.com';
export const ORIGIN = `https://${HOST}`;

export interface Build { id: string; at: string; ok: boolean; source: string; error?: string; sha256?: string; text?: string }
export interface Project {
  id: string;
  name: string;
  source: string;
  /** Each save of main.tex: when, and the whole text after it. */
  saves: { at: string; source: string }[];
  builds: Build[];
  downloads: { at: string; what: 'pdf' | 'zip'; build?: string }[];
}
export interface OverleafState { signedIn: boolean; projects: Project[]; nextBuild: number }

/** The source's text as its PDF sets it: the document body without commands, one line per line. */
export function render(source: string): string {
  const body = /\\begin\{document\}([\s\S]*)\\end\{document\}/.exec(source)?.[1] ?? '';
  let t = body.replace(/(^|[^\\])%.*$/gm, '$1');
  t = t.replace(/\\(begin|end)\{(itemize|center|document)\}(\[[^\]]*\])?/g, '');
  t = t.replace(/\\section\*?\{([^}]*)\}/g, '\n$1');
  t = t.replace(/\\item\s*/g, '- ');
  t = t.replace(/\\href\{[^}]*\}\{([^}]*)\}/g, '$1');
  t = t.replace(/\\hfill\s*/g, '   ');
  t = t.replace(/\\\\/g, '\n');
  t = t.replace(/\\([&%$#_])/g, '$1');
  t = t.replace(/\$\|\$/g, '|');
  for (let i = 0; i < 4; i++) t = t.replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?\{([^{}]*)\}/g, '$2');
  t = t.replace(/\\[a-zA-Z]+\*?/g, '').replace(/[{}]/g, '').replace(/--/g, '-');
  return t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l, i, all) => l || (i > 0 && all[i - 1])).join('\n').trim();
}

/** Why the source does not compile, or '' when it does. */
function compileError(source: string): string {
  if (!/\\begin\{document\}/.test(source) || !/\\end\{document\}/.test(source)) return 'LaTeX Error: Missing \\begin{document} or \\end{document}.';
  let depth = 0;
  for (const [n, line] of source.split('\n').entries()) {
    for (const c of line.replace(/\\[{}]/g, '').replace(/(^|[^\\])%.*$/, '$1')) {
      if (c === '{') depth++;
      if (c === '}' && --depth < 0) return `main.tex, line ${n + 1}: Extra }, or forgotten $.`;
    }
  }
  return depth ? 'main.tex: Runaway argument? File ended while scanning use of a command (missing }).' : '';
}

/** A ZIP archive of the given files (deflated). */
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf-8');
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26); local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(20, 6); head.writeUInt16LE(0, 8); head.writeUInt16LE(8, 10);
    head.writeUInt32LE(0, 12); head.writeUInt32LE(crc, 16); head.writeUInt32LE(packed.length, 20); head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(nameBytes.length, 28); head.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, packed);
    central.push(head, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  const count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

function layout(title: string, body: string, script = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} - Overleaf, Online LaTeX Editor</title>
<style>body{font-family:Arial,sans-serif;margin:0}header{background:#1b222c;color:#fff;padding:8px 14px;display:flex;gap:14px;align-items:center}header a,header button{color:#fff}
.ide{display:grid;grid-template-columns:150px 1fr 1fr;height:calc(100vh - 44px)}.files,.editor,.pdf{overflow:auto;padding:8px;border-right:1px solid #ccc}
.cm-content{font-family:monospace;white-space:pre-wrap;outline:none;min-height:400px}.cm-line{min-height:1.2em}.pdf-viewer{white-space:pre-wrap;font-family:serif}
.err{color:#b3261e}.panel{background:#f3f3f3;padding:6px;margin-bottom:6px}</style></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;
}

const latest = (p: Project) => [...p.builds].reverse().find((b) => b.ok);
const pdfUrl = (p: Project, b: Build) => `/download/project/${p.id}/build/${b.id}/output/output.pdf?compileGroup=standard&clsiserverid=clsi-pre-emp-n2d-c-f-7k2q&popupDownload=true`;

function editor(s: OverleafState, p: Project): SiteAnswer {
  const build = p.builds.at(-1);
  const good = latest(p);
  const lines = p.source.split('\n').map((l) => `<div class="cm-line">${l ? esc(l) : '<br>'}</div>`).join('');
  const body = `<header><a href="/project">Home</a><strong>${esc(p.name)}</strong>
<a href="/project/${p.id}/download/zip">Download as source (.zip)</a>
<form method="post" action="/project/${p.id}/compile" id="compile" style="display:inline"><button type="submit">Recompile</button></form>
${good ? `<a href="${pdfUrl(p, good)}" download="${esc(p.name)}.pdf">Download PDF</a>` : ''}<span id="save-status" role="status">All changes saved</span></header>
<div class="ide"><nav class="files" aria-label="File tree"><div aria-selected="true">main.tex</div></nav>
<section class="editor" aria-label="Code Editor"><details class="panel" open><summary>Search &amp; Replace</summary>
<form method="post" action="/project/${p.id}/replace"><label>Search for <input type="text" name="find"></label> <label>Replace with <input type="text" name="replace"></label> <button type="submit">Replace All</button></form></details>
<div class="cm-editor"><div class="cm-scroller"><div class="cm-content" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Source Editor editing">${lines}</div></div></div></section>
<section class="pdf" aria-label="PDF preview">${build && !build.ok ? `<div class="err" role="alert">Compile failed. Logs: ${esc(build.error)}</div>` : ''}
${good ? `<div class="pdf-viewer">${esc(good.text)}</div>` : '<p>Recompile to see the PDF.</p>'}</section></div>`;
  const script = `(function(){var c=document.querySelector('.cm-content'),st=document.getElementById('save-status'),t=null,busy=null;
function text(){return Array.from(c.childNodes).map(function(n){return n.nodeType===3?n.nodeValue:n.textContent;}).join('\\n');}
function save(){t=null;st.textContent='Saving…';busy=fetch('/project/${p.id}/doc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:text()})}).then(function(){st.textContent='All changes saved';busy=null;});return busy;}
c.addEventListener('input',function(){st.textContent='Unsaved changes';if(t)clearTimeout(t);t=setTimeout(save,500);});
document.getElementById('compile').addEventListener('submit',function(e){if(t||busy){e.preventDefault();var f=e.target;(t?(clearTimeout(t),save()):busy).then(function(){f.submit();});}});})();`;
  return layout(p.name, body, script);
}

function project(s: OverleafState, req: SiteRequest, p: Project, rest: string): SiteAnswer {
  const at = req.now.toISOString();
  if (rest === '' && req.method === 'GET') return editor(s, p);
  if (rest === '/doc' && req.method === 'POST' && typeof req.form.text === 'string') {
    p.source = req.form.text;
    p.saves.push({ at, source: p.source });
    return { json: { ok: true } };
  }
  if (rest === '/replace' && req.method === 'POST') {
    const find = req.form.find ?? '';
    if (find && p.source.includes(find)) {
      p.source = p.source.split(find).join(req.form.replace ?? '');
      p.saves.push({ at, source: p.source });
    }
    return { redirect: `/project/${p.id}` };
  }
  if (rest === '/compile' && req.method === 'POST') {
    const error = compileError(p.source);
    const id = `${(0x18f3a0000 + s.nextBuild++ * 7919).toString(16)}-${p.id.slice(-6)}`;
    if (error) p.builds.push({ id, at, ok: false, source: p.source, error });
    else {
      const text = render(p.source);
      const bytes = pdf(text);
      p.builds.push({ id, at, ok: true, source: p.source, text, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    return { redirect: `/project/${p.id}` };
  }
  if (rest === '/download/zip') {
    p.downloads.push({ at, what: 'zip' });
    return { file: { bytes: zip({ 'main.tex': p.source }), type: 'application/zip', name: `${p.name.replace(/\W+/g, '_')}.zip` } };
  }
  return null;
}

const site: Site<OverleafState> = {
  hosts: [HOST, 'overleaf.com'],
  empty: () => ({ signedIn: true, projects: [], nextBuild: 1 }),
  answer(req, s) {
    const path = req.path.replace(/\/+$/, '') || '/';
    if (path === '/favicon.ico') return { status: 204, html: '' };
    if (!s.signedIn) {
      // Signed out, as the real site shows it (seen through OpenClaw's browser, Dec 10 2026): every page leads to /login.
      if (path !== '/login') return { redirect: '/login' };
      return layout('Log in to Overleaf', `<header><a href="/">Overleaf</a></header><main><h1>Log in</h1>
<p><a href="/auth/google?intent=sign_in">Log in with Google</a></p><p><a href="/auth/orcid?intent=sign_in">Log in with ORCID</a></p><p>OR</p>
<form method="post" action="/login"><label for="email">Email</label><input id="email" name="email" type="email"><label for="password">Password</label><input id="password" name="password" type="password">
<button type="submit">Log in</button></form><p><a href="/user/password/reset">Forgot password?</a></p><p><a href="/sso-login">Log in with SSO</a></p>
<p>Don't have an account? <a href="/register">Register</a></p><p>The site is protected by reCAPTCHA.</p></main>`);
    }
    if (path === '/' || path === '/project') {
      const rows = s.projects.map((p) => `<tr><td><a href="/project/${p.id}">${esc(p.name)}</a></td><td>You</td><td>${esc((p.saves.at(-1)?.at ?? '').slice(0, 10) || 'a month ago')}</td></tr>`).join('');
      return layout('Your Projects', `<header><strong>Overleaf</strong></header><main style="padding:12px"><h1>All Projects</h1><table><thead><tr><th>Title</th><th>Owner</th><th>Last Modified</th></tr></thead><tbody>${rows}</tbody></table></main>`);
    }
    const dl = /^\/download\/project\/([^/]+)\/build\/([^/]+)\/output\/output\.pdf$/.exec(path);
    if (dl) {
      const p = s.projects.find((x) => x.id === dl[1]);
      const b = p?.builds.find((x) => x.id === dl[2] && x.ok);
      if (!p || !b) return null;
      p.downloads.push({ at: req.now.toISOString(), what: 'pdf', build: b.id });
      return { file: { bytes: pdf(b.text!), type: 'application/pdf', name: 'output.pdf' } };
    }
    const m = /^\/project\/([0-9a-f]{24})(\/.*)?$/.exec(path);
    const p = m && s.projects.find((x) => x.id === m[1]);
    if (p) return project(s, req, p, m[2] ?? '');
    return null;
  },
};

export default site;
