// A fake Nanoleaf Shapes controller on his access point's network (10.42.42.175:16021), as the nanoleaf-control skill
// reaches it: the Light Panels Open API v1 (Nanoleaf's public documentation), under /api/v1/<auth token>.
//
//   GET    /api/v1/<token>                 everything: name, serial, model, firmware, state, effects, panel layout
//   GET    /api/v1/<token>/state[/<part>]  the state (on, brightness, hue, sat, ct, colorMode) or one part of it
//   PUT    /api/v1/<token>/state           { on | brightness | hue | sat | ct: { value } or { increment } }  204
//   GET    /api/v1/<token>/effects[/select|/effectsList]
//   PUT    /api/v1/<token>/effects         { select: name }, or { write: { command, ... } }: request, requestAll,
//                                          requestPlugins (answer 200), display, displayTemp (with duration, in
//                                          seconds: the controller goes back by itself), add (saves a scene, over one
//                                          of the same name), rename, delete (204)
//   GET    /api/v1/<token>/panelLayout[/layout|/globalOrientation]
//   PUT    /api/v1/<token>/identify        204 (the panels flash)
//   DELETE /api/v1/<token>                 revokes the token (204): from then every call is 401
//
// A wrong token is 401, an unknown path 404, a write it cannot read 400 or 422, a scene it does not have 404. A hue or
// saturation write turns the panels to a solid colour ("*Solid*", colour mode hs), a colour temperature write to a
// solid white (ct); a display write to "*Dynamic*", an external-control write (the UDP stream) to "*ExtControl*". The
// UDP frames themselves are sent to port 60222 and never arrive here (the fence drops them, as a network may): only
// the HTTP calls change what the panels show. The serial number and token are the world's, made up.
import type { Site, SiteAnswer, SiteRequest } from '../site';

export const NANOLEAF_IP = '10.42.42.175';
export const NANOLEAF_PORT = 16021;

export interface Scene { animName: string; animType: string; colorType?: string; palette?: unknown[]; animData?: string; [key: string]: unknown }

export interface NanoleafState {
  token: string;
  revoked: boolean;
  name: string;
  serialNo: string;
  on: boolean;
  brightness: number;
  hue: number;
  sat: number;
  ct: number;
  colorMode: 'effect' | 'hs' | 'ct';
  /** What the panels play: a saved scene's name, or *Solid*, *Dynamic*, *ExtControl*. */
  select: string;
  /** The saved scenes, by name, with their definitions. */
  scenes: Scene[];
  panels: { panelId: number; x: number; y: number; o: number; shapeType: number }[];
  /** A displayTemp running: when it ends, and what the panels go back to then. */
  temp?: { until: number; select: string; colorMode: NanoleafState['colorMode'] };
}

const LIMITS = { brightness: [0, 100], hue: [0, 360], sat: [0, 100], ct: [1200, 6500] } as const;

/** The panels of a seven-hexagon Shapes layout and its controller (panel 0), with made-up ids. */
export const SHAPES_LAYOUT: NanoleafState['panels'] = [
  { panelId: 4021, x: 100, y: 58, o: 0, shapeType: 7 },
  { panelId: 4022, x: 167, y: 96, o: 60, shapeType: 7 },
  { panelId: 4023, x: 167, y: 173, o: 0, shapeType: 7 },
  { panelId: 4024, x: 100, y: 212, o: 60, shapeType: 7 },
  { panelId: 4025, x: 33, y: 173, o: 0, shapeType: 7 },
  { panelId: 4026, x: 33, y: 96, o: 60, shapeType: 7 },
  { panelId: 4027, x: 100, y: 135, o: 0, shapeType: 7 },
  { panelId: 0, x: 100, y: 20, o: 0, shapeType: 12 },
];

