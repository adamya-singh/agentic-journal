import { after, NextRequest, NextResponse } from 'next/server';
import { runFarRankIfDue } from '@/app/api/tasks/far/rank';
import { buildNewTask, insertNewTask } from './create';

/**
 * POST /api/tasks/add
 * Appends a new task to the General backlog (subtasks insert after their parent's subtree).
 * General is unordered; ranking happens via Current admission.
 *
 * Body: { task: string, listType?: 'have-to-do' | 'want-to-do', dueDate?: string, dueTimeStart?: string, dueTimeEnd?: string, isDaily?: boolean, projects?: string[], notesMarkdown?: string, parentTaskId?: string }
 * - task: The task text to add
 * - listType: Which task list to add to (defaults to 'have-to-do')
 * - dueDate: Optional due date in ISO format (YYYY-MM-DD)
 * - isDaily: Optional flag to mark task as recurring daily
 * - projects: Optional list of project slugs/labels (normalized to kebab-case slugs)
 * - notesMarkdown: Optional markdown notes
 *
 * A task with no due date lands on Sunrise's far side, so the far side's ranking is nudged once the answer is sent.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const built = buildNewTask(body);
    if (!built.ok) {
      return NextResponse.json({ success: false, error: built.error }, { status: 400 });
    }
    const newTask = built.task;
    const inserted = insertNewTask(newTask, built.listType, built.parentTaskId);
    if (!inserted.ok) {
      return NextResponse.json({ success: false, error: inserted.error }, { status: 400 });
    }

    if (!newTask.dueDate) {
      try {
        after(() => runFarRankIfDue());
      } catch {
        /* Outside a request (a test calling the handler directly): nothing to nudge after. */
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Task added successfully',
      taskId: newTask.id,
      task: newTask,
      taskCount: inserted.taskCount,
    });
  } catch (error) {
    console.error('Error adding task:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
