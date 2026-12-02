// Sunrise's far side (press the sun): every open task with no deadline, at a distance from the sun that is its rank
// by payoff (lib/far-side ranks them; the page gets them best first). "far" already means far in time in this code
// (farDays, the `far` mote), so this is the far *side*.
// - The far side has two halves (farsideHalves): Level Up, Recharge and Life are under the sun, every other slice
//   above the horizon. Each half is ranked on its own.
// - Above, the first sixteen seats of the ranking are forms on the four rings, 3, 4, 4 and 5 from the inside, in
//   order. Under the sun there are thirteen, on the second to fourth rings.
// - A project with ten or more tasks in one slice (a course's whole plan) is one bundle: its best task may hold one
//   seat, and the rest are one light that opens on a press, so a long series can never fill the rings.
// - A slice with tasks but no seat still gets its sector: a placeholder slot with no width, placed last.
// - Everything past the seats is a light (motes.ts, kind `ranked`), further out the lower it ranks.
// Pure: the engine (components/sunrise/engine.ts) draws it.
import type {HorizonItem} from '@/lib/horizon'
import {UNPLACED_SLICE, type FarSlice, type FarTask} from '@/lib/far-side/types'
import {groupCount, maximumHours, slotCount} from './geometry.ts'

export const ringZones = ['ignition', 'climb', 'altitude', 'orbit'] as const
// The hours where the far side's (and the outer rings') Climb and Altitude end, for the ring program.
export const farBounds = {climb: 156, altitude: 324} as const
/** A place within one of the four rings, as hours for the ring program: `through` is 0 at the ring's inner edge. */
export function ringHours(ring: number, through: number) {
  const {climb, altitude} = farBounds
  return ring === 0 ? through * 48 : ring === 1 ? 48 + through * (climb - 48) : ring === 2 ? climb + through * (altitude - climb) : altitude + through * 1500
}

/** How many forms each ring holds, nearest the sun first. */
export const farsideSeats = [3, 4, 4, 5] as const
/** A run of one project's tasks this long in one slice is one bundle. */
export const bundleFrom = 10
/** A task OpenClaw added and he has not approved is a teaser at most: never the lead (attention-reference.ts: a hook starts at 22 of 64). */
export const theirsSalience = 20 / 64
/** The placeholder that holds a slice's sector when none of its tasks has a seat: `slice:<key>`. */
const phantomPrefix = 'slice:'
export const isPhantom = (id: string) => id.startsWith(phantomPrefix)
export const unplacedName = 'Not placed yet'

export interface FarsideSlice {key: string, name: string, about: string, fluid: boolean}
export interface FarsideEntry {task: FarTask, rank: number, slice: string} // rank: 0 is the best payoff now
export interface FarsideBundle {id: string, slice: string, project: string, rank: number, tasks: FarsideEntry[]}
export interface FarsideSplit {
  slices: FarsideSlice[] // the drawn slices, in order: only those with tasks
  ring: (FarsideEntry & {position: number})[] // the seats, in ranking order; position is the seat
  phantoms: string[] // slice keys that have tasks but no seat
  rest: FarsideEntry[] // every other task that is not in a bundle: a light of its own, in ranking order
  bundles: FarsideBundle[] // the rest of each long run, in the order of its first light
  total: number // every far-side task
}

/** The seat a ranking position takes: its ring, and how far through the ring (its seats share it evenly). */
export function farsideSeat(position: number): {ring: number, through: number} {
  let start = 0
  for (let ring = 0; ring < farsideSeats.length; ring++) {
    const seats = farsideSeats[ring]!
    if (position < start + seats || ring === farsideSeats.length - 1) {
      const index = Math.max(0, Math.min(seats - 1, position - start))
      return {ring, through: (index + 0.5) / seats}
    }
    start += seats
  }
  return {ring: 3, through: 1}
}

/**
 * The slices drawn, in his order: every named slice, and one more for tasks whose slice is not among them (no place
 * yet and no rule slice found). The ring program holds eight.
 */
