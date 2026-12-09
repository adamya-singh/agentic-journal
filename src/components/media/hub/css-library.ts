// Rules here are scoped under `.md` and use the Mission tokens (--ink, --dim, --line, --now, ...).
// The shared classes (.tx, .pri, .sec, .lb, .po, .row, .trk, ...) live in css.ts; do not repeat them.
// Library tab: the view row, the storage track, On disk rows, and video thumbnails in poster frames.
export const LIBRARY_CSS = `
.md .lib-vrow{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px 24px}
.md .lib-ctl{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px}
.md .lib-lbrow{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px}
.md .lib-two{display:flex;flex-direction:column;min-width:0}
.md .lib-say{max-width:640px}
.md .lib-more{align-self:flex-start}
.md .lib-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px}
.md .lib-trk{width:240px;max-width:100%}
.md .lib-prog{display:inline-flex;align-items:center;gap:12px;flex:none}
.md .lib-prog .trk{width:120px}
.md .lib-vf{position:relative;overflow:hidden}
.md .lib-vf>img{position:absolute;inset:0;width:100%;height:100%}
.md .lib-vf>img:first-child{object-fit:cover;transform:scale(1.25);filter:blur(12px);opacity:.7}
.md .lib-vf>img+img{object-fit:contain}
@media (max-width:640px){
.md .lib-prog .trk{width:56px}
}
`;
