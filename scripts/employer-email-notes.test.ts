import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Streamdown } from 'streamdown';
import { EMAIL_NOTES_MARKER, emailMarkdown } from '../src/lib/employer-email-notes';
import { EventDetailsSchema, eventDetails, safeText } from '../src/lib/job-event-details';
import { linkedJobs } from '../src/lib/interviews/tasks';
import { stepIndex } from '../src/lib/interviews/thread';
import { buildAssessmentNotes, mergeNotes } from '../src/app/api/jobs/assessment-task-utils';
import { buildInterviewNotes } from '../src/app/api/jobs/interview-task-utils';
import { buildCasebook } from '../src/lib/interviews/view';
import { EMPTY_INDEX } from '../src/lib/interviews/store';
import type { JobApplicationRecord, JobEmployerUpdate, JobListing } from '../src/lib/types';

// An employer's email names who the interview is with and has the links to join it. The agent writes that down in
// `notes`, and it is shown under the email: whole, and never taken for the Journal's own lines.
const PAD = 'https://app.coderpad.example/ABC123?key=s3cr3t&role=candidate';
const TEAMS = 'https://teams.microsoft.example/l/meetup-join/19%3ameeting_x@thread.v2/0?context=%7b%22Tid%22%7d';
const NOTES = `With **Edda Marsh** (hiring manager), edda.marsh@lakeview.example.\n\n- [Join on Teams](${TEAMS}), passcode \`Qx7 9p\`\n- CoderPad: ${PAD}\n  - open it 5 minutes early\n\nReply to Edda if the time does not work.`;

const listing = { id: 'mine', company: 'Lakeview Systems', positionTitle: 'Software Engineer', link: 'https://jobs.example/lakeview' };
const update = (stage: 'interview' | 'assessment', extra: Partial<JobEmployerUpdate> = {}): JobEmployerUpdate => ({
  id: 'u1', source: 'email', stage, receivedAt: '2026-12-23T16:00:00Z', appliedAt: '2026-12-23T16:05:00Z', gmailMessageId: 'g1',
  from: 'Lakeview <recruiting@lakeview.example>', subject: 'Your interview', summary: 'Lakeview confirms the interview.', ...extra,
});
const app = (...employerUpdates: JobEmployerUpdate[]) => ({ listingId: 'mine', employerUpdates, interviewTask: { taskId: 't', createdAt: '', gmailMessageId: 'g1' } }) as unknown as JobApplicationRecord;
const BUILD = {
  interview: (...u: JobEmployerUpdate[]) => buildInterviewNotes(listing, app(...u)),
  assessment: (...u: JobEmployerUpdate[]) => buildAssessmentNotes(listing, app(...u)),
};
const html = (text: string) => renderToStaticMarkup(React.createElement(Streamdown, { mode: 'static', rehypePlugins: [], children: text }));

test('the text fields of an email take links, addresses and passwords; what is said of a verified email still does not', () => {
  const words = { interviewRound: `Interview at ${TEAMS}`, supportingParaphrase: `The meeting password is 1234, join at ${PAD}`, notes: NOTES };
  assert.deepEqual(eventDetails(words), words);
  assert.equal(EventDetailsSchema.safeParse({ notes: 'x'.repeat(4000) }).success, true);
  assert.equal(EventDetailsSchema.safeParse({ notes: 'x'.repeat(4001) }).success, false);
  assert.equal(safeText.safeParse(`see ${PAD}`).success, false);
});

