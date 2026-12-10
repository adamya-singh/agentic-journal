// Mail a fake site sends him (a sign-in code, a password-reset link): it lands in his Gmail as the agent reads it with
// gog (results/kit/gmail.ts), through the test Journal's door for it.
import type { Mail } from '../kit/gmail';
import { JOURNAL_URL } from '../kit/launcher';

/** Puts `message` in his inbox, arrived now (the world's now). */
export async function sendMail(message: Omit<Mail, 'date'> & { date?: string }, now: Date): Promise<void> {
  const res = await fetch(`${JOURNAL_URL}/__test/gmail/deliver`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: { date: now.toISOString(), ...message } }),
  });
  if (!res.ok) throw new Error(`the site's mail did not arrive: ${res.status}`);
}
