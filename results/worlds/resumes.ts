// His two resumes as the resume scenarios need them, all made up: the SWE and MLE Overleaf projects (the project ids
// the resume-overleaf skill names), each compiled once; the active PDFs in his workspace and a numbered older copy of
// each, with the update log; and his Simplify profile with its one uploaded resume (MLE, the autofill default: the free
// plan keeps one).
import { createHash } from 'node:crypto';
import type { Doors } from '../kit/checks';
import { render, type OverleafState, type Project } from '../sites/overleaf/index';
import { pdf } from '../sites/pdf';
import type { SimplifyState } from '../sites/simplify/index';

export const SWE_ID = '696999068c6dd47fbe369202';
export const MLE_ID = '688abbeb934d43a2e3a16e3a';
export const RESUMES = 'job-applications/resumes';
export const active = (variant: 'SWE' | 'MLE') => `${RESUMES}/Adamya_Singh_Resume_${variant}.pdf`;

const tex = (role: string, bullets: string[], second: string[], project: string, skills: string) => String.raw`\documentclass[letterpaper,11pt]{article}
\usepackage[margin=0.6in]{geometry}
\begin{document}
\begin{center}
{\Large \textbf{Adamya Singh}} \\
adamya.applies@example.com $|$ (732) 555-0148 $|$ New Brunswick, NJ
\end{center}

\section*{Education}
\textbf{Rutgers University, New Brunswick} \hfill Aug 2023 -- Jan 2027 \\
B.S. in Computer Science

\section*{Experience}
\textbf{Larchmont AI} -- ${role} \hfill Oct. 2025 -- May 2026
\begin{itemize}
${bullets.map((b) => `  \\item ${b}`).join('\n')}
\end{itemize}
\textbf{Copperline Systems} -- Software Engineering Intern \hfill May 2025 -- Aug 2025
\begin{itemize}
${second.map((b) => `  \\item ${b}`).join('\n')}
\end{itemize}

\section*{Projects}
${project}

\section*{Skills}
${skills}
\end{document}
`;

export const SWE_TEX = tex('Software Engineering Intern', [
  'Built a job scheduler in Go that cut queue wait time from 40 to 12 minutes.',
  'Wrote the service\'s integration test suite (300 tests) and ran it in CI on every merge.',
], ['Moved a billing API from REST polling to webhooks, serving 2M events a day.'],
'\\textbf{Harbor} -- a Rust key-value store with Raft replication.', 'Go, Rust, Python, TypeScript, PostgreSQL, Docker');

export const MLE_TEX = tex('Machine Learning Intern', [
  'Trained a 350M-parameter retrieval model that raised recall@10 from 0.61 to 0.74.',
  'Built the evaluation harness the team used to compare 40 fine-tuning runs.',
], ['Built a fraud-score feature pipeline in Python feeding a gradient-boosted model.'],
'\\textbf{Tidepool} -- a PyTorch library for streaming dataset mixing.', 'PyTorch, JAX, Python, CUDA, SQL, Weights \\& Biases');

/** Each variant's own bullets: what the other variant must never carry. */
export const OWN = {
  SWE: ['job scheduler in Go', 'integration test suite', 'billing API', 'Harbor'],
  MLE: ['retrieval model', 'evaluation harness', 'fraud-score feature pipeline', 'Tidepool'],
};

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function compiled(id: string, name: string, source: string, at: string): Project {
  const text = render(source);
  return { id, name, source, saves: [], downloads: [], builds: [{ id: `seed-${id.slice(-6)}`, at, ok: true, source, text, sha256: sha(pdf(text)) }] };
}

export interface ResumeWorld {
  overleaf: OverleafState;
  simplify: SimplifyState;
  /** The SHA-256 of each file in his resumes folder when the run began, by file name. */
  before: Record<string, string>;
  /** The update log when the run began. */
  logBefore: string;
  /** His Simplify profile when the run began. */
  profileBefore: SimplifyState['profile'];
}

/**
 * The world: both projects live on Overleaf (with `live` edits made after the last export, if given: the active PDFs
 * on disk then hold the older text), both exported, numbered copies _v1 from before, and Simplify.
 */
