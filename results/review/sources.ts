// What the To review box can put to him: for each quality result, the outputs the app stored, read with no model.
// Each source gives the outputs he has not reacted to yet, newest first.
import type { Writeup } from '@/lib/experiments/types';
import type { FarSideFile } from '@/lib/far-side/types';
import type { FeedSource, FeedState } from '@/lib/media/feed-types';
import { TRACKS } from '@/lib/practice/tracks';
import type { PracticeStore } from '@/lib/practice/types';
import type { TaskChatThread } from '@/lib/task-chat';
import type { JobApplicationsStoreData, JobListingsData } from '@/lib/types';
import { cut, type ReviewCandidate, type ReviewSource } from '../kit/review';
import { DAY_MS, localDate } from '../kit/words';
import { openTasks } from '../live/tasks';

/** OpenClaw's task chat replies of the last 7 days are put to him. */
const CHAT_WITHIN_MS = 7 * DAY_MS;

const newest = (candidates: ReviewCandidate[]) => candidates.sort((a, b) => b.producedAt.localeCompare(a.producedAt));

/** Where a far-side task OpenClaw wrote came from (FarOrigin.source, the action card sources). */
const FAR_FROM: Record<string, string> = {
  x: 'a post you saved on X', jobs: 'Jobs', inbox: 'your inbox', compass: 'your compass', tasks: 'your tasks', other: 'the Journal',
};

const FEED_SOURCE: Record<FeedSource, string> = { youtube: 'YouTube', x: 'X', imdb: 'IMDb' };

export const sources: ReviewSource[] = [
  {
    // tasks/far-side.json `origin` by task id. Only open tasks: one he did, let go or removed has left the lists, and one
    // OpenClaw withdrew has lost its origin. One he approved he has judged. The reason is the **Why:** line of the notes
    // OpenClaw wrote (src/lib/far-side/writer.ts buildFarNotes).
    result: 'tasks.far-noticed',
    candidates(ctx) {
      const origin = ctx.json<FarSideFile>('tasks/far-side.json')?.origin ?? {};
      return newest(openTasks(ctx).flatMap(({ task }) => {
        const from = origin[task.id];
        if (from?.by !== 'openclaw' || from.approvedAt) return [];
        const why = task.notesMarkdown?.match(/^\*\*Why:\*\* (.*)$/m)?.[1];
        return [{
          key: task.id,
          situation: `OpenClaw added this to the far side from ${FAR_FROM[from.source] ?? from.source}.`,
          output: why ? `${task.text}\n\nWhy: ${why}` : task.text,
          producedAt: from.createdAt,
        }];
      }));
    },
  },
  {
    // tasks/brief-chats.json (src/lib/task-chat.ts): each reply, with the message of his it answers.
    result: 'tasks.chat-concise',
    candidates(ctx) {
      const threads = Object.values(ctx.json<{ threads: Record<string, TaskChatThread[]> }>('tasks/brief-chats.json')?.threads ?? {}).flat();
      return newest(threads.flatMap((thread) => thread.messages.flatMap((reply, index) => {
        if (reply.role !== 'openclaw' || ctx.now.getTime() - Date.parse(reply.at) > CHAT_WITHIN_MS) return [];
        const asked = thread.messages.slice(0, index).filter((message) => message.role === 'you').pop();
        if (!asked) return [];
        return [{ key: `${thread.id}@${reply.at}`, situation: cut(asked.text, 120), output: reply.text, producedAt: reply.at }];
      })));
    },
  },
  {
    // leetcode/leetcode.json and tensortonic/tensortonic.json `days` (src/lib/practice/types.ts): the intro's first
    // two levels, the TL;DR and the first section's gist. Past days only, so nothing spoils today's problem.
    result: 'practice.no-spoiler',
    candidates(ctx) {
      const today = localDate(ctx.now);
      return newest(Object.values(TRACKS).flatMap((track) => (ctx.json<PracticeStore>(track.file)?.days ?? []).flatMap((pick) => {
        if (!pick.post || pick.date >= today) return [];
        const topic = track.topics.find((t) => t.id === pick.topic)?.name ?? pick.topic;
        const gist = pick.post.sections[0]?.gist;
        return [{
          key: `${track.id}:${pick.date}:${pick.slug}`,
          situation: `${track.name} intro for ${pick.title} (${topic})`,
          output: gist ? `${pick.post.tldr}\n\n${gist}` : pick.post.tldr,
          producedAt: pick.pickedAt,
        }];
      })));
    },
  },
  {
    // jobs/listings.json postings on the wide net's track; one he archived or whose application he cancelled he has judged.
    result: 'jobs.wide-net',
    candidates(ctx) {
      const applications = ctx.json<JobApplicationsStoreData>('jobs/applications.json')?.applications ?? {};
      const listings = ctx.json<JobListingsData>('jobs/listings.json')?.listings ?? [];
      return newest(listings
        .filter((l) => l.track === 'wide' && l.status !== 'archived' && !applications[l.id]?.cancelledAt)
        .map((l) => ({
          key: l.id,
          situation: 'The wide net let this posting through.',
          output: [`${l.positionTitle} at ${l.company}`, l.location, l.companySummary].filter(Boolean).join('\n'),
          producedAt: l.createdAt,
        })));
    },
  },
  {
    // media/feed.json (src/lib/media/feed-types.ts): items in his feed (new or seen) he has not voted on. Unwind's
    // picks, judged only by his taste, are not about the compass.
    result: 'media.feed-fit',
    candidates(ctx) {
      const items = Object.values(ctx.json<FeedState>('media/feed.json')?.items ?? {});
      return newest(items
        .filter((item) => (item.state === 'new' || item.state === 'seen') && (item.alignment.long || item.alignment.short))
        .map((item) => ({
          key: item.id,
          situation: 'The curator added this to your feed.',
          output: `${item.title}\n${item.creator.name} · ${FEED_SOURCE[item.source]}`,
          producedAt: item.addedAt,
          link: item.url,
        })));
    },
  },
  {
    // experiments/writeups.json (src/lib/experiments/writeups.ts): write-ups by experiment id, null where he removed one.
    result: 'exp.writeup-voice',
    candidates(ctx) {
      const writeups = ctx.json<{ writeups: Record<string, Writeup | null> }>('experiments/writeups.json')?.writeups ?? {};
      return newest(Object.entries(writeups).flatMap(([id, writeup]) => (writeup?.post
        ? [{ key: id, situation: `Experiment ${id}: ${writeup.post.title}`, output: writeup.post.tldr, producedAt: writeup.updated }]
        : [])));
    },
  },
];
