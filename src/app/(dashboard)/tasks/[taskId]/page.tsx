import { notFound } from "next/navigation";
import {
  TaskDetailClient,
  type TaskDetailPayload,
} from "@/components/tasks/task-detail-client";
import { requirePageAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isTaskOverdue, toDateOnlyIso } from "@/lib/services/project-progress";
import { getWorkspacePrefs, parseDeliverableLinks } from "@/lib/services/workspace";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ taskId: string }>;
}) {
  const user = await requirePageAuth();
  const { taskId } = await params;

  const [task, candidateTasks, departments, members, projects, prefs] =
    await Promise.all([
      prisma.task.findFirst({
        where: { id: taskId, isArchived: false },
        include: {
          assignee: { select: { id: true, name: true } },
          reviewer: { select: { id: true, name: true } },
          createdBy: { select: { name: true } },
          approvedBy: { select: { name: true } },
          department: { select: { id: true, name: true, color: true } },
          project: { select: { id: true, code: true, name: true } },
          milestone: { select: { id: true, title: true } },
          dependencies: {
            include: {
              dependsOnTask: {
                select: { id: true, code: true, title: true, status: true },
              },
            },
          },
          authorizedEditors: {
            include: { user: { select: { id: true, name: true } } },
          },
          comments: {
            orderBy: { createdAt: "asc" },
            include: { author: { select: { name: true } } },
          },
          activities: {
            orderBy: { createdAt: "desc" },
            take: 40,
            include: { actor: { select: { name: true } } },
          },
          attachments: {
            orderBy: { createdAt: "desc" },
            include: { uploadedBy: { select: { name: true } } },
          },
        },
      }),
      prisma.task.findMany({
        where: { isArchived: false, id: { not: taskId } },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { id: true, code: true, title: true },
      }),
      prisma.department.findMany({
        where: { isArchived: false },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true },
      }),
      prisma.user.findMany({
        where: { accountStatus: "ACTIVE" },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      prisma.project.findMany({
        where: { isArchived: false },
        orderBy: { name: "asc" },
        select: {
          id: true,
          code: true,
          name: true,
          milestones: {
            orderBy: { sortOrder: "asc" },
            select: { id: true, title: true },
          },
        },
      }),
      getWorkspacePrefs(),
    ]);

  if (!task) notFound();

  const detail: TaskDetailPayload = {
    id: task.id,
    code: task.code,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    startDate: toDateOnlyIso(task.startDate),
    dueDate: toDateOnlyIso(task.dueDate),
    isOverdue: isTaskOverdue(
      { status: task.status, dueDate: task.dueDate },
      new Date(),
      prefs.timezone,
    ),
    assigneeId: task.assignee?.id ?? null,
    assigneeName: task.assignee?.name ?? null,
    reviewerId: task.reviewer?.id ?? null,
    reviewerName: task.reviewer?.name ?? null,
    departmentId: task.department.id,
    departmentName: task.department.name,
    departmentColor: task.department.color,
    projectId: task.project?.id ?? null,
    projectCode: task.project?.code ?? null,
    projectName: task.project?.name ?? null,
    milestoneId: task.milestone?.id ?? null,
    milestoneTitle: task.milestone?.title ?? null,
    authorizedEditorIds: task.authorizedEditors.map((e) => e.user.id),
    acceptanceCriteria: task.acceptanceCriteria,
    deliverableLinks: parseDeliverableLinks(task.deliverableLinks),
    commentCount: task.comments.length,
    createdByName: task.createdBy.name,
    approvedByName: task.approvedBy?.name ?? null,
    approvedAt: task.approvedAt?.toISOString() ?? null,
    dependencies: task.dependencies.map((d) => d.dependsOnTask),
    authorizedEditors: task.authorizedEditors.map((e) => ({
      userId: e.user.id,
      name: e.user.name,
    })),
    comments: task.comments.map((c) => ({
      id: c.id,
      authorName: c.author.name,
      body: c.body,
      isReviewFeedback: c.isReviewFeedback,
      createdAt: c.createdAt.toISOString(),
    })),
    activities: task.activities.map((a) => ({
      id: a.id,
      action: a.action,
      actorName: a.actor.name,
      metadata: (a.metadata ?? {}) as Record<string, unknown>,
      createdAt: a.createdAt.toISOString(),
    })),
    attachments: task.attachments.map((att) => ({
      id: att.id,
      originalName: att.originalName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      uploadedByName: att.uploadedBy.name,
      createdAt: att.createdAt.toISOString(),
    })),
  };

  const existingDepIds = new Set(detail.dependencies.map((d) => d.id));
  const availableDeps = candidateTasks.filter((c) => !existingDepIds.has(c.id));

  return (
    <TaskDetailClient
      task={detail}
      candidateTasks={availableDeps}
      departments={departments}
      members={members}
      projects={projects}
      actor={{ id: user.id, role: user.role }}
      prefs={prefs}
    />
  );
}