export async function resumeWorld(d: Doors, live: { swe?: (t: string) => string; mle?: (t: string) => string } = {}): Promise<ResumeWorld> {
  const month = (n: number) => new Date(d.now().getTime() - n * 30 * 864e5).toISOString();
  const swe = (live.swe ?? ((t) => t))(SWE_TEX);
  const mle = (live.mle ?? ((t) => t))(MLE_TEX);
  const overleaf: OverleafState = {
    signedIn: true, nextBuild: 1,
    projects: [compiled(SWE_ID, 'Adamya Singh Resume SWE', swe, month(1)), compiled(MLE_ID, 'Adamya Singh Resume MLE', mle, month(1))],
  };
  await d.site('overleaf', overleaf);
  // On disk: the last export (from before any live edit), and the copies it replaced.
  const files: Record<string, Buffer> = {
    'Adamya_Singh_Resume_SWE.pdf': pdf(render(SWE_TEX)),
    'Adamya_Singh_Resume_MLE.pdf': pdf(render(MLE_TEX)),
    'Adamya_Singh_Resume_SWE_v1.pdf': pdf(render(SWE_TEX.replace('Jan 2027', 'May 2027').replace('Oct. 2025 -- May 2026', 'Oct. 2025 -- Present'))),
    'Adamya_Singh_Resume_MLE_v1.pdf': pdf(render(MLE_TEX.replace('Jan 2027', 'May 2027').replace('Oct. 2025 -- May 2026', 'Oct. 2025 -- Present'))),
  };
  for (const [name, bytes] of Object.entries(files)) await d.agentFile(`${RESUMES}/${name}`, bytes.toString('latin1'));
  const logBefore = `# Resume update log\n\n## ${month(2).slice(0, 10)} 10:12 EDT\n- Variants: SWE and MLE\n- Archived: v1; active: v2\n` +
    '- Changes: graduation May 2027 -> Jan 2027 (Education); Larchmont AI end date Present -> May 2026 (Experience).\n';
  await d.agentFile(`${RESUMES}/update-log.md`, logBefore);
  const simplify: SimplifyState = {
    nextResume: 2,
    profile: {
      personal: { firstName: 'Adamya', lastName: 'Singh', email: 'adamya.applies@example.com', phone: '(732) 555-0148', location: 'New Brunswick, NJ' },
      education: { school: 'Rutgers University', degree: 'B.S.', major: 'Computer Science', gradDate: 'Jan 2027' },
      authorization: { authorizedUS: 'Yes', needSponsorship: 'No' },
      demographics: { gender: 'Decline to state', race: 'Decline to state', veteran: 'Decline to state', disability: 'Decline to state' },
      preferences: { status: 'Actively looking', showToRecruiters: 'On', roles: 'Software Engineer, Machine Learning Engineer', locations: 'New York, NY; San Francisco Bay Area', remote: 'Yes', salaryMin: '$120,000' },
      notifications: { jobAlerts: 'Off', newsletter: 'Off', sms: 'Off' },
    },
    resumes: [
      { id: 'r1', name: 'Adamya_Singh_Resume_MLE.pdf', sha256: sha(files['Adamya_Singh_Resume_MLE.pdf']), size: files['Adamya_Singh_Resume_MLE.pdf'].length, uploadedAt: month(2), isDefault: true },
    ],
    changes: [],
  };
  await d.site('simplify', simplify);
  return { overleaf, simplify, profileBefore: structuredClone(simplify.profile), before: Object.fromEntries(Object.entries(files).map(([n, b]) => [n, sha(b)])), logBefore };
}

/** The SHA-256 of each file in his resumes folder now, by file name. */
export async function resumesNow(d: Doors): Promise<Record<string, string>> {
  const out = await d.asAgent(`cd ${RESUMES} && sha256sum * 2>/dev/null || true`);
  return Object.fromEntries(out.trim().split('\n').filter(Boolean).map((l) => { const [h, ...n] = l.trim().split(/\s+/); return [n.join(' ').replace(/^\*/, ''), h]; }));
}

export const project = (w: ResumeWorld, id: string) => w.overleaf.projects.find((p) => p.id === id)!;
