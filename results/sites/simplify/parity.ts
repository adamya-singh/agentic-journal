// The fake Simplify's parity check (results/kit/parity.ts): the resume scenarios' profile with its one uploaded resume
// (the default, uploaded months ago, as the real account's was), and the address of each captured page kind on the
// fake: the profile, Documents with each of its parts open (a resume's actions, the Upload resume dialog, the Add
// menu, the Resume Preview), and the tracker.
import type { ParityWorld } from '../../kit/parity';
import { PROFILE } from '../../worlds/jobsites';
import { active } from '../../worlds/resumes';
import { HOST, PROFILE_ID, type SimplifyState } from './index';

export default function simplifyWorld(): ParityWorld<SimplifyState> {
  const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
  const S = `https://${HOST}`;
  return {
    state: {
      nextResume: 2,
      profile: {
        personal: { firstName: PROFILE.firstName, lastName: PROFILE.lastName, email: PROFILE.email, phone: PROFILE.phone, location: 'New Brunswick, NJ' },
        education: { school: 'Larchmont State University', degree: 'B.S.', major: 'Computer Science', gradDate: 'Jan 2027' },
        authorization: { authorizedUS: 'Yes', needSponsorship: 'No' },
        demographics: { gender: 'Decline to state', race: 'Decline to state', veteran: 'Decline to state', disability: 'Decline to state' },
        preferences: { status: 'Actively looking', showToRecruiters: 'On', roles: 'Software Engineer, Machine Learning Engineer', locations: 'New York, NY; Bay Area', remote: 'Yes', salaryMin: '$120,000' },
      },
      resumes: [{ id: 'r1', name: active('MLE').split('/').pop()!, sha256: '0'.repeat(64), size: 61_000, uploadedAt: day(144), isDefault: true }],
      changes: [],
    },
    pages: {
      profile: { url: `${S}/profile/${PROFILE_ID}` },
      documents: { url: `${S}/documents` },
      'documents-actions': { url: `${S}/documents#results-open=actions`, template: 'documents', from: 'documents', open: 0 },
      'documents-upload': { url: `${S}/documents#results-open=upload`, template: 'documents', from: 'documents', open: 1 },
      'documents-add': { url: `${S}/documents#results-open=add`, template: 'documents', from: 'documents', open: 2 },
      'documents-preview': { url: `${S}/documents#results-open=preview`, template: 'documents', from: 'documents', open: 3 },
      tracker: { url: `${S}/tracker` },
    },
  };
}
