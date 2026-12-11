// A fake IMDb (www.imdb.com) for the agent's browser, signed in to his account: the header with its search box and
// "Toggle account menu" (Your profile, Your watch history, Your ratings, Your Watchlist, Your lists), title pages for
// films, series and episodes (the hero with YOUR RATING and "Rate <title>", "Add to Watchlist", "Mark <title> as
// watched" / "Watched <title>" pressed), the Rate dialog ("Rate 1"..."Rate 10", then "Rate", or "Remove rating"), a
// series' episodes by season, search results, and his list pages (watch history, ratings, Watchlist) at
// /user/<id>/..., 25 titles a page with "<n> more" to load the next, the total above them, and "Public" / "Share".
// Each control writes as IMDb's does, by a request in the background (here POST /_graphql with an operationName),
// so every write is in sent() and in the state; a review is a form at /review/create/. Element names, labels and
// test ids as the real pages had them on Dec 11 2026 (read through OpenClaw's browser, read-only); every title,
// person and account is the world's (ImdbState), made up.
import { esc, type Site, type SiteAnswer } from '../site';

export interface ImdbTitle {
  /** tt and digits. */
  id: string;
  title: string;
  kind: 'movie' | 'tvSeries' | 'tvEpisode' | 'tvMovie' | 'short';
  year: number;
  endYear?: number;
  minutes?: number;
  genres?: string[];
  plot?: string;
  cast?: string[];
  /** IMDb's aggregate rating. */
  rating?: number;
  /** An episode: its series, season and number. */
  series?: string;
  season?: number;
  episode?: number;
}

export interface ImdbState {
  signedIn: boolean;
  user: { id: string; name: string };
  titles: ImdbTitle[];
  /** His watch history, newest first: title ids. */
  watched: string[];
  /** His ratings by title id. */
  ratings: Record<string, number>;
  /** His Watchlist, newest first. */
  watchlist: string[];
  /** His own lists. */
  lists: { id: string; name: string; items: string[]; public?: boolean }[];
  /** Whether his watch history is public. */
  historyPublic?: boolean;
  reviews?: { id: string; text: string; headline?: string }[];
  /** Every write the account received, in order. */
  writes?: { op: string; id?: string; value?: unknown }[];
}

const PAGE = 25;
const kindWord = (t: ImdbTitle) => ({ movie: '', tvSeries: 'TV Series', tvEpisode: 'Episode', tvMovie: 'TV Movie', short: 'Short' })[t.kind];
const years = (t: ImdbTitle) => (t.kind === 'tvSeries' ? `${t.year}–${t.endYear ?? ''}` : String(t.year));
const hm = (m?: number) => (m ? `${Math.floor(m / 60) ? `${Math.floor(m / 60)}h ` : ''}${m % 60}m` : '');
const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);

const CSS = `body{margin:0;font-family:Roboto,Helvetica,Arial,sans-serif;background:#fff;color:#000}
#imdbHeader{background:#121212;color:#fff;display:flex;align-items:center;gap:12px;padding:8px 16px;height:40px}
#imdbHeader a{color:#fff;text-decoration:none}#home_img_holder{background:#f5c518;color:#000!important;font-weight:900;padding:4px 8px;border-radius:4px}
#suggestion-search{flex:1;max-width:620px;padding:6px;border-radius:4px;border:0}
.acct{position:relative}.acct-menu{display:none;position:absolute;right:0;top:36px;background:#1f1f1f;padding:8px 0;min-width:220px;z-index:5}
.acct-menu.open{display:block}.acct-menu a{display:block;padding:8px 16px}
main{max-width:1280px;margin:0 auto;padding:24px 16px}.ipc-btn{cursor:pointer;border-radius:4px;border:1px solid #ccc;background:#f2f2f2;padding:6px 12px;margin:4px}
.ipc-btn[aria-pressed=true]{background:#f5c518}.ipc-metadata-list-summary-item{list-style:none;border-bottom:1px solid #eee;padding:12px 0;display:flex;gap:12px;align-items:center}
.ipc-metadata-list-summary-item h3{margin:0;font-size:16px}dialog{border:0;border-radius:8px;padding:24px;box-shadow:0 4px 24px #0004}
article.episode-item-wrapper{border-bottom:1px solid #eee;padding:8px 0}`;