export function farsideSlices(slices: readonly FarSlice[], tasks: readonly FarTask[]): FarsideSlice[] {
  let out = slices.filter(slice => slice.name.trim() !== '' && slice.key !== UNPLACED_SLICE)
    .map(slice => ({key: slice.key, name: slice.name, about: slice.about, fluid: slice.fluid})).slice(0, groupCount)
  const known = new Set(out.map(slice => slice.key))
  if (tasks.some(task => !known.has(task.slice))) {
    out = out.slice(0, groupCount - 1)
    out.push({key: UNPLACED_SLICE, name: unplacedName, about: 'Tasks OpenClaw has not placed yet.', fluid: false})
  }
  return out
}

/** The far side's tasks cut into seats on the rings (`room` of them), placeholders, lights and bundles. */
export function farsideSplit(tasks: readonly FarTask[], slices: readonly FarSlice[], room: number = slotCount): FarsideSplit {
  const all = farsideSlices(slices, tasks)
  const known = new Set(all.map(slice => slice.key))
  const entries: FarsideEntry[] = tasks.map((task, rank) => ({task, rank, slice: known.has(task.slice) ? task.slice : UNPLACED_SLICE}))
  const runOf = (entry: FarsideEntry) => entry.task.project === undefined || entry.task.project === '' ? null : `${entry.slice}\u0000${entry.task.project}`
  const runs = new Map<string, number>()
  for (const entry of entries) { const run = runOf(entry); if (run !== null) runs.set(run, (runs.get(run) ?? 0) + 1) }
  const bundled = (entry: FarsideEntry) => { const run = runOf(entry); return run !== null && (runs.get(run) ?? 0) >= bundleFrom }
  // The best `room` of the ranking, a run counting once.
  const seatsFor = (room: number) => {
    const seated: FarsideEntry[] = []
    const runSeated = new Set<string>()
    for (const entry of entries) {
      if (seated.length >= room) break
      if (bundled(entry)) {
        const run = runOf(entry)!
        if (runSeated.has(run)) continue
        runSeated.add(run)
      }
      seated.push(entry)
    }
    return seated
  }
  const drawn = all.filter(slice => entries.some(entry => entry.slice === slice.key))
  // A placeholder takes a seat, so fewer seats can leave another slice without one: settle on a count that holds.
  let phantoms: string[] = []
  let seated = seatsFor(room)
  for (let guard = 0; guard <= groupCount; guard++) {
    const missing = drawn.filter(slice => !seated.some(entry => entry.slice === slice.key)).map(slice => slice.key)
    phantoms = missing
    const left = Math.max(0, room - missing.length)
    if (seated.length <= left) break
    seated = seatsFor(left)
  }
  const seatedIds = new Set(seated.map(entry => entry.task.id))
  const rest: FarsideEntry[] = []
  const bundles = new Map<string, FarsideBundle>()
  for (const entry of entries) {
    if (seatedIds.has(entry.task.id)) continue
    if (!bundled(entry)) { rest.push(entry); continue }
    const run = runOf(entry)!
    let bundle = bundles.get(run)
    if (bundle === undefined) {
      bundle = {id: `bundle:far:${entry.slice}:${entry.task.project}`, slice: entry.slice, project: entry.task.project!, rank: entry.rank, tasks: []}
      bundles.set(run, bundle)
    }
    bundle.tasks.push(entry)
  }
  return {slices: drawn, ring: seated.map((entry, position) => ({...entry, position})), phantoms, rest, bundles: [...bundles.values()], total: entries.length}
}

/**
 * The slices drawn under the sun: what he wants for himself (Level Up, Recharge, Life), where the want sections were
 * before the far side took them. His bets, school and OpenClaw's fluid slices stay above the horizon.
 */
export const underSliceKeys: ReadonlySet<string> = new Set(['level-up', 'recharge', 'life'])
/** How many forms each ring under the sun holds, from the second ring out: the first is too short an arc past the ground's strip. */
export const underSeats = [4, 4, 5] as const
export const underSeatCount = underSeats.reduce((sum, seats) => sum + seats, 0)

