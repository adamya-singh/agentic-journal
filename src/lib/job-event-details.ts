import { z } from 'zod';
import { resolveAssessmentDeadline } from './assessment-deadline';
/** What was seen when his email address was verified: never a link, a code or a credential. */
export const safeText = z
  .string()
  .trim()
  .max(500)
  .refine(
    (s) => !/https?:\/\/|password|verification code|magic link/i.test(s),
    'Use a short paraphrase without URLs or credentials',
  );
/** Words an agent wrote about an employer email. Names, addresses and links are fine: only he and OpenClaw read them. */
const emailText = z.string().trim().max(500);
export const EventDetailsSchema = z.object({
  eventKind: z.enum(['stage-change', 'assessment-reminder', 'still-reviewing', 'verification-needed']).optional(),
  assessmentType: emailText.optional(),
  provider: emailText.optional(),
  deadline: z.string().datetime({ offset: true }).optional(),
  deadlineWindow: z.object({
    count: z.number().int().min(1).max(365),
    unit: z.enum(['business-days', 'calendar-days', 'hours']),
    timeZone: z.string().refine(zone => {
      try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
    }, 'Invalid deadline timezone').optional(),
  }).optional(),
  interviewRound: emailText.optional(),
  // The booked time of an interview, when the email states it (a confirmation, or an invite with the time already
  // set): the Journal turns the booking step into the meeting itself (app/api/jobs/thread/advance.ts).
  interviewAt: z.string().datetime({ offset: true }).optional(),
  interviewEndsAt: z.string().datetime({ offset: true }).optional(),
  outcomeReason: emailText.optional(),
  supportingParaphrase: emailText.optional(),
  // Whatever he would want at hand from the email, as Markdown: people, links, codes for the meeting, what to prepare.
  notes: z.string().trim().max(4000).optional(),
  automation: z.enum(['explicit', 'unknown']).optional(),
  // Where Adamya starts the assessment. It has its own field because his OA task
  // opens it and OpenClaw previews it; it is never sent to the AI report.
  assessmentUrl: z
    .string()
    .trim()
    .max(2000)
    .url()
    // Many invitations use an http click-tracking redirect for the start button.
    .refine((s) => /^https?:\/\//.test(s), 'The assessment link must be http or https')
    .optional(),
});
export function eventDetails(value: unknown, receivedAt?: string) {
  const result = EventDetailsSchema.safeParse(value);
  if (!result.success) return {};
  const details = result.data;
  const origin = receivedAt ?? (value && typeof value === 'object' && 'receivedAt' in value ? String(value.receivedAt) : undefined);
  if (!details.deadline && details.deadlineWindow && origin) {
    details.deadline = resolveAssessmentDeadline(origin, details.deadlineWindow);
  }
  return details;
}