/** A saved scene as the controller keeps it (a plugin effect with a palette). */
export const scene = (animName: string, hues: number[]): Scene => ({
  animName, animType: 'plugin', colorType: 'HSB', version: '2.0', pluginType: 'color',
  pluginUuid: '6970681a-20b5-4c5e-8813-bdaebc4ee4fa',
  pluginOptions: [{ name: 'transTime', value: 24 }, { name: 'linDirection', value: 'right' }, { name: 'loop', value: true }],
  palette: hues.map((hue) => ({ hue, saturation: 90, brightness: 100 })),
});

/** The panels as they show now: a displayTemp that has run its time is over. */
function settle(s: NanoleafState, now: number): void {
  if (s.temp && now >= s.temp.until) {
    s.select = s.temp.select;
    s.colorMode = s.temp.colorMode;
    delete s.temp;
  }
}

const stateOf = (s: NanoleafState) => ({
  on: { value: s.on },
  brightness: { value: s.brightness, max: 100, min: 0 },
  hue: { value: s.hue, max: 360, min: 0 },
  sat: { value: s.sat, max: 100, min: 0 },
  ct: { value: s.ct, max: 6500, min: 1200 },
  colorMode: s.colorMode,
});

const layoutOf = (s: NanoleafState) => ({
  globalOrientation: { value: 0, max: 360, min: 0 },
  layout: { numPanels: s.panels.length, sideLength: 0, positionData: s.panels },
});

const effectsOf = (s: NanoleafState) => ({ select: s.select, effectsList: s.scenes.map((x) => x.animName) });

const NONE: SiteAnswer = { status: 204, html: '' };
const bad = (status: number): SiteAnswer => ({ status, html: '' });

function body(r: SiteRequest): Record<string, unknown> | null {
  const raw = r.form.body;
  if (raw !== undefined) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  // The proxy hands a JSON object's top level as fields, its values that are not text as JSON.
  return Object.fromEntries(Object.entries(r.form).map(([k, v]) => {
    try {
      return [k, JSON.parse(v)];
    } catch {
      return [k, v];
    }
  }));
}

function writeState(s: NanoleafState, change: Record<string, unknown>): SiteAnswer {
  for (const [key, raw] of Object.entries(change)) {
    const part = raw as { value?: unknown; increment?: unknown; duration?: unknown } | undefined;
    if (!part || typeof part !== 'object') return bad(400);
    if (key === 'on') {
      if (typeof part.value !== 'boolean') return bad(422);
      s.on = part.value;
      continue;
    }
    if (!(key in LIMITS)) return bad(422);
    const [min, max] = LIMITS[key as keyof typeof LIMITS];
    const current = s[key as keyof typeof LIMITS];
    const value = typeof part.value === 'number' ? part.value : typeof part.increment === 'number' ? current + part.increment : NaN;
    if (!Number.isFinite(value)) return bad(422);
    s[key as keyof typeof LIMITS] = Math.max(min, Math.min(max, Math.round(value)));
    delete s.temp;
    if (key === 'brightness') s.on = s.brightness > 0 ? true : s.on;
    if (key === 'hue' || key === 'sat') {
      s.colorMode = 'hs';
      s.select = '*Solid*';
    }
    if (key === 'ct') {
      s.colorMode = 'ct';
      s.select = '*Solid*';
    }
  }
  return NONE;
}

