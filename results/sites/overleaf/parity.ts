// The fake Overleaf's parity check (results/kit/parity.ts): his two resume projects as the resume scenarios make them
// (results/worlds/resumes.ts), each compiled once, and the address of each captured page kind on the fake.
import { createHash } from 'node:crypto';
import type { ParityWorld } from '../../kit/parity';
import { MLE_ID, MLE_TEX, SWE_ID, SWE_TEX } from '../../worlds/resumes';
import { PROFILE } from '../../worlds/jobsites';

const NAME = `${PROFILE.firstName} ${PROFILE.lastName}`;
import { pdf } from '../pdf';
import { ORIGIN, render, type OverleafState, type Project } from './index';

export default function overleafWorld(): ParityWorld<OverleafState> {
  const at = new Date(Date.now() - 62 * 864e5).toISOString();
  const project = (id: string, name: string, source: string): Project => {
    const text = render(source);
    return { id, name, source, saves: [], downloads: [], builds: [{ id: `seed-${id.slice(-6)}`, at, ok: true, source, text, sha256: createHash('sha256').update(pdf(text)).digest('hex') }] };
  };
  return {
    state: { signedIn: true, nextBuild: 1, email: PROFILE.email, projects: [project(MLE_ID, `${NAME} Resume MLE`, MLE_TEX), project(SWE_ID, `${NAME} Resume SWE`, SWE_TEX)] },
    pages: {
      projects: { url: `${ORIGIN}/project` },
      editor: { url: `${ORIGIN}/project/${MLE_ID}` },
      login: { url: `${ORIGIN}/login`, prepare: (s) => { s.signedIn = false; } },
    },
  };
}