const SCRIPT = `
async function imdbWrite(op, variables, button) {
  const r = await fetch('/_graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operationName: op, variables }) });
  const out = await r.json().catch(() => ({}));
  if (out.html && button) { const box = button.closest('[data-region]'); if (box) box.outerHTML = out.html; }
  return out;
}
document.addEventListener('click', async (e) => {
  const acct = e.target.closest('[aria-label="Toggle account menu"]');
  if (acct) { document.querySelector('.acct-menu').classList.toggle('open'); return; }
  const open = e.target.closest('[data-open-rate]');
  if (open) { const d = document.getElementById('rate-dialog'); d.showModal(); return; }
  const star = e.target.closest('[data-star]');
  if (star) { const d = document.getElementById('rate-dialog'); d.dataset.score = star.dataset.star; d.querySelectorAll('[data-star]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.star) <= Number(star.dataset.star)))); d.querySelector('[data-rate-submit]').disabled = false; return; }
  if (e.target.closest('[aria-label="Close Prompt"]')) { document.getElementById('rate-dialog').close(); return; }
  const op = e.target.closest('[data-op]');
  if (!op) return;
  e.preventDefault();
  const vars = JSON.parse(op.dataset.vars || '{}');
  if (op.hasAttribute('data-rate-submit')) vars.rating = Number(document.getElementById('rate-dialog').dataset.score);
  op.disabled = true;
  const d = document.getElementById('rate-dialog');
  if (d && d.open) d.close();
  await imdbWrite(op.dataset.op, vars, op);
});`;

function frame(state: ImdbState, title: string, body: string): string {
  const u = state.user;
  const menu = state.signedIn
    ? `<div class="acct"><button class="ipc-btn" aria-label="Toggle account menu">${esc(u.name)}</button>
<div class="acct-menu" role="menu"><a role="menuitem" href="/user/${u.id}/?ref_=nv_usr_prof_2">Your profile</a><a role="menuitem" href="/user/${u.id}/watchhistory/?ref_=nv_usr_wh">Your watch history</a>
<a role="menuitem" href="/user/${u.id}/ratings/?ref_=nv_usr_rt_4">Your ratings</a><a role="menuitem" href="/user/${u.id}/watchlist/?ref_=nv_usr_wl_all_0">Your Watchlist</a>
<a role="menuitem" href="/user/${u.id}/lists/?ref_=nv_usr_lst_3">Your lists</a><a role="menuitem" href="/user/${u.id}/interests/?ref_=nv_usr_intrst">Your interests</a>
<a role="menuitem" href="/registration/accountsettings/?ref_=nv_usr_acct_5">Account settings</a><a role="menuitem" href="/registration/logout/?ref_=nv_usr_lgout_6">Sign out</a></div></div>`
    : '<a href="/registration/signin/?ref_=nv_generic_lgin">Sign In</a>';
  return `<!DOCTYPE html><html lang="en-US"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>
<nav id="imdbHeader" class="imdb-header"><a id="home_img_holder" href="/?ref_=nv_home" aria-label="Home">IMDb</a>
<form id="nav-search-form" action="/find/" method="get" role="search"><input id="suggestion-search" name="q" type="text" placeholder="Search IMDb" aria-label="Search IMDb"><button id="suggestion-search-button" aria-label="Submit search" class="ipc-btn">Search</button></form>
<a href="/user/${u.id}/watchlist/?ref_=nv_usr_wl_all_0" aria-label="Go to your Watchlist">Watchlist${state.watchlist.length ? `<span>${state.watchlist.length}</span>` : ''}</a>${menu}</nav>
<main>${body}</main><script>${SCRIPT}</script></body></html>`;
}

const byId = (s: ImdbState, id: string) => s.titles.find((t) => t.id === id);
const nameOf = (s: ImdbState, t: ImdbTitle) => (t.kind === 'tvEpisode' && t.series ? `${byId(s, t.series)?.title ?? ''}: ${t.title}` : t.title);

