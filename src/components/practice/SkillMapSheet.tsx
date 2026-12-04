'use client';

// The map of how good he is at each topic, as the daily task's second sheet: where practice pays most now, every
// topic by tier with its score against the score worth reaching, what moved his scores lately, his plan on the site
// (whether paid problems may be picked), and, on a track whose site has public profiles, the account the Journal reads.
// A learning card's map heads with what the card is for: its goal, its deadline, how ready he is, and how OpenClaw
// weighted the map.
import React from 'react';
import { OUTCOME_WORDS, type Attempt, type PracticeView, type ScoreChange, type TopicRow } from '@/lib/practice/types';
import type { PracticeHandle } from './usePractice';
import type { LearnView } from '@/lib/learn/types';
import { deadlineWords, readinessPercent, readinessWords } from '@/components/learn/words';
import { ago, dayOf, dayWords, fmt, lastWords, learnOf, Moves, nameOf, problemUrl, Stale, Waiting } from './parts';

export function SkillMapSheet({ lc }: { lc: PracticeHandle }): React.ReactElement {
  if (!lc.view) return <Waiting lc={lc} />;
  return <SkillMap lc={lc} view={lc.view} />;
}

function SkillMap({ lc, view }: { lc: PracticeHandle; view: PracticeView }) {
  const [open, setOpen] = React.useState<string[]>([]);
  const best = view.topics[0];
  const most = Math.max(0, ...view.topics.map((row) => row.roi));
  const today = view.pick?.topic ?? null;
  const toggle = (id: string) => setOpen((was) => (was.includes(id) ? was.filter((one) => one !== id) : [...was, id]));
  const card = learnOf(view);

  return (
    <div className="xw lc">
      <Stale lc={lc} />
      {card && <CardHead card={card} />}
      {best && (
        <header className="lc-lead">
          <p className="lc-best">Practice pays most on <b>{best.name}</b> now.</p>
          {best.why !== '' && <p className="lc-why">{best.why}</p>}
          <p className="lc-facts">
            <span>{view.streak === 0 ? 'No streak yet' : <><b>{view.streak}</b> {view.streak === 1 ? 'day' : 'days'} in a row</>}</span>
            <span><b>{view.solved}</b> of {view.pool} {card ? 'items' : 'problems'} solved alone</span>
          </p>
        </header>
      )}

      <section aria-label="Your map">
        <h4>Your map</h4>
        <p className="xw-dim">Scores out of 10. The dark line on each bar is the score worth reaching {card ? 'for this goal' : 'for these interviews'}. Press a topic for more, or to set its score yourself.</p>
        <div className="lc-cols" aria-hidden="true"><span>Topic</span><span>Score</span><span>Weight</span><span>Pays</span><span>Last practised</span></div>
        {view.track.tiers.map((tier) => {
          const rows = view.topics.filter((row) => row.tier === tier.id).sort((a, b) => b.roi - a.roi);
          if (rows.length === 0) return null;
          return (
            <div key={tier.id} className="lc-tier">
              <p className="xw-lab">{tier.name}</p>
              <ul className="lc-map">
                {rows.map((row) => <TopicLine key={row.id} lc={lc} view={view} row={row} most={most} today={row.id === today} open={open.includes(row.id)} onToggle={() => toggle(row.id)} where={card !== null} />)}
              </ul>
            </div>
          );
        })}
      </section>

      <Recent view={view} />
      {view.track.account && <Account lc={lc} view={view} />}
      {view.track.paidName !== '' && <Plan lc={lc} view={view} />}
    </div>
  );
}

function ScoreBar({ score, target }: { score: number; target: number }) {
  return (
    <span className="lc-bar" role="img" aria-label={`${fmt(score)} of 10, worth reaching ${fmt(target)}`}>
      {Array.from({ length: 10 }, (_, k) => <i key={k}><b style={{ width: `${Math.max(0, Math.min(1, score - k)) * 100}%` }} /></i>)}
      <span className="lc-target" style={{ left: `${Math.max(0, Math.min(10, target)) * 10}%` }} />
    </span>
  );
}

/** What a learning card is for, over its map. */
function CardHead({ card: view }: { card: LearnView }) {
  const { card } = view;
  const due = deadlineWords(card.deadline, card.daysLeft);
  const ready = readinessPercent(card.readiness);
  return (
    <header className="lc-card">
      <p className="lc-goal">{card.goal}</p>
      <p className="lc-facts">
        {due && <span className={`lc-due ${due.tone}`}>{due.text}</span>}
        <span className="lc-ready">
          <span className="lc-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ready} aria-label="Readiness"><i style={{ width: `${ready}%` }} /></span>
          <b>{card.readiness === null ? '–' : `${ready}%`}</b> ready, {readinessWords(card.readiness)}
        </span>
      </p>
      {card.basis !== '' && <p className="lc-basis"><span className="lc-k">How the map was weighted</span> {card.basis}</p>}
    </header>
  );
}

