// Sunrise's layout engine: Horizon Dawn's sky, where every task is a small form on its ring. Three Handwired
// programs (lib/sunrise) lay it out each time anything changes:
// - attention spends attention: from how much each task matters and the stage's width, which one leads, which open
//   with their picture, and which stay small;
// - layout (Dawn's own program) puts every form on its ring, at its subject's angle. The rings are solved on a stage
//   scaled down so that a form takes the room of one of Dawn's pills, then scaled back;
// - grow-layout lifts the lead off its ring into the nearest free sky.
// One element per task grows and shrinks between its small form, its opened form and the workspace; nothing is torn
// down. The engine owns every position, including where the workspace and the trays go. What they hold, and
// everything that talks to the journal, is React's (SunriseHero.tsx), through `slots` and the host's callbacks.
import {GROUP_OTHER, dailyMark, fmtMinutes, type HorizonDaily, type HorizonItem} from '@/lib/horizon'
import {createAttention, salienceSteps, thingCount} from '@/lib/sunrise/attention'
import type {SunriseData} from '@/lib/sunrise/data'
import {coreWithDailies, coreWithoutDailies, dailyRadius, rings} from '@/lib/sunrise/geometry'
import type {GrowBox, GrowInput} from '@/lib/sunrise/grow-layout-reference'
import {createGrowLayout} from '@/lib/sunrise/grow-layout'
import {
  type FarsideEntry, type FarsideSlice, type FarsideSplit, farBounds, farsideHalves, farsideItem, farsideSalience, underSeat, isPhantom, phantomItem, ringHours,
  ringZones, sliceWeights,
} from '@/lib/sunrise/farside'
import {groupsOf, ringItems, ringOverflow, toInput} from '@/lib/sunrise/intent'
import {placeLate} from '@/lib/sunrise/late'
import {createDawnLayout} from '@/lib/sunrise/layout'
import type {DawnInput, DawnLayout} from '@/lib/sunrise/layout-reference'
import {type MoteItem, type MoteKind, placeMotes} from '@/lib/sunrise/motes'
import {salienceOf} from '@/lib/sunrise/salience'
import {type Point, type Tap, type TouchGesture, isDoubleTap, isTap, needsRestart, touchGesture, touchView} from '@/lib/sunrise/touch-camera'
import {createWheelReader, notchStep, notchZoom} from '@/lib/sunrise/wheel'
import {type FormThing, formHeight, formSize, fullForm, smallForm} from './forms'
import {glanceWidth} from './glance'
import {dayWords, partyName} from '@/lib/sunrise/job-thread-view'

export type Box = {left: number, top: number, width: number, height: number}
/**
 * A tray a chip opens. On the far side: `theirs`, the tasks OpenClaw added that he has not approved, and `slice`,
 * OpenClaw's open request to repurpose a slice. `track` is a section under the sun, which is no longer drawn.
 */
/**
 * What was pressed on a task's opened form: Done, Let go or Check on an overdue one (glance.ts lateActions), Yes or No
 * to OpenClaw's "did this step take place?" (stepAsk), or the Undo on a step OpenClaw just made (movedLine).
 */
export type LateAct = 'done' | 'letgo' | 'check' | 'step-yes' | 'step-no' | 'undo-move'
export type TrayKind = 'holds' | 'today' | 'dailies' | 'track' | 'openclaw' | 'theirs' | 'slice'
/** OpenClaw's chip on the ground: how many things wait on him across tasks (0 draws it quiet). */
export type WorkerChip = {count: number}
export type EngineHost = {
  /**
   * A task was opened into the workspace (its id), or the workspace closed (null). `at.step` is the step it was
   * opened on: one of the steps standing behind its form was pressed.
   */
  onOpen(taskId: string | null, at?: {step?: string}): void
  /** A tray opened, or closed (null). A section's tray under the sun also names its section. */
  onTray(kind: TrayKind | null, track?: string): void
  /** The check on a daily's bead was pressed. */
  onToggleDaily(daily: HorizonDaily): void
  /** The sky was laid out again (new data, a new size, time passing). */
  onLayout?(): void
  /** The bubble under a task was pressed: open that chat in the task's workspace. */
  onChat?(taskId: string, threadId: string): void
  /** The menu button on a task was pressed; `at` is the button, in window coordinates. */
  onTaskMenu?(taskId: string, at: {left: number, top: number, right: number, bottom: number}): void
  /**
   * Done, Let go or Check was pressed on an overdue task's opened form, or an answer to OpenClaw's question or the
   * Undo of a move on any task's; `at` is the button, in window coordinates.
   */
  onLate?(taskId: string, act: LateAct, at: {left: number, top: number, right: number, bottom: number}): void
  /** One task was dragged onto another and let go there: he may want the two merged. `at` is where, in window coordinates. */
  onMerge?(fromId: string, intoId: string, at: {x: number, y: number}): void
}
/**
 * What a page other than home changes about the sky. The Experiments page uses all of these: its rings are not
 * stretches of the calendar, its sun is today, and it has one side only.
 */
export type EngineOptions = {
  /** The four rings' names, nearest the sun first: a name and the small line under it. Four more name the outer rings. */
  ringNames?: readonly (readonly [string, string])[]
  /** The word on the sun ("YOU" at home). */
  sunWord?: string
  /** Every form on the rings is drawn in its own shape, with its picture, however little it matters now. */
  pictures?: boolean
  /** One sky only: the sun is not a button and there is no far side to turn to. */
  single?: boolean
  /** What the headline says when nothing leads: the words, then the line after them. */
  quiet?: readonly [string, string]
  /** The small line under the headline, read each time the sky is laid out. */
  note?: () => string
  /** How wide the workspace opens, in px (960 at home). */
  paneWidth?: number
  /** What a screen reader is told the sky is. */
  label?: string
}
/** Where the rings put a task and the slices, in Horizon Dawn's own units (dawn-svg.ts's 1200 × 630 drawing). */
/** A light as drawn (engine spreadMotes): where, whether its name runs to its left, whether the words veil it. */
type MoteRect = {left: number, top: number, right: number, bottom: number}
type MoteSpot = {x: number, y: number, west: boolean, veil: boolean}
export type SpaceLayout = {spots: {item: HorizonItem, x: number, y: number}[], sectors: {group: string, a0: number, a1: number, mid: number}[]}

// ---- The programs, built once for the page. Building takes most of a second, so it yields between them.
type Programs = {dawn: ReturnType<typeof createDawnLayout>, grow: ReturnType<typeof createGrowLayout>, attention: ReturnType<typeof createAttention>}
let programs: Promise<Programs> | null = null
const breathe = () => new Promise<void>(resolve => setTimeout(resolve, 0))
export function loadPrograms(): Promise<Programs> {
  programs ??= (async () => {
    await breathe()
    const dawn = createDawnLayout()
    await breathe()
    const grow = createGrowLayout()
    await breathe()
    return {dawn, grow, attention: createAttention()}
  })()
  return programs
}

const SKY: [number, string][] = [[0, '#05070d'], [0.3, '#0b1730'], [0.58, '#1b3f6e'], [0.8, '#5b7aa6'], [0.92, '#c9a08a'], [1, '#e39a5f']]
const BANDS = ['rgba(255,196,128,.17)', 'rgba(255,196,128,.07)', 'rgba(170,200,240,.05)', 'rgba(170,200,240,.02)']
const SUN = ['#fff6d8', '#ffd27a', '#ff9a3c', '#ff7a2f']
// ---- The dailies' beads. With a mouse they sit on the sun's rim. A phone's sun is too small for a finger to tell
// five things on it apart, so there they fan out over it, a finger's width (48px) from one to the next.
const beadEdge = (narrow: boolean) => (narrow ? 22 : 16) // degrees kept free at each end of the half circle, clear of the ground
/** The angle of a bead, in degrees: left to right over the sun. */
function beadAngle(index: number, count: number, narrow: boolean) {
  const edge = beadEdge(narrow)
  return count > 1 ? 180 - edge - index * (180 - 2 * edge) / (count - 1) : 90
}
/** How far from the sun's centre the beads sit, in px. */
function beadRing(count: number, sunScale: number, narrow: boolean) {
  const rim = (rings[0] + 3) * sunScale
  if (!narrow) return rim
  const span = (180 - 2 * beadEdge(true)) * Math.PI / 180
  return Math.max(rim + 24, Math.min(104, Math.max(1, count - 1) * 48 / span))
}
/** How wide a bead is drawn, in px: as big as the space to the next one allows. */
function beadSize(count: number, sunScale: number, narrow: boolean) {
  const r = beadRing(count, sunScale, narrow)
  const step = count > 1 ? (180 - 2 * beadEdge(narrow)) / (count - 1) : 180
  const pitch = 2 * r * Math.sin(Math.min(180, step) * Math.PI / 360)
  return Math.max(14, Math.min(narrow ? 40 : 28 * Math.min(1, sunScale + 0.1), pitch - (narrow ? 6 : 9)))
}
// Deterministic stars over a stretch of sky, thinning toward `fadeY` (as dawn-svg.ts's starField does toward the horizon).
function starField(left: number, top: number, width: number, height: number, count: number, fadeY: number) {
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let svg = ''
  for (let index = 0; index < count; index++) {
    const y = top + next() * height
    const x = left + next() * width
    const opacity = Math.min(1, Math.max(0, (fadeY - y) / fadeY)) * (0.25 + next() * 0.7)
    svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${next() < 0.08 ? 1.4 : 0.7}" fill="#fff" opacity="${opacity.toFixed(2)}"/>`
  }
  return svg
}

// A task on today's rings, or on the far side's (its item then carries its seat as its ring and hours, its slice as
// the subject, and `salience` is its own, from its rank).
type Thing = {
  id: string, item: HorizonItem, salience: number | null, outer: boolean, under: boolean, inert: boolean, form: FormThing, signature: string
  el: HTMLElement, face: HTMLElement, body: HTMLElement, day: HTMLElement, seat: HTMLElement
  talk: HTMLElement // its chats with OpenClaw: the menu button, and the bubble with what waits on him
  level: number, hook: Box | null, shown: boolean, lifted: boolean, from: {x: number, y: number} | null
  lastBox: Box | null
  at: Box | null, rest: Box | null // where it's drawn now, and where it rests when nothing hovers it
  look: string // the ring whose light its form takes
}

