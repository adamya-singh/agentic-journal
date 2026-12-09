import {
  createMastraToolForFrontendTool,
  createMastraToolForStateSetter,
  createRequestAdditionalContextTool,
} from '@cedar-os/backend';
import { createTool } from '@mastra/core/tools';
import { streamJSONEvent } from '../../utils/streamUtils';
import { z } from 'zod';

// Valid hours of the day (7am to 6am) - matches frontend
const VALID_HOURS = [
  '7am',
  '8am',
  '9am',
  '10am',
  '11am',
  '12pm',
  '1pm',
  '2pm',
  '3pm',
  '4pm',
  '5pm',
  '6pm',
  '7pm',
  '8pm',
  '9pm',
  '10pm',
  '11pm',
  '12am',
  '1am',
  '2am',
  '3am',
  '4am',
  '5am',
  '6am',
] as const;

// Define the schemas for our tools based on what we registered in page.tsx

// Schema for the addNewTextLine frontend tool
export const AddNewTextLineSchema = z.object({
  text: z.string().min(1, 'Text cannot be empty').describe('The text to add to the screen'),
  style: z
    .enum(['normal', 'bold', 'italic', 'highlight'])
    .optional()
    .describe('Text style to apply'),
});

// Schema for the changeText state setter
export const ChangeTextSchema = z.object({
  newText: z.string().min(1, 'Text cannot be empty').describe('The new text to display'),
});

// Error response schema
export const ErrorResponseSchema = z.object({
  error: z.string(),
  details: z.string().optional(),
});

// ==================== TASK STATE SETTER SCHEMAS ====================

// Schema for addTask state setter
export const AddTaskSchema = z.object({
  text: z.string().min(1).describe('The task text/description'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list to add to'),
  parentTaskId: z
    .string()
    .optional()
    .describe('Optional parent task ID to create this task as a subtask in the same list'),
  dueDate: z.string().optional().describe('Optional due date in ISO format (YYYY-MM-DD)'),
  dueTimeStart: z
    .string()
    .optional()
    .describe('Optional due time start in HH:mm format (requires dueDate)'),
  dueTimeEnd: z
    .string()
    .optional()
    .describe('Optional due time end in HH:mm format for a range (requires dueTimeStart)'),
  isDaily: z
    .boolean()
    .optional()
    .describe('If true, task recurs daily and persists after completion'),
  projects: z
    .array(z.string())
    .optional()
    .describe('Optional list of projects to tag the task with'),
});

// Schema for removeTask state setter
export const RemoveTaskSchema = z.object({
  taskId: z.string().min(1).describe('The ID of the task to remove'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list to remove from'),
});

// Schema for updateTask state setter
export const UpdateTaskSchema = z.object({
  taskId: z.string().optional().describe('The ID of the task to update (preferred when available)'),
  oldText: z.string().min(1).describe('The current text of the task to update'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task is in'),
  newText: z.string().optional().describe('The new text for the task'),
  dueDate: z
    .string()
    .optional()
    .describe('The new due date (ISO format), or empty string to remove'),
  dueTimeStart: z
    .string()
    .optional()
    .describe('Optional due time start (HH:mm), or empty string to remove due time'),
  dueTimeEnd: z
    .string()
    .optional()
    .describe('Optional due time end (HH:mm), or empty string for single-time'),
  projects: z
    .array(z.string())
    .optional()
    .describe('Optional replacement list of projects for the task'),
  parentTaskId: z
    .string()
    .optional()
    .describe('Optional parent task ID, or empty string to remove the parent relationship'),
});

// Schema for Current queue ordering.
export const ReorderCurrentTaskSchema = z.object({
  taskId: z.string().min(1).describe('The ID of the ranked Current task to move'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task is in'),
  newPosition: z.number().int().min(0).describe('The new position index (0 = highest priority)'),
});

export const AddTaskToCurrentSchema = z.object({
  taskId: z.string().min(1).describe('The ID of an existing task from General to admit to Current'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task belongs to'),
  position: z.number().int().min(0).optional().describe('Optional Current priority position'),
});

export const RemoveTaskFromCurrentSchema = z.object({
  taskId: z.string().min(1).describe('The ID of the ranked task to remove from Current'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list to remove from'),
});

export const AddCurrentTaskToTodaySchema = z.object({
  taskId: z.string().min(1).describe('The ID of an existing Current task to select for Today'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task belongs to'),
});

export const RemoveTaskFromTodaySchema = z.object({
  taskId: z.string().min(1).describe('The ID of the selected Today task to remove from Today'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task belongs to'),
});

// Schema for completeTask state setter
export const CompleteTaskSchema = z.object({
  taskId: z.string().min(1).describe('The ID of the task to mark as completed'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task belongs to'),
});

// ==================== PROJECT ROADMAP TOOL SCHEMAS ====================

const RoadmapCheckpointStatusSchema = z.enum(['not-started', 'in-progress', 'completed']);

export const SetProjectGoalSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  goal: z.string().describe('The project goal. Use an empty string to clear it.'),
});

export const AddRoadmapCheckpointSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  title: z.string().min(1).describe('Checkpoint title'),
  description: z.string().optional().describe('Optional checkpoint description'),
  status: RoadmapCheckpointStatusSchema.optional().describe(
    'Manual checkpoint status. Defaults to not-started.',
  ),
});

export const UpdateRoadmapCheckpointSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  checkpointId: z.string().min(1).describe('The checkpoint ID to update'),
  title: z.string().min(1).optional().describe('Updated checkpoint title'),
  description: z
    .string()
    .optional()
    .describe('Updated checkpoint description. Use empty string to clear.'),
  status: RoadmapCheckpointStatusSchema.optional().describe('Manual checkpoint status'),
});

export const ReorderRoadmapCheckpointSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  checkpointId: z.string().min(1).describe('The checkpoint ID to move'),
  newIndex: z.number().int().min(0).describe('New zero-based checkpoint position'),
});

export const RemoveRoadmapCheckpointSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  checkpointId: z.string().min(1).describe('The checkpoint ID to remove'),
});

