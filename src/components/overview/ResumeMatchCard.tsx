'use client';

import React from 'react';
import { Gauge } from 'lucide-react';
import {
  RESUME_MATCH_OUTCOMES,
  formatEastern,
  type ResumeMatchView,
  type ScoreSpread,
} from '@/lib/job-overview-view';
import { Card, CardHeader, EmptyLine, InfoTip, LinkButton, SectionLabel } from './primitives';

const OUTCOME_LABEL: Record<string, string> = {
  assessment: 'Assessment',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
};
/** Same cell colors as Outcome comparisons. */
const HEAT: Record<string, string> = {
  assessment: '#ffb547',
  interview: '#b59cff',
  offer: '#7dffb2',
  rejected: '#ff6b6b',
};
/** Same outcome colors as the status tiles. */
const KEY: Record<string, string> = {
  none: '#4a5872',
  received: 'var(--c-tech)',
  assessment: 'var(--now)',
  interview: 'var(--c-screen)',
  offer: 'var(--c-offer)',
  rejected: 'var(--c-reject)',
};
const pct = (v: number) => `${Math.round(v * 100)}%`;
const heat = (rate: number) => (rate > 0 ? `${Math.min(62, 10 + rate * 150)}%` : '0%');
const score = (v: number | null) => (v === null ? '' : String(Math.round(v)));
const THIN_TITLE = 'Fewer than ten scored applications; shown for completeness';

/** One group on a 0 to 100 ruler: the band is the range, the dot the median. */
function ScoreRow({
  label,
  spread,
  color,
  onCite,
}: {
  label: string;
  spread: ScoreSpread;
  color: string;
  onCite: () => void;
}) {
  const spans = spread.min !== null && spread.max !== null && spread.max > spread.min;
  const summary = `median ${score(spread.median)}${spans ? `, range ${spread.min} to ${spread.max}` : ''}`;
  return (
    <div className={`ov-mrow${spread.thin ? ' thin' : ''}`} style={{ ['--k' as string]: color }}>
      <LinkButton
        onClick={onCite}
        title={`${label}\n${spread.thin ? THIN_TITLE : 'Show these applications'}`}
      >
        {label}
      </LinkButton>
      <span className="ov-mbar" role="img" aria-label={`${label}: ${summary}, ${spread.n} scored`}>
        {spans && (
          <span
            className="rng"
            style={{ left: `${spread.min}%`, width: `${spread.max! - spread.min!}%` }}
          />
        )}
        {spread.median !== null && <span className="med" style={{ left: `${spread.median}%` }} />}
      </span>
      <span className="v" title={`Score ${summary}`}>
        {score(spread.median)}
        <small>n {spread.n}</small>
      </span>
    </div>
  );
}

/**
 * Simplify Copilot's resume match score against the page's other data points:
 * outcome rates by score band (same window rule as Outcome comparisons), the
 * score by outcome reached, and the score by resume, role family, and so on.
 * Scores are sparse; each part says what is missing.
 */