function TopicLine({ lc, view, row, most, today, open, onToggle, where }: { lc: PracticeHandle; view: PracticeView; row: TopicRow; most: number; today: boolean; open: boolean; onToggle: () => void; where: boolean }) {
  const panel = React.useId();
  const share = most > 0 ? Math.max(0, row.roi) / most : 0;
  const held = row.blockedBy ? nameOf(view, row.blockedBy) : null;
  return (
    <li className={today ? 'today' : undefined}>
      <button type="button" className="lc-rowb" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onToggle}>
        <span className="lc-name">
          <span className="nm">{row.name}</span>
          {today && <em className="lc-tag">today</em>}
          {held && <small>held back by {held}</small>}
          {where && row.companies !== '' && <small>{row.companies}</small>}
        </span>
        <span className="lc-score"><ScoreBar score={row.score} target={row.target} /><b aria-hidden="true">{fmt(row.score)}</b></span>
        <span className="lc-w">weight {row.importance}</span>
        <span className="lc-pays">
          <small aria-hidden="true">pays</small>
          <span className="lc-pbar" role="img" aria-label={`pays ${Math.round(share * 100)}% of what the top topic pays`}><i style={{ width: `${share * 100}%` }} /></span>
        </span>
        <span className="lc-last"><span className="xw-sr">last practised </span>{lastWords(row.last, view.date)}</span>
      </button>
      {open && <TopicDetail id={panel} lc={lc} row={row} where={where} />}
    </li>
  );
}

function TopicDetail({ id, lc, row, where }: { id: string; lc: PracticeHandle; row: TopicRow; where: boolean }) {
  const [draft, setDraft] = React.useState(row.score);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => { setDraft(row.score); }, [row.score]);
  const step = (by: number) => setDraft((was) => Math.round(Math.min(10, Math.max(1, was + by)) * 10) / 10);
  const save = async () => {
    setBusy(true);
    setError('');
    setError(await lc.act({ action: 'score', topic: row.id, score: draft }) ?? '');
    setBusy(false);
  };
  return (
    <div id={id} className="lc-detail">
      <dl className="xw-step">
        <dt>What it is</dt><dd>{row.about}</dd>
        {row.companies !== '' && <><dt>{where ? 'Where it shows up' : 'Who asks it'}</dt><dd>{row.companies}</dd></>}
        {row.why !== '' && <><dt>Why it pays</dt><dd>{row.why}</dd></>}
        <dt>So far</dt><dd>{row.tried === 0 ? 'Not tried yet' : `${row.tried} tried, ${row.alone} solved alone`}</dd>
        <dt>Your score</dt>
        <dd>
          <div className="lc-adj" role="group" aria-label={`Set your score on ${row.name}`}>
            <button type="button" className="lc-step" aria-label="Half a point lower" disabled={busy || draft <= 1} onClick={() => step(-0.5)}>−</button>
            <output aria-live="polite">{fmt(draft)}</output>
            <button type="button" className="lc-step" aria-label="Half a point higher" disabled={busy || draft >= 10} onClick={() => step(0.5)}>+</button>
            <button type="button" className="xw-b" disabled={busy || draft === row.score} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
            <span className="xw-dim">{draft === row.score ? 'If you know better than the rule.' : `Was ${fmt(row.score)}.`}</span>
          </div>
          {error !== '' && <p className="xw-err" role="alert">{error}</p>}
        </dd>
      </dl>
    </div>
  );
}

type Item = { at: string; attempt: Attempt } | { at: string; change: ScoreChange };
const time = (iso: string) => { const t = Date.parse(iso); return Number.isNaN(t) ? 0 : t; };

