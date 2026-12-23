"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import {
  canApproveTask,
  canAssignOrReassignTask,
  canCommentOnTask,
  canCreateTask,
  canDeleteOrArchiveTask,
  canEditTaskWorkFields,
  canRejectTask,
  canTransitionTaskStatus,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { wouldCreateDependencyCycle } from "@/lib/services/task-dependencies";
import { formatEntityCode } from "@/lib/utils";
import {
  approveTaskSchema,
  createTaskSchema,
  rejectTaskSchema,
  taskCommentSchema,
  taskDependencySchema,
  transitionTaskStatusSchema,
  updateTaskSchema,
  type CreateTaskInput,
  type TransitionTaskStatusInput,
  type UpdateTaskInput,
} from "@/lib/validations/tasks";

export interface TaskActionResult<T = undefined> {
  success: boolean;
  data?: T;
  error?: string;
}

function parseDateOrNull(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  return new Date(`${iso}T00:00:00.000Z`);
}

function revalidateTaskRoutes(taskId?: string, projectId?: string | null) {
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/my-tasks");
  if (taskId) revalidatePath(`/tasks/${taskId}`);
  if (projectId) {
    revalidatePath("/projects");
    revalidatePath(`/projects/${projectId}`);
  }
}

export async function createTaskAction(
  input: CreateTaskInput,
): Promise<TaskActionResult<{ id: string; code: string }>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canCreateTask(user)) {
    return { success: false, error: "Only the Founder can create and assign tasks." };
  }

  const parsed = createTaskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid task input." };
  }

  const data = parsed.data;

  try {
    const task = await prisma.$transaction(async (tx) => {
      const tempCode = `YMT-TMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created = await tx.task.create({
        data: {
          code: tempCode,
          title: data.title,
          description: data.description || null,
          assigneeId: data.assigneeId,
          reviewerId: data.reviewerId ?? user.id,
          createdById: user.id,
          departmentId: data.departmentId,
          projectId: data.projectId,
          milestoneId: data.milestoneId,
          priority: data.priority,
          status: data.status,
          startDate: parseDateOrNull(data.startDate),
          dueDate: parseDateOrNull(data.dueDate),
          acceptanceCriteria: data.acceptanceCriteria || null,
          deliverableLinks: data.deliverableLinks,
        },
        select: { id: true, sequenceNumber: true },
      });

      const finalCode = formatEntityCode("YMT", created.sequenceNumber);
      const updated = await tx.task.update({
        where: { id: created.id },
        data: { code: finalCode },
        select: { id: true, code: true },
      });

      await tx.taskActivity.create({
        data: {
          taskId: updated.id,
          actorId: user.id,
          action: "CREATED",
          metadata: {
            code: updated.code,
            title: data.title,
            assigneeId: data.assigneeId,
            priority: data.priority,
          },
        },
      });

      if (data.assigneeId && data.assigneeId !== user.id) {
        await tx.notification.create({
          data: {
            recipientId: data.assigneeId,
            actorId: user.id,
            type: "TASK_ASSIGNED",
            title: `New task assigned: ${updated.code}`,
            message: `${user.name} assigned "${data.title}" to you.`,
            entityType: "TASK",
            entityId: updated.id,
            linkUrl: `/tasks/${updated.id}`,
          },
        });
      }

      return updated;
    });

    revalidateTaskRoutes(task.id, data.projectId);
    return { success: true, data: task };
  } catch (error) {
    console.error("[createTaskAction]", error);
    return { success: false, error: "Failed to create task." };
  }
}

export async function updateTaskAction(input: UpdateTaskInput): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = updateTaskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid task data." };
  }

  const data = parsed.data;
  const existing = await prisma.task.findUnique({
    where: { id: data.taskId },
    include: { authorizedEditors: { select: { userId: true } } },
  });

  if (!existing || existing.isArchived) {
    return { success: false, error: "Task not found." };
  }

  const permCtx = {
    id: existing.id,
    status: existing.status,
    assigneeId: existing.assigneeId,
    reviewerId: existing.reviewerId,
    authorizedEditorIds: existing.authorizedEditors.map((e) => e.userId),
  };

  if (!canEditTaskWorkFields(user, permCtx)) {
    return { success: false, error: "You are not authorized to edit this task." };
  }

  const isFounderActor = canAssignOrReassignTask(user);

  // Team members cannot reassign tasks or change reviewer/priority/deadlines/project
  const nextAssigneeId = isFounderActor
    ? data.assigneeId !== undefined
      ? data.assigneeId
      : existing.assigneeId
    : existing.assigneeId;

  const nextReviewerId = isFounderActor
    ? data.reviewerId !== undefined
      ? data.reviewerId
      : existing.reviewerId
    : existing.reviewerId;

  const nextDepartmentId = isFounderActor && data.departmentId ? data.departmentId : existing.departmentId;
  const nextProjectId = isFounderActor
    ? data.projectId !== undefined
      ? data.projectId
      : existing.projectId
    : existing.projectId;
  const nextMilestoneId = isFounderActor
    ? data.milestoneId !== undefined
      ? data.milestoneId
      : existing.milestoneId
    : existing.milestoneId;
  const nextPriority = isFounderActor && data.priority ? data.priority : existing.priority;
  const nextStartDate = isFounderActor
    ? data.startDate !== undefined
      ? parseDateOrNull(data.startDate)
      : existing.startDate
    : existing.startDate;
  const nextDueDate = isFounderActor
    ? data.dueDate !== undefined
      ? parseDateOrNull(data.dueDate)
      : existing.dueDate
    : existing.dueDate;

  const dueDateChanged =
    (existing.dueDate?.toISOString().slice(0, 10) ?? null) !==
    (nextDueDate?.toISOString().slice(0, 10) ?? null);
  const assigneeChanged = existing.assigneeId !== nextAssigneeId;

  await prisma.$transaction(async (tx) => {
    await tx.task.update({
      where: { id: existing.id },
      data: {
        title: isFounderActor && data.title ? data.title : existing.title,
        description:
          data.description !== undefined ? data.description || null : existing.description,
        assigneeId: nextAssigneeId,
        reviewerId: nextReviewerId,
        departmentId: nextDepartmentId,
        projectId: nextProjectId,
        milestoneId: nextMilestoneId,
        priority: nextPriority,
        startDate: nextStartDate,
        dueDate: nextDueDate,
        acceptanceCriteria:
          isFounderActor && data.acceptanceCriteria !== undefined
            ? data.acceptanceCriteria || null
            : existing.acceptanceCriteria,
        deliverableLinks:
          data.deliverableLinks !== undefined
            ? data.deliverableLinks
            : (existing.deliverableLinks as object),
      },
    });

    await tx.taskActivity.create({
      data: {
        taskId: existing.id,
        actorId: user.id,
        action: assigneeChanged
          ? "ASSIGNED"
          : dueDateChanged
            ? "DUE_DATE_CHANGED"
            : "UPDATED",
        metadata: {
          assigneeChanged,
          dueDateChanged,
          fromAssigneeId: existing.assigneeId,
          toAssigneeId: nextAssigneeId,
          fromDueDate: existing.dueDate?.toISOString().slice(0, 10) ?? null,
          toDueDate: nextDueDate?.toISOString().slice(0, 10) ?? null,
        },
      },
    });

    if (assigneeChanged && nextAssigneeId && nextAssigneeId !== user.id) {
      await tx.notification.create({
        data: {
          recipientId: nextAssigneeId,
          actorId: user.id,
          type: "TASK_ASSIGNED",
          title: `Task assigned: ${existing.code}`,
          message: `${user.name} assigned "${data.title ?? existing.title}" to you.`,
          entityType: "TASK",
          entityId: existing.id,
          linkUrl: `/tasks/${existing.id}`,
        },
      });
    } else if (dueDateChanged && nextAssigneeId && nextAssigneeId !== user.id) {
      await tx.notification.create({
        data: {
          recipientId: nextAssigneeId,
          actorId: user.id,
          type: "DEADLINE_CHANGED",
          title: `Deadline updated: ${existing.code}`,
          message: `Due date for "${existing.title}" was updated.`,
          entityType: "TASK",
          entityId: existing.id,
          linkUrl: `/tasks/${existing.id}`,
        },
      });
    }
  });

  revalidateTaskRoutes(existing.id, nextProjectId ?? existing.projectId);
  return { success: true };
}

export async function transitionTaskStatusAction(
  input: TransitionTaskStatusInput,
): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = transitionTaskStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid status transition." };
  }

  const { taskId, targetStatus, feedback } = parsed.data;
  const existing = await prisma.task.findUnique({
    where: { id: taskId },
    include: { authorizedEditors: { select: { userId: true } } },
  });

  if (!existing || existing.isArchived) {
    return { success: false, error: "Task not found." };
  }

  const decision = canTransitionTaskStatus(
    user,
    {
      id: existing.id,
      status: existing.status,
      assigneeId: existing.assigneeId,
      reviewerId: existing.reviewerId,
      authorizedEditorIds: existing.authorizedEditors.map((e) => e.userId),
    },
    targetStatus,
    { feedback },
  );

  if (!decision.allowed) {
    return { success: false, error: decision.reason ?? "Status transition not permitted." };
  }

  const isRejection = existing.status === "IN_REVIEW" && targetStatus === "IN_PROGRESS";
  const isApproval = targetStatus === "DONE";
  const isReviewSubmit = targetStatus === "IN_REVIEW" && existing.status !== "IN_REVIEW";

  await prisma.$transaction(async (tx) => {
    await tx.task.update({
      where: { id: existing.id },
      data: {
        status: targetStatus,
        completedAt: isApproval ? new Date() : targetStatus === "CANCELLED" ? null : null,
        approvedAt: isApproval ? new Date() : null,
        approvedById: isApproval ? user.id : null,
      },
    });

    if (isRejection && feedback) {
      await tx.taskComment.create({
        data: {
          taskId: existing.id,
          authorId: user.id,
          body: feedback,
          isReviewFeedback: true,
        },
      });
    }

    await tx.taskActivity.create({
      data: {
        taskId: existing.id,
        actorId: user.id,
        action: isApproval
          ? "APPROVED"
          : isRejection
            ? "REJECTED"
            : isReviewSubmit
              ? "SUBMITTED_FOR_REVIEW"
              : "STATUS_CHANGED",
        metadata: {
          from: existing.status,
          to: targetStatus,
          ...(feedback ? { feedback } : {}),
        },
      },
    });

    // Emit appropriate workflow notification
    if (isReviewSubmit) {
      const reviewerRecipient = existing.reviewerId;
      if (reviewerRecipient && reviewerRecipient !== user.id) {
        await tx.notification.create({
          data: {
            recipientId: reviewerRecipient,
            actorId: user.id,
            type: "REVIEW_SUBMITTED",
            title: `Ready for review: ${existing.code}`,
            message: `${user.name} submitted "${existing.title}" for review.`,
            entityType: "TASK",
            entityId: existing.id,
            linkUrl: `/tasks/${existing.id}`,
          },
        });
      }
    } else if (isApproval && existing.assigneeId && existing.assigneeId !== user.id) {
      await tx.notification.create({
        data: {
          recipientId: existing.assigneeId,
          actorId: user.id,
          type: "TASK_APPROVED",
          title: `Approved: ${existing.code}`,
          message: `${user.name} approved "${existing.title}" and marked it Done.`,
          entityType: "TASK",
          entityId: existing.id,
          linkUrl: `/tasks/${existing.id}`,
        },
      });
    } else if (isRejection && existing.assigneeId && existing.assigneeId !== user.id) {
      await tx.notification.create({
        data: {
          recipientId: existing.assigneeId,
          actorId: user.id,
          type: "TASK_REJECTED",
          title: `Changes requested: ${existing.code}`,
          message: `${user.name} returned "${existing.title}" to In Progress with feedback.`,
          entityType: "TASK",
          entityId: existing.id,
          linkUrl: `/tasks/${existing.id}`,
        },
      });
    }
  });

  revalidateTaskRoutes(existing.id, existing.projectId);
  return { success: true };
}

export async function approveTaskAction(input: {
  taskId: string;
  note?: string;
}): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = approveTaskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid approval request." };
  }

  const existing = await prisma.task.findUnique({ where: { id: parsed.data.taskId } });
  if (!existing || existing.isArchived) {
    return { success: false, error: "Task not found." };
  }

  const decision = canApproveTask(user, existing);
  if (!decision.allowed) {
    return { success: false, error: decision.reason ?? "Approval not permitted." };
  }

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.task.update({
      where: { id: existing.id },
      data: {
        status: "DONE",
        completedAt: now,
        approvedAt: now,
        approvedById: user.id,
      },
    });

    if (parsed.data.note && parsed.data.note.trim().length > 0) {
      await tx.taskComment.create({
        data: {
          taskId: existing.id,
          authorId: user.id,
          body: parsed.data.note.trim(),
          isReviewFeedback: true,
        },
      });
    }

    await tx.taskActivity.create({
      data: {
        taskId: existing.id,
        actorId: user.id,
        action: "APPROVED",
        metadata: {
          from: existing.status,
          to: "DONE",
          ...(parsed.data.note ? { note: parsed.data.note.trim() } : {}),
        },
      },
    });

    if (existing.assigneeId && existing.assigneeId !== user.id) {
      await tx.notification.create({
        data: {
          recipientId: existing.assigneeId,
          actorId: user.id,
          type: "TASK_APPROVED",
          title: `Task approved: ${existing.code}`,
          message: `${user.name} approved "${existing.title}".`,
          entityType: "TASK",
          entityId: existing.id,
          linkUrl: `/tasks/${existing.id}`,
        },
      });
    }
  });

  revalidateTaskRoutes(existing.id, existing.projectId);
  return { success: true };
}

export async function rejectTaskAction(input: {
  taskId: string;
  feedback: string;
}): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = rejectTaskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Feedback is required." };
  }

  const existing = await prisma.task.findUnique({ where: { id: parsed.data.taskId } });
  if (!existing || existing.isArchived) {
    return { success: false, error: "Task not found." };
  }

  const decision = canRejectTask(user, existing, parsed.data.feedback);
  if (!decision.allowed) {
    return { success: false, error: decision.reason ?? "Rejection not permitted." };
  }

  return transitionTaskStatusAction({
    taskId: existing.id,
    targetStatus: "IN_PROGRESS",
    feedback: parsed.data.feedback,
  });
}

export async function archiveTaskAction(taskId: string): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canDeleteOrArchiveTask(user)) {
    return { success: false, error: "Only the Founder can archive tasks." };
  }

  const existing = await prisma.task.findUnique({ where: { id: taskId } });
  if (!existing) return { success: false, error: "Task not found." };

  await prisma.$transaction(async (tx) => {
    await tx.task.update({
      where: { id: existing.id },
      data: { isArchived: true, archivedAt: new Date() },
    });

    await tx.taskActivity.create({
      data: {
        taskId: existing.id,
        actorId: user.id,
        action: "ARCHIVED",
        metadata: { code: existing.code },
      },
    });
  });

  revalidateTaskRoutes(existing.id, existing.projectId);
  return { success: true };
}

export async function addTaskCommentAction(input: {
  taskId: string;
  body: string;
}): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user || !canCommentOnTask(user)) {
    return { success: false, error: "Authentication required." };
  }

  const parsed = taskCommentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid comment." };
  }

  const task = await prisma.task.findUnique({ where: { id: parsed.data.taskId } });
  if (!task || task.isArchived) {
    return { success: false, error: "Task not found." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.taskComment.create({
      data: {
        taskId: task.id,
        authorId: user.id,
        body: parsed.data.body,
      },
    });

    await tx.taskActivity.create({
      data: {
        taskId: task.id,
        actorId: user.id,
        action: "COMMENTED",
        metadata: { preview: parsed.data.body.slice(0, 120) },
      },
    });
  });

  revalidateTaskRoutes(task.id, task.projectId);
  return { success: true };
}

export async function addTaskDependencyAction(input: {
  taskId: string;
  dependsOnTaskId: string;
}): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = taskDependencySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Select a valid prerequisite task." };
  }

  const { taskId, dependsOnTaskId } = parsed.data;
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { authorizedEditors: { select: { userId: true } } },
  });
  if (!task || task.isArchived) return { success: false, error: "Task not found." };

  if (
    !canEditTaskWorkFields(user, {
      assigneeId: task.assigneeId,
      authorizedEditorIds: task.authorizedEditors.map((e) => e.userId),
    })
  ) {
    return { success: false, error: "Not authorized to modify dependencies on this task." };
  }

  const allEdges = await prisma.taskDependency.findMany({
    select: { taskId: true, dependsOnTaskId: true },
  });

  if (wouldCreateDependencyCycle(taskId, dependsOnTaskId, allEdges)) {
    return {
      success: false,
      error: "Cannot add dependency: this would create a circular dependency chain.",
    };
  }

  const alreadyExists = allEdges.some(
    (e) => e.taskId === taskId && e.dependsOnTaskId === dependsOnTaskId,
  );
  if (alreadyExists) {
    return { success: false, error: "This dependency is already linked." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.taskDependency.create({
      data: { taskId, dependsOnTaskId },
    });
    await tx.taskActivity.create({
      data: {
        taskId,
        actorId: user.id,
        action: "DEPENDENCY_ADDED",
        metadata: { dependsOnTaskId },
      },
    });
  });

  revalidateTaskRoutes(taskId, task.projectId);
  return { success: true };
}

export async function removeTaskDependencyAction(input: {
  taskId: string;
  dependsOnTaskId: string;
}): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const task = await prisma.task.findUnique({
    where: { id: input.taskId },
    include: { authorizedEditors: { select: { userId: true } } },
  });
  if (!task) return { success: false, error: "Task not found." };

  if (
    !canEditTaskWorkFields(user, {
      assigneeId: task.assigneeId,
      authorizedEditorIds: task.authorizedEditors.map((e) => e.userId),
    })
  ) {
    return { success: false, error: "Not authorized to remove dependencies." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.taskDependency.deleteMany({
      where: { taskId: input.taskId, dependsOnTaskId: input.dependsOnTaskId },
    });
    await tx.taskActivity.create({
      data: {
        taskId: input.taskId,
        actorId: user.id,
        action: "DEPENDENCY_REMOVED",
        metadata: { dependsOnTaskId: input.dependsOnTaskId },
      },
    });
  });

  revalidateTaskRoutes(input.taskId, task.projectId);
  return { success: true };
}

export async function grantTaskEditorAction(input: {
  taskId: string;
  userId: string;
}): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user || !canAssignOrReassignTask(user)) {
    return { success: false, error: "Only the Founder can authorize additional task editors." };
  }

  await prisma.taskEditor.upsert({
    where: { taskId_userId: { taskId: input.taskId, userId: input.userId } },
    update: {},
    create: {
      taskId: input.taskId,
      userId: input.userId,
      grantedById: user.id,
    },
  });

  revalidateTaskRoutes(input.taskId);
  return { success: true };
}

export async function revokeTaskEditorAction(input: {
  taskId: string;
  userId: string;
}): Promise<TaskActionResult> {
  const user = await getCurrentUser();
  if (!user || !canAssignOrReassignTask(user)) {
    return { success: false, error: "Only the Founder can revoke delegated task editors." };
  }

  await prisma.taskEditor.deleteMany({
    where: { taskId: input.taskId, userId: input.userId },
  });

  revalidateTaskRoutes(input.taskId);
  return { success: true };
}