export const LinkRoadmapTaskSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  checkpointId: z.string().min(1).describe('The checkpoint ID to link the task into'),
  taskId: z.string().min(1).describe('The existing task ID'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task belongs to'),
});

export const UnlinkRoadmapTaskSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  checkpointId: z.string().min(1).describe('The checkpoint ID to unlink the task from'),
  taskId: z.string().min(1).describe('The task ID'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which list the task belongs to'),
});

export const CreateRoadmapTaskSchema = z.object({
  project: z.string().min(1).describe('The normalized project slug or project label'),
  checkpointId: z.string().min(1).describe('The checkpoint ID to create the task under'),
  text: z.string().min(1).describe('The task text/description'),
  listType: z.enum(['have-to-do', 'want-to-do']).describe('Which task list to add to'),
  dueDate: z.string().optional().describe('Optional due date in ISO format (YYYY-MM-DD)'),
  dueTimeStart: z
    .string()
    .optional()
    .describe('Optional due time start in HH:mm format (requires dueDate)'),
  dueTimeEnd: z.string().optional().describe('Optional due time end in HH:mm format for a range'),
  isDaily: z.boolean().optional().describe('If true, task recurs daily'),
  notesMarkdown: z.string().optional().describe('Optional markdown task notes'),
});

// ==================== JOURNAL STATE SETTER SCHEMAS ====================

// Schema for createDayJournal state setter
export const CreateDayJournalSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe('The date in ISO format (YYYY-MM-DD, e.g., 2025-11-25)'),
});

// Schema for appendToJournal state setter
// Supports either text-based entries OR task-referenced entries (taskId + listType)
export const AppendToJournalSchema = z
  .object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .describe('The date in ISO format (YYYY-MM-DD)'),
    hour: z.enum(VALID_HOURS).describe('The hour to append to (e.g., "8am", "12pm", "5pm")'),
    text: z
      .string()
      .optional()
      .describe(
        'The text to append (use this for free-form entries, OR use taskId+listType for task references)',
      ),
    taskId: z
      .string()
      .optional()
      .describe(
        'The ID of an existing task to reference (use with listType instead of text for task planning)',
      ),
    listType: z
      .enum(['have-to-do', 'want-to-do'])
      .optional()
      .describe('Which list the task belongs to (required when using taskId)'),
    entryMode: z
      .enum(['planned', 'logged'])
      .describe('Entry mode: "planned" for intentions/schedule, "logged" for actual events'),
  })
  .refine(
    (data) => {
      const hasText = data.text !== undefined && data.text.length > 0;
      const hasTaskRef = data.taskId !== undefined && data.listType !== undefined;
      return hasText !== hasTaskRef; // XOR: exactly one must be true
    },
    { message: 'Provide either text OR (taskId + listType), not both or neither' },
  );