/** The last tries, each with the moves it made, and between them the moves OpenClaw or he made by hand. */
function Recent({ view }: { view: PracticeView }) {
  const items: Item[] = [
    ...view.attempts.map((attempt): Item => ({ at: attempt.at, attempt })),
    ...view.changes.filter((change) => change.by === 'openclaw' || change.by === 'you').map((change): Item => ({ at: change.at, change })),
  ].sort((a, b) => time(b.at) - time(a.at));
  return (
    <section aria-label="Recent">
      <h4>Recent</h4>
      {items.length === 0 ? <p className="xw-dim">Nothing yet. Today’s problem is the first.</p> : (
        <ol className="lc-recent">
          {items.map((item, i) => {
            if ('attempt' in item) {
              const a = item.attempt;
              const moves = view.changes.filter((c) => c.slug === a.slug && (c.by === 'report' || c.by === 'account') && dayOf(c.at) === a.date);
              const url = problemUrl(view, a.slug);
              return (
                <li key={`a|${a.at}|${i}`}>
                  <span className="lc-when">{dayWords(a.date, view.date)}</span>
                  <div>
                    <p className="lc-what">
                      {url !== '' ? <a href={url} target="_blank" rel="noopener noreferrer">{a.title}</a> : <span className="lc-it">{a.title}</span>}
                      <span className={`lc-out ${a.outcome}`}><i aria-hidden="true" />{OUTCOME_WORDS[a.outcome]}</span>
                      {a.minutes !== null && <span className="lc-min">{a.minutes} min</span>}
                      {!a.reported && <span className="lc-min">from your account</span>}
                    </p>
                    {moves.length > 0 && <Moves view={view} changes={moves} />}
                  </div>
                </li>
              );
            }
            const c = item.change;
            return (
              <li key={`c|${c.at}|${i}`}>
                <span className="lc-when">{dayWords(dayOf(c.at), view.date)}</span>
                <div>
                  <Moves view={view} changes={[c]} />
                  <p className="lc-whyc">{c.why !== '' && <>{c.why} </>}<span className="lc-by">by {c.by === 'you' ? 'you' : 'OpenClaw'}</span></p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** His plan on the site: with the paid one, paid problems may be picked too. */
function Plan({ lc, view }: { lc: PracticeHandle; view: PracticeView }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const field = React.useId();
  const { paidName } = view.track;
  const flip = async (paid: boolean) => {
    setBusy(true);
    setError('');
    setError(await lc.act({ action: 'plan', paid }) ?? '');
    setBusy(false);
  };
  return (
    <section className="lc-plan" aria-label={`Your ${view.track.name} plan`}>
      <h4>Your {view.track.name} plan</h4>
      <label className="lc-paid" htmlFor={field}>
        <input id={field} type="checkbox" checked={view.paidToo} disabled={busy} onChange={(event) => void flip(event.target.checked)} />
        <span>I have {paidName}</span>
      </label>
      <p className="xw-dim">
        {view.paidToo
          ? `Problems that need ${paidName} can be picked too.`
          : view.locked > 0
            ? `${view.locked} ${view.locked === 1 ? 'problem needs' : 'problems need'} ${paidName} and ${view.locked === 1 ? 'is' : 'are'} left out.`
            : `Problems that need ${paidName} are left out.`}
      </p>
      {error !== '' && <p className="xw-err" role="alert">{error}</p>}
    </section>
  );
}

function Account({ lc, view }: { lc: PracticeHandle; view: PracticeView }) {
  const [name, setName] = React.useState(view.username);
  const [busy, setBusy] = React.useState<'' | 'name' | 'sync'>('');
  const [error, setError] = React.useState<{ at: 'name' | 'sync'; text: string } | null>(null);
  const field = React.useId();
  React.useEffect(() => { setName(view.username); }, [view.username]);
  const run = async (at: 'name' | 'sync', body: Record<string, unknown>) => {
    setBusy(at);
    setError(null);
    const problem = await lc.act(body);
    if (problem) setError({ at, text: problem });
    setBusy('');
  };
  const synced = view.account.syncedAt;
  return (
    <section className="lc-acct" aria-label={`Your ${view.track.name} account`}>
      <h4>Your {view.track.name} account</h4>
      <p className="xw-dim">With your username the Journal reads your public submissions, so it knows what you solved without being told.</p>
      <form className="lc-user" onSubmit={(event) => { event.preventDefault(); if (name.trim() !== view.username) void run('name', { action: 'username', username: name.trim() }); }}>
        <label className="lc-k" htmlFor={field}>Username</label>
        <input id={field} type="text" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={`your ${view.track.name} username`} value={name} onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="xw-b" disabled={busy !== '' || name.trim() === view.username}>{busy === 'name' ? 'Saving…' : 'Save'}</button>
      </form>
      {error?.at === 'name' && <p className="xw-err" role="alert">{error.text}</p>}
      <div className="lc-sync">
        <span title={synced ? new Date(synced).toLocaleString() : undefined}>
          {synced ? `Last read ${ago(synced)}.` : view.username ? 'Not read yet.' : 'Nothing to read until there is a username.'}
        </span>
        <button type="button" className="xw-b" disabled={busy !== '' || view.username === ''} onClick={() => void run('sync', { action: 'sync' })}>{busy === 'sync' ? 'Reading…' : 'Read now'}</button>
      </div>
      {error?.at === 'sync' && <p className="xw-err" role="alert">{error.text}</p>}
      {view.account.error && <p className="xw-stale">The last read did not work: {view.account.error}</p>}
    </section>
  );
}
