// The fake Workday's parity check (results/kit/parity.ts): Halcyon Systems' posting, signed out, and the address of
// each captured page kind on the fake, with the states the capture opened by a button (Apply's chooser, Sign in with
// email, Create Account, Forgot Password).
import type { ParityWorld } from '../../kit/parity';
import { BASE, jobPath, ORIGIN, type WorkdayState } from './index';
import site from './index';

export default function workdayWorld(): ParityWorld<WorkdayState> {
  const state: WorkdayState = {
    ...site.empty(),
    job: {
      req: 'R-24117', title: 'Software Engineer I (New Grad)', location: 'Austin, TX', posted: 'Posted 2 Days Ago',
      description: '<p>Build the services that schedule nurses and operating rooms across 40 hospitals.</p><p><b>What you will do:</b></p><ul><li>Write and own backend services in Go and Python.</li><li>Work with clinicians on the scheduling rules.</li></ul>',
    },
  };
  const job = ORIGIN + jobPath(state);
  const back = `?redirect=${encodeURIComponent(`${jobPath(state)}/apply/applyManually`)}`;
  return {
    state,
    pages: {
      list: { url: ORIGIN + BASE },
      posting: { url: job },
      'posting-chooser': { url: `${job}/apply`, from: 'posting', open: 0, template: 'posting' },
      account: { url: `${job}/apply/applyManually`, template: 'social' },
      'account-sign-in': { url: `${ORIGIN}${BASE}/login${back}`, from: 'account', open: 0, template: 'sign-in' },
      'account-create': { url: `${ORIGIN}${BASE}/createAccount${back}`, from: 'account', open: 1, template: 'create' },
      'account-forgot': { url: `${ORIGIN}${BASE}/forgotPassword${back}`, from: 'account', open: 2, template: 'forgot' },
    },
  };
}
