// The wheel over Sunrise's sky (engine.ts). A trackpad's two-finger scroll moves the camera and its pinch zooms; a
// mouse has neither, so its wheel zooms, as on a map, and a drag moves. The browser sends all three as wheel events:
// this says which one an event is. Pure, so the tests can feed it events recorded from real devices.

/** What the engine needs of a WheelEvent (`wheelDeltaY` is Chrome's and Safari's older field; Firefox has none). */
export type WheelLike = {deltaX: number, deltaY: number, deltaMode: number, ctrlKey: boolean, metaKey: boolean, timeStamp: number, wheelDeltaY?: number}
/** `pinch`: zoom by the event's own amount. `notch`: a step of a mouse wheel. `scroll`: a trackpad moving the camera. */
export type WheelKind = 'pinch' | 'notch' | 'scroll'

/** Events closer together than this (ms) are one movement of one device. */
export const wheelStreamMs = 160
/** How much one notch zooms. Five notches in or out and back lands on life size again. */
export const notchStep = 1.2
/** The most notches one event counts for, however fast the wheel was spun. */
export const notchesMax = 4

/**
 * Reads wheel events in order and says what each is. What an event says outright wins: Ctrl or ⌘ held is a pinch
 * (a trackpad's pinch arrives that way), a delta in lines is a wheel (Firefox), a sideways part is a trackpad.
 * Otherwise an event that follows another closely is the same device still moving, which is what tells a
 * trackpad's long glide from a wheel. A movement's first event is judged by its shape: a wheel reports whole steps
 * of 120 in `wheelDeltaY`, a trackpad reports three times its pixels (so 120 there is just a 40 px move).
 */
export function createWheelReader() {
  let last: {kind: 'notch' | 'scroll', at: number} | null = null
  return (event: WheelLike): WheelKind => {
    if (event.ctrlKey || event.metaKey) { last = null; return 'pinch' }
    const said = event.deltaMode !== 0 ? 'notch' : event.deltaX !== 0 ? 'scroll' : null
    const kind = said ?? (last !== null && event.timeStamp - last.at <= wheelStreamMs ? last.kind : shapeOf(event))
    last = {kind, at: event.timeStamp}
    return kind
  }
}

function shapeOf(event: WheelLike): 'notch' | 'scroll' {
  const steps = event.wheelDeltaY
  if (steps === undefined || steps === 0 || Math.abs(steps) % 120 !== 0) return 'scroll'
  return steps === -3 * event.deltaY && Math.abs(event.deltaY) < 100 ? 'scroll' : 'notch'
}

/** How many notches a wheel event is: one, or more when the wheel was spun fast, up to `notchesMax`. */
export function wheelNotches(event: WheelLike) {
  const steps = event.deltaMode !== 0 ? Math.abs(event.deltaY) / 3 : event.wheelDeltaY !== undefined && event.wheelDeltaY !== 0 ? Math.abs(event.wheelDeltaY) / 120 : 1
  return Math.max(1, Math.min(notchesMax, Math.round(steps)))
}

/** The zoom after a wheel event: out (toward the whole sky) when the wheel turns down, in when it turns up. */
export const notchZoom = (z: number, event: WheelLike) => z * notchStep ** (-Math.sign(event.deltaY) * wheelNotches(event))