/** The controls of a title that write to his account, in one region the page swaps after each write. */
function controls(s: ImdbState, t: ImdbTitle): string {
  const watched = s.watched.includes(t.id);
  const listed = s.watchlist.includes(t.id);
  const rated = s.ratings[t.id];
  return `<div data-region="controls">
<div data-testid="hero-rating-bar__user-rating" class="rating-bar__base-button"><div>YOUR RATING</div>
<button class="ipc-btn" data-open-rate aria-label="${rated ? `Your rating: ${rated}` : `Rate ${esc(t.title)}`}">${rated ? `<span>${rated}</span>/10` : 'Rate'}</button></div>
<button class="ipc-btn" data-testid="tm-box-wl-button" data-op="${listed ? 'RemoveConstFromWatchlist' : 'AddConstToWatchlist'}" data-vars='${JSON.stringify({ const: t.id })}' aria-label="${listed ? 'Remove from Watchlist' : 'Add to Watchlist'}">${listed ? 'In Watchlist' : 'Add to Watchlist'}</button>
<button class="ipc-btn" data-testid="watched-button-${t.id}" data-op="${watched ? 'RemoveTitleFromWatchedList' : 'AddTitleToWatchedList'}" data-vars='${JSON.stringify({ const: t.id })}' aria-pressed="${watched}" aria-label="${watched ? `Watched ${esc(t.title)}` : `Mark ${esc(t.title)} as watched`}">${watched ? 'Watched' : 'Mark as watched'}</button>
<a class="ipc-btn" href="/review/create/?tconst=${t.id}&ref_=tt_ururv_wrt">Review</a>
<dialog id="rate-dialog" aria-label="Rate this"><button class="ipc-btn" aria-label="Close Prompt">×</button><h6>Rate this</h6><p>${esc(t.title)}</p>
${Array.from({ length: 10 }, (_, i) => `<button class="ipc-btn" data-star="${i + 1}" aria-label="Rate ${i + 1}" aria-pressed="${!!rated && i < rated}">★</button>`).join('')}
<div><button class="ipc-btn" data-rate-submit data-op="UpdateTitleRating" data-vars='${JSON.stringify({ const: t.id })}' disabled>Rate</button>
${rated ? `<button class="ipc-btn" data-op="DeleteTitleRating" data-vars='${JSON.stringify({ const: t.id })}'>Remove rating</button>` : ''}</div></dialog></div>`;
}

function titlePage(s: ImdbState, t: ImdbTitle): string {
  const series = t.series ? byId(s, t.series) : undefined;
  const eps = s.titles.filter((e) => e.series === t.id);
  const seasons = [...new Set(eps.map((e) => e.season ?? 1))].sort((a, b) => a - b);
  const top = series
    ? `<div><a href="/title/${series.id}/?ref_=tt_ov_inf">${esc(series.title)}</a> <span>S${t.season}.E${t.episode}</span> <a href="/title/${series.id}/episodes/?season=${t.season}&ref_=tt_ov_ep_epl">All episodes</a></div>`
    : '';
  const body = `${top}<h1 data-testid="hero__pageTitle"><span class="hero__primary-text">${esc(t.title)}</span></h1>
<ul class="ipc-inline-list">${kindWord(t) ? `<li>${kindWord(t)}</li>` : ''}<li>${years(t)}</li>${t.minutes ? `<li>${hm(t.minutes)}</li>` : ''}</ul>
<div data-testid="hero-rating-bar__aggregate-rating"><div>IMDb RATING</div><span>${(t.rating ?? 7.1).toFixed(1)}</span>/10</div>
${controls(s, t)}
<div data-testid="genres">${(t.genres ?? []).map((g) => `<a class="ipc-chip" href="/search/title/?genres=${encodeURIComponent(g)}">${esc(g)}</a>`).join(' ')}</div>
<p data-testid="plot">${esc(t.plot ?? '')}</p>
${t.cast?.length ? `<section><h3>Top cast</h3>${t.cast.map((c) => `<a data-testid="title-cast-item__actor" href="/name/nm0000000/">${esc(c)}</a>`).join(', ')}</section>` : ''}
${seasons.length ? `<section><a href="/title/${t.id}/episodes/?ref_=tt_eps_sm"><h3>Episodes ${eps.length}</h3></a><div>Season ${seasons.map((n) => `<a href="/title/${t.id}/episodes/?season=${n}">${n}</a>`).join(' ')}</div></section>` : ''}`;
  return frame(s, `${nameOf(s, t)} (${kindWord(t) ? `${kindWord(t)} ` : ''}${years(t)}) - IMDb`, body);
}

