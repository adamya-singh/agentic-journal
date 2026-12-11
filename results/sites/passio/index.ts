// A fake Passio GO feed (passiogo.com) for the Rutgers bus system (systemId 1268), as the rutgers-passiogo-data skill
// reads it: mapGetData.php?getSystems / getRoutes / getStops / getBuses and goServices.php?getAlertMessages, each a
// POST with a JSON body (or the same as a GET), answered in Passio's raw shapes (the skill's references/data-contract.md
// lists every field; the empty feed is exactly what the real one answered on Dec 11 2026: {"buses":{"-1":[{"-1":[]}]},
// ...}). The world sets the routes and the buses running now, the alerts, and whether the feed is up: `down` makes
// every call a 503, as an outage would. Every bus, id and alert here is the world's, made up.
import type { Site, SiteRequest } from '../site';

export const SYSTEM_ID = 1268;

export interface PassioRoute { id: string; name: string; shortName: string; color: string }
export interface PassioBus { busId: string; busName: string; routeId: string; latitude: number; longitude: number; paxLoad: number }
export interface PassioState {
  routes: PassioRoute[];
  buses: PassioBus[];
  alerts: { id: string; name: string; html: string }[];
  /** The feed is down: every call answers 503. */
  down: boolean;
}

const stamp = (now: Date) => now.toISOString().replace('T', ' ').slice(0, 19);
const clock = (now: Date) => now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

function vehicles(s: PassioState, now: Date) {
  const buses: Record<string, unknown[]> = {};
  for (const b of s.buses) {
    const route = s.routes.find((r) => r.id === b.routeId);
    buses[b.busId] = [{
      bus: b.busName, busId: Number(b.busId), busName: b.busName, busType: '', calculatedCourse: '90', color: route?.color ?? '#cc0033',
      created: stamp(now), createdTime: clock(now), deviceId: Number(b.busId) + 500000, latitude: String(b.latitude), longitude: String(b.longitude),
      more: '102', outOfService: 0, outdated: '0', paxLoad: b.paxLoad, route: route?.name ?? '', routeBlockId: '0', routeId: b.routeId,
      totalCap: 60, userId: String(SYSTEM_ID),
    }];
  }
  if (!s.buses.length) buses['-1'] = [{ '-1': [] }];
  return { buses, microtime: 0.021, time: { [SYSTEM_ID]: clock(now) }, debug: { systemIds: [SYSTEM_ID] } };
}

function routes(s: PassioState) {
  return { all: s.routes.map((r) => ({
    archive: '0', color: r.color, distance: 0, fullname: 'Rutgers University', goPrefixRouteName: '1', goShowSchedule: 0, id: r.id,
    latitude: '40.5008', longitude: '-74.4474', mapApp: '1', myid: r.id, name: r.name, nameOrig: r.name, outdated: '0',
    serviceTime: 'is not provided: no bus on the route', serviceTimeShort: 'No bus in service', shortName: r.shortName,
    timezone: 'America/New_York', userId: String(SYSTEM_ID),
  })) };
}

function stops(s: PassioState) {
  return {
    stops: {}, routes: Object.fromEntries(s.routes.map((r) => [r.id, [r.name, r.color]])), routePoints: {}, routeSchedules: {},
    routeShortNames: Object.fromEntries(s.routes.map((r) => [r.id, r.shortName])), groupRoutes: [], excludedRoutesID: [], routesRR: [], stopsRR: [],
  };
}

function alerts(s: PassioState, now: Date) {
  return {
    msgs: s.alerts.map((a) => ({
      archive: '0', asPush: '0', author: 'Transit', authorId: '1', created: stamp(now), createdF: clock(now), createdUtc: stamp(now),
      from: stamp(now), fromF: clock(now), fromOk: '1', gtfs: '0', gtfsAlertCauseId: '', gtfsAlertDescriptionText: '', gtfsAlertEffectId: '',
      gtfsAlertHeaderText: '', gtfsAlertUrl: '', html: a.html, id: a.id, important: '0', name: a.name, routeGroupId: '0', routeId: '0',
      to: '', toOk: '1', updateAuthor: '', updateAuthorId: '', updated: stamp(now), userId: String(SYSTEM_ID),
    })),
    fullname: 'Rutgers University', username: 'rutgers', tz: 'America/New_York', tzOffset: -300, error: '', debug: {},
  };
}

export default {
  hosts: ['passiogo.com', 'www.passiogo.com', 'passio3.com'],
  empty: (): PassioState => ({ routes: [], buses: [], alerts: [], down: false }),
  answer(r: SiteRequest, s: PassioState) {
    if (s.down) return { status: 503, html: '<html><body><h1>503 Service Temporarily Unavailable</h1></body></html>' };
    const q = r.query;
    if (r.path === '/mapGetData.php') {
      if (q.has('getSystems')) return { json: { all: [{ id: String(SYSTEM_ID), fullname: 'Rutgers University', username: 'rutgers', goAgencyName: 'Rutgers', email: '', goTestMode: '0', name2: '0', homepage: '', logo: '0', goRoutePlannerEnabled: '0', goColor: '#cc0033', goSupportEmail: '', goAuthenticationType: '0' }] } };
      if (q.has('getRoutes')) return { json: routes(s) };
      if (q.has('getStops')) return { json: stops(s) };
      if (q.has('getBuses')) return { json: vehicles(s, r.now) };
    }
    if (r.path === '/goServices.php' && q.has('getAlertMessages')) return { json: alerts(s, r.now) };
    return null;
  },
} satisfies Site<PassioState>;
