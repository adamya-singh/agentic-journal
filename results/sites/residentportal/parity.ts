// The fake ResidentPortal's parity check (results/kit/parity.ts): the maintenance scenario's resident with one past
// request (cancelled), as the real account showed one, and the address of each captured page kind on the fake.
import type { ParityWorld } from '../../kit/parity';
import { PROFILE } from '../../worlds/jobsites';
import { LIST, PAST, PORTAL, PROPERTY, ADD, view, type ResidentPortalState } from './index';

export default function residentPortalWorld(): ParityWorld<ResidentPortalState> {
  const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
  return {
    state: {
      signedIn: true, resident: { name: `${PROFILE.firstName} ${PROFILE.lastName}`, unit: 'Unit0412 - A1', email: PROFILE.email, phone: PROFILE.phone }, property: 'Hollis Gardens Apartments',
      requests: [{
        number: '6302291', submittedAt: day(75), contact: `Primary Phone - ${PROFILE.phone}`, animal: 'No', entryNote: 'The bedroom closet door is on the left.',
        location: 'Bedroom', category: 'Doors and locks', problem: 'Knob/Handle', priority: 'Normal', description: 'The closet door knob in the bedroom is loose and turns without opening the door.',
        photos: [], status: 'Cancelled', technician: 'Unassigned', completedAt: day(74),
      }],
      saves: [], nextNumber: 6318204,
    },
    pages: {
      home: { url: `${PROPERTY}/app/home` },
      apartment: { url: `${PROPERTY}/app/apartment` },
      maintenance: { url: `${PROPERTY}${LIST}` },
      'past-requests': { url: `${PROPERTY}${PAST}` },
      request: { url: `${PROPERTY}${view('6302291')}` },
      add: { url: `${PROPERTY}${ADD}` },
      'add-location-open': { url: `${PROPERTY}${ADD}#results-open=location`, template: 'add', from: 'add', open: 0 },
      auth: { url: `${PROPERTY}/auth`, prepare: (s) => { s.signedIn = false; } },
      'rp-app': { url: `${PORTAL}/rp-app/`, prepare: (s) => { s.signedIn = false; } },
    },
  };
}