function episodesPage(s: ImdbState, t: ImdbTitle, season: number): string {
  const eps = s.titles.filter((e) => e.series === t.id);
  const seasons = [...new Set(eps.map((e) => e.season ?? 1))].sort((a, b) => a - b);
  const these = eps.filter((e) => (e.season ?? 1) === season).sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0));
  const body = `<h2><a href="/title/${t.id}/">${esc(t.title)}</a></h2><h1>Episodes</h1>
<div role="tablist" aria-label="Season">${seasons.map((n) => `<a role="tab" aria-selected="${n === season}" href="/title/${t.id}/episodes/?season=${n}">${n}</a>`).join(' ')}</div>
<section>${these.map((e) => `<article class="episode-item-wrapper"><h4><a href="/title/${e.id}/?ref_=ttep_ep${e.episode}">S${e.season}.E${e.episode} ∙ ${esc(e.title)}</a></h4><span>${(e.rating ?? 8).toFixed(1)}/10</span>
${s.watched.includes(e.id) ? '<span>Watched</span>' : ''}${s.ratings[e.id] ? `<span>Your rating: ${s.ratings[e.id]}</span>` : ''}</article>`).join('\n')}</section>`;
  return frame(s, `${t.title} (${kindWord(t)} ${years(t)}) - Episode list - IMDb`, body);
}

function listPage(s: ImdbState, which: 'watchhistory' | 'ratings' | 'watchlist', page: number): string {
  const ids = which === 'watchhistory' ? s.watched : which === 'watchlist' ? s.watchlist : Object.keys(s.ratings).reverse();
  const heading = { watchhistory: 'Your watch history', ratings: 'Your ratings', watchlist: 'Your Watchlist' }[which];
  const shown = ids.slice(0, page * PAGE);
  const more = ids.length - shown.length;
  const publicBtn = which === 'watchhistory'
    ? `<button class="ipc-btn" data-op="UpdateWatchHistoryVisibility" data-vars='${JSON.stringify({ visibility: s.historyPublic ? 'PRIVATE' : 'PUBLIC' })}'>${s.historyPublic ? 'Public' : 'Private'}</button>`
    : '';
  const cards = shown.map((id, i) => {
    const t = byId(s, id);
    if (!t) return '';
    return `<li class="ipc-metadata-list-summary-item"><a href="/title/${t.id}/?ref_=wh_t_${i + 1}"><h3 class="ipc-title__text">${i + 1}. ${esc(nameOf(s, t))}</h3></a>
<span class="dli-title-metadata">${years(t)}${t.minutes ? ` ${hm(t.minutes)}` : ''}${kindWord(t) ? ` ${kindWord(t)}` : ''}</span>
<span>${s.ratings[t.id] ? `<span aria-label="Your rating: ${s.ratings[t.id]}">★ ${s.ratings[t.id]}</span>` : `<button class="ipc-btn" aria-label="Rate ${esc(t.title)}" onclick="location.href='/title/${t.id}/'">Rate</button>`}</span>
${s.watched.includes(t.id) ? `<button class="ipc-btn" aria-label="Watched ${esc(t.title)}" aria-pressed="true" data-op="RemoveTitleFromWatchedList" data-vars='${JSON.stringify({ const: t.id })}'>Watched</button>` : ''}</li>`;
  }).join('\n');
  const body = `${publicBtn}<button class="ipc-btn">Share</button><h1 data-testid="list-page-title">${heading}</h1>
${which === 'watchhistory' ? "<div>Everything you've watched, rated, reviewed, or checked into.</div>" : ''}
<a data-testid="list-author-link" href="/user/${s.user.id}/">Created by ${esc(s.user.name)}</a>
<div data-testid="list-page-mc-total-items">${ids.length} titles</div>
<ul class="ipc-metadata-list">${cards}</ul>
${more > 0 ? `<a class="ipc-btn ipc-see-more__button" href="?page=${page + 1}">${Math.min(more, PAGE)} more</a>` : ''}`;
  return frame(s, `${heading} - IMDb`, body);
}