// Schema for deleteJournalEntry state setter
export const DeleteJournalEntrySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe('The date in ISO format (YYYY-MM-DD)'),
  hour: z.enum(VALID_HOURS).describe('The hour to clear'),
});

// Schema for addJournalRange state setter
// Supports either text-based entries OR task-referenced entries (taskId + listType)
export const AddJournalRangeSchema = z
  .object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .describe('The date in ISO format (YYYY-MM-DD)'),
    start: z.enum(VALID_HOURS).describe('The start hour of the range (e.g., "12pm")'),
    end: z
      .enum(VALID_HOURS)
      .describe('The end hour of the range (e.g., "2pm"). Must be after start.'),
    text: z
      .string()
      .optional()
      .describe(
        'The text describing the activity (use this for free-form entries, OR use taskId+listType for task references)',
      ),
    taskId: z
      .string()
      .optional()
      .describe(
        'The ID of an existing task to reference (use with listType instead of text for task planning)',
      ),
    listType: z
      .enum(['have-to-do', 'want-to-do'])
      .optional()
      .describe('Which list the task belongs to (required when using taskId)'),
    entryMode: z
      .enum(['planned', 'logged'])
      .describe('Entry mode: "planned" for intentions/schedule, "logged" for actual events'),
  })
  .refine(
    (data) => {
      const hasText = data.text !== undefined && data.text.length > 0;
      const hasTaskRef = data.taskId !== undefined && data.listType !== undefined;
      return hasText !== hasTaskRef; // XOR: exactly one must be true
    },
    { message: 'Provide either text OR (taskId + listType), not both or neither' },
  );

// Schema for removeJournalRange state setter
export const RemoveJournalRangeSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe('The date in ISO format (YYYY-MM-DD)'),
  start: z.enum(VALID_HOURS).describe('The start hour of the range to remove'),
  end: z.enum(VALID_HOURS).describe('The end hour of the range to remove'),
});

// ==================== JOB LISTING STATE SETTER SCHEMAS ====================

const JobListingSourceSchema = z.object({
  name: z
    .string()
    .min(1)
    .describe(
      'The source where this job was discovered, such as Jobright, SpeedyApply, or a GitHub list name',
    ),
  link: z
    .string()
    .url()
    .describe('A link to the source posting or source page where the listing was found'),
});

export const AddJobListingSchema = z.object({
  company: z.string().min(1).describe('The company name'),
  companySummary: z
    .string()
    .min(1)
    .describe('A simple-English 1-2 sentence description of what the company does at a high level'),
  positionTitle: z.string().min(1).describe('The job title or role name'),
  location: z.string().min(1).describe('The job location or remote/hybrid location text'),
  applicationCategories: z
    .array(z.enum(['fall-internship', 'spring-internship', 'summer-internship', 'new-grad']))
    .min(1)
    .describe('Every application category explicitly supported by the listing'),
  status: z
    .enum(['saved', 'starred', 'applied', 'archived'])
    .optional()
    .describe(
      'The listing status. Defaults to saved. Use archived to hide without losing dedupe memory.',
    ),
  salary: z.string().min(1).describe('Salary or pay range text. Use "not listed" if unavailable.'),
  link: z.string().url().describe('The application or job posting URL'),
  source: JobListingSourceSchema.describe(
    'Where this listing was discovered and the page URL for that source',
  ),
  postedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe(
      'The exact date the job was posted in YYYY-MM-DD format, if visible or confidently derivable from the posting',
    ),
  postedDateText: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The raw posted-date wording shown on the job posting, such as "posted today", "posted 30+ days ago", or "posted Apr 12"',
    ),
  notes: z
    .string()
    .min(1)
    .refine((value) => /pros:/i.test(value) && /cons:/i.test(value), {
      message:
        'Notes must include brief Pros: and Cons: sections from the perspective of life goals',
    })
    .describe(
      'Free-form notes with fit rationale and brief Pros: and Cons: sections from the perspective of life goals. Do not include source metadata here.',
    ),
});

