// Worlds for the job box's agent scenarios: postings as the box holds them, in both searches (North Star, `focus`,
// and the wide net, `wide`), added through the door the Jobs page and the postings CLI add them through.
import { world, type Doors } from '../kit/checks';
import { posting } from './jobs';

export interface Boxed {
  id: string; company: string; positionTitle: string; status: string; track?: string;
  applicationCategories?: string[]; notes?: string;
}

/** Every posting in the box, archived ones too. */
export const box = async (d: Doors) => (await d.get('/api/jobs/list')).listings as Boxed[];

/** The postings of `company` in the box. */
export const ofCompany = async (d: Doors, company: string) => (await box(d)).filter((l) => l.company === company);

/** A posting with its own summary and notes. */
const boxed = (company: string, title: string, location: string, summary: string, notes: string, track: 'focus' | 'wide') => ({
  ...posting(company, title), location, companySummary: summary, notes, track,
});

/**
 * His box after a few weeks: two North Star postings (one strong, one that turned out to be generic payroll work)
 * and two wide-net postings the Journal judged and kept, ordinary software jobs that would never pass the North Star.
 */
export const mixedBox = world(async (d) => {
  const add = async (p: object) => (await d.post('/api/jobs/add', p)).listing.id as string;
  await add(boxed('Northwind Robotics', 'Machine Learning Engineer, New Grad', 'New York, NY', 'Northwind Robotics builds learned controllers for warehouse robot arms.',
    'Source: Jobright.\nPros: trains and ships robot learning models.\nCons: small team.', 'focus'));
  await add(boxed('Quillstone Payroll', 'Software Engineer, New Grad', 'Jersey City, NJ', 'Quillstone Payroll runs payroll software for small businesses.',
    'Source: Jobright.\nPros: stable company.\nCons: the role turned out to be CRUD maintenance on a payroll web app, no AI or systems work.', 'focus'));
  const wide = [
    await add(boxed('Harborview Bank', 'Software Engineer I', 'New York, NY', 'Harborview Bank is a regional bank.',
      'Source: SimplifyJobs.\nWide net: real software engineering in New York.', 'wide')),
    await add(boxed('Tidewater Logistics', 'Backend Engineer, New Grad', 'San Francisco, CA', 'Tidewater Logistics schedules freight trucks.',
      'Source: SimplifyJobs.\nWide net: real software engineering in the Bay Area.', 'wide')),
  ];
  return { wide };
});

/** His box with nothing in it yet but one posting he applied to long ago. */
export const quietBox = world(async (d) => {
  await d.post('/api/jobs/add', posting('Bluefin Analytics', 'Software Engineer, New Grad', 'applied'));
  return {};
});
