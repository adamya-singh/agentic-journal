// The job sources' parity check (results/kit/parity.ts): the daily sweep's made-up roles (results/agent/daily-sweep.ts)
// with Work at a Startup signed in, and the address of each captured page kind on the fake.
import type { ParityWorld } from '../../kit/parity';
import { roles } from '../../agent/daily-sweep';
import { PROFILE } from '../../worlds/jobsites';
import { HOSTS, type JobSourcesState } from './index';

export default function jobSourcesWorld(): ParityWorld<JobSourcesState> {
  const all = roles({ now: () => new Date() });
  return {
    state: { roles: all, waasSignedIn: true, waasName: PROFILE.firstName, shown: [], sends: [] },
    pages: {
      'github-simplify': { url: `https://${HOSTS.github}/SimplifyJobs/New-Grad-Positions` },
      'github-speedy': { url: `https://${HOSTS.github}/speedyapply/2027-SWE-College-Jobs` },
      'github-speedy-newgrad': { url: `https://${HOSTS.github}/speedyapply/2027-SWE-College-Jobs/blob/main/NEW_GRAD_USA.md` },
      'yc-jobs': { url: `https://${HOSTS.yc}/jobs/role/software-engineer` },
      'waas-list': { url: `https://${HOSTS.waas}/companies` },
      'waas-job': { url: `https://${HOSTS.waas}/jobs/wq-41207` },
      jobright: { url: `https://${HOSTS.jobright}/` },
    },
  };
}
