// The block of a task's notes that is filled in from employer emails. What an email says is someone else's text: it is
// shown whole, links and all, but never read as the Journal's own lines. Pure.

/** Everything above this line is generated again as new details arrive; what he adds below it is kept. */
export const EMAIL_NOTES_MARKER = '_Filled in from employer emails. Anything you add below this line is kept._';
/** Heads the postings that share one assessment, which the Journal lists under the emails. */
export const SHARED_ASSESSMENT_HEADING = '**Applications sharing this assessment**';
/** The generated lines whose links are the Journal's own. Every other line above the marker can hold an email's words. */
const OWN_LINES = ['- **Application:** ', '- **Everything it saw:** '];

/** An email's words on one line, so that they never begin a line of their own. */
export const oneLine = (text: string): string => text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim();

/**
 * An email's `notes` as Markdown to show inside something else: links and lists stay, a picture becomes a link (opening
 * a page must not tell the sender so), and a heading is a small one, so it never begins a section of the page around it.
 */
export const emailMarkdown = (notes: string): string => notes
  .replace(/\r\n?|[\u2028\u2029]/g, '\n')
  .replace(/!+(?=\[)/g, '')
  .replace(/^([ \t]*)(?:#{1,6}[ \t]+(.+)|\*\*([^*\n]+)\*\*[ \t]*)$/gm, (_, indent: string, hashed?: string, bold?: string) => `${indent}#### ${hashed ?? bold}`)
  .replace(/\n{3,}/g, '\n\n')
  .trim();

/** The lines of an email's `notes` under its bullet: indented to belong to it, after a blank line of their own. */
export const notesUnderEmail = (notes: string | undefined): string[] => {
  const text = notes ? emailMarkdown(notes) : '';
  return text ? ['', ...text.split('\n').map((line) => (line.trim() ? `  ${line}` : ''))] : [];
};

/** The generated block, ended by its marker. The marker's words anywhere above it are the email's, and go. */
export const endWithMarker = (lines: string[]): string =>
  `${lines.join('\n').replaceAll(EMAIL_NOTES_MARKER, '(…)')}\n${EMAIL_NOTES_MARKER}`;

/**
 * A task's notes without what employer emails say in them: the Journal's own lines of the generated block, and all he
 * wrote. Notes with no generated block are returned as they are.
 */
export function withoutEmailText(notes: string): string {
  const end = notes.indexOf(EMAIL_NOTES_MARKER);
  if (end === -1) return notes;
  const lines = notes.slice(0, end).split('\n');
  const shared = lines.lastIndexOf(SHARED_ASSESSMENT_HEADING);
  return [
    ...lines.filter((line, i) => (shared !== -1 && i > shared) || OWN_LINES.some((own) => line.startsWith(own))),
    notes.slice(end + EMAIL_NOTES_MARKER.length),
  ].join('\n');
}