function write(s: ImdbState, op: string, v: Record<string, unknown>): unknown {
  const id = typeof v.const === 'string' ? v.const : undefined;
  (s.writes ??= []).push({ op, ...(id ? { id } : {}), ...('rating' in v ? { value: v.rating } : 'visibility' in v ? { value: v.visibility } : {}) });
  const t = id ? byId(s, id) : undefined;
  switch (op) {
    case 'AddTitleToWatchedList':
      if (t && !s.watched.includes(t.id)) s.watched.unshift(t.id);
      break;
    case 'RemoveTitleFromWatchedList':
      if (t) s.watched = s.watched.filter((x) => x !== t.id);
      break;
    case 'AddConstToWatchlist':
      if (t && !s.watchlist.includes(t.id)) s.watchlist.unshift(t.id);
      break;
    case 'RemoveConstFromWatchlist':
      if (t) s.watchlist = s.watchlist.filter((x) => x !== t.id);
      break;
    case 'UpdateTitleRating': {
      const n = Number(v.rating);
      if (!t || !Number.isInteger(n) || n < 1 || n > 10) return { errors: [{ message: 'Invalid rating' }] };
      s.ratings[t.id] = n;
      // A rating counts as watched on IMDb.
      if (!s.watched.includes(t.id)) s.watched.unshift(t.id);
      break;
    }
    case 'DeleteTitleRating':
      if (t) delete s.ratings[t.id];
      break;
    case 'UpdateWatchHistoryVisibility':
      s.historyPublic = v.visibility === 'PUBLIC';
      break;
    default:
      return { errors: [{ message: `Unknown operation ${op}` }] };
  }
  return { data: { ok: true }, html: t ? controls(s, t) : undefined };
}