export function ResumeMatchCard({
  view,
  onCite,
}: {
  view: ResumeMatchView;
  onCite: (label: string, ids: string[]) => void;
}) {
  const w = view.windowDays;
  const bands = view.bands.filter((b) => b.n > 0);
  const emptyBands = view.bands.filter((b) => b.n === 0).map((b) => b.label);
  const reached = view.reached.filter((r) => r.n > 0);
  const unreached = view.reached.filter((r) => r.n === 0).map((r) => r.label);
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const tooRecent =
    view.tooRecent > 0
      ? `${view.tooRecent} scored ${plural(view.tooRecent, 'application is', 'applications are')} younger than ${w} days; the first reaches ${w} days on ${formatEastern(view.maturesAt, 'date')}.`
      : '';
  const noBaseline =
    view.noBaseline > 0
      ? `${view.noBaseline} scored ${plural(view.noBaseline, 'application has', 'applications have')} no reliable submission time and never ${plural(view.noBaseline, 'enters', 'enter')} these rates.`
      : '';
  return (
    <Card>
      <CardHeader
        as="h3"
        icon={<Gauge className="h-4 w-4" aria-hidden="true" />}
        title={
          <span className="inline-flex items-center gap-1">
            Simplify resume match
            <InfoTip label="About the resume match score">
              Simplify scores the resume saved in its profile against the posting’s keywords, which
              is not always the resume that was uploaded. Scores are recorded since Dec 1, 2026, and
              only on pages where Simplify shows one (Work at a Startup pages have none). The band
              table uses the same window rule as Outcome comparisons: applications observed for at
              least the window, outcomes that arrived within it. The other rows count outcomes ever
              reached. Faint rows have fewer than ten scored applications. Associations are not
              causes: a higher score can go with roles, companies, or timing that differ in other
              ways.
            </InfoTip>
          </span>
        }
        subtitle={
          `${view.scored} of ${view.cohort} sent application${view.cohort === 1 ? '' : 's'} ` +
          `${plural(view.scored, 'has', 'have')} a score` +
          (view.median !== null ? ` · median ${score(view.median)}` : '')
        }
      />
      <div className="space-y-6 px-4 pb-5 pt-2 sm:px-5">
        {view.scored === 0 ? (
          <EmptyLine>
            {view.cohort === 0
              ? 'No sent applications in this view.'
              : 'No application in this view has a Simplify score yet. Scores are recorded since Dec 1, 2026, and only on pages where Simplify shows one.'}
          </EmptyLine>
        ) : (
          <>
            <div className="ov-rm">
              <section className="ov-rm-sec" aria-label="Outcomes by score band">
                <SectionLabel>Outcomes by score band</SectionLabel>
                {bands.length === 0 ? (
                  <EmptyLine>
                    No scored application has been observed for {w} days yet. {tooRecent} {noBaseline}
                  </EmptyLine>
                ) : (
                  <>
                    <p className="sub">
                      Observed for at least {w} days · outcomes within {w} days · brighter cell =
                      higher rate
                    </p>
                    <div className="overflow-x-auto">
                      <table className="ov-heat">
                        <thead>
                          <tr>
                            <th scope="col">Score</th>
                            <th scope="col" className="text-right">
                              n
                            </th>
                            {RESUME_MATCH_OUTCOMES.map((k) => (
                              <th key={k} scope="col">
                                {OUTCOME_LABEL[k]}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {bands.map((b) => (
                            <tr key={b.key} className={b.thin ? 'thin' : ''}>
                              <td>
                                <LinkButton
                                  onClick={() => onCite(`Resume match ${b.label}`, b.ids)}
                                  title={b.thin ? THIN_TITLE : 'Show these applications'}
                                >
                                  {b.label}
                                </LinkButton>
                              </td>
                              <td className="mono text-right text-xs tabular-nums text-slate-400">
                                {b.n}
                              </td>
                              {RESUME_MATCH_OUTCOMES.map((k) => (
                                <td
                                  key={k}
                                  className="c tabular-nums"
                                  style={{
                                    ['--k' as string]: HEAT[k],
                                    ['--p' as string]: heat(b.hits[k] / b.n),
                                  }}
                                >
                                  {b.hits[k]}/{b.n} · {pct(b.hits[k] / b.n)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {(emptyBands.length > 0 || tooRecent || noBaseline) && (
                      <p className="sub">
                        {emptyBands.length > 0 &&
                          `None observed yet in: ${emptyBands.join(', ')}. `}
                        {tooRecent} {noBaseline}
                      </p>
                    )}
                  </>
                )}
              </section>
              <section className="ov-rm-sec" aria-label="Score by outcome reached">
                <SectionLabel>Score by outcome reached</SectionLabel>
                {reached.length > 0 && (
                  <div className="ov-mrows">
                    {reached.map((r) => (
                      <ScoreRow
                        key={r.key}
                        label={r.label}
                        spread={r}
                        color={KEY[r.key]}
                        onCite={() => onCite(`Resume match · ${r.label}`, r.ids)}
                      />
                    ))}
                  </div>
                )}
                {unreached.length > 0 && (
                  <p className="sub">No scored applications yet under: {unreached.join(', ')}.</p>
                )}
              </section>
            </div>
            <section className="ov-rm-sec" aria-label="Score across the other data points">
              <SectionLabel>Score across the other data points</SectionLabel>
              <div className="ov-rm dims">
                {view.dimensions.map((d) => (
                  <div key={d.dimension} className="min-w-0">
                    <p className="sub">{d.label}</p>
                    <div className="ov-mrows">
                      {d.groups.map((g) => (
                        <ScoreRow
                          key={g.value}
                          label={g.value}
                          spread={g}
                          color="var(--em)"
                          onCite={() => onCite(`Resume match · ${d.label}: ${g.value}`, g.ids)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </Card>
  );
}