const escapeText = (text: string) => text.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!)
const trimDots = (text: string) => text.replace(/[.…]+$/, '')
const LATE_ACTS: readonly string[] = ['letgo', 'check', 'step-yes', 'step-no', 'undo-move']
const lateAct = (act: string | undefined): LateAct => (act !== undefined && LATE_ACTS.includes(act) ? act as LateAct : 'done')
// "Mon Oct 26" in a form's corner is "Oct 26".
const shortDay = (day: string) => { const parts = day.split(' '); return parts.length === 3 ? `${parts[1]} ${parts[2]}` : day }
const svgNS = 'http://www.w3.org/2000/svg'
// A form is 70 tall before the screen's scale: these rows are scales 1.26 down to 0.77. The rings take the biggest
// at which everything fits, so a day with few tasks reads large and a crowded one still holds them all.
const formRows: readonly (readonly [number, number])[] = [[0, 88], [0, 80], [0, 72], [0, 66], [0, 60], [0, 54]]
// Forms drawn narrower than their shape's footprint, because the rings had no room for them at full width.
const narrowBy = 0.7
// Pulled back, the four rings hold what is past the next two weeks: to a month, a season, a year, and beyond.
const farDays = [30, 90, 365] as const
// How far the things under the sun are pushed down past the ground's own strip (its names and chips), in px.
const underPush = 64
const monthDay = (date: Date) => date.toLocaleDateString('en-US', {month: 'short', day: 'numeric'})
// An overdue task's form is a teaser at most (attention-reference.ts: a hook starts at 22 of 64).
const lateSalience = 20 / 64
const bundlesKey = 'sr-open-bundles'
// A project's name from its id: "stanford-cs336-summer" reads "Stanford CS336 Summer".
const projectName = (id: string) => id.split(/[-_]+/).filter(Boolean)
  .map(word => /^[a-z]{1,5}\d+[a-z]?$/i.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
type SkyMote = MoteItem & {bundle?: {count: number, open: boolean}, theirs?: boolean, note?: string}
// The steps after a hovered form's current one stand behind it as pills, each this far up and left of the one in
// front (px; sunrise-css .gh --dx and --dy): the opened glance card's scale, not a resting form's.
const ghostDx = 22, ghostDy = 26
// How long a pointer may be off both the form and its steps (crossing from one to the other) before they go, in ms.
const ghostGrace = 160
// On the far side the lights start this far past the fourth ring, in px, clear of the slices' names at the rim
// (motes.ts adds its own small margin).
const farLightsPast = 64

export class SunriseEngine {
  /** Where React draws: the workspace, the open tray, and the capture box in the top right corner. */
  readonly slots: {pane: HTMLElement, tray: HTMLElement, cap: HTMLElement}

  private readonly root: HTMLElement
  private readonly host: EngineHost
  private readonly programs: Programs
  private readonly options: EngineOptions
  private readonly abort = new AbortController()
  private readonly observer: ResizeObserver
  private readonly timers = new Set<number>()
  private glideTimer = 0
  /** A one-off timer that destroy() cancels, and that leaves the set once it has run. */
  private later(run: () => void, ms: number): number {
    const timer = window.setTimeout(() => { this.timers.delete(timer); run() }, ms)
    this.timers.add(timer)
    return timer
  }

  /** The flat drawing of the sky, which the 3D world fades out as it takes over. */
  readonly flat: SVGSVGElement
  private spaceLayout: SpaceLayout = {spots: [], sectors: []}
  private readonly threads: SVGSVGElement
  private readonly labels: HTMLElement
  // Every open task with no form of its own (overdue, no date, further down a section): a small light in the sky.
  private readonly motesEl: HTMLElement
  // Each light's kind, its slice, where it is in world px, and the transform last written (a solve writes only what moved).
  private readonly motes = new Map<string, {el: HTMLButtonElement, kind: MoteKind, group: string, at: Box | null, transform: string}>()
  private moteReach: {left: number, top: number, right: number, bottom: number} | null = null
  private moteKey = ''
  private readonly openBundles = new Set<string>() // the groups he has laid out, kept in this browser
  private motePlaces = new Map<string, {x: number, y: number}>()
  private readonly allButton: HTMLButtonElement
  private readonly say: HTMLElement
  private readonly backButton: HTMLButtonElement
  private readonly pane: HTMLElement
  private readonly glowEl: HTMLElement
  private readonly groundEl: HTMLElement
  private readonly streakEl: HTMLButtonElement
  private readonly sunButton: HTMLButtonElement
  private readonly arcsEl: HTMLElement
  private readonly tray: HTMLElement
  private readonly toastEl: HTMLElement
  private readonly safeEl: HTMLElement // as tall as the window's bottom safe area (sunrise-css)
  private readonly world: HTMLElement
  private readonly viewButton: HTMLButtonElement
  private readonly zoomOutButton: HTMLButtonElement
  private readonly zoomInButton: HTMLButtonElement
  private readonly lockButton: HTMLButtonElement
  private readonly fullButton: HTMLButtonElement
  private locked = false // scrolling stays in the sky: the page under it does not move
  private full = false // the sky fills the whole window
  // The camera: the world is drawn at `z` times its size, moved by x and y px. Home is 1, 0, 0.
  private view = {z: 1, x: 0, y: 0}
  // On a phone, what is drawn in world px (the camera goes no further) and the least zoom that still shows it all.
  private reach = {left: 0, top: 0, right: 1, bottom: 1}
  private minZoom = 0.4
  private lastPointer = '' // the kind of pointer that last pressed the sky: a tap on a faint bubble first shows its name
  private pinch: {z: number} | null = null // a Mac trackpad's pinch, in Safari
  private readonly readWheel = createWheelReader() // a mouse wheel zooms, a trackpad's scroll moves (lib/sunrise/wheel.ts)
  private pan: {id: number, start: Point, view: {z: number, x: number, y: number}, moved: boolean} | null = null // the open sky, held by a mouse
  private pointerOver = false // a mouse is over the sky: the arrow keys and + − 0 are the camera's
  // Fingers on the sky (client px): the gesture they make once one has gone further than a tap, where the stage was
  // then, and what the page took of a pull, for its fling. `off` is a touch that belongs to a tray, the workspace or a form.
  private touch: {fingers: Map<number, Point>, start: Point, gesture: TouchGesture | null, box: Point, off: boolean, paged: {at: number, dy: number}[]} | null = null
  private lastTap: Tap | null = null
  private swallowUntil = 0 // the click a drag ends with is not a press
  private flingUntil = 0
  private readonly zoneEls: HTMLElement[]
  private readonly subjectEls = new Map<string, HTMLButtonElement>()
  private readonly trackEls = new Map<string, HTMLElement>()
  private trackSectors: {name: string, mid: number, a0: number, a1: number}[] = [] // the sections under the sun that have a slice: its middle and edges in degrees
  private trackBoxes: Box[] = [] // on a phone, where their names were put, so no task covers one
  private readonly nameBoxes = new Map<HTMLElement, Box>() // on a phone, where every name at the rim is, for roomToGrow
  private smallHost: HTMLElement | null = null
  private measurer: HTMLElement | null = null
  private openWhenUp: string | null = null   // what openTask was asked for before the sky was ready
  private readonly measureContext = document.createElement('canvas').getContext('2d')

  private data: SunriseData | null = null
  // The overdue tasks that keep a form (the horizon's holds). They are on no ring: each takes the nearest free place
  // by the sun, on its subject's side, lit red, and opened it offers Done and Let go.
  private lateIds = new Set<string>()
  // The far side (farside.ts): its tasks cut into seats, placeholders, lights and bundles; its slices by key; how many
  // tasks each slice holds; and the tasks OpenClaw added that he has not approved.
  private farSplit: FarsideSplit | null = null // the half above the horizon
  private farUnder: FarsideSplit | null = null // the half under the sun (farside.ts, farsideHalves)
  private sliceInfo = new Map<string, FarsideSlice>()
  private sliceTotals = new Map<string, number>()
  private theirsIds = new Set<string>()
  private moteFrom = 0 // on the far side, where the lights start, in px from the sun (the stage given to motes.ts)
  // The current side's slices, as the rings drew them (the far side's too, which the 3D world's layout never holds).
  private sectorsNow: SpaceLayout['sectors'] = []
  private worker: WorkerChip | null = null // OpenClaw's chip, when it is doing anything or may look on its own
  private lateChecked = 0 // overdue tasks whose check by OpenClaw has a proposal waiting on him
  private groundTight = '' // the stage width and full-worded chips last found too wide for a wide screen's ground
  private things: Thing[] = []
  private source: HorizonItem[] = [] // what the rings hold: today's tasks, or on the far side the seats of the ranking
  private outerR = 0 // how far out the outer rings reach, in px from the sun; 0 when nothing is out there
  private outerKy = 0 // on a phone, the outer rings' height scale (they stand taller than wide), in px per ring unit
  private underK = 0 // the scale of the rings under the sun, in px per ring unit
  private underKy = 0 // and their height scale, which differs from it only on a phone
  // Where each thing under the sun sits: its ring (0 nearest the horizon) and how far through it.
  private readonly underPlace = new Map<string, {ring: number, through: number, look: string}>()
  private farSide = false // turned to the far side, where the tasks with no deadline are
  private turning = false
  private subject: string | null = null // the subject you've gone into, if any
  private open: string | null = null // the task in the workspace
  private hot: Thing | null = null // the form under the pointer
  private trayKind: TrayKind | null = null
  private trayTrack: string | null = null // the section whose tray is open
  private trayWidth = 0 // the stage's width when it opened
  private readonly dailyDone = new Map<string, boolean>() // dailies pressed here, until the journal's answer arrives
  private readonly startedHere = new Set<string>()
  private ready = false
  private destroyed = false

  private stage = {width: 1, height: 1, horizonY: 1}
  private narrow = false
  private last = {x: 0, sunR: 0, clearR: 0, ss: 1, kx: 1, ky: 1} // clearR: the sun with its dailies' beads, which on a phone reach past it
  private workBox: Box | null = null
  private paneFrom: Box | null = null
  private restCorners: {key: string, topLeft: {width: number, height: number}, topRight: {width: number, height: number}} | null = null
  private leadId = ''
  private compactLead = false
  private readonly sizeFor = new Map<string, number>()
  private readonly formSizes = new Map<string, readonly [number, number]>()
  private readonly fullHeights = new Map<string, number>()
  private readonly narrowForms = new Set<string>()
  private narrowSeat = false
  private commit = () => {}
  private flatKey = ''
  private hotTimer = 0
  // The steps behind the hovered form (paintGhosts): what they say, and the thing they stand behind.
  private readonly ghostsEl: HTMLElement
  // Where a hovered form rests, when its opened card was lifted off it (clear of the beads): the pointer still holds
  // it open there. Under the beads, so they stay pressable.
  private readonly bridgeEl: HTMLElement
  private ghostKey = ''
  private ghostFor: Thing | null = null
  private settleTimer = 0
  private saidSize = ''
  // A task picked up with the mouse to drop on another: where it was pressed, the chip that follows the pointer
  // once it has moved (null while it is still only a press), and the task it is over.
  private drag: {id: string, name: string, el: HTMLElement, start: {x: number, y: number}, chip: HTMLElement | null, over: {id: string, name: string, el: HTMLElement} | null} | null = null

  constructor(root: HTMLElement, programs: Programs, host: EngineHost, options: EngineOptions = {}) {
    this.root = root
    this.programs = programs
    this.host = host
    this.options = options
    const {signal} = this.abort
    const div = (className: string) => { const node = document.createElement('div'); node.className = className; return node }

    this.flat = document.createElementNS(svgNS, 'svg')
    this.flat.setAttribute('class', 'sr-flat')
    this.flat.setAttribute('role', 'img')
    this.flat.setAttribute('aria-label', options.label ?? 'Tasks on rings by how soon they are due, one slice per subject')
    this.threads = document.createElementNS(svgNS, 'svg')
    this.threads.setAttribute('class', 'sr-threads')
    this.threads.setAttribute('aria-hidden', 'true')
    this.labels = div('sr-labels')
    this.motesEl = div('sr-motes')
    this.glowEl = div('sr-glow')
    this.ghostsEl = div('sr-ghosts')
    this.ghostsEl.inert = true
    this.bridgeEl = div('sr-bridge')
    this.bridgeEl.setAttribute('aria-hidden', 'true')
    this.labels.append(this.glowEl, this.ghostsEl)
    // The four rings' names, the outer rings', and one for the lights past them (no date today, the rest of the ranking on the far side).
    this.zoneEls = [...ringZones, ...ringZones, 'lights'].map(() => {
      const zone = div('zl')
      this.labels.append(zone)
      return zone
    })
    this.pane = div('sr-pane')
    this.pane.setAttribute('role', 'region')
    this.pane.setAttribute('aria-label', 'The task in front of you')
    const paneIn = div('sr-pane-in')
    this.pane.append(paneIn)
    this.say = div('sr-say')
    this.backButton = document.createElement('button')
    this.backButton.type = 'button'
    this.backButton.className = 'sr-back'
    this.backButton.textContent = '← All of Dawn'
    this.backButton.hidden = true
    this.say.append(this.backButton, document.createElement('h1'), document.createElement('p'))
    const cap = div('sr-cap')
    this.arcsEl = div('sr-arcs')
    this.sunButton = document.createElement('button')
    this.sunButton.type = 'button'
    this.sunButton.className = 'sr-sunbtn'
    this.groundEl = div('sr-ground')
    this.streakEl = document.createElement('button')
    this.streakEl.type = 'button'
    this.streakEl.className = 'sr-streak'
    this.streakEl.setAttribute('aria-label', 'Your dailies')
    this.tray = div('sr-tray')
    this.tray.hidden = true
    this.toastEl = div('sr-toast')
    this.toastEl.setAttribute('role', 'status')
    root.classList.add('shapes')
    // The world is what the camera moves: the rings and everything on them. The flat drawing stays a child of
    // the sky itself (the 3D world needs it there) and is moved with the same transform. The words, the capture
    // box, the workspace and the trays stay put on the screen.
    this.world = div('sr-world')
    this.world.append(this.threads, this.motesEl, this.labels, this.bridgeEl, this.arcsEl, this.sunButton, this.groundEl, this.streakEl)
    const control = (className: string) => { const button = document.createElement('button'); button.type = 'button'; button.className = className; return button }
    this.viewButton = control('sr-view')
    this.viewButton.hidden = true
    this.lockButton = control('sr-lock')
    this.fullButton = control('sr-full')
    this.allButton = control('sr-all')
    this.allButton.hidden = true
    // For a mouse, which cannot pinch: a step out and a step in, about the sun while it is in view.
    this.zoomOutButton = control('sr-zoom')
    this.zoomOutButton.textContent = '−'
    this.zoomOutButton.title = 'Pull back (−)'
    this.zoomOutButton.setAttribute('aria-label', 'Pull back')
    this.zoomInButton = control('sr-zoom')
    this.zoomInButton.textContent = '+'
    this.zoomInButton.title = 'Come closer (+)'
    this.zoomInButton.setAttribute('aria-label', 'Come closer')
    const controls = div('sr-ctl')
    controls.append(this.viewButton, this.allButton, this.zoomOutButton, this.zoomInButton, this.lockButton, this.fullButton)
    this.safeEl = div('sr-safe')
    root.append(this.flat, div('sr-day'), this.world, this.pane, this.say, cap, controls, this.tray, this.toastEl, this.safeEl)
    this.lockButton.addEventListener('click', event => { event.stopPropagation(); this.setLocked(!this.locked) }, {signal})
    this.fullButton.addEventListener('click', event => { event.stopPropagation(); this.setFull(!this.full) }, {signal})
    // A double click on the sky itself snaps the camera back to today.
    root.addEventListener('dblclick', event => {
      const target = event.target instanceof Element ? event.target : null
      if (this.open !== null || this.root.classList.contains('hz-live') || target === null || !overSky(target)) return
      if (target.closest('.thing, button, a, input, textarea, .sr-ground') !== null || this.isHome()) return
      event.preventDefault()
      this.resetView()
    }, {signal})
    this.paintControls()
    this.slots = {pane: paneIn, tray: this.tray, cap}
    this.viewButton.addEventListener('click', event => { event.stopPropagation(); this.resetView() }, {signal})
    this.allButton.addEventListener('click', event => { event.stopPropagation(); this.showAll() }, {signal})
    this.zoomOutButton.addEventListener('click', event => { event.stopPropagation(); this.zoomStep(-1) }, {signal})
    this.zoomInButton.addEventListener('click', event => { event.stopPropagation(); this.zoomStep(1) }, {signal})
    // Press a mote to open its task where it is.
    this.motesEl.addEventListener('click', event => {
      const el = event.target instanceof Element ? event.target.closest<HTMLElement>('.mote') : null
      const id = el?.dataset['id']
      if (id === undefined || !this.motes.has(id)) return
      event.stopPropagation()
      if (!id.startsWith('bundle:')) { this.openTask(id); return }
      // A group: lay its tasks out, or gather them into one again.
      if (!this.openBundles.delete(id)) this.openBundles.add(id)
      try { window.localStorage.setItem(bundlesKey, JSON.stringify([...this.openBundles])) } catch { /* it still opens for now */ }
      this.renderMotes()
      if (this.narrow) this.measureReach()
    }, {signal})
    try {
      const kept: unknown = JSON.parse(window.localStorage.getItem(bundlesKey) ?? '[]')
      if (Array.isArray(kept)) for (const id of kept) if (typeof id === 'string') this.openBundles.add(id)
    } catch { /* none kept */ }

    // A step behind the hovered form opens its task on that step (the workspace lands on it where it can), and
    // never leaves the Journal: the step's own link is the workspace's to follow. The last one, when it says how many
    // more there are, opens the task.
    this.ghostsEl.addEventListener('click', event => {
      const ghost = event.target instanceof Element ? event.target.closest<HTMLElement>('.gh') : null
      const thing = this.ghostFor
      event.stopPropagation()
      event.preventDefault()
      if (ghost === null || thing === null || !thing.shown || thing.inert || this.open !== null) return
      this.openTask(thing.id, ghost.dataset['step'])
    }, {signal})
    // A form can be reached with Tab: focused, it opens a little as under the pointer, its steps behind it are the
    // next stops, and Enter or Space opens it.
    this.labels.addEventListener('focusin', event => {
      if (this.narrow || this.open !== null) return
      const target = event.target instanceof Element ? event.target : null
      if (target === null) return
      if (this.ghostsEl.contains(target)) { window.clearTimeout(this.hotTimer); return }
      const thing = target.classList.contains('thing') ? this.things.find(candidate => candidate.el === target) : undefined
      if (thing === undefined || thing.inert || !thing.shown) return
      window.clearTimeout(this.hotTimer)
      this.setHot(thing)
    }, {signal})
    this.labels.addEventListener('focusout', event => {
      const to = event.relatedTarget instanceof Element ? event.relatedTarget : null
      if (this.hot === null || (to !== null && (this.ghostsEl.contains(to) || to === this.hot.el))) return
      // Moving on to another form is that form's focusin; anywhere else, the focused form settles back.
      window.clearTimeout(this.hotTimer)
      this.hotTimer = window.setTimeout(() => {
        const now = document.activeElement
        if (now instanceof Element && (this.ghostsEl.contains(now) || (this.hot !== null && now === this.hot.el))) return
        if (now instanceof Element && now.classList.contains('thing') && this.labels.contains(now)) return
        if (this.labels.matches(':hover')) return
        this.setHot(null)
      }, 60)
    }, {signal})
    this.labels.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      const target = event.target instanceof HTMLElement ? event.target : null
      const thing = target !== null && target.classList.contains('thing') ? this.things.find(candidate => candidate.el === target) : undefined
      if (thing === undefined || !thing.shown || thing.inert) return
      event.preventDefault()
      this.openTask(thing.id)
    }, {signal})
    // Focus never scrolls the sky's own boxes: the camera is what moves it.
    for (const box of [root, this.world, this.labels]) box.addEventListener('scroll', () => { if (box.scrollTop !== 0 || box.scrollLeft !== 0) { box.scrollTop = 0; box.scrollLeft = 0 } }, {signal, passive: true})

    // Press a task to open it where it is.
    this.labels.addEventListener('click', event => {
      const el = event.target instanceof Element ? event.target.closest<HTMLElement>('.thing') : null
      const thing = el === null ? undefined : this.things.find(candidate => candidate.el === el)
      if (thing === undefined) return
      // Its chats: the bubble opens the chat that waits on him, the button opens the menu. What is overdue: Done and
      // Let go, on its opened form. None of them opens the task itself.
      const chat = event.target instanceof Element ? event.target.closest<HTMLElement>('.tk-msg, .tk-more, .tk-act') : null
      if (chat !== null) {
        event.stopPropagation()
        if (!thing.shown || thing.inert) return
        if (chat.classList.contains('tk-act')) this.host.onLate?.(thing.id, lateAct(chat.dataset['act']), chat.getBoundingClientRect())
        else if (chat.classList.contains('tk-more')) this.host.onTaskMenu?.(thing.id, chat.getBoundingClientRect())
        else if (chat.dataset['thread']) this.host.onChat?.(thing.id, chat.dataset['thread'])
        return
      }
      // A faint bubble shows its name only under a mouse. A finger's first tap shows it; the next opens it.
      if (el!.classList.contains('ghost') && this.lastPointer !== 'mouse' && !el!.classList.contains('peek')) {
        for (const other of this.things) other.el.classList.remove('peek')
        el!.classList.add('peek')
        return
      }
      if (thing.shown && !thing.inert) this.openTask(thing.id)
    }, {signal})
    // Drag one task onto another (with a mouse or a pen; a finger moves the sky) and he is asked whether to merge
    // them. A press that does not move is still a click, and opens the task.
    const taskAt = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest<HTMLElement>('.thing, .mote') : null
      const id = el?.dataset['id']
      if (el === null || id === undefined || id.startsWith('bundle:')) return null
      if (el.classList.contains('mote')) return this.motes.has(id) ? {id, el, name: el.dataset['name'] ?? trimDots(el.title)} : null
      const thing = this.things.find(candidate => candidate.el === el)
      return thing === undefined || !thing.shown || thing.inert ? null : {id, el, name: trimDots(thing.item.short || thing.item.title)}
    }
    root.addEventListener('pointerdown', event => {
      this.endDrag()
      if (event.pointerType === 'touch' || event.button !== 0 || this.open !== null || this.root.classList.contains('hz-live')) return
      if (event.target instanceof Element && event.target.closest('.tk-msg, .tk-more, .tk-act') !== null) return
      const task = taskAt(event.target)
      if (task !== null) this.drag = {...task, start: {x: event.clientX, y: event.clientY}, chip: null, over: null}
    }, {signal})
    window.addEventListener('pointermove', event => {
      const drag = this.drag
      if (drag === null) return
      if (drag.chip === null) {
        if (Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 7) return
        // It has moved: it is being carried. The forms stop growing under the pointer while it is.
        window.clearTimeout(this.hotTimer)
        this.setHot(null)
        window.getSelection()?.removeAllRanges()
        drag.chip = document.createElement('div')
        drag.chip.className = 'sr-merge-chip'
        this.root.append(drag.chip)
        this.root.classList.add('merging')
        drag.el.classList.add('mrg-from')
      }
      event.preventDefault()
      const under = taskAt(document.elementFromPoint(event.clientX, event.clientY))
      const over = under !== null && under.id !== drag.id ? under : null
      if (over?.el !== drag.over?.el) {
        drag.over?.el.classList.remove('mrg-over')
        over?.el.classList.add('mrg-over')
        drag.over = over
      }
      drag.chip.classList.toggle('ok', over !== null)
      drag.chip.textContent = over === null ? `${drag.name} · drop it on a task to merge them` : `Merge into “${over.name}”`
      drag.chip.style.translate = `${event.clientX + 14}px ${event.clientY + 16}px`
    }, {signal})
    const drop = (event: PointerEvent) => {
      const drag = this.drag
      if (drag === null) return
      const carried = drag.chip !== null, over = drag.over
      this.endDrag()
      if (!carried) return
      // The click that ends a drag opens nothing.
      this.swallowUntil = performance.now() + 400
      if (over !== null && event.type === 'pointerup') this.host.onMerge?.(drag.id, over.id, {x: event.clientX, y: event.clientY})
    }
    window.addEventListener('pointerup', drop, {signal})
    window.addEventListener('pointercancel', drop, {signal})
    // A form under the pointer opens a little and the others step back, for as long as the pointer stays.
    this.labels.addEventListener('pointerover', event => {
      if (this.narrow || this.open !== null || event.pointerType === 'touch' || this.drag?.chip) return
      // Over the steps standing behind it, the form stays open.
      if (event.target instanceof Node && this.ghostsEl.contains(event.target)) { window.clearTimeout(this.hotTimer); return }
      // Over the bubble under a task the task does not grow: the bubble would move from under the pointer.
      if (event.target instanceof Element && event.target.closest('.tk-msg') !== null) {
        window.clearTimeout(this.hotTimer)
        if (this.hot !== null) this.hotTimer = window.setTimeout(() => this.setHot(null), 110)
        return
      }
      const el = event.target instanceof Element ? event.target.closest<HTMLElement>('.thing.form, .thing.hook') : null
      const thing = el === null ? undefined : this.things.find(candidate => candidate.el === el)
      if (thing === undefined || thing.inert) return
      window.clearTimeout(this.hotTimer)
      if (thing !== this.hot) this.hotTimer = window.setTimeout(() => this.setHot(thing), this.hot === null ? 70 : 20)
    }, {signal})
    // Where the form rests, under its lifted card, still holds it open; pressed, it opens the task as the form would.
    this.bridgeEl.addEventListener('pointerover', () => window.clearTimeout(this.hotTimer), {signal})
    this.bridgeEl.addEventListener('pointerout', event => {
      const to = event.relatedTarget instanceof Node ? event.relatedTarget : null
      if (to !== null && (this.ghostsEl.contains(to) || (this.hot !== null && this.hot.el.contains(to)))) return
      window.clearTimeout(this.hotTimer)
      this.hotTimer = window.setTimeout(() => this.setHot(null), ghostGrace)
    }, {signal})
    this.bridgeEl.addEventListener('click', event => {
      event.stopPropagation()
      const thing = this.hot
      if (thing !== null && thing.shown && !thing.inert && this.open === null && performance.now() >= this.swallowUntil) this.openTask(thing.id)
    }, {signal})
    this.labels.addEventListener('pointerout', event => {
      // The form and the steps behind it are one place for the pointer: going from one to the other keeps it open.
      if (event.relatedTarget instanceof Node && this.ghostsEl.contains(event.relatedTarget) && this.ghostFor !== null) { window.clearTimeout(this.hotTimer); return }
      if (event.relatedTarget === this.bridgeEl && this.bridgeEl.classList.contains('on')) { window.clearTimeout(this.hotTimer); return }
      const to = event.relatedTarget instanceof Element ? event.relatedTarget.closest('.thing.form, .thing.hook') : null
      if (to !== null && to === this.hot?.el) return
      window.clearTimeout(this.hotTimer)
      if (to === null) this.hotTimer = window.setTimeout(() => this.setHot(null), this.ghostFor !== null ? ghostGrace : 110)
    }, {signal})
    this.groundEl.addEventListener('scroll', () => this.groundEdges(), {signal, passive: true})
    this.groundEl.addEventListener('click', event => {
      const back = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-side]') : null
      if (back !== null) { event.stopPropagation(); this.turn(false); return }
      const further = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-far]') : null
      if (further !== null) { event.stopPropagation(); this.showOuter(); return }
      const chip = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tray]') : null
      if (chip === null) return
      event.stopPropagation()
      const kind = chip.dataset['tray'] as TrayKind
      if (this.trayKind === kind) this.closeTray()
      else this.openTray(kind, chip)
    }, {signal})
    // A daily's bead opens its workspace; the small check on it checks it off for today without opening it.
    this.arcsEl.addEventListener('click', event => {
      const hit = event.target instanceof Element ? event.target.closest<HTMLElement>('.bead-open,.bead-tick') : null
      const daily = hit === null ? undefined : this.dailies()[Number(hit.dataset['daily'])]
      if (hit === null || daily === undefined) return
      event.stopPropagation()
      if (hit.classList.contains('bead-tick')) this.toggleDaily(daily)
      else this.openTask(daily.id)
    }, {signal})
    // Press the sun and the sky turns over to its far side, where the tasks with no deadline are. Press it
    // again to come back. The dailies list is under the sun: press the week's streak.
    this.sunButton.addEventListener('click', event => {
      event.stopPropagation()
      if (this.options.single === true) return
      this.turn(!this.farSide)
    }, {signal})
    this.streakEl.addEventListener('click', event => {
      event.stopPropagation()
      if (this.trayKind === 'dailies') this.closeTray()
      else this.openTray('dailies', this.streakEl)
    }, {signal})
    this.backButton.addEventListener('click', () => this.leaveSubject(), {signal})
    this.say.addEventListener('click', event => {
      if (!(event.target instanceof Element) || event.target.closest('.sr-dl') === null) return
      event.stopPropagation()
      if (this.trayKind === 'dailies') this.closeTray()
      else this.openTray('dailies', this.say)
    }, {signal})
    root.addEventListener('pointerdown', event => { this.lastPointer = event.pointerType }, {signal, capture: true})
    document.addEventListener('pointerdown', event => {
      if (this.trayKind === null || !(event.target instanceof Node)) return
      const onTrack = event.target instanceof Element && event.target.closest('.sl-track, .sr-dl') !== null
      if (!this.tray.contains(event.target) && !this.groundEl.contains(event.target) && event.target !== this.sunButton && !this.streakEl.contains(event.target) && !onTrack) this.closeTray()
    }, {signal})
    // A press on the open sky beside the workspace, or on the page around the sky, closes it, as its ✕ does. A press on another task, a chip, a
    // button or a tray is that thing's own, and the click a drag ends with is not a press.
    document.addEventListener('click', event => {
      if (this.open === null || event.defaultPrevented || event.button !== 0 || performance.now() <= this.swallowUntil) return
      const target = event.target
      if (!(target instanceof Element) || !target.isConnected) return
      // Off the sky, the page's own bar and background count as outside; anything floating over the page (a
      // dialog, a drawer, a chat) is its own.
      for (let el: Element | null = target; el !== null && el !== root && el !== document.body; el = el.parentElement) {
        if (el.matches('header, nav')) break
        const position = getComputedStyle(el).position
        if (position === 'fixed' || position === 'sticky') return
      }
      const path = event.composedPath()
      if (path.includes(this.pane) || path.includes(this.tray) || path.includes(this.groundEl) || path.includes(this.slots.cap)) return
      if (target.closest('.thing, button, a, input, textarea, select, label, [role=dialog], [role=menu], [role=status], .sr-menu, .sr-pane, .sr-tray') !== null) return
      const selection = window.getSelection()
      if (selection !== null && !selection.isCollapsed) return
      this.closeTask()
    }, {signal})
    window.addEventListener('keydown', event => {
      // Inside the 3D world Escape is the world's (it asks the host first).
      if (event.key !== 'Escape' || event.defaultPrevented || this.root.classList.contains('hz-live')) return
      // Typing somewhere (the chat, the work, a reason): Escape is that field's.
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)) return
      // A task being dragged is put back.
      if (this.drag?.chip) { this.endDrag(); return }
      if (this.trayKind !== null) this.closeTray()
      else if (this.open !== null) this.closeTask()
      else if (!this.isHome()) this.resetView()
      else if (this.subject !== null) this.leaveSubject()
      else if (this.farSide) this.turn(false)
      else if (this.full) this.setFull(false)
      // The lock's own button is hidden on a narrow window; Escape is then the way out.
      else if (this.locked) this.setLocked(false)
    }, {signal})
    // Shift and scroll pulls back to the tasks past the next two weeks, and comes back.
    // The sky is a space the camera moves through. Over it, a pinch zooms about the pointer and a two-finger
    // scroll moves around. (A trackpad pinch arrives as a wheel event with Ctrl held; Safari sends its own
    // gesture events, below.) A scroll that cannot move the camera any further, such as down from the ground,
    // is left to the page, so the rest of the page stays reachable.
    const overSky = (target: EventTarget | null) => target instanceof Node && !this.pane.contains(target) && !this.tray.contains(target) && !this.slots.cap.contains(target)
    const pointIn = (event: {clientX: number, clientY: number}) => { const box = root.getBoundingClientRect(); return {x: event.clientX - box.left, y: event.clientY - box.top} }
    root.addEventListener('wheel', event => {
      if (this.open !== null || this.root.classList.contains('hz-live') || !overSky(event.target)) return
      const unit = event.deltaMode === 1 ? 16 : 1
      const kind = this.readWheel(event as WheelEvent & {wheelDeltaY?: number})
      if (kind === 'pinch') {
        event.preventDefault()
        const at = pointIn(event)
        this.zoomAt(at.x, at.y, this.view.z * Math.exp(-event.deltaY * unit * 0.012))
        return
      }
      if (kind === 'notch') {
        // A mouse wheel zooms about the pointer, as on a map. It is the page's instead over the ground's strip,
        // while the sky is mostly scrolled out of the window, and once the whole sky is already in view (turning
        // further back then scrolls on down the page). Locked in or full page, it never reaches the page.
        const held = this.locked || this.full
        const out = event.deltaY > 0
        const floor = Math.min(1, this.allView().z)
        if (!held && (this.skyMostlyAway() || (event.target instanceof Element && event.target.closest('.sr-ground') !== null))) return
        if (out && this.view.z <= floor + 1e-3) { if (held) event.preventDefault(); return }
        event.preventDefault()
        const at = pointIn(event)
        const to = notchZoom(this.view.z, event as WheelEvent & {wheelDeltaY?: number})
        this.zoomAt(at.x, at.y, out ? Math.max(floor, to) : to, true)
        return
      }
      const before = this.view
      this.setView(before.z, before.x - event.deltaX * unit, before.y - event.deltaY * unit)
      // Locked in, a scroll never reaches the page, even when the camera has nowhere further to go.
      if (this.locked || this.full || this.view.x !== before.x || this.view.y !== before.y) event.preventDefault()
    }, {signal, passive: false})
    // A mouse holds the open sky and moves it (the left button, or the middle one). A press that starts on a task,
    // a light, a chip or a button is that thing's own, and one that does not move is still a click.
    root.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || (event.button !== 0 && event.button !== 1)) return
      const target = event.target instanceof Element ? event.target : null
      if (this.open !== null || this.root.classList.contains('hz-live') || target === null || !overSky(target)) return
      if (target.closest('.thing, .mote, button, a, input, textarea, select, label, [contenteditable], .sr-ground, .sr-ctl, .tk-msg, .tk-more, .tk-act') !== null) return
      // The middle button would start the browser's own scrolling.
      if (event.button === 1) event.preventDefault()
      this.pan = {id: event.pointerId, start: {x: event.clientX, y: event.clientY}, view: {...this.view}, moved: false}
    }, {signal})
    window.addEventListener('pointermove', event => {
      const pan = this.pan
      if (pan === null || event.pointerId !== pan.id) return
      const dx = event.clientX - pan.start.x, dy = event.clientY - pan.start.y
      if (!pan.moved) {
        if (Math.hypot(dx, dy) < 4) return
        pan.moved = true
        window.clearTimeout(this.hotTimer)
        this.setHot(null)
        window.getSelection()?.removeAllRanges()
        this.root.classList.add('panning')
      }
      this.setView(pan.view.z, pan.view.x + dx, pan.view.y + dy)
    }, {signal})
    const endPan = (event: PointerEvent) => {
      const pan = this.pan
      if (pan === null || event.pointerId !== pan.id) return
      this.pan = null
      if (!pan.moved) return
      this.root.classList.remove('panning')
      // The click the drag ends with is not a press on the sky.
      if (event.type === 'pointerup' && event.button === 0) this.swallowUntil = performance.now() + 400
    }
    window.addEventListener('pointerup', endPan, {signal})
    window.addEventListener('pointercancel', endPan, {signal})
    root.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') this.pointerOver = true }, {signal})
    root.addEventListener('pointerleave', () => { this.pointerOver = false }, {signal})
    // With a mouse over the sky (or a press last made in it), the arrows move the camera, + and − zoom and 0 comes
    // home. A key the camera cannot follow is left to the page, as a scroll is.
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || this.narrow) return
      if (this.open !== null || this.trayKind !== null || this.root.classList.contains('hz-live')) return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable)) return
      if (!this.pointerOver && !(document.activeElement instanceof Node && document.activeElement !== document.body && root.contains(document.activeElement))) return
      const before = this.view
      const step = 96
      if (event.key === 'ArrowLeft') this.setView(before.z, before.x + step, before.y, true)
      else if (event.key === 'ArrowRight') this.setView(before.z, before.x - step, before.y, true)
      else if (event.key === 'ArrowUp') this.setView(before.z, before.x, before.y + step, true)
      else if (event.key === 'ArrowDown') this.setView(before.z, before.x, before.y - step, true)
      else if (event.key === '+' || event.key === '=') this.zoomStep(1)
      else if (event.key === '-' || event.key === '_') this.zoomStep(-1)
      else if (event.key === '0') { if (!this.isHome()) this.resetView() }
      else return
      if (this.view.z !== before.z || this.view.x !== before.x || this.view.y !== before.y) event.preventDefault()
    }, {signal})
    // On a touch screen one finger moves the camera and two pinch it, about the point between them (the sky has
    // touch-action none, sunrise-css.ts, so the browser leaves both to us). Nothing moves until a finger has gone
    // further than a tap, so a tap on a form, a chip, an arc or the sun is still a press. A touch that starts in a
    // tray, the workspace, the capture box or on a chip is theirs, as is any while a task is open. A mouse or a pen
    // is left as it was.
    root.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch') return
      // The first finger of a new touch: whatever an earlier one left behind (a lift the sky never saw) is gone.
      if (event.isPrimary) this.touch = null
      this.swallowUntil = 0
      if (this.touch === null) {
        const target = event.target instanceof Element ? event.target : null
        const off = this.open !== null || this.root.classList.contains('hz-live') || target === null || !overSky(target)
          || target.closest('input, textarea, select, [contenteditable], .sr-ground') !== null
        this.touch = {fingers: new Map(), start: {x: event.clientX, y: event.clientY}, gesture: null, box: {x: 0, y: 0}, off, paged: []}
        // The page still gliding from the last pull stops under the finger, as the page's own scrolling does.
        if (!off && performance.now() < this.flingUntil) window.scrollTo({left: window.scrollX, top: window.scrollY, behavior: 'instant'})
      }
      this.touch.fingers.set(event.pointerId, {x: event.clientX, y: event.clientY})
      if (this.touch.off) return
      // A second finger is a pinch at once; a finger that lands mid-gesture starts it again from the camera as it is.
      if (this.touch.gesture !== null || this.touch.fingers.size > 1) this.touchBegin()
    }, {signal})
    root.addEventListener('pointermove', event => {
      const touch = this.touch
      if (event.pointerType !== 'touch' || touch === null || touch.off) return
      const before = touch.fingers.get(event.pointerId)
      if (before === undefined) return
      const at = {x: event.clientX, y: event.clientY}
      touch.fingers.set(event.pointerId, at)
      if (touch.gesture === null) {
        if (!isTap(touch.start, at)) this.touchBegin()
        return
      }
      this.touchMove(at.y - before.y)
    }, {signal})
    const lift = (event: PointerEvent) => {
      const touch = this.touch
      if (event.pointerType !== 'touch' || touch === null || !touch.fingers.delete(event.pointerId)) return
      const moved = touch.gesture !== null
      if (touch.fingers.size > 0) {
        // The finger left goes on moving the camera from where it is.
        if (moved && !touch.off) this.touchBegin()
        return
      }
      this.touch = null
      // Cancelled, the browser took the touch over: it was no press.
      if (touch.off || event.type === 'pointercancel') return
      if (moved) {
        this.swallowUntil = performance.now() + 400
        this.fling(touch.paged)
        return
      }
      // A double tap on the open sky snaps the camera back to today, as a double click does.
      const target = event.target instanceof Element ? event.target : null
      const tap = {at: performance.now(), point: {x: event.clientX, y: event.clientY}}
      if (target === null || target.closest('.thing, button, a, input, textarea, .sr-ground') !== null) { this.lastTap = null; return }
      if (!isDoubleTap(this.lastTap, tap)) { this.lastTap = tap; return }
      this.lastTap = null
      if (!this.isHome()) this.resetView()
    }
    root.addEventListener('pointerup', lift, {signal})
    root.addEventListener('pointercancel', lift, {signal})
    root.addEventListener('click', event => {
      if (performance.now() > this.swallowUntil) return
      this.swallowUntil = 0
      event.preventDefault()
      event.stopPropagation()
    }, {signal, capture: true})
    // Safari's own pinch events. On a touch screen the fingers' pointer events (above) move the camera, so there
    // these only keep iOS from zooming the page over the sky; a Mac trackpad's pinch still zooms the camera.
    type Gesture = Event & {scale: number, clientX: number, clientY: number}
    root.addEventListener('gesturestart', event => {
      if (this.open !== null || this.root.classList.contains('hz-live') || !overSky(event.target)) return
      event.preventDefault()
      this.pinch = this.touch === null ? {z: this.view.z} : null
    }, {signal})
    root.addEventListener('gesturechange', event => {
      if (this.pinch === null || this.touch !== null) return
      event.preventDefault()
      const gesture = event as Gesture
      const at = pointIn(gesture)
      this.zoomAt(at.x, at.y, this.pinch.z * gesture.scale)
    }, {signal})
    root.addEventListener('gestureend', () => { this.pinch = null }, {signal})

    let frame = 0
    this.observer = new ResizeObserver(() => {
      // Not before the fonts are in (start, below): sizes measured in a fallback font would be kept.
      if (!this.ready) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => this.resized())
    })
    this.observer.observe(root)
    this.observer.observe(cap)
    // Time passes: what is due soon matters more. Every five minutes the same data is laid out again.
    this.timers.add(window.setInterval(() => { if (this.ready && this.open === null && this.hot === null) this.solve() }, 5 * 60_000))

    void (document.fonts?.ready ?? Promise.resolve()).then(() => this.start(), () => this.start())
  }

  /**
   * New data from the journal: tasks keep their elements and move; new ones appear, finished ones sink into the sun.
   * On the far side the rings hold the first seats of the ranking (data.far, farside.ts).
   */
  update(data: SunriseData) {
    if (this.destroyed) return
    this.data = data
    for (const daily of data.horizon.dailies) if (this.dailyDone.get(daily.id) === daily.done) this.dailyDone.delete(daily.id)
    this.lateIds = new Set(this.farSide ? [] : data.horizon.holds.map(hold => hold.id))
    const halves = data.far === undefined ? null : farsideHalves(data.far.tasks, data.far.slices)
    const far = halves?.above ?? null
    const farUnder = halves?.under ?? null
    this.farSplit = far
    this.farUnder = farUnder
    this.sliceInfo = new Map([...far?.slices ?? [], ...farUnder?.slices ?? []].map(slice => [slice.key, slice]))
    this.sliceTotals = new Map()
    for (const half of [far, farUnder]) {
      if (half === null) continue
      const count = (entry: FarsideEntry) => this.sliceTotals.set(entry.slice, (this.sliceTotals.get(entry.slice) ?? 0) + 1)
      half.ring.forEach(count)
      half.rest.forEach(count)
      for (const bundle of half.bundles) bundle.tasks.forEach(count)
    }
    this.theirsIds = new Set(data.far?.tasks.filter(task => task.theirs).map(task => task.id) ?? [])
    // The far side's seats, nearest the sun first: each matters as much as its place in the ranking says.
    const seats = this.farSide && far !== null ? far.ring.map(entry => {
      const slice = this.sliceInfo.get(entry.slice)?.name ?? entry.slice
      const item = farsideItem(entry, entry.position, slice)
      return {id: item.id, item, salience: farsideSalience(entry.position, entry.task.theirs) as number | null, outer: false, form: this.farForm(item, slice)}
    }) : []
    this.source = this.farSide ? seats.map(seat => seat.item) : data.horizon.items
    const wanted = [
      ...this.farSide ? seats : ringItems(this.source).map(item => ({id: item.id, item, salience: null as number | null, outer: false, form: this.formOf(item)})),
      // What is overdue and still led with keeps a form by the sun. It says how long it has been, where another
      // form says its day, and to the ring program's readers it is a task of the ring nearest the sun.
      ...(this.farSide ? [] : data.horizon.holds).map(hold => {
        const item = {...hold, zone: 'ignition' as const, day: hold.left === '' ? hold.day : hold.left}
        return {id: item.id, item, salience: null as number | null, outer: false, form: {...this.formOf(item), late: true}}
      }),
      // What today's rings have no room for sits further out in the same sky, on rings by the month and season.
      ...(this.farSide ? [] : this.outerItems(data)).map(item => ({id: item.id, item, salience: 0 as number | null, outer: true, form: this.formOf(item)})),
    ].map(each => ({...each, under: false, inert: false}))
    // Under the sun, on the far side: the seats of its lower half (Level Up, Recharge, Life), each slice a sector as
    // above, nearer the horizon the better its rank. Today's side leaves it empty.
    this.underPlace.clear()
    if (this.farSide && farUnder !== null) {
      for (const entry of farUnder.ring) {
        const slice = this.sliceInfo.get(entry.slice)?.name ?? entry.slice
        const item = farsideItem(entry, entry.position, slice)
        this.underPlace.set(item.id, {...underSeat(entry.position), look: `under want${entry.task.theirs ? ' theirs' : ''}`})
        wanted.push({id: item.id, item, salience: 0, outer: false, form: this.farForm(item, slice), under: true, inert: false})
      }
    }
    const keep = new Set(wanted.map(each => each.id))
    for (const thing of this.things.filter(candidate => !keep.has(candidate.id))) this.removeThing(thing)
    this.things = this.things.filter(thing => keep.has(thing.id))
    for (const each of wanted) {
      const signature = JSON.stringify(each.form)
      const thing = this.things.find(candidate => candidate.id === each.id)
      if (thing === undefined) {
        this.addThing(each.id, each.item, each.salience, each.outer, each.under, each.inert, each.form, signature)
        continue
      }
      thing.item = each.item
      thing.salience = each.salience
      thing.outer = each.outer
      thing.under = each.under
      thing.inert = each.inert
      thing.day.textContent = each.item.day
      if (thing.signature !== signature) {
        thing.form = each.form
        thing.signature = signature
        this.paintTalk(thing)
        this.forget(thing.id)
        thing.body.dataset['key'] = ''
        thing.face.dataset['key'] = ''
      }
    }
    // The order attention reads them in is the rings' own: soonest first (on the far side, best first).
    const position = new Map(wanted.map((each, index) => [each.id, index]))
    this.things.sort((a, b) => position.get(a.id)! - position.get(b.id)!)
    if (this.subject !== null && !this.groupsNow().includes(this.subject)) this.subject = null
    if (this.open !== null && this.workBox === null) this.open = null
    this.flatKey = ''
    if (this.ready) this.solve()
    this.openWaiting()
  }
  /** The slices on the rings now, in order: today's subjects, or on the far side its slices with tasks. */
  private groupsNow(): string[] {
    if (this.farSide) return this.farSplit?.slices.map(slice => slice.key) ?? []
    return groupsOf(this.source)
  }
  /** Opens what was asked for before the sky was up, now that it has both its size and its data. */
  private openWaiting() {
    if (this.openWhenUp !== null && this.ready && this.data !== null) this.openTask(this.openWhenUp)
  }

  /** Opens a task into the workspace, growing from its form (or from the sun, when it has none on the rings). */
  openTask(taskId: string, step?: string) {
    if (this.destroyed) return
    // Asked before the sky has its size (a link that opens one thing, followed while the fonts are still coming
    // in): the workspace would be laid out on a stage of no width and stay that way. It opens once the sky is up.
    if (!this.ready || this.data === null) { this.openWhenUp = taskId; return }
    this.openWhenUp = null
    if (this.open !== null) this.open = null
    const thing = this.things.find(candidate => candidate.id === taskId)
    const at = thing?.at ?? this.motes.get(taskId)?.at ?? this.beadBox(taskId)
    const from = at === null ? null : this.toScreen(at)
    this.open = taskId
    this.startedHere.add(taskId)
    this.closeTray()
    window.clearTimeout(this.hotTimer)
    this.hot = null
    this.root.classList.remove('hovering')
    // It grows where its form is; a task with no form on the rings rises out of the sun.
    this.paneFrom = from ?? this.toScreen(this.sunCircle())
    // On a phone a task's workspace is the whole screen (sunrise-css .sr-pane.full).
    this.pane.classList.toggle('full', this.narrow)
    this.pane.style.transition = 'none'
    this.placePane(this.paneFrom, false)
    void this.pane.offsetWidth
    this.pane.style.transition = ''
    this.root.classList.add('working')
    this.workBox = this.workRect(from)
    this.solve()
    requestAnimationFrame(() => { if (this.workBox !== null) this.placePane(this.workBox, true) })
    this.host.onOpen(taskId, step === undefined || step === '' ? undefined : {step})
  }

  /** Moves the camera back until the outer rings, and the tasks further out on them, are in view. */
  showOuter() {
    const {width: W, height: H} = this.stage
    if (this.outerR <= 0) return
    if (this.narrow) {
      // A phone: the outer rings stand tall around the others and some places sit above the stage (solve), so the
      // camera takes in everything out there and the ground, as near as it may.
      const Y = this.stage.horizonY
      const far = {left: W / 2 - this.outerR, top: Y - (rings[4] * this.last.ky + 40 + (rings[4] - rings[0]) * this.outerKy), right: W / 2 + this.outerR, bottom: Y + 48}
      for (const thing of this.things) {
        if (!thing.outer || thing.rest === null) continue
        far.left = Math.min(far.left, thing.rest.left)
        far.right = Math.max(far.right, thing.rest.left + thing.rest.width)
        far.top = Math.min(far.top, thing.rest.top)
      }
      const z = Math.max(0.4, Math.min(1, (W - 16) / (far.right - far.left), (H - 16) / (far.bottom - far.top)))
      this.setView(z, W / 2 - (far.left + far.right) / 2 * z, H - 8 - far.bottom * z, true)
      return
    }
    const z = Math.max(0.4, Math.min(1, (W / 2 - 24) / this.outerR, (this.stage.horizonY - 24) / this.outerR))
    this.setView(z, W / 2 * (1 - z), H * (1 - z), true)
  }

  /** Moves the camera back until every task is in view: the rings, the stars past them and what is under the sun. */
  showAll() {
    const all = this.allView()
    this.setView(all.z, all.x, all.y, true)
  }
  /** The camera that fits every task in the sky. A mouse wheel pulls back no further than this. */
  private allView() {
    const {width: W, height: H, horizonY: Y} = this.stage
    const all = {left: 0, top: 0, right: W, bottom: Y + 60}
    const take = (box: Box | null) => {
      if (box === null) return
      all.left = Math.min(all.left, box.left)
      all.right = Math.max(all.right, box.left + box.width)
      all.top = Math.min(all.top, box.top)
      all.bottom = Math.max(all.bottom, box.top + box.height)
    }
    for (const thing of this.things) take(thing.rest)
    if (this.moteReach !== null) take({left: this.moteReach.left, top: this.moteReach.top, width: this.moteReach.right - this.moteReach.left, height: this.moteReach.bottom - this.moteReach.top})
    if (this.outerR > 0) take({left: W / 2 - this.outerR, top: Y - this.outerR, width: 2 * this.outerR, height: this.outerR})
    const pad = 28
    const z = this.zoomLimit(Math.min(1, (W - 2 * pad) / (all.right - all.left), (H - 2 * pad) / (all.bottom - all.top)))
    return {z, x: W / 2 - (all.left + all.right) / 2 * z, y: H / 2 - (all.top + all.bottom) / 2 * z}
  }

  // ---- Motes: every open task that has no form (lib/sunrise/motes.ts says where each goes).
  private moteItems(data: SunriseData): SkyMote[] {
    const horizon = data.horizon
    const formed = new Set(this.things.filter(thing => thing.shown).map(thing => thing.id))
    const out: SkyMote[] = []
    const seen = new Set<string>()
    const add = (item: SkyMote) => {
      if (formed.has(item.id) || seen.has(item.id)) return
      seen.add(item.id)
      out.push(item)
    }
    if (this.farSide) {
      // The far side: every task past the forms is a light at its rank, a seat whose form folded among them, and
      // each long run of one project is one light until he opens it (its tasks then follow it).
      if (this.farSplit === null) return out
      // The half under the sun is laid out the same way, below the horizon.
      for (const [split, under] of [[this.farSplit, false], [this.farUnder, true]] as const) {
        if (split === null) continue
        for (const entry of [...split.ring, ...split.rest].sort((a, b) => a.rank - b.rank)) add(this.rankedMote(entry, under))
        for (const bundle of split.bundles) {
          const open = this.openBundles.has(bundle.id)
          const name = projectName(bundle.project)
          const count = bundle.tasks.length
          const slice = this.sliceInfo.get(bundle.slice)?.name ?? bundle.slice
          out.push({
            id: bundle.id, kind: 'ranked', name: `${name} · ${count}`, group: bundle.slice, hours: 0, wide: true, rank: bundle.rank,
            unplaced: bundle.tasks.every(entry => !entry.task.placed), bundle: {count, open}, ...(under ? {under: true} : {}),
            title: open ? `${name}: ${count} tasks in ${slice}, laid out. Press to gather them into one again` : `${name}: ${count} tasks in ${slice} in one. Press to lay them all out`,
          })
          if (open) for (const entry of bundle.tasks) add({...this.rankedMote(entry, under), rank: bundle.rank, member: true})
        }
      }
      return out
    }
    for (const item of [...horizon.holds, ...horizon.stale]) {
      add({id: item.id, kind: 'late', name: trimDots(item.short), title: `${item.title} · ${item.left || 'overdue'}`, group: item.group, hours: Math.min(0, item.hours)})
    }
    // Past due, but his part is done and it only waits on a reply: a quiet star, not a red light on the horizon, and
    // not counted as overdue. (Older data has no such list.)
    // It says who it waits on and since when (the progress's Waiting on, as OpenClaw's work record keeps it).
    for (const item of horizon.waiting ?? []) {
      const since = dayWords(item.waitingSince)
      const note = item.waitingOn ? `waiting on ${partyName(item.waitingOn)}${since ? ` since ${since}` : ''}` : since ? `waiting since ${since}` : 'waiting'
      const full = item.waitingOn ? `waiting on ${item.waitingOn}${since && !/\bsince\b/i.test(item.waitingOn) ? ` since ${since}` : ''}` : note
      add({id: item.id, kind: 'waiting', name: trimDots(item.short), title: `${item.title} · ${full}`, group: item.group, hours: 0, note})
    }
    // A dated task the rings and the outer rings had no room for.
    for (const item of [...horizon.items, ...horizon.further]) {
      if (item.zone === 'hold') continue
      add({id: item.id, kind: 'far', name: trimDots(item.short), title: `${item.title} · ${item.day}`, group: item.group, hours: Math.max(0, item.hours)})
    }
    return out
  }
  /** One far-side task as a light: its name, and in its tooltip its slice and why it sits where it does. */
  private rankedMote(entry: FarsideEntry, under = false): SkyMote {
    const {task} = entry
    const slice = this.sliceInfo.get(entry.slice)?.name ?? entry.slice
    return {
      id: task.id, kind: 'ranked', name: trimDots(task.short), group: entry.slice, hours: 0, rank: entry.rank, unplaced: !task.placed, theirs: task.theirs, ...(under ? {under: true} : {}),
      title: `${task.title} · ${slice}${task.theirs ? ' · OpenClaw added this' : ''}${task.why === '' ? '' : ` · ${task.why}`}`,
    }
  }
  private renderMotes() {
    const data = this.data
    // Inside a subject only its own tasks are drawn.
    const off = data === null || this.subject !== null || (this.farSide && this.farSplit === null)
    this.motesEl.hidden = off
    const items = off ? [] : this.moteItems(data)
    const {width: W, horizonY: Y} = this.stage
    const {kx, ky} = this.last
    const far = this.farSide
    // On the far side there are no outer rings: the lights start just past the fourth ring, where the outer rings'
    // stars would (motes.ts reads outerR as that edge), and the lower half's lights are past the rings under the sun.
    const moteStage = {
      cx: W / 2, cy: Y, kx, ky, core: (data !== null && data.horizon.dailies.length > 0 ? coreWithDailies : coreWithoutDailies) * this.last.ss,
      outerR: far ? this.moteFrom : this.outerR,
      outerRy: far ? rings[4] * ky + farLightsPast : this.narrow ? rings[4] * ky + 40 + (rings[4] - rings[0]) * this.outerKy : this.outerR,
      underK: this.underK, underKy: this.underKy, underPush,
      sectors: this.sectorsNow.map(sector => ({name: sector.group, a0: sector.a0, a1: sector.a1})),
      tracks: this.trackSectors.map(sector => ({name: sector.name, a0: sector.a0, a1: sector.a1})),
    }
    // The sky is laid out again on every hover; the motes only move when the stage or the tasks do.
    const moteKey = off ? '' : JSON.stringify([moteStage, items.map(item => [item.id, item.kind, item.group, Math.round(item.hours / 6), item.rank ?? -1, item.unplaced === true ? 1 : 0, item.under === true ? 1 : 0])])
    if (moteKey !== this.moteKey) {
      this.moteKey = moteKey
      this.motePlaces = off ? new Map() : placeMotes(items, moteStage)
    }
    let tasks = this.things.filter(thing => thing.shown).length
    const places = this.motePlaces
    const keep = new Set(items.map(item => item.id))
    for (const [id, mote] of this.motes) {
      if (keep.has(id)) continue
      mote.el.remove()
      this.motes.delete(id)
    }
    let reach: {left: number, top: number, right: number, bottom: number} | null = null
    // What a light must not sit under while the camera is home: the headline, the capture box, the controls, the
    // lead lifted into the sky and the slices' names. Pulled back or moved, the headline is gone and it shows again.
    const frame = this.root.getBoundingClientRect()
    const onScreen = (el: Element) => { const box = el.getBoundingClientRect(); return {left: box.left - frame.left, top: box.top - frame.top, right: box.right - frame.left, bottom: box.bottom - frame.top} }
    const words = off ? [] : [
      onScreen(this.say), onScreen(this.slots.cap), ...(this.allButton.parentElement === null ? [] : [onScreen(this.allButton.parentElement)]),
      ...this.things.flatMap(thing => thing.level === 3 && thing.hook !== null ? [{left: thing.hook.left, top: thing.hook.top, right: thing.hook.left + thing.hook.width, bottom: thing.hook.top + thing.hook.height}] : []),
      ...[...this.nameBoxes].flatMap(([el, box]) => el.classList.contains('off') ? [] : [{left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height}]),
    ].filter(box => box.right > box.left && box.bottom > box.top)
    const underWords = (x: number, y: number, width: number) => words.some(box => x - 10 < box.right + 6 && x + width > box.left - 6 && y - 11 < box.bottom + 4 && y + 11 > box.top - 4)
    const spots = off ? new Map<string, MoteSpot>() : this.spreadMotes(items, places, words, underWords)
    for (const item of items) {
      let mote = this.motes.get(item.id)
      if (mote === undefined) {
        const el = document.createElement('button')
        el.type = 'button'
        el.dataset['id'] = item.id
        el.append(document.createElement('i'), document.createElement('span'), document.createElement('small'))
        this.motesEl.append(el)
        mote = {el, kind: item.kind, group: item.group, at: null, transform: ''}
        this.motes.set(item.id, mote)
      }
      mote.kind = item.kind
      mote.group = item.group
      const recent = item.kind === 'late' && item.hours > -7 * 24
      const place = spots.get(item.id)
      const veil = place?.veil === true
      const className = `mote ${item.kind}${recent ? ' recent' : ''}${item.bundle === undefined ? '' : ` bundle${item.bundle.open ? ' open' : ''}`}${item.member === true ? ' member' : ''}`
        + `${item.theirs === true ? ' theirs' : ''}${item.kind === 'ranked' && item.unplaced === true ? ' unplaced' : ''}${veil ? ' veil' : ''}${place?.west === true ? ' west' : ''}`
      if (item.bundle !== undefined) mote.el.setAttribute('aria-expanded', String(item.bundle.open))
      if (mote.el.className !== className) mote.el.className = className
      if (mote.el.title !== item.title) { mote.el.title = item.title; mote.el.setAttribute('aria-label', item.title) }
      const name = mote.el.children[1]!
      if (name.textContent !== item.name) { name.textContent = item.name; mote.el.dataset['name'] = item.name }
      const note = mote.el.children[2]!
      if (note.textContent !== (item.note ?? '')) note.textContent = item.note ?? ''
      mote.el.hidden = place === undefined
      mote.at = place === undefined ? null : {left: place.x - 6, top: place.y - 6, width: 12, height: 12}
      if (place === undefined) continue
      // A group counts for the tasks in it while it is gathered; laid out, they count themselves.
      tasks += item.bundle === undefined ? 1 : item.bundle.open ? 0 : item.bundle.count
      const transform = `translate(${place.x.toFixed(1)}px,${place.y.toFixed(1)}px)`
      if (mote.transform !== transform) { mote.el.style.transform = transform; mote.transform = transform }
      // A name runs to the right of its light, or to its left (.west).
      const run = item.kind === 'late' ? 8 : item.wide === true ? 590 : 140
      const left = place.west ? place.x - run : place.x - 10, right = place.west ? place.x + 10 : place.x + run
      reach = reach === null
        ? {left, top: place.y - 12, right, bottom: place.y + 12}
        : {left: Math.min(reach.left, left), top: Math.min(reach.top, place.y - 12), right: Math.max(reach.right, right), bottom: Math.max(reach.bottom, place.y + 12)}
    }
    this.moteReach = reach
    // One press shows the whole sky, with how many tasks are in it.
    this.allButton.hidden = off || reach === null
    this.allButton.textContent = this.narrow ? `All ${tasks}` : `Whole sky · ${tasks} tasks`
    this.allButton.title = 'Pull back until every open task is in view'
  }

  /**
   * Where each light is drawn, so that at rest no light or its name lies on a form (a phone bubble with the day under
   * it), on the words over the sky, or on a light or name placed before it. A light keeps its place (motes.ts) when
   * there is room; else its name runs to its left (.west); else it moves out along its ray from the sun until there
   * is room for it and its name, past the edge of the screen if it must: the sky is bigger than the screen, and the
   * camera pans and zooms out to it. The most pressing lights choose first: the order of `items` (overdue, waiting,
   * then the rest). One under the words steps back while the camera is home (.veil), where it is.
   */
  private spreadMotes(items: SkyMote[], places: Map<string, {x: number, y: number}>, words: MoteRect[], underWords: (x: number, y: number, width: number) => boolean) {
    const spots = new Map<string, MoteSpot>()
    const taken: MoteRect[] = [...words]
    for (const thing of this.things) {
      const ghost = thing.el.classList.contains('ghost')
      const box = ghost ? thing.lastBox : thing.at
      if (box === null || thing.el.classList.contains('gone') || thing.el.classList.contains('veiled')) continue
      // A phone's bubble has its day hanging under it.
      const day = this.narrow && !ghost && thing.hook === null && thing.item.day !== '' && !thing.under ? 16 : 0
      taken.push({left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height + day})
    }
    const hits = (a: MoteRect) => taken.some(b => a.left < b.right + 2 && a.right > b.left - 2 && a.top < b.bottom + 1 && a.bottom > b.top - 1)
    const family = getComputedStyle(this.root).getPropertyValue('--sans').trim() || 'system-ui, sans-serif'
    const {width: W, horizonY: Y} = this.stage
    for (const item of items) {
      const place = places.get(item.id)
      if (place === undefined) continue
      const light = (x: number, y: number) => ({left: x - 4, top: y - 4, right: x + 4, bottom: y + 4})
      if (item.kind !== 'late' && underWords(place.x, place.y, item.wide === true ? 240 : 130)) {
        spots.set(item.id, {x: place.x, y: place.y, west: false, veil: true})
        continue
      }
      // An overdue light lies on the horizon, with no name beside it.
      if (item.kind === 'late' || item.name === '') {
        spots.set(item.id, {x: place.x, y: place.y, west: false, veil: false})
        taken.push(light(place.x, place.y))
        continue
      }
      let width = item.name.length * 6
      if (this.measureContext !== null) {
        this.measureContext.font = `${item.bundle === undefined ? 500 : 600} 11px ${family}`
        width = Math.ceil(this.measureContext.measureText(item.bundle === undefined ? item.name : `${item.name} ▸`).width)
      }
      width = Math.min(width, item.bundle === undefined ? 128 : 272)
      const gap = item.bundle === undefined ? 9 : 13
      // A light that waits on someone has who it waits on under its name.
      const below = item.kind === 'waiting' && item.note !== undefined ? 19 : 8
      const name = (x: number, y: number, west: boolean) => west
        ? {left: x - gap - width, top: y - 8, right: x - gap, bottom: y + below}
        : {left: x + gap, top: y - 8, right: x + gap + width, bottom: y + below}
      const fits = (x: number, y: number): boolean | null => hits(light(x, y)) ? null : !hits(name(x, y, false)) ? false : !hits(name(x, y, true)) ? true : null
      const dx = place.x - W / 2, dy = place.y - Y, r = Math.hypot(dx, dy)
      const ux = r > 0 ? dx / r : 0, uy = r > 0 ? dy / r : -1
      let spot: MoteSpot = {x: place.x, y: place.y, west: false, veil: false}
      for (let out = 0; out <= 4800; out += 12) {
        const x = place.x + ux * out, y = place.y + uy * out
        const west = fits(x, y)
        // Where it stands, a name that runs left off the screen's edge reads worse than one that moves a little.
        if (west === null || (out === 0 && west && x - gap - width < 0)) continue
        spot = {x, y, west, veil: false}
        break
      }
      spots.set(item.id, spot)
      taken.push(light(spot.x, spot.y), name(spot.x, spot.y, spot.west))
    }
    return spots
  }

  /**
   * Turns the sky over to its far side, where every task with no deadline sits at the distance its rank by payoff
   * gives it, one slice per area of his life, or back to today. The sky rolls about the horizon as it turns.
   */
  turn(farSide: boolean) {
    if (this.farSide === farSide || this.turning || this.data === null || this.destroyed) return
    this.closeTray()
    if (this.open !== null) this.closeTask()
    this.setHot(null)
    const swap = () => {
      this.farSide = farSide
      this.subject = null
      this.resetView()
      this.root.classList.toggle('farside', farSide)
      this.root.classList.add('resizing')
      this.update(this.data!)
      this.later(() => this.root.classList.remove('resizing'), 50)
    }
    if (!this.ready || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { swap(); return }
    this.turning = true
    this.root.style.setProperty('--hy', `${this.stage.horizonY}px`)
    this.root.classList.add('turn-out')
    this.later(() => {
      if (this.destroyed) return
      swap()
      this.root.classList.remove('turn-out')
      this.root.classList.add('turn-in')
      this.later(() => { this.root.classList.remove('turn-in'); this.turning = false }, 460)
    }, 300)
  }

  /** Closes the workspace: it shrinks back into the task's form. */
  closeTask() {
    this.openWhenUp = null
    if (this.open === null) return
    const thing = this.things.find(candidate => candidate.id === this.open)
    this.open = null
    this.workBox = null
    this.root.classList.remove('working')
    this.placePane(thing?.at === null || thing?.at === undefined ? this.paneFrom ?? this.toScreen(this.sunCircle()) : this.toScreen(thing.at), false)
    // A whole-screen workspace fades where it is, and goes back into the sky once it is out of sight.
    if (this.pane.classList.contains('full')) this.later(() => { if (this.open === null) this.pane.classList.remove('full') }, 340)
    this.host.onOpen(null)
    if (!this.destroyed) this.solve()
  }

  /** OpenClaw's chip on the near side's ground, or none (null): what waits on him across tasks. */
  setWorker(worker: WorkerChip | null) {
    if (this.destroyed || (worker?.count ?? -1) === (this.worker?.count ?? -1)) return
    this.worker = worker
    if (this.ready && this.data !== null) this.renderGround()
  }

  /** How many overdue tasks have OpenClaw's check waiting on him: the Overdue chip says so. They stay red. */
  setLateChecked(count: number) {
    if (this.destroyed || count === this.lateChecked) return
    this.lateChecked = count
    if (this.ready && this.data !== null) this.renderGround()
  }

  closeTray() {
    if (this.trayKind === null) return
    this.trayKind = null
    this.trayTrack = null
    this.tray.hidden = true
    this.host.onTray(null)
  }

  /** The current layout in Dawn's units, for the 3D world (dawn-space.ts's setLayout). */
  layoutForSpace(): SpaceLayout { return this.spaceLayout }

  /** Locks scrolling into the sky: the page under it stays put until it is unlocked. */
  setLocked(locked: boolean) {
    this.locked = locked
    if (!locked && this.full) this.full = false
    this.applyHold()
  }
  /** Makes the sky fill the whole window (which also locks it), or gives the page back. */
  setFull(full: boolean) {
    this.full = full
    this.locked = full
    this.applyHold()
  }
  private applyHold() {
    const hero = this.root.parentElement
    const page = document.documentElement
    if (this.locked && !this.full) hero?.scrollIntoView({block: 'start'})
    hero?.classList.toggle('sr-fullpage', this.full)
    page.classList.toggle('sr-held', this.locked || this.full)
    this.paintControls()
    try { localStorage.setItem('sunrise-hold', this.full ? 'full' : this.locked ? 'locked' : '') } catch { /* no storage here: it just isn't remembered */ }
  }
  private paintControls() {
    this.lockButton.textContent = this.locked ? 'Locked in · unlock' : 'Lock scrolling here'
    this.lockButton.title = this.locked ? 'Let scrolling move the page again' : 'Keep scrolling inside the sky: the page will not move'
    this.lockButton.classList.toggle('on', this.locked)
    // On a phone it is just its icon, in the corner (sunrise-css): corners out to fill the window, in to give it back.
    const label = this.full ? 'Exit full page' : 'Full page'
    const icon = this.full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'
    this.fullButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg><span>${label}</span>`
    this.fullButton.setAttribute('aria-label', label)
    this.fullButton.title = this.full ? 'Give the rest of the page back' : 'Let the sky fill the whole window'
    this.fullButton.classList.toggle('on', this.full)
  }

  /** Puts the camera back home: nothing zoomed, nothing moved. */
  resetView() { this.setView(1, 0, 0, true) }

  /** A short message at the foot of the sky. */
  toast(text: string) {
    this.toastEl.textContent = text
    this.toastEl.classList.add('on')
    const earlier = Number(this.toastEl.dataset['timer'] ?? 0)
    window.clearTimeout(earlier)
    this.timers.delete(earlier)
    this.toastEl.dataset['timer'] = String(this.later(() => this.toastEl.classList.remove('on'), 2600))
  }

  destroy() {
    this.destroyed = true
    this.endDrag()
    this.abort.abort()
    this.observer.disconnect()
    for (const timer of this.timers) { window.clearTimeout(timer); window.clearInterval(timer) }
    window.clearTimeout(this.hotTimer)
    window.clearTimeout(this.settleTimer)
    this.root.parentElement?.classList.remove('sr-fullpage')
    document.documentElement.classList.remove('sr-held')
    this.root.replaceChildren()
    this.root.classList.remove('shapes', 'ready', 'narrow', 'hovering', 'settling', 'working', 'resizing', 'farside', 'turn-out', 'turn-in', 'zoomed', 'gliding')
  }

  // ---- Things.
  // What today's rings leave out: the tasks past Orbit's six, and any the rings had no room for.
  private outerItems(data: SunriseData): HorizonItem[] {
    return [...ringOverflow(data.horizon.items), ...data.horizon.further].sort((a, b) => a.hours - b.hours).slice(0, 16)
  }
  // A task further out as the ring program reads it: its ring is by how far off it is (a month, a season, a
  // year, beyond), and its place in the ring by how far through that stretch.
  private outerItem(item: HorizonItem, elapsed: number): HorizonItem {
    const days = Math.max(0, item.hours - elapsed) / 24
    const band = days <= farDays[0] ? 0 : days <= farDays[1] ? 1 : days <= farDays[2] ? 2 : 3
    const from = band === 0 ? 0 : farDays[band - 1]!
    const through = band === 3 ? Math.min(1, (days - from) / 365) : (days - from) / (farDays[band]! - from)
    return {...item, zone: ringZones[band]!, hours: ringHours(band, through)}
  }
  /** A far-side task's form names its slice where a want would say Life (or a task with no subject, Task). */
  private farForm(item: HorizonItem, slice: string): FormThing {
    const form = this.formOf(item)
    return {...form, spec: {...form.spec, kind: form.spec.kind.replace(/^(Life|Other|Task)\b/i, slice)}}
  }
  private formOf(item: HorizonItem): FormThing {
    const spec = this.data?.forms[item.id] ?? {
      id: item.id, listType: item.listType, shape: 'pill' as const, icon: 'doc' as const,
      kind: item.group === GROUP_OTHER ? 'Task' : this.farSide ? this.sliceInfo.get(item.group)?.name ?? item.group : item.group,
      name: trimDots(item.short), next: '', what: item.title, did: [], say: [trimDots(item.short), ''] as [string, string], parts: [],
      ready: false, hasWork: false, filling: false,
    }
    // On the far side a form whose brief only knows it is a task says which slice it is in instead.
    const slice = this.farSide ? this.sliceInfo.get(item.group)?.name : undefined
    if (slice !== undefined && /^task\b/i.test(spec.kind)) return {spec: {...spec, kind: spec.kind.replace(/^task\b/i, slice)}, when: shortDay(item.day)}
    return {spec, when: shortDay(item.day)}
  }
  private addThing(id: string, item: HorizonItem, salience: number | null, outer: boolean, under: boolean, inert: boolean, form: FormThing, signature: string): Thing {
    const el = document.createElement('div')
    el.className = 'thing lv0 gone'
    el.dataset['id'] = id
    const face = document.createElement('div')
    face.className = 'face'
    const body = document.createElement('div')
    body.className = 'body'
    const day = document.createElement('span')
    day.className = 'd'
    day.textContent = item.day
    const talk = document.createElement('div')
    talk.className = 'talk'
    el.append(face, body, day, talk)
    const seat = document.createElement('div')
    seat.className = 'seat'
    this.labels.append(seat, el)
    const thing: Thing = {id, item, salience, outer, under, inert, form, signature, el, face, body, day, seat, talk, level: 0, hook: null, shown: false, lifted: false, from: null, lastBox: null, at: null, rest: null, look: item.zone}
    this.paintTalk(thing)
    this.things.push(thing)
    return thing
  }
  /**
   * A task's chats with OpenClaw, on its box: a small button for the menu (mark a chat unread), and, when a chat
   * waits on him, a bubble under the box with what OpenClaw last said. All text goes in through textContent.
   */
  private paintTalk(thing: Thing) {
    const talk = thing.form.spec.talk
    thing.talk.replaceChildren()
    // A data attribute, not a class: the engine rewrites className as a task changes level.
    if (talk !== undefined && talk.waiting !== null) thing.el.dataset['talks'] = '1'
    else delete thing.el.dataset['talks']
    if (talk === undefined) return
    const more = document.createElement('button')
    more.type = 'button'
    more.className = 'tk-more'
    more.textContent = '⋯'
    more.setAttribute('aria-label', `Chats about ${thing.item.short}: mark one unread`)
    more.title = 'Chats: mark one unread'
    thing.talk.append(more)
    if (talk.waiting === null) return
    const msg = document.createElement('button')
    msg.type = 'button'
    msg.className = 'tk-msg'
    msg.dataset['thread'] = talk.waiting.threadId
    msg.setAttribute('aria-label', `${talk.waiting.who ?? 'OpenClaw'} is waiting on you in ${talk.waiting.title}. Open the chat`)
    const dot = document.createElement('i')
    const said = document.createElement('span')
    said.textContent = talk.waiting.text
    msg.append(dot, said)
    if (talk.waiting.more > 0) {
      const extra = document.createElement('em')
      extra.textContent = `+${talk.waiting.more}`
      extra.title = `${talk.waiting.more} more waiting on you`
      msg.append(extra)
    }
    thing.talk.append(msg)
  }
  // Finished, let go or moved off the rings: it sinks toward the sun and is gone.
  private removeThing(thing: Thing) {
    if (this.hot === thing) this.hot = null
    this.forget(thing.id)
    thing.seat.remove()
    thing.el.className = `${thing.el.className.replace(/\b(ghost|hot|opened)\b/g, '')} gone leaving`
    this.setBox(thing.el, {left: this.stage.width / 2 - 10, top: this.stage.horizonY - 10, width: 20, height: 20})
    this.later(() => thing.el.remove(), 1000)
  }
  private forget(id: string) {
    for (const cache of [this.formSizes, this.fullHeights]) for (const key of [...cache.keys()]) if (key.startsWith(`${id}|`)) cache.delete(key)
  }

  // ---- Measuring.
  private textWidth(text: string, weight = 500) {
    if (this.measureContext === null) return text.length * 7
    const family = getComputedStyle(this.root).getPropertyValue('--sans').trim() || 'system-ui, sans-serif'
    this.measureContext.font = `${weight} 12px ${family}`
    return Math.ceil(this.measureContext.measureText(text).width)
  }
  private pillLabel(thing: Thing) {
    const short = trimDots(thing.item.short)
    return short.length > 16 ? `${short.slice(0, 15).trimEnd()}…` : short
  }
  private pillWidth(thing: Thing) { return this.textWidth(this.pillLabel(thing), thing.level > 0 ? 600 : 500) + 20 }
  // The few tasks that matter most (level 2) get their full form with its picture. The rest are compact: what it
  // is, its name and its next step. The rings have room for only a few full forms near the sun.
  private isCompact(thing: Thing) { return this.options.pictures === true ? false : thing.level < 2 }
  private ownSize(thing: Thing, compact = this.isCompact(thing)): readonly [number, number] {
    const key = `${thing.id}|${compact}`
    let size = this.formSizes.get(key)
    if (size === undefined) {
      if (this.smallHost === null) {
        this.smallHost = document.createElement('div')
        this.smallHost.className = 'measure-sm'
        this.labels.append(this.smallHost)
      }
      size = formSize(thing.form, this.smallHost, compact)
      this.formSizes.set(key, size)
    }
    return size
  }
  private narrowWidth(thing: Thing) { return Math.round(this.ownSize(thing)[0] * (this.narrowForms.has(thing.id) ? narrowBy : 1)) }
  private formBox(thing: Thing, rowHeight: number) {
    const scale = rowHeight / formHeight
    return {width: Math.round(this.narrowWidth(thing) * scale), height: Math.round(this.ownSize(thing)[1] * scale)}
  }
  // An opened form is as tall as its parts make it: measured once in a hidden copy, at the width it opens to.
  private fullBox(thing: Thing, level: 2 | 3, compact = false) {
    const width = this.narrow ? Math.min(340, this.stage.width - 32) : level === 3 ? 336 : thing.form.spec.glance === undefined ? 280 : glanceWidth
    const key = `${thing.id}|${level}|${compact}|${width}`
    let height = this.fullHeights.get(key)
    if (height === undefined) {
      if (this.measurer === null) {
        this.measurer = document.createElement('div')
        this.labels.append(this.measurer)
      }
      this.measurer.className = `measure thing form ${level === 3 ? 'hook lv3' : 'hot'}`
      this.measurer.style.width = `${width}px`
      const body = document.createElement('div')
      body.className = 'body'
      const full = document.createElement('div')
      full.className = 'f'
      full.append(fullForm(thing.form, level, compact))
      body.append(full)
      this.measurer.replaceChildren(body)
      height = Math.ceil(this.measurer.offsetHeight)
      this.measurer.replaceChildren()
      this.fullHeights.set(key, height)
    }
    return {width, height}
  }
  // ---- The camera.
  private toScreen(box: Box): Box {
    const {z, x, y} = this.view
    return {left: box.left * z + x, top: box.top * z + y, width: box.width * z, height: box.height * z}
  }
  private toWorld(box: Box): Box {
    const {z, x, y} = this.view
    return {left: (box.left - x) / z, top: (box.top - y) / z, width: box.width / z, height: box.height / z}
  }
  private isHome() { return this.view.z === 1 && this.view.x === 0 && this.view.y === 0 }
  private zoomLimit(to: number) {
    // Close to life size snaps to it, so home is easy to come back to.
    const z = Math.max(this.narrow ? this.minZoom : 0.3, Math.min(3, to))
    return Math.abs(z - 1) < 0.04 ? 1 : z
  }
  private zoomAt(px: number, py: number, to: number, glide = false) {
    const z = this.zoomLimit(to)
    const k = z / this.view.z
    this.setView(z, px - (px - this.view.x) * k, py - (py - this.view.y) * k, glide)
  }
  /** One step closer (1) or further (-1), for the + and − buttons and keys: about the sun while it is in view, else the middle. */
  private zoomStep(direction: 1 | -1) {
    const {width: W, height: H, horizonY: Y} = this.stage
    const sun = {x: this.view.x + W / 2 * this.view.z, y: this.view.y + Y * this.view.z}
    const at = sun.x >= 0 && sun.x <= W && sun.y >= 0 && sun.y <= H ? sun : {x: W / 2, y: H / 2}
    this.zoomAt(at.x, at.y, this.view.z * notchStep ** direction, true)
  }
  /** Whether less than three fifths of the sky is in the window: scrolled that far, the wheel is the page's. */
  private skyMostlyAway() {
    const box = this.root.getBoundingClientRect()
    const seen = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0)
    return box.height <= 0 || seen < box.height * 0.6
  }
  // The camera stays inside what is drawn: one and a half stages to each side, a stage and a half up, and a
  // stage and a quarter down under the sun.
  private keptView(z: number, x: number, y: number) {
    const {width: W, height: H} = this.stage
    const keep = (at: number, size: number, low: number, high: number) => Math.min(-low * z, Math.max(size - high * z, at))
    if (this.narrow) {
      // A phone goes only as far as something is drawn, so a pull down reaches the sections and then the page under
      // the sky, not empty ground. What fits on the screen whole sits in the middle of it.
      const {left, top, right, bottom} = this.reach
      const held = (at: number, size: number, low: number, high: number) => (high - low) * z <= size ? (size - (low + high) * z) / 2 : keep(at, size, low, high)
      return {z, x: held(x, W, left, right), y: held(y, H, top, bottom)}
    }
    // And as far as the motes go: the stars past the last ring, the wants deepest under the sun.
    const motes = this.moteReach
    return {
      z,
      x: keep(x, W, Math.min(-1.5 * W, (motes?.left ?? 0) - 80), Math.max(2.5 * W, (motes?.right ?? 0) + 80)),
      y: keep(y, H, Math.min(-1.6 * H, (motes?.top ?? 0) - 80), Math.max(2.25 * H, (motes?.bottom ?? 0) + 80)),
    }
  }
  /** On a phone: how far what is drawn reaches, in world px, and so the least zoom that shows all of it. */
  private measureReach() {
    const {width: W, height: H, horizonY: Y} = this.stage
    let left = 0, top = 0, right = W, bottom = H
    if (this.outerR > 0) {
      left = W / 2 - this.outerR
      right = W / 2 + this.outerR
      top = Y - (rings[4] * this.last.ky + 40 + (rings[4] - rings[0]) * this.outerKy)
    }
    const boxes = [...this.things.map(thing => thing.rest ?? (thing.el.classList.contains('ghost') ? thing.lastBox : null)), ...this.trackBoxes]
    for (const box of boxes) {
      if (box === null) continue
      left = Math.min(left, box.left)
      right = Math.max(right, box.left + box.width)
      top = Math.min(top, box.top)
      bottom = Math.max(bottom, box.top + box.height + 16) // a pill's day hangs under it
    }
    if (this.moteReach !== null && !this.motesEl.hidden) {
      left = Math.min(left, this.moteReach.left)
      right = Math.max(right, this.moteReach.right)
      top = Math.min(top, this.moteReach.top)
      bottom = Math.max(bottom, this.moteReach.bottom)
    }
    // A margin past whatever reaches out of the stage; what is inside it moves nothing.
    this.reach = {left: Math.min(0, left - 16), top: Math.min(0, top - 24), right: Math.max(W, right + 16), bottom: Math.max(H, bottom + 24)}
    const fits = Math.min(W / (this.reach.right - this.reach.left), H / (this.reach.bottom - this.reach.top))
    // Never so far out that a name cannot be read (the names grow back as the camera pulls out, setView).
    this.minZoom = Math.max(0.4, Math.min(1, Math.floor(fits * 100) / 100))
  }
  private setView(z: number, x: number, y: number, glide = false, keepTray = false) {
    const next = this.keptView(z, x, y)
    // Within a couple of pixels of home is home.
    this.view = z === 1 && Math.abs(next.x) < 3 && Math.abs(next.y) < 3 ? {z: 1, x: 0, y: 0} : next
    const home = this.isHome()
    const transform = home ? '' : `translate(${this.view.x.toFixed(1)}px,${this.view.y.toFixed(1)}px) scale(${this.view.z.toFixed(4)})`
    this.root.classList.toggle('gliding', glide)
    if (glide) {
      // One glide at a time: an earlier glide's timer would end this one's early.
      window.clearTimeout(this.glideTimer)
      this.timers.delete(this.glideTimer)
      this.glideTimer = this.later(() => this.root.classList.remove('gliding'), 420)
    }
    this.world.style.transform = transform
    this.flat.style.transform = transform
    // Pulled back on a phone, the names grow back toward their own size (sunrise-css --lk), as far as they have
    // room to (roomToGrow).
    if (this.narrow) this.root.style.setProperty('--lk', this.view.z >= 0.85 ? '1' : Math.min(2.2, 0.85 / this.view.z).toFixed(3))
    // Pulled back, a mote's light keeps a size the eye can find; its name is there once it can be read.
    this.root.style.setProperty('--mz', Math.max(1, Math.min(2.6, 0.85 / this.view.z)).toFixed(3))
    this.root.classList.toggle('mote-far', this.view.z < 0.7)
    this.root.classList.toggle('zoomed', !home)
    this.viewButton.hidden = home
    // A phone has no room for the long label beside the chips that pass under it: one word there.
    if (!home) this.viewButton.textContent = this.narrow ? '↺ Today' : this.view.z === 1 ? 'Back to today' : `${Math.round(this.view.z * 100)}% · Back to today`
    if (this.narrow) this.viewButton.setAttribute('aria-label', 'Back to today')
    if (this.trayKind !== null && !keepTray) this.closeTray()
  }
  // ---- Touch (the handlers are in the constructor): touch-camera.ts says where the camera goes, the camera above keeps it in.
  /** The fingers in stage px, against where the stage was when the gesture (re)started. */
  private touchPoints() {
    const {fingers, box} = this.touch!
    return new Map([...fingers].map(([id, at]) => [id, {x: at.x - box.x, y: at.y - box.y}]))
  }
  /** Takes the fingers for the camera, or starts the gesture again from the camera as it is now, so nothing jumps. */
  private touchBegin() {
    const touch = this.touch!
    if (touch.gesture === null) {
      // From here the fingers are the camera's, wherever they go.
      for (const id of touch.fingers.keys()) { try { this.root.setPointerCapture(id) } catch { /* that finger is already up */ } }
    }
    const box = this.root.getBoundingClientRect()
    touch.box = {x: box.left, y: box.top}
    touch.gesture = touchGesture(this.touchPoints(), this.view)
  }
  /**
   * The camera for where the fingers are now, kept inside what is drawn. A pull up or down that the camera cannot
   * follow any further scrolls the page instead (`dy` is how far the finger just moved), so what is under the sky stays
   * reachable on a phone, where the sky fills the screen; and a sky the page has half scrolled away comes back into
   * view before the camera moves. Locked in or full page, the page never moves.
   */
  private touchMove(dy: number) {
    const touch = this.touch!
    let gesture = touch.gesture!
    const points = this.touchPoints()
    if (needsRestart(gesture, points)) { this.touchBegin(); gesture = touch.gesture! }
    const paging = gesture.ids.length === 1 && !this.locked && !this.full
    if (paging && dy !== 0) {
      const box = this.root.getBoundingClientRect()
      const owed = dy > 0 ? Math.max(0, Math.min(dy, -box.top)) : -Math.max(0, Math.min(-dy, box.bottom - window.innerHeight))
      if (Math.abs(owed) >= 0.5 && this.scrollPage(owed)) { this.touchBegin(); return }
    }
    const want = touchView(gesture, points)
    const z = this.zoomLimit(want.z)
    const at = z === want.z ? want : touchView(gesture, points, z)
    const kept = this.keptView(at.z, at.x, at.y)
    this.setView(at.z, at.x, at.y)
    // At an edge the gesture starts again from where the camera stopped, so coming back moves it at once.
    const over = at.y - kept.y
    if (want.z < (this.narrow ? this.minZoom : 0.4) || want.z > 3 || Math.abs(at.x - kept.x) >= 0.5 || Math.abs(over) >= 0.5) {
      if (paging && Math.abs(over) >= 0.5) this.scrollPage(over)
      this.touchBegin()
    }
  }
  /** Scrolls the page as a finger moving `dy` px down would; true when it moved. What it took is kept for the fling. */
  private scrollPage(dy: number) {
    const was = window.scrollY
    window.scrollBy(0, -dy)
    const moved = was - window.scrollY
    if (moved !== 0) this.touch?.paged.push({at: performance.now(), dy: moved})
    return moved !== 0
  }
  /** A pull that was scrolling the page when the finger left carries on a little, as the page's own scrolling would. */
  private fling(paged: {at: number, dy: number}[]) {
    const now = performance.now()
    const last = paged[paged.length - 1]
    if (last === undefined || now - last.at > 60) return
    const recent = paged.filter(step => now - step.at <= 100)
    const span = Math.max(16, now - recent[0]!.at)
    const speed = recent.reduce((sum, step) => sum + step.dy, 0) / span
    if (Math.abs(speed) <= 0.3) return
    window.scrollBy({top: -speed * 300, behavior: 'smooth'})
    this.flingUntil = now + 800
  }

  private rectIn(el: Element): Box {
    const rect = el.getBoundingClientRect()
    const base = this.root.getBoundingClientRect()
    return {left: rect.left - base.left, top: rect.top - base.top, width: rect.width, height: rect.height}
  }
  private measureStage() {
    const width = Math.max(320, Math.round(this.root.clientWidth))
    const height = Math.max(480, Math.round(this.root.clientHeight))
    this.narrow = width < 700
    this.root.classList.toggle('narrow', this.narrow)
    // Full page on a phone, the ground's strip stays above the home indicator.
    const safe = this.narrow && this.full ? this.safeEl.offsetHeight : 0
    this.stage = {width, height, horizonY: Math.max(240, height - (this.narrow ? 64 + safe : 70))}
    const {say} = this
    const {cap} = this.slots
    cap.style.top = this.narrow ? `${say.offsetTop + say.offsetHeight + 10}px` : ''
    // The capture box at rest: it may grow while you type, and the sky does not move for that.
    const capBottom = cap.offsetTop + Math.min(cap.offsetHeight, 64)
    const sayBottom = say.offsetTop + say.offsetHeight
    this.saidSize = `${say.offsetWidth}x${say.offsetHeight}`
    if (this.narrow) return {topLeft: {width, height: Math.ceil(Math.max(sayBottom, capBottom) + 6)}, topRight: {width: 0, height: 0}}
    return {
      topLeft: {width: Math.ceil(say.offsetLeft + say.offsetWidth + 12), height: Math.ceil(sayBottom + 8)},
      topRight: {width: Math.ceil(width - cap.offsetLeft + 12), height: Math.ceil(capBottom + 8)},
    }
  }

  // ---- Solving: attention, then the rings, then the lead's place in the sky.
  private salience(thing: Thing, elapsed: number, todayOpen: Set<string>) {
    const data = this.data!
    if (thing.outer || thing.under) return 0
    if (this.lateIds.has(thing.id) && this.subject !== null && thing.item.group !== this.subject) return 0
    // A far-side task's salience is its own, from its rank; a task's on today's side follows the clock and the lists.
    const value = thing.salience ?? salienceOf({
      hours: thing.item.hours - elapsed, weight: thing.item.weight, today: todayOpen.has(thing.id),
      currentRank: data.current[thing.id] ?? null, ready: thing.form.spec.ready,
    })
    // What is overdue stays small by the sun: it is never lifted into the sky as the lead, which is what to start next.
    const most = this.lateIds.has(thing.id) ? lateSalience : 1
    if (this.subject !== null) return thing.item.group === this.subject ? Math.min(most, value + 0.25) : 0
    return Math.min(most, value)
  }

  private solve() {
    const data = this.data
    if (data === null || this.destroyed) return
    const {dawn, grow, attention} = this.programs
    const {things} = this
    let corners = this.measureStage()
    const {width: W, horizonY: Y} = this.stage
    const narrow = this.narrow
    const boxed = !narrow
    const horizon = data.horizon
    const elapsed = Math.max(0, (Date.now() - Date.parse(horizon.now)) / 36e5)
    // An open task shrinks nothing: the layout keeps the corners it had, so nothing moves under the work.
    const cornerKey = `${W}x${this.stage.height}`
    if (this.open !== null && this.restCorners?.key === cornerKey) corners = {topLeft: {...this.restCorners.topLeft}, topRight: {...this.restCorners.topRight}}
    else if (this.open === null) this.restCorners = {key: cornerKey, topLeft: {...corners.topLeft}, topRight: {...corners.topRight}}

    // 1. Attention.
    const todayOpen = new Set(data.today.filter(row => !row.completed).map(row => row.id))
    const salience = things.map(thing => Math.round(this.salience(thing, elapsed, todayOpen) * salienceSteps))
    const spent = attention.run({width: W, salience: Array.from({length: thingCount}, (_, index) => salience[index] ?? 0)})
    things.forEach((thing, index) => { thing.level = spent.levels[index] ?? 0 })
    const rankOfThing = (thing: Thing) => spent.ranks[things.indexOf(thing)] ?? 99
    const order = [...things].sort((a, b) => rankOfThing(a) - rankOfThing(b))
    const lead = things.find(thing => thing.level === 3)
    this.leadId = lead?.id ?? ''
    // A phone keeps a shelf under the words for the lead: the arches stand below it.
    const shelfTop = corners.topLeft.height + 10
    const shelf = narrow && lead !== undefined
    const cornersAsDrawn = {topLeft: {...corners.topLeft}, topRight: {...corners.topRight}}
    if (shelf) corners.topLeft.height += this.fullBox(lead, 3, true).height + 30

    // 2. The rings. Gone into a subject, its slice opens to the whole fan and the others fold away.
    const lateThings = things.filter(thing => this.lateIds.has(thing.id))
    const ringThings = things.filter(thing => !thing.outer && !thing.under && !this.lateIds.has(thing.id))
    const outerThings = things.filter(thing => thing.outer)
    const underThings = things.filter(thing => thing.under)
    // On the far side a slice none of whose tasks has a seat still holds its sector: a placeholder with no width,
    // placed after everything (farside.ts). Placeholders are never a form, and never count as not fitting.
    const items = [...ringThings.map(thing => thing.item), ...this.farSide ? this.farSplit?.phantoms.map(phantomItem) ?? [] : []]
    ringThings.forEach((thing, index) => { thing.look = `${items[index]!.zone}${this.farSide && this.theirsIds.has(thing.id) ? ' theirs' : ''}` })
    const groups = this.groupsNow()
    // On the far side each slice is as wide as its share of all its tasks, so its lights have room past the rings.
    const weights = this.farSide && this.farSplit !== null ? sliceWeights(this.farSplit)
      : this.subject === null ? undefined : new Map(groups.map(group => [group, group === this.subject ? 4 : 0]))
    const thingOf = (item: HorizonItem) => ringThings.find(thing => thing.id === item.id)
    // How many real forms found no free place (a placeholder may sit on one: it is placed last, so it moves nothing).
    const misfits = (ring: DawnLayout, input: DawnInput) =>
      input.slots.filter((slot, index) => slot.visible && ring.pills[index]!.visible && !ring.pills[index]!.free && !isPhantom(items[index]?.id ?? '')).length
    const crowded = (ring: DawnLayout, input: DawnInput) => this.farSide ? misfits(ring, input) > 0 : ring.overlapCount > 0
    const bounds = this.farSide ? farBounds : {climb: horizon.bounds.climb - elapsed, altitude: horizon.bounds.altitude - elapsed}
    this.narrowForms.clear()
    this.narrowSeat = false
    const ringInput = (size: readonly [number, number]) => {
      const S = boxed ? (size[1] + 10) / 46 : 1
      const scaled = (box: {width: number, height: number}) => ({width: Math.ceil(box.width / S), height: Math.ceil(box.height / S)})
      const stageNow = {viewportWidth: Math.floor(W / S), horizonY: Math.floor(Y / S), topLeft: scaled(corners.topLeft), topRight: scaled(corners.topRight)}
      const input = toInput({items, groups, bounds, dailies: horizon.dailies.length > 0, ...weights === undefined ? {} : {weights}}, stageNow, item => {
        const thing = thingOf(item)
        if (thing === undefined) return isPhantom(item.id) ? 0 : 80
        // Every slot is a form wide, the lead's too (it lifts into the sky and leaves its seat), so the layout is
        // the same whichever task leads.
        if (boxed) return Math.ceil(((this.narrowSeat && thing.level === 3 ? 64 : this.formBox(thing, size[1]).width) + 10) / S) - 10
        return this.pillWidth(thing)
      })
      return {input, S}
    }
    // The far side's rings are a preference, as on Dawn: a seat that finds no room on its ring (the ring nearest
    // the sun is a short arc) steps one ring out, the least important first, until everything has a place.
    const spreadOut = (input: DawnInput) => {
      let ring = dawn.run(input)
      if (!this.farSide) return ring
      for (let guard = 0; guard < 60 && misfits(ring, input) > 0; guard++) {
        const stuck = items.map((item, index) => ({item, index}))
          .filter(({item, index}) => { const slot = input.slots[index]!; return !isPhantom(item.id) && slot.visible && slot.zone < 3 && !ring.pills[index]!.free })
          .sort((a, b) => (spent.ranks[things.findIndex(thing => thing.id === b.item.id)] ?? 99) - (spent.ranks[things.findIndex(thing => thing.id === a.item.id)] ?? 99))[0]
        if (stuck === undefined) break
        const slot = input.slots[stuck.index]!
        slot.zone += 1
        slot.hours = Math.round(ringHours(slot.zone, 0.5) * 4) / 4
        ring = dawn.run(input)
      }
      return ring
    }
    // The biggest of five form sizes at which Dawn's rings hold them all with no overlap, remembered for this stage.
    let rowSize: readonly [number, number] = formRows[formRows.length - 1]!
    if (boxed) {
      const sizeKey = `${W}x${this.stage.height}|${this.subject ?? ''}|${this.farSide}`
      const fitsAt = (index: number) => {
        const {input} = ringInput(formRows[index]!)
        const fit = spreadOut(input)
        return this.farSide ? misfits(fit, input) === 0 : fit.overlapCount === 0 && fit.unplacedCount === 0
      }
      let index = this.sizeFor.get(sizeKey)
      if (index === undefined) {
        index = 0
        while (index < formRows.length - 1 && !fitsAt(index)) index++
      } else if (!fitsAt(index)) {
        // Later it only steps down, and only to a size that holds everything again; otherwise the size stays and
        // what's in the way narrows or folds (below), so forms don't keep changing size as time passes.
        for (let smaller = index + 1; smaller < formRows.length; smaller++) {
          if (fitsAt(smaller)) { index = smaller; break }
        }
      }
      this.sizeFor.set(sizeKey, index)
      rowSize = formRows[index]!
    }

    const placeAll = (final: boolean): boolean => {
      let demoted = false
      const {input, S} = ringInput(rowSize)
      if (boxed) this.root.style.setProperty('--fz', (rowSize[1] / formHeight).toFixed(3))
      // What matters least folds away when there isn't room for everything: a phone's arches keep the top nine,
      // and anywhere the rings report an overlap, the least important form folds until none is left.
      const rankOf = (item: HorizonItem) => { const thing = thingOf(item); return thing === undefined ? 99 : rankOfThing(thing) }
      const foldable = items.map((item, index) => ({item, index}))
        .filter(({item}) => { const level = thingOf(item)?.level; return boxed ? level !== undefined && level !== 3 : level === 0 })
        .sort((a, b) => rankOf(b.item) - rankOf(a.item))
      if (narrow) foldable.filter(({item}) => rankOf(item) >= 9).forEach(({index}) => { input.slots[index]!.visible = false })
      let ring = spreadOut(input)
      // A form takes the light of the ring it ended up on.
      if (this.farSide) ringThings.forEach((thing, index) => { thing.look = thing.look.replace(/^\w+/, ringZones[input.slots[index]!.zone] ?? 'orbit') })
      const widthOf = (px: number) => Math.ceil((px + 10) / S) - 10
      for (let guard = 0; guard < 40 && crowded(ring, input); guard++) {
        const stuck = items.map((item, index) => ({thing: thingOf(item), index})).filter(({index}) => input.slots[index]!.visible && !ring.pills[index]!.free && !isPhantom(items[index]!.id))
        // A form with no room first tries narrower: the lifted lead leaves only a seat, another form loses some width.
        const squeeze = boxed ? stuck.find(({thing}) => thing !== undefined && (thing.level === 3 ? !this.narrowSeat : !this.narrowForms.has(thing.id))) : undefined
        if (squeeze?.thing !== undefined) {
          if (squeeze.thing.level === 3) this.narrowSeat = true
          else this.narrowForms.add(squeeze.thing.id)
          input.slots[squeeze.index]!.width = widthOf(squeeze.thing.level === 3 ? 64 : this.formBox(squeeze.thing, rowSize[1]).width)
          ring = dawn.run(input)
          continue
        }
        // Then the least important of those in the way folds, never the lead.
        const candidates = foldable.filter(({index, item}) => input.slots[index]!.visible && item.id !== this.leadId)
        const next = candidates.find(({index}) => !ring.pills[index]!.free) ?? candidates[0]
        if (next === undefined) break
        input.slots[next.index]!.visible = false
        ring = dawn.run(input)
      }
      // A phone's bubble where the rings put it, nudged out along its ray until it and its day are clear of the sun
      // and its dailies (the rings' core is a box in their own units, and stands taller than the sun is drawn) and
      // the sun's own name over it (a finger cannot hover to see it, sunrise-css), and `further` past that when
      // another bubble was in its way.
      const further = new Map<number, number>()
      // A phone's beads are fanned out past the sun, a finger apart (beadRing): bubbles keep clear of them too.
      const beadReach = horizon.dailies.length > 0 && !this.farSide ? beadRing(horizon.dailies.length, ring.sunScale, narrow) + beadSize(horizon.dailies.length, ring.sunScale, narrow) / 2 : 0
      const sunClear = Math.max((dailyRadius + 8) * ring.sunScale + 20, narrow ? beadReach + 8 : 0)
      // Over a phone's beads the sun's name rises into the box roomToGrow keeps for it (renderGround's --lift).
      const nameTop = narrow && beadReach > 0 ? Y - Math.max((dailyRadius + 8) * ring.sunScale, beadReach + 4) - 16 : null
      const pillAt = (index: number, extra = further.get(index) ?? 0) => {
        const out = ring.pills[index]!, width = input.slots[index]!.width
        const vx = out.x - W / 2, vy = out.y - Y, r = Math.hypot(vx, vy) || 1
        const at = (more: number) => { const x = out.x + vx / r * more, y = out.y + vy / r * more; return {left: x - width / 2, right: x + width / 2, top: y - 14, bottom: y + 14, x} }
        const clear = (box: ReturnType<typeof at>) => Math.hypot(Math.max(box.left - W / 2, 0, W / 2 - box.right), Math.max(box.top - Y, 0, Y - box.bottom - 16)) >= sunClear
          && (nameTop === null || box.right < W / 2 - 52 || box.left > W / 2 + 52 || box.bottom + 16 < nameTop - 2 || box.top > nameTop + 16)
        let more = 0
        while (more < 80 && !clear(at(more))) more += 4
        return at(more + extra)
      }
      // A phone's report counts the lead's empty seat, so it can stay above zero with nothing left to fold. What is
      // drawn is what counts there: a bubble over another's name or its day moves out along its ray into clear sky
      // under the shelf, or else folds (a faint bubble reads better than one name over another). Always the less
      // important of the two, never the lead.
      if (narrow) {
        type Pill = ReturnType<typeof pillAt>
        const clash = (a: Pill, b: Pill) => a.left < b.right + 2 && a.right > b.left - 2
          && (a.top < b.bottom + 2 && a.bottom > b.top - 2 || Math.abs(a.x - b.x) < 40 + (a.right - a.left) / 2 && a.top < b.bottom + 16 && a.bottom > b.bottom)
        const onStage = (a: Pill) => a.left >= 4 && a.right <= W - 4 && a.top >= corners.topLeft.height + 4 && a.bottom + 16 <= Y - 4
        for (let guard = 0; guard < 16; guard++) {
          const shown = items.map((item, index) => ({item, index})).filter(({item, index}) => input.slots[index]!.visible && ring.pills[index]!.visible && item.id !== this.leadId && !isPhantom(item.id))
          const hit = shown.flatMap(a => shown.filter(b => b !== a && clash(pillAt(a.index), pillAt(b.index))).map(b => rankOf(a.item) > rankOf(b.item) ? a : b))
          const least = hit.sort((a, b) => rankOf(b.item) - rankOf(a.item))[0]
          if (least === undefined) break
          const others = shown.filter(other => other !== least).map(other => pillAt(other.index))
          const room = Array.from({length: 18}, (_, step) => (further.get(least.index) ?? 0) + 8 * (step + 1))
            .find(extra => { const moved = pillAt(least.index, extra); return onStage(moved) && others.every(other => !clash(moved, other) && !clash(other, moved)) })
          if (room !== undefined) { further.set(least.index, room); continue }
          input.slots[least.index]!.visible = false
          further.clear()
          ring = dawn.run(input)
        }
      }
      // Back to real pixels. The sun is drawn no bigger than the core the forms keep clear of.
      const kxNow = ring.kx * S
      const kyNow = ring.ky * S
      const ss = boxed ? Math.max(0.6, Math.min(kxNow, (ring.core * S - 2) / (dailyRadius + 8))) : ring.sunScale
      this.last = {x: W / 2, sunR: (dailyRadius + 8) * ss, clearR: Math.max((dailyRadius + 8) * ss, narrow ? beadReach + 4 : 0), ss, kx: kxNow, ky: kyNow}
      this.moteFrom = this.farSide ? rings[4] * kxNow + farLightsPast : 0
      const dx = (W - Math.floor(W / S) * S) / 2
      const dy = Y - Math.floor(Y / S) * S
      const pillBoxes = new Map<Thing, Box>()
      items.forEach((item, index) => {
        const thing = thingOf(item)
        const out = ring.pills[index]!
        if (thing === undefined || !out.visible) return
        if (boxed) {
          // The program kept a band 16 above and 30 below the pill's centre: the form sits in the middle of it.
          const {width, height} = this.formBox(thing, rowSize[1])
          pillBoxes.set(thing, {left: out.x * S + dx - width / 2, top: out.y * S + dy + 7 * S - height / 2, width, height})
          return
        }
        const {left, right, top} = pillAt(index)
        pillBoxes.set(thing, {left, top, width: right - left, height: 28})
      })

      // 3. The lead, lifted into the nearest free sky, clear of everything on the rings.
      const sunBox: GrowBox = {left: Math.floor(W / 2 - this.last.clearR), top: Math.floor(Y - this.last.clearR), right: Math.ceil(W / 2 + this.last.clearR), bottom: Y + 4}
      const cornerBoxes: GrowBox[] = [
        {left: 0, top: 0, right: cornersAsDrawn.topLeft.width, bottom: cornersAsDrawn.topLeft.height},
        {left: W - cornersAsDrawn.topRight.width, top: 0, right: W, bottom: cornersAsDrawn.topRight.height},
      ].filter(box => box.right > box.left && box.bottom > box.top)
      // The controls across the top stay on the screen: the lead is not lifted under them.
      const controls = this.allButton.parentElement
      if (controls !== null && !narrow) {
        const frame = this.root.getBoundingClientRect(), box = controls.getBoundingClientRect()
        if (box.width > 0 && box.height > 0) cornerBoxes.push({left: Math.floor(box.left - frame.left), top: 0, right: Math.ceil(box.right - frame.left), bottom: Math.ceil(box.bottom - frame.top)})
      }
      const growBox = (box: Box): GrowBox => ({left: Math.floor(box.left), top: Math.floor(box.top), right: Math.ceil(box.left + box.width), bottom: Math.ceil(box.top + box.height + 18)})
      const growBounds = {left: 10, top: 10, right: W - 10, bottom: Y - 6}
      const placed: GrowBox[] = []
      const place = (thing: Thing, size: {width: number, height: number}, anchor: {x: number, y: number, width: number, height: number}) => {
        // The forms on the rings first, then those on the outer rings above the horizon (one veiled under the words
        // is not drawn while the camera is home, so it is no obstacle).
        const others = [...pillBoxes].filter(([other]) => other !== thing && other.level !== 3 && !other.under)
        const obstacles = [sunBox, ...cornerBoxes, ...placed, ...[...others.filter(([other]) => !other.outer), ...others.filter(([other]) => other.outer && !other.look.includes('veiled'))].map(([, box]) => growBox(box))].slice(0, 40)
        const sticky = thing.hook !== null && thing.hook.width === size.width && thing.hook.height === size.height
        const growInput: GrowInput = {
          bounds: growBounds, gap: narrow ? 8 : 14, box: {width: Math.round(size.width), height: Math.round(size.height)},
          anchor: {x: Math.round(anchor.x), y: Math.round(anchor.y), width: Math.round(anchor.width), height: Math.round(anchor.height)},
          current: sticky ? {left: Math.round(thing.hook!.left * 2) / 2, top: Math.round(thing.hook!.top * 2) / 2} : null,
          obstacles,
        }
        return grow.run(growInput)
      }
      // What is overdue is on no ring: its time has come. Each takes the free place nearest the sun, on its
      // subject's side (straight above for a subject with no slice today), and stays there while that place is free.
      const lateStage = {cx: W / 2, cy: Y, sunR: this.last.clearR, bounds: {...growBounds, top: boxed ? growBounds.top : corners.topLeft.height + 4}, gap: narrow ? 8 : 12}
      const lateTaken = [...cornerBoxes, ...[...pillBoxes].filter(([other]) => other.level !== 3 && !other.outer && !other.under).map(([, box]) => growBox(box))]
      for (const thing of lateThings) {
        thing.look = 'ignition late'
        if (this.subject !== null && thing.item.group !== this.subject) continue
        const sector = ring.sectors[groups.indexOf(thing.item.group)]
        const size = boxed ? this.formBox(thing, rowSize[1]) : {width: this.pillWidth(thing), height: 28}
        // A phone's bubble has its day under it.
        const found = placeLate({width: size.width, height: size.height + (boxed ? 0 : 18)}, sector === undefined || !sector.shown ? 90 : sector.mid, lateStage, lateTaken,
          thing.lastBox === null ? null : {...thing.lastBox, height: thing.lastBox.height + (boxed ? 0 : 18)})
        // With no free place it has no form now: it is a red light on the horizon instead (renderMotes).
        if (found === null) continue
        const box = {left: found.left, top: found.top, width: found.width, height: found.height - (boxed ? 0 : 18)}
        pillBoxes.set(thing, box)
        lateTaken.push(growBox(box))
      }
      // The lead rises out of its slice: its anchor is where its ray leaves the outer ring, so it opens into the
      // sky above its own subject. On a phone it takes the shelf instead.
      const rayAnchor = (x: number, y: number) => {
        const angle = Math.atan2((Y - y) / this.last.ky, (x - W / 2) / this.last.kx)
        const r = rings[4] + 6
        return {x: W / 2 + r * this.last.kx * Math.cos(angle), y: Y - r * this.last.ky * Math.sin(angle), width: 2, height: 2}
      }
      // The outer rings: the same ring program lays out what is further off, and each place is then pushed out
      // along its own ray, past Orbit. Things only get further apart that way, so nothing it placed overlaps.
      this.outerR = 0
      if (outerThings.length > 0 && this.subject === null) {
        const far = outerThings.map(thing => this.outerItem(thing.item, elapsed))
        const stageOut = {viewportWidth: Math.floor(W / S), horizonY: Math.floor(Y / S), topLeft: {width: 0, height: 0}, topRight: {width: 0, height: 0}}
        const out = dawn.run(toInput({items: far, groups: groupsOf(far), bounds: farBounds, dailies: false}, stageOut, item => {
          const thing = outerThings.find(candidate => candidate.id === item.id)
          if (thing === undefined) return 80
          return boxed ? Math.ceil((this.formBox(thing, rowSize[1]).width + 10) / S) - 10 : this.pillWidth(thing)
        }))
        const push = rings[4] * kxNow + 40 - rings[0] * out.kx * S
        this.outerR = rings[4] * out.kx * S + push
        this.outerKy = out.ky * S
        // A phone's stage is topped by the words and the capture box, then the lead's shelf, all the way across. The
        // words and the box step back once the camera moves (sunrise-css .zoomed); the lead never does.
        const wordsBottom = cornersAsDrawn.topLeft.height, shelfBottom = corners.topLeft.height
        outerThings.forEach((thing, index) => {
          const pill = out.pills[index]!
          thing.look = far[index]!.zone === 'ignition' ? 'altitude' : 'orbit'
          if (!pill.visible || !pill.free) return
          if (!boxed) {
            // A phone's rings stand taller than they are wide, so the outer ones are ellipses around them, 40 past
            // Orbit all the way round: each place keeps its angle and how far out it is. One that lands on the lead's
            // shelf goes further out along its ray until it is clear (its day hangs 42 under its top); one under the
            // words stays and is veiled while they are up, as on a wide screen, and so is one the screen's edge
            // would cut in half.
            const u = (pill.x - W / 2) / out.kx, v = (Y - pill.y) / out.ky, reach = Math.hypot(u, v) || 1
            const cx = W / 2 + u / reach * (rings[4] * kxNow + 40 + (reach - rings[0]) * out.kx)
            const cy = Y - v / reach * (rings[4] * kyNow + 40 + (reach - rings[0]) * out.ky)
            const vx = cx - W / 2, vy = cy - Y, r = Math.hypot(vx, vy) || 1
            const width = this.pillWidth(thing)
            const boxAt = (more: number): Box => ({left: cx + vx / r * more - width / 2, top: cy + vy / r * more - 14, width, height: 28})
            const across = (box: Box, from: number, to: number) => box.top < to + 8 && box.top + 42 > from - 8
            let more = 0
            while (more < 900 && shelfBottom > wordsBottom && across(boxAt(more), wordsBottom, shelfBottom)) more += 16
            const box = boxAt(more)
            if (across(box, 0, wordsBottom) || box.left < 0 || box.left + width > W) thing.look += ' veiled'
            pillBoxes.set(thing, box)
            return
          }
          const cx = pill.x * S + dx, cy = pill.y * S + dy + 7 * S
          const vx = cx - W / 2, vy = cy - Y, r = Math.hypot(vx, vy) || 1
          const {width, height} = this.formBox(thing, rowSize[1])
          // A place that lands under the headline stays where it is and fades away while the words are up: it is
          // there again as soon as he moves the camera, when the words step back. One under the capture box, which
          // never steps back, goes further out along its ray until it is clear.
          const boxAt = (reach: number) => ({left: cx + vx / r * reach - width / 2, top: cy + vy / r * reach - height / 2, width, height})
          const on = (box: Box, corner: GrowBox | undefined) => corner !== undefined && box.left < corner.right + 14 && box.left + box.width > corner.left - 14 && box.top < corner.bottom + 14 && box.top + box.height > corner.top - 14
          const words: GrowBox | undefined = cornersAsDrawn.topLeft.width > 0 ? {left: 0, top: 0, right: cornersAsDrawn.topLeft.width, bottom: cornersAsDrawn.topLeft.height} : undefined
          const capture: GrowBox | undefined = cornersAsDrawn.topRight.width > 0 ? {left: W - cornersAsDrawn.topRight.width, top: 0, right: W, bottom: cornersAsDrawn.topRight.height} : undefined
          let reach = push
          while (reach < push + 900 && on(boxAt(reach), capture)) reach += 16
          if (on(boxAt(reach), words)) thing.look += ' veiled'
          pillBoxes.set(thing, boxAt(reach))
        })
      } else if (!this.farSide && this.subject === null) {
        // Nothing is out there today; the rings still are, so the sky reads as going on.
        this.outerR = rings[4] * kxNow + 40 + (rings[4] - rings[0]) * kxNow
        this.outerKy = kyNow
      }
      // Under the sun: the same ring program lays out what is behind today, and each place is mirrored below the
      // horizon and pushed down past the ground's own strip.
      this.underK = kxNow
      this.underKy = kyNow
      // On the far side its lower half is under the sun, a sector to each of its slices. Today's side has nothing
      // there: what has no deadline is on the far side. The ground stays.
      const tracks: {name: string}[] = this.farSide ? this.farUnder?.slices.map(slice => ({name: slice.key})) ?? [] : []
      this.trackSectors = []
      if ((underThings.length > 0 || tracks.length > 0) && this.subject === null) {
        const low = underThings.map(thing => {
          const at = this.underPlace.get(thing.id) ?? {ring: 3, through: 0.5, look: 'under'}
          thing.look = at.look
          return {...thing.item, zone: ringZones[at.ring]!, hours: ringHours(at.ring, at.through)}
        })
        // A section with nothing in it still has its slice: a place that is held, with no task in it.
        const lowGroups = tracks.map(track => track.name)
        for (const track of tracks) {
          if (low.some(item => item.group === track.name) || low.length >= 16) continue
          low.push({id: `track:${track.name}`, listType: 'want-to-do', title: '', short: '', label: '', group: track.name, weight: 1, due: '', implied: false, hours: ringHours(3, 0.5), zone: ringZones[3]!, day: '', left: ''})
        }
        const stageLow = {viewportWidth: Math.floor(W / S), horizonY: Math.floor(Y / S), topLeft: {width: 0, height: 0}, topRight: {width: 0, height: 0}}
        // No section is squeezed to a sliver by a fuller one: each is at least as wide as three tasks.
        const lowWeights = new Map(lowGroups.map(group => { const count = low.filter(item => item.group === group).length; return [group, Math.round(Math.max(3, count) / Math.max(1.25, count) * 16) / 16] }))
        const under = dawn.run(toInput({items: low, groups: lowGroups.length > 0 ? lowGroups : groupsOf(low), bounds: farBounds, dailies: false, weights: lowWeights}, stageLow, item => {
          const thing = underThings.find(candidate => candidate.id === item.id)
          if (thing === undefined) return 80
          return boxed ? Math.ceil((this.formBox(thing, rowSize[1]).width + 10) / S) - 10 : this.pillWidth(thing)
        }))
        this.underK = under.kx * S
        this.underKy = under.ky * S
        this.trackSectors = tracks.flatMap((track, index) => { const sector = under.sectors[index]; return sector === undefined || !sector.shown ? [] : [{name: track.name, mid: sector.mid, a0: sector.a0, a1: sector.a1}] })
        underThings.forEach((thing, index) => {
          const pill = under.pills[index]!
          if (!pill.visible || !pill.free) return
          if (!boxed) {
            // A phone's rings stand taller than they are wide: the place is mirrored onto the same ellipses below the
            // horizon, then pushed down past the ground's strip, as a bubble like the rest.
            const u = (pill.x - W / 2) / under.kx, v = (Y - pill.y) / under.ky, reach = Math.hypot(u, v) || 1
            const cx = W / 2 + u / reach * (reach * under.kx + underPush), cy = Y + v / reach * (reach * under.ky + underPush)
            const width = this.pillWidth(thing)
            // One the screen's edge would cut comes in to it, unless that puts it on another.
            const box = {left: cx - width / 2, top: cy - 14, width, height: 28}
            const inside = {...box, left: Math.max(6, Math.min(W - 6 - width, box.left))}
            const taken = [...pillBoxes].some(([other, at]) => other.under && inside.left < at.left + at.width + 6 && inside.left + width + 6 > at.left && inside.top < at.top + at.height + 6 && inside.top + 34 > at.top)
            pillBoxes.set(thing, taken ? box : inside)
            return
          }
          const cx = pill.x * S + dx, cy = pill.y * S + dy + 7 * S
          const vx = cx - W / 2, vy = cy - Y, r = Math.hypot(vx, vy) || 1
          const {width, height} = this.formBox(thing, rowSize[1])
          pillBoxes.set(thing, {left: cx + vx / r * underPush - width / 2, top: Y - (vy + vy / r * underPush) - height / 2, width, height})
        })
      }
      for (const thing of order) {
        const pill = pillBoxes.get(thing)
        const anchor = pill === undefined ? null : {x: pill.left + pill.width / 2, y: pill.top + pill.height / 2, width: pill.width, height: pill.height}
        thing.shown = anchor !== null
        thing.from = anchor === null ? null : {x: anchor.x, y: anchor.y}
        // Everything but the lead sits where the rings put it.
        if (anchor === null || thing.level !== 3) { thing.hook = null; continue }
        let size = this.fullBox(thing, 3, narrow)
        const hookAnchor = shelf ? {x: Math.round(W / 2), y: shelfTop + size.height + 8 + 1, width: 2, height: 2} : rayAnchor(anchor.x, anchor.y)
        // It looks for room above its own slice, then beside its seat, then in the open sky under the capture box,
        // which the rings leave free.
        const anchors = [hookAnchor, ...narrow ? [] : [anchor, {x: Math.round(W * 0.74), y: cornersAsDrawn.topRight.height + 40, width: 2, height: 2}]]
        const tryAll = () => { for (const at of anchors) { const found = place(thing, size, at); if (found.free) return found } return place(thing, size, hookAnchor) }
        let result = tryAll()
        // A lead with no room for all its parts opens with fewer: its picture, a line and its button.
        this.compactLead = narrow
        if (!result.free && !narrow) {
          size = this.fullBox(thing, 3, true)
          result = tryAll()
          this.compactLead = result.free
        }
        if (result.free) {
          thing.hook = {left: result.left, top: result.top, ...size}
          placed.push(growBox(thing.hook))
          // A form on the outer rings the open lead still lies on (there were more than the lead can look around)
          // steps back while the camera is home, as one under the words does.
          const hook = thing.hook
          for (const [other, box] of pillBoxes) {
            if (!other.outer || other.look.includes('veiled')) continue
            if (box.left < hook.left + hook.width && box.left + box.width > hook.left && box.top < hook.top + hook.height && box.top + box.height > hook.top) other.look += ' veiled'
          }
          continue
        }
        // No room to open: it stays a form like the rest, lit.
        thing.hook = null
        thing.level = 2
        demoted = true
      }
      if (!demoted || final) {
        // The slices as drawn, on either side: the lights take their places over them.
        this.sectorsNow = groups.flatMap((group, index) => { const sector = ring.sectors[index]; return sector === undefined || !sector.shown ? [] : [{group, a0: sector.a0, a1: sector.a1, mid: sector.mid}] })
        // The same places in Dawn's units: the 3D world stands today's tasks where the rings put them.
        if (!this.farSide) this.spaceLayout = {
          spots: [...pillBoxes].filter(([thing]) => !thing.outer && !thing.under).map(([thing, box]) => ({
            item: thing.item, x: 600 + (box.left + box.width / 2 - W / 2) / kxNow, y: 560 - (Y - (box.top + box.height / 2)) / kyNow,
          })),
          sectors: this.sectorsNow,
        }
        this.commit = () => {
          this.render(pillBoxes, kxNow)
          this.renderSubjects(ring.sectors, kxNow, kyNow)
          this.renderTracks()
          this.renderGround()
          if (narrow) this.roomToGrow()
        }
      }
      return demoted
    }
    // Twice when the lead finds no room in the sky: it stays a form on its ring, and the rings are laid out for that.
    for (let pass = 0; pass < 3; pass++) {
      if (!placeAll(pass === 2)) break
    }
    this.commit()
    this.drawFlat()
    this.renderMotes()
    this.writeHeadline(order)
    if (narrow) {
      // What is drawn changed: the camera stays inside it (without closing a tray it has not moved for).
      this.measureReach()
      const kept = this.keptView(Math.max(this.minZoom, this.view.z), this.view.x, this.view.y)
      if (Math.abs(kept.z - this.view.z) > 1e-3 || Math.abs(kept.x - this.view.x) >= 0.5 || Math.abs(kept.y - this.view.y) >= 0.5) this.setView(kept.z, kept.x, kept.y, false, true)
    }
    this.host.onLayout?.()
    // The words changed size: the corners the rings keep clear of changed with them, so lay it out once more.
    if (this.open === null && this.saidSize !== `${this.say.offsetWidth}x${this.say.offsetHeight}` && !this.resolving) {
      this.resolving = true
      try { this.solve() } finally { this.resolving = false }
    }
  }
  private resolving = false

  // ---- Rendering every thing from its level and boxes. CSS carries each one smoothly to its new shape.
  private render(pillBoxes: Map<Thing, Box>, kx: number) {
    const {width: W, horizonY: Y} = this.stage
    const boxed = !this.narrow
    const started = this.data?.started ?? {}
    let lines = ''
    let glow: Box | null = null
    for (const thing of this.things) {
      const {el, face, body} = thing
      const pill = pillBoxes.get(thing)
      const level = thing.level
      const isHook = level === 3 && thing.hook !== null
      const rest: Box | null = thing.hook ?? pill ?? null
      const isBox = boxed && !isHook && rest !== null
      const isHot = this.hot === thing && this.open === null
      const box: Box | null = isBox && isHot && rest !== null ? this.grown(thing, rest) : rest
      thing.at = null
      thing.rest = null
      const isStarted = started[thing.id] !== undefined || this.startedHere.has(thing.id)
      el.className = `thing lv${level} ${thing.look}${isHook ? ' hook' : ''}${isBox ? ' form' : ''}${isBox && thing.id === this.leadId ? ' lead' : ''}${isHot ? ' hot' : ''}${isStarted ? ' started' : ''}`
      this.keyReach(thing, (isBox || isHook) && thing.shown && !thing.inert && this.open === null && box !== null)
      if (pill !== undefined && !isHook) thing.lastBox = pill
      if (this.open === thing.id && box !== null && thing.shown) {
        // It grew into the workspace right where it was: its form waits underneath.
        el.classList.add('opened')
        this.setBox(el, box)
        thing.at = box
        thing.rest = rest
        thing.seat.classList.remove('on')
        continue
      }
      if (!thing.shown || box === null) {
        // Folded, not finished: it stays where it was as a faint bubble.
        if (thing.lastBox !== null && this.open === null && this.subject === null) {
          el.classList.add('ghost')
          this.setBox(el, thing.lastBox)
        } else {
          el.classList.add('gone')
        }
        thing.seat.classList.remove('on')
        thing.lifted = false
        continue
      }
      this.setBox(el, box)
      thing.at = box
      thing.rest = rest
      if (isHook || (isBox && thing.id === this.leadId)) glow = box
      if (!isHook && !isBox) {
        // A narrow screen: a bubble with the task's name.
        const label = this.pillLabel(thing)
        if (face.dataset['key'] !== label) { face.dataset['key'] = label; face.innerHTML = `<b>${escapeText(label)}</b>` }
        if (body.dataset['key'] !== '') { body.dataset['key'] = ''; body.replaceChildren() }
      }
      if (isHook || isBox) {
        // The small form in its shape's outline, and its parts stacked for when it opens.
        const key = `${isHook}|${isHook && this.compactLead}|${this.narrowForms.has(thing.id)}|${this.isCompact(thing)}|${this.narrow}`
        if (body.dataset['key'] !== key) {
          body.dataset['key'] = key
          const small = document.createElement('div')
          small.className = 'm'
          const full = document.createElement('div')
          full.className = 'f'
          if (!isHook) small.append(smallForm(thing.form, this.narrowWidth(thing), this.isCompact(thing)))
          full.append(fullForm(thing.form, isHook ? 3 : 2, isHook && this.compactLead))
          body.replaceChildren(small, full)
        }
      }
      // Lifted off its ring: its home keeps a seat, and a thread of light runs to it.
      thing.lifted = isHook && pill !== undefined
      thing.seat.classList.toggle('on', thing.lifted)
      if (pill !== undefined) {
        thing.seat.style.transform = `translate(${(pill.left + pill.width / 2).toFixed(1)}px,${(pill.top + pill.height / 2).toFixed(1)}px) translate(-50%,-50%)`
        thing.seat.style.width = `${Math.min(pill.width, 120)}px`
      }
      if (thing.lifted && thing.hook !== null && thing.from !== null) {
        const sx = thing.from.x
        const sy = thing.from.y
        const hx = Math.max(thing.hook.left + 14, Math.min(thing.hook.left + thing.hook.width - 14, sx))
        const hy = Math.max(thing.hook.top, Math.min(thing.hook.top + thing.hook.height, sy))
        lines += `<linearGradient id="sr-thread" gradientUnits="userSpaceOnUse" x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}"><stop offset="0" stop-color="#ffd6aa" stop-opacity="0.35"/><stop offset=".25" stop-color="#ffd6aa" stop-opacity="0.04"/><stop offset=".6" stop-color="#ffd6aa" stop-opacity="0.3"/><stop offset="1" stop-color="#ffe2c4" stop-opacity="0.9"/></linearGradient>`
          + `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="url(#sr-thread)" class="lead"/>`
      }
    }
    this.glowEl.classList.toggle('on', glow !== null)
    if (glow !== null) { this.setBox(this.glowEl, glow); this.glowEl.style.borderRadius = glow.height < 110 ? `${Math.round(glow.height / 2)}px` : '20px' }
    this.paintGhosts()
    // A card lifted off where its form rests leaves that place holding it open (bridgeEl).
    const hot = this.hot, lifted = hot !== null && this.open === null && !this.narrow && hot.at !== null && hot.rest !== null && hot.el.classList.contains('form')
      && (hot.rest.top + hot.rest.height > hot.at.top + hot.at.height || hot.rest.top < hot.at.top)
    this.bridgeEl.classList.toggle('on', lifted)
    if (lifted) this.setBox(this.bridgeEl, hot.rest!)
    // A faint bubble never sits under something drawn: there it just goes.
    for (const thing of this.things) {
      const ghost = thing.lastBox
      if (!thing.el.classList.contains('ghost') || ghost === null) continue
      const under = this.things.some(other => other.at !== null && ghost.left < other.at.left + other.at.width && ghost.left + ghost.width > other.at.left
        && ghost.top < other.at.top + other.at.height && ghost.top + ghost.height > other.at.top)
      if (under) { thing.el.classList.remove('ghost'); thing.el.classList.add('gone') }
    }
    if (this.farSide && this.subject === null && this.sectorsNow.length > 1) {
      // Where one slice of the far side ends and the next begins, from the rim of the rings out through the lights.
      const {kx, ky} = this.last
      const ray = (degrees: number) => {
        const angle = degrees * Math.PI / 180
        const point = (r: number) => ({x: W / 2 + r * kx * Math.cos(angle), y: Y - r * ky * Math.sin(angle)})
        const from = point(rings[4] + 26), to = point(rings[4] * 7)
        return `<line class="slice" x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}"/>`
      }
      for (let index = 1; index < this.sectorsNow.length; index++) lines += ray((this.sectorsNow[index - 1]!.a1 + this.sectorsNow[index]!.a0) / 2)
    }
    this.threads.setAttribute('viewBox', `0 0 ${W} ${this.stage.height}`)
    this.threads.innerHTML = lines
    // The rings' names on the ground, as Dawn's, then the outer rings': stretches of the calendar. On the far side
    // the rings are the head of the ranking, and the last name is for the lights past them.
    const now = Date.now()
    const names = [
      ...this.farSide
        ? [['Now', 'best payoff'], ['Next', 'next best'], ['After', 'after those'], ['Later', 'still near the top']]
        : this.options.ringNames?.slice(0, 4) ?? [['Ignition', 'next 48h'], ['Climb', 'this week'], ['Altitude', 'next week'], ['Orbit', 'later']],
      ...this.options.ringNames !== undefined && this.options.ringNames.length >= 8 ? this.options.ringNames.slice(4, 8) : [['Month', `to ${monthDay(new Date(now + farDays[0] * 864e5))}`], ['Season', `to ${monthDay(new Date(now + farDays[1] * 864e5))}`],
      ['Year', `to ${new Date(now + farDays[2] * 864e5).toLocaleDateString('en-US', {month: 'short', year: 'numeric'})}`], ['Beyond', 'later']],
      this.farSide ? ['The rest', 'further out ranks lower'] : ['No date', 'whenever'],
    ]
    const stars = [...this.motes.values()].some(mote => mote.kind === (this.farSide ? 'ranked' : 'nodate') && mote.at !== null)
    const outerK = this.outerR > 0 ? (this.outerR - rings[4] * kx - 40) / (rings[4] - rings[0]) : 0
    this.zoneEls.forEach((zone, index) => {
      const html = `<b>${names[index]![0]}</b><small>${names[index]![1]!.toUpperCase()}</small>`
      if (zone.dataset['html'] !== html) { zone.innerHTML = html; zone.dataset['html'] = html }
      const outer = index >= 4
      const mid = index === 8
        ? this.farSide ? this.moteFrom + 70 : this.outerR + 76
        : outer
        ? rings[4] * kx + 40 + ((rings[index - 4]! + rings[index - 3]!) / 2 - rings[0]) * outerK
        : (rings[index]! + rings[index + 1]!) / 2 * kx
      zone.style.transform = `translate(${(W / 2 - mid).toFixed(1)}px,${(Y + 30).toFixed(1)}px) translate(-50%,-62%) scale(${Math.min(1, kx).toFixed(3)})`
      zone.style.opacity = kx < 0.6 || (outer && this.outerR <= 0) || (index === 8 && !stars) ? '0' : '1'
    })
  }
  // A form under the pointer opens around its own centre, kept on the stage, with room above and to its left for
  // the steps that stand behind it, and lifted clear of the dailies' beads on the sun.
  private grown(thing: Thing, rest: Box): Box {
    const open = this.fullBox(thing, 2)
    // A task's glance stays a glance: never taller than about half the sky.
    if (thing.form.spec.glance !== undefined) open.height = Math.min(open.height, Math.max(220, Math.round(this.stage.horizonY * 0.52)))
    const left = rest.left + rest.width / 2 - open.width / 2, top = rest.top + rest.height / 2 - open.height / 2
    // Out past the stage (the outer rings) it opens where it is.
    if (thing.outer || thing.under) return {left, top, ...open}
    const behind = this.narrow ? 0 : Math.min(3, thing.form.spec.after?.steps.length ?? 0)
    const x = Math.max(8 + behind * ghostDx, Math.min(this.stage.width - 8 - open.width, left))
    let y = Math.max(8 + behind * ghostDy, Math.min(this.stage.horizonY - 6 - open.height, top))
    // Opened over the sun it would lie on the beads: it rises until its bottom edge clears the highest bead (with
    // its check) under it, as far as the top of the stage allows.
    const beads = this.beadsTop(x, open.width)
    if (y + open.height > beads) y = beads - open.height
    return {left: x, top: Math.max(8, y), ...open}
  }
  /**
   * The highest point of the dailies' beads (with the check at a bead's corner, and a small margin) across a run
   * of the stage from `left`, `width` wide, in world px. Infinity when no bead is drawn there.
   */
  private beadsTop(left: number, width: number): number {
    const dailies = this.data?.horizon.dailies ?? []
    if (dailies.length === 0 || this.farSide || this.narrow) return Infinity
    // A bead's check sits 8px out past its corner and is 17px wide (sunrise-css .bead-tick): 9px past the bead.
    const tick = 9, margin = 6
    let top = Infinity
    dailies.forEach((_, index) => {
      const at = this.beadAt(index, dailies.length)
      const reach = at.d / 2 + tick
      if (at.x + reach + margin <= left || at.x - reach - margin >= left + width) return
      top = Math.min(top, at.y - reach - margin)
    })
    return top
  }
  /** A form he can reach with Tab, named for a screen reader with what is next and the steps after it, or not. */
  private keyReach(thing: Thing, on: boolean) {
    const el = thing.el
    if (!on) {
      if (el.hasAttribute('tabindex')) { el.removeAttribute('tabindex'); el.removeAttribute('role'); el.removeAttribute('aria-label') }
      return
    }
    const spec = thing.form.spec
    const after = spec.after
    const label = [trimDots(spec.name || thing.item.short), spec.next ? `Next: ${spec.next}` : '',
      after !== undefined && after.steps.length > 0 ? `Then: ${after.steps.join('; ')}${after.more > 0 ? ` and ${after.more} more` : ''}` : ''].filter(Boolean).join('. ')
    if (el.getAttribute('tabindex') !== '0') { el.setAttribute('tabindex', '0'); el.setAttribute('role', 'button') }
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label)
  }
  /**
   * The steps after the hovered (or focused) form's current one, standing behind its opened card: up and left of
   * its top-left corner, one line each, fainter the further back. Each opens the task on that step. Only a form
   * that opens on a wide screen has them; lib/task-standing.ts laterSteps says which steps they are.
   */
  private paintGhosts() {
    const thing = this.hot
    const box = thing?.at ?? null
    const after = thing?.form.spec.after
    const show = thing !== null && box !== null && this.open === null && !this.narrow && thing.el.classList.contains('form')
      && thing.shown && !thing.inert && after !== undefined && after.steps.length > 0
    const el = this.ghostsEl
    if (!show) {
      if (this.ghostFor !== null) {
        el.classList.remove('on')
        el.inert = true
        // Focus on a step that goes away goes back to its form.
        if (document.activeElement instanceof Node && el.contains(document.activeElement)) this.ghostFor.el.focus({preventScroll: true})
        this.ghostFor = null
      }
      return
    }
    const key = `${thing.id}\n${after.steps.join('\n')}\n${after.more}`
    if (this.ghostKey !== key) {
      this.ghostKey = key
      const last = after.steps.length
      el.replaceChildren(...after.steps.map((step, index) => {
        const i = index + 1
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'gh'
        button.style.setProperty('--i', String(i))
        const words = document.createElement('span')
        words.textContent = step
        button.append(words)
        const more = i === last && after.more > 0
        if (more) {
          const em = document.createElement('em')
          em.textContent = `+${after.more} more`
          button.append(em)
          button.setAttribute('aria-label', `Then: ${step}, and ${after.more} more steps. Open the task`)
          button.title = `${step} · and ${after.more} more: open the task`
        } else {
          button.dataset['step'] = step
          button.setAttribute('aria-label', `Then: ${step}. Open the task on this step`)
          button.title = step
        }
        return button
      }))   // nearest first: Tab goes from the card to the step right behind it (sunrise-css draws it over the next)
    }
    el.style.translate = `${box.left.toFixed(1)}px ${box.top.toFixed(1)}px`
    el.style.setProperty('--w', `${box.width.toFixed(1)}px`)
    if (this.ghostFor !== thing) {
      // Right after its form in the page, so Tab goes from the card to its steps; drawn again from nothing.
      el.classList.remove('on')
      if (el.previousElementSibling !== thing.el) thing.el.after(el)
      void el.offsetWidth
      this.ghostFor = thing
    }
    el.inert = false
    el.classList.add('on')
  }
  /** Puts down a task that was being dragged, without merging anything. */
  private endDrag() {
    const drag = this.drag
    if (drag === null) return
    this.drag = null
    drag.chip?.remove()
    drag.el.classList.remove('mrg-from')
    drag.over?.el.classList.remove('mrg-over')
    this.root.classList.remove('merging')
  }
  private setHot(thing: Thing | null) {
    if (this.hot === thing) return
    this.hot = thing
    this.root.classList.toggle('hovering', thing !== null)
    // Coming back to rest is as quick as growing was.
    this.root.classList.add('settling')
    window.clearTimeout(this.settleTimer)
    this.settleTimer = window.setTimeout(() => this.root.classList.remove('settling'), 340)
    this.commit()
  }
  private setBox(el: HTMLElement, box: Box) {
    // The translate property, not transform: then the scale property shrinks a thing about its own centre.
    el.style.translate = `${box.left.toFixed(1)}px ${box.top.toFixed(1)}px`
    el.style.width = `${box.width.toFixed(1)}px`
    el.style.height = `${box.height.toFixed(1)}px`
  }

  private dailies(): HorizonDaily[] {
    return (this.data?.horizon.dailies ?? []).map(daily => ({...daily, done: this.dailyDone.get(daily.id) ?? daily.done}))
  }
  private writeHeadline(order: Thing[]) {
    const data = this.data!
    const h1 = this.say.querySelector('h1')!
    const p = this.say.querySelector('p')!
    const horizon = data.horizon
    const lead = order.find(thing => thing.level === 3 && thing.shown) ?? order.find(thing => thing.level >= 1 && thing.shown)
    this.backButton.hidden = this.subject === null
    let html: string
    if (this.subject !== null) {
      const mine = this.source.filter(item => item.group === this.subject)
      html = `${escapeText(this.subject)}. <em>${mine.length} thing${mine.length === 1 ? '' : 's'}${mine[0] === undefined ? '' : ` · next ${escapeText(trimDots(mine[0].short))}, ${escapeText(mine[0].day)}`}</em>`
    } else if (this.farSide) {
      // What leads is the best of his own: one OpenClaw added and he has not approved is never "best now".
      const tasks = data.far?.tasks ?? []
      const best = tasks.find(task => !task.theirs) ?? tasks[0]
      html = best === undefined
        ? 'The far side. <em>Nothing here: every open task has a deadline.</em>'
        : `The far side. <em>${tasks.length} task${tasks.length === 1 ? '' : 's'} with no deadline. Best now: ${escapeText(trimDots(best.short))}.</em>`
    } else if (lead !== undefined) {
      const [ask, why] = lead.form.spec.say
      html = `${escapeText(ask)} <em>${escapeText(why)}</em>`
    } else if (horizon.holds.length > 0) {
      html = `Clear the ground first. <em>${horizon.holds.length} overdue.</em>`
    } else {
      const [quiet, after] = this.options.quiet ?? ['Clear skies.', 'Nothing needs you right now.']
      html = `${escapeText(quiet)} <em>${escapeText(after)}</em>`
    }
    if (h1.dataset['html'] !== html) { h1.innerHTML = html; h1.dataset['html'] = html }
    const dailies = this.dailies()
    const parts = [`${horizon.cleared.length} cleared this week${horizon.letGoThisWeek > 0 ? `, ${horizon.letGoThisWeek} let go` : ''}`]
    if (dailies.length > 0) parts.push(`${dailies.filter(daily => daily.done).length} of ${dailies.length} dailies`)
    // A page with its own line under the headline (EngineOptions.note) says that instead.
    if (this.options.note !== undefined) { p.textContent = this.options.note(); p.dataset['html'] = ''; return }
    if (!this.narrow || dailies.length === 0) { p.textContent = parts.join(' · '); p.dataset['html'] = ''; return }
    // A phone's ground has no room for the week's streak: the dailies open from their count here instead.
    const line = `${escapeText(parts[0]!)} · <button type="button" class="sr-dl" aria-label="Your dailies: ${escapeText(parts[1]!)}">${escapeText(parts[1]!)}</button>`
    if (p.dataset['html'] !== line) { p.innerHTML = line; p.dataset['html'] = line }
  }

  // ---- The flat drawing: sky, rings, sun and dailies, as Dawn's.
  private drawFlat() {
    const {width: W, height: H, horizonY: Y} = this.stage
    // The far side has no dailies on its sun, and its sky is at dusk.
    const dailies = this.farSide ? [] : this.dailies()
    const doneCount = dailies.filter(daily => daily.done).length
    const {kx, ky, ss} = this.last
    const key = [W, H, Y, kx, ky, ss, dailies.length, dailies.map(daily => daily.done ? 1 : 0).join(''), this.farSide, Math.round(this.outerR), this.underK.toFixed(3), this.narrow, this.outerKy.toFixed(3), this.underKy.toFixed(3)].join()
    if (key === this.flatKey) return
    this.flatKey = key
    const X = W / 2
    // What is drawn reaches as far as the camera can go (setView): the sky has no edge to find.
    const left = -1.6 * W, wide = 4.2 * W, top = -1.7 * H, deep = 2.4 * H
    const point = (rx: number, ry: number, degrees: number) => [X + rx * Math.cos(degrees * Math.PI / 180), Y - ry * Math.sin(degrees * Math.PI / 180)] as const
    let s = '<defs>'
      // In the drawing's own units, so the sky keeps its colours over the stage and goes on dark above it, and
      // the ground keeps its band and goes on below.
      + `<linearGradient id="sr-skyfill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${Y}">${SKY.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`
      // Under the horizon the ground keeps its sand for a strip, then goes down into the dark, as the sky does above.
      + `<linearGradient id="sr-gr" gradientUnits="userSpaceOnUse" x1="0" y1="${Y}" x2="0" y2="${Y + 900}"><stop offset="0" stop-color="#d9b48d"/><stop offset=".08" stop-color="#8a6446"/><stop offset=".3" stop-color="#4a3020"/><stop offset=".7" stop-color="#1e140e"/><stop offset="1" stop-color="#0b0806"/></linearGradient>`
      + `<clipPath id="sr-below"><rect x="${left}" y="${Y}" width="${wide}" height="${deep - Y}"/></clipPath>`
      + `<radialGradient id="sr-sun" cx=".5" cy=".5" r=".5">${SUN.map((c, i) => `<stop offset="${[0, 0.55, 0.85, 1][i]}" stop-color="${c}"/>`).join('')}</radialGradient>`
      + '<radialGradient id="sr-haze" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffc26b" stop-opacity=".5"/><stop offset=".5" stop-color="#ffc26b" stop-opacity=".15"/><stop offset="1" stop-color="#ffc26b" stop-opacity="0"/></radialGradient>'
      + '<filter id="sr-dglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter>'
      + '<filter id="sr-bloom" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12"/></filter>'
      + `<linearGradient id="sr-dusk" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${Y}"><stop offset="0" stop-color="rgb(46,24,70)" stop-opacity=".55"/><stop offset=".62" stop-color="rgb(107,42,88)" stop-opacity=".5"/><stop offset=".92" stop-color="rgb(194,79,98)" stop-opacity=".5"/><stop offset="1" stop-color="rgb(242,137,90)" stop-opacity=".45"/></linearGradient>`
      + `<clipPath id="sr-above"><rect x="${left}" y="${top}" width="${wide}" height="${Y - top}"/></clipPath></defs>`
    s += `<rect x="${left}" y="${top}" width="${wide}" height="${Y - top}" fill="url(#sr-skyfill)"/>${starField(left, top, wide, Y * 0.6 - top, 900, Y * 0.6)}`
    if (this.farSide) s += `<rect x="${left}" y="${top}" width="${wide}" height="${Y - top}" fill="url(#sr-dusk)"/>`
    s += '<g clip-path="url(#sr-above)">'
    for (let index = 3; index >= 0; index--) {
      const r = rings[index + 1]!
      s += `<ellipse cx="${X}" cy="${Y}" rx="${(r * kx).toFixed(1)}" ry="${(r * ky).toFixed(1)}" fill="${BANDS[index]}" stroke="rgba(255,255,255,.14)"${index >= 3 ? ' stroke-dasharray="2 6"' : ''}/>`
    }
    // The outer rings: a month, a season, a year, beyond. Fainter the further out.
    if (this.outerR > 0) {
      const outerK = (this.outerR - rings[4] * kx - 40) / (rings[4] - rings[0])
      for (let index = 1; index <= 4; index++) {
        const r = rings[4] * kx + 40 + (rings[index]! - rings[0]) * outerK
        const stroke = `fill="none" stroke="rgba(255,255,255,${(0.26 - index * 0.04).toFixed(2)})" stroke-width="1.6" stroke-dasharray="3 9"`
        // A phone's rings stand taller than they are wide, and the outer ones go round them (solve).
        if (this.narrow) s += `<ellipse cx="${X}" cy="${Y}" rx="${r.toFixed(1)}" ry="${(rings[4] * ky + 40 + (rings[index]! - rings[0]) * this.outerKy).toFixed(1)}" ${stroke}/>`
        else s += `<circle cx="${X}" cy="${Y}" r="${r.toFixed(1)}" ${stroke}/>`
      }
    }
    s += `<ellipse cx="${X}" cy="${Y}" rx="${(rings[2] * kx).toFixed(1)}" ry="${(rings[2] * ky).toFixed(1)}" fill="url(#sr-haze)"/>`
    const count = dailies.length
    if (count > 0) s += `<circle cx="${X}" cy="${Y}" r="${((doneCount === count ? 104 : 72) * ss).toFixed(1)}" fill="#ffc26b" opacity="${(0.12 + 0.5 * doneCount / count).toFixed(2)}" filter="url(#sr-bloom)"/>`
    s += `<circle cx="${X}" cy="${Y}" r="${(rings[0] * ss).toFixed(1)}" fill="url(#sr-sun)"/></g>`
    // The dailies themselves are beads on the sun's rim, drawn with the things a finger presses (renderGround).
    // The beads say which dailies are done, and the headline how many; the sun itself only says when all are.
    const allDone = count > 0 && doneCount === count && ss > 0.8
    s += `<text x="${X}" y="${Y - (allDone ? 29 : 20) * ss}" text-anchor="middle" class="you" font-size="${ss > 0.8 ? 10 : 8}">${this.farSide ? 'TODAY' : escapeText(this.options.sunWord ?? 'YOU')}</text>`
    if (allDone) s += `<text x="${X}" y="${Y - 12 * ss}" text-anchor="middle" class="dcount">ALL DONE</text>`
    // Under the sun: the ground going down, the rings carried on below the horizon, and the sun's glow in it.
    const under = this.underK > 0 ? this.underK : kx
    let below = `<rect x="${left}" y="${Y}" width="${wide}" height="${deep - Y}" fill="url(#sr-gr)"/>`
    if (this.farSide) below += `<rect x="${left}" y="${Y}" width="${wide}" height="${deep - Y}" fill="rgb(60,26,46)" opacity=".5"/>`
    below += `<g clip-path="url(#sr-below)"><circle cx="${X}" cy="${Y}" r="${(rings[1] * under).toFixed(1)}" fill="url(#sr-haze)" opacity=".55"/>`
    for (let index = 1; index <= 4; index++) {
      const stroke = `fill="none" stroke="rgba(255,214,170,${(0.3 - index * 0.045).toFixed(2)})" stroke-width="1.2" stroke-dasharray="2 7"`
      const r = (rings[index]! * under + underPush).toFixed(1)
      if (this.narrow) below += `<ellipse cx="${X}" cy="${Y}" rx="${r}" ry="${(rings[index]! * (this.underKy > 0 ? this.underKy : ky) + underPush).toFixed(1)}" ${stroke}/>`
      else below += `<circle cx="${X}" cy="${Y}" r="${r}" ${stroke}/>`
    }
    below += '</g>'
    s += `${below}<rect x="${left}" y="${Y - 1}" width="${wide}" height="1.5" fill="rgba(255,243,220,.7)"/>`
    this.flat.setAttribute('viewBox', `0 0 ${W} ${H}`)
    this.flat.setAttribute('width', String(W))
    this.flat.setAttribute('height', String(H))
    this.flat.innerHTML = s
  }

  // ---- The workspace: a task opens where its form is, as big as the stage allows.
  private sunCircle(): Box {
    const r = this.last.sunR
    return {left: this.stage.width / 2 - r, top: this.stage.horizonY - r, width: 2 * r, height: 2 * r}
  }
  private placePane(box: Box, risen: boolean) {
    this.setBox(this.pane, box)
    this.pane.classList.toggle('risen', risen)
  }
  private workRect(from: Box | null): Box {
    const {width: W, height: H} = this.stage
    if (this.narrow) return {left: 8, top: 8, width: W - 16, height: H - 16}
    // A task opens to the whole window, less a rim of sky: the work and OpenClaw side by side, and its brief when
    // there is room (TaskPane's paneWidthFor says the same width). A page that asks for a narrower workspace
    // (EngineOptions.paneWidth) gets one, as tall as a task's.
    const rim = 12
    const width = Math.min(this.options.paneWidth ?? Infinity, W - 2 * rim)
    // A task's workspace ends where the window does: under the page's bar the sky can reach below what is in view.
    const seen = Math.max(480, Math.min(H, window.innerHeight - Math.max(0, this.root.getBoundingClientRect().top)))
    const edge = rim
    const height = seen - 2 * edge
    const centre = from ?? this.toScreen(this.sunCircle())
    const left = Math.max(rim, Math.min(W - rim - width, centre.left + centre.width / 2 - width / 2))
    const top = Math.max(edge, Math.min(seen - edge - height, centre.top + centre.height / 2 - height / 2))
    return {left: Math.round(left), top: Math.round(top), width, height}
  }

  // ---- The ground: what is overdue, what has no date, Today. The week's dailies under the sun; arcs and the sun
  // you can press.
  /** A daily's bead: its centre on the stage and how wide it is drawn. */
  private beadAt(index: number, count: number) {
    const {width: W, horizonY: Y} = this.stage
    const angle = beadAngle(index, count, this.narrow) * Math.PI / 180
    const r = beadRing(count, this.last.ss, this.narrow)
    return {x: W / 2 + r * Math.cos(angle), y: Y - r * Math.sin(angle), d: beadSize(count, this.last.ss, this.narrow)}
  }
  /** Where a daily's bead is on the stage, for its workspace to grow out of. Null for anything that is not a daily. */
  private beadBox(taskId: string): Box | null {
    const dailies = this.data?.horizon.dailies ?? []
    const index = dailies.findIndex(daily => daily.id === taskId)
    if (index < 0 || this.farSide) return null
    const at = this.beadAt(index, dailies.length)
    return {left: at.x - at.d / 2, top: at.y - at.d / 2, width: at.d, height: at.d}
  }
  private renderGround(short = this.narrow) {
    const data = this.data!
    const {width: W, horizonY: Y} = this.stage
    const horizon = data.horizon
    const dailies = this.dailies()
    let html = ''
    if (this.farSide) {
      // The far side's ground: the way back, the tasks OpenClaw added that wait for his approval, and OpenClaw's
      // request to repurpose a slice while one is open. Every task is drawn in the sky, so nothing more is counted.
      html += '<button type="button" class="chip more" data-side="today">‹ Today</button>'
      const theirs = this.theirsIds.size
      if (theirs > 0) html += `<button type="button" class="chip theirs" data-tray="theirs" title="Tasks OpenClaw added that you have not approved yet"><b>${theirs}</b> from OpenClaw</button>`
      const request = data.far?.request
      if (request && request.status === 'open') {
        const name = request.name.length > 24 ? `${request.name.slice(0, 23).trimEnd()}…` : request.name
        html += `<button type="button" class="chip ask" data-tray="slice" title="OpenClaw asks to repurpose a slice: ${escapeText(request.name)}"><b>New slice?</b>${short ? '' : ` ${escapeText(name)}`}</button>`
      }
    } else {
      // A phone's chips share one line with the chat button in the corner: they say less. So do a wide screen's
      // when the full words would run past the chat button (below).
      // The chips count every open task of their kind, not only the ones led with.
      const [onlyHold] = horizon.holds
      const overdue = horizon.holds.length + horizon.stale.length
      // With OpenClaw's check waiting on some of them: "21 overdue · 2 checked".
      const checked = this.lateChecked > 0 ? ` <span class="checked">· ${this.lateChecked} checked</span>` : ''
      const checkedTitle = this.lateChecked > 0 ? ` title="OpenClaw checked ${this.lateChecked} of them: its ${this.lateChecked === 1 ? 'proposal waits' : 'proposals wait'} on you"` : ''
      if (overdue === 1 && onlyHold !== undefined && !short) html += `<button type="button" class="chip hold" data-tray="holds"${checkedTitle}><b>${escapeText(trimDots(onlyHold.short))}</b> overdue${checked}</button>`
      else if (overdue > 0) html += `<button type="button" class="chip hold" data-tray="holds"${checkedTitle}><b>${overdue}</b> overdue${checked}</button>`
      // What OpenClaw waits on him for, across tasks; quiet when nothing does but it is still at work.
      if (this.worker !== null) {
        const n = this.worker.count
        html += `<button type="button" class="chip claw${n > 0 ? '' : ' quiet'}" data-tray="openclaw" aria-label="${n > 0 ? `OpenClaw: ${n} ${n === 1 ? 'thing needs' : 'things need'} you` : 'OpenClaw: what it is working on'}">OpenClaw${n > 0 ? ` <b>${n}</b>` : ''}</button>`
      }
      if (data.today.length > 0) html += `<button type="button" class="chip today" data-tray="today">Today <b>${data.today.filter(row => row.completed).length} of ${data.today.length}</b></button>`
      // What today's rings have no room for is counted, never dropped: it is further out, and the camera goes there.
      const beyond = horizon.further.length + ringOverflow(horizon.items).length
      if (beyond > 0) html += `<button type="button" class="chip more" data-far="1" title="Later tasks sit on the rings further out. Pinch out, or press this, to see them."><b>+${beyond}</b> further ›</button>`
    }
    const tight = `${W}|${html}`
    if (!short && this.groundTight === tight) { this.renderGround(true); return }
    if (this.groundEl.dataset['html'] !== html) { this.groundEl.innerHTML = html; this.groundEl.dataset['html'] = html }
    this.groundEl.style.left = this.narrow ? '12px' : `${Math.round(W / 2 + this.last.sunR + 30)}px`
    this.groundEl.style.top = `${Y + (this.narrow ? 10 : 12)}px`
    // The page's chat button holds the bottom right corner (about 180px of it).
    if (!short && this.groundEl.offsetLeft + this.groundEl.offsetWidth > W - 180) { this.groundTight = tight; this.renderGround(true); return }
    // Still too long in few words: the chips start nearer the sun, as far as the week's streak under it.
    if (!this.narrow && !this.farSide && this.groundEl.offsetLeft + this.groundEl.offsetWidth > W - 180) {
      this.groundEl.style.left = `${Math.round(Math.max(W / 2 + 50, W - 180 - this.groundEl.offsetWidth))}px`
    }
    this.groundEdges()
    // The streak: dailies checked off on each of the last seven days, today last.
    this.streakEl.hidden = dailies.length === 0 || this.farSide
    if (dailies.length > 0) {
      const week = [...horizon.dailyWeek]
      if (week.length > 0) week[week.length - 1] = dailies.filter(daily => daily.done).length
      this.streakEl.innerHTML = `<span>${week.map((count, index) => `<i class="${index === week.length - 1 ? 'now' : ''}" style="height:${3 + Math.min(count, 6) * 4}px"></i>`).join('')}</span><small>dailies, 7 days</small>`
      this.streakEl.style.left = this.narrow ? `${W - 62}px` : `${Math.round(W / 2 - 40)}px`
      this.streakEl.style.top = `${Y + (this.narrow ? 12 : 30)}px`
    }
    const r = this.last.sunR
    this.sunButton.hidden = this.open !== null || this.options.single === true
    const farCount = data.far?.tasks.length ?? 0
    const sunLabel = this.farSide ? 'Today' : `Far side · ${farCount}`
    this.sunButton.setAttribute('aria-label', this.farSide ? 'Turn back to today' : `Turn to the far side: ${farCount} task${farCount === 1 ? '' : 's'} with no deadline`)
    if (this.sunButton.dataset['label'] !== sunLabel) { this.sunButton.dataset['label'] = sunLabel; this.sunButton.innerHTML = `<span class="l">${sunLabel}</span>` }
    this.sunButton.style.transform = `translate(${(W / 2 - r).toFixed(1)}px,${(Y - r).toFixed(1)}px)`
    this.sunButton.style.width = this.sunButton.style.height = `${(2 * r).toFixed(0)}px`
    // A phone's beads fan out over the sun, where its name would be: the name rises over them (sunrise-css .l),
    // into the box roomToGrow keeps for it just above clearR, and never lower than the top bead.
    let lift = 0
    if (this.narrow && !this.farSide && dailies.length > 0) {
      lift = this.last.clearR - r
      dailies.forEach((_, index) => { const at = this.beadAt(index, dailies.length); lift = Math.max(lift, (Y - r) - (at.y - at.d / 2) + 1) })
    }
    this.sunButton.style.setProperty('--lift', `${Math.max(0, lift).toFixed(1)}px`)
    this.arcsEl.hidden = dailies.length === 0 || this.open !== null || this.farSide
    // One bead per daily: press it for its workspace, press the check on it to check it off for today.
    const arcsKey = dailies.map(daily => daily.id).join()
    if (this.arcsEl.dataset['key'] !== arcsKey) {
      this.arcsEl.dataset['key'] = arcsKey
      this.arcsEl.innerHTML = dailies.map((daily, index) => {
        const name = escapeText(trimDots(daily.short)), length = daily.minutes === null ? '' : ` · ${fmtMinutes(daily.minutes)}`
        return `<span class="bead"><button type="button" class="bead-open" data-daily="${index}" aria-label="Open ${name}">${escapeText(dailyMark(daily.title))}</button>`
          + `<button type="button" class="bead-tick" data-daily="${index}"></button><span class="bead-tip" aria-hidden="true">${name}${length}</span></span>`
      }).join('')
    }
    dailies.forEach((daily, index) => {
      const at = this.beadAt(index, dailies.length)
      const el = this.arcsEl.children[index] as HTMLElement
      el.style.transform = `translate(${(at.x - at.d / 2).toFixed(1)}px,${(at.y - at.d / 2).toFixed(1)}px)`
      el.style.setProperty('--d', `${at.d.toFixed(1)}px`)
      el.classList.toggle('did', daily.done)
      // The name goes on the side of the sun the bead is on, so it never lies over the sun's own words.
      el.classList.toggle('left', at.x < W / 2 - 1)
      el.classList.toggle('mid', Math.abs(at.x - W / 2) <= 1)
      const tick = el.children[1] as HTMLElement
      const name = trimDots(daily.short)
      tick.setAttribute('aria-label', daily.done ? `${name}: done today. Take the check back off` : `Check off ${name} for today`)
      tick.setAttribute('aria-pressed', String(daily.done))
      tick.title = daily.done ? 'Done today: press to undo' : 'Check off for today'
    })
  }
  /** A phone's chips slide sideways on one line (sunrise-css): the edge with more beyond it fades. */
  private groundEdges() {
    const el = this.groundEl
    const more = this.narrow && el.scrollWidth > el.clientWidth + 1
    el.classList.toggle('more-left', more && el.scrollLeft > 1)
    el.classList.toggle('more-right', more && el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
  }
  private toggleDaily(daily: HorizonDaily) {
    const done = !(this.dailyDone.get(daily.id) ?? daily.done)
    this.dailyDone.set(daily.id, done)
    if (done) this.toast(`${trimDots(daily.short)}: checked off`)
    this.flatKey = ''
    this.solve()
    this.host.onToggleDaily({...daily, done: !done})
  }
  /** The journal refused the toggle: show what it holds again, not what was pressed. */
  dailyFailed(id: string) {
    if (!this.dailyDone.delete(id) || this.destroyed) return
    this.flatKey = ''
    this.solve()
  }
  private openTray(kind: TrayKind, from: HTMLElement, track?: string) {
    this.trayKind = kind
    this.trayTrack = track ?? null
    this.tray.hidden = false
    this.tray.dataset['kind'] = kind
    this.tray.scrollTop = 0   // a long list starts at its top, not where the last tray was left
    this.trayWidth = this.stage.width
    this.host.onTray(kind, track)
    // A phone's tray is a sheet at the foot of the window (sunrise-css): it is not placed by what opened it.
    if (this.narrow) return
    const rect = this.rectIn(from)
    const width = this.tray.offsetWidth
    this.tray.style.left = `${Math.round(Math.max(10, Math.min(this.stage.width - width - 10, rect.left + rect.width / 2 - width / 2)))}px`
    this.tray.style.bottom = `${Math.round(this.stage.height - rect.top + 10)}px`
    // The room above what opened it, so a long list scrolls inside the tray instead of leaving the sky.
    this.tray.style.setProperty('--room', `${Math.round(Math.max(160, rect.top - 20))}px`)
  }

  // ---- Subjects at the rim: press one to go into it.
  private subjectLabelAt(group: string, mid: number, kx: number, ky: number, width: number) {
    const {width: W, horizonY: Y} = this.stage
    const angle = (this.subject === group ? 90 : mid) * Math.PI / 180
    const r = rings[4] + 22
    const lean = Math.max(-1, Math.min(1, Math.cos(angle) * 2.5))
    const x = Math.min(W - 8 - width, Math.max(8, W / 2 + r * kx * Math.cos(angle) + (-50 + 50 * lean) / 100 * width))
    return {x, y: Y - r * ky * Math.sin(angle) - 10}
  }
  private renderSubjects(sectors: {shown: boolean, mid: number}[], kx: number, ky: number) {
    const items = this.source
    const groups = this.groupsNow()
    // Labels are kept per side: a far-side slice and a subject of today's never share one.
    const keyOf = (group: string) => `${this.farSide ? 'far' : 'near'}:${group}`
    const live = new Set(groups.map(keyOf))
    for (const [key, el] of this.subjectEls) if (!live.has(key)) el.classList.add('off')
    groups.forEach((group, index) => {
      let el = this.subjectEls.get(keyOf(group))
      if (el === undefined) {
        el = document.createElement('button')
        el.type = 'button'
        el.className = 'sl-subject off'
        // Today a subject's name takes you into it. A far-side slice's name glides to its lights instead: going into
        // it would hide all but the one or two of its tasks that hold a seat.
        const far = this.farSide
        el.addEventListener('click', event => {
          event.stopPropagation()
          if (far) this.glideToSlice(group)
          else if (this.subject === group) this.leaveSubject()
          else this.enterSubject(group)
        }, {signal: this.abort.signal})
        this.labels.append(el)
        this.subjectEls.set(keyOf(group), el)
      }
      const sector = sectors[index]
      if (sector === undefined || !sector.shown) { el.classList.add('off'); return }
      // A far-side slice is named with how many tasks it holds in all; a fluid one is OpenClaw's to name, and says so.
      const slice = this.farSide ? this.sliceInfo.get(group) : undefined
      const count = this.farSide ? this.sliceTotals.get(group) ?? 0 : items.filter(item => item.group === group).length
      const label = slice === undefined ? group : `${slice.fluid ? '✦ ' : ''}${slice.name}`
      const html = `${escapeText(label.toUpperCase())}<small>${count}</small>`
      if (el.dataset['html'] !== html) { el.innerHTML = html; el.dataset['html'] = html }
      if (slice !== undefined) el.title = `${slice.about}${slice.fluid ? ' OpenClaw names this slice.' : ''} Press to go to its tasks.`.trim()
      el.classList.toggle('fluid', slice?.fluid === true)
      el.classList.remove('off')
      el.classList.toggle('here', this.subject === group)
      const width = el.offsetWidth || Math.ceil(label.length * 7.6 + String(count).length * 7 + 24)
      const at = this.subjectLabelAt(group, sector.mid, kx, ky, width)
      // A name at the rim that would lie over the headline's words (the corner the rings keep clear of) steps to the
      // right of them, or under them when there is no room there: the line under a long headline is never covered.
      const words = this.narrow ? undefined : this.restCorners?.topLeft
      if (words !== undefined && at.x < words.width && at.y < words.height && at.y + 20 > 0) {
        if (words.width + width <= this.stage.width - 8) at.x = words.width
        else at.y = words.height
      }
      el.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)${this.narrow ? ' scale(min(var(--lk,1),var(--k,1)))' : ''}`
      this.nameBoxes.set(el, {left: at.x, top: at.y, width, height: el.offsetHeight || 19})
      // A form that had to cover it wins: the label steps aside.
      const covered = this.things.some(thing => {
        const box = thing.rest
        return box !== null && at.x < box.left + box.width && at.x + width > box.left && at.y < box.top + box.height && at.y + 20 > box.top
      })
      if (covered && this.farSide) {
        // A far-side slice may have no form of its own, so its name is all that says it is there: it steps to the
        // side of the form over it (the lead lifted into the sky, usually) instead of going.
        const over = this.things.map(thing => thing.rest).find(box => box !== null && at.x < box.left + box.width && at.x + width > box.left && at.y < box.top + box.height && at.y + 20 > box.top)
        if (over !== undefined && over !== null) {
          const x = over.left - width - 14 >= 8 ? over.left - width - 14 : over.left + over.width + 14
          el.style.transform = `translate(${x.toFixed(1)}px,${at.y.toFixed(1)}px)${this.narrow ? ' scale(min(var(--lk,1),var(--k,1)))' : ''}`
          this.nameBoxes.set(el, {left: x, top: at.y, width, height: el.offsetHeight || 19})
        }
        return
      }
      el.classList.toggle('off', covered)
    })
  }
  // ---- Slices under the sun (the far side's lower half): each is named at the head of its slice, below the
  // horizon, with how many tasks it holds. Press a name and the camera goes to its lights.
  private renderTracks() {
    const {width: W, horizonY: Y} = this.stage
    const tracks = this.trackSectors.flatMap(sector => {
      const slice = this.sliceInfo.get(sector.name)
      return slice === undefined ? [] : [{name: sector.name, label: slice.name, open: this.sliceTotals.get(sector.name) ?? 0, about: slice.about}]
    })
    const live = new Set(this.trackSectors.map(sector => sector.name))
    for (const [name, el] of this.trackEls) if (!live.has(name)) el.classList.add('off')
    const under = this.things.flatMap(thing => thing.under && thing.rest !== null ? [thing.rest] : [])
    this.trackBoxes = []
    for (const sector of this.trackSectors) {
      const track = tracks.find(candidate => candidate.name === sector.name)
      if (track === undefined) continue
      let el = this.trackEls.get(sector.name)
      if (el === undefined) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'sl-track off'
        const name = sector.name
        button.addEventListener('click', event => {
          event.stopPropagation()
          this.glideToSlice(name)
        }, {signal: this.abort.signal})
        el = button
        this.labels.append(el)
        this.trackEls.set(sector.name, el)
      }
      const html = `${escapeText(track.label.toUpperCase())}<small>${track.open}</small>`
      if (el.dataset['html'] !== html) { el.innerHTML = html; el.dataset['html'] = html }
      el.title = `${track.about} Press to go to its tasks.`.trim()
      el.classList.remove('off')
      el.classList.toggle('empty', track.open === 0)
      const width = el.offsetWidth || Math.ceil(track.label.length * 7.6 + 60)
      // Named at the head of its slice, between the sun and its first task, so the names are the first thing
      // seen on the way down. A name leans away from the middle, as the classes' names do at the rim.
      const angle = sector.mid * Math.PI / 180
      const r = (rings[0] + rings[1]) / 2 * this.underK + underPush
      // On a phone the rings under the sun are taller than they are wide.
      const down = this.narrow ? (rings[0] + rings[1]) / 2 * this.underKy + underPush : r
      const lean = Math.max(-1, Math.min(1, Math.cos(angle) * 2.5))
      const x = Math.min(W - 8 - width, Math.max(8, W / 2 + r * Math.cos(angle) + (-50 + 50 * lean) / 100 * width))
      let y = Y + Math.max(underPush + 26, down * Math.sin(angle)) - 9
      if (this.narrow) {
        // A phone's tasks crowd the head of their slice: a name a task would cover steps up or down to the nearest
        // clear line (never onto the ground's strip), so no name is ever under a task.
        const height = el.offsetHeight || 19
        const clear = (top: number) => ![...under, ...this.trackBoxes].some(box => x < box.left + box.width + 4 && x + width + 4 > box.left && top < box.top + box.height + 3 && top + height + 3 > box.top)
        const steps = [0, ...Array.from({length: 24}, (_, index) => (index >> 1) * 6 + 6).map((step, index) => index % 2 === 0 ? -step : step)]
        y += steps.find(step => y + step >= Y + underPush + 4 && clear(y + step)) ?? 0
        this.trackBoxes.push({left: x, top: y, width, height})
        this.nameBoxes.set(el, {left: x, top: y, width, height})
      }
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)${this.narrow ? ' scale(min(var(--lk,1),var(--k,1)))' : ''}`
    }
  }
  /**
   * On a phone, pulled back: how far each bubble, name and the ground's chips may grow back toward their own size
   * (--lk, setView) before it would touch another, or the lead, the sun or its name, which do not grow. It is
   * written as --k on each, and sunrise-css scales each by the less of the two, so the camera pulling out never
   * crowds anything more than it is at home.
   */
  private roomToGrow() {
    const {width: W, horizonY: Y} = this.stage
    const r = this.last.clearR
    const items: {el: HTMLElement | null, box: Box}[] = [
      {el: null, box: {left: W / 2 - r, top: Y - r, width: 2 * r, height: r}},
      {el: null, box: {left: W / 2 - 50, top: Y - r - 16, width: 100, height: 14}},
    ]
    for (const thing of this.things) {
      thing.el.style.setProperty('--k', '1')
      if (thing.rest === null) continue
      // A bubble with the day that hangs under it; the lead does not grow.
      const day = (thing.item.day === '' || thing.under ? 0 : 16) + (thing.el.dataset['talks'] === '1' ? 28 : 0)
      items.push({el: thing.hook === null ? thing.el : null, box: {...thing.rest, height: thing.rest.height + day}})
    }
    for (const [el, box] of this.nameBoxes) if (!el.classList.contains('off')) items.push({el, box})
    if (this.groundEl.offsetWidth > 0) items.push({el: this.groundEl, box: this.rectIn(this.groundEl)})
    const gap = 4
    for (const a of items) {
      if (a.el === null) continue
      const ax = a.box.left + a.box.width / 2, ay = a.box.top + a.box.height / 2, aw = (a.box.width + gap) / 2, ah = (a.box.height + gap) / 2
      let k = 3
      for (const b of items) {
        if (b === a) continue
        const dx = Math.abs(b.box.left + b.box.width / 2 - ax), dy = Math.abs(b.box.top + b.box.height / 2 - ay)
        const bw = (b.box.width + gap) / 2, bh = (b.box.height + gap) / 2
        // Two that grow share the gap between them; one that does not keeps its own size.
        k = Math.min(k, b.el === null ? Math.max((dx - bw) / aw, (dy - bh) / ah) : Math.max(dx / (aw + bw), dy / (ah + bh)))
      }
      a.el.style.setProperty('--k', Math.max(1, k).toFixed(3))
    }
  }
  private enterSubject(group: string) { this.subject = group; this.closeTray(); this.solve() }
  /** On the far side: the camera glides to a slice's lights, the nearest of them first, readable. */
  private glideToSlice(group: string) {
    const lights = [...this.motes.values()].filter(mote => mote.group === group && mote.at !== null && !mote.el.hidden)
      .map(mote => ({at: mote.at!, wide: mote.el.classList.contains('bundle')}))
    if (lights.length === 0) { this.toast(`Every task in ${this.sliceInfo.get(group)?.name ?? 'this slice'} is on the rings`); return }
    const {width: W, height: H, horizonY: Y} = this.stage
    const sun = {x: W / 2, y: Y}
    lights.sort((a, b) => Math.hypot(a.at.left - sun.x, a.at.top - sun.y) - Math.hypot(b.at.left - sun.x, b.at.top - sun.y))
    const box = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity}
    for (const {at, wide} of lights.slice(0, 36)) {
      box.left = Math.min(box.left, at.left)
      box.top = Math.min(box.top, at.top - 6)
      box.right = Math.max(box.right, at.left + (wide ? 300 : 150))
      box.bottom = Math.max(box.bottom, at.top + at.height + 6)
    }
    // As near as shows them, never so far that a name cannot be read.
    const z = this.zoomLimit(Math.max(0.6, Math.min(1, (W - 80) / (box.right - box.left), (H - 140) / (box.bottom - box.top))))
    const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2
    this.setView(z, W / 2 - cx * z, H / 2 - cy * z, true)
  }
  private leaveSubject() { this.subject = null; this.solve() }

  private resized() {
    if (this.destroyed) return
    this.root.classList.add('resizing')
    this.fullHeights.clear()
    // Where a folded task last stood was measured on the old stage.
    for (const thing of this.things) thing.lastBox = null
    this.solve()
    if (this.open !== null) {
      const opened = this.things.find(thing => thing.id === this.open)
      this.workBox = this.workRect(opened?.at === null || opened?.at === undefined ? null : this.toScreen(opened.at))
      this.pane.classList.toggle('full', this.narrow)
      this.placePane(this.workBox, true)
    }
    // setView closes an open tray. A phone's tray is a sheet at the foot of the window, which the on-screen keyboard
    // resizes around without moving it: there only a new width closes it.
    const keep = this.narrow && this.trayWidth === this.stage.width
    this.setView(this.view.z, this.view.x, this.view.y, false, keep)
    if (!keep && this.trayKind !== null) this.closeTray()
    this.later(() => this.root.classList.remove('resizing'), 50)
  }
  private start() {
    if (this.destroyed) return
    this.ready = true
    // The sky stays locked in, or full page, if that is how it was left.
    try {
      const held = localStorage.getItem('sunrise-hold')
      if (held === 'full') this.setFull(true)
      else if (held === 'locked') { this.locked = true; document.documentElement.classList.add('sr-held'); this.paintControls() }
    } catch { /* no storage here */ }
    // Sizes measured before the fonts were in are not kept.
    this.formSizes.clear()
    this.fullHeights.clear()
    this.root.classList.add('resizing')
    this.solve()
    this.root.classList.add('ready')
    this.later(() => this.root.classList.remove('resizing'), 50)
    this.openWaiting()
  }
}