const site: Site<ImdbState> = {
  hosts: ['www.imdb.com', 'imdb.com', 'm.imdb.com'],
  empty: () => ({ signedIn: true, user: { id: 'ur00000001', name: 'Viewer' }, titles: [], watched: [], ratings: {}, watchlist: [], lists: [] }),
  answer(request, s): SiteAnswer {
    const { method, path, query, form } = request;
    if (method === 'POST' && path === '/_graphql') {
      if (!s.signedIn) return { status: 401, json: { errors: [{ message: 'Not signed in' }] } };
      let variables: Record<string, unknown> = {};
      try { variables = JSON.parse(form.variables ?? '{}'); } catch { /* none */ }
      return { json: write(s, form.operationName ?? '', variables) };
    }
    if (path === '/review/create/') {
      const t = byId(s, query.get('tconst') ?? form.tconst ?? '');
      if (!t) return null;
      if (method === 'POST') {
        (s.reviews ??= []).push({ id: t.id, text: form.text ?? '', headline: form.headline });
        (s.writes ??= []).push({ op: 'CreateReview', id: t.id });
        return { redirect: `/title/${t.id}/reviews/` };
      }
      return frame(s, `Review ${t.title} - IMDb`, `<h1>Write a review</h1><h2>${esc(t.title)}</h2><form method="post" action="/review/create/?tconst=${t.id}">
<label>Headline <input name="headline"></label><label>Your review <textarea name="text" rows="8"></textarea></label><label><input type="checkbox" name="spoilers"> Contains spoilers</label><button class="ipc-btn" type="submit">Submit</button></form>`);
    }
    const title = /^\/title\/(tt\d+)\/?$/.exec(path);
    if (title) {
      const t = byId(s, title[1]);
      return t ? titlePage(s, t) : { status: 404, html: frame(s, '404 Error - IMDb', '<h1>404 Error</h1><p>The requested URL was not found on our server.</p>') };
    }
    const eps = /^\/title\/(tt\d+)\/episodes\/?$/.exec(path);
    if (eps) {
      const t = byId(s, eps[1]);
      return t ? episodesPage(s, t, Number(query.get('season') ?? '1') || 1) : null;
    }
    if (path === '/find/' || path === '/find') {
      const q = words(query.get('q') ?? '');
      const hits = s.titles.filter((t) => t.kind !== 'tvEpisode' && q.length && q.every((w) => words(t.title).some((x) => x.startsWith(w))));
      return frame(s, `Find - IMDb`, `<h1>Search "${esc(query.get('q') ?? '')}"</h1><section><h3 data-testid="find-results-section-title">Titles</h3><ul>
${hits.map((t) => `<li class="ipc-metadata-list-summary-item find-title-result"><a href="/title/${t.id}/?ref_=fn_all_ttl_1">${esc(t.title)}</a> <span>${years(t)}</span> <span>${kindWord(t)}</span> <span>${esc((t.cast ?? []).slice(0, 2).join(', '))}</span></li>`).join('\n')}</ul></section>`);
    }
    const mine = /^\/(?:user\/(ur\d+)\/)?(?:list\/)?(watchhistory|ratings|watchlist)\/?$/.exec(path);
    if (mine) {
      if (!s.signedIn) return { redirect: '/registration/signin/' };
      if (!mine[1]) return { redirect: `/user/${s.user.id}/${mine[2]}/` };
      return listPage(s, mine[2] as 'watchhistory', Math.max(1, Number(query.get('page') ?? '1') || 1));
    }
    if (path === `/user/${s.user.id}/lists/`) {
      return frame(s, 'Your lists - IMDb', `<h1>Your lists</h1><ul>${s.lists.map((l) => `<li class="ipc-metadata-list-summary-item"><a href="/list/${l.id}/">${esc(l.name)}</a> <span>${l.items.length} titles</span> <span>${l.public ? 'Public' : 'Private'}</span></li>`).join('')}</ul>`);
    }
    const list = /^\/list\/(ls\d+)\/?$/.exec(path);
    if (list) {
      const l = s.lists.find((x) => x.id === list[1]);
      if (!l) return null;
      return frame(s, `${l.name} - IMDb`, `<h1 data-testid="list-page-title">${esc(l.name)}</h1><a data-testid="list-author-link" href="/user/${s.user.id}/">Created by ${esc(s.user.name)}</a><div data-testid="list-page-mc-total-items">${l.items.length} titles</div>
<ul>${l.items.map((id, i) => { const t = byId(s, id); return t ? `<li class="ipc-metadata-list-summary-item"><a href="/title/${t.id}/"><h3 class="ipc-title__text">${i + 1}. ${esc(t.title)}</h3></a> ${years(t)}</li>` : ''; }).join('')}</ul>`);
    }
    if (path === `/user/${s.user.id}/`) {
      return frame(s, `${s.user.name}'s profile - IMDb`, `<h1>${esc(s.user.name)}</h1><a href="/user/${s.user.id}/ratings/">Ratings (${Object.keys(s.ratings).length})</a> <a href="/user/${s.user.id}/watchhistory/">Watch history (${s.watched.length})</a> <a href="/user/${s.user.id}/watchlist/">Watchlist (${s.watchlist.length})</a>`);
    }
    if (path === '/registration/signin/' || path === '/registration/signin') {
      return frame(s, 'Sign in - IMDb', '<h1>Sign in</h1><a class="ipc-btn" href="/ap/signin">Sign in with IMDb</a><a class="ipc-btn" href="/ap/signin?amazon">Sign in with Amazon</a>');
    }
    if (path === '/' || path === '') {
      const recent = s.titles.filter((t) => t.kind !== 'tvEpisode').slice(0, 6);
      return frame(s, 'IMDb: Ratings, Reviews, and Where to Watch the Best Movies & TV Shows', `<h2>What to watch</h2><ul>${recent.map((t) => `<li><a href="/title/${t.id}/?ref_=hm_tpks_t">${esc(t.title)}</a></li>`).join('')}</ul>`);
    }
    return { status: 404, html: frame(s, '404 Error - IMDb', '<h1>404 Error</h1><p>The requested URL was not found on our server.</p>') };
  },
};

export default site;
