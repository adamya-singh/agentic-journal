// What GET /api/tasks/sunrise returns, shared by the route and the page.
import type {HorizonData} from '@/lib/horizon'
import type {FarSideView, FarSliceRequest} from '@/lib/far-side/types'
import type {FormMoved, FormSpec} from './form-spec'

export interface SunriseData {
  horizon: HorizonData
  forms: Record<string, FormSpec> // by task id: every task on the rings, the ground and further out
  today: {id: string, short: string, completed: boolean}[] // Today's list, both lists, without the dailies
  current: Record<string, number> // rank in the Current queues, 0 first
  started: Record<string, string> // tasks he has opened in Sunrise, and when
  // The far side (press the sun): every open task with no deadline, best payoff first, and the slices it is cut
  // into, with OpenClaw's open request to repurpose a slice, if any. A page with one side only has none.
  far?: FarSideView & {request?: FarSliceRequest | null}
  // The steps of the jobs whose threads are adopted (lib/interviews/thread.ts), finished ones too, by step task id:
  // the job's workspace id ("job-<listingId>"). A step opens as its job's workspace. Only the home page has these.
  threads?: Record<string, string>
  // What OpenClaw finished or set waiting in the last week with no next step on the sky to carry the line and its
  // Undo, newest first: it is said in OpenClaw's tray.
  moves?: FormMoved[]
  // Adopted job threads with a chat waiting on him and no open step on the sky to carry its bubble.
  threadChats?: {id: string, title: string, waiting: boolean, unread: number}[]
}