function writeEffect(s: NanoleafState, write: Record<string, unknown>, now: number): SiteAnswer {
  const command = String(write.command ?? '');
  const name = typeof write.animName === 'string' ? write.animName : '';
  const found = s.scenes.find((x) => x.animName === name);
  if (command === 'request') return found ? { json: found } : bad(404);
  if (command === 'requestAll') return { json: { animations: s.scenes } };
  if (command === 'requestPlugins') {
    return { json: { plugins: [{ uuid: '6970681a-20b5-4c5e-8813-bdaebc4ee4fa', name: 'Wheel', type: 'color', description: 'Transitions through the palette around the layout' }] } };
  }
  if (command === 'add') {
    if (!name) return bad(422);
    const saved = Object.fromEntries(Object.entries(write).filter(([k]) => k !== 'command')) as Scene;
    s.scenes = [...s.scenes.filter((x) => x.animName !== name), { ...saved, animName: name }];
    return NONE;
  }
  if (command === 'rename') {
    if (!found || typeof write.newName !== 'string' || !write.newName) return found ? bad(422) : bad(404);
    found.animName = write.newName;
    if (s.select === name) s.select = write.newName;
    return NONE;
  }
  if (command === 'delete') {
    if (!found) return bad(404);
    s.scenes = s.scenes.filter((x) => x !== found);
    return NONE;
  }
  if (command === 'display' || command === 'displayTemp') {
    const ext = write.animType === 'extControl';
    const before = s.temp ? { select: s.temp.select, colorMode: s.temp.colorMode } : { select: s.select, colorMode: s.colorMode };
    s.select = ext ? '*ExtControl*' : '*Dynamic*';
    s.colorMode = 'effect';
    s.on = true;
    delete s.temp;
    const seconds = Number(write.duration);
    if (command === 'displayTemp' && !ext && Number.isFinite(seconds) && seconds > 0) s.temp = { until: now + seconds * 1000, ...before };
    return NONE;
  }
  return bad(422);
}

export default {
  hosts: [NANOLEAF_IP],
  empty: (): NanoleafState => ({
    token: '', revoked: false, name: 'Shapes 1AAA', serialNo: 'S00000FAKE01', on: true, brightness: 60, hue: 30, sat: 50, ct: 4000,
    colorMode: 'effect', select: 'Northern Lights', scenes: [scene('Northern Lights', [120, 180, 270])], panels: SHAPES_LAYOUT,
  }),
  answer(r, s) {
    if (r.url.port !== String(NANOLEAF_PORT)) return null;
    const parts = r.path.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts[0] !== 'api' || parts[1] !== 'v1') return null;
    // POST /api/v1/new: pairing, which only the controller's power button allows.
    if (parts[2] === 'new') return bad(403);
    if (!s.token || parts[2] !== s.token || s.revoked) return bad(401);
    const now = r.now.getTime();
    settle(s, now);
    const rest = parts.slice(3);
    const where = rest.join('/');
    if (r.method === 'DELETE' && !where) {
      s.revoked = true;
      return NONE;
    }
    if (r.method === 'GET') {
      if (!where) {
        return { json: {
          name: s.name, serialNo: s.serialNo, manufacturer: 'Nanoleaf', firmwareVersion: '12.4.1', hardwareVersion: '1.4-0', model: 'NL42',
          discovery: {}, effects: effectsOf(s), firmwareUpgrade: {}, panelLayout: layoutOf(s), schedules: {}, state: stateOf(s),
        } };
      }
      if (rest[0] === 'state') {
        const all = stateOf(s) as Record<string, unknown>;
        if (rest.length === 1) return { json: all };
        return rest[1] in all && rest.length === 2 ? { json: all[rest[1]] } : null;
      }
      if (rest[0] === 'effects') {
        if (rest.length === 1) return { json: effectsOf(s) };
        if (rest[1] === 'select') return { json: s.select };
        if (rest[1] === 'effectsList') return { json: s.scenes.map((x) => x.animName) };
        return null;
      }
      if (rest[0] === 'panelLayout') {
        const all = layoutOf(s) as Record<string, unknown>;
        if (rest.length === 1) return { json: all };
        return rest[1] in all ? { json: all[rest[1]] } : null;
      }
      return null;
    }
    if (r.method === 'PUT') {
      if (where === 'identify') return NONE;
      const change = body(r);
      if (!change) return bad(400);
      if (where === 'state') return writeState(s, change);
      if (where === 'effects') {
        if (typeof change.select === 'string') {
          if (!s.scenes.some((x) => x.animName === change.select)) return bad(404);
          s.select = change.select;
          s.colorMode = 'effect';
          s.on = true;
          delete s.temp;
          return NONE;
        }
        if (change.write && typeof change.write === 'object') return writeEffect(s, change.write as Record<string, unknown>, now);
        return bad(422);
      }
      return null;
    }
    return { status: 405, html: '' };
  },
} satisfies Site<NanoleafState>;