export const UpdateJobListingSchema = z.object({
  id: z.string().min(1).describe('The job listing ID'),
  company: z.string().min(1).optional().describe('Updated company name'),
  companySummary: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Updated simple-English 1-2 sentence description of what the company does at a high level',
    ),
  positionTitle: z.string().min(1).optional().describe('Updated job title or role name'),
  location: z.string().min(1).optional().describe('Updated job location'),
  applicationCategories: z
    .array(z.enum(['fall-internship', 'spring-internship', 'summer-internship', 'new-grad']))
    .min(1)
    .optional()
    .describe('Updated application categories'),
  status: z
    .enum(['saved', 'starred', 'applied', 'archived'])
    .optional()
    .describe('Updated listing status'),
  salary: z.string().min(1).optional().describe('Updated salary or pay range text'),
  link: z.string().url().optional().describe('Updated application or job posting URL'),
  source: JobListingSourceSchema.optional().describe('Updated source name and source page URL'),
  postedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe(
      'Updated exact date the job was posted in YYYY-MM-DD format, if visible or confidently derivable from the posting',
    ),
  postedDateText: z
    .string()
    .min(1)
    .optional()
    .describe('Updated raw posted-date wording shown on the job posting'),
  notes: z
    .string()
    .refine((value) => /pros:/i.test(value) && /cons:/i.test(value), {
      message:
        'Notes must include brief Pros: and Cons: sections from the perspective of life goals',
    })
    .optional()
    .describe(
      'Updated notes with brief Pros: and Cons: sections from the perspective of life goals. Do not include source metadata here.',
    ),
});

export const RemoveJobListingSchema = z.object({
  id: z.string().min(1).describe('The job listing ID to archive'),
});

export const RefreshJobListingsSchema = z.object({});

// ==================== TOOL CREATION ====================

