// What the Learn page reads: a card on the grid (LearnCardSummary) and a card's workspace (LearnView). The practice
// part is the shared engine's view of the card's track; a card adds its own words, the item behind the pick (its
// question and worked answer) and how ready he is.
import { practice } from '../practice/practice.ts';
import { rankTopics, targetOf } from '../practice/roi.ts';
import { attemptAt, pickOf, readStore, streakOf, todayOf, triesOn, upNext } from '../practice/store.ts';
import type { PracticeStore, SkillState } from '../practice/types.ts';
import { askView } from './intake.ts';
import { blockingAsks, isStale, openAsks } from './store.ts';
import { cardTrack, daysLeft } from './track.ts';
import type { LearnCard, LearnCardSummary, LearnView } from './types.ts';

/**
 * 0-100: how far his scores are to their targets, weighted by importance. Each topic counts its importance times
 * min(1, score / target); null until the card is ready.
 */
export function readinessOf(card: LearnCard, skills: Record<string, SkillState>): number | null {
  if (card.status !== 'ready' || card.topics.length === 0) return null;
  let sum = 0, weight = 0;
  for (const t of card.topics) {
    const score = skills[t.id]?.score ?? 3;
    sum += t.importance * Math.min(1, score / targetOf(t));
    weight += t.importance;
  }
  return weight > 0 ? Math.round((100 * sum) / weight) : null;
}

/** Items he has tried, and solved alone, at least once (counting only items still on the card). */
function itemCounts(card: LearnCard, store: PracticeStore) {
  const slugs = new Set(card.items.map((i) => i.slug));
  const tried = new Set<string>(), alone = new Set<string>();
  for (const a of store.attempts) {
    if (!slugs.has(a.slug)) continue;
    tried.add(a.slug);
    if (a.outcome === 'alone') alone.add(a.slug);
  }
  return { tried: tried.size, alone: alone.size };
}

/** A card on the grid. Reads only: nothing is picked or written for it. */
export function summaryOf(card: LearnCard, now = new Date()): LearnCardSummary {
  const track = cardTrack(card, now);
  const store = readStore(track);
  const today = todayOf(now);
  const ready = card.status === 'ready';
  const up = ready ? upNext(track, now) : null;
  const item = up ? card.items.find((i) => i.slug === up.slug) : undefined;
  const { tried, alone } = itemCounts(card, store);
  return {
    id: card.id, name: card.name, goal: card.goal, deadline: card.deadline, daysLeft: daysLeft(card, now),
    status: card.status, stale: isStale(card, now), progress: card.progress.slice(-5), error: card.error,
    prompt: card.request.prompt, requestedAt: card.request.at,
    topics: card.topics.length, items: card.items.length, tried, alone,
    readiness: readinessOf(card, store.skills),
    today: triesOn(store, today),
    streak: streakOf(store.attempts, today),
    next: up ? { title: up.title, topic: card.topics.find((t) => t.id === up.topic)?.name ?? up.topic, kind: item?.kind ?? up.kind ?? '' } : null,
    weakest: ready
      ? rankTopics(track, store.skills, now).slice(0, 3).map((roi) => ({
        name: card.topics.find((t) => t.id === roi.topic)?.name ?? roi.topic, score: store.skills[roi.topic]?.score ?? track.startScore, target: roi.target,
      }))
      : [],
    asks: openAsks(card).map(askView),
    needsYou: card.status !== 'ready' && blockingAsks(card).length > 0,
  };
}

/**
 * A card's workspace. On a ready card today gets its pick by the rule when it has none, and a current pick whose
 * item OpenClaw has since dropped (untried) is replaced; the pick's post is the item's, read live, so an item
 * rewritten shows at once. A card that is not ready has no pick.
 */
export function learnView(card: LearnCard, now = new Date()): LearnView {
  const track = cardTrack(card, now);
  const p = practice(track);
  const ready = card.status === 'ready';
  if (ready) {
    p.ensureToday(now);
    const store = p.readStore();
    const current = pickOf(store, todayOf(now));
    if (current && !attemptAt(store, current) && !card.items.some((i) => i.slug === current.slug)) {
      try { p.repick(now); } catch { /* nothing else left: the pick stays */ }
    }
  }
  const view = p.viewOf(now);
  const pick = ready ? view.pick : null;
  const item = pick ? card.items.find((i) => i.slug === pick.slug) ?? null : null;
  const store = p.readStore();
  const { alone } = itemCounts(card, store);
  return {
    ...view,
    pick: pick ? { ...pick, post: item?.post ?? pick.post, ...(item ? { kind: item.kind } : {}) } : null,
    attempt: ready ? view.attempt : null,
    card: {
      id: card.id, name: card.name, goal: card.goal, deadline: card.deadline, daysLeft: daysLeft(card, now),
      basis: card.basis, status: card.status, sources: card.sources.map((s) => ({ ...s })), readiness: readinessOf(card, store.skills),
      asks: openAsks(card).map(askView),
    },
    item: item ? { kind: item.kind, origin: item.origin, minutes: item.minutes, question: item.question, answer: item.answer, sources: item.sources } : null,
    today: view.today,
    left: card.items.length - alone,
  };
}
