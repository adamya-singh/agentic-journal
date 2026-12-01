import { NextRequest, NextResponse } from 'next/server';
import type { ListType } from '@/lib/types';
import { removeTask } from './remove';

/**
 * POST /api/tasks/remove
 * Removes a task from the list by its ID
 * 
 * Body: { taskId: string, listType?: 'have-to-do' | 'want-to-do', recursive?: boolean }
 * - taskId: The ID of the task to remove
 * - listType: Which task list to remove from (defaults to 'have-to-do')
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { taskId, listType = 'have-to-do', recursive = false } = body;

    // Validate listType
    if (listType !== 'have-to-do' && listType !== 'want-to-do') {
      return NextResponse.json(
        { success: false, error: 'Invalid listType. Must be "have-to-do" or "want-to-do"' },
        { status: 400 }
      );
    }

    if (!taskId || typeof taskId !== 'string') {
      return NextResponse.json(
        { success: false, error: 'taskId parameter is required and must be a string' },
        { status: 400 }
      );
    }

    if (taskId.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: 'taskId cannot be empty' },
        { status: 400 }
      );
    }

    const result = removeTask(taskId, listType as ListType, { recursive: recursive === true });
    if (!result.removed && result.reason === 'not-found') {
      return NextResponse.json({
        success: true,
        removed: false,
        message: 'Task not found in list',
      });
    }
    if (!result.removed) {
      return NextResponse.json(
        {
          success: false,
          removed: false,
          error: 'Task has subtasks and requires recursive deletion',
          requiresRecursiveDelete: true,
          descendantCount: result.descendantCount,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      removed: true,
      message: result.removedIds.length > 1 ? 'Task and subtasks removed successfully' : 'Task removed successfully',
      removedTask: result.removedTask,
      removedTaskIds: result.removedIds,
      descendantCount: result.descendantCount,
      taskCount: result.taskCount,
    });
  } catch (error) {
    console.error('Error removing task:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