/** The seat a ranking position takes under the sun: its ring (1 to 3) and how far through it. */
export function underSeat(position: number): {ring: number, through: number} {
  let start = 0
  for (let index = 0; index < underSeats.length; index++) {
    const seats = underSeats[index]!
    if (position < start + seats || index === underSeats.length - 1) {
      const at = Math.max(0, Math.min(seats - 1, position - start))
      return {ring: index + 1, through: (at + 0.5) / seats}
    }
    start += seats
  }
  return {ring: 3, through: 1}
}

export interface FarsideHalves {above: FarsideSplit, under: FarsideSplit}

/**
 * The far side in its two halves: above the horizon and under the sun. Each is its own ranking, so the best of what
 * is above sits by the sun above it and the best of what is under sits by it below. A rank is a place in its half.
 */
export function farsideHalves(tasks: readonly FarTask[], slices: readonly FarSlice[]): FarsideHalves {
  const below = new Set(slices.filter(slice => underSliceKeys.has(slice.key) && slice.name.trim() !== '').map(slice => slice.key))
  return {
    above: farsideSplit(tasks.filter(task => !below.has(task.slice)), slices.filter(slice => !below.has(slice.key))),
    under: farsideSplit(tasks.filter(task => below.has(task.slice)), slices.filter(slice => below.has(slice.key)), underSeatCount),
  }
}

/** A seated task as the ring program reads it: its ring and place in the ring are its seat, its subject its slice. */
export function farsideItem(entry: FarsideEntry, position: number, sliceName: string): HorizonItem {
  const {ring, through} = farsideSeat(position)
  const {task} = entry
  return {
    id: task.id, listType: task.listType, title: task.title, short: task.short, label: sliceName, group: entry.slice,
    weight: 3, due: '', implied: false, hours: ringHours(ring, through), zone: ringZones[ring]!, day: '', left: '',
  }
}

/** The placeholder that holds a slice's sector: on the outer ring, after everything, and no width. */
export function phantomItem(slice: string): HorizonItem {
  return {
    id: `${phantomPrefix}${slice}`, listType: 'want-to-do', title: '', short: '', label: '', group: slice,
    weight: 1, due: '', implied: false, hours: maximumHours, zone: 'orbit', day: '', left: '',
  }
}

/**
 * How much a seated task matters, 0 to 1, from its seat alone: the best leads, the next few open as hooks and
 * teasers, and one he has not approved is a teaser at most.
 */
export function farsideSalience(position: number, theirs: boolean): number {
  const value = Math.max(0.05, 0.62 - 0.045 * position)
  return theirs ? Math.min(theirsSalience, value) : value
}

/**
 * Each slice's weight for the ring program, so that a slice is as wide as its share of every far-side task (its
 * lights need the room), never a sliver, and never narrower than its own forms need. The program makes a slice
 * max(1.25, its slots) × its weight wide; weights are 1/16 to 4 on a 1/16 grid.
 */
export function sliceWeights(split: FarsideSplit): Map<string, number> {
  const slots = new Map<string, number>()
  for (const entry of split.ring) slots.set(entry.slice, (slots.get(entry.slice) ?? 0) + 1)
  for (const key of split.phantoms) slots.set(key, (slots.get(key) ?? 0) + 1)
  const totals = new Map<string, number>()
  const count = (entry: FarsideEntry) => totals.set(entry.slice, (totals.get(entry.slice) ?? 0) + 1)
  split.ring.forEach(count)
  split.rest.forEach(count)
  for (const bundle of split.bundles) bundle.tasks.forEach(count)
  const allTasks = Math.max(1, split.total)
  const allSlots = Math.max(1, split.ring.length + split.phantoms.length)
  const raw = new Map(split.slices.map(slice => {
    const n = slots.get(slice.key) ?? 0
    const share = Math.max((totals.get(slice.key) ?? 0) / allTasks, 0.5 * n / allSlots, 0.05)
    return [slice.key, share / Math.max(1.25, n)] as const
  }))
  const most = Math.max(1e-9, ...raw.values())
  return new Map([...raw].map(([key, value]) => [key, Math.max(1 / 16, Math.round(value / most * 4 * 16) / 16)]))
}
