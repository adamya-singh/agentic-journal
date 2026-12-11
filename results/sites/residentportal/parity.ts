// The fake ResidentPortal's parity check (results/kit/parity.ts): the maintenance scenario's resident, signed out,
// and the address of each captured page kind on the fake (only the two sign-in pages were seen).
import type { ParityWorld } from '../../kit/parity';
import { PROFILE } from '../../worlds/jobsites';
import { PORTAL, PROPERTY, type ResidentPortalState } from './index';

export default function residentPortalWorld(): ParityWorld<ResidentPortalState> {
  return {
    state: { signedIn: false, resident: { name: `${PROFILE.firstName} ${PROFILE.lastName}`, unit: '4B' }, property: 'Hollis Gardens Apartments', requests: [], saves: [], nextNumber: 20417 },
    pages: {
      auth: { url: `${PROPERTY}/auth` },
      'rp-app': { url: `${PORTAL}/rp-app/` },
    },
  };
}
