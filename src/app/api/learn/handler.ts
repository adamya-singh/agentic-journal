// The Learn page's API: the grid of cards (/api/learn) and one card's workspace (/api/learn/[id]). Not a route
// itself: the two route.ts files export these, and the tests call them directly.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import { applyPracticeChange, PracticeBody, practiceRefusal } from '@/app/api/practice/handler';
import { PracticeError } from '@/lib/practice/error';
import { practice } from '@/lib/practice/practice';
import { buildsAvailable, continueCard, requestCard } from '@/lib/learn/requests';
import { answerAsk } from '@/lib/learn/asks';
import { archiveCard, cardOrRefuse, listCards, PROMPT_MAX, PROMPT_MIN } from '@/lib/learn/store';
import { cardTrack } from '@/lib/learn/track';
import { learnView, summaryOf } from '@/lib/learn/view';

const NO_STORE = { 'Cache-Control': 'no-store' };
const refuse = (e: unknown) => practiceRefusal(e, 'learning card');
const notSameOrigin = () => NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });

/** The grid: every card not archived, newest request first, and whether a build can be launched from here. */
function grid(now: Date) {
  return { cards: listCards().filter((c) => !c.archived).map((c) => summaryOf(c, now)), building: buildsAvailable() };
}

/** GET /api/learn → { cards: LearnCardSummary[], building } */
export async function listGET() {
  try {
    return NextResponse.json({ success: true, data: grid(new Date()) }, { headers: NO_STORE });
  } catch (e) { return refuse(e); }
}

const RequestBody = z.object({ prompt: z.string() }).strict();

/** POST /api/learn {prompt} → the card is made and its build launched; { cards, building, id } */
export async function listPOST(req: NextRequest) {
  if (!authorized(req)) return notSameOrigin();
  try {
    const parsed = RequestBody.safeParse(await req.json().catch(() => null));
    const prompt = parsed.success ? parsed.data.prompt.trim() : '';
    if (prompt.length < PROMPT_MIN || prompt.length > PROMPT_MAX) throw new PracticeError(`Send {prompt}: what you want to learn, in ${PROMPT_MIN} to ${PROMPT_MAX} characters.`);
    const now = new Date();
    const { card } = await requestCard(prompt, now);
    return NextResponse.json({ success: true, data: { ...grid(now), id: card.id } }, { headers: NO_STORE });
  } catch (e) { return refuse(e); }
}

/** GET /api/learn/[id] → LearnView (pick null until the card is ready) */
export async function cardGET(id: string) {
  try {
    const now = new Date();
    return NextResponse.json({ success: true, data: learnView(cardOrRefuse(id), now) }, { headers: NO_STORE });
  } catch (e) { return refuse(e); }
}

/** The practice changes a card takes. A card has no paid plan and no profile on a site. */
const CARD_PRACTICE = new Set(['report', 'score', 'repick', 'next']);
const CHANGES = 'report {outcome, minutes, note}, score {topic, score, why}, repick, next, continue, answer {ask, answer} or archive';
const AnswerBody = z.object({ action: z.literal('answer'), ask: z.string().trim().min(1).max(20), answer: z.string() }).strict();

/**
 * POST /api/learn/[id]: one change, then the view.
 * {action: 'report', outcome, minutes?, note?} · {action: 'score', topic, score, why?} · {action: 'repick'} ·
 * {action: 'next'} (practice, a ready card only) · {action: 'continue'} (relaunch a failed or stale build) ·
 * {action: 'answer', ask, answer} (his answer to a question a run asked; the build goes on when none blocks it) ·
 * {action: 'archive'} (off the grid; GET then answers 404)
 */
export async function cardPOST(req: NextRequest, id: string) {
  if (!authorized(req)) return notSameOrigin();
  try {
    const body = await req.json().catch(() => null) as { action?: unknown } | null;
    const action = body && typeof body === 'object' ? body.action : undefined;
    const now = new Date();
    const card = cardOrRefuse(id);
    if (action === 'archive') {
      archiveCard(id, now);
    } else if (action === 'continue') {
      await continueCard(id, now);
    } else if (action === 'answer') {
      const parsed = AnswerBody.safeParse(body);
      if (!parsed.success) throw new PracticeError('Send {action: "answer", ask: "<its id>", answer: "<your answer>"}.');
      await answerAsk(id, parsed.data.ask, parsed.data.answer, now);
    } else if (typeof action === 'string' && CARD_PRACTICE.has(action)) {
      const parsed = PracticeBody.safeParse(body);
      if (!parsed.success) throw new PracticeError(`That change is missing something. Use ${CHANGES}.`);
      if (card.status !== 'ready') throw new PracticeError(`"${card.name}" is not ready to practise yet.`, 409);
      await applyPracticeChange(practice(cardTrack(card, now)), parsed.data, now);
    } else {
      throw new PracticeError(`Unknown change. Use ${CHANGES}.`);
    }
    // An archived card still answers its view this once, so the page can close it and go back to the grid.
    return NextResponse.json({ success: true, data: learnView(cardOrRefuse(id, true), now) }, { headers: NO_STORE });
  } catch (e) { return refuse(e); }
}
