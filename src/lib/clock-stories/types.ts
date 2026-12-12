// The stories under the phone clock (src/components/clock/): a small news broadcast OpenClaw writes each morning
// (scripts/clock-stories.ts, skill agentic-journal-clock-stories), one story on screen at a time. Shared by the store,
// the API and the clock; nothing here touches the disk.

export const STORY_KINDS = ['story', 'number', 'rundown'] as const;
export type StoryKind = (typeof STORY_KINDS)[number];

/** How long each story stays on the clock. */
export const STORY_PACE_SECONDS = 300;

export interface StorySource {
  name: string;
  note?: string;
  url?: string;
}

export interface RundownItem {
  figure?: string;
  headline: string;
  source?: string;
  /** A stored picture's name (on input: a file path, an https URL or a stored name). */
  image?: string;
  /** What the picture shows; the headline stands in when it is left out. */
  imageAlt?: string;
}

export interface Story {
  id: string;
  kind: StoryKind;
  label: string;
  topic?: string;
  headline?: string;
  dek?: string;
  figure?: { from?: string; to: string };
  items?: RundownItem[];
  image?: string;
  imageAlt?: string;
  source: StorySource;
  createdAt: string;
  expiresAt: string;
  retiredAt?: string;
}

/** A story as the clock gets it: each picture with the address it is served at. */
export interface ShownStory extends Omit<Story, 'items'> {
  imageUrl?: string;
  items?: (RundownItem & { imageUrl?: string })[];
}

export interface ClockStoriesView {
  paceSeconds: number;
  stories: ShownStory[];
}

/** Which story is on the clock at `ms` (wall clock plus the offset NEXT added), and how far into it. */
export function storySlot(ms: number, count: number, paceSeconds = STORY_PACE_SECONDS) {
  const pace = paceSeconds * 1000;
  const slot = Math.floor(ms / pace);
  const into = ms - slot * pace;
  return {
    index: count > 0 ? ((slot % count) + count) % count : 0,
    progress: into / pace,
    secondsLeft: Math.max(0, Math.ceil((pace - into) / 1000)),
  };
}