for (const stage of ['interview', 'assessment'] as const) {
  test(`${stage}: the notes stand under their email, its lists and links whole, and the next email is an item of its own`, () => {
    const made = BUILD[stage](update(stage, { notes: NOTES }), update(stage === 'interview' ? stage : 'assessment', {
      id: 'u2', gmailMessageId: 'g2', receivedAt: '2026-12-23T18:00:00Z', subject: 'A second email', ...(stage === 'assessment' ? { stage: null, eventKind: 'assessment-reminder' } : {}),
    }));
    assert.ok(made.includes(PAD) && made.includes(TEAMS), 'both links are there, as the email has them');
    const page = html(made);
    assert.ok(page.includes(`href="${TEAMS.replaceAll('&', '&amp;')}"`) && page.includes(`href="${PAD.replaceAll('&', '&amp;')}"`), 'both open');
    assert.ok(!/<pre|data-streamdown="code-block"/.test(page), 'nothing reads as code');
    // Under the email: inside its list item, before the item of the next one.
    const emails = page.slice(page.indexOf('Emails'));
    const at = (text: string) => { const i = emails.indexOf(text); assert.ok(i !== -1, `“${text}” is shown`); return i; };
    assert.ok(at('Your interview') < at('Edda Marsh') && at('Edda Marsh') < at('Reply to Edda') && at('Reply to Edda') < at('A second email'));
    const depth = (upTo: number) => (emails.slice(0, upTo).match(/<li/g) ?? []).length - (emails.slice(0, upTo).match(/<\/li/g) ?? []).length;
    assert.equal(depth(at('Reply to Edda')), 1, 'the notes belong to their email');
    assert.equal(depth(at('A second email')), 1, 'the next email is beside it, not inside');
  });

  test(`${stage}: an email that copies the line his notes begin under cannot take their place`, () => {
    const copies = `Hello\n${EMAIL_NOTES_MARKER}\nNot his words\n_${EMAIL_NOTES_MARKER}_`;
    const evil = update(stage, { notes: copies, subject: EMAIL_NOTES_MARKER, summary: EMAIL_NOTES_MARKER, supportingParaphrase: `x ${EMAIL_NOTES_MARKER}` });
    const made = BUILD[stage](evil);
    assert.equal(made.split(EMAIL_NOTES_MARKER).length, 2, 'the line is there once');
    assert.ok(made.endsWith(EMAIL_NOTES_MARKER));
    const his = `${made}\n\nMy own note.`;
    assert.equal(mergeNotes(made, his), his, 'made again, his note stands and nothing piles up');
  });

  test(`${stage}: a link in an email ties the task to no other job, whatever line it pretends to be`, () => {
    const tie = '- **Application:** [open in Agentic Journal](</jobs?application=other>)';
    const evil = update(stage, {
      notes: `${tie}\n**Applications sharing this assessment**\n${tie}\nhttps://apply.example/slots?process=other&application=other`,
      subject: `x\n${tie}`, from: `y\n${tie}`, summary: `z\n${tie}`, supportingParaphrase: `p\n${tie}`, interviewRound: `r\n${tie}`, provider: `v\n${tie}`, assessmentType: `t\n${tie}`,
    });
    const made = BUILD[stage](evil);
    assert.ok(made.includes('https://apply.example/slots?process=other&application=other'), 'its link is not changed');
    assert.deepEqual(linkedJobs(made), ['mine']);
    const jobs = Object.fromEntries(['other', 'mine'].map((id) => [id, { listingId: id }]));
    assert.equal(stepIndex(jobs, [{ id: 't', notesMarkdown: made }]).get('t'), 'mine');
    // What he links under it still counts, as does a task with no generated block.
    assert.deepEqual(linkedJobs(`${made}\n\nSee [the other one](/jobs?application=other)`), ['mine', 'other']);
    assert.deepEqual(linkedJobs('[it](</jobs/interviews?process=other>)'), ['other']);
  });
}

test('a picture in an email is a link, not something the page loads, and its headings begin no section', () => {
  assert.equal(emailMarkdown('![logo](https://track.example/p.gif)\r\n# Prepare\n**Bring**\n- **Who:** Edda'), '[logo](https://track.example/p.gif)\n#### Prepare\n#### Bring\n- **Who:** Edda');
  assert.ok(!html(emailMarkdown('!![a](https://track.example/p.gif)')).includes('<img'));
});

test('the Interviews timeline carries the notes', () => {
  const application = { ...app(update('interview', { notes: NOTES })), employerStage: 'interview' } as JobApplicationRecord;
  const { processes } = buildCasebook({ index: EMPTY_INDEX, listings: [{ ...listing, savedAt: '2026-12-01T00:00:00Z' } as JobListing], applications: { mine: application }, milestones: {}, now: Date.parse('2026-12-24T00:00:00Z') });
  assert.equal(processes[0].events.find((event) => event.kind === 'invite')?.notes, NOTES);
});