// Create backend tools for the frontend tool
export const addNewTextLineTool = createMastraToolForFrontendTool(
  'addNewTextLine',
  AddNewTextLineSchema,
  {
    description:
      'Add a new line of text to the screen with optional styling. This tool allows the agent to dynamically add text content that will be displayed on the user interface with different visual styles.',
    toolId: 'addNewTextLine',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

// Create backend tools for the state setter
export const changeTextTool = createMastraToolForStateSetter(
  'mainText', // The state key
  'changeText', // The state setter name
  ChangeTextSchema,
  {
    description:
      'Change the main text displayed on the screen. This tool allows the agent to modify the primary text content that users see, replacing the current text with new content.',
    toolId: 'changeText',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

// ==================== TASK TOOLS ====================

/**
 * Unified addTask tool that:
 * 1. Calls API directly to add task (gets real ID)
 * 2. Returns full task data including taskId to the agent
 * 3. Frontend stream processor auto-syncs React state when it sees this tool's result
 */
export const addTaskTool = createTool({
  id: 'addTask',
  description:
    'Add a new task to an unordered General backlog. Returns the taskId which can later be admitted to Current with addTaskToCurrent. Daily tasks persist after completion and should be added to Today only when explicitly selected.',
  inputSchema: AddTaskSchema,
  outputSchema: z.object({
    success: z.boolean(),
    taskId: z.string().optional(),
    task: z
      .object({
        id: z.string(),
        text: z.string(),
        listType: z.enum(['have-to-do', 'want-to-do']),
        position: z.number().optional(),
        parentTaskId: z.string().optional(),
        dueDate: z.string().optional(),
        dueTimeStart: z.string().optional(),
        dueTimeEnd: z.string().optional(),
        isDaily: z.boolean().optional(),
        projects: z.array(z.string()).optional(),
      })
      .optional(),
    message: z.string(),
  }),
  execute: async ({
    text,
    listType,
    parentTaskId,
    dueDate,
    dueTimeStart,
    dueTimeEnd,
    isDaily,
    projects,
  }) => {
    try {
      // Call the API directly to add the task
      const response = await fetch('http://localhost:3000/api/tasks/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: text,
          listType,
          parentTaskId,
          dueDate,
          dueTimeStart,
          dueTimeEnd,
          isDaily,
          projects,
        }),
      });

      const result = await response.json();

      if (result.success && result.taskId) {
        const createdTask = result.task as
          | {
              id?: string;
              text?: string;
              parentTaskId?: string;
              dueDate?: string;
              dueTimeStart?: string;
              dueTimeEnd?: string;
              isDaily?: boolean;
              projects?: string[];
            }
          | undefined;
        // Return full task data - frontend stream processor will sync React state
        return {
          success: true,
          taskId: result.taskId,
          task: {
            id: createdTask?.id ?? result.taskId,
            text: createdTask?.text ?? text.trim(),
            listType,
            parentTaskId: createdTask?.parentTaskId ?? parentTaskId,
            dueDate: createdTask?.dueDate ?? dueDate,
            dueTimeStart: createdTask?.dueTimeStart ?? dueTimeStart,
            dueTimeEnd: createdTask?.dueTimeEnd ?? dueTimeEnd,
            isDaily: createdTask?.isDaily ?? isDaily,
            projects: createdTask?.projects ?? projects,
          },
          message: `Task "${text}" added to ${listType} with ID: ${result.taskId}${isDaily ? ' (daily recurring)' : ''}`,
        };
      }

      return {
        success: false,
        message: result.error || 'Failed to add task',
      };
    } catch (error) {
      return {
        success: false,
        message: `Error adding task: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const removeTaskTool = createMastraToolForStateSetter(
  'taskLists',
  'removeTask',
  RemoveTaskSchema,
  {
    description: 'Remove a task from a general task list by its ID.',
    toolId: 'removeTask',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const updateTaskTool = createMastraToolForStateSetter(
  'taskLists',
  'updateTask',
  UpdateTaskSchema,
  {
    description:
      "Update an existing task's text, due date/time, projects, or parent relationship in a general task list.",
    toolId: 'updateTask',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const reorderCurrentTaskTool = createMastraToolForStateSetter(
  'taskLists',
  'reorderCurrentTask',
  ReorderCurrentTaskSchema,
  {
    description: 'Move an existing ranked Current task to a new priority position.',
    toolId: 'reorderCurrentTask',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const addTaskToCurrentTool = createMastraToolForStateSetter(
  'taskLists',
  'addTaskToCurrent',
  AddTaskToCurrentSchema,
  {
    description: 'Admit an existing General task to the ranked running Current queue.',
    toolId: 'addTaskToCurrent',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const removeTaskFromCurrentTool = createMastraToolForStateSetter(
  'taskLists',
  'removeTaskFromCurrent',
  RemoveTaskFromCurrentSchema,
  {
    description: 'Remove an item from ranked Current while leaving it in General.',
    toolId: 'removeTaskFromCurrent',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const addCurrentTaskToTodayTool = createMastraToolForStateSetter(
  'taskLists',
  'addCurrentTaskToToday',
  AddCurrentTaskToTodaySchema,
  {
    description:
      "Select a Current task into today's dated Today list without changing Current priority. The task MUST already be in the Current queue — admit it with addTaskToCurrent first, or this fails.",
    toolId: 'addCurrentTaskToToday',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const removeTaskFromTodayTool = createMastraToolForStateSetter(
  'taskLists',
  'removeTaskFromToday',
  RemoveTaskFromTodaySchema,
  {
    description: 'Remove a selected task from Today without changing Current or General.',
    toolId: 'removeTaskFromToday',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const completeTaskTool = createMastraToolForStateSetter(
  'taskLists',
  'completeTask',
  CompleteTaskSchema,
  {
    description:
      'Toggle task completion for today: completing stores date-scoped history and removes non-daily tasks from both General and the ranked Current queue; calling it on an already-completed task UNCOMPLETES it (restoring General and Current membership). Do not call it twice for the same completion.',
    toolId: 'completeTask',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

const RoadmapToolOutputSchema = z.object({
  success: z.boolean(),
  roadmap: z.unknown().optional(),
  checkpoint: z.unknown().optional(),
  taskId: z.string().optional(),
  task: z.unknown().optional(),
  message: z.string(),
});

async function executeRoadmapAction(payload: Record<string, unknown>) {
  try {
    const response = await fetch('http://localhost:3000/api/projects/roadmap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await response.json();

    if (!response.ok || !result.success) {
      return {
        success: false,
        message: result.error || 'Failed to update project roadmap',
      };
    }

    return {
      ...result,
      success: true,
      message: 'Project roadmap updated',
    };
  } catch (error) {
    return {
      success: false,
      message: `Error updating project roadmap: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export const setProjectGoalTool = createTool({
  id: 'setProjectGoal',
  description:
    'Set or clear the goal for a project roadmap. Project identity is the normalized project slug used in task projects.',
  inputSchema: SetProjectGoalSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({ project, goal }) => executeRoadmapAction({ action: 'set-goal', project, goal }),
});

export const addRoadmapCheckpointTool = createTool({
  id: 'addRoadmapCheckpoint',
  description:
    'Add an ordered checkpoint to a project roadmap. Checkpoint status is manual and defaults to not-started.',
  inputSchema: AddRoadmapCheckpointSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({ project, title, description, status }) =>
    executeRoadmapAction({ action: 'add-checkpoint', project, title, description, status }),
});

export const updateRoadmapCheckpointTool = createTool({
  id: 'updateRoadmapCheckpoint',
  description: 'Update a roadmap checkpoint title, description, or manual status.',
  inputSchema: UpdateRoadmapCheckpointSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({ project, checkpointId, title, description, status }) =>
    executeRoadmapAction({
      action: 'update-checkpoint',
      project,
      checkpointId,
      title,
      description,
      status,
    }),
});

export const reorderRoadmapCheckpointTool = createTool({
  id: 'reorderRoadmapCheckpoint',
  description: 'Move a roadmap checkpoint to a new zero-based position.',
  inputSchema: ReorderRoadmapCheckpointSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({ project, checkpointId, newIndex }) =>
    executeRoadmapAction({ action: 'reorder-checkpoint', project, checkpointId, newIndex }),
});

export const removeRoadmapCheckpointTool = createTool({
  id: 'removeRoadmapCheckpoint',
  description:
    'Remove a checkpoint from a project roadmap. Linked tasks remain in the normal task lists.',
  inputSchema: RemoveRoadmapCheckpointSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({ project, checkpointId }) =>
    executeRoadmapAction({ action: 'remove-checkpoint', project, checkpointId }),
});

export const linkRoadmapTaskTool = createTool({
  id: 'linkRoadmapTask',
  description:
    'Link an existing normal task into a roadmap checkpoint. A task can appear only once within a project roadmap, so linking moves it from any previous checkpoint in that project.',
  inputSchema: LinkRoadmapTaskSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({ project, checkpointId, taskId, listType }) =>
    executeRoadmapAction({ action: 'link-task', project, checkpointId, taskId, listType }),
});

export const unlinkRoadmapTaskTool = createTool({
  id: 'unlinkRoadmapTask',
  description:
    'Unlink a task from a roadmap checkpoint without deleting the underlying normal task.',
  inputSchema: UnlinkRoadmapTaskSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({ project, checkpointId, taskId, listType }) =>
    executeRoadmapAction({ action: 'unlink-task', project, checkpointId, taskId, listType }),
});

export const createRoadmapTaskTool = createTool({
  id: 'createRoadmapTask',
  description:
    'Create a General backlog task tagged with the project and link it into a roadmap checkpoint. The returned taskId can be admitted with addTaskToCurrent or planned through journal tools.',
  inputSchema: CreateRoadmapTaskSchema,
  outputSchema: RoadmapToolOutputSchema,
  execute: async ({
    project,
    checkpointId,
    text,
    listType,
    dueDate,
    dueTimeStart,
    dueTimeEnd,
    isDaily,
    notesMarkdown,
  }) =>
    executeRoadmapAction({
      action: 'create-task',
      project,
      checkpointId,
      text,
      listType,
      dueDate,
      dueTimeStart,
      dueTimeEnd,
      isDaily,
      notesMarkdown,
    }),
});

// ==================== JOURNAL STATE SETTER TOOLS ====================

export const createDayJournalTool = createMastraToolForStateSetter(
  'weekJournals',
  'createDayJournal',
  CreateDayJournalSchema,
  {
    description:
      'Create a new journal file for a specific date. If a journal already exists, it will not be overwritten. Use this for both actual journal entries and planned entries.',
    toolId: 'createDayJournal',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const appendToJournalTool = createMastraToolForStateSetter(
  'weekJournals',
  'appendToJournal',
  AppendToJournalSchema,
  {
    description:
      'Append to a specific hour\'s journal entry. Use text for free-form entries, OR use taskId+listType to link to an existing task. Always pass entryMode: "planned" or "logged".',
    toolId: 'appendToJournal',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const deleteJournalEntryTool = createMastraToolForStateSetter(
  'weekJournals',
  'deleteJournalEntry',
  DeleteJournalEntrySchema,
  {
    description: "Delete/clear the content of a specific hour's journal entry.",
    toolId: 'deleteJournalEntry',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const addJournalRangeTool = createMastraToolForStateSetter(
  'weekJournals',
  'addJournalRange',
  AddJournalRangeSchema,
  {
    description:
      'Add a journal entry spanning multiple hours. Use text for free-form entries, OR use taskId+listType to link to an existing task. Creates an entry like "12pm-2pm: activity". Always pass entryMode: "planned" or "logged".',
    toolId: 'addJournalRange',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const removeJournalRangeTool = createMastraToolForStateSetter(
  'weekJournals',
  'removeJournalRange',
  RemoveJournalRangeSchema,
  {
    description: 'Remove a journal range entry by specifying its start and end hours.',
    toolId: 'removeJournalRange',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

// ==================== JOB LISTING STATE SETTER TOOLS ====================

export const addJobListingTool = createMastraToolForStateSetter(
  'jobListings',
  'addJobListing',
  AddJobListingSchema,
  {
    description:
      'Add a job listing to the OpenClaw-maintained job board. Include a simple-English 1-2 sentence companySummary, structured source metadata, postedDateText when the posting shows age/date wording, and postedDate in YYYY-MM-DD format when visible or confidently derivable. Use status: "saved" by default and salary: "not listed" when pay is unavailable. Notes must include brief Pros: and Cons: sections from the perspective of life goals.',
    toolId: 'addJobListing',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const updateJobListingTool = createMastraToolForStateSetter(
  'jobListings',
  'updateJobListing',
  UpdateJobListingSchema,
  {
    description: 'Update one or more fields on an existing job listing by ID.',
    toolId: 'updateJobListing',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const removeJobListingTool = createMastraToolForStateSetter(
  'jobListings',
  'removeJobListing',
  RemoveJobListingSchema,
  {
    description: 'Archive a job listing on the OpenClaw-maintained job board by ID. It is not deleted: it stays as archived so it is never added again.',
    toolId: 'removeJobListing',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const refreshJobListingsTool = createMastraToolForStateSetter(
  'jobListings',
  'refreshJobListings',
  RefreshJobListingsSchema,
  {
    description: 'Reload job listings from the JSON file on disk.',
    toolId: 'refreshJobListings',
    streamEventFn: streamJSONEvent,
    errorSchema: ErrorResponseSchema,
  },
);

export const requestAdditionalContextTool = createRequestAdditionalContextTool();

/**
 * Registry of all available tools organized by category
 * This structure makes it easy to see tool organization and generate categorized descriptions
 */
export const TOOL_REGISTRY = {
  textManipulation: {
    changeTextTool,
    addNewTextLineTool,
  },
  journalManagement: {
    createDayJournalTool,
    appendToJournalTool,
    deleteJournalEntryTool,
    addJournalRangeTool,
    removeJournalRangeTool,
  },
  taskManagement: {
    addTaskTool,
    removeTaskTool,
    updateTaskTool,
    reorderCurrentTaskTool,
    addTaskToCurrentTool,
    removeTaskFromCurrentTool,
    addCurrentTaskToTodayTool,
    removeTaskFromTodayTool,
    completeTaskTool,
  },
  projectRoadmapManagement: {
    setProjectGoalTool,
    addRoadmapCheckpointTool,
    updateRoadmapCheckpointTool,
    reorderRoadmapCheckpointTool,
    removeRoadmapCheckpointTool,
    linkRoadmapTaskTool,
    unlinkRoadmapTaskTool,
    createRoadmapTaskTool,
  },
  jobListingManagement: {
    addJobListingTool,
    updateJobListingTool,
    removeJobListingTool,
    refreshJobListingsTool,
  },
};

// Export all tools as an array for easy registration
export const ALL_TOOLS = [
  changeTextTool,
  addNewTextLineTool,
  createDayJournalTool,
  appendToJournalTool,
  deleteJournalEntryTool,
  addJournalRangeTool,
  removeJournalRangeTool,
  addTaskTool,
  removeTaskTool,
  updateTaskTool,
  reorderCurrentTaskTool,
  addTaskToCurrentTool,
  removeTaskFromCurrentTool,
  addCurrentTaskToTodayTool,
  removeTaskFromTodayTool,
  completeTaskTool,
  setProjectGoalTool,
  addRoadmapCheckpointTool,
  updateRoadmapCheckpointTool,
  reorderRoadmapCheckpointTool,
  removeRoadmapCheckpointTool,
  linkRoadmapTaskTool,
  unlinkRoadmapTaskTool,
  createRoadmapTaskTool,
  addJobListingTool,
  updateJobListingTool,
  removeJobListingTool,
  refreshJobListingsTool,
];
